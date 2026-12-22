import re
from typing import List, Dict, Any, Optional, Set, Tuple
from pydantic import BaseModel, Field
from docx import Document
from docx.oxml.ns import qn

from backend.app.services.docx_parser.style_extractor import (
    get_visible_text,
    is_toc_or_index_entry,
    get_effective_font_name,
    get_effective_font_size,
    get_effective_bold,
    is_effectively_all_caps,
    safe_style_name,
    doc_has_sdt_toc,
    doc_has_toc_field,
    extract_sdt_bibliography,
    is_bibliography_heading,
    is_appendix_heading,
    is_math_or_code_paragraph,
)

class HeadingNode(BaseModel):
    node_id: int
    level: int
    style_name: str
    is_official_heading_style: bool
    text: str
    paragraph_index: int
    section_index: int = 1
    numbering: Optional[str] = None
    children: List["HeadingNode"] = Field(default_factory=list)
    content_paragraph_indices: List[int] = Field(default_factory=list)
    table_indices: List[int] = Field(default_factory=list)

class DocumentStructure(BaseModel):
    outline_tree: List[HeadingNode] = Field(default_factory=list)
    all_headings: List[HeadingNode] = Field(default_factory=list)
    unassigned_headings: List[Dict[str, Any]] = Field(default_factory=list)
    hierarchy_violations: List[Dict[str, Any]] = Field(default_factory=list)
    adjacent_heading_issues: List[Dict[str, Any]] = Field(default_factory=list)
    paragraph_section_map: Dict[int, int] = Field(default_factory=dict)
    cover_page_paragraphs: List[int] = Field(default_factory=list)
    cover_table_indices: List[int] = Field(default_factory=list)
    total_paragraphs_count: int = 0
    toc_found: bool = False
    toc_paragraph_index: Optional[int] = None
    bibliography_heading_index: Optional[int] = None

def is_likely_heading_text(text: str, is_official_style: bool = False) -> bool:
    """true if text looks like a heading rather than body text, bullet, caption, or note"""
    if is_official_style:
        return True
    text_clean = text.strip()
    is_numbered_prefix = bool(re.match(r"^(?:(?:CHƯƠNG|CHAPTER|PHẦN|PART)\s+(?:\d+|[IVXLCDM]+)|\d+(?:\.\d+)+[\.\:]?|\d+[\.\:])\s+\S+", text_clean, re.IGNORECASE))
    max_len = 160 if is_numbered_prefix else 110
    if not text_clean or len(text_clean) >= max_len:
        return False
    # list bullets or symbols
    if text_clean.startswith(('•', '-', '–', '—', '*', 'o ', '', '', '■', '▪')):
        return False
    # captions (numbered like 'Bảng 1.1', not titles like 'BẢNG TỔNG HỢP...')
    if re.match(r"^(bảng|hình|table|figure|biểu\s+đồ|sơ\s+đồ|chart)\s*(?:[:\.]|\d+|[ivxlcdm]+\b)", text_clean, re.IGNORECASE):
        return False
    # image placeholders or source notes
    if text_clean.startswith(('[---', '---', '[Hình', '[Image', 'Nguồn:', 'Source:')):
        return False
    # parenthesized notes or equations (allow trailing acronyms like '(CBF)')
    if (
        (text_clean.startswith('(') and text_clean.endswith(')'))
        or (text_clean.startswith('[') and text_clean.endswith(']'))
        or (text_clean.startswith('{') and text_clean.endswith('}'))
    ):
        return False
    if '=' in text_clean and any(op in text_clean for op in ('+', '-', '*', '/')):
        return False
    if not text_clean[0].isalnum():
        return False
    # cover and institution header lines (vi & en)
    if text_clean.lower().startswith((
        'báo cáo', 'đơn vị đào tạo', 'trường đại học', 'bộ giáo dục',
        'cán bộ hướng dẫn', 'sinh viên thực hiện', 'giảng viên hướng dẫn',
        'ministry of', 'can tho university', 'college of', 'department of',
        'graduation project', 'thesis report', 'supervisor:', 'student:', 'instructor:',
        'submitted by', 'academic year',
    )):
        return False
    # reject body descriptions with colons
    if ':' in text_clean:
        _, suffix = text_clean.split(':', 1)
        suffix = suffix.strip()
        if suffix.endswith('.') or (not is_numbered_prefix and len(suffix.split()) > 16):
            return False
    # headings do not end in sentence punctuation
    if text_clean.endswith(('.', ':', ';', ',')):
        return False
    return True

class StructureExtractor:
    """extract outline tree, detect sections/cover, and check heading styles"""

    HEADING_STYLE_PATTERN = re.compile(r"^heading\s*(\d+)$", re.IGNORECASE)
    NUMBERED_HEADING_PATTERN = re.compile(
        r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)|\d+(\.\d+){1,4}|(?:[IVXLCDM]+)(\.\d+){1,4})\b",
        re.IGNORECASE
    )
    UNNUMBERED_SECTION_PATTERN = re.compile(
        r"^(LỜI\s+CẢM\s+ƠN|LỜI\s+CẢM\s+TẠ|ACKNOWLEDGEMENTS?|"
        r"LỜI\s+CAM\s+ĐOAN|DECLARATION|"
        r"TÓM\s+TẮT.*|ABSTRACT.*|"
        r"LỜI\s+MỞ\s+ĐẦU|LỜI\s+NÓI\s+ĐẦU|MỞ\s+ĐẦU|"
        r"MỤC\s+LỤC.*|TABLE\s+OF\s+CONTENTS.*|"
        r"DANH\s+MỤC.*|DANH\s+SÁCH.*|LIST\s+OF.*|"
        r"TÀI\s+LIỆU\s+THAM\s+KHẢO.*|TÀI\s+LIỆU\s+TRÍCH\s+DẪN.*|REFERENCES.*|BIBLIOGRAPHY.*|"
        r"PHỤ\s+LỤC.*|APPENDI(?:X|CES).*)\b",
        re.IGNORECASE
    )

    _MULTILEVEL_PLACEHOLDER_RE = re.compile(r"%\d+")
    _CHAPTER_LVL_TEXT_RE = re.compile(r"(?:chương|chapter|phần|part|section)\s*%\d+", re.IGNORECASE)

    @staticmethod
    def _get_num_lvl_texts(doc: Document) -> Dict[Tuple[int, int], str]:
        """return map of (numId, ilvl) to lvlText from word/numbering.xml"""
        lvl_texts: Dict[Tuple[int, int], str] = {}
        try:
            num_elm = doc.part.numbering_part._element
        except Exception:
            return lvl_texts

        abs_lvls: Dict[str, Dict[int, str]] = {}
        for abs_elm in num_elm.findall(qn("w:abstractNum")):
            abs_id = abs_elm.get(qn("w:abstractNumId"))
            if not abs_id:
                continue
            for lvl in abs_elm.findall(qn("w:lvl")):
                ilvl_s = lvl.get(qn("w:ilvl"))
                lt = lvl.find(qn("w:lvlText"))
                lt_val = lt.get(qn("w:val")) if lt is not None else ""
                if ilvl_s and ilvl_s.isdigit():
                    abs_lvls.setdefault(abs_id, {})[int(ilvl_s)] = lt_val or ""

        for num in num_elm.findall(qn("w:num")):
            nid_s = num.get(qn("w:numId"))
            abs_ref = num.find(qn("w:abstractNumId"))
            abs_id = abs_ref.get(qn("w:val")) if abs_ref is not None else None
            if nid_s and nid_s.isdigit() and abs_id in abs_lvls:
                nid = int(nid_s)
                for ilvl, lt_val in abs_lvls[abs_id].items():
                    lvl_texts[(nid, ilvl)] = lt_val
        return lvl_texts

    @staticmethod
    def _has_heading_visual_cue(p, text_strip: str, body_font_size: float = 13.0, doc: Optional[Document] = None) -> bool:
        """true if paragraph has bold, larger-than-body size, or all-caps heading styling"""
        non_empty = [r for r in p.runs if r.text.strip()]
        if not non_empty:
            return False
        if doc is not None:
            if get_effective_bold(p, doc):
                return True
            if any(get_effective_font_size(r, p, doc) > body_font_size + 0.5 for r in non_empty):
                return True
        else:
            if all(r.font.bold is True for r in non_empty):
                return True
            if any((r.font.size.pt if (r.font and r.font.size) else body_font_size) > body_font_size + 0.5 for r in non_empty):
                return True
        letters = [c for c in text_strip if c.isalpha()]
        if len(letters) > 4 and all(c.isupper() for c in letters):
            return True
        if doc is not None and len(letters) > 4 and is_effectively_all_caps(p, doc):
            return True
        return False

    @staticmethod
    def _get_bullet_num_levels(doc: Document) -> Set[Tuple[int, int]]:
        """return set of (numId, ilvl) pairs whose numFmt is bullet"""
        bullet_pairs: Set[Tuple[int, int]] = set()
        try:
            num_elm = doc.part.numbering_part._element
        except Exception:
            return bullet_pairs

        abs_bullet_lvls: Dict[str, Set[int]] = {}
        for abs_elm in num_elm.findall(qn("w:abstractNum")):
            abs_id = abs_elm.get(qn("w:abstractNumId"))
            if not abs_id:
                continue
            for lvl in abs_elm.findall(qn("w:lvl")):
                ilvl_s = lvl.get(qn("w:ilvl"))
                nf = lvl.find(qn("w:numFmt"))
                nf_val = nf.get(qn("w:val")) if nf is not None else ""
                if ilvl_s and ilvl_s.isdigit() and nf_val == "bullet":
                    abs_bullet_lvls.setdefault(abs_id, set()).add(int(ilvl_s))

        for num in num_elm.findall(qn("w:num")):
            nid_s = num.get(qn("w:numId"))
            abs_ref = num.find(qn("w:abstractNumId"))
            abs_id = abs_ref.get(qn("w:val")) if abs_ref is not None else None
            if nid_s and nid_s.isdigit() and abs_id in abs_bullet_lvls:
                nid = int(nid_s)
                for ilvl in abs_bullet_lvls[abs_id]:
                    bullet_pairs.add((nid, ilvl))
        return bullet_pairs

    @staticmethod
    def get_xml_ilvl(paragraph, bullet_pairs: Optional[Set[Tuple[int, int]]] = None) -> Optional[int]:
        """read XML <w:ilvl> when numbering is active (numId != 0) and not a bullet list"""
        try:
            pPr = paragraph._p.pPr
            if pPr is not None and pPr.numPr is not None:
                num_id_elm = pPr.numPr.numId
                if num_id_elm is None or num_id_elm.val is None or int(num_id_elm.val) == 0:
                    return None
                ilvl = pPr.numPr.ilvl
                if ilvl is not None and ilvl.val is not None:
                    ilvl_val = int(ilvl.val)
                    if bullet_pairs and (int(num_id_elm.val), ilvl_val) in bullet_pairs:
                        return None
                    return ilvl_val
        except Exception:
            pass
        return None

    @classmethod
    def detect_sections_and_cover(cls, doc: Document) -> Tuple[Dict[int, int], Set[int]]:
        """map paragraph indices to sections and detect cover paragraphs"""
        para_sec_map: Dict[int, int] = {}
        curr_sec = 1
        sec_paras: Dict[int, List[int]] = {}
        paragraphs = doc.paragraphs

        for p_idx, p in enumerate(paragraphs, start=1):
            para_sec_map[p_idx] = curr_sec
            if curr_sec not in sec_paras:
                sec_paras[curr_sec] = []
            sec_paras[curr_sec].append(p_idx)
            if len(p._p.xpath('.//w:sectPr')) > 0:
                curr_sec += 1

        cover_set: Set[int] = set()
        cover_keywords = [
            'bộ giáo dục', 'ministry', 'trường đại học', 'university',
            'college of', 'department of', 'khoá luận', 'luận văn', 'niên luận',
            'báo cáo', 'đơn vị đào tạo', 'thesis', 'project report', 'graduation',
            'cán bộ hướng dẫn', 'giảng viên hướng dẫn', 'sinh viên thực hiện',
            'supervisor', 'student', 'submitted by', 'instructor', 'academic year', 'năm học'
        ]

        # cover check on section 1 in multi-section docs
        front_matter_stop = re.compile(
            r"^(CHƯƠNG\s+|CHAPTER\s+|MỤC\s+LỤC|TABLE\s+OF\s+CONTENTS|DANH\s+MỤC|DANH\s+SÁCH|LIST\s+OF|"
            r"LỜI\s+CẢM\s+ƠN|ACKNOWLEDGEMENTS?|LỜI\s+MỞ\s+ĐẦU|TÓM\s+TẮT|ABSTRACT|INTRODUCTION)\b",
            re.IGNORECASE
        )

        # scan up to 3 leading cover pages (handles main cover + inner cover separated by page breaks)
        page_chunks: List[Tuple[List[int], bool]] = []
        curr_chunk: List[int] = []
        total_scanned = 0
        for p_idx, p in enumerate(paragraphs, start=1):
            txt = get_visible_text(p._p, include_textboxes=True).strip()
            s_name = safe_style_name(p, "").lower()
            if s_name.startswith(("heading 1", "toc heading")) or (txt and front_matter_stop.match(txt)):
                break
            curr_chunk.append(p_idx)
            total_scanned += 1
            has_sect_br = len(p._p.xpath('.//w:sectPr')) > 0
            has_page_br = len(p._p.xpath('.//w:br[@w:type="page"]')) > 0
            if has_sect_br or has_page_br or len(curr_chunk) >= 25 or total_scanned >= 40:
                page_chunks.append((curr_chunk, has_sect_br or has_page_br))
                curr_chunk = []
                if has_sect_br or len(page_chunks) >= 3 or total_scanned >= 40:
                    break
        if curr_chunk and len(page_chunks) < 3:
            page_chunks.append((curr_chunk, False))

        for page_num, (chunk, ended_by_break) in enumerate(page_chunks, start=1):
            has_drawings = False
            all_text = []
            long_prose_count = 0
            for p_i in chunk:
                p = paragraphs[p_i - 1]
                if len(p._p.xpath('.//w:drawing') + p._p.xpath('.//w:pict')) > 0:
                    has_drawings = True
                vis_all = get_visible_text(p._p, include_textboxes=True)
                all_text.append(vis_all)
                vis_plain = get_visible_text(p._p, include_textboxes=False).strip()
                if len(vis_plain) > 220:
                    long_prose_count += 1
            comb = ' '.join(all_text).lower()
            kw_hits = sum(1 for k in cover_keywords if k in comb)
            has_kw = kw_hits >= 1 if (ended_by_break or has_drawings or len(doc.sections) > 1) else kw_hits >= 2
            if long_prose_count >= 2 and not has_kw:
                break
            if (page_num == 1 and (has_drawings or has_kw)) or (page_num > 1 and has_kw):
                cover_set.update(chunk)
            else:
                break

        if not cover_set and len(doc.sections) > 1 and 1 in sec_paras and len(sec_paras[1]) <= 25:
            s1_indices = sec_paras[1]
            has_drawings = any(
                len(paragraphs[p_i - 1]._p.xpath('.//w:drawing') + paragraphs[p_i - 1]._p.xpath('.//w:pict')) > 0
                for p_i in s1_indices
            )
            combined = ' '.join(get_visible_text(paragraphs[p_i - 1]._p, include_textboxes=True) for p_i in s1_indices).lower()
            if has_drawings or any(k in combined for k in cover_keywords):
                cover_set.update(s1_indices)

        return para_sec_map, cover_set

    @classmethod
    def detect_cover_tables(cls, doc: Document, cover_set: Set[int]) -> Set[int]:
        """return 1-based indices of tables inside the cover page range"""
        if not cover_set:
            return set()
        max_cover_p = max(cover_set)
        cover_tables: Set[int] = set()
        p_count = 0
        tbl_count = 0
        for el in doc._body._element:
            if el.tag.endswith('p'):
                p_count += 1
            elif el.tag.endswith('tbl'):
                tbl_count += 1
                if p_count <= max_cover_p:
                    cover_tables.add(tbl_count)
        return cover_tables

    @classmethod
    def detect_numbered_level(
        cls,
        text_strip: str,
        p=None,
        is_official: bool = False,
        after_appendix: bool = False,
        allow_xml_ilvl: bool = True,
        bullet_pairs: Optional[Set[Tuple[int, int]]] = None,
        num_lvl_texts: Optional[Dict[Tuple[int, int], str]] = None,
        body_font_size: float = 13.0,
        doc: Optional[Document] = None,
    ) -> Tuple[Optional[int], Optional[str], Optional[str]]:
        """
        tier 1: detect numbered heading level from keywords, numeric prefixes, or XML ilvl
        checked before unnumbered section names so '1.1 Danh mục...' maps to level 2
        """
        # chapter keyword (standalone title, not prose)
        m_ch = re.search(r"^(?:(?i:CHƯƠNG|CHAPTER|PHẦN|PART))\s+(\d+|[IVXLCDM]+)(?=[\s:\.\-–—]|$)", text_strip)
        if m_ch and is_likely_heading_text(text_strip, is_official):
            return 1, "chapter", m_ch.group(0)

        # decimal numbers (require dot/colon so bare years like '2026 marked...' do not match)
        m_num = re.match(r"^(\d+(?:\.\d+)+[\.\:]?|\d+[\.\:])\s+\S+", text_strip)
        if m_num and is_likely_heading_text(text_strip, is_official):
            num_str = m_num.group(1).rstrip(".:")
            parts = [part for part in num_str.split('.') if part]
            if not (len(parts) == 1 and int(parts[0]) > 20):
                return len(parts), "hand_typed", num_str

        # Roman subheadings (e.g. I.1)
        m_rom = re.match(r"^([IVXLCDM]+(?:\.\d+)+)[\.\:]?\s+\S+", text_strip)
        if m_rom and is_likely_heading_text(text_strip, is_official):
            num_str = m_rom.group(1)
            parts = [part for part in num_str.split('.') if part]
            return len(parts), "hand_typed_roman", num_str

        # lettered subheadings under APPENDICES / PHỤ LỤC
        if after_appendix:
            m_app = re.match(r"^([A-Z])\.\s+\S+", text_strip)
            if m_app and is_likely_heading_text(text_strip, is_official):
                return 2, "appendix_sub", m_app.group(1)

        # unnumbered front/back-matter section headers
        if cls.UNNUMBERED_SECTION_PATTERN.match(text_strip) and is_likely_heading_text(text_strip, is_official):
            return 1, "unnumbered_academic", text_strip

        # XML auto-numbering (<w:ilvl>) on Normal style: skip flat decimal lists unless multilevel/chapter or heading-styled
        if allow_xml_ilvl and p is not None and is_likely_heading_text(text_strip, is_official):
            style_name = safe_style_name(p, "Normal").lower()
            if style_name in ["normal", "body text", "chữ thường"]:
                ilvl = cls.get_xml_ilvl(p, bullet_pairs=bullet_pairs)
                if ilvl is not None:
                    num_id = int(p._p.pPr.numPr.numId.val)
                    lvl_text = (num_lvl_texts or {}).get((num_id, ilvl), "")
                    is_multilevel_or_chapter = (
                        len(cls._MULTILEVEL_PLACEHOLDER_RE.findall(lvl_text)) >= 2
                        or bool(cls._CHAPTER_LVL_TEXT_RE.search(lvl_text))
                    )
                    if is_multilevel_or_chapter or cls._has_heading_visual_cue(p, text_strip, body_font_size, doc):
                        return ilvl + 1, "xml_ilvl", str(ilvl + 1)

        return None, None, None

    @classmethod
    def extract_visual_signature(
        cls,
        p,
        body_font_size: float = 13.0,
        doc: Optional[Document] = None,
        body_font_name: Optional[str] = None,
    ) -> Optional[tuple]:
        """tier 2: visual signature tuple for unnumbered Normal-style heading candidates"""
        style_name = safe_style_name(p, "Normal").lower()
        if style_name not in ["normal", "body text", "chữ thường"]:
            return None

        if is_math_or_code_paragraph(p, doc):
            return None

        text_clean = p.text.strip()
        if not is_likely_heading_text(text_clean):
            return None

        non_empty_runs = [r for r in p.runs if r.text.strip()]
        if not non_empty_runs:
            return None

        max_font_size = 0.0
        for r in non_empty_runs:
            sz = r.font.size.pt if (r.font and r.font.size) else body_font_size
            if sz > max_font_size:
                max_font_size = sz
        if max_font_size == 0.0:
            max_font_size = body_font_size

        is_distinct_font = 0
        if doc is not None and body_font_name:
            run_fn = get_effective_font_name(non_empty_runs[0], p, doc)
            if run_fn and run_fn.lower() != body_font_name.lower():
                is_distinct_font = 1

        letters = "".join(c for c in text_clean if c.isalpha())
        is_all_caps = 1 if (len(letters) > 4 and letters.isupper()) else 0
        is_bold = 1 if all(r.font.bold is True for r in non_empty_runs) else 0
        is_italic = 1 if all(r.font.italic is True for r in non_empty_runs) else 0

        has_prominent = (max_font_size > body_font_size + 0.5) or is_all_caps or is_bold or is_distinct_font
        if has_prominent:
            return (round(max_font_size, 1), is_all_caps, is_distinct_font, is_bold, is_italic)
        return None

    @classmethod
    def extract_structure(
        cls,
        doc: Document,
        body_font_size: float = 13.0,
        max_heading_levels: int = 3
    ) -> DocumentStructure:
        """
        extract document structure with 3-tier heuristics:
        - tier 1: numbered prefix and XML ilvl
        - tier 2: visual signature clustering
        - tier 3: adjacency state machine and style check
        """
        structure = DocumentStructure()
        paragraphs = doc.paragraphs
        para_sec_map, cover_set = cls.detect_sections_and_cover(doc)
        structure.paragraph_section_map = para_sec_map
        structure.cover_page_paragraphs = sorted(list(cover_set))
        structure.cover_table_indices = sorted(list(cls.detect_cover_tables(doc, cover_set)))
        structure.total_paragraphs_count = len(paragraphs)

        # map tables following paragraphs to track table content under headings
        tables_after_p: Dict[int, List[int]] = {}
        p_count = 0
        tbl_count = 0
        for el in doc._body._element:
            if el.tag.endswith('p'):
                p_count += 1
            elif el.tag.endswith('tbl'):
                tbl_count += 1
                tables_after_p.setdefault(p_count, []).append(tbl_count)

        # find dominant body font so tier 2 ignores bold lead-ins in body font
        from collections import Counter
        font_votes: Counter = Counter()
        for p in paragraphs:
            s_l = safe_style_name(p, "Normal").lower()
            if s_l in ("normal", "body text", "chữ thường") and len(p.text.strip()) > 100 and p.runs:
                r0 = next((r for r in p.runs if r.text.strip()), None)
                if r0:
                    font_votes[get_effective_font_name(r0, p, doc)] += 1
        body_main_font = font_votes.most_common(1)[0][0] if font_votes else None

        # pass 1: extract tier 1 levels and collect tier 2 candidates
        bullet_pairs = cls._get_bullet_num_levels(doc)
        num_lvl_texts = cls._get_num_lvl_texts(doc)
        para_items = []
        tier2_candidates = []
        after_appendix = False
        in_bibliography = False

        strip_heading_prefix = re.compile(
            r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]?|\d+(\.\d+)*\s*[:\.\-–—]?)\s*",
            re.IGNORECASE
        )

        for p_idx, p in enumerate(paragraphs, start=1):
            if p_idx in cover_set:
                continue

            text_strip = get_visible_text(p._p).strip()
            if not text_strip:
                continue

            style_name = safe_style_name(p, "Normal")
            style_lower = style_name.lower()
            m_style = cls.HEADING_STYLE_PATTERN.match(style_name)
            is_official = bool(m_style)
            official_level = int(m_style.group(1)) if is_official else None

            # TOC heading anchor and built-in TOC styles (plain typed 'MỤC LỤC' without TOC field/SDT stays toc_found=False)
            if style_lower == "toc heading" or style_lower.startswith("toc "):
                structure.toc_found = True
                if structure.toc_paragraph_index is None:
                    structure.toc_paragraph_index = p_idx
            elif re.match(r"^(MỤC LỤC|TABLE OF CONTENTS)\b", text_strip, re.IGNORECASE):
                if structure.toc_paragraph_index is None:
                    structure.toc_paragraph_index = p_idx

            # allow numbered headings trapped in List styles (Word AutoFormat '1.2 Title')
            is_list_heading_candidate = style_lower.startswith("list") and bool(
                re.match(r"^(?:(?:CHƯƠNG|CHAPTER|PHẦN)\s+\d+|\d+\.\d+(?:\.\d+)*[\.\:]?\s+\S+)", text_strip, re.IGNORECASE)
            ) and is_likely_heading_text(text_strip, False)

            # skip TOC / index entries and normal list bullets
            is_toc_entry = (
                is_toc_or_index_entry(p, text_strip)
                or style_lower.startswith("caption")
                or (style_lower.startswith("list") and not is_list_heading_candidate)
            )

            # bibliography header (ignore cover, TOC, list bullets, and prose)
            is_bib_header = not is_toc_entry and is_bibliography_heading(p, text_strip, cover_set=cover_set, p_idx=p_idx)
            if is_bib_header:
                structure.bibliography_heading_index = p_idx
                in_bibliography = True

            if not is_toc_entry and is_appendix_heading(p, text_strip):
                after_appendix = True
                in_bibliography = False

            if is_toc_entry:
                t1_lvl, t1_kind, t1_str = None, None, None
            else:
                t1_lvl, t1_kind, t1_str = cls.detect_numbered_level(
                    text_strip,
                    p,
                    is_official=is_official,
                    after_appendix=after_appendix,
                    allow_xml_ilvl=(not in_bibliography or is_bib_header),
                    bullet_pairs=bullet_pairs,
                    num_lvl_texts=num_lvl_texts,
                    body_font_size=body_font_size,
                    doc=doc,
                )
                # treat 1.1.. lines in List style as headings for heading inspection
                if t1_lvl is None and is_list_heading_candidate:
                    t1_lvl, t1_kind, t1_str = cls.detect_numbered_level(
                        text_strip, None, is_official=False, after_appendix=after_appendix
                    )

            v_sig = None
            if not is_official and not is_toc_entry and t1_lvl is None:
                v_sig = cls.extract_visual_signature(p, body_font_size, doc=doc, body_font_name=body_main_font)
                if v_sig:
                    tier2_candidates.append(v_sig)

            # compute visual size anchor from official/Tier 1 Heading 1 paragraphs
            p_size_val = None
            if is_official or t1_lvl == 1:
                r_first = next((r for r in p.runs if r.text.strip()), None)
                p_size_val = get_effective_font_size(r_first, p, doc) if r_first else None

            para_items.append({
                "p_idx": p_idx,
                "text": text_strip,
                "style_name": style_name,
                "is_official": is_official,
                "official_level": official_level,
                "t1_lvl": t1_lvl,
                "t1_kind": t1_kind,
                "t1_str": t1_str,
                "v_sig": v_sig,
                "p_size": p_size_val,
                "section_index": para_sec_map.get(p_idx, 1)
            })

        # pass 2: tier 2 visual clustering; drop body-sized bold lines when stronger headings exist
        has_official_outline = any(it["is_official"] for it in para_items)
        has_rich_tier1 = sum(
            1 for it in para_items
            if it["t1_kind"] in ("chapter", "hand_typed", "hand_typed_roman")
        ) >= 3
        has_distinct_heading_font = any(sig[2] == 1 for sig in tier2_candidates)
        if has_official_outline or has_rich_tier1 or has_distinct_heading_font:
            tier2_candidates = [
                sig for sig in tier2_candidates
                if sig[0] > body_font_size + 0.5 or sig[1] == 1 or sig[2] == 1
            ]
            for it in para_items:
                if it["v_sig"] and it["v_sig"] not in tier2_candidates:
                    it["v_sig"] = None

        unique_sigs = sorted(list(set(tier2_candidates)), reverse=True)
        sig_to_level = {}
        for rank, sig in enumerate(unique_sigs, start=1):
            sig_to_level[sig] = min(rank, 4)

        h1_sizes = [
            it["p_size"] for it in para_items
            if it.get("p_size") is not None and ((it["is_official"] and it["official_level"] == 1) or it["t1_lvl"] == 1)
        ]
        has_h1_anchor = bool(h1_sizes)
        h1_ref_size = max(h1_sizes) if h1_sizes else None

        # pass 3: tier 3 adjacency state machine and outline tree
        current_node: Optional[HeadingNode] = None
        node_counter = 0
        stack: List[HeadingNode] = []
        prev_heading = None

        for item in para_items:
            p_idx = item["p_idx"]
            text_strip = item["text"]
            style_name = item["style_name"]
            is_official = item["is_official"]
            official_level = item["official_level"]
            t1_lvl = item["t1_lvl"]
            t1_str = item["t1_str"]
            v_sig = item["v_sig"]
            sec_idx = item["section_index"]

            inferred_level = None
            has_tier1 = False
            detection_tier = 1
            confidence = "HIGH"
            requires_confirmation = False

            # flag heading styles whose prefix contradicts their assigned level (e.g. '1.2' on Heading 3)
            level_mismatch = (
                is_official
                and t1_lvl is not None
                and item["t1_kind"] in ("chapter", "hand_typed", "hand_typed_roman", "appendix_sub")
                and min(t1_lvl, max(max_heading_levels, 5)) != official_level
            )

            if is_official and not level_mismatch:
                inferred_level = official_level
                has_tier1 = bool(t1_lvl)
            elif t1_lvl is not None:
                inferred_level = t1_lvl
                has_tier1 = True
            elif v_sig in sig_to_level:
                # anchor Tier 2 visual level to H1 size and nearest official parent in stack
                lvl = sig_to_level[v_sig]
                if has_h1_anchor and h1_ref_size is not None and v_sig[0] < h1_ref_size - 0.5:
                    lvl = max(lvl, 2)
                if stack:
                    parent_bound = min(stack[-1].level + 1, max(max_heading_levels, 4))
                    min_floor = 2 if (has_h1_anchor and h1_ref_size is not None and v_sig[0] < h1_ref_size - 0.5) else lvl
                    lvl = min(max(lvl, min_floor), parent_bound)
                inferred_level = lvl
                has_tier1 = False
                detection_tier = 2
                confidence = "LOW"
                requires_confirmation = True

            if inferred_level is None:
                # body paragraph resets adjacency check
                prev_heading = None
                if current_node:
                    current_node.content_paragraph_indices.append(p_idx)
                    if tables_after_p.get(p_idx):
                        current_node.table_indices.extend(tables_after_p[p_idx])
                continue

            node_counter += 1
            node = HeadingNode(
                node_id=node_counter,
                level=inferred_level,
                style_name=style_name,
                is_official_heading_style=is_official,
                text=text_strip,
                paragraph_index=p_idx,
                section_index=sec_idx,
                numbering=t1_str
            )

            has_subsequent_tables = bool(tables_after_p.get(p_idx))
            if has_subsequent_tables:
                node.table_indices.extend(tables_after_p[p_idx])

            if is_official and not level_mismatch:
                structure.all_headings.append(node)
                current_node = node

                # maintain tree stack for official headings only
                while stack and stack[-1].level >= inferred_level:
                    stack.pop()

                if stack:
                    if inferred_level - stack[-1].level > 1:
                        structure.hierarchy_violations.append({
                            "type": "SKIPPED_LEVEL",
                            "parent_level": stack[-1].level,
                            "current_level": inferred_level,
                            "paragraph_index": p_idx,
                            "text": text_strip
                        })
                    stack[-1].children.append(node)
                else:
                    structure.outline_tree.append(node)

                stack.append(node)
            else:
                expected_style = f"Heading {min(inferred_level, max(max_heading_levels, 5))}"
                structure.unassigned_headings.append({
                    "derived_level": inferred_level,
                    "expected_style": expected_style,
                    "actual_style": style_name,
                    "paragraph_index": p_idx,
                    "text": text_strip,
                    "numbering": t1_str,
                    "section_index": sec_idx,
                    "detection_tier": detection_tier,
                    "confidence": confidence,
                    "requires_confirmation": requires_confirmation,
                })

            if inferred_level > max_heading_levels:
                structure.adjacent_heading_issues.append({
                    "type": "MAX_LEVEL_EXCEEDED",
                    "level": inferred_level,
                    "paragraph_index": p_idx,
                    "text": text_strip
                })

            # reset adjacency when a table sits between two headings
            if prev_heading is not None:
                prev_p = prev_heading.get("paragraph_index")
                if prev_p and tables_after_p.get(prev_p):
                    prev_heading = None

            # tier 3 adjacency check
            if prev_heading is not None:
                prev_lvl = prev_heading["level"]
                prev_snippet = prev_heading["snippet"]
                prev_has_t1 = prev_heading["has_tier1"]
                prev_sig_val = prev_heading["visual_sig"]

                if inferred_level > prev_lvl + 1:
                    structure.adjacent_heading_issues.append({
                        "type": "SKIPPED_LEVEL",
                        "parent_level": prev_lvl,
                        "current_level": inferred_level,
                        "paragraph_index": p_idx,
                        "text": text_strip,
                        "prev_snippet": prev_snippet
                    })
                elif inferred_level <= prev_lvl:
                    # anchor to the empty heading itself so preview highlights and Word comments land on it
                    structure.adjacent_heading_issues.append({
                        "type": "EMPTY_SECTION",
                        "parent_level": prev_lvl,
                        "current_level": inferred_level,
                        "paragraph_index": prev_heading["paragraph_index"],
                        "text": prev_heading["text"],
                        "next_snippet": text_strip[:60]
                    })

                if not prev_has_t1 and not has_tier1 and prev_sig_val == v_sig and v_sig is not None:
                    structure.adjacent_heading_issues.append({
                        "type": "AMBIGUOUS_HIERARCHY",
                        "paragraph_index": p_idx,
                        "text": text_strip,
                        "prev_snippet": prev_snippet
                    })

            # update prev_heading (reset if followed immediately by a table)
            if has_subsequent_tables:
                prev_heading = None
            else:
                prev_heading = {
                    "level": inferred_level,
                    "text": text_strip,
                    "snippet": text_strip[:60],
                    "paragraph_index": p_idx,
                    "has_tier1": has_tier1,
                    "visual_sig": v_sig
                }

        # detect Word built-in TOC (<w:sdt> or TOC field) and bibliography wrapped in <w:sdt>
        if not structure.toc_found and (doc_has_sdt_toc(doc) or doc_has_toc_field(doc)):
            structure.toc_found = True
        if structure.bibliography_heading_index is None:
            sdt_bib_found, _, sdt_anchor_p = extract_sdt_bibliography(doc)
            if sdt_bib_found:
                structure.bibliography_heading_index = sdt_anchor_p

        return structure
