import re
import os
import time
import random
import asyncio
import logging
import unicodedata
from collections import OrderedDict
from contextvars import ContextVar
from typing import List, Optional, Dict, Any, BinaryIO, Tuple
from urllib.parse import quote
import httpx
from docx import Document
from fastapi.concurrency import run_in_threadpool

from backend.app.models.report_models import (
    MAX_REFERENCES_PER_REQUEST,
    VerifiedSourceItem,
    CitationVerificationReport
)
from backend.app.services.docx_parser.style_extractor import (
    get_visible_text,
    is_toc_or_index_entry,
    extract_sdt_bibliography,
    is_bibliography_heading,
    is_appendix_heading,
    extract_bibliography_tables_after,
)
from backend.app.services.docx_parser.structure_extractor import StructureExtractor

logger = logging.getLogger(__name__)

_upstream_error_flag: ContextVar[bool] = ContextVar("citation_upstream_error", default=False)

DOI_REGEX = re.compile(r'(?:doi\.org/|doi:\s*)(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)', re.IGNORECASE)
YEAR_REGEX = re.compile(r'\b(19\d{2}|20\d{2})\b')
PAREN_YEAR_REGEX = re.compile(r'\(\s*((?:19|20)\d{2})[a-z]?(?:\s*,[^()]*)?\s*\)', re.IGNORECASE)
LOCAL_DOC_PATTERNS = [
    re.compile(r"\bnghị\s+định\b"),
    re.compile(r"\bquyết\s+định\b"),
    re.compile(r"\bthông\s+tư\b"),
    re.compile(r"(?<!định\s)(?<!quy\s)(?<!kỷ\s)\bluật\b"),
    re.compile(r"\bbộ\s+giáo\s+dục\b"),
    re.compile(r"\bđại\s+học\s+cần\s+thơ\b"),
    re.compile(r"\bđhct\b"),
    re.compile(r"\bluận\s+văn\b"),
    re.compile(r"\btiểu\s+luận\b"),
    re.compile(r"\bgiáo\s+trình\b"),
    re.compile(r"\bbáo\s+cáo\s+đề\s+tài\b"),
    re.compile(r"\bkỷ\s+yếu\b"),
    re.compile(r"\bubnd\b"),
    re.compile(r"\bchính\s+phủ\b"),
]
TITLE_STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "into", "using",
    "based", "via", "over", "under", "between", "among", "through", "about",
    "của", "và", "các", "những", "cho", "trong", "trên", "với", "từ", "đến",
    "một", "theo", "tại", "về", "qua", "bằng", "khi", "sau", "trước", "như",
}

class CitationSourceVerifier:
    """verify bibliography references against Crossref and OpenAlex"""

    BATCH_TIMEOUT_SECONDS = 45.0
    CACHE_TTL_SECONDS = 6 * 3600
    CACHE_MAX_ENTRIES = 1000
    MAX_RETRY_ATTEMPTS = 3

    def __init__(self, user_agent: Optional[str] = None):
        mailto = os.getenv("CROSSREF_MAILTO", "contact@formatcheck.me").strip() or "contact@formatcheck.me"
        if user_agent is None:
            user_agent = f"DocxInspector/1.0 (mailto:{mailto})"
        self.mailto = mailto
        self.openalex_api_key = os.getenv("OPENALEX_API_KEY", "").strip() or None
        self.headers = {"User-Agent": user_agent}
        # keep concurrency modest to avoid burst 429s on shared Cloud Run egress IP
        self.max_concurrency = 2
        self._cache: "OrderedDict[str, Tuple[float, VerifiedSourceItem]]" = OrderedDict()

    @staticmethod
    def _cache_key(clean_text: str) -> str:
        return re.sub(r"\s+", " ", clean_text.strip().lower())

    def _cache_get(self, key: str) -> Optional[VerifiedSourceItem]:
        entry = self._cache.get(key)
        if entry is None:
            return None
        expires_at, item = entry
        if time.monotonic() >= expires_at:
            self._cache.pop(key, None)
            return None
        self._cache.move_to_end(key)
        return item

    def _cache_set(self, key: str, item: VerifiedSourceItem) -> None:
        if item.status == "ERROR":
            return
        self._cache[key] = (time.monotonic() + self.CACHE_TTL_SECONDS, item)
        self._cache.move_to_end(key)
        while len(self._cache) > self.CACHE_MAX_ENTRIES:
            self._cache.popitem(last=False)

    def _openalex_params(self, extra: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        params: Dict[str, Any] = dict(extra or {})
        if self.mailto:
            params["mailto"] = self.mailto
        if self.openalex_api_key:
            params["api_key"] = self.openalex_api_key
        return params

    @staticmethod
    def _normalize_ascii(text: str) -> str:
        s = text.lower().replace("đ", "d")
        s = unicodedata.normalize("NFKD", s)
        return "".join(ch for ch in s if not unicodedata.combining(ch))

    @staticmethod
    def extract_doi(text: str) -> Optional[str]:
        match = DOI_REGEX.search(text)
        if not match:
            return None
        doi = match.group(1).rstrip(".,; ")
        # trim unbalanced trailing closing brackets from wrapped citations like (doi:10.1000/xyz)
        while doi.endswith(")") and doi.count(")") > doi.count("("):
            doi = doi[:-1].rstrip(".,; ")
        while doi.endswith("]") and doi.count("]") > doi.count("["):
            doi = doi[:-1].rstrip(".,; ")
        return doi or None

    @staticmethod
    def extract_year(text: str) -> Optional[int]:
        """prefer parenthesized APA year or trailing publication year over years inside titles, DOIs, or page ranges"""
        cleaned = DOI_REGEX.sub("", text)
        cleaned = re.sub(r"\bpp?\.?\s*\d+(?:\s*[-–—]\s*\d+)?", "", cleaned, flags=re.IGNORECASE)
        m_paren = PAREN_YEAR_REGEX.search(cleaned)
        if m_paren:
            return int(m_paren.group(1))
        all_years = YEAR_REGEX.findall(cleaned)
        if all_years:
            return int(all_years[-1])
        return None

    @staticmethod
    def clean_citation_text(text: str) -> str:
        """strip leading bracket or list numbers (e.g. [1])"""
        cleaned = re.sub(r'^\s*(?:\[\d+\]|\d+[\.\)])\s*', '', text)
        return cleaned.strip()

    @staticmethod
    def is_local_or_legal_doc(text: str) -> bool:
        """true for domestic legal documents or university theses (avoids 'định luật')"""
        lower = text.lower()
        return any(pat.search(lower) for pat in LOCAL_DOC_PATTERNS)

    @staticmethod
    def _content_tokens(text: str) -> set:
        raw = set(re.findall(r"\b\w{3,}\b", text.lower()))
        filtered = raw - TITLE_STOPWORDS
        return filtered if filtered else raw

    @classmethod
    def calculate_title_containment(cls, ref_text: str, candidate_title: str) -> float:
        """whole-word token overlap ratio between candidate title and reference text"""
        cand_tokens = cls._content_tokens(candidate_title)
        if not cand_tokens:
            return 0.0
        ref_tokens = cls._content_tokens(ref_text)
        matched = len(cand_tokens & ref_tokens)
        return matched / len(cand_tokens)

    @classmethod
    def check_author_presence(cls, ref_text: str, authors: List[str]) -> bool:
        """word-boundary unaccented surname match against reference text"""
        ref_norm = cls._normalize_ascii(ref_text)
        for a in authors:
            if not a:
                continue
            raw_surname = a.split(",", 1)[0].strip() if "," in a else a.strip().split()[-1]
            surname = re.sub(r"[^a-z0-9-]+", "", cls._normalize_ascii(raw_surname))
            if len(surname) >= 2 and re.search(rf"\b{re.escape(surname)}\b", ref_norm):
                return True
        return False

    @classmethod
    def _extract_item_fields(cls, item: Dict[str, Any]) -> Tuple[str, List[str], Optional[int], Optional[str], Optional[str]]:
        raw_titles = item.get("title")
        title_list = raw_titles if isinstance(raw_titles, list) else ([raw_titles] if isinstance(raw_titles, str) else [])
        matched_title = str(title_list[0]) if title_list and title_list[0] else ""

        raw_authors = item.get("author")
        author_objs = raw_authors if isinstance(raw_authors, list) else []
        authors = [
            a.get("family") or a.get("name") or ""
            for a in author_objs
            if isinstance(a, dict)
        ]
        authors = [a for a in authors if a]

        matched_year = cls._extract_matched_year(item)

        raw_venues = item.get("container-title")
        venues = raw_venues if isinstance(raw_venues, list) else ([raw_venues] if isinstance(raw_venues, str) else [])
        matched_venue = str(venues[0]) if venues and venues[0] else None

        doi = item.get("DOI") or None
        return matched_title, authors, matched_year, matched_venue, doi

    @classmethod
    def _score_candidate(cls, clean_text: str, ref_year: Optional[int], item: Dict[str, Any]) -> float:
        matched_title, authors, matched_year, _, _ = cls._extract_item_fields(item)
        if not matched_title:
            return 0.0
        containment = cls.calculate_title_containment(clean_text, matched_title)
        score = containment * 0.7
        if cls.check_author_presence(clean_text, authors):
            score += 0.25
        if ref_year and matched_year and abs(ref_year - matched_year) <= 2:
            score += 0.05
        return score

    @classmethod
    def _pick_best_candidate(cls, query_str: str, items: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not items:
            return None
        ref_year = cls.extract_year(query_str)
        best = items[0]
        best_score = cls._score_candidate(query_str, ref_year, best)
        for cand in items[1:]:
            sc = cls._score_candidate(query_str, ref_year, cand)
            if sc > best_score:
                best = cand
                best_score = sc
        return best

    async def _get_json_with_retry(
        self,
        client: httpx.AsyncClient,
        url: str,
        params: Optional[Dict[str, Any]] = None,
        label: str = "Upstream",
    ) -> Optional[Dict[str, Any]]:
        """fetch JSON with exponential backoff + jitter on 429, 5xx, and transient timeouts"""
        retryable_statuses = {429, 502, 503, 504}
        for attempt in range(self.MAX_RETRY_ATTEMPTS):
            has_next = attempt < self.MAX_RETRY_ATTEMPTS - 1
            try:
                res = await client.get(url, params=params, headers=self.headers, timeout=8.0)
                if res.status_code == 200:
                    return res.json()
                if res.status_code == 404:
                    return None
                if res.status_code in retryable_statuses and has_next:
                    retry_after = res.headers.get("Retry-After") if hasattr(res, "headers") else None
                    delay = 0.7 * (2 ** attempt) + random.uniform(0.15, 0.45)
                    if retry_after:
                        try:
                            parsed = float(retry_after)
                            delay = min(2.5, max(0.01, parsed))
                            if delay >= 0.2:
                                delay += random.uniform(0.05, 0.25)
                        except ValueError:
                            pass
                    await asyncio.sleep(delay)
                    continue
                if res.status_code == 429 or res.status_code >= 500:
                    _upstream_error_flag.set(True)
                    logger.warning("%s lookup HTTP %s", label, res.status_code)
                return None
            except (httpx.TimeoutException, httpx.NetworkError) as exc:
                if has_next:
                    await asyncio.sleep(0.6 * (2 ** attempt) + random.uniform(0.1, 0.35))
                    continue
                _upstream_error_flag.set(True)
                logger.warning("%s lookup failed: %s", label, exc)
                return None
            except Exception as exc:
                _upstream_error_flag.set(True)
                logger.warning("%s lookup failed: %s", label, exc)
                return None
        return None

    async def _query_crossref_doi(self, client: httpx.AsyncClient, doi: str) -> Optional[Dict[str, Any]]:
        encoded_doi = quote(doi, safe="/")
        url = f"https://api.crossref.org/works/{encoded_doi}"
        params = {"mailto": self.mailto} if self.mailto else None
        data = await self._get_json_with_retry(client, url, params=params, label="Crossref DOI")
        return data.get("message") if isinstance(data, dict) else None

    async def _query_crossref_bibliographic(self, client: httpx.AsyncClient, query_str: str) -> Optional[Dict[str, Any]]:
        url = "https://api.crossref.org/works"
        params: Dict[str, Any] = {"query.bibliographic": query_str[:250], "rows": 5}
        if self.mailto:
            params["mailto"] = self.mailto
        data = await self._get_json_with_retry(client, url, params=params, label="Crossref bibliographic")
        items = data.get("message", {}).get("items", []) if isinstance(data, dict) else []
        return self._pick_best_candidate(query_str, items)

    @staticmethod
    def _normalize_openalex_work(work: Dict[str, Any]) -> Dict[str, Any]:
        authorships = work.get("authorships") or []
        authors = [
            (a.get("author") or {}).get("display_name") or ""
            for a in authorships
            if isinstance(a, dict)
        ]
        raw_doi = work.get("doi") or ""
        primary_loc = work.get("primary_location") or {}
        source_obj = primary_loc.get("source") or {}
        venue_name = source_obj.get("display_name") or ""
        return {
            "title": [work.get("title") or ""],
            "author": [{"family": a} for a in authors if a],
            "issued": {"date-parts": [[work.get("publication_year")]]},
            "DOI": raw_doi.replace("https://doi.org/", ""),
            "container-title": [venue_name] if venue_name else [],
        }

    async def _query_openalex_doi(self, client: httpx.AsyncClient, doi: str) -> Optional[Dict[str, Any]]:
        """lookup exact DOI in OpenAlex (covers DataCite/arXiv DOIs absent from Crossref)"""
        encoded_doi = quote(doi, safe="/")
        url = f"https://api.openalex.org/works/https://doi.org/{encoded_doi}"
        data = await self._get_json_with_retry(client, url, params=self._openalex_params(), label="OpenAlex DOI")
        if isinstance(data, dict) and data.get("title"):
            return self._normalize_openalex_work(data)
        return None

    async def _query_openalex(self, client: httpx.AsyncClient, query_str: str) -> Optional[Dict[str, Any]]:
        url = "https://api.openalex.org/works"
        params = self._openalex_params({"search": query_str[:200], "per_page": 5})
        data = await self._get_json_with_retry(client, url, params=params, label="OpenAlex")
        results = data.get("results", []) if isinstance(data, dict) else []
        normalized = [self._normalize_openalex_work(w) for w in results if isinstance(w, dict)]
        return self._pick_best_candidate(query_str, normalized)

    @staticmethod
    def _extract_matched_year(matched_item: Dict[str, Any]) -> Optional[int]:
        issued = matched_item.get("issued")
        if not isinstance(issued, dict):
            return None
        date_parts = issued.get("date-parts")
        if not isinstance(date_parts, list) or not date_parts:
            return None
        first_part = date_parts[0]
        if not isinstance(first_part, list) or not first_part or first_part[0] is None:
            return None
        try:
            return int(first_part[0])
        except (TypeError, ValueError):
            return None

    async def verify_single_citation(
        self,
        client: httpx.AsyncClient,
        index: int,
        raw_text: str,
        semaphore: Optional[asyncio.Semaphore] = None
    ) -> VerifiedSourceItem:
        """verify one bibliography entry via Crossref and OpenAlex"""
        clean_text = self.clean_citation_text(raw_text)
        cache_key = self._cache_key(clean_text)
        cached = self._cache_get(cache_key)
        if cached is not None:
            return cached.model_copy(update={"index": index, "raw_text": raw_text})

        sem = semaphore or asyncio.Semaphore(self.max_concurrency)
        async with sem:
            _upstream_error_flag.set(False)
            try:
                ref_doi = self.extract_doi(clean_text)
                ref_year = self.extract_year(clean_text)

                matched_item = None

                # exact DOI lookup first (Crossref, then OpenAlex for DataCite/arXiv DOIs)
                if ref_doi:
                    matched_item = await self._query_crossref_doi(client, ref_doi)
                    if not matched_item:
                        matched_item = await self._query_openalex_doi(client, ref_doi)

                # query Crossref bibliographic and OpenAlex even for local-looking titles before falling back
                if not matched_item:
                    cr_item = await self._query_crossref_bibliographic(client, clean_text)
                    cr_score = self._score_candidate(clean_text, ref_year, cr_item) if cr_item else 0.0
                    matched_item = cr_item
                    if cr_score < 0.70:
                        oa_item = await self._query_openalex(client, clean_text)
                        if oa_item:
                            oa_score = self._score_candidate(clean_text, ref_year, oa_item)
                            if matched_item is None or oa_score > cr_score:
                                matched_item = oa_item

                had_upstream_error = _upstream_error_flag.get()

                if not matched_item:
                    if had_upstream_error:
                        return VerifiedSourceItem(
                            index=index,
                            raw_text=raw_text,
                            status="ERROR",
                            confidence=0.0,
                            remark_code="lookup_error",
                            remarks=["Không thể kết nối tới Crossref/OpenAlex hoặc bị giới hạn tần suất (429/timeout). Vui lòng thử lại."]
                        )
                    if self.is_local_or_legal_doc(clean_text):
                        result_item = VerifiedSourceItem(
                            index=index,
                            raw_text=raw_text,
                            status="LOCAL_OR_UNINDEXED",
                            confidence=0.5,
                            remark_code="local_doc",
                            remarks=["Tài liệu văn bản pháp quy hoặc nguồn nội bộ tiếng Việt, không thuộc danh mục DOI quốc tế."]
                        )
                        self._cache_set(cache_key, result_item)
                        return result_item
                    result_item = VerifiedSourceItem(
                        index=index,
                        raw_text=raw_text,
                        status="NOT_FOUND",
                        confidence=0.0,
                        remark_code="not_found",
                        remarks=["Không tìm thấy bài báo nào khớp trên Crossref và OpenAlex. Cần kiểm tra lại tính xác thực của nguồn."]
                    )
                    self._cache_set(cache_key, result_item)
                    return result_item

                matched_title, authors, matched_year, matched_venue, doi = self._extract_item_fields(matched_item)
                doi_url = f"https://doi.org/{doi}" if doi else None

                containment = self.calculate_title_containment(clean_text, matched_title)
                title_token_count = len(self._content_tokens(matched_title))
                author_matched = self.check_author_presence(clean_text, authors)
                short_title = title_token_count <= 3

                remarks: List[str] = []
                remark_code: Optional[str] = None

                if ref_doi and ref_doi.lower() == (doi or "").lower():
                    if matched_title and containment < 0.30 and not author_matched:
                        status = "SUSPICIOUS"
                        confidence = round(max(containment, 0.35), 2)
                        remark_code = "doi_content_mismatch"
                        remarks.append("Mã DOI tồn tại nhưng tiêu đề và tác giả không khớp với trích dẫn trong bài.")
                    elif ref_year and matched_year and abs(ref_year - matched_year) > 2:
                        status = "SUSPICIOUS"
                        confidence = 0.7
                        remark_code = "year_mismatch"
                        remarks.append(f"Mã DOI khớp nhưng năm xuất bản lệch: bài viết ghi {ref_year}, thực tế xuất bản {matched_year}.")
                    else:
                        status = "VERIFIED"
                        confidence = 1.0
                        remark_code = "doi_verified"
                        remarks.append("Xác thực tuyệt đối thông qua mã DOI chuẩn quốc tế.")
                elif containment >= (0.99 if short_title else 0.60):
                    author_bonus = 0.3 if author_matched else 0.0
                    confidence = min(round(0.7 * containment + author_bonus, 2), 1.0)

                    if authors and not author_matched:
                        if short_title:
                            status = "LOCAL_OR_UNINDEXED" if self.is_local_or_legal_doc(clean_text) else "NOT_FOUND"
                            confidence = 0.4 if status == "LOCAL_OR_UNINDEXED" else 0.0
                            remark_code = "local_doc" if status == "LOCAL_OR_UNINDEXED" else "not_found"
                            remarks.append(
                                "Tài liệu quy phạm hoặc giáo trình nội bộ chưa được định danh quốc tế."
                                if status == "LOCAL_OR_UNINDEXED"
                                else "Không tìm thấy ấn phẩm khoa học chính thống nào khớp với nguồn trích dẫn này."
                            )
                        else:
                            status = "SUSPICIOUS"
                            confidence = round(0.6 * containment, 2)
                            remark_code = "author_mismatch"
                            remarks.append("Tiêu đề khớp nhưng tác giả không khớp với thông tin trên cơ sở dữ liệu.")
                    elif ref_year and matched_year and abs(ref_year - matched_year) > 2:
                        status = "SUSPICIOUS"
                        remark_code = "year_mismatch"
                        remarks.append(f"Tiêu đề khớp nhưng năm xuất bản lệch: bài viết ghi {ref_year}, thực tế xuất bản {matched_year}.")
                    else:
                        status = "VERIFIED"
                        remark_code = "title_verified"
                        remarks.append("Xác thực thành công tiêu đề và thông tin bài báo trên cơ sở dữ liệu học thuật.")
                elif containment >= 0.30 and (not short_title or author_matched):
                    if self.is_local_or_legal_doc(clean_text):
                        status = "LOCAL_OR_UNINDEXED"
                        confidence = 0.4
                        remark_code = "local_doc"
                        remarks.append("Tài liệu quy phạm hoặc giáo trình nội bộ chưa được định danh quốc tế.")
                    else:
                        status = "SUSPICIOUS"
                        confidence = round(containment, 2)
                        remark_code = "near_match"
                        remarks.append("Tìm thấy tài liệu có tiêu đề gần giống nhưng chưa trùng khớp hoàn toàn.")
                else:
                    if had_upstream_error:
                        status = "ERROR"
                        confidence = 0.0
                        remark_code = "lookup_error"
                        remarks.append("Không thể kết nối tới Crossref/OpenAlex hoặc bị giới hạn tần suất (429/timeout). Vui lòng thử lại.")
                    elif self.is_local_or_legal_doc(clean_text):
                        status = "LOCAL_OR_UNINDEXED"
                        confidence = 0.4
                        remark_code = "local_doc"
                        remarks.append("Tài liệu quy phạm hoặc giáo trình nội bộ chưa được định danh quốc tế.")
                    else:
                        status = "NOT_FOUND"
                        confidence = 0.0
                        remark_code = "not_found"
                        remarks.append("Không tìm thấy ấn phẩm khoa học chính thống nào khớp với nguồn trích dẫn này.")

                # clear unrelated candidate metadata when result is not verified or suspicious
                keep_metadata = status in ("VERIFIED", "SUSPICIOUS")
                result_item = VerifiedSourceItem(
                    index=index,
                    raw_text=raw_text,
                    status=status,
                    confidence=confidence,
                    matched_title=(matched_title or None) if keep_metadata else None,
                    matched_authors=authors[:5] if keep_metadata else [],
                    matched_year=matched_year if keep_metadata else None,
                    matched_venue=(matched_venue or None) if keep_metadata else None,
                    doi=doi if keep_metadata else None,
                    doi_url=doi_url if keep_metadata else None,
                    remark_code=remark_code,
                    remarks=remarks
                )
                self._cache_set(cache_key, result_item)
                return result_item
            except Exception as exc:
                logger.warning("Citation verification failed for item #%s: %s", index, exc)
                return VerifiedSourceItem(
                    index=index,
                    raw_text=raw_text,
                    status="ERROR",
                    confidence=0.0,
                    remark_code="lookup_error",
                    remarks=["Lỗi khi đối chiếu nguồn trích dẫn này với cơ sở dữ liệu học thuật."]
                )

    async def verify_citations(self, references: List[str]) -> CitationVerificationReport:
        bounded_refs = references[:MAX_REFERENCES_PER_REQUEST]
        if len(references) > MAX_REFERENCES_PER_REQUEST:
            logger.warning("Citation batch exceeded %s entries; truncating", MAX_REFERENCES_PER_REQUEST)

        semaphore = asyncio.Semaphore(self.max_concurrency)
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.BATCH_TIMEOUT_SECONDS

        async def _run_bounded(client: httpx.AsyncClient, idx: int, ref: str) -> VerifiedSourceItem:
            remaining = deadline - loop.time()
            if remaining <= 0:
                return VerifiedSourceItem(
                    index=idx,
                    raw_text=ref,
                    status="ERROR",
                    confidence=0.0,
                    remark_code="lookup_timeout",
                    remarks=["Hết thời gian chờ đối chiếu lô trích dẫn. Vui lòng thử lại."]
                )
            try:
                return await asyncio.wait_for(
                    self.verify_single_citation(client, idx, ref, semaphore=semaphore),
                    timeout=remaining,
                )
            except asyncio.TimeoutError:
                return VerifiedSourceItem(
                    index=idx,
                    raw_text=ref,
                    status="ERROR",
                    confidence=0.0,
                    remark_code="lookup_timeout",
                    remarks=["Hết thời gian chờ đối chiếu lô trích dẫn. Vui lòng thử lại."]
                )

        async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
            tasks = [_run_bounded(client, idx, ref) for idx, ref in enumerate(bounded_refs, start=1)]
            items = await asyncio.gather(*tasks)

        verified_count = sum(1 for i in items if i.status == "VERIFIED")
        suspicious_count = sum(1 for i in items if i.status == "SUSPICIOUS")
        not_found_count = sum(1 for i in items if i.status == "NOT_FOUND")
        local_count = sum(1 for i in items if i.status == "LOCAL_OR_UNINDEXED")
        error_count = sum(1 for i in items if i.status == "ERROR")

        return CitationVerificationReport(
            total_checked=len(items),
            verified_count=verified_count,
            suspicious_count=suspicious_count,
            not_found_count=not_found_count,
            local_or_unindexed_count=local_count,
            error_count=error_count,
            items=list(items)
        )

    def extract_references_from_docx(self, doc_source: BinaryIO) -> List[str]:
        doc = Document(doc_source)
        paragraphs = doc.paragraphs
        _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
        bib_start_idx = -1

        for idx, p in enumerate(paragraphs):
            t = get_visible_text(p._p).strip()
            if is_bibliography_heading(p, t, cover_set=cover_set, p_idx=idx + 1):
                bib_start_idx = idx
                break

        if bib_start_idx == -1:
            sdt_found, sdt_entries, _ = extract_sdt_bibliography(doc)
            if not sdt_found:
                return []
            if len(sdt_entries) > MAX_REFERENCES_PER_REQUEST:
                logger.warning("Bibliography entries exceeded %s; truncating", MAX_REFERENCES_PER_REQUEST)
                return sdt_entries[:MAX_REFERENCES_PER_REQUEST]
            return sdt_entries

        bib_end_idx = len(paragraphs)
        references = []
        for idx in range(bib_start_idx + 1, len(paragraphs)):
            p = paragraphs[idx]
            t = get_visible_text(p._p).strip()
            if not t or is_toc_or_index_entry(p, t):
                continue
            if is_appendix_heading(p, t):
                bib_end_idx = idx
                break
            if len(references) >= MAX_REFERENCES_PER_REQUEST:
                logger.warning("Bibliography entries exceeded %s; truncating", MAX_REFERENCES_PER_REQUEST)
                break
            references.append(t)

        # also read 2-column or tabular bibliography rows placed under the bibliography heading
        for _, row_txt in extract_bibliography_tables_after(doc, bib_start_idx, bib_end_idx):
            if len(references) >= MAX_REFERENCES_PER_REQUEST:
                logger.warning("Bibliography entries exceeded %s; truncating", MAX_REFERENCES_PER_REQUEST)
                break
            references.append(row_txt)

        return references

    async def verify_document_citations(self, doc_stream: BinaryIO) -> CitationVerificationReport:
        refs = await run_in_threadpool(self.extract_references_from_docx, doc_stream)
        return await self.verify_citations(refs)

citation_source_verifier = CitationSourceVerifier()
