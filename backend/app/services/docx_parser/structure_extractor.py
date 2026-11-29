import re
from typing import List, Dict, Any, Optional, Set, Tuple
from pydantic import BaseModel, Field
from docx import Document

from backend.app.services.docx_parser.style_extractor import get_visible_text, is_toc_or_index_entry, get_effective_font_name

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
    """
    Determine if text represents a genuine section heading title,
    rather than body text, bullet point, caption, image placeholder, or table source note.
    """
    if is_official_style:
        return True
    text_clean = text.strip()
    is_numbered_prefix = bool(re.match(r"^(?:(?:CHƯƠNG|CHAPTER|PHẦN|PART)\s+(?:\d+|[IVXLCDM]+)|\d+(?:\.\d+)+[\.\:]?|\d+[\.\:])\s+\S+", text_clean, re.IGNORECASE))
    max_len = 160 if is_numbered_prefix else 110
    if not text_clean or len(text_clean) >= max_len:
        return False
    # List bullets or symbols
    if text_clean.startswith(('•', '-', '–', '—', '*', 'o ', '', '', '■', '▪')):
        return False
    # Captions (numbered like 'Bảng 1.1', 'Table 2:', NOT real chapter titles like 'BẢNG TỔNG HỢP...')
    if re.match(r"^(bảng|hình|table|figure|biểu\s+đồ|sơ\s+đồ|chart)\s*(?:[:\.]|\d+|[ivxlcdm]+\b)", text_clean, re.IGNORECASE):
        return False
    # Image placeholders or source citations
    if text_clean.startswith(('[---', '---', '[Hình', '[Image', 'Nguồn:', 'Source:')):
        return False
    # Entirely parenthesized/bracketed notes or formula equations (allow headings ending with acronyms like '(CBF)' or '(sp_...)')
    if (
        (text_clean.startswith('(') and text_clean.endswith(')'))
        or (text_clean.startswith('[') and text_clean.endswith(']'))
        or (text_clean.startswith('{') and text_clean.endswith('}'))
    ):
        return False
    if '=' in text_clean and any(op in text_clean for op in ('+', '-', '*', '/')):
        return False
    # Must start with alphanumeric character
    if not text_clean[0].isalnum():
        return False
    # Cover and institution header lines (Vietnamese & English)
    if text_clean.lower().startswith((
        'báo cáo', 'đơn vị đào tạo', 'trường đại học', 'bộ giáo dục',
        'cán bộ hướng dẫn', 'sinh viên thực hiện', 'giảng viên hướng dẫn',
        'ministry of', 'can tho university', 'college of', 'department of',
        'graduation project', 'thesis report', 'supervisor:', 'student:', 'instructor:',
        'submitted by', 'academic year',
    )):
        return False
    # Colon separator: verify it is not a body sentence description
    if ':' in text_clean:
        _, suffix = text_clean.split(':', 1)
        suffix = suffix.strip()
        if suffix.endswith('.') or (not is_numbered_prefix and len(suffix.split()) > 16):
            return False
    # Real headings do not end in sentence punctuation
    if text_clean.endswith(('.', ':', ';', ',')):
        return False
    return True

class StructureExtractor:
    """Extracts hierarchical outline structure, detects sections/cover, and verifies heading styles."""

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

    @staticmethod
    def get_xml_ilvl(paragraph) -> Optional[int]:
        """Read XML <w:ilvl> from paragraph properties if present."""
        try:
            pPr = paragraph._p.pPr
            if pPr is not None and pPr.numPr is not None:
                ilvl = pPr.numPr.ilvl
                if ilvl is not None and ilvl.val is not None:
                    return int(ilvl.val)
        except Exception:
            pass
        return None

    @classmethod
    def detect_sections_and_cover(cls, doc: Document) -> Tuple[Dict[int, int], Set[int]]:
        """Map paragraph indices to section index and detect cover page paragraphs."""
        para_sec_map: Dict[int, int] = {}
        curr_sec = 1
        sec_paras: Dict[int, List[int]] = {}

        for p_idx, p in enumerate(doc.paragraphs, start=1):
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

        # Multi-section document cover check on section 1
        front_matter_stop = re.compile(
            r"^(CHƯƠNG\s+|CHAPTER\s+|MỤC\s+LỤC|TABLE\s+OF\s+CONTENTS|DANH\s+MỤC|DANH\s+SÁCH|LIST\s+OF|"
            r"LỜI\s+CẢM\s+ƠN|ACKNOWLEDGEMENTS?|LỜI\s+MỞ\s+ĐẦU|TÓM\s+TẮT|ABSTRACT|INTRODUCTION)\b",
            re.IGNORECASE
        )

        # Scan leading paragraphs before first structural heading/front-matter header or section break
        cand: List[int] = []
        for p_idx, p in enumerate(doc.paragraphs, start=1):
            txt = get_visible_text(p._p).strip()
            s_name = p.style.name.lower() if p.style else ""
            if s_name.startswith(("heading 1", "toc heading")) or (txt and front_matter_stop.match(txt)):
                break
            cand.append(p_idx)
            if len(p._p.xpath('.//w:sectPr')) > 0 or len(p._p.xpath('.//w:br[@w:type="page"]')) > 0 or len(cand) >= 25:
                break

        if 0 < len(cand) <= 25:
            has_drawings = False
            all_text = []
            for p_i in cand:
                p = doc.paragraphs[p_i - 1]
                if len(p._p.xpath('.//w:drawing') + p._p.xpath('.//w:pict')) > 0:
                    has_drawings = True
                all_text.append(get_visible_text(p._p))
            comb = ' '.join(all_text).lower()
            if has_drawings or any(k in comb for k in cover_keywords):
                cover_set.update(cand)

        if not cover_set and len(doc.sections) > 1 and 1 in sec_paras and len(sec_paras[1]) <= 25:
            s1_indices = sec_paras[1]
            has_drawings = any(
                len(doc.paragraphs[p_i - 1]._p.xpath('.//w:drawing') + doc.paragraphs[p_i - 1]._p.xpath('.//w:pict')) > 0
                for p_i in s1_indices
            )
            combined = ' '.join(get_visible_text(doc.paragraphs[p_i - 1]._p) for p_i in s1_indices).lower()
            if has_drawings or any(k in combined for k in cover_keywords):
                cover_set.update(s1_indices)

        return para_sec_map, cover_set

    @classmethod
    def detect_cover_tables(cls, doc: Document, cover_set: Set[int]) -> Set[int]:
        """Identify 1-based table indices residing inside the detected cover page range."""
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
    ) -> Tuple[Optional[int], Optional[str], Optional[str]]:
        """
        Tier 1: Identify numbered heading level from keywords, numeric patterns, or Word XML ilvl.
        Numbered chapter/decimal prefixes are checked before unnumbered section names so e.g.
        '1.1 Danh mục ký hiệu...' maps to Level 2 rather than Level 1.
        """
        # Priority 1: Chapter keyword (must look like a standalone heading title, not body prose)
        m_ch = re.search(r"^(?:CHƯƠNG|CHAPTER)\s+(\d+|[IVXLCDM]+)\b", text_strip, re.IGNORECASE)
        if m_ch and is_likely_heading_text(text_strip, is_official):
            return 1, "chapter", m_ch.group(0)

        # Priority 2: Hand-typed decimal numbers (e.g. 1.1, 1.1., 1.1:, 1.1.1.1:, or 1. Title)
        # Require dot or colon so bare integers like '2026 marked...' never match.
        m_num = re.match(r"^(\d+(?:\.\d+)+[\.\:]?|\d+[\.\:])\s+\S+", text_strip)
        if m_num and is_likely_heading_text(text_strip, is_official):
            num_str = m_num.group(1).rstrip(".:")
            parts = [part for part in num_str.split('.') if part]
            if not (len(parts) == 1 and int(parts[0]) > 20):
                return len(parts), "hand_typed", num_str

        # Roman numeral subheadings (e.g. I.1)
        m_rom = re.match(r"^([IVXLCDM]+(?:\.\d+)+)[\.\:]?\s+\S+", text_strip)
        if m_rom and is_likely_heading_text(text_strip, is_official):
            num_str = m_rom.group(1)
            parts = [part for part in num_str.split('.') if part]
            return len(parts), "hand_typed_roman", num_str

        # Appendix lettered subheadings appearing under APPENDICES / PHỤ LỤC (e.g. A. Research Ethics...)
        if after_appendix:
            m_app = re.match(r"^([A-Z])\.\s+\S+", text_strip)
            if m_app and is_likely_heading_text(text_strip, is_official):
                return 2, "appendix_sub", m_app.group(1)

        # Unnumbered standard academic sections (must be front/back-matter header, not body Heading 2)
        if cls.UNNUMBERED_SECTION_PATTERN.match(text_strip) and is_likely_heading_text(text_strip, is_official):
            return 1, "unnumbered_academic", text_strip

        # Priority 3: Word XML auto-numbering (<w:ilvl>) on Normal style
        if p is not None and is_likely_heading_text(text_strip, is_official):
            style_name = p.style.name.lower() if p.style else "normal"
            if style_name in ["normal", "body text", "chữ thường"]:
                ilvl = cls.get_xml_ilvl(p)
                if ilvl is not None:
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
        """
        Tier 2: Extract sortable visual signature tuple
        (font_size, is_all_caps, is_distinct_font, is_bold, is_italic)
        for unnumbered candidate paragraphs with Normal style.
        """
        style_name = p.style.name.lower() if p.style else "normal"
        if style_name not in ["normal", "body text", "chữ thường"]:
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
        Extract document structure using deterministic 3-tier heading heuristics:
        Tier 1: Numbered index and XML auto-numbering
        Tier 2: Visual signature clustering across whole document
        Tier 3: Adjacency state machine & style validation
        """
        structure = DocumentStructure()
        para_sec_map, cover_set = cls.detect_sections_and_cover(doc)
        structure.paragraph_section_map = para_sec_map
        structure.cover_page_paragraphs = sorted(list(cover_set))
        structure.cover_table_indices = sorted(list(cls.detect_cover_tables(doc, cover_set)))
        structure.total_paragraphs_count = len(doc.paragraphs)

        # Map tables occurring after paragraphs to capture table content under headings
        tables_after_p: Dict[int, List[int]] = {}
        p_count = 0
        tbl_count = 0
        for el in doc._body._element:
            if el.tag.endswith('p'):
                p_count += 1
            elif el.tag.endswith('tbl'):
                tbl_count += 1
                tables_after_p.setdefault(p_count, []).append(tbl_count)

        # Determine dominant prose body font family once so Tier 2 can separate heading-font headings from plain body bold lead-ins
        from collections import Counter
        font_votes: Counter = Counter()
        for p in doc.paragraphs:
            s_l = (p.style.name or "").lower() if p.style else "normal"
            if s_l in ("normal", "body text", "chữ thường") and len(p.text.strip()) > 100 and p.runs:
                r0 = next((r for r in p.runs if r.text.strip()), None)
                if r0:
                    font_votes[get_effective_font_name(r0, p, doc)] += 1
        body_main_font = font_votes.most_common(1)[0][0] if font_votes else None

        # 1. First pass: extract Tier 1 levels and collect Tier 2 candidates
        para_items = []
        tier2_candidates = []
        after_appendix = False

        strip_heading_prefix = re.compile(
            r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]?|\d+(\.\d+)*\s*[:\.\-–—]?)\s*",
            re.IGNORECASE
        )

        for p_idx, p in enumerate(doc.paragraphs, start=1):
            if p_idx in cover_set:
                continue

            text_strip = get_visible_text(p._p).strip()
            if not text_strip:
                continue

            style_name = p.style.name if p.style else "Normal"
            style_lower = style_name.lower()
            m_style = cls.HEADING_STYLE_PATTERN.match(style_name)
            is_official = bool(m_style)
            official_level = int(m_style.group(1)) if is_official else None

            # Detect Table of Contents title
            if re.match(r"^(MỤC LỤC|TABLE OF CONTENTS)", text_strip, re.IGNORECASE) or style_lower == "toc heading":
                structure.toc_found = True
                structure.toc_paragraph_index = p_idx

            # Allow explicitly numbered multi-level Headings trapped in List styles (Word AutoFormat '1.2 Title')
            is_list_heading_candidate = style_lower.startswith("list") and bool(
                re.match(r"^(?:(?:CHƯƠNG|CHAPTER|PHẦN)\s+\d+|\d+\.\d+(?:\.\d+)*[\.\:]?\s+\S+)", text_strip, re.IGNORECASE)
            ) and is_likely_heading_text(text_strip, False)

            # Skip TOC / List of Tables / List of Figures entries and true list bullets
            is_toc_entry = (
                is_toc_or_index_entry(p, text_strip)
                or style_lower.startswith("caption")
                or (style_lower.startswith("list") and not is_list_heading_candidate)
            )

            # Detect Bibliography section header (ignoring TOC entry lines like 'TÀI LIỆU THAM KHẢO\t39')
            clean_hdr = strip_heading_prefix.sub("", text_strip).strip()
            if not is_toc_entry and re.match(r"^(TÀI\s+LIỆU\s+THAM\s+KHẢO|REFERENCES|BIBLIOGRAPHY)\b", clean_hdr, re.IGNORECASE):
                structure.bibliography_heading_index = p_idx

            if not is_toc_entry and re.match(r"^(PHỤ\s+LỤC|APPENDI(?:X|CES))\b", clean_hdr, re.IGNORECASE):
                after_appendix = True

            if is_toc_entry:
                t1_lvl, t1_kind, t1_str = None, None, None
            else:
                t1_lvl, t1_kind, t1_str = cls.detect_numbered_level(
                    text_strip, p, is_official=is_official, after_appendix=after_appendix
                )
                # Treat plain List Paragraph starting with 1.1.. as hand_typed heading so AutoFix rescues it
                if t1_lvl is None and is_list_heading_candidate:
                    t1_lvl, t1_kind, t1_str = cls.detect_numbered_level(text_strip, None, is_official=False, after_appendix=after_appendix)

            v_sig = None
            if not is_official and not is_toc_entry and t1_lvl is None:
                v_sig = cls.extract_visual_signature(p, body_font_size, doc=doc, body_font_name=body_main_font)
                if v_sig:
                    tier2_candidates.append(v_sig)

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
                "section_index": para_sec_map.get(p_idx, 1)
            })

        # 2. Tier 2: Rank visual signatures descending
        # Filter out plain body-sized, body-font, non-all-caps bold lines (e.g. 'Subsystem Collaboration')
        # whenever an explicit outline OR distinct heading font/larger headings exist.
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

        # 3. Second pass: Tier 3 Adjacency State Machine and official outline tree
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

            # Official Heading styles whose explicit prefix contradicts their level (e.g. '1.2 Title' set to Heading 3)
            # are flagged as unassigned/mismatched so AutoFix reassigns them to their true numbering level.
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
                inferred_level = sig_to_level[v_sig]
                has_tier1 = False

            if inferred_level is None:
                # Regular body paragraph: reset adjacency state machine
                prev_heading = None
                if current_node:
                    current_node.content_paragraph_indices.append(p_idx)
                    if tables_after_p.get(p_idx):
                        current_node.table_indices.extend(tables_after_p[p_idx])
                continue

            # Heading detected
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

            # Associate any tables immediately following this heading
            has_subsequent_tables = bool(tables_after_p.get(p_idx))
            if has_subsequent_tables:
                node.table_indices.extend(tables_after_p[p_idx])

            if is_official and not level_mismatch:
                structure.all_headings.append(node)
                current_node = node

                # Maintain hierarchical tree stack for official headings only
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
                    "section_index": sec_idx
                })

            # Max level exceeded check
            if inferred_level > max_heading_levels:
                structure.adjacent_heading_issues.append({
                    "type": "MAX_LEVEL_EXCEEDED",
                    "level": inferred_level,
                    "paragraph_index": p_idx,
                    "text": text_strip
                })

            # If the previous heading was followed by a table, that section has table content
            if prev_heading is not None:
                prev_p = prev_heading.get("paragraph_index")
                if prev_p and tables_after_p.get(prev_p):
                    prev_heading = None

            # Adjacency state machine checks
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
                    structure.adjacent_heading_issues.append({
                        "type": "EMPTY_SECTION",
                        "parent_level": prev_lvl,
                        "current_level": inferred_level,
                        "paragraph_index": p_idx,
                        "text": text_strip,
                        "prev_snippet": prev_snippet
                    })

                if not prev_has_t1 and not has_tier1 and prev_sig_val == v_sig and v_sig is not None:
                    structure.adjacent_heading_issues.append({
                        "type": "AMBIGUOUS_HIERARCHY",
                        "paragraph_index": p_idx,
                        "text": text_strip,
                        "prev_snippet": prev_snippet
                    })

            # Update prev_heading (if current heading is immediately followed by a table, reset adjacency)
            if has_subsequent_tables:
                prev_heading = None
            else:
                prev_heading = {
                    "level": inferred_level,
                    "snippet": text_strip[:60],
                    "paragraph_index": p_idx,
                    "has_tier1": has_tier1,
                    "visual_sig": v_sig
                }

        return structure
