from typing import Optional, Dict, Any, Tuple

from docx import Document
from docx.shared import Cm, Pt
from docx.enum.section import WD_ORIENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.style import WD_STYLE_TYPE
from docx.opc.constants import RELATIONSHIP_TYPE as RT
from docx.opc.packuri import PackURI
from docx.opc.part import XmlPart
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import qn, nsdecls

from backend.app.schemas.rule_schema import InspectionRuleConfig, HeadingLevelRule
from backend.app.services.docx_parser.structure_extractor import StructureExtractor
from backend.app.services.docx_parser.style_extractor import (
    get_effective_font_name,
    get_visible_text,
    safe_style_name,
)
from backend.app.services.format_inspector.margin_inspector import PAPER_SIZES_CM
from backend.app.services.format_inspector.typography_inspector import (
    PRESERVED_RUN_FONTS,
    TypographyInspector,
)


ALIGNMENT_MAP = {
    "LEFT": WD_ALIGN_PARAGRAPH.LEFT,
    "CENTER": WD_ALIGN_PARAGRAPH.CENTER,
    "RIGHT": WD_ALIGN_PARAGRAPH.RIGHT,
    "JUSTIFY": WD_ALIGN_PARAGRAPH.JUSTIFY,
}


class DocAutoFixer:
    """configure DOCX styles, multilevel list, and section margins"""

    @classmethod
    def set_font_in_rpr(cls, rPr, font_name: str):
        """set font family across ascii, hAnsi, and cs attributes and drop theme overrides"""
        # use schema-aware insertion so <w:rFonts> stays ahead of <w:b>, <w:i>, <w:sz>
        if hasattr(rPr, "get_or_add_rFonts"):
            rFonts = rPr.get_or_add_rFonts()
        else:
            rFonts = rPr.find(qn("w:rFonts"))
            if rFonts is None:
                rFonts = OxmlElement("w:rFonts")
                rPr.insert(0, rFonts)
        for theme_attr in ("w:asciiTheme", "w:hAnsiTheme", "w:eastAsiaTheme", "w:cstheme"):
            rFonts.attrib.pop(qn(theme_attr), None)
        rFonts.set(qn("w:ascii"), font_name)
        rFonts.set(qn("w:hAnsi"), font_name)
        rFonts.set(qn("w:cs"), font_name)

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

        # freeze implicit line spacing on TOC/index styles and prevent TOC Heading inheriting Normal indent
        for aux_style in styles:
            aux_l = (aux_style.name or "").lower()
            if aux_l.startswith(("toc ", "toc heading", "table of figures")) and aux_style.paragraph_format.line_spacing is None:
                aux_style.paragraph_format.line_spacing = prev_normal_ls
            if aux_l == "toc heading":
                aux_style.paragraph_format.first_line_indent = Cm(0)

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
            pf_h.first_line_indent = Cm(0)
            if lvl == 0 and config.require_chapter_new_page:
                pf_h.page_break_before = True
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
            cap_style.paragraph_format.first_line_indent = Cm(0)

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

        # suppress leading blank page when Heading 1 has pageBreakBefore and starts document with no cover
        if config.require_chapter_new_page:
            first_non_empty = next((p for p in doc.paragraphs if get_visible_text(p._p).strip()), None)
            if first_non_empty is not None and safe_style_name(first_non_empty, "").lower() == "heading 1":
                first_non_empty.paragraph_format.page_break_before = False

    @classmethod
    def fix_margins(cls, doc: Document, config: InspectionRuleConfig):
        """set section page margins and normalize paper size from rule config while keeping orientation"""
        paper_key = (config.paper_size or "A4").upper()
        short_cm, long_cm = PAPER_SIZES_CM.get(paper_key, PAPER_SIZES_CM["A4"])

        for section in doc.sections:
            is_landscape = (
                section.orientation == WD_ORIENT.LANDSCAPE
                or (
                    section.page_width is not None
                    and section.page_height is not None
                    and section.page_width > section.page_height
                )
            )
            if is_landscape:
                section.orientation = WD_ORIENT.LANDSCAPE
                section.page_width = Cm(long_cm)
                section.page_height = Cm(short_cm)
            else:
                section.orientation = WD_ORIENT.PORTRAIT
                section.page_width = Cm(short_cm)
                section.page_height = Cm(long_cm)

            section.top_margin = Cm(config.page_margin.top_cm)
            section.bottom_margin = Cm(config.page_margin.bottom_cm)
            section.left_margin = Cm(config.page_margin.left_cm)
            section.right_margin = Cm(config.page_margin.right_cm)
            section.gutter = Cm(0)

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

        # resolve actual styleId for Heading 1..5 (supports localized Word styleIds like u1..u5)
        heading_style_ids = []
        for lvl_num in range(1, 6):
            s_name = f"Heading {lvl_num}"
            resolved_id = f"Heading{lvl_num}"
            if s_name in doc.styles and doc.styles[s_name].style_id:
                resolved_id = doc.styles[s_name].style_id
            heading_style_ids.append(resolved_id)

        # reuse existing abstractNum linked to Heading 1 if present
        target_abs = None
        target_abs_id = None
        h1_candidates = {heading_style_ids[0], "Heading1"}
        for abs_elm in numbering_elm.findall(qn("w:abstractNum")):
            for lvl in abs_elm.findall(qn("w:lvl")):
                pStyle = lvl.find(qn("w:pStyle"))
                if pStyle is not None and pStyle.get(qn("w:val")) in h1_candidates:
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
        h3_lvl_text = "%1.%2.%3."

        lvl_formats = [
            (0, heading_style_ids[0], h1_lvl_text, h1_num_fmt, None, ind_defaults[0]),
            (1, heading_style_ids[1], "%1.%2", "decimal", 1, ind_defaults[1]),
            (2, heading_style_ids[2], h3_lvl_text, "decimal", 2, ind_defaults[2]),
            (3, heading_style_ids[3], "%1.%2.%3.%4", "decimal", 3, ind_defaults[3]),
            (4, heading_style_ids[4], "%1.%2.%3.%4.%5", "decimal", 4, ind_defaults[4]),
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

        # suppress auto-numbering on unnumbered Heading 1 sections (e.g. TOC, References, Appendices)
        for p in doc.paragraphs:
            if safe_style_name(p, "").lower() != "heading 1":
                continue
            txt = get_visible_text(p._p).strip()
            if not txt or not StructureExtractor.UNNUMBERED_SECTION_PATTERN.match(txt):
                continue
            p_pr = p._p.get_or_add_pPr()
            if p_pr.find(qn("w:numPr")) is None:
                # use schema-aware CT_PPr insertion so <w:numPr> precedes spacing/ind/jc/rPr/sectPr
                num_pr = p_pr.get_or_add_numPr()
                num_pr.get_or_add_numId().val = 0

        return target_abs_id, target_num_id

    @classmethod
    def sync_body_typography(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        doc_struct=None,
    ) -> int:
        """sync body paragraph font, size, spacing, and alignment while preserving emphasis and non-body regions"""
        rule = config.body_text
        body_font = rule.font_family[0]
        body_size = rule.font_size_pt
        expected_align = ALIGNMENT_MAP.get((rule.alignment or "JUSTIFY").upper(), WD_ALIGN_PARAGRAPH.JUSTIFY)

        if doc_struct is None:
            max_levels = max((h.level + 1 for h in config.headings), default=len(config.headings))
            doc_struct = StructureExtractor.extract_structure(
                doc,
                body_font_size=rule.font_size_pt,
                max_heading_levels=max_levels,
            )

        updated_count = 0
        for _, p, text_strip in TypographyInspector.iter_body_paragraphs(doc, doc_struct):
            for run in p.runs:
                if not run.text.strip():
                    continue
                if get_effective_font_name(run, p, doc).lower() in PRESERVED_RUN_FONTS:
                    continue
                cls.set_font_in_rpr(run._r.get_or_add_rPr(), body_font)
                run.font.size = Pt(body_size)

            pf = p.paragraph_format
            pf.line_spacing = rule.line_spacing_value

            if not TypographyInspector._is_list_paragraph(p) and len(text_strip) >= 60:
                if not TypographyInspector.is_centered_equation(p, text_strip):
                    pf.alignment = expected_align
                    pf.space_before = Pt(rule.space_before_pt)
                    pf.space_after = Pt(rule.space_after_pt)
                    if rule.first_line_indent_cm >= 0:
                        pf.first_line_indent = Cm(rule.first_line_indent_cm)

            updated_count += 1

        return updated_count


doc_auto_fixer = DocAutoFixer()
