import re
import asyncio
from typing import List, Optional, Dict, Any, BinaryIO
import httpx
from docx import Document

from backend.app.models.report_models import (
    VerifiedSourceItem,
    CitationVerificationReport
)

DOI_REGEX = re.compile(r'(?:doi\.org/|doi:\s*)(10\.\d{4,9}/[-._;()/:A-Za-z0-9]+)', re.IGNORECASE)
YEAR_REGEX = re.compile(r'\b(19\d{2}|20\d{2})\b')
LOCAL_DOC_KEYWORDS = [
    "nghị định", "quyết định", "thông tư", "luật", "bộ giáo dục",
    "đại học cần thơ", "đhct", "luận văn", "tiểu luận", "giáo trình",
    "báo cáo đề tài", "kỷ yếu", "ubnd", "chính phủ"
]

class CitationSourceVerifier:
    """Verifies existence and metadata of cited bibliographic literature via external academic APIs."""

    def __init__(self, user_agent: str = "DocxInspector/1.0 (mailto:admin@example.com)"):
        self.headers = {"User-Agent": user_agent}
        self.semaphore = asyncio.Semaphore(5)

    @staticmethod
    def extract_doi(text: str) -> Optional[str]:
        """Extract Digital Object Identifier (DOI) if present in citation text."""
        match = DOI_REGEX.search(text)
        if match:
            return match.group(1).rstrip(".,; ")
        return None

    @staticmethod
    def extract_year(text: str) -> Optional[int]:
        """Extract 4-digit publication year if present."""
        match = YEAR_REGEX.search(text)
        if match:
            return int(match.group(1))
        return None

    @staticmethod
    def clean_citation_text(text: str) -> str:
        """Strip leading bracket numbers (e.g. [1]) or numbered list prefixes."""
        cleaned = re.sub(r'^\s*(?:\[\d+\]|\d+[\.\)])\s*', '', text)
        return cleaned.strip()

    @staticmethod
    def is_local_or_legal_doc(text: str) -> bool:
        """Detect whether text represents a domestic government decree or university thesis."""
        lower = text.lower()
        return any(kw in lower for kw in LOCAL_DOC_KEYWORDS)

    @staticmethod
    def calculate_title_containment(ref_text: str, candidate_title: str) -> float:
        """Calculate token containment ratio between candidate title and reference text."""
        ref_tokens = set(re.findall(r'\b\w{3,}\b', ref_text.lower()))
        cand_tokens = set(re.findall(r'\b\w{3,}\b', candidate_title.lower()))
        if not cand_tokens:
            return 0.0

        matched = 0
        for ct in cand_tokens:
            if any(ct in rt or rt in ct for rt in ref_tokens):
                matched += 1
        return matched / len(cand_tokens)

    @staticmethod
    def check_author_presence(ref_text: str, authors: List[str]) -> bool:
        """Check if any author surname is present in the citation text."""
        ref_lower = ref_text.lower()
        for a in authors:
            if not a:
                continue
            surname = a.split()[-1].lower() if " " in a else a.lower()
            if len(surname) >= 3 and surname in ref_lower:
                return True
        return False

    async def _query_crossref_doi(self, client: httpx.AsyncClient, doi: str) -> Optional[Dict[str, Any]]:
        """Fetch exact record by DOI from Crossref."""
        url = f"https://api.crossref.org/works/{doi}"
        try:
            res = await client.get(url, headers=self.headers, timeout=6.0)
            if res.status_code == 200:
                return res.json().get("message")
        except Exception:
            pass
        return None

    async def _query_crossref_bibliographic(self, client: httpx.AsyncClient, query_str: str) -> Optional[Dict[str, Any]]:
        """Query Crossref by bibliographic string."""
        url = "https://api.crossref.org/works"
        params = {"query.bibliographic": query_str[:250], "rows": 2}
        try:
            res = await client.get(url, params=params, headers=self.headers, timeout=6.0)
            if res.status_code == 200:
                items = res.json().get("message", {}).get("items", [])
                if items:
                    return items[0]
        except Exception:
            pass
        return None

    async def _query_openalex(self, client: httpx.AsyncClient, query_str: str) -> Optional[Dict[str, Any]]:
        """Fallback query via OpenAlex academic API."""
        url = "https://api.openalex.org/works"
        params = {"search": query_str[:200], "per_page": 2}
        try:
            res = await client.get(url, params=params, headers=self.headers, timeout=6.0)
            if res.status_code == 200:
                results = res.json().get("results", [])
                if results:
                    top = results[0]
                    authors = [
                        a.get("author", {}).get("display_name", "")
                        for a in top.get("authorships", [])
                    ]
                    return {
                        "title": [top.get("title", "")],
                        "author": [{"family": a} for a in authors],
                        "issued": {"date-parts": [[top.get("publication_year")]]},
                        "DOI": top.get("doi", "").replace("https://doi.org/", ""),
                        "container-title": [top.get("primary_location", {}).get("source", {}).get("display_name", "")]
                    }
        except Exception:
            pass
        return None

    async def verify_single_citation(
        self,
        client: httpx.AsyncClient,
        index: int,
        raw_text: str
    ) -> VerifiedSourceItem:
        """Verify an individual bibliographic entry against Crossref and OpenAlex."""
        async with self.semaphore:
            clean_text = self.clean_citation_text(raw_text)
            ref_doi = self.extract_doi(clean_text)
            ref_year = self.extract_year(clean_text)

            matched_item = None

            # 1. Attempt exact lookup if DOI is provided
            if ref_doi:
                matched_item = await self._query_crossref_doi(client, ref_doi)

            # Domestic legal regulations / Vietnamese university theses without DOI should not be
            # flagged as suspicious via partial keyword overlap against unrelated foreign papers.
            if not matched_item and not ref_doi and self.is_local_or_legal_doc(clean_text):
                return VerifiedSourceItem(
                    index=index,
                    raw_text=raw_text,
                    status="LOCAL_OR_UNINDEXED",
                    confidence=0.5,
                    remarks=["Tài liệu văn bản pháp quy hoặc nguồn nội bộ tiếng Việt, không thuộc danh mục DOI quốc tế."]
                )

            # 2. Bibliographic query via Crossref
            if not matched_item:
                matched_item = await self._query_crossref_bibliographic(client, clean_text)

            # 3. Fallback to OpenAlex
            if not matched_item:
                matched_item = await self._query_openalex(client, clean_text)

            # Evaluate lookup results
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

            # Extract metadata fields from match
            title_list = matched_item.get("title", [])
            matched_title = title_list[0] if title_list else ""
            
            author_objs = matched_item.get("author", [])
            authors = [
                a.get("family") or a.get("name") or ""
                for a in author_objs
                if isinstance(a, dict)
            ]
            authors = [a for a in authors if a]

            date_parts = matched_item.get("issued", {}).get("date-parts", [[None]])[0]
            matched_year = date_parts[0] if date_parts and date_parts[0] else None

            venues = matched_item.get("container-title", [])
            matched_venue = venues[0] if venues else None

            doi = matched_item.get("DOI")
            doi_url = f"https://doi.org/{doi}" if doi else None

            # Calculate match metrics
            containment = self.calculate_title_containment(clean_text, matched_title)
            author_matched = self.check_author_presence(clean_text, authors)

            remarks = []
            
            # Direct DOI match
            if ref_doi and ref_doi.lower() == (doi or "").lower():
                status = "VERIFIED"
                confidence = 1.0
                remarks.append("Xác thực tuyệt đối thông qua mã DOI chuẩn quốc tế.")
            elif containment >= 0.60:
                author_bonus = 0.3 if author_matched else 0.0
                confidence = min(round(0.7 * containment + author_bonus, 2), 1.0)
                
                # Check year deviation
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

    async def verify_citations(self, references: List[str]) -> CitationVerificationReport:
        """Verify an array of citation strings concurrently."""
        tasks = []
        async with httpx.AsyncClient(timeout=8.0) as client:
            for idx, ref in enumerate(references, start=1):
                tasks.append(self.verify_single_citation(client, idx, ref))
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
        """Parse raw bibliographic reference strings from a Word DOCX document."""
        doc = Document(doc_source)
        bib_start_idx = -1
        
        for idx, p in enumerate(doc.paragraphs):
            t = p.text.strip()
            if re.match(r"^(TÀI LIỆU THAM KHẢO|REFERENCES)", t, re.IGNORECASE):
                bib_start_idx = idx
                break

        if bib_start_idx == -1:
            return []

        references = []
        for p in doc.paragraphs[bib_start_idx + 1:]:
            t = p.text.strip()
            if t:
                references.append(t)

        return references

    async def verify_document_citations(self, doc_stream: BinaryIO) -> CitationVerificationReport:
        """Extract and verify references directly from a DOCX binary stream."""
        refs = self.extract_references_from_docx(doc_stream)
        return await self.verify_citations(refs)

citation_source_verifier = CitationSourceVerifier()
