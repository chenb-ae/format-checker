import re
from typing import Optional
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from lxml import etree


_MC_FALLBACK = "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback"
_A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
_TOC_INDEX_SUFFIX_RE = re.compile(r"(\.{3,}|\t)\s*(?:[ivxlcdm]+|\d+)$", re.IGNORECASE)


def safe_style_name(paragraph, default: str = "Normal") -> str:
    """return paragraph style name or fallback when style or name is missing"""
    if paragraph is not None and paragraph.style is not None and paragraph.style.name:
        return paragraph.style.name
    return default


def is_toc_or_index_entry(paragraph, text_strip: Optional[str] = None) -> bool:
    """true if paragraph is a TOC, list of tables/figures, or dot/tab index line"""
    style_lower = safe_style_name(paragraph, "").lower()
    if style_lower.startswith(("toc", "table of figures", "list of")) and style_lower != "toc heading":
        return True
    txt = text_strip if text_strip is not None else get_visible_text(paragraph).strip()
    if txt and _TOC_INDEX_SUFFIX_RE.search(txt):
        return True
    return False


def get_visible_text(p_or_elem) -> str:
    """extract visible text including cached <w:fldSimple> fields (STYLEREF/SEQ), skipping <w:instrText> and <w:delText>"""
    p_elm = p_or_elem._p if hasattr(p_or_elem, "_p") else p_or_elem
    if p_elm is None:
        return ""

    parts = []
    # walk descendants in document order
    for node in p_elm.iter():
        tag = node.tag
        if tag == qn("w:t"):
            # skip AlternativeContent fallback and deleted runs
            parent_tags = {anc.tag for anc in node.iterancestors()}
            if _MC_FALLBACK in parent_tags or qn("w:del") in parent_tags:
                continue
            if node.text:
                parts.append(node.text)
        elif tag == qn("w:tab"):
            parent_tags = {anc.tag for anc in node.iterancestors()}
            if _MC_FALLBACK in parent_tags or qn("w:instrText") in parent_tags:
                continue
            parts.append("\t")
        elif tag in (qn("w:br"), qn("w:cr")):
            parent_tags = {anc.tag for anc in node.iterancestors()}
            if _MC_FALLBACK in parent_tags:
                continue
            parts.append("\n")
    return "".join(parts)


def _get_styles_root(doc_or_paragraph):
    if doc_or_paragraph is None:
        return None
    if hasattr(doc_or_paragraph, "styles"):
        try:
            return doc_or_paragraph.styles._element
        except Exception:
            return None
    part = getattr(doc_or_paragraph, "part", None)
    styles_part = getattr(part, "styles", None) if part is not None else None
    return styles_part._element if styles_part is not None else None


def _get_doc_defaults_rpr(doc):
    styles_root = _get_styles_root(doc)
    if styles_root is None:
        return None
    doc_defaults = styles_root.find(qn("w:docDefaults"))
    if doc_defaults is None:
        return None
    rpr_default = doc_defaults.find(qn("w:rPrDefault"))
    return rpr_default.find(qn("w:rPr")) if rpr_default is not None else None


def _get_doc_defaults_ppr(doc_or_paragraph):
    styles_root = _get_styles_root(doc_or_paragraph)
    if styles_root is None:
        return None
    doc_defaults = styles_root.find(qn("w:docDefaults"))
    if doc_defaults is None:
        return None
    ppr_default = doc_defaults.find(qn("w:pPrDefault"))
    return ppr_default.find(qn("w:pPr")) if ppr_default is not None else None


def _get_theme_font(doc, theme_hint: str = "minor") -> Optional[str]:
    """resolve minor/major latin font from theme XML part if present"""
    if doc is None:
        return None
    try:
        pkg = doc.part.package
        for part in pkg.parts:
            if "theme" in str(part.partname).lower():
                root = etree.fromstring(part.blob)
                bucket = "majorFont" if "major" in theme_hint.lower() else "minorFont"
                latin = root.find(f".//{{{_A_NS}}}{bucket}/{{{_A_NS}}}latin")
                if latin is not None:
                    typeface = latin.get("typeface")
                    if typeface:
                        return typeface
    except Exception:
        pass
    return None


def _get_rpr_font_name(rPr, doc=None) -> Optional[str]:
    if rPr is None:
        return None
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        return None
    for attr in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"):
        val = rFonts.get(qn(attr))
        if val:
            return val
    for theme_attr in ("w:asciiTheme", "w:hAnsiTheme"):
        t_val = rFonts.get(qn(theme_attr))
        if t_val:
            resolved = _get_theme_font(doc, t_val)
            if resolved:
                return resolved
    return None


def _get_rpr_font_size(rPr) -> Optional[float]:
    if rPr is None:
        return None
    sz = rPr.find(qn("w:sz"))
    if sz is not None:
        val = sz.get(qn("w:val"))
        if val and val.isdigit():
            return round(int(val) / 2.0, 1)
    return None


def get_effective_font_name(run, paragraph, doc) -> str:
    if run.font.name:
        return run.font.name

    rPr = run._r.find(qn("w:rPr"))
    r_font = _get_rpr_font_name(rPr, doc)
    if r_font:
        return r_font

    curr = paragraph.style if paragraph else None
    while curr:
        if curr.font and curr.font.name:
            return curr.font.name
        s_rpr = curr._element.find(qn("w:rPr"))
        s_font = _get_rpr_font_name(s_rpr, doc)
        if s_font:
            return s_font
        curr = curr.base_style

    try:
        normal_style = doc.styles["Normal"]
        if normal_style.font and normal_style.font.name:
            return normal_style.font.name
        n_font = _get_rpr_font_name(normal_style._element.find(qn("w:rPr")), doc)
        if n_font:
            return n_font
    except KeyError:
        pass

    dd_font = _get_rpr_font_name(_get_doc_defaults_rpr(doc), doc)
    if dd_font:
        return dd_font

    theme_minor = _get_theme_font(doc, "minor")
    if theme_minor:
        return theme_minor

    return "Calibri"


def get_effective_font_size(run, paragraph, doc) -> float:
    if run.font.size is not None:
        return round(run.font.size.pt, 1)

    rPr = run._r.find(qn("w:rPr"))
    r_sz = _get_rpr_font_size(rPr)
    if r_sz is not None:
        return r_sz

    curr = paragraph.style if paragraph else None
    while curr:
        if curr.font and curr.font.size is not None:
            return round(curr.font.size.pt, 1)
        s_sz = _get_rpr_font_size(curr._element.find(qn("w:rPr")))
        if s_sz is not None:
            return s_sz
        curr = curr.base_style

    try:
        normal_style = doc.styles["Normal"]
        if normal_style.font and normal_style.font.size is not None:
            return round(normal_style.font.size.pt, 1)
        n_sz = _get_rpr_font_size(normal_style._element.find(qn("w:rPr")))
        if n_sz is not None:
            return n_sz
    except KeyError:
        pass

    dd_sz = _get_rpr_font_size(_get_doc_defaults_rpr(doc))
    if dd_sz is not None:
        return dd_sz

    return 11.0


_STRICT_JC_MAP = {
    "left": "LEFT",
    "start": "LEFT",
    "right": "RIGHT",
    "end": "RIGHT",
    "center": "CENTER",
    "both": "JUSTIFY",
    "distribute": "JUSTIFY",
    "justify": "JUSTIFY",
}


def _extract_xml_alignment(ppr_elm) -> Optional[str]:
    if ppr_elm is None:
        return None
    jc = ppr_elm.find(qn("w:jc"))
    if jc is None:
        return None
    val = (jc.get(qn("w:val")) or "").strip().lower()
    return _STRICT_JC_MAP.get(val)


def _safe_pf_alignment(container) -> Optional[WD_ALIGN_PARAGRAPH]:
    try:
        return container.paragraph_format.alignment
    except ValueError:
        return None


def get_effective_alignment(paragraph) -> str:
    """resolve paragraph alignment through style inheritance and strict OOXML w:jc"""
    align = _safe_pf_alignment(paragraph)
    xml_fallback = _extract_xml_alignment(paragraph._p.pPr) if align is None else None
    if xml_fallback:
        return xml_fallback

    if align is None and paragraph.style:
        curr = paragraph.style
        while curr and align is None:
            align = _safe_pf_alignment(curr)
            if align is None:
                xml_style = _extract_xml_alignment(curr._element.find(qn("w:pPr")))
                if xml_style:
                    return xml_style
            curr = curr.base_style

    if align == WD_ALIGN_PARAGRAPH.JUSTIFY:
        return "JUSTIFY"
    elif align == WD_ALIGN_PARAGRAPH.LEFT:
        return "LEFT"
    elif align == WD_ALIGN_PARAGRAPH.CENTER:
        return "CENTER"
    elif align == WD_ALIGN_PARAGRAPH.RIGHT:
        return "RIGHT"
    return "LEFT"


def _extract_xml_line_spacing(ppr_elm) -> Optional[float]:
    if ppr_elm is None:
        return None
    spacing = ppr_elm.find(qn("w:spacing"))
    if spacing is None:
        return None
    line_val = spacing.get(qn("w:line"))
    line_rule = spacing.get(qn("w:lineRule"), "auto")
    if line_val and line_val.isdigit() and line_rule == "auto":
        return round(int(line_val) / 240.0, 2)
    return None


def get_effective_line_spacing(paragraph) -> float:
    ls = paragraph.paragraph_format.line_spacing
    if ls is not None:
        return round(float(ls), 2) if isinstance(ls, (int, float)) else 1.0

    xml_ls = _extract_xml_line_spacing(paragraph._p.pPr)
    if xml_ls is not None:
        return xml_ls

    curr = paragraph.style if paragraph else None
    while curr:
        s_ls = curr.paragraph_format.line_spacing
        if s_ls is not None:
            return round(float(s_ls), 2) if isinstance(s_ls, (int, float)) else 1.0
        xml_s_ls = _extract_xml_line_spacing(curr._element.find(qn("w:pPr")))
        if xml_s_ls is not None:
            return xml_s_ls
        curr = curr.base_style

    dd_ls = _extract_xml_line_spacing(_get_doc_defaults_ppr(paragraph))
    if dd_ls is not None:
        return dd_ls

    return 1.08


def _extract_xml_spacing_pt(ppr_elm, attr_name: str) -> Optional[float]:
    if ppr_elm is None:
        return None
    spacing = ppr_elm.find(qn("w:spacing"))
    if spacing is None:
        return None
    val = spacing.get(qn(attr_name))
    if val and val.isdigit():
        return round(int(val) / 20.0, 1)
    return None


def get_effective_spacing_before(paragraph) -> float:
    sb = paragraph.paragraph_format.space_before
    if sb is None and paragraph.style:
        curr = paragraph.style
        while curr and sb is None:
            sb = curr.paragraph_format.space_before
            curr = curr.base_style
    if sb is not None:
        return round(sb.pt, 1)
    dd_sb = _extract_xml_spacing_pt(_get_doc_defaults_ppr(paragraph), "w:before")
    if dd_sb is not None:
        return dd_sb
    return 0.0


def get_effective_spacing_after(paragraph) -> float:
    sa = paragraph.paragraph_format.space_after
    if sa is None and paragraph.style:
        curr = paragraph.style
        while curr and sa is None:
            sa = curr.paragraph_format.space_after
            curr = curr.base_style
    if sa is not None:
        return round(sa.pt, 1)
    dd_sa = _extract_xml_spacing_pt(_get_doc_defaults_ppr(paragraph), "w:after")
    if dd_sa is not None:
        return dd_sa
    return 0.0


def get_effective_first_line_indent(paragraph) -> float:
    fli = paragraph.paragraph_format.first_line_indent
    if fli is None and paragraph.style:
        curr = paragraph.style
        while curr and fli is None:
            fli = curr.paragraph_format.first_line_indent
            curr = curr.base_style
    if fli is not None:
        return round(fli.cm, 2)
    return 0.0


def _get_style_bool_prop(paragraph, doc, prop_name: str, default: bool = False) -> bool:
    curr = paragraph.style if paragraph else None
    while curr:
        if curr.font:
            val = getattr(curr.font, prop_name, None)
            if val is not None:
                return bool(val)
        curr = curr.base_style
    try:
        normal_style = doc.styles["Normal"]
        if normal_style.font:
            val = getattr(normal_style.font, prop_name, None)
            if val is not None:
                return bool(val)
    except KeyError:
        pass
    return default


def get_effective_bold(paragraph, doc) -> bool:
    inherited = _get_style_bool_prop(paragraph, doc, "bold", default=False)
    non_empty = [r for r in paragraph.runs if r.text.strip()]
    if not non_empty:
        return inherited
    return all((r.font.bold if r.font.bold is not None else inherited) for r in non_empty)


def get_effective_italic(paragraph, doc) -> bool:
    inherited = _get_style_bool_prop(paragraph, doc, "italic", default=False)
    non_empty = [r for r in paragraph.runs if r.text.strip()]
    if not non_empty:
        return inherited
    return all((r.font.italic if r.font.italic is not None else inherited) for r in non_empty)


def is_effectively_all_caps(paragraph, doc) -> bool:
    """true if text is uppercase or uses <w:caps/> in runs or style hierarchy"""
    visible = get_visible_text(paragraph).strip()
    letters = [c for c in visible if c.isalpha()]
    if not letters:
        return True
    if all(c.isupper() for c in letters):
        return True

    inherited_caps = _get_style_bool_prop(paragraph, doc, "all_caps", default=False)
    non_empty = [r for r in paragraph.runs if r.text.strip()]
    if not non_empty:
        return inherited_caps
    return all((r.font.all_caps if r.font.all_caps is not None else inherited_caps) for r in non_empty)
