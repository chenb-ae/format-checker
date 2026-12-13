import re
import unicodedata
from typing import List, Dict, Tuple, Optional
from docx import Document
from docx.oxml.ns import qn
from lxml import etree
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.docx_parser.structure_extractor import DocumentStructure
from backend.app.services.docx_parser.style_extractor import (
    is_toc_or_index_entry,
    get_visible_text,
    extract_sdt_bibliography,
)

_VI_CHAR_MAP = {
    "a": ("a", 0), "à": ("a", 1), "á": ("a", 2), "ả": ("a", 3), "ã": ("a", 4), "ạ": ("a", 5),
    "ă": ("a", 6), "ằ": ("a", 7), "ắ": ("a", 8), "ẳ": ("a", 9), "ẵ": ("a", 10), "ặ": ("a", 11),
    "â": ("a", 12), "ầ": ("a", 13), "ấ": ("a", 14), "ẩ": ("a", 15), "ẫ": ("a", 16), "ậ": ("a", 17),
    "d": ("d", 0), "đ": ("d", 1),
    "e": ("e", 0), "è": ("e", 1), "é": ("e", 2), "ẻ": ("e", 3), "ẽ": ("e", 4), "ẹ": ("e", 5),
    "ê": ("e", 6), "ề": ("e", 7), "ế": ("e", 8), "ể": ("e", 9), "ễ": ("e", 10), "ệ": ("e", 11),
    "i": ("i", 0), "ì": ("i", 1), "í": ("i", 2), "ỉ": ("i", 3), "ĩ": ("i", 4), "ị": ("i", 5),
    "o": ("o", 0), "ò": ("o", 1), "ó": ("o", 2), "ỏ": ("o", 3), "õ": ("o", 4), "ọ": ("o", 5),
    "ô": ("o", 6), "ồ": ("o", 7), "ố": ("o", 8), "ổ": ("o", 9), "ỗ": ("o", 10), "ộ": ("o", 11),
    "ơ": ("o", 12), "ờ": ("o", 13), "ớ": ("o", 14), "ở": ("o", 15), "ỡ": ("o", 16), "ợ": ("o", 17),
    "u": ("u", 0), "ù": ("u", 1), "ú": ("u", 2), "ủ": ("u", 3), "ũ": ("u", 4), "ụ": ("u", 5),
    "ư": ("u", 6), "ừ": ("u", 7), "ứ": ("u", 8), "ử": ("u", 9), "ữ": ("u", 10), "ự": ("u", 11),
    "y": ("y", 0), "ỳ": ("y", 1), "ý": ("y", 2), "ỷ": ("y", 3), "ỹ": ("y", 4), "ỵ": ("y", 5),
}

_NARRATIVE_IGNORE = {
    "bảng", "hình", "table", "figure", "section", "chapter", "chương",
    "mục", "phần", "năm", "year", "appendix", "phụ", "lục",
}


class CitationInspector:
    """check in-text citations against the bibliography list and footnotes"""

    MAX_REF_NUMBER = 2000
    MAX_RANGE_SPAN = 100

    @staticmethod
    def _vietnamese_sort_key(text: str) -> Tuple[Tuple[Tuple[str, int], ...], str]:
        """sort key ordering Vietnamese base letters and diacritics (D before Đ)"""
        lower = text.strip().lower()
        tokens = tuple(_VI_CHAR_MAP.get(ch, (ch, 0)) for ch in lower)
        return (tokens, lower)

    @staticmethod
    def _normalize_surname(name: str) -> str:
        s = name.strip().lower().replace("đ", "d")
        s = unicodedata.normalize("NFKD", s)
        s = "".join(ch for ch in s if not unicodedata.combining(ch))
        return re.sub(r"[^a-z0-9]+", "", s)

    @classmethod
    def _extract_apa_bib_key(cls, ref_text: str) -> Optional[Tuple[str, str]]:
        m_year = re.search(r"\(\s*((?:19|20)\d{2}[a-z]?)\s*\)", ref_text)
        if not m_year:
            return None
        year_str = m_year.group(1).lower()
        author_part = ref_text[:m_year.start()].strip()
        if not author_part:
            return None
        first_chunk = author_part.split(",", 1)[0].strip() if "," in author_part else author_part
        words = re.findall(r"[A-Za-zÀ-Ỹà-ỹĐđ'-]+", first_chunk)
        if not words:
            return None
        surname = cls._normalize_surname(words[0] if "," in author_part else words[-1])
        return (surname, year_str) if surname else None

    @classmethod
    def _extract_apa_in_text_keys(cls, text: str) -> List[Tuple[str, str, str]]:
        """extract (surname_norm, year_str, snippet) tuples from parenthetical and narrative APA citations"""
        results: List[Tuple[str, str, str]] = []
        for grp in re.finditer(r"\(([^()]*\b(?:19|20)\d{2}[a-z]?\b[^()]*)\)", text):
            inner = grp.group(1)
            snippet = text[max(0, grp.start() - 20): min(len(text), grp.end() + 25)]
            for seg in inner.split(";"):
                seg_clean = seg.strip()
                m_cit = re.match(
                    r"^(?:(?:e\.g\.|see|cf\.|xem)\s*,?\s*)?([^,()]+?),\s*((?:19|20)\d{2}[a-z]?)\s*$",
                    seg_clean,
                    re.IGNORECASE,
                )
                if not m_cit:
                    continue
                author_chunk = re.split(r"\s+(?:et\s+al\.?|&|and|và)(?=\s|$)", m_cit.group(1), maxsplit=1, flags=re.IGNORECASE)[0]
                words = re.findall(r"[A-Za-zÀ-Ỹà-ỹĐđ'-]+", author_chunk)
                if words:
                    surname = cls._normalize_surname(words[-1])
                    if surname:
                        results.append((surname, m_cit.group(2).lower(), snippet))

        for m_nar in re.finditer(
            r"\b([A-ZÀ-ỸĐ][A-Za-zÀ-Ỹà-ỹĐđ'-]+)(?:\s+(?:et\s+al\.?|&|and|và)\s+[A-ZÀ-ỸĐ][A-Za-zÀ-Ỹà-ỹĐđ'-]+)?\s*\(\s*((?:19|20)\d{2}[a-z]?)\s*\)",
            text,
        ):
            raw_name = m_nar.group(1)
            if raw_name.lower() in _NARRATIVE_IGNORE:
                continue
            surname = cls._normalize_surname(raw_name)
            if surname:
                snippet = text[max(0, m_nar.start() - 15): min(len(text), m_nar.end() + 25)]
                results.append((surname, m_nar.group(2).lower(), snippet))

        return results

    @staticmethod
    def _inspect_footnotes(doc: Document) -> List[IssueItem]:
        """inspect word/footnotes.xml and footnote references for FOOTNOTE citation style"""
        issues: List[IssueItem] = []
        footnote_part = None
        for rel in doc.part.rels.values():
            if "footnotes" in rel.reltype.lower():
                footnote_part = rel.target_part
                break

        non_empty_paras = sum(1 for p in doc.paragraphs if get_visible_text(p._p).strip())
        ref_nodes = doc._body._element.xpath(".//w:footnoteReference")
        body_ref_ids = {
            r.get(qn("w:id"))
            for r in ref_nodes
            if r.get(qn("w:id")) not in (None, "-1", "0")
        }

        if footnote_part is None or not body_ref_ids:
            if non_empty_paras > 30:
                issues.append(IssueItem(
                    category="CITATION",
                    severity="WARNING",
                    code="CITATION_FOOTNOTE_MISSING",
                    message="Quy chuẩn yêu cầu trích dẫn bằng chú thích chân trang (Footnote) nhưng tài liệu chưa có Footnote nào.",
                    expected="Có chú thích nguồn bằng Footnote trong thân bài",
                    actual="0 Footnote",
                    suggestion="Vào References → Insert Footnote để trích dẫn nguồn theo quy chuẩn.",
                    fixable=False,
                ))
            return issues

        try:
            root = etree.fromstring(footnote_part.blob)
            for fn in root.findall(qn("w:footnote")):
                fn_id = fn.get(qn("w:id"))
                fn_type = fn.get(qn("w:type")) or ""
                if fn_id in (None, "-1", "0") or "separator" in fn_type.lower():
                    continue
                fn_text = "".join(fn.xpath(".//w:t/text()")).strip()
                if not fn_text:
                    issues.append(IssueItem(
                        category="CITATION",
                        severity="WARNING",
                        code="CITATION_FOOTNOTE_EMPTY",
                        message=f"Chú thích chân trang (Footnote #{fn_id}) đang bị để trống nội dung.",
                        expected="Thông tin nguồn trích dẫn đầy đủ trong Footnote",
                        actual="Footnote rỗng",
                        suggestion=f"Bổ sung nội dung trích dẫn cho Footnote #{fn_id} hoặc xóa bỏ nếu dư thừa.",
                        fixable=False,
                    ))
        except Exception:
            pass

        return issues

    @classmethod
    def _parse_ieee_brackets(cls, bracket_str: str) -> List[int]:
        """parse strings like [1, 2, 4-6] into reference IDs with DoS bounds"""
        numbers = []
        inner = bracket_str.strip("[] \t")
        parts = inner.split(",")
        for p in parts:
            p = p.strip()
            if any(dash in p for dash in ("-", "–", "—")):
                bounds = re.split(r"[-–—]", p)
                if len(bounds) == 2:
                    try:
                        start = int(bounds[0].strip())
                        end = int(bounds[1].strip())
                        if 1 <= start <= end <= cls.MAX_REF_NUMBER and (end - start) <= cls.MAX_RANGE_SPAN:
                            numbers.extend(range(start, end + 1))
                    except ValueError:
                        pass
            elif p.isdigit():
                val = int(p)
                if 1 <= val <= cls.MAX_REF_NUMBER:
                    numbers.append(val)
        return numbers

    @classmethod
    def inspect(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        doc_struct: Optional[DocumentStructure] = None
    ) -> List[IssueItem]:
        issues: List[IssueItem] = []
        rule = config.citation

        if rule.style == "FOOTNOTE":
            return cls._inspect_footnotes(doc)

        # partition body and bibliography section
        bib_start_idx = -1
        strip_prefix_pattern = re.compile(
            r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]?|\d+(\.\d+)*\s*[:\.\-–—]?)\s*",
            re.IGNORECASE
        )
        for idx, p in enumerate(doc.paragraphs):
            t = get_visible_text(p._p).strip()
            if not t or is_toc_or_index_entry(p, t):
                continue
            clean_t = strip_prefix_pattern.sub("", t).strip()
            if re.match(r"^(TÀI\s+LIỆU\s+THAM\s+KHẢO|REFERENCES|BIBLIOGRAPHY)\b", clean_t, re.IGNORECASE):
                bib_start_idx = idx
                break

        sdt_bib_entries: List[str] = []
        bib_header_anchor_idx: Optional[int] = None
        bib_header_snippet = ""

        if bib_start_idx == -1:
            sdt_found, sdt_bib_entries, sdt_anchor = extract_sdt_bibliography(doc)
            if not sdt_found:
                has_citations = bool(rule.in_text_pattern) and any(
                    re.search(rule.in_text_pattern, get_visible_text(p._p))
                    for p in doc.paragraphs
                )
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
            body_paragraphs = doc.paragraphs
            bib_paragraphs = []
            bib_header_anchor_idx = sdt_anchor
            bib_header_snippet = "REFERENCES"
        else:
            body_paragraphs = doc.paragraphs[:bib_start_idx]
            # stop bibliography parsing if appendices follow references
            bib_end_idx = len(doc.paragraphs)
            for idx in range(bib_start_idx + 1, len(doc.paragraphs)):
                p_after = doc.paragraphs[idx]
                t_after = get_visible_text(p_after._p).strip()
                if not t_after or is_toc_or_index_entry(p_after, t_after):
                    continue
                clean_after = strip_prefix_pattern.sub("", t_after).strip()
                if re.match(r"^(PHỤ\s+LỤC|APPENDI(?:X|CES))\b", clean_after, re.IGNORECASE):
                    bib_end_idx = idx
                    break
            bib_paragraphs = doc.paragraphs[bib_start_idx + 1:bib_end_idx]
            bib_header_anchor_idx = bib_start_idx + 1
            bib_header_snippet = get_visible_text(doc.paragraphs[bib_start_idx]._p).strip()[:80]

        # IEEE numeric bracket citations ([1], [2]) or Word <w:numPr> numbered list
        if rule.style == "IEEE":
            ref_entries: Dict[int, Tuple[int, str]] = {}
            auto_num_counter = 0
            for p_idx, p in enumerate(bib_paragraphs, start=bib_start_idx + 2):
                t = get_visible_text(p._p).strip()
                if not t:
                    continue
                m = re.match(r"^\[(\d+)\]\s*(.*)", t)
                if m:
                    ref_num = int(m.group(1))
                    ref_entries[ref_num] = (p_idx, t)
                elif (
                    p._p.pPr is not None
                    and p._p.pPr.numPr is not None
                    and p._p.pPr.numPr.numId is not None
                    and p._p.pPr.numPr.numId.val != 0
                ):
                    auto_num_counter += 1
                    ref_entries[auto_num_counter] = (p_idx, t)

            for raw_sdt in sdt_bib_entries:
                m = re.match(r"^\[(\d+)\]\s*(.*)", raw_sdt)
                if m:
                    ref_entries[int(m.group(1))] = (bib_header_anchor_idx or 1, raw_sdt)
                else:
                    auto_num_counter += 1
                    ref_entries[auto_num_counter] = (bib_header_anchor_idx or 1, raw_sdt)

            cited_in_body: Dict[int, List[Tuple[int, str]]] = {}
            bracket_pattern = re.compile(rule.in_text_pattern)

            for p_idx, p in enumerate(body_paragraphs, start=1):
                t = get_visible_text(p._p).strip()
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

            # ghost citations (cited in body, missing from bibliography)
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

            # unused references (in bibliography, never cited in body)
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

            # numbering sequence check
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
                        location=LocationInfo(paragraph_index=bib_header_anchor_idx, snippet=bib_header_snippet),
                        suggestion="Đánh số lại danh mục tài liệu tham khảo liên tục bắt đầu từ [1]."
                    ))

        # APA author-date style
        elif rule.style == "APA":
            bib_items: List[Tuple[int, str]] = []
            for p_idx, p in enumerate(bib_paragraphs, start=bib_start_idx + 2):
                t = get_visible_text(p._p).strip()
                if t:
                    bib_items.append((p_idx, t))
            for raw_sdt in sdt_bib_entries:
                bib_items.append((bib_header_anchor_idx or 1, raw_sdt))

            if rule.check_alphabetical_order and bib_items:
                ref_texts = [t for _, t in bib_items]
                sorted_ref_texts = sorted(ref_texts, key=cls._vietnamese_sort_key)
                if ref_texts != sorted_ref_texts:
                    issues.append(IssueItem(
                        category="CITATION",
                        severity="WARNING",
                        code="CITATION_APA_ALPHABETICAL_ORDER_INVALID",
                        message="Danh mục tài liệu tham khảo APA không được sắp xếp theo thứ tự bảng chữ cái tên tác giả.",
                        expected="Sắp xếp theo thứ tự A-Z",
                        actual="Chưa sắp xếp đúng thứ tự",
                        location=LocationInfo(paragraph_index=bib_header_anchor_idx, snippet=bib_header_snippet),
                        suggestion="Sắp xếp lại các mục tài liệu tham khảo theo thứ tự bảng chữ cái tên tác giả."
                    ))

            # cross-check APA in-text (Author, Year) citations against bibliography
            bib_key_map: Dict[Tuple[str, str], Tuple[int, str]] = {}
            for ref_p_idx, raw_text in bib_items:
                key = cls._extract_apa_bib_key(raw_text)
                if key:
                    bib_key_map[key] = (ref_p_idx, raw_text)

            cited_apa_keys: Dict[Tuple[str, str], Tuple[int, str]] = {}
            for p_idx, p in enumerate(body_paragraphs, start=1):
                t = get_visible_text(p._p).strip()
                if not t or is_toc_or_index_entry(p, t):
                    continue
                for surname, year_str, snippet in cls._extract_apa_in_text_keys(t):
                    key = (surname, year_str)
                    if key not in cited_apa_keys:
                        cited_apa_keys[key] = (p_idx, snippet)

            if rule.check_missing_citations and bib_key_map:
                for key, (first_p_idx, snippet) in cited_apa_keys.items():
                    if key not in bib_key_map:
                        issues.append(IssueItem(
                            category="CITATION",
                            severity="ERROR",
                            code="CITATION_MISSING_IN_BIBLIOGRAPHY",
                            message=f"Trích dẫn ({key[0].title()}, {key[1]}) trong văn bản không có trong danh mục Tài liệu tham khảo.",
                            expected="Có trong danh mục Tài liệu tham khảo",
                            actual="Thiếu trong danh mục",
                            location=LocationInfo(paragraph_index=first_p_idx, snippet=snippet),
                            suggestion="Bổ sung tài liệu tương ứng vào danh mục Tài liệu tham khảo hoặc kiểm tra lại tên/năm.",
                        ))

            if rule.check_unused_references and bib_key_map:
                for key, (ref_p_idx, raw_text) in bib_key_map.items():
                    if key not in cited_apa_keys:
                        issues.append(IssueItem(
                            category="CITATION",
                            severity="WARNING",
                            code="CITATION_UNUSED_REFERENCE",
                            message=f"Tài liệu tham khảo '{raw_text[:60]}...' chưa từng được trích dẫn trong thân bài.",
                            expected="Mọi tài liệu tham khảo trong danh mục phải được trích dẫn",
                            actual="Chưa được trích dẫn",
                            location=LocationInfo(paragraph_index=ref_p_idx, snippet=raw_text[:80]),
                            suggestion="Trích dẫn tài liệu này vào nội dung phù hợp hoặc loại bỏ khỏi danh mục tham khảo.",
                        ))

        return issues
