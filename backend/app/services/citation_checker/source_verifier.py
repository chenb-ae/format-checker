import re
import os
import asyncio
import logging
from typing import List, Optional, Dict, Any, BinaryIO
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
)

logger = logging.getLogger(__name__)

DOI_REGEX = re.compile(r'(?:doi\.org/|doi:\s*)(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)', re.IGNORECASE)
YEAR_REGEX = re.compile(r'\b(19\d{2}|20\d{2})\b')
STRIP_PREFIX_RE = re.compile(
    r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]?|\d+(?:\.\d+)*\s*[:\.\-–—]?)\s*",
    re.IGNORECASE,
)
LOCAL_DOC_KEYWORDS = [
    "nghị định", "quyết định", "thông tư", "luật", "bộ giáo dục",
    "đại học cần thơ", "đhct", "luận văn", "tiểu luận", "giáo trình",
    "báo cáo đề tài", "kỷ yếu", "ubnd", "chính phủ"
]
TITLE_STOPWORDS = {
    "the", "and", "for", "with", "from", "that", "this", "into", "using",
    "based", "via", "over", "under", "between", "among", "through", "about",
    "của", "và", "các", "những", "cho", "trong", "trên", "với", "từ", "đến",
    "một", "theo", "tại", "về", "qua", "bằng", "khi", "sau", "trước", "như",
}

class CitationSourceVerifier:
    """verify bibliography references against Crossref and OpenAlex"""

    def __init__(self, user_agent: Optional[str] = None):
        if user_agent is None:
            mailto = os.getenv("CROSSREF_MAILTO", "contact@formatcheck.me").strip() or "contact@formatcheck.me"
            user_agent = f"DocxInspector/1.0 (mailto:{mailto})"
        self.headers = {"User-Agent": user_agent}
        self.max_concurrency = 5

    @staticmethod
    def extract_doi(text: str) -> Optional[str]:
        match = DOI_REGEX.search(text)
        if match:
            return match.group(1).rstrip(".,; ")
        return None

    @staticmethod
    def extract_year(text: str) -> Optional[int]:
        match = YEAR_REGEX.search(text)
        if match:
            return int(match.group(1))
        return None

    @staticmethod
    def clean_citation_text(text: str) -> str:
        """strip leading bracket or list numbers (e.g. [1])"""
        cleaned = re.sub(r'^\s*(?:\[\d+\]|\d+[\.\)])\s*', '', text)
        return cleaned.strip()

    @staticmethod
    def is_local_or_legal_doc(text: str) -> bool:
        """true for domestic legal documents or university theses"""
        lower = text.lower()
        return any(kw in lower for kw in LOCAL_DOC_KEYWORDS)

    @staticmethod
    def calculate_title_containment(ref_text: str, candidate_title: str) -> float:
        """whole-word token overlap ratio between candidate title and reference text"""
        raw_ref = set(re.findall(r"\b\w{3,}\b", ref_text.lower()))
        raw_cand = set(re.findall(r"\b\w{3,}\b", candidate_title.lower()))
        if not raw_cand:
            return 0.0

        cand_tokens = raw_cand - TITLE_STOPWORDS
        ref_tokens = raw_ref - TITLE_STOPWORDS
        if not cand_tokens:
            cand_tokens = raw_cand
            ref_tokens = raw_ref

        matched = len(cand_tokens & ref_tokens)
        return matched / len(cand_tokens)

    @staticmethod
    def check_author_presence(ref_text: str, authors: List[str]) -> bool:
        ref_lower = ref_text.lower()
        for a in authors:
            if not a:
                continue
            surname = a.split()[-1].lower() if " " in a else a.lower()
            if len(surname) >= 3 and surname in ref_lower:
                return True
        return False

    async def _query_crossref_doi(self, client: httpx.AsyncClient, doi: str) -> Optional[Dict[str, Any]]:
        url = f"https://api.crossref.org/works/{doi}"
        try:
            res = await client.get(url, headers=self.headers, timeout=6.0)
            if res.status_code == 200:
                return res.json().get("message")
        except Exception as exc:
            logger.warning("Crossref DOI lookup failed: %s", exc)
        return None

    async def _query_crossref_bibliographic(self, client: httpx.AsyncClient, query_str: str) -> Optional[Dict[str, Any]]:
        url = "https://api.crossref.org/works"
        params = {"query.bibliographic": query_str[:250], "rows": 2}
        try:
            res = await client.get(url, params=params, headers=self.headers, timeout=6.0)
            if res.status_code == 200:
                items = res.json().get("message", {}).get("items", [])
                if items:
                    return items[0]
        except Exception as exc:
            logger.warning("Crossref bibliographic lookup failed: %s", exc)
        return None

    async def _query_openalex(self, client: httpx.AsyncClient, query_str: str) -> Optional[Dict[str, Any]]:
        url = "https://api.openalex.org/works"
        params = {"search": query_str[:200], "per_page": 2}
        try:
            res = await client.get(url, params=params, headers=self.headers, timeout=6.0)
            if res.status_code == 200:
                results = res.json().get("results", [])
                if results:
                    top = results[0]
                    authorships = top.get("authorships") or []
                    authors = [
                        (a.get("author") or {}).get("display_name") or ""
                        for a in authorships
                        if isinstance(a, dict)
                    ]
                    raw_doi = top.get("doi") or ""
                    primary_loc = top.get("primary_location") or {}
                    source_obj = primary_loc.get("source") or {}
                    venue_name = source_obj.get("display_name") or ""
                    return {
                        "title": [top.get("title") or ""],
                        "author": [{"family": a} for a in authors if a],
                        "issued": {"date-parts": [[top.get("publication_year")]]},
                        "DOI": raw_doi.replace("https://doi.org/", ""),
                        "container-title": [venue_name] if venue_name else [],
                    }
        except Exception as exc:
            logger.warning("OpenAlex lookup failed: %s", exc)
        return None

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
        sem = semaphore or asyncio.Semaphore(self.max_concurrency)
        async with sem:
            try:
                clean_text = self.clean_citation_text(raw_text)
                ref_doi = self.extract_doi(clean_text)
                ref_year = self.extract_year(clean_text)

                matched_item = None

                # exact DOI lookup first
                if ref_doi:
                    matched_item = await self._query_crossref_doi(client, ref_doi)

                # skip fuzzy matching for local legal docs or theses without DOI to avoid false flags
                if not matched_item and not ref_doi and self.is_local_or_legal_doc(clean_text):
                    return VerifiedSourceItem(
                        index=index,
                        raw_text=raw_text,
                        status="LOCAL_OR_UNINDEXED",
                        confidence=0.5,
                        remarks=["Tài liệu văn bản pháp quy hoặc nguồn nội bộ tiếng Việt, không thuộc danh mục DOI quốc tế."]
                    )

                # fallback: Crossref bibliographic query
                if not matched_item:
                    matched_item = await self._query_crossref_bibliographic(client, clean_text)

                # fallback: OpenAlex
                if not matched_item:
                    matched_item = await self._query_openalex(client, clean_text)

                if not matched_item:
                    if self.is_local_or_legal_doc(clean_text):
                        return VerifiedSourceItem(
                            index=index,
                            raw_text=raw_text,
                            status="LOCAL_OR_UNINDEXED",
                            confidence=0.5,
                            remarks=["Tài liệu văn bản pháp quy hoặc nguồn nội bộ tiếng Việt, không thuộc danh mục DOI quốc tế."]
                        )
                    return VerifiedSourceItem(
                        index=index,
                        raw_text=raw_text,
                        status="NOT_FOUND",
                        confidence=0.0,
                        remarks=["Không tìm thấy bài báo nào khớp trên Crossref và OpenAlex. Cần kiểm tra lại tính xác thực của nguồn."]
                    )

                raw_titles = matched_item.get("title")
                title_list = raw_titles if isinstance(raw_titles, list) else ([raw_titles] if isinstance(raw_titles, str) else [])
                matched_title = str(title_list[0]) if title_list and title_list[0] else ""

                raw_authors = matched_item.get("author")
                author_objs = raw_authors if isinstance(raw_authors, list) else []
                authors = [
                    a.get("family") or a.get("name") or ""
                    for a in author_objs
                    if isinstance(a, dict)
                ]
                authors = [a for a in authors if a]

                matched_year = self._extract_matched_year(matched_item)

                raw_venues = matched_item.get("container-title")
                venues = raw_venues if isinstance(raw_venues, list) else ([raw_venues] if isinstance(raw_venues, str) else [])
                matched_venue = str(venues[0]) if venues and venues[0] else None

                doi = matched_item.get("DOI")
                doi_url = f"https://doi.org/{doi}" if doi else None

                containment = self.calculate_title_containment(clean_text, matched_title)
                author_matched = self.check_author_presence(clean_text, authors)

                remarks = []

                if ref_doi and ref_doi.lower() == (doi or "").lower():
                    status = "VERIFIED"
                    confidence = 1.0
                    remarks.append("Xác thực tuyệt đối thông qua mã DOI chuẩn quốc tế.")
                elif containment >= 0.60:
                    author_bonus = 0.3 if author_matched else 0.0
                    confidence = min(round(0.7 * containment + author_bonus, 2), 1.0)

                    if ref_year and matched_year and abs(ref_year - matched_year) > 2:
                        status = "SUSPICIOUS"
                        remarks.append(f"Tiêu đề khớp nhưng năm xuất bản lệch: bài viết ghi {ref_year}, thực tế xuất bản {matched_year}.")
                    else:
                        status = "VERIFIED"
                        remarks.append("Xác thực thành công tiêu đề và thông tin bài báo trên cơ sở dữ liệu học thuật.")
                elif containment >= 0.30:
                    if self.is_local_or_legal_doc(clean_text):
                        status = "LOCAL_OR_UNINDEXED"
                        confidence = 0.4
                        remarks.append("Tài liệu quy phạm hoặc giáo trình nội bộ chưa được định danh quốc tế.")
                    else:
                        status = "SUSPICIOUS"
                        confidence = round(containment, 2)
                        remarks.append("Tìm thấy tài liệu có tiêu đề gần giống nhưng chưa trùng khớp hoàn toàn.")
                else:
                    if self.is_local_or_legal_doc(clean_text):
                        status = "LOCAL_OR_UNINDEXED"
                        confidence = 0.4
                        remarks.append("Tài liệu quy phạm hoặc giáo trình nội bộ chưa được định danh quốc tế.")
                    else:
                        status = "NOT_FOUND"
                        confidence = round(containment, 2)
                        remarks.append("Không tìm thấy ấn phẩm khoa học chính thống nào khớp với nguồn trích dẫn này.")

                return VerifiedSourceItem(
                    index=index,
                    raw_text=raw_text,
                    status=status,
                    confidence=confidence,
                    matched_title=matched_title or None,
                    matched_authors=authors[:5],
                    matched_year=matched_year,
                    matched_venue=matched_venue or None,
                    doi=doi,
                    doi_url=doi_url,
                    remarks=remarks
                )
            except Exception as exc:
                logger.warning("Citation verification failed for item #%s: %s", index, exc)
                return VerifiedSourceItem(
                    index=index,
                    raw_text=raw_text,
                    status="ERROR",
                    confidence=0.0,
                    remarks=["Lỗi khi đối chiếu nguồn trích dẫn này với cơ sở dữ liệu học thuật."]
                )

    async def verify_citations(self, references: List[str]) -> CitationVerificationReport:
        bounded_refs = references[:MAX_REFERENCES_PER_REQUEST]
        if len(references) > MAX_REFERENCES_PER_REQUEST:
            logger.warning("Citation batch exceeded %s entries; truncating", MAX_REFERENCES_PER_REQUEST)

        semaphore = asyncio.Semaphore(self.max_concurrency)
        tasks = []
        async with httpx.AsyncClient(timeout=8.0) as client:
            for idx, ref in enumerate(bounded_refs, start=1):
                tasks.append(self.verify_single_citation(client, idx, ref, semaphore=semaphore))
            items = await asyncio.gather(*tasks)

        verified_count = sum(1 for i in items if i.status == "VERIFIED")
        suspicious_count = sum(1 for i in items if i.status == "SUSPICIOUS")
        not_found_count = sum(1 for i in items if i.status == "NOT_FOUND")
        local_count = sum(1 for i in items if i.status == "LOCAL_OR_UNINDEXED")

        return CitationVerificationReport(
            total_checked=len(items),
            verified_count=verified_count,
            suspicious_count=suspicious_count,
            not_found_count=not_found_count,
            local_or_unindexed_count=local_count,
            items=list(items)
        )

    def extract_references_from_docx(self, doc_source: BinaryIO) -> List[str]:
        doc = Document(doc_source)
        bib_start_idx = -1

        for idx, p in enumerate(doc.paragraphs):
            t = get_visible_text(p._p).strip()
            if not t or is_toc_or_index_entry(p, t):
                continue
            clean_t = STRIP_PREFIX_RE.sub("", t).strip()
            if re.match(r"^(TÀI\s+LIỆU\s+THAM\s+KHẢO|REFERENCES|BIBLIOGRAPHY)\b", clean_t, re.IGNORECASE):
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

        references = []
        for p in doc.paragraphs[bib_start_idx + 1:]:
            t = get_visible_text(p._p).strip()
            if not t or is_toc_or_index_entry(p, t):
                continue
            clean_after = STRIP_PREFIX_RE.sub("", t).strip()
            if re.match(r"^(PHỤ\s+LỤC|APPENDI(?:X|CES))\b", clean_after, re.IGNORECASE):
                break
            if len(references) >= MAX_REFERENCES_PER_REQUEST:
                logger.warning("Bibliography entries exceeded %s; truncating", MAX_REFERENCES_PER_REQUEST)
                break
            references.append(t)

        return references

    async def verify_document_citations(self, doc_stream: BinaryIO) -> CitationVerificationReport:
        refs = await run_in_threadpool(self.extract_references_from_docx, doc_stream)
        return await self.verify_citations(refs)

citation_source_verifier = CitationSourceVerifier()
