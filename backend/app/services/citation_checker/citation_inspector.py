import logging
import re
import unicodedata
from typing import List, Dict, Tuple, Optional, Set
from docx import Document
from docx.oxml.ns import qn
from lxml import etree
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.docx_parser.structure_extractor import DocumentStructure, StructureExtractor
from backend.app.services.docx_parser.style_extractor import (
    is_toc_or_index_entry,
    get_visible_text,
    safe_style_name,
    _iter_style_chain,
    extract_sdt_bibliography,
    is_bibliography_heading,
    is_appendix_heading,
    extract_bibliography_tables_after,
)

logger = logging.getLogger(__name__)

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
    "quý", "tháng", "ngày", "từ", "đến", "giai", "đoạn",
    "luật", "nghị", "quyết", "thông", "điều", "khoản",
    "version", "phiên", "bản", "iso", "ieee", "qcvn", "tcvn",
    "in", "since", "from", "to", "by", "at", "on", "of", "the", "and",
}

_VI_UPPER = "A-ZÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬĐÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴ"
_VI_LOWER = "a-zàáảãạăằắẳẵặâầấẩẫậđèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵ"
_VI_WORD = rf"[{_VI_UPPER}][{_VI_UPPER}{_VI_LOWER}'-]+"

_APA_PREFIX_RE = re.compile(r"^(?:(?:e\.g\.|i\.e\.|see|cf\.|xem|ví\s+dụ|vd|như)\s*,?\s*)+", re.IGNORECASE)
_APA_YEAR_RE = re.compile(r"\b((?:19|20)\d{2}[a-z]?)\b", re.IGNORECASE)
_APA_TAIL_TOKEN_RE = re.compile(
    r"(?:\b(?:19|20)\d{2}[a-z]?\b|\b(?:pp?\.?|tr\.?|trang|ch\.?|chương|sec\.?|mục)\s*\d+(?:\s*[-–—]\s*\d+)?|\b(?:and|và)\b|[,;&\s]+)",
    re.IGNORECASE,
)
_APA_ET_AL_SPLIT_RE = re.compile(
    r"(?:\s*(?:&|and|và|cùng)\s+(?:cộng\s+sự|nnk\.?|cs\.?)|\s+(?:et\s+al\.?|nnk\.?|cs\.?|&|and|và)(?=\s|,|$)|\s*&\s*)",
    re.IGNORECASE,
)
_APA_NAR_ET_AL_RE = re.compile(
    rf"\b({_VI_WORD}(?:\s+{_VI_WORD}){{0,3}})\s*(?:(?:&|and|và|cùng)\s+)?(?:et\s+al\.?|nnk\.?|cs\.?|cộng\s+sự)\s*$",
    re.IGNORECASE,
)
_APA_NAR_MULTI_RE = re.compile(
    rf"\b({_VI_WORD})(?:(?:\s*,\s*{_VI_WORD})*\s*,?\s*(?:&|and|và)\s+{_VI_WORD})\s*$"
)
_APA_NAR_SINGLE_RE = re.compile(
    rf"\b({_VI_WORD}(?:\s+{_VI_WORD}){{0,3}})\s*$"
)
_IEEE_ADJ_RANGE_RE = re.compile(r"\[\s*(\d+)\s*\]\s*[-–—]\s*\[\s*(\d+)\s*\]")
_IEEE_BRACKET_RE = re.compile(r"\[(\d+(?:\s*[-–—]\s*\d+)?(?:\s*,\s*\d+(?:\s*[-–—]\s*\d+)?)*)\]")
_IEEE_COMBINED_RE = re.compile(rf"(?P<adj>{_IEEE_ADJ_RANGE_RE.pattern})|(?P<std>{_IEEE_BRACKET_RE.pattern})")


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
    def _author_candidates(cls, author_chunk: str, has_comma: bool = False) -> List[str]:
        """build normalized surname lookup keys supporting Western and comma-less Vietnamese names"""
        chunk = _APA_ET_AL_SPLIT_RE.split(author_chunk, maxsplit=1)[0].strip()
        if has_comma and "," in chunk:
            chunk = chunk.split(",", 1)[0].strip()
        elif "," in chunk:
            chunk = chunk.split(",", 1)[0].strip()
        words = re.findall(r"[A-Za-zÀ-Ỹà-ỹĐđ'-]+", chunk)
        if not words:
            return []
        # drop trailing single-letter initials when multi-word name exists
        while len(words) >= 2 and len(words[-1]) == 1:
            words.pop()
        if not words:
            return []

        raw_cands = []
        if has_comma:
            raw_cands.append("".join(words))
            raw_cands.append(words[0])
            raw_cands.append(words[-1])
        else:
            raw_cands.append("".join(words))
            raw_cands.append(words[0])
            raw_cands.append(words[-1])

        out: List[str] = []
        for c in raw_cands:
            norm = cls._normalize_surname(c)
            if norm and norm not in out:
                out.append(norm)
        return out

    @classmethod
    def _extract_apa_bib_keys(cls, ref_text: str) -> List[Tuple[str, str]]:
        m_year = re.search(r"\(\s*((?:19|20)\d{2}[a-z]?)(?:\s*,[^()]*)?\s*\)", ref_text)
        if not m_year:
            return []
        year_str = m_year.group(1).lower()
        author_part = ref_text[:m_year.start()].strip().rstrip(".,;")
        if not author_part:
            return []
        cands = cls._author_candidates(author_part, has_comma=("," in author_part))
        return [(c, year_str) for c in cands]

    @classmethod
    def _extract_apa_bib_key(cls, ref_text: str) -> Optional[Tuple[str, str]]:
        keys = cls._extract_apa_bib_keys(ref_text)
        return keys[0] if keys else None

    @staticmethod
    def _is_valid_apa_year_tail(tail: str) -> bool:
        """true when tail contains only years, optional page/chapter refs, and separators"""
        return _APA_TAIL_TOKEN_RE.sub("", tail).strip() == ""

    @classmethod
    def _extract_apa_in_text_keys(cls, text: str) -> List[Tuple[List[str], str, str]]:
        """extract (candidate_surnames, year_str, snippet) tuples from parenthetical and narrative APA citations"""
        results: List[Tuple[List[str], str, str]] = []
        for grp in re.finditer(r"\(([^()]*\b(?:19|20)\d{2}[a-z]?\b[^()]*)\)", text):
            inner = grp.group(1).strip()
            snippet = text[max(0, grp.start() - 20): min(len(text), grp.end() + 25)]

            # parenthetical citations: (Author, 2021), (Le, Tran, & Pham, 2020, pp. 10-12), (Nguyen, 2020a, 2020b)
            # skip parenthetical branch when inner is year/page-only (e.g. '2020a, 2020b' of a narrative citation)
            matched_parenthetical = False
            if not cls._is_valid_apa_year_tail(inner):
                for seg in inner.split(";"):
                    seg_clean = _APA_PREFIX_RE.sub("", seg.strip()).strip()
                    if re.match(r"^(?:19|20)\d{2}[a-z]?\b", seg_clean):
                        continue
                    m_split = re.search(r",\s*((?:19|20)\d{2}[a-z]?)(.*)$", seg_clean, re.IGNORECASE)
                    if not m_split:
                        continue
                    author_raw = seg_clean[:m_split.start()].strip()
                    year_tail = m_split.group(1) + m_split.group(2)
                    if not author_raw or not cls._is_valid_apa_year_tail(year_tail):
                        continue
                    first_words = re.findall(r"[A-Za-zÀ-Ỹà-ỹĐđ'-]+", author_raw)
                    if not first_words or first_words[0].lower() in _NARRATIVE_IGNORE:
                        continue
                    cands = cls._author_candidates(author_raw, has_comma=("," in author_raw))
                    years = [y.lower() for y in _APA_YEAR_RE.findall(year_tail)]
                    if cands and years:
                        matched_parenthetical = True
                        for y in years:
                            results.append((cands, y, snippet))

            if matched_parenthetical:
                continue

            # narrative citations: Author (2021), Author et al. (2021, p. 15), Nguyễn Văn An (2020a, 2020b)
            if not cls._is_valid_apa_year_tail(inner):
                continue
            years = [y.lower() for y in _APA_YEAR_RE.findall(inner)]
            if not years:
                continue
            prefix = text[max(0, grp.start() - 80):grp.start()].rstrip()
            if not prefix:
                continue

            raw_author = None
            for pat in (_APA_NAR_ET_AL_RE, _APA_NAR_MULTI_RE, _APA_NAR_SINGLE_RE):
                m_nar = pat.search(prefix)
                if m_nar:
                    raw_author = m_nar.group(1).strip()
                    break
            if not raw_author:
                continue

            words = re.findall(r"[A-Za-zÀ-Ỹà-ỹĐđ'-]+", raw_author)
            if not words or words[0].lower() in _NARRATIVE_IGNORE or words[-1].lower() in _NARRATIVE_IGNORE:
                continue
            cands = cls._author_candidates(raw_author, has_comma=False)
            if cands:
                nar_snippet = text[max(0, grp.start() - len(raw_author) - 15): min(len(text), grp.end() + 25)]
                for y in years:
                    results.append((cands, y, nar_snippet))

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
                if fn_id in (None, "-1", "0") or "separator" in fn_type.lower() or fn_id not in body_ref_ids:
                    continue
                fn_text = get_visible_text(fn).strip()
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
        except Exception as exc:
            logger.warning("Failed to parse word/footnotes.xml: %s", exc)

        return issues

    @staticmethod
    def _is_year_value(start: int, end: Optional[int] = None) -> bool:
        if end is None:
            return 1900 <= start <= 2099
        return 1900 <= start <= end <= 2099

    @classmethod
    def _parse_ieee_brackets(cls, bracket_str: str, ignore_years: bool = False) -> List[int]:
        """parse strings like [1, 2, 4-6] into reference IDs with DoS bounds and optional year filtering"""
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
                        if ignore_years and cls._is_year_value(start, end):
                            continue
                        if 1 <= start <= end <= cls.MAX_REF_NUMBER and (end - start) <= cls.MAX_RANGE_SPAN:
                            numbers.extend(range(start, end + 1))
                    except ValueError:
                        pass
            elif p.isdigit():
                val = int(p)
                if ignore_years and cls._is_year_value(val):
                    continue
                if 1 <= val <= cls.MAX_REF_NUMBER:
                    numbers.append(val)
        return numbers

    @classmethod
    def _iter_ieee_in_text(
        cls,
        text: str,
        combined_pattern: re.Pattern,
        ignore_years: bool = True,
    ) -> List[Tuple[List[int], str]]:
        """extract IEEE citation numbers left-to-right, supporting [1]-[3] and [1, 2-4]"""
        found: List[Tuple[List[int], str]] = []
        for match in combined_pattern.finditer(text):
            snippet = text[max(0, match.start() - 20): min(len(text), match.end() + 30)]
            if match.group("adj"):
                m_adj = _IEEE_ADJ_RANGE_RE.match(match.group("adj"))
                if not m_adj:
                    continue
                start, end = int(m_adj.group(1)), int(m_adj.group(2))
                if ignore_years and cls._is_year_value(start, end):
                    continue
                if 1 <= start <= end <= cls.MAX_REF_NUMBER and (end - start) <= cls.MAX_RANGE_SPAN:
                    found.append((list(range(start, end + 1)), snippet))
            else:
                nums = cls._parse_ieee_brackets(match.group(0), ignore_years=ignore_years)
                if nums:
                    found.append((nums, snippet))
        return found

    @staticmethod
    def _get_effective_num_pr(doc: Document, paragraph, bullet_pairs: Set[Tuple[int, int]]) -> Optional[Tuple[int, int]]:
        """resolve direct or style-inherited <w:numPr>, excluding numId=0 and bullet lists"""
        if "bullet" in safe_style_name(paragraph, "").lower():
            return None

        num_pr = None
        p_pr = paragraph._p.find(qn("w:pPr"))
        if p_pr is not None:
            num_pr = p_pr.find(qn("w:numPr"))

        if num_pr is None:
            for style in _iter_style_chain(paragraph):
                s_elm = getattr(style, "_element", None)
                s_ppr = s_elm.find(qn("w:pPr")) if s_elm is not None else None
                if s_ppr is not None:
                    cand = s_ppr.find(qn("w:numPr"))
                    if cand is not None:
                        num_pr = cand
                        break

        if num_pr is None:
            return None
        num_id_el = num_pr.find(qn("w:numId"))
        if num_id_el is None:
            return None
        try:
            num_id = int(num_id_el.get(qn("w:val")) or "0")
        except ValueError:
            return None
        if num_id == 0:
            return None
        ilvl_el = num_pr.find(qn("w:ilvl"))
        try:
            ilvl = int(ilvl_el.get(qn("w:val")) or "0") if ilvl_el is not None else 0
        except ValueError:
            ilvl = 0
        # exclude bullet lists whether direct or inherited from style
        if (num_id, ilvl) in bullet_pairs:
            return None
        return (num_id, ilvl)

    @staticmethod
    def _iter_body_text_units(
        doc: Document,
        bib_start_idx: int,
        cover_set: Set[int],
        cover_tables: Set[int],
    ) -> List[Tuple[Optional[int], Optional[int], str]]:
        """return (paragraph_index, table_index, text) in document order, skipping cover, TOC, and bibliography"""
        body = getattr(getattr(doc, "_body", None), "_element", None)
        if body is None:
            return []
        paragraphs = doc.paragraphs
        units: List[Tuple[Optional[int], Optional[int], str]] = []
        p_idx = 0
        tbl_idx = 0
        for child in body:
            if child.tag == qn("w:p"):
                p_idx += 1
                if bib_start_idx != -1 and p_idx >= bib_start_idx + 1:
                    break
                if p_idx in cover_set:
                    continue
                p_obj = paragraphs[p_idx - 1]
                t = get_visible_text(p_obj._p).strip()
                if not t or is_toc_or_index_entry(p_obj, t):
                    continue
                units.append((p_idx, None, t))
            elif child.tag == qn("w:tbl"):
                tbl_idx += 1
                if tbl_idx in cover_tables:
                    continue
                for p_c in child.iter(qn("w:p")):
                    t = get_visible_text(p_c).strip()
                    if t:
                        units.append((None, tbl_idx, t))
        return units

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

        if doc_struct is not None:
            cover_set = set(doc_struct.cover_page_paragraphs)
            cover_tables = set(doc_struct.cover_table_indices)
        else:
            _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
            cover_tables = StructureExtractor.detect_cover_tables(doc, cover_set)

        # partition body and bibliography section
        paragraphs = doc.paragraphs
        bib_start_idx = -1
        for idx, p in enumerate(paragraphs):
            t = get_visible_text(p._p).strip()
            if is_bibliography_heading(p, t, cover_set=cover_set, p_idx=idx + 1):
                bib_start_idx = idx
                break

        sdt_bib_entries: List[str] = []
        bib_table_entries: List[Tuple[int, str]] = []
        bib_header_anchor_idx: Optional[int] = None
        bib_header_snippet = ""

        if bib_start_idx == -1:
            sdt_found, sdt_bib_entries, sdt_anchor = extract_sdt_bibliography(doc)
            if not sdt_found:
                body_units = cls._iter_body_text_units(doc, -1, cover_set, cover_tables)
                if rule.style == "IEEE":
                    has_citations = any(
                        cls._iter_ieee_in_text(t, _IEEE_COMBINED_RE, ignore_years=True)
                        for _, _, t in body_units
                    )
                else:
                    has_citations = any(
                        cls._extract_apa_in_text_keys(t)
                        for _, _, t in body_units
                    )
                if not has_citations:
                    return issues
                issues.append(IssueItem(
                    category="CITATION",
                    severity="ERROR",
                    code="BIBLIOGRAPHY_SECTION_MISSING",
                    message="Có trích dẫn trong bài nhưng thiếu đề mục 'TÀI LIỆU THAM KHẢO' (hoặc REFERENCES) ở cuối tài liệu.",
                    expected="Tiêu đề 'TÀI LIỆU THAM KHẢO'",
                    actual="Không tìm thấy",
                    suggestion="Thêm tiêu đề 'TÀI LIỆU THAM KHẢO' kèm theo danh mục các tài liệu trích dẫn."
                ))
                return issues
            bib_paragraphs = []
            bib_header_anchor_idx = sdt_anchor
            bib_header_snippet = "REFERENCES"
        else:
            # stop bibliography parsing if appendices follow references
            bib_end_idx = len(paragraphs)
            for idx in range(bib_start_idx + 1, len(paragraphs)):
                p_after = paragraphs[idx]
                t_after = get_visible_text(p_after._p).strip()
                if not t_after or is_toc_or_index_entry(p_after, t_after):
                    continue
                if is_appendix_heading(p_after, t_after):
                    bib_end_idx = idx
                    break
            bib_paragraphs = paragraphs[bib_start_idx + 1:bib_end_idx]
            bib_table_entries = extract_bibliography_tables_after(doc, bib_start_idx, bib_end_idx)
            bib_header_anchor_idx = bib_start_idx + 1
            bib_header_snippet = get_visible_text(paragraphs[bib_start_idx]._p).strip()[:80]

        body_units = cls._iter_body_text_units(doc, bib_start_idx, cover_set, cover_tables)

        # IEEE numeric bracket citations ([1], [2]) or Word <w:numPr> numbered list
        if rule.style == "IEEE":
            bullet_pairs = StructureExtractor._get_bullet_num_levels(doc)
            ref_entries: Dict[int, Tuple[Optional[int], Optional[int], str]] = {}
            ref_order: List[int] = []
            duplicate_refs: List[Tuple[int, Optional[int], Optional[int], str]] = []
            auto_num_counter = 0

            def _record_ieee_ref(ref_num: int, p_idx_val: Optional[int], tbl_idx_val: Optional[int], raw_txt: str):
                if ref_num in ref_entries:
                    duplicate_refs.append((ref_num, p_idx_val, tbl_idx_val, raw_txt))
                else:
                    ref_entries[ref_num] = (p_idx_val, tbl_idx_val, raw_txt)
                    ref_order.append(ref_num)

            for p_idx, p in enumerate(bib_paragraphs, start=bib_start_idx + 2):
                t = get_visible_text(p._p).strip()
                if not t:
                    continue
                m = re.match(r"^\[(\d+)\]\s*(.*)", t)
                if m:
                    _record_ieee_ref(int(m.group(1)), p_idx, None, t)
                elif cls._get_effective_num_pr(doc, p, bullet_pairs) is not None:
                    auto_num_counter += 1
                    _record_ieee_ref(auto_num_counter, p_idx, None, t)

            for tbl_idx, row_txt in bib_table_entries:
                m = re.match(r"^\[(\d+)\]\s*(.*)", row_txt)
                if m:
                    _record_ieee_ref(int(m.group(1)), None, tbl_idx, row_txt)
                else:
                    auto_num_counter += 1
                    _record_ieee_ref(auto_num_counter, None, tbl_idx, row_txt)

            for raw_sdt in sdt_bib_entries:
                m = re.match(r"^\[(\d+)\]\s*(.*)", raw_sdt)
                if m:
                    _record_ieee_ref(int(m.group(1)), bib_header_anchor_idx or 1, None, raw_sdt)
                else:
                    auto_num_counter += 1
                    _record_ieee_ref(auto_num_counter, bib_header_anchor_idx or 1, None, raw_sdt)

            cited_in_body: Dict[int, List[Tuple[Optional[int], Optional[int], str]]] = {}
            body_first_order: List[Tuple[int, Optional[int], Optional[int], str]] = []
            ignore_years = len(ref_entries) < 500

            for p_idx, tbl_idx, t in body_units:
                for nums, snippet in cls._iter_ieee_in_text(t, _IEEE_COMBINED_RE, ignore_years=ignore_years):
                    for n in nums:
                        if n not in cited_in_body:
                            cited_in_body[n] = []
                            body_first_order.append((n, p_idx, tbl_idx, snippet))
                        cited_in_body[n].append((p_idx, tbl_idx, snippet))

            # ghost citations (cited in body, missing from bibliography)
            if rule.check_missing_citations:
                for cited_num, occurrences in cited_in_body.items():
                    if cited_num not in ref_entries:
                        first_p_idx, first_t_idx, snippet = occurrences[0]
                        issues.append(IssueItem(
                            category="CITATION",
                            severity="ERROR",
                            code="CITATION_MISSING_IN_BIBLIOGRAPHY",
                            message=f"Trích dẫn [{cited_num}] trong văn bản không có trong danh mục Tài liệu tham khảo.",
                            expected=f"Mục [{cited_num}] có trong Tài liệu tham khảo",
                            actual="Thiếu trong danh mục",
                            location=LocationInfo(paragraph_index=first_p_idx, table_index=first_t_idx, snippet=snippet),
                            suggestion=f"Thêm trích dẫn [{cited_num}] vào danh mục Tài liệu tham khảo hoặc sửa lại số trích dẫn trong bài."
                        ))

            # unused references (in bibliography, never cited in body)
            if rule.check_unused_references:
                for ref_num, (ref_p_idx, ref_t_idx, raw_text) in ref_entries.items():
                    if ref_num not in cited_in_body:
                        issues.append(IssueItem(
                            category="CITATION",
                            severity="WARNING",
                            code="CITATION_UNUSED_REFERENCE",
                            message=f"Tài liệu tham khảo [{ref_num}] có trong danh mục nhưng chưa từng được trích dẫn trong thân bài.",
                            expected="Mọi tài liệu tham khảo trong danh mục phải được trích dẫn",
                            actual=f"[{ref_num}] chưa được trích dẫn",
                            location=LocationInfo(paragraph_index=ref_p_idx, table_index=ref_t_idx, snippet=raw_text[:80]),
                            suggestion=f"Trích dẫn [{ref_num}] vào vị trí phù hợp trong nội dung hoặc loại bỏ khỏi danh mục tham khảo."
                        ))

            # duplicate numbers in bibliography ([2], [2])
            if rule.check_numbering_order and duplicate_refs:
                for dup_num, dup_p_idx, dup_t_idx, dup_text in duplicate_refs:
                    issues.append(IssueItem(
                        category="CITATION",
                        severity="WARNING",
                        code="CITATION_NUMBERING_DUPLICATE",
                        message=f"Số thứ tự tài liệu tham khảo [{dup_num}] bị lặp lại trong danh mục.",
                        expected="Mỗi tài liệu tham khảo có một số thứ tự duy nhất",
                        actual=f"Trùng [{dup_num}]",
                        location=LocationInfo(paragraph_index=dup_p_idx, table_index=dup_t_idx, snippet=dup_text[:80]),
                        suggestion=f"Đánh số lại mục trùng [{dup_num}] để danh mục liên tục [1], [2], [3]..."
                    ))

            # actual bibliography order check without sorted() hiding [1], [3], [2]
            if rule.check_numbering_order and ref_order:
                expected_keys = list(range(1, len(ref_order) + 1))
                if ref_order != expected_keys:
                    issues.append(IssueItem(
                        category="CITATION",
                        severity="WARNING",
                        code="CITATION_NUMBERING_DISCONTINUOUS",
                        message=f"Danh mục tài liệu tham khảo không được đánh số thứ tự liên tục bắt đầu từ [1] (hiện tại: {ref_order[:10]}...).",
                        expected="Đánh số liên tục [1], [2], [3]...",
                        actual=str(ref_order[:10]),
                        location=LocationInfo(paragraph_index=bib_header_anchor_idx, snippet=bib_header_snippet),
                        suggestion="Đánh số lại danh mục tài liệu tham khảo liên tục bắt đầu từ [1]."
                    ))

            # strict IEEE first-appearance order in body ([1] before first [2])
            if rule.check_first_appearance_order and body_first_order:
                max_seen = 0
                for cited_num, first_p_idx, first_t_idx, snippet in body_first_order:
                    if cited_num not in ref_entries:
                        continue
                    if cited_num != max_seen + 1:
                        issues.append(IssueItem(
                            category="CITATION",
                            severity="WARNING",
                            code="CITATION_NUMBERING_ORDER_INVALID",
                            message=f"Trích dẫn [{cited_num}] xuất hiện lần đầu không theo thứ tự tăng dần (kỳ vọng [{max_seen + 1}] trước).",
                            expected=f"Xuất hiện lần đầu [{max_seen + 1}]",
                            actual=f"Xuất hiện [{cited_num}]",
                            location=LocationInfo(paragraph_index=first_p_idx, table_index=first_t_idx, snippet=snippet),
                            suggestion="Sắp xếp lại số thứ tự trích dẫn IEEE theo đúng thứ tự xuất hiện đầu tiên trong bài."
                        ))
                        break
                    max_seen = cited_num

        # APA author-date style
        elif rule.style == "APA":
            bib_items: List[Tuple[Optional[int], Optional[int], str]] = []
            for p_idx, p in enumerate(bib_paragraphs, start=bib_start_idx + 2):
                t = get_visible_text(p._p).strip()
                if t:
                    bib_items.append((p_idx, None, t))
            for tbl_idx, row_txt in bib_table_entries:
                bib_items.append((None, tbl_idx, row_txt))
            for raw_sdt in sdt_bib_entries:
                bib_items.append((bib_header_anchor_idx or 1, None, raw_sdt))

            if rule.check_alphabetical_order and bib_items:
                ref_texts = [t for _, _, t in bib_items]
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

            # cross-check APA in-text (Author, Year) citations against bibliography using multi-key indexing
            bib_key_to_ids: Dict[Tuple[str, str], Set[int]] = {}
            indexed_bib_entries: Dict[int, Tuple[Optional[int], Optional[int], str]] = {}
            for entry_id, (ref_p_idx, ref_t_idx, raw_text) in enumerate(bib_items):
                keys = cls._extract_apa_bib_keys(raw_text)
                if keys:
                    indexed_bib_entries[entry_id] = (ref_p_idx, ref_t_idx, raw_text)
                    for k in keys:
                        bib_key_to_ids.setdefault(k, set()).add(entry_id)

            used_bib_ids: Set[int] = set()
            missing_apa: Dict[Tuple[str, str], Tuple[Optional[int], Optional[int], str]] = {}
            for p_idx, tbl_idx, t in body_units:
                for cands, year_str, snippet in cls._extract_apa_in_text_keys(t):
                    matched_ids: Set[int] = set()
                    for cand in cands:
                        hit = bib_key_to_ids.get((cand, year_str))
                        if hit:
                            matched_ids.update(hit)
                    if matched_ids:
                        used_bib_ids.update(matched_ids)
                    elif indexed_bib_entries:
                        primary_key = (cands[0], year_str)
                        if primary_key not in missing_apa:
                            missing_apa[primary_key] = (p_idx, tbl_idx, snippet)

            if rule.check_missing_citations and indexed_bib_entries:
                for (surname, year_str), (first_p_idx, first_t_idx, snippet) in missing_apa.items():
                    issues.append(IssueItem(
                        category="CITATION",
                        severity="ERROR",
                        code="CITATION_MISSING_IN_BIBLIOGRAPHY",
                        message=f"Trích dẫn ({surname.title()}, {year_str}) trong văn bản không có trong danh mục Tài liệu tham khảo.",
                        expected="Có trong danh mục Tài liệu tham khảo",
                        actual="Thiếu trong danh mục",
                        location=LocationInfo(paragraph_index=first_p_idx, table_index=first_t_idx, snippet=snippet),
                        suggestion="Bổ sung tài liệu tương ứng vào danh mục Tài liệu tham khảo hoặc kiểm tra lại tên/năm.",
                    ))

            if rule.check_unused_references and indexed_bib_entries:
                for entry_id, (ref_p_idx, ref_t_idx, raw_text) in indexed_bib_entries.items():
                    if entry_id not in used_bib_ids:
                        issues.append(IssueItem(
                            category="CITATION",
                            severity="WARNING",
                            code="CITATION_UNUSED_REFERENCE",
                            message=f"Tài liệu tham khảo '{raw_text[:60]}...' chưa từng được trích dẫn trong thân bài.",
                            expected="Mọi tài liệu tham khảo trong danh mục phải được trích dẫn",
                            actual="Chưa được trích dẫn",
                            location=LocationInfo(paragraph_index=ref_p_idx, table_index=ref_t_idx, snippet=raw_text[:80]),
                            suggestion="Trích dẫn tài liệu này vào nội dung phù hợp hoặc loại bỏ khỏi danh mục tham khảo.",
                        ))

        return issues
