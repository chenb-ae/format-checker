import re
from typing import List, Set, Dict, Tuple
from docx import Document
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.docx_parser.style_extractor import is_toc_or_index_entry

class CitationInspector:
    """Inspects in-text citation consistency against the bibliography reference list."""

    @staticmethod
    def _parse_ieee_brackets(bracket_str: str) -> List[int]:
        """Parse bracketed citation strings such as [1, 2, 4-6] into integer reference IDs."""
        numbers = []
        inner = bracket_str.strip("[] \t")
        parts = inner.split(",")
        for p in parts:
            p = p.strip()
            if "-" in p:
                try:
                    start, end = p.split("-")
                    numbers.extend(range(int(start), int(end) + 1))
                except ValueError:
                    pass
            elif p.isdigit():
                numbers.append(int(p))
        return numbers

    @classmethod
    def inspect(cls, doc: Document, config: InspectionRuleConfig) -> List[IssueItem]:
        issues: List[IssueItem] = []
        rule = config.citation

        # Footnote citation style (e.g. Faculty of Law) is handled out-of-band
        if rule.style == "FOOTNOTE":
            return issues

        # 1. Partition document into Body text and Bibliography section
        bib_start_idx = -1
        strip_prefix_pattern = re.compile(
            r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]?|\d+(\.\d+)*\s*[:\.\-–—]?)\s*",
            re.IGNORECASE
        )
        for idx, p in enumerate(doc.paragraphs):
            t = p.text.strip()
            if not t or is_toc_or_index_entry(p, t):
                continue
            clean_t = strip_prefix_pattern.sub("", t).strip()
            if re.match(r"^(TÀI\s+LIỆU\s+THAM\s+KHẢO|REFERENCES|BIBLIOGRAPHY)\b", clean_t, re.IGNORECASE):
                bib_start_idx = idx
                break

        if bib_start_idx == -1:
            has_citations = any(re.search(rule.in_text_pattern, p.text) for p in doc.paragraphs)
            issues.append(IssueItem(
                category="CITATION",
                severity="ERROR" if has_citations else "WARNING",
                code="BIBLIOGRAPHY_SECTION_MISSING",
                message="Có trích dẫn trong bài nhưng thiếu đề mục 'TÀI LIỆU THAM KHẢO' (hoặc REFERENCES) ở cuối tài liệu." if has_citations else "Tài liệu chưa có đề mục 'TÀI LIỆU THAM KHẢO' (hoặc REFERENCES) ở cuối tài liệu.",
                expected="Tiêu đề 'TÀI LIỆU THAM KHẢO'",
                actual="Không tìm thấy",
                suggestion="Thêm tiêu đề 'TÀI LIỆU THAM KHẢO' kèm theo danh mục các tài liệu trích dẫn."
            ))
            return issues

        body_paragraphs = doc.paragraphs[:bib_start_idx]
        # Stop bibliography parsing if an Appendices / Phụ lục section follows References
        bib_end_idx = len(doc.paragraphs)
        for idx in range(bib_start_idx + 1, len(doc.paragraphs)):
            p_after = doc.paragraphs[idx]
            t_after = p_after.text.strip()
            if not t_after or is_toc_or_index_entry(p_after, t_after):
                continue
            clean_after = strip_prefix_pattern.sub("", t_after).strip()
            if re.match(r"^(PHỤ\s+LỤC|APPENDI(?:X|CES))\b", clean_after, re.IGNORECASE):
                bib_end_idx = idx
                break
        bib_paragraphs = doc.paragraphs[bib_start_idx + 1:bib_end_idx]

        # 2. IEEE Numeric Bracket Citations ([1], [2])
        if rule.style == "IEEE":
            ref_entries: Dict[int, Tuple[int, str]] = {}
            for p_idx, p in enumerate(bib_paragraphs, start=bib_start_idx + 2):
                t = p.text.strip()
                if not t:
                    continue
                m = re.match(r"^\[(\d+)\]\s*(.*)", t)
                if m:
                    ref_num = int(m.group(1))
                    ref_entries[ref_num] = (p_idx, t)

            # Extract in-text bracket citations
            cited_in_body: Dict[int, List[Tuple[int, str]]] = {}
            bracket_pattern = re.compile(rule.in_text_pattern)

            for p_idx, p in enumerate(body_paragraphs, start=1):
                t = p.text.strip()
                if not t:
                    continue
                matches = bracket_pattern.finditer(t)
                for match in matches:
                    matched_str = match.group(0)
                    nums = cls._parse_ieee_brackets(matched_str)
                    snippet = t[max(0, match.start() - 20): min(len(t), match.end() + 30)]
                    for n in nums:
                        if n not in cited_in_body:
                            cited_in_body[n] = []
                        cited_in_body[n].append((p_idx, snippet))

            # Detect ghost citations (cited in body but absent from references)
            if rule.check_missing_citations:
                for cited_num, occurrences in cited_in_body.items():
                    if cited_num not in ref_entries:
                        first_para_idx, snippet = occurrences[0]
                        issues.append(IssueItem(
                            category="CITATION",
                            severity="ERROR",
                            code="CITATION_MISSING_IN_BIBLIOGRAPHY",
                            message=f"Trích dẫn [{cited_num}] trong văn bản không có trong danh mục Tài liệu tham khảo.",
                            expected=f"Mục [{cited_num}] có trong Tài liệu tham khảo",
                            actual="Thiếu trong danh mục",
                            location=LocationInfo(paragraph_index=first_para_idx, snippet=snippet),
                            suggestion=f"Thêm trích dẫn [{cited_num}] vào danh mục Tài liệu tham khảo hoặc sửa lại số trích dẫn trong bài."
                        ))

            # Detect unused references (listed in references but never cited in body)
            if rule.check_unused_references:
                for ref_num, (ref_p_idx, raw_text) in ref_entries.items():
                    if ref_num not in cited_in_body:
                        issues.append(IssueItem(
                            category="CITATION",
                            severity="WARNING",
                            code="CITATION_UNUSED_REFERENCE",
                            message=f"Tài liệu tham khảo [{ref_num}] có trong danh mục nhưng chưa từng được trích dẫn trong thân bài.",
                            expected="Mọi tài liệu tham khảo trong danh mục phải được trích dẫn",
                            actual=f"[{ref_num}] chưa được trích dẫn",
                            location=LocationInfo(paragraph_index=ref_p_idx, snippet=raw_text[:80]),
                            suggestion=f"Trích dẫn [{ref_num}] vào vị trí phù hợp trong nội dung hoặc loại bỏ khỏi danh mục tham khảo."
                        ))

            # Verify sequential numbering continuity
            if rule.check_numbering_order and ref_entries:
                sorted_keys = sorted(ref_entries.keys())
                expected_keys = list(range(1, len(sorted_keys) + 1))
                if sorted_keys != expected_keys:
                    issues.append(IssueItem(
                        category="CITATION",
                        severity="WARNING",
                        code="CITATION_NUMBERING_DISCONTINUOUS",
                        message=f"Danh mục tài liệu tham khảo không được đánh số thứ tự liên tục bắt đầu từ [1] (hiện tại: {sorted_keys[:10]}...).",
                        expected="Đánh số liên tục [1], [2], [3]...",
                        actual=str(sorted_keys[:10]),
                        location=LocationInfo(paragraph_index=bib_start_idx + 1, snippet=doc.paragraphs[bib_start_idx].text.strip()[:80]),
                        suggestion="Đánh số lại danh mục tài liệu tham khảo liên tục bắt đầu từ [1]."
                    ))

        # 3. APA Author-Date Style
        elif rule.style == "APA":
            if rule.check_alphabetical_order:
                ref_texts = [p.text.strip() for p in bib_paragraphs if p.text.strip()]
                sorted_ref_texts = sorted(ref_texts, key=lambda s: s.lower())
                if ref_texts != sorted_ref_texts:
                    issues.append(IssueItem(
                        category="CITATION",
                        severity="WARNING",
                        code="CITATION_APA_ALPHABETICAL_ORDER_INVALID",
                        message="Danh mục tài liệu tham khảo APA không được sắp xếp theo thứ tự bảng chữ cái tên tác giả.",
                        expected="Sắp xếp theo thứ tự A-Z",
                        actual="Chưa sắp xếp đúng thứ tự",
                        location=LocationInfo(paragraph_index=bib_start_idx + 1, snippet=doc.paragraphs[bib_start_idx].text.strip()[:80]),
                        suggestion="Sắp xếp lại các mục tài liệu tham khảo theo thứ tự bảng chữ cái tên tác giả."
                    ))

        return issues
