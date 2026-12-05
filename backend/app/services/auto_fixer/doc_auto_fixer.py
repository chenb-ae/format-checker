import re
from io import BytesIO
from typing import Union, BinaryIO, Optional, Set, Dict, Any, Tuple
from pathlib import Path

from docx import Document
from docx.shared import Cm, Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.style import WD_STYLE_TYPE
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.opc.packuri import PackURI
from docx.opc.part import XmlPart
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import qn, nsdecls

from backend.app.schemas.rule_schema import InspectionRuleConfig, HeadingLevelRule
from backend.app.services.docx_parser.structure_extractor import is_likely_heading_text, StructureExtractor
from backend.app.services.docx_parser.style_extractor import (
    get_visible_text,
    is_toc_or_index_entry,
    get_effective_alignment,
    is_effectively_all_caps,
)


def int_to_roman(num: int) -> str:
    """convert integer to uppercase Roman numeral"""
    if num <= 0:
        return str(num)
    val = [1000, 900, 500, 400, 100, 90, 50, 40, 10, 9, 5, 4, 1]
    syb = ["M", "CM", "D", "CD", "C", "XC", "L", "XL", "X", "IX", "V", "IV", "I"]
    roman_num = ""
    i = 0
    while num > 0:
        for _ in range(num // val[i]):
            roman_num += syb[i]
            num -= val[i]
        i += 1
    return roman_num


def int_to_alpha(num: int) -> str:
    """convert 1-26 to A-Z"""
    if 1 <= num <= 26:
        return chr(ord("A") + num - 1)
    return str(num)


STRIP_HEADING_PREFIX_REGEX = re.compile(
    r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]*|"
    r"(?:[IVXLCDM]+\.\d+|\d+(?:\.\d+)*)\s*[:\.\-–—]*|"
    r"\b(?:X{0,3}(?:IX|IV|V?I{1,3}))\b\s*[:\.\-–—]+\s*)\s*",
    re.IGNORECASE,
)


def strip_existing_heading_prefix(text: str) -> str:
    """strip leading chapter words or numbers from a heading title"""
    cleaned = STRIP_HEADING_PREFIX_REGEX.sub("", text).strip()
    return cleaned if cleaned else text


ALIGNMENT_MAP = {
    "LEFT": WD_ALIGN_PARAGRAPH.LEFT,
    "CENTER": WD_ALIGN_PARAGRAPH.CENTER,
    "RIGHT": WD_ALIGN_PARAGRAPH.RIGHT,
    "JUSTIFY": WD_ALIGN_PARAGRAPH.JUSTIFY,
}


class DocAutoFixer:
    """normalize DOCX styles, numbering, margins, captions, paragraphs, and tables"""

    HEADING_1_REGEX = re.compile(
        r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+))\b",
        re.IGNORECASE,
    )
    HEADING_2_REGEX = re.compile(r"^(?:\d+\.\d+|[IVXLCDM]+\.\d+)(?!\.\d)[\.\:]?\b")
    HEADING_3_REGEX = re.compile(r"^(?:\d+\.\d+\.\d+|[IVXLCDM]+\.\d+\.\d+)(?!\.\d)[\.\:]?\b")
    HEADING_4_REGEX = re.compile(r"^(?:\d+\.\d+\.\d+\.\d+|[IVXLCDM]+\.\d+\.\d+\.\d+)(?!\.\d)[\.\:]?\b")
    HEADING_5_REGEX = re.compile(r"^(?:\d+\.\d+\.\d+\.\d+\.\d+|[IVXLCDM]+\.\d+\.\d+\.\d+\.\d+)(?!\.\d)[\.\:]?\b")
    UNNUMBERED_SECTION_REGEX = re.compile(
        r"^(LỜI\s+CẢM\s+ƠN|LỜI\s+CẢM\s+TẠ|ACKNOWLEDGEMENTS?|"
        r"LỜI\s+CAM\s+ĐOAN|DECLARATION|"
        r"TÓM\s+TẮT.*|ABSTRACT.*|"
        r"LỜI\s+MỞ\s+ĐẦU|LỜI\s+NÓI\s+ĐẦU|MỞ\s+ĐẦU|"
        r"MỤC\s+LỤC.*|TABLE\s+OF\s+CONTENTS.*|"
        r"DANH\s+MỤC.*|DANH\s+SÁCH.*|LIST\s+OF.*|"
        r"INTRODUCTION|TỔNG\s+QUAN(\s+TÀI\s+LIỆU)?|LITERATURE\s+REVIEW|"
        r"PHƯƠNG\s+PHÁP(\s+NGHIÊN\s+CỨU)?|RESEARCH\s+METHODOLOGY|METHODOLOGY|"
        r"KẾT\s+QUẢ\s+VÀ\s+THẢO\s+LUẬN|RESULTS\s+AND\s+DISCUSSION|"
        r"KẾT\s+LUẬN(\s+VÀ\s+KIẾN\s+NGHỊ)?|CONCLUSIONS?(\s+AND\s+RECOMMENDATIONS)?|"
        r"TÀI\s+LIỆU\s+THAM\s+KHẢO.*|TÀI\s+LIỆU\s+TRÍCH\s+DẪN.*|REFERENCES.*|BIBLIOGRAPHY.*|"
        r"PHỤ\s+LỤC.*|APPENDI(?:X|CES).*)\b",
        re.IGNORECASE,
    )
    NON_NUMBERED_SECTIONS = re.compile(
        r"^(LỜI\s+CẢM\s+ƠN|LỜI\s+CẢM\s+TẠ|ACKNOWLEDGEMENTS?|"
        r"LỜI\s+CAM\s+ĐOAN|DECLARATION|"
        r"TÓM\s+TẮT.*|ABSTRACT.*|"
        r"LỜI\s+MỞ\s+ĐẦU|LỜI\s+NÓI\s+ĐẦU|MỞ\s+ĐẦU|"
        r"MỤC\s+LỤC.*|TABLE\s+OF\s+CONTENTS.*|"
        r"DANH\s+MỤC.*|DANH\s+SÁCH.*|LIST\s+OF.*|"
        r"TÀI\s+LIỆU\s+THAM\s+KHẢO.*|TÀI\s+LIỆU\s+TRÍCH\s+DẪN.*|REFERENCES.*|BIBLIOGRAPHY.*|"
        r"PHỤ\s+LỤC.*|APPENDI(?:X|CES).*)\b",
        re.IGNORECASE,
    )
    TABLE_CAPTION_REGEX = re.compile(r"^(Bảng|Table)(\s*[:\.]|\s+\d+|\s+[IVXLCDM]+)", re.IGNORECASE)
    FIGURE_CAPTION_REGEX = re.compile(r"^(Hình|Figure|Biểu đồ|Đồ thị|Sơ đồ|Chart)(\s*[:\.]|\s+\d+|\s+[IVXLCDM]+)", re.IGNORECASE)
    BIBLIOGRAPHY_TITLE_REGEX = re.compile(r"^(TÀI\s+LIỆU\s+THAM\s+KHẢO|REFERENCES|BIBLIOGRAPHY)\b", re.IGNORECASE)

    @classmethod
    def clear_first_line_indent(cls, p):
        """clear first_line_indent so paragraph inherits style or list indent"""
        p.paragraph_format.first_line_indent = None
        if p._p.pPr is not None:
            ind_elem = p._p.pPr.find(qn("w:ind"))
            if ind_elem is not None and not ind_elem.attrib:
                p._p.pPr.remove(ind_elem)

    @classmethod
    def set_unnumbered_numpr(cls, p):
        """set numId=0 to suppress multilevel list numbering on unnumbered headings"""
        pPr = p._p.get_or_add_pPr()
        numPr = pPr.find(qn("w:numPr"))
        if numPr is not None:
            pPr.remove(numPr)
        numPr = OxmlElement("w:numPr")
        ilvl = OxmlElement("w:ilvl")
        ilvl.set(qn("w:val"), "0")
        numPr.append(ilvl)
        numId = OxmlElement("w:numId")
        numId.set(qn("w:val"), "0")
        numPr.append(numId)
        pPr.append(numPr)

    @classmethod
    def clear_paragraph_numpr(cls, p):
        """clear numPr override so paragraph inherits style multilevel numbering"""
        if p._p.pPr is not None:
            numPr = p._p.pPr.find(qn("w:numPr"))
            if numPr is not None:
                p._p.pPr.remove(numPr)

    @classmethod
    def set_font_in_rpr(cls, rPr, font_name: str):
        """set font family across ascii, hAnsi, and cs attributes"""
        rFonts = rPr.find(qn("w:rFonts"))
        if rFonts is None:
            rFonts = OxmlElement("w:rFonts")
            rPr.append(rFonts)
        rFonts.set(qn("w:ascii"), font_name)
        rFonts.set(qn("w:hAnsi"), font_name)
        rFonts.set(qn("w:cs"), font_name)

    @staticmethod
    def _replace_paragraph_text_preserving_bookmarks(p, new_text: str):
        """update paragraph text without removing <w:bookmarkStart>/<w:bookmarkEnd> anchors used by TOC"""
        if p.text == new_text:
            return
        p_elm = p._p
        direct_runs = [child for child in list(p_elm) if child.tag == qn("w:r")]
        if not direct_runs:
            p.add_run(new_text)
            return
        # update first run and drop extra <w:r> nodes while keeping bookmarks intact
        first_run = direct_runs[0]
        for child in list(first_run):
            if child.tag in (qn("w:t"), qn("w:tab"), qn("w:br")):
                first_run.remove(child)
        t_elm = OxmlElement("w:t")
        if new_text.startswith(" ") or new_text.endswith(" "):
            t_elm.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        t_elm.text = new_text
        first_run.append(t_elm)
        for extra_run in direct_runs[1:]:
            p_elm.remove(extra_run)

    @staticmethod
    def _ensure_numbering_part(doc: Document):
        """return numbering_part, creating an empty one if missing"""
        try:
            return doc.part.numbering_part
        except NotImplementedError:
            numbering_xml = parse_xml(f"<w:numbering {nsdecls('w')}/>")
            part = XmlPart(PackURI("/word/numbering.xml"), "application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml", numbering_xml, doc.part.package)
            doc.part.relate_to(part, RT.NUMBERING)
            return part

    @classmethod
    def configure_document_styles(cls, doc: Document, config: InspectionRuleConfig):
        """update Word styles in styles.xml to match rule config"""
        styles = doc.styles
        body_font = config.body_text.font_family[0]

        # snapshot Normal spacing before editing so TOC/index styles without explicit spacing do not stretch
        prev_normal_ls = 1.2
        if "Normal" in styles:
            normal = styles["Normal"]
            if isinstance(normal.paragraph_format.line_spacing, (int, float)):
                prev_normal_ls = float(normal.paragraph_format.line_spacing)
            normal.font.name = body_font
            normal.font.size = Pt(config.body_text.font_size_pt)
            cls.set_font_in_rpr(normal._element.get_or_add_rPr(), body_font)

            pf_n = normal.paragraph_format
            pf_n.alignment = ALIGNMENT_MAP.get(config.body_text.alignment.upper(), WD_ALIGN_PARAGRAPH.JUSTIFY)
            pf_n.line_spacing = config.body_text.line_spacing_value
            pf_n.space_before = Pt(config.body_text.space_before_pt)
            pf_n.space_after = Pt(config.body_text.space_after_pt)
            if config.body_text.first_line_indent_cm > 0:
                pf_n.first_line_indent = Cm(config.body_text.first_line_indent_cm)
            else:
                pf_n.first_line_indent = None

        # freeze implicit line spacing on TOC/index styles before Normal changes
        for aux_style in styles:
            aux_l = (aux_style.name or "").lower()
            if aux_l.startswith(("toc ", "toc heading", "table of figures")) and aux_style.paragraph_format.line_spacing is None:
                aux_style.paragraph_format.line_spacing = prev_normal_ls

        # Heading 1..5
        heading_defaults = [
            (0, "Heading 1", 14.0, True, False, WD_ALIGN_PARAGRAPH.CENTER, 18, 12),
            (1, "Heading 2", 13.0, True, False, WD_ALIGN_PARAGRAPH.LEFT, 12, 6),
            (2, "Heading 3", 13.0, True, False, WD_ALIGN_PARAGRAPH.LEFT, 10, 4),
            (3, "Heading 4", 13.0, False, True, WD_ALIGN_PARAGRAPH.LEFT, 8, 4),
            (4, "Heading 5", 13.0, False, True, WD_ALIGN_PARAGRAPH.LEFT, 6, 2),
        ]
        for lvl, s_name, def_sz, def_bold, def_italic, def_align, sp_bef, sp_aft in heading_defaults:
            rule: Optional[HeadingLevelRule] = next((h for h in config.headings if h.level == lvl), None)
            if s_name not in styles:
                try:
                    styles.add_style(s_name, WD_STYLE_TYPE.PARAGRAPH)
                except Exception:
                    continue
            h_style = styles[s_name]
            h_font = rule.font_family[0] if rule else body_font
            h_size = rule.font_size_pt if rule else def_sz
            h_bold = rule.bold if rule else def_bold
            h_italic = rule.italic if rule else def_italic
            h_align = ALIGNMENT_MAP.get(rule.alignment.upper(), def_align) if rule else def_align

            h_style.font.name = h_font
            h_style.font.size = Pt(h_size)
            h_style.font.bold = h_bold
            h_style.font.italic = h_italic
            h_style.font.all_caps = bool(rule.uppercase) if rule else False
            cls.set_font_in_rpr(h_style._element.get_or_add_rPr(), h_font)

            pf_h = h_style.paragraph_format
            pf_h.alignment = h_align
            if pf_h.line_spacing is None:
                pf_h.line_spacing = min(prev_normal_ls, 1.2)
            pf_h.space_before = Pt(sp_bef)
            pf_h.space_after = Pt(sp_aft)
            pf_h.keep_with_next = True
            pf_h.keep_together = True
            if rule and rule.indent_cm > 0:
                pf_h.left_indent = Cm(rule.indent_cm)

        # Caption style
        if "Caption" in styles:
            cap_style = styles["Caption"]
            cap_style.font.name = body_font
            cap_style.font.size = Pt(config.caption.table_caption_font_size_pt)
            cap_style.font.bold = config.caption.table_caption_bold
            cls.set_font_in_rpr(cap_style._element.get_or_add_rPr(), body_font)
            if cap_style.paragraph_format.line_spacing is None:
                cap_style.paragraph_format.line_spacing = min(prev_normal_ls, 1.15)

        # List styles (inherit Normal font/size, keep existing list indents)
        for list_style_name in ("List Paragraph", "List Bullet", "List Number"):
            if list_style_name in styles:
                lp = styles[list_style_name]
                lp.font.name = body_font
                lp.font.size = Pt(config.body_text.font_size_pt)
                cls.set_font_in_rpr(lp._element.get_or_add_rPr(), body_font)

                pf_lp = lp.paragraph_format
                pf_lp.line_spacing = config.body_text.line_spacing_value
                pf_lp.space_before = Pt(config.body_text.space_before_pt)
                pf_lp.space_after = Pt(config.body_text.space_after_pt)
                # keep existing user list indents

        # Table Text style (inherit Normal typography, suppress first-line indent)
        try:
            tbl_style = styles["Table Text"]
        except KeyError:
            try:
                tbl_style = styles.add_style("Table Text", WD_STYLE_TYPE.PARAGRAPH)
            except Exception:
                tbl_style = None

        if tbl_style is not None:
            tbl_style.font.name = body_font
            tbl_style.font.size = Pt(config.body_text.font_size_pt)
            cls.set_font_in_rpr(tbl_style._element.get_or_add_rPr(), body_font)

            pf_tbl = tbl_style.paragraph_format
            pf_tbl.alignment = WD_ALIGN_PARAGRAPH.LEFT
            pf_tbl.line_spacing = config.body_text.line_spacing_value
            pf_tbl.space_before = Pt(2.0)
            pf_tbl.space_after = Pt(2.0)
            pf_tbl.first_line_indent = Cm(0)

    @classmethod
    def fix_margins(cls, doc: Document, config: InspectionRuleConfig):
        """set section page margins from rule config"""
        for section in doc.sections:
            section.top_margin = Cm(config.page_margin.top_cm)
            section.bottom_margin = Cm(config.page_margin.bottom_cm)
            section.left_margin = Cm(config.page_margin.left_cm)
            section.right_margin = Cm(config.page_margin.right_cm)

    @classmethod
    def fix_table_caption_positions(cls, doc: Document, config: InspectionRuleConfig):
        """move table captions above their table, skipping cover tables"""
        if config.caption.table_caption_position != "ABOVE":
            return

        _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
        cover_tables = StructureExtractor.detect_cover_tables(doc, cover_set)

        body = doc._body._element
        elements = list(body)
        tbl_idx = 0

        for i, elem in enumerate(elements):
            if elem.tag.endswith("tbl"):
                tbl_idx += 1
                if tbl_idx in cover_tables:
                    continue

                # check if caption is already above
                prev_text = ""
                for j in range(i - 1, -1, -1):
                    if elements[j].tag.endswith("p"):
                        txt = get_visible_text(elements[j])
                        if txt.strip():
                            prev_text = txt.strip()
                            break
                if cls.TABLE_CAPTION_REGEX.search(prev_text):
                    continue

                # check next non-empty paragraph below table
                for j in range(i + 1, len(elements)):
                    if elements[j].tag.endswith("p"):
                        p_elem = elements[j]
                        text = get_visible_text(p_elem).strip()
                        if text:
                            if cls.TABLE_CAPTION_REGEX.search(text):
                                elem.addprevious(p_elem)
                            break

    @classmethod
    def ensure_heading_multilevel_list(
        cls,
        doc: Document,
        heading_numbering: Optional[Dict[str, Any]] = None
    ) -> Tuple[str, str]:
        """
        update Word multilevel list in word/numbering.xml linked to Heading 1-5

        keeps user indents (and Heading 1 format when mode == 'preserve')
        """
        num_part = cls._ensure_numbering_part(doc)
        numbering_elm = num_part._element

        mode = (heading_numbering or {}).get("mode", "preserve")
        prefix = "Chương"
        num_style_raw = "arabic"
        num_sep = "."
        if heading_numbering:
            if "prefix" in heading_numbering and heading_numbering["prefix"] is not None:
                prefix = heading_numbering["prefix"].strip()
            if "style" in heading_numbering and heading_numbering["style"]:
                num_style_raw = heading_numbering["style"]
            if "separator" in heading_numbering and heading_numbering["separator"] is not None:
                num_sep = heading_numbering["separator"].strip()

        style_map = {
            "arabic": "decimal",
            "roman": "upperRoman",
            "alpha": "upperLetter",
        }
        h1_num_fmt = style_map.get(num_style_raw.lower(), num_style_raw)

        # reuse existing abstractNum linked to Heading1 if present
        target_abs = None
        target_abs_id = None
        for abs_elm in numbering_elm.findall(qn("w:abstractNum")):
            for lvl in abs_elm.findall(qn("w:lvl")):
                pStyle = lvl.find(qn("w:pStyle"))
                if pStyle is not None and pStyle.get(qn("w:val")) == "Heading1":
                    target_abs = abs_elm
                    target_abs_id = abs_elm.get(qn("w:abstractNumId"))
                    break
            if target_abs is not None:
                break

        had_existing_list = target_abs is not None

        # otherwise create a new abstractNum
        if target_abs is None:
            existing_abs_ids = [
                int(a.get(qn("w:abstractNumId")))
                for a in numbering_elm.findall(qn("w:abstractNum"))
                if a.get(qn("w:abstractNumId"), "").isdigit()
            ]
            target_abs_id = str(max(existing_abs_ids, default=0) + 1)
            target_abs = OxmlElement("w:abstractNum")
            target_abs.set(qn("w:abstractNumId"), target_abs_id)

            nsid = OxmlElement("w:nsid")
            nsid.set(qn("w:val"), f"{int(target_abs_id):08X}")
            target_abs.append(nsid)

            mlt = OxmlElement("w:multiLevelType")
            mlt.set(qn("w:val"), "multilevel")
            target_abs.append(mlt)

            tmpl = OxmlElement("w:tmpl")
            tmpl.set(qn("w:val"), f"{int(target_abs_id):08X}")
            target_abs.append(tmpl)

            first_num = numbering_elm.find(qn("w:num"))
            if first_num is not None:
                first_num.addprevious(target_abs)
            else:
                numbering_elm.append(target_abs)

        ind_defaults = {
            0: ("360", "360"),
            1: ("502", "360"),
            2: ("1080", "360"),
            3: ("1440", "360"),
            4: ("1800", "360"),
        }

        h1_lvl_text = f"{prefix} %1{num_sep}".strip() if prefix else f"%1{num_sep}"
        h3_lvl_text = f"%1.%2.%3{num_sep}"

        lvl_formats = [
            (0, "Heading1", h1_lvl_text, h1_num_fmt, None, ind_defaults[0]),
            (1, "Heading2", "%1.%2", "decimal", 1, ind_defaults[1]),
            (2, "Heading3", h3_lvl_text, "decimal", 2, ind_defaults[2]),
            (3, "Heading4", "%1.%2.%3.%4", "decimal", 3, ind_defaults[3]),
            (4, "Heading5", "%1.%2.%3.%4.%5", "decimal", 4, ind_defaults[4]),
        ]

        existing_lvls = {}
        for lvl in target_abs.findall(qn("w:lvl")):
            ilvl_attr = lvl.get(qn("w:ilvl"))
            if ilvl_attr is not None and ilvl_attr.isdigit():
                existing_lvls[int(ilvl_attr)] = lvl

        preserve_existing_format = had_existing_list and mode == "preserve"

        for ilvl, pStyle_val, lvlText_val, num_fmt, restart_lvl, def_ind in lvl_formats:
            lvl = existing_lvls.get(ilvl)
            is_new_lvl = lvl is None
            if is_new_lvl:
                lvl = OxmlElement("w:lvl")
                lvl.set(qn("w:ilvl"), str(ilvl))
                target_abs.append(lvl)

            start = lvl.find(qn("w:start"))
            if start is None:
                start = OxmlElement("w:start")
                lvl.append(start)
            if not preserve_existing_format or is_new_lvl:
                start.set(qn("w:val"), "1")

            numFmt = lvl.find(qn("w:numFmt"))
            if numFmt is None:
                numFmt = OxmlElement("w:numFmt")
                lvl.append(numFmt)
            if not preserve_existing_format or is_new_lvl:
                numFmt.set(qn("w:val"), num_fmt)

            pStyle = lvl.find(qn("w:pStyle"))
            if pStyle is None:
                pStyle = OxmlElement("w:pStyle")
                lvl.append(pStyle)
            pStyle.set(qn("w:val"), pStyle_val)

            suff = lvl.find(qn("w:suff"))
            if suff is None:
                suff = OxmlElement("w:suff")
                lvl.append(suff)
            suff.set(qn("w:val"), "space")

            lvlText = lvl.find(qn("w:lvlText"))
            if lvlText is None:
                lvlText = OxmlElement("w:lvlText")
                lvl.append(lvlText)
            if not preserve_existing_format or is_new_lvl:
                lvlText.set(qn("w:val"), lvlText_val)

            lvlJc = lvl.find(qn("w:lvlJc"))
            if lvlJc is None:
                lvlJc = OxmlElement("w:lvlJc")
                lvl.append(lvlJc)
            if not preserve_existing_format or is_new_lvl:
                lvlJc.set(qn("w:val"), "left")

            lvlRestart = lvl.find(qn("w:lvlRestart"))
            if restart_lvl is not None:
                if lvlRestart is None:
                    lvlRestart = OxmlElement("w:lvlRestart")
                    lvl.append(lvlRestart)
                lvlRestart.set(qn("w:val"), str(restart_lvl))
            elif lvlRestart is not None:
                lvl.remove(lvlRestart)

            pPr = lvl.find(qn("w:pPr"))
            if pPr is None:
                pPr = OxmlElement("w:pPr")
                lvl.append(pPr)
            ind = pPr.find(qn("w:ind"))
            if ind is None:
                ind = OxmlElement("w:ind")
                ind.set(qn("w:left"), def_ind[0])
                ind.set(qn("w:hanging"), def_ind[1])
                pPr.append(ind)

        # find or create w:num for target_abs_id
        target_num_id = None
        for num in numbering_elm.findall(qn("w:num")):
            abs_ref = num.find(qn("w:abstractNumId"))
            if abs_ref is not None and abs_ref.get(qn("w:val")) == target_abs_id:
                target_num_id = num.get(qn("w:numId"))
                break

        if target_num_id is None:
            existing_num_ids = [
                int(n.get(qn("w:numId")))
                for n in numbering_elm.findall(qn("w:num"))
                if n.get(qn("w:numId"), "").isdigit()
            ]
            target_num_id = str(max(existing_num_ids, default=0) + 1)
            num = OxmlElement("w:num")
            num.set(qn("w:numId"), target_num_id)
            abs_ref = OxmlElement("w:abstractNumId")
            abs_ref.set(qn("w:val"), target_abs_id)
            num.append(abs_ref)
            numbering_elm.append(num)

        # link Heading 1..5 in styles.xml to this numId
        styles_elm = doc.styles.element
        for ilvl, pStyle_val, _, _, _, _ in lvl_formats:
            for style_elm in styles_elm.findall(qn("w:style")):
                if style_elm.get(qn("w:styleId")) == pStyle_val:
                    pPr = style_elm.find(qn("w:pPr"))
                    if pPr is None:
                        pPr = OxmlElement("w:pPr")
                        style_elm.append(pPr)
                    numPr = pPr.find(qn("w:numPr"))
                    if numPr is None:
                        numPr = OxmlElement("w:numPr")
                        pPr.append(numPr)

                    if ilvl > 0:
                        ilvl_elm = numPr.find(qn("w:ilvl"))
                        if ilvl_elm is None:
                            ilvl_elm = OxmlElement("w:ilvl")
                            numPr.append(ilvl_elm)
                        ilvl_elm.set(qn("w:val"), str(ilvl))
                    else:
                        ilvl_elm = numPr.find(qn("w:ilvl"))
                        if ilvl_elm is not None:
                            numPr.remove(ilvl_elm)

                    numId_elm = numPr.find(qn("w:numId"))
                    if numId_elm is None:
                        numId_elm = OxmlElement("w:numId")
                        numPr.append(numId_elm)
                    numId_elm.set(qn("w:val"), target_num_id)

        return target_abs_id, target_num_id

    @classmethod
    def _apply_heading_paragraph(
        cls,
        doc: Document,
        p,
        style_name: str,
        rule: Optional[HeadingLevelRule],
        fallback_font: str,
        fallback_size: float,
        fallback_bold: bool,
        fallback_italic: bool,
        fallback_align,
        final_title: str,
        unnumbered: bool = False,
    ):
        """apply target heading style, alignment, numbering, and font sync"""
        if style_name in doc.styles:
            p.style = doc.styles[style_name]
        h_align = ALIGNMENT_MAP.get(rule.alignment.upper(), fallback_align) if rule else fallback_align
        p.paragraph_format.alignment = h_align
        cls.clear_first_line_indent(p)
        if rule and rule.indent_cm > 0:
            p.paragraph_format.left_indent = Cm(rule.indent_cm)

        if unnumbered:
            cls.set_unnumbered_numpr(p)
        else:
            cls.clear_paragraph_numpr(p)

        cls._replace_paragraph_text_preserving_bookmarks(p, final_title)

        h_font = rule.font_family[0] if rule else fallback_font
        h_size = rule.font_size_pt if rule else fallback_size
        h_bold = rule.bold if rule else fallback_bold
        h_italic = rule.italic if rule else fallback_italic

        for run in p.runs:
            if not run.text.strip():
                continue
            run.font.name = h_font
            run.font.size = Pt(h_size)
            run.font.bold = h_bold
            run.font.italic = h_italic
            if rule and rule.uppercase:
                run.font.all_caps = None
            cls.set_font_in_rpr(run._r.get_or_add_rPr(), h_font)

    @classmethod
    def normalize_paragraphs(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        target_paragraphs: Optional[Set[int]] = None,
        heading_numbering: Optional[Dict[str, Any]] = None,
    ):
        """assign styles and normalize paragraphs (or only target_paragraphs when given)"""
        body_font = config.body_text.font_family[0]
        body_size = config.body_text.font_size_pt
        in_bibliography = False
        in_appendices = False
        is_auto_mode = bool(heading_numbering and heading_numbering.get("mode") == "auto")

        rules_by_level = {h.level: h for h in config.headings}
        h0_rule = rules_by_level.get(0)
        h1_rule = rules_by_level.get(1)
        h2_rule = rules_by_level.get(2)
        h3_rule = rules_by_level.get(3)
        h4_rule = rules_by_level.get(4)

        _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
        max_levels = max((h.level + 1 for h in config.headings), default=len(config.headings))
        struct = StructureExtractor.extract_structure(
            doc,
            body_font_size=body_size,
            max_heading_levels=max_levels,
        )
        # skip unconfirmed Tier 2 visual headings unless explicitly selected
        unassigned_map = {
            u["paragraph_index"]: u["expected_style"]
            for u in struct.unassigned_headings
            if not u.get("requires_confirmation") or (target_paragraphs is not None and u["paragraph_index"] in target_paragraphs)
        }

        heading_specs = [
            (1, "Heading 1", h0_rule, 14.0, True, False, WD_ALIGN_PARAGRAPH.CENTER, cls.HEADING_1_REGEX),
            (2, "Heading 2", h1_rule, 13.0, True, False, WD_ALIGN_PARAGRAPH.LEFT, cls.HEADING_2_REGEX),
            (3, "Heading 3", h2_rule, 13.0, True, False, WD_ALIGN_PARAGRAPH.LEFT, cls.HEADING_3_REGEX),
            (4, "Heading 4", h3_rule, 13.0, False, True, WD_ALIGN_PARAGRAPH.LEFT, cls.HEADING_4_REGEX),
            (5, "Heading 5", h4_rule, 13.0, False, True, WD_ALIGN_PARAGRAPH.LEFT, cls.HEADING_5_REGEX),
        ]

        for p_idx, p in enumerate(doc.paragraphs, start=1):
            if p_idx in cover_set:
                continue

            text = get_visible_text(p._p).strip()
            if not text:
                continue

            style_name = p.style.name if p.style else ""
            style_lower = style_name.lower()

            # skip TOC / index lines before bibliography detection
            if is_toc_or_index_entry(p, text):
                continue

            # bibliography start check
            clean_bib = strip_existing_heading_prefix(text)
            if cls.BIBLIOGRAPHY_TITLE_REGEX.match(clean_bib):
                in_bibliography = True
                if target_paragraphs is None or p_idx in target_paragraphs:
                    final_bib = clean_bib.upper() if (h0_rule and h0_rule.uppercase) else clean_bib
                    cls._apply_heading_paragraph(
                        doc, p, "Heading 1", h0_rule, body_font, 14.0, True, False,
                        WD_ALIGN_PARAGRAPH.CENTER, final_bib, unnumbered=True
                    )
                continue

            if target_paragraphs is not None and p_idx not in target_paragraphs:
                continue

            assigned_style = unassigned_map.get(p_idx)
            is_any_official_heading = style_lower in ("heading 1", "heading 2", "heading 3", "heading 4", "heading 5")

            # heading 1..5
            matched_heading = False
            for lvl, s_name, rule, def_sz, def_bold, def_italic, def_align, regex in heading_specs:
                # structure_extractor's assigned_style overrides broken styles (e.g. List Paragraph or wrong Heading X)
                is_official = (style_lower == s_name.lower()) and (not assigned_style)
                is_pattern = bool(regex.match(text)) and is_likely_heading_text(text, False)
                if lvl == 1:
                    is_pattern = is_pattern or bool(cls.NON_NUMBERED_SECTIONS.match(text) and is_likely_heading_text(text, False))
                allow_pattern = (not assigned_style) and (not is_any_official_heading)
                if is_official or assigned_style == s_name or (allow_pattern and is_pattern):
                    clean_title = strip_existing_heading_prefix(text)
                    is_non_numbered = (lvl == 1) and bool(
                        cls.NON_NUMBERED_SECTIONS.match(clean_title) or cls.NON_NUMBERED_SECTIONS.match(text)
                    )
                    if is_non_numbered and cls.BIBLIOGRAPHY_TITLE_REGEX.match(clean_title):
                        in_bibliography = True
                    if lvl == 1:
                        if re.match(r"^(PHỤ\s+LỤC|APPENDI(?:X|CES))\b", clean_title, re.IGNORECASE):
                            in_appendices = True
                            in_bibliography = False
                        else:
                            in_appendices = False

                    had_num_zero = (
                        p._p.pPr is not None
                        and p._p.pPr.numPr is not None
                        and p._p.pPr.numPr.numId is not None
                        and p._p.pPr.numPr.numId.val == 0
                    )
                    keep_unnumbered = (
                        is_non_numbered
                        or in_appendices
                        or (not is_auto_mode and had_num_zero and clean_title == text)
                    )

                    already_caps_visually = (
                        is_effectively_all_caps(p, doc)
                        if (rule and rule.uppercase and is_official)
                        else False
                    )
                    final_title = (
                        clean_title.upper()
                        if (rule and rule.uppercase and not already_caps_visually)
                        else clean_title
                    )
                    cls._apply_heading_paragraph(
                        doc, p, s_name, rule, body_font, def_sz, def_bold, def_italic,
                        def_align, final_title, unnumbered=keep_unnumbered
                    )
                    matched_heading = True
                    break

            if matched_heading:
                continue

            # captions (do not overwrite p.text so <w:fldSimple> numbers stay intact)
            is_tbl_cap = bool(cls.TABLE_CAPTION_REGEX.match(text))
            is_fig_cap = bool(cls.FIGURE_CAPTION_REGEX.match(text))
            if style_lower == "caption" or is_tbl_cap or is_fig_cap:
                if "Caption" in doc.styles:
                    p.style = doc.styles["Caption"]
                cls.clear_first_line_indent(p)
                if is_fig_cap:
                    p.paragraph_format.alignment = ALIGNMENT_MAP.get(config.caption.figure_caption_alignment.upper(), WD_ALIGN_PARAGRAPH.CENTER)
                elif is_tbl_cap:
                    p.paragraph_format.alignment = ALIGNMENT_MAP.get(config.caption.table_caption_alignment.upper(), WD_ALIGN_PARAGRAPH.LEFT)
                cap_sz = config.caption.figure_caption_font_size_pt if is_fig_cap else config.caption.table_caption_font_size_pt
                cap_bold = config.caption.figure_caption_bold if is_fig_cap else config.caption.table_caption_bold
                for run in p.runs:
                    if not run.text.strip():
                        continue
                    run.font.name = body_font
                    run.font.size = Pt(cap_sz)
                    run.font.bold = cap_bold
                    cls.set_font_in_rpr(run._r.get_or_add_rPr(), body_font)
                continue

            # source / note lines below tables or figures
            if re.match(r"^(Nguồn|Source)\s*:", text, re.IGNORECASE):
                p.style = doc.styles["Normal"]
                p.paragraph_format.first_line_indent = None
                for run in p.runs:
                    if not run.text.strip():
                        continue
                    run.font.name = body_font
                    run.font.size = Pt(config.caption.note_font_size_pt)
                    run.font.italic = config.caption.note_italic
                    cls.set_font_in_rpr(run._r.get_or_add_rPr(), body_font)
                continue

            # bibliography entries
            if in_bibliography:
                p.style = doc.styles["Normal"]
                p.paragraph_format.line_spacing = 1.0
                p.paragraph_format.space_before = Pt(4)
                p.paragraph_format.space_after = Pt(4)
                if config.citation.hanging_indent_cm > 0:
                    p.paragraph_format.left_indent = Cm(config.citation.hanging_indent_cm)
                    p.paragraph_format.first_line_indent = Cm(-config.citation.hanging_indent_cm)
                continue

            # body or list paragraph
            is_list = "list" in style_lower or (
                p._p.pPr is not None and p._p.pPr.numPr is not None and p._p.pPr.numPr.numId is not None and p._p.pPr.numPr.numId.val != 0
            )
            is_special = any(k in style_lower for k in ["heading", "title", "subtitle", "list", "toc", "table of figures", "caption", "header", "footer"])
            if not is_special and not is_list:
                p.style = doc.styles["Normal"]
                is_centered_equation = (
                    get_effective_alignment(p) == "CENTER"
                    and "=" in text
                    and len(text) < 120
                )
                if not is_centered_equation:
                    p.paragraph_format.alignment = ALIGNMENT_MAP.get(config.body_text.alignment.upper(), WD_ALIGN_PARAGRAPH.JUSTIFY)
                p.paragraph_format.line_spacing = config.body_text.line_spacing_value
                p.paragraph_format.space_before = Pt(config.body_text.space_before_pt)
                p.paragraph_format.space_after = Pt(config.body_text.space_after_pt)
                if config.body_text.first_line_indent_cm > 0:
                    p.paragraph_format.first_line_indent = Cm(config.body_text.first_line_indent_cm)
                else:
                    p.paragraph_format.first_line_indent = None
            elif is_list:
                p.paragraph_format.line_spacing = config.body_text.line_spacing_value

            # normalize inline run fonts while keeping bold/italic
            for run in p.runs:
                if not run.text.strip():
                    continue
                run.font.name = body_font
                run.font.size = Pt(body_size)
                rPr = run._r.get_or_add_rPr()
                cls.set_font_in_rpr(rPr, body_font)

    @classmethod
    def normalize_tables(cls, doc: Document, config: InspectionRuleConfig):
        """assign 'Table Text' style and clear indent on body tables, skipping cover tables"""
        body_font = config.body_text.font_family[0]
        body_size = config.body_text.font_size_pt
        table_style = doc.styles["Table Text"] if "Table Text" in doc.styles else None
        _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
        cover_tables = StructureExtractor.detect_cover_tables(doc, cover_set)

        for tbl_idx, table in enumerate(doc.tables, start=1):
            if tbl_idx in cover_tables:
                continue
            for row in table.rows:
                for cell in row.cells:
                    for p in cell.paragraphs:
                        if table_style is not None:
                            p.style = table_style
                        p.paragraph_format.first_line_indent = Cm(0)
                        for run in p.runs:
                            if run.text.strip():
                                run.font.name = body_font
                                run.font.size = Pt(body_size)
                                cls.set_font_in_rpr(run._r.get_or_add_rPr(), body_font)

    @classmethod
    def preview_auto_fix_plan(
        cls,
        doc_source: Union[str, Path, BinaryIO],
        config: InspectionRuleConfig,
        selection: Optional[dict] = None,
    ) -> Dict[str, Any]:
        """build a dry-run change plan without mutating the document"""
        doc = Document(doc_source)
        body_size = config.body_text.font_size_pt
        max_levels = max((h.level + 1 for h in config.headings), default=len(config.headings))
        struct = StructureExtractor.extract_structure(
            doc,
            body_font_size=body_size,
            max_heading_levels=max_levels,
        )

        heading_changes = []
        for u in struct.unassigned_headings:
            requires_confirm = bool(u.get("requires_confirmation", False))
            heading_changes.append({
                "paragraph_index": u["paragraph_index"],
                "text_preview": u["text"][:80],
                "style_before": u["actual_style"],
                "style_after": u["expected_style"],
                "confidence": u.get("confidence") or ("LOW" if requires_confirm else "HIGH"),
                "requires_confirmation": requires_confirm,
                "selected_by_default": not requires_confirm,
            })

        margin_rule = config.page_margin
        margin_mismatches = 0
        for sec in doc.sections:
            if any(
                m is None
                for m in (sec.top_margin, sec.bottom_margin, sec.left_margin, sec.right_margin)
            ):
                margin_mismatches += 1
                continue
            if (
                abs(round(sec.top_margin.cm, 2) - margin_rule.top_cm) > margin_rule.tolerance_cm
                or abs(round(sec.bottom_margin.cm, 2) - margin_rule.bottom_cm) > margin_rule.tolerance_cm
                or abs(round(sec.left_margin.cm, 2) - margin_rule.left_cm) > margin_rule.tolerance_cm
                or abs(round(sec.right_margin.cm, 2) - margin_rule.right_cm) > margin_rule.tolerance_cm
            ):
                margin_mismatches += 1

        return {
            "preset_id": config.id,
            "total_heading_candidates": len(heading_changes),
            "high_confidence_count": sum(1 for c in heading_changes if not c["requires_confirmation"]),
            "requires_confirmation_count": sum(1 for c in heading_changes if c["requires_confirmation"]),
            "margin_sections_to_fix": margin_mismatches,
            "styles_to_normalize": ["Normal", "Heading 1", "Heading 2", "Heading 3", "Heading 4", "Heading 5", "Caption", "Table Text"],
            "heading_changes": heading_changes,
        }

    @classmethod
    def auto_fix_document(
        cls,
        doc_source: Union[str, Path, BinaryIO],
        config: InspectionRuleConfig,
        selection: Optional[dict] = None,
        mode: str = "full",
    ) -> BytesIO:
        """
        run normalization pipeline and return DOCX bytes

        - styles_only: updates styles.xml, numbering.xml, and margins without editing text
        - full: updates styles, numbering, margins, captions, paragraphs, and tables
        """
        doc = Document(doc_source)

        cls.configure_document_styles(doc, config)

        heading_numbering = selection.get("heading_numbering", None) if selection else None
        cls.ensure_heading_multilevel_list(doc, heading_numbering)

        fix_margins = selection is None or selection.get("fix_margins", False)
        if fix_margins:
            cls.fix_margins(doc, config)

        fix_mode = mode
        if selection and "mode" in selection and selection["mode"]:
            fix_mode = selection["mode"]

        if fix_mode == "styles_only":
            output_stream = BytesIO()
            doc.save(output_stream)
            output_stream.seek(0)
            return output_stream

        # mode 2 (full): apply to document content
        fix_captions = selection is None or selection.get("fix_captions", False)
        if fix_captions:
            cls.fix_table_caption_positions(doc, config)

        target_paragraphs: Optional[Set[int]] = None
        if selection and "selected_paragraphs" in selection:
            target_paragraphs = set(selection["selected_paragraphs"])

        cls.normalize_paragraphs(
            doc,
            config,
            target_paragraphs=target_paragraphs,
            heading_numbering=heading_numbering,
        )

        cls.normalize_tables(doc, config)

        output_stream = BytesIO()
        doc.save(output_stream)
        output_stream.seek(0)
        return output_stream


doc_auto_fixer = DocAutoFixer()
