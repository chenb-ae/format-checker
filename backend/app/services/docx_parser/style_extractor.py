import re
import unicodedata
import weakref
from typing import List, Optional, Tuple
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml.ns import qn
from docx.shared import Length
from lxml import etree


_MC_FALLBACK = "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback"
_A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
_TOC_INDEX_SUFFIX_RE = re.compile(r"(\.{3,}|\t)\s*(?:[ivxlcdm]+|\d+)$", re.IGNORECASE)
_STYLE_CACHE: "weakref.WeakKeyDictionary[object, dict]" = weakref.WeakKeyDictionary()


def _get_style_cache(doc_or_paragraph) -> Optional[dict]:
    if doc_or_paragraph is None:
        return None
    if hasattr(doc_or_paragraph, "styles"):
        try:
            styles = doc_or_paragraph.styles
        except Exception:
            return None
    else:
        part = getattr(doc_or_paragraph, "part", None)
        styles = getattr(part, "styles", None) if part is not None else None
    if styles is None:
        return None
    styles_elm = getattr(styles, "_element", None)
    if styles_elm is None:
        return None

    count = len(styles_elm)
    cached = _STYLE_CACHE.get(styles_elm)
    if cached is not None and cached["count"] == count:
        return cached

    by_id = {}
    names_by_id = {}
    base_id_by_id = {}
    default_para = None
    normal_style = None
    for s in styles:
        s_elm = s._element
        if (s_elm.get(qn("w:type")) or "paragraph") != "paragraph":
            continue
        sid = s.style_id
        if not sid:
            continue
        by_id[sid] = s
        s_name = s.name or ""
        names_by_id[sid] = s_name
        based_on = s_elm.find(qn("w:basedOn"))
        if based_on is not None:
            base_id_by_id[sid] = based_on.get(qn("w:val"))
        if s_name == "Normal" and normal_style is None:
            normal_style = s
        if s_elm.get(qn("w:default")) in ("1", "true", "on"):
            default_para = s

    doc_defaults = styles_elm.find(qn("w:docDefaults"))
    rpr_def = doc_defaults.find(qn("w:rPrDefault")) if doc_defaults is not None else None
    ppr_def = doc_defaults.find(qn("w:pPrDefault")) if doc_defaults is not None else None

    cached = {
        "count": count,
        "by_id": by_id,
        "names_by_id": names_by_id,
        "base_id_by_id": base_id_by_id,
        "default_para": default_para,
        "default_para_name": (default_para.name or "") if default_para is not None else "",
        "normal_style": normal_style,
        "doc_defaults_rpr": rpr_def.find(qn("w:rPr")) if rpr_def is not None else None,
        "doc_defaults_ppr": ppr_def.find(qn("w:pPr")) if ppr_def is not None else None,
        "theme_fonts": {},
    }
    try:
        _STYLE_CACHE[styles_elm] = cached
    except TypeError:
        pass
    return cached


def _get_p_style_id(paragraph) -> Optional[str]:
    p_elm = getattr(paragraph, "_p", None)
    if p_elm is None:
        return None
    p_pr = p_elm.pPr
    if p_pr is None:
        return None
    p_style = p_pr.pStyle
    return p_style.val if p_style is not None else None


def get_paragraph_style(paragraph):
    """resolve paragraph style via per-document styles cache"""
    if paragraph is None:
        return None
    cache = _get_style_cache(paragraph)
    if cache is None:
        return getattr(paragraph, "style", None)
    sid = _get_p_style_id(paragraph)
    if sid:
        style = cache["by_id"].get(sid)
        if style is not None:
            return style
    return cache["default_para"]


def _iter_style_chain(paragraph):
    cache = _get_style_cache(paragraph)
    curr = get_paragraph_style(paragraph)
    visited = set()
    while curr is not None:
        key = id(curr._element) if hasattr(curr, "_element") else id(curr)
        if key in visited:
            break
        visited.add(key)
        yield curr
        if cache is not None:
            sid = getattr(curr, "style_id", None)
            if sid in cache["by_id"]:
                base_id = cache["base_id_by_id"].get(sid)
                curr = cache["by_id"].get(base_id) if base_id else None
                continue
        curr = getattr(curr, "base_style", None)


def _get_normal_style(doc):
    cache = _get_style_cache(doc)
    if cache is not None:
        return cache["normal_style"]
    try:
        return doc.styles["Normal"]
    except Exception:
        return None


def safe_style_name(paragraph, default: str = "Normal") -> str:
    """return paragraph style name or fallback when style or name is missing"""
    if paragraph is None:
        return default
    cache = _get_style_cache(paragraph)
    if cache is not None:
        sid = _get_p_style_id(paragraph)
        if sid and sid in cache["names_by_id"]:
            return cache["names_by_id"][sid] or default
        return cache["default_para_name"] or default
    style = getattr(paragraph, "style", None)
    if style is not None and style.name:
        return style.name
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


def get_visible_text(p_or_elem, include_textboxes: bool = False) -> str:
    """extract visible NFC text including <w:fldSimple>, skipping <w:instrText>, <w:delText>, and optionally textboxes"""
    p_elm = p_or_elem._p if hasattr(p_or_elem, "_p") else p_or_elem
    if p_elm is None:
        return ""

    txbx_tag = qn("w:txbxContent")
    del_tag = qn("w:del")
    instr_tag = qn("w:instrText")
    parts = []
    # walk descendants in document order
    for node in p_elm.iter():
        tag = node.tag
        if tag == qn("w:t"):
            parent_tags = {anc.tag for anc in node.iterancestors()}
            if _MC_FALLBACK in parent_tags or del_tag in parent_tags:
                continue
            if not include_textboxes and txbx_tag in parent_tags:
                continue
            if node.text:
                parts.append(node.text)
        elif tag == qn("w:tab"):
            parent_tags = {anc.tag for anc in node.iterancestors()}
            if _MC_FALLBACK in parent_tags or instr_tag in parent_tags:
                continue
            if not include_textboxes and txbx_tag in parent_tags:
                continue
            parts.append("\t")
        elif tag in (qn("w:br"), qn("w:cr")):
            parent_tags = {anc.tag for anc in node.iterancestors()}
            if _MC_FALLBACK in parent_tags:
                continue
            if not include_textboxes and txbx_tag in parent_tags:
                continue
            parts.append("\n")
    return unicodedata.normalize("NFC", "".join(parts))


STRIP_SECTION_PREFIX_RE = re.compile(
    r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]?|\d+(?:\.\d+)*\s*[:\.\-–—]?)\s*",
    re.IGNORECASE,
)
BIB_HEADER_RE = re.compile(
    r"^(?:DANH\s+MỤC\s+|LIST\s+OF\s+)?(TÀI\s+LIỆU\s+THAM\s+KHẢO|TÀI\s+LIỆU\s+TRÍCH\s+DẪN|REFERENCES|BIBLIOGRAPHY|WORKS\s+CITED)\b",
    re.IGNORECASE,
)
APPENDIX_HEADER_RE = re.compile(r"^(PHỤ\s+LỤC|APPENDI(?:X|CES))\b", re.IGNORECASE)
_BIB_PROSE_TAIL_RE = re.compile(
    r"^(?:được|là|của|trong|về|cho|nên|phải|bao\s+gồm|gồm|sẽ|có|đã|are|is|were|was|will|can|should|must|that|which|in|for|from)\b",
    re.IGNORECASE,
)
_BIB_TABLE_HEADER_RE = re.compile(
    r"^(?:stt|no\.?|#|tt)\s+(?:tài\s+liệu|reference|nguồn|nội\s+dung|trích\s+dẫn)",
    re.IGNORECASE,
)
_SDT_BIB_HEADER_RE = re.compile(
    r"^(?:(?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]?|\d+(?:\.\d+)*\s*[:\.\-–—]?)?\s*"
    r"(?:DANH\s+MỤC\s+|LIST\s+OF\s+)?(TÀI\s+LIỆU\s+THAM\s+KHẢO|TÀI\s+LIỆU\s+TRÍCH\s+DẪN|REFERENCES|BIBLIOGRAPHY|WORKS\s+CITED)\b",
    re.IGNORECASE,
)
_SDT_TOC_HEADER_RE = re.compile(r"^(MỤC\s+LỤC|TABLE\s+OF\s+CONTENTS)\b", re.IGNORECASE)


def is_bibliography_heading(paragraph, text_strip: Optional[str] = None, cover_set=None, p_idx: Optional[int] = None) -> bool:
    """true if paragraph is a bibliography section heading rather than cover, TOC, list, or prose"""
    if cover_set and p_idx is not None and p_idx in cover_set:
        return False
    txt = text_strip if text_strip is not None else get_visible_text(paragraph).strip()
    if not txt or txt.startswith(("-", "•", "*")) or is_toc_or_index_entry(paragraph, txt):
        return False
    clean_t = STRIP_SECTION_PREFIX_RE.sub("", txt).strip()
    m = BIB_HEADER_RE.match(clean_t)
    if not m:
        return False
    tail = clean_t[m.end():].strip()
    if not tail or re.match(r"^[:\.\-–—]*$", tail) or tail.startswith("("):
        return True
    if len(clean_t) > 60 or len(clean_t.split()) > 8 or clean_t.endswith("."):
        return False
    return not bool(_BIB_PROSE_TAIL_RE.match(tail))


def is_appendix_heading(paragraph, text_strip: Optional[str] = None) -> bool:
    """true if paragraph starts an appendix section rather than a bibliography reference"""
    txt = text_strip if text_strip is not None else get_visible_text(paragraph).strip()
    if not txt or is_toc_or_index_entry(paragraph, txt):
        return False
    if re.match(r"^\[\d+\]", txt) or re.search(r"\(\s*(?:19|20)\d{2}[a-z]?\s*\)", txt):
        return False
    clean_t = STRIP_SECTION_PREFIX_RE.sub("", txt).strip()
    if len(clean_t) > 80:
        return False
    return bool(APPENDIX_HEADER_RE.match(clean_t))


def extract_bibliography_tables_after(doc, bib_start_idx: int, bib_end_idx: int) -> List[Tuple[int, str]]:
    """extract bibliography rows from tables placed between bib_start_idx and bib_end_idx"""
    body = getattr(getattr(doc, "_body", None), "_element", None)
    if body is None or bib_start_idx < 0:
        return []
    rows: List[Tuple[int, str]] = []
    p_count = 0
    tbl_count = 0
    for child in body:
        if child.tag == qn("w:p"):
            p_count += 1
        elif child.tag == qn("w:tbl"):
            tbl_count += 1
            if (bib_start_idx + 1) <= p_count < (bib_end_idx + 1):
                for tr in child.findall(qn("w:tr")):
                    cell_texts = []
                    for tc in tr.findall(qn("w:tc")):
                        c_parts = [get_visible_text(p_c).strip() for p_c in tc.findall(qn("w:p"))]
                        c_txt = " ".join(c for c in c_parts if c).strip()
                        if c_txt:
                            cell_texts.append(c_txt)
                    row_txt = " ".join(cell_texts).strip()
                    if row_txt and not _BIB_TABLE_HEADER_RE.match(row_txt):
                        rows.append((tbl_count, row_txt))
    return rows


_TOC_FIELD_RE = re.compile(r"\bTOC\b", re.IGNORECASE)
_TOC_CAPTIONS_FLAG_RE = re.compile(r"\\c\b", re.IGNORECASE)


def doc_has_toc_field(doc) -> bool:
    """true if document body contains an automatic Word TOC field (excluding Table of Figures TOC \\c)"""
    body = getattr(getattr(doc, "_body", None), "_element", None)
    if body is None:
        return False
    for instr in body.iter(qn("w:instrText")):
        txt = (instr.text or "").strip()
        if txt and _TOC_FIELD_RE.search(txt) and not _TOC_CAPTIONS_FLAG_RE.search(txt):
            return True
    for fld in body.iter(qn("w:fldSimple")):
        ins = (fld.get(qn("w:instr")) or "").strip()
        if ins and _TOC_FIELD_RE.search(ins) and not _TOC_CAPTIONS_FLAG_RE.search(ins):
            return True
    return False


def doc_has_sdt_toc(doc) -> bool:
    """true if document contains a Word built-in TOC inside <w:sdt>"""
    body = getattr(getattr(doc, "_body", None), "_element", None)
    if body is None:
        return False
    for sdt in body.findall(qn("w:sdt")):
        sdt_pr = sdt.find(qn("w:sdtPr"))
        if sdt_pr is not None:
            for gallery in sdt_pr.iter(qn("w:docPartGallery")):
                if "table of contents" in (gallery.get(qn("w:val")) or "").lower():
                    return True
        sdt_content = sdt.find(qn("w:sdtContent"))
        if sdt_content is not None:
            for p_elm in sdt_content.iter(qn("w:p")):
                txt = get_visible_text(p_elm).strip()
                if txt and _SDT_TOC_HEADER_RE.match(txt):
                    return True
    return False


def _iter_sdt_blocks(content_elm):
    """yield direct <w:p> and <w:tbl> blocks inside <w:sdtContent>, descending into nested <w:sdt>"""
    for item in content_elm:
        if item.tag in (qn("w:p"), qn("w:tbl")):
            yield item
        elif item.tag == qn("w:sdt"):
            nested = item.find(qn("w:sdtContent"))
            if nested is not None:
                yield from _iter_sdt_blocks(nested)


def extract_sdt_bibliography(doc) -> Tuple[bool, List[str], Optional[int]]:
    """extract bibliography entries wrapped inside Word <w:sdt> (paragraphs or 2-column IEEE tables)"""
    body = getattr(getattr(doc, "_body", None), "_element", None)
    if body is None:
        return False, [], None

    p_count = 0
    for child in body:
        if child.tag == qn("w:p"):
            p_count += 1
            continue
        if child.tag != qn("w:sdt"):
            continue

        # skip TOC content controls so a 'REFERENCES\t50' TOC entry is never mistaken for bibliography
        is_toc_sdt = False
        is_bib_sdt = False
        for sdt_pr in child.iter(qn("w:sdtPr")):
            if any(True for _ in sdt_pr.iter(qn("w:bibliography"))):
                is_bib_sdt = True
            for gallery in sdt_pr.iter(qn("w:docPartGallery")):
                g_val = (gallery.get(qn("w:val")) or "").lower()
                if "table of contents" in g_val:
                    is_toc_sdt = True
                elif "bibliograph" in g_val:
                    is_bib_sdt = True
        if is_toc_sdt and not is_bib_sdt:
            continue

        sdt_content = child.find(qn("w:sdtContent"))
        if sdt_content is None:
            continue

        entries: List[str] = []
        found_header = is_bib_sdt
        for item in _iter_sdt_blocks(sdt_content):
            if item.tag == qn("w:p"):
                txt = get_visible_text(item).strip()
                if not txt or _TOC_INDEX_SUFFIX_RE.search(txt):
                    continue
                if _SDT_BIB_HEADER_RE.match(txt):
                    found_header = True
                    continue
                if found_header:
                    entries.append(txt)
            elif item.tag == qn("w:tbl") and found_header:
                for tr in item.findall(qn("w:tr")):
                    cell_texts = []
                    for tc in tr.findall(qn("w:tc")):
                        c_parts = [get_visible_text(p_c).strip() for p_c in tc.findall(qn("w:p"))]
                        c_txt = " ".join(c for c in c_parts if c).strip()
                        if c_txt:
                            cell_texts.append(c_txt)
                    row_txt = " ".join(cell_texts).strip()
                    if row_txt:
                        entries.append(row_txt)

        if found_header:
            anchor_p = p_count if p_count > 0 else 1
            return True, entries, anchor_p

    return False, [], None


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
    cache = _get_style_cache(doc)
    if cache is not None:
        return cache["doc_defaults_rpr"]
    styles_root = _get_styles_root(doc)
    if styles_root is None:
        return None
    doc_defaults = styles_root.find(qn("w:docDefaults"))
    if doc_defaults is None:
        return None
    rpr_default = doc_defaults.find(qn("w:rPrDefault"))
    return rpr_default.find(qn("w:rPr")) if rpr_default is not None else None


def _get_doc_defaults_ppr(doc_or_paragraph):
    cache = _get_style_cache(doc_or_paragraph)
    if cache is not None:
        return cache["doc_defaults_ppr"]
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
    bucket = "majorFont" if "major" in theme_hint.lower() else "minorFont"
    cache = _get_style_cache(doc)
    if cache is not None and bucket in cache["theme_fonts"]:
        return cache["theme_fonts"][bucket]
    result = None
    try:
        pkg = doc.part.package
        for part in pkg.parts:
            if "theme" in str(part.partname).lower():
                root = etree.fromstring(part.blob)
                latin = root.find(f".//{{{_A_NS}}}{bucket}/{{{_A_NS}}}latin")
                if latin is not None:
                    typeface = latin.get("typeface")
                    if typeface:
                        result = typeface
                        break
    except Exception:
        pass
    if cache is not None:
        cache["theme_fonts"][bucket] = result
    return result


def _get_rpr_font_name(rPr, doc=None, include_fallback: bool = False) -> Optional[str]:
    if rPr is None:
        return None
    rFonts = rPr.find(qn("w:rFonts"))
    if rFonts is None:
        return None
    # OOXML font slots inherit independently; resolve Latin slots across the whole style chain before cs/eastAsia fallback
    if not include_fallback:
        for attr in ("w:ascii", "w:hAnsi"):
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
    for attr in ("w:cs", "w:eastAsia"):
        val = rFonts.get(qn(attr))
        if val:
            return val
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
    r_font = _get_rpr_font_name(rPr, doc, include_fallback=False)
    if r_font:
        return r_font

    style_chain = list(_iter_style_chain(paragraph))
    for curr in style_chain:
        if curr.font and curr.font.name:
            return curr.font.name
        s_rpr = curr._element.find(qn("w:rPr"))
        s_font = _get_rpr_font_name(s_rpr, doc, include_fallback=False)
        if s_font:
            return s_font

    normal_style = _get_normal_style(doc)
    normal_rpr = normal_style._element.find(qn("w:rPr")) if normal_style is not None else None
    if normal_style is not None:
        if normal_style.font and normal_style.font.name:
            return normal_style.font.name
        n_font = _get_rpr_font_name(normal_rpr, doc, include_fallback=False)
        if n_font:
            return n_font

    dd_rpr = _get_doc_defaults_rpr(doc)
    dd_font = _get_rpr_font_name(dd_rpr, doc, include_fallback=False)
    if dd_font:
        return dd_font

    # fallback to cs/eastAsia only when no Latin font exists anywhere in the inheritance chain
    for cand_rpr in (rPr, *(s._element.find(qn("w:rPr")) for s in style_chain), normal_rpr, dd_rpr):
        fb_font = _get_rpr_font_name(cand_rpr, doc, include_fallback=True)
        if fb_font:
            return fb_font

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

    for curr in _iter_style_chain(paragraph):
        if curr.font and curr.font.size is not None:
            return round(curr.font.size.pt, 1)
        s_sz = _get_rpr_font_size(curr._element.find(qn("w:rPr")))
        if s_sz is not None:
            return s_sz

    normal_style = _get_normal_style(doc)
    if normal_style is not None:
        if normal_style.font and normal_style.font.size is not None:
            return round(normal_style.font.size.pt, 1)
        n_sz = _get_rpr_font_size(normal_style._element.find(qn("w:rPr")))
        if n_sz is not None:
            return n_sz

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

    if align is None:
        for curr in _iter_style_chain(paragraph):
            align = _safe_pf_alignment(curr)
            if align is not None:
                break
            xml_style = _extract_xml_alignment(curr._element.find(qn("w:pPr")))
            if xml_style:
                return xml_style

    if align in (WD_ALIGN_PARAGRAPH.JUSTIFY, WD_ALIGN_PARAGRAPH.DISTRIBUTE):
        return "JUSTIFY"
    elif align == WD_ALIGN_PARAGRAPH.LEFT:
        return "LEFT"
    elif align == WD_ALIGN_PARAGRAPH.CENTER:
        return "CENTER"
    elif align == WD_ALIGN_PARAGRAPH.RIGHT:
        return "RIGHT"
    return "LEFT"


def _extract_xml_line_spacing_detail(ppr_elm) -> Optional[Tuple[float, str]]:
    if ppr_elm is None:
        return None
    spacing = ppr_elm.find(qn("w:spacing"))
    if spacing is None:
        return None
    line_val = spacing.get(qn("w:line"))
    line_rule = spacing.get(qn("w:lineRule"), "auto")
    if line_val and line_val.isdigit():
        if line_rule == "auto":
            return round(int(line_val) / 240.0, 2), "lines"
        if line_rule in ("exact", "atLeast"):
            return round(int(line_val) / 20.0, 1), "pt"
    return None


def _convert_pf_line_spacing(ls) -> Optional[Tuple[float, str]]:
    if ls is None:
        return None
    # Length subclasses int in python-docx, so check Length before (int, float)
    if isinstance(ls, Length):
        return round(ls.pt, 1), "pt"
    if isinstance(ls, (int, float)):
        return round(float(ls), 2), "lines"
    return None


def get_effective_line_spacing_detail(paragraph) -> Tuple[float, str]:
    """resolve line spacing value and unit ('lines' or 'pt') across paragraph, styles, and docDefaults"""
    direct = _convert_pf_line_spacing(paragraph.paragraph_format.line_spacing)
    if direct is not None:
        return direct

    xml_ls = _extract_xml_line_spacing_detail(paragraph._p.pPr)
    if xml_ls is not None:
        return xml_ls

    for curr in _iter_style_chain(paragraph):
        s_ls = _convert_pf_line_spacing(curr.paragraph_format.line_spacing)
        if s_ls is not None:
            return s_ls
        xml_s_ls = _extract_xml_line_spacing_detail(curr._element.find(qn("w:pPr")))
        if xml_s_ls is not None:
            return xml_s_ls

    dd_ls = _extract_xml_line_spacing_detail(_get_doc_defaults_ppr(paragraph))
    if dd_ls is not None:
        return dd_ls

    return 1.08, "lines"


def get_effective_line_spacing(paragraph) -> float:
    val, unit = get_effective_line_spacing_detail(paragraph)
    return val if unit == "lines" else round(val / 12.0, 2)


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
    if sb is None:
        for curr in _iter_style_chain(paragraph):
            sb = curr.paragraph_format.space_before
            if sb is not None:
                break
    if sb is not None:
        return round(sb.pt, 1)
    dd_sb = _extract_xml_spacing_pt(_get_doc_defaults_ppr(paragraph), "w:before")
    if dd_sb is not None:
        return dd_sb
    return 0.0


def get_effective_spacing_after(paragraph) -> float:
    sa = paragraph.paragraph_format.space_after
    if sa is None:
        for curr in _iter_style_chain(paragraph):
            sa = curr.paragraph_format.space_after
            if sa is not None:
                break
    if sa is not None:
        return round(sa.pt, 1)
    dd_sa = _extract_xml_spacing_pt(_get_doc_defaults_ppr(paragraph), "w:after")
    if dd_sa is not None:
        return dd_sa
    return 0.0


def get_effective_first_line_indent(paragraph) -> float:
    fli = paragraph.paragraph_format.first_line_indent
    if fli is None:
        for curr in _iter_style_chain(paragraph):
            fli = curr.paragraph_format.first_line_indent
            if fli is not None:
                break
    if fli is not None:
        return round(fli.cm, 2)
    return 0.0


def _get_style_bool_prop(paragraph, doc, prop_name: str, default: bool = False) -> bool:
    for curr in _iter_style_chain(paragraph):
        if curr.font:
            val = getattr(curr.font, prop_name, None)
            if val is not None:
                return bool(val)
    normal_style = _get_normal_style(doc)
    if normal_style is not None and normal_style.font:
        val = getattr(normal_style.font, prop_name, None)
        if val is not None:
            return bool(val)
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


_M_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
_OMATH_TAG = f"{{{_M_NS}}}oMath"
_OMATH_PARA_TAG = f"{{{_M_NS}}}oMathPara"
_EQ_NUM_RE = re.compile(r"(?:\(\s*\d+(?:\.\d+)*\s*\)|\[\s*\d+(?:\.\d+)*\s*\])")
_CODE_STYLE_KEYWORDS = ("code", "preformatted", "source", "verbatim", "listing")

MONOSPACE_FONTS = frozenset({
    "consolas",
    "courier new",
    "courier",
    "fira code",
    "jetbrains mono",
    "source code pro",
    "menlo",
    "monaco",
    "dejavu sans mono",
    "ubuntu mono",
    "cascadia code",
    "cascadia mono",
    "lucida console",
})

MATH_AND_SYMBOL_FONTS = frozenset({
    "cambria math",
    "stix",
    "stixgeneral",
    "stix two math",
    "latin modern math",
    "xits math",
    "asana math",
    "symbol",
    "wingdings",
    "wingdings 2",
    "wingdings 3",
    "webdings",
    "mt extra",
})

PRESERVED_RUN_FONTS = MONOSPACE_FONTS | MATH_AND_SYMBOL_FONTS


def has_omml_math(p) -> bool:
    """true if paragraph contains any m:oMath or m:oMathPara element"""
    if p is None or not hasattr(p, "_p"):
        return False
    return any(el.tag in (_OMATH_TAG, _OMATH_PARA_TAG) for el in p._p.iter())


def is_standalone_math_paragraph(p, text_strip: str) -> bool:
    """true for display OMML equations (m:oMathPara or standalone m:oMath with optional eq number)"""
    if p is None or not hasattr(p, "_p"):
        return False
    has_omath_para = False
    has_omath = False
    for el in p._p.iter():
        if el.tag == _OMATH_PARA_TAG:
            has_omath_para = True
            break
        if el.tag == _OMATH_TAG:
            has_omath = True
    if has_omath_para:
        return True
    if not has_omath:
        return False
    if len(text_strip) < 60 and get_effective_alignment(p) == "CENTER":
        return True
    non_eq = _EQ_NUM_RE.sub("", text_strip)
    non_eq = re.sub(r"[\s\.,;:=\-\u2013\u2014()\[\]]+", "", non_eq)
    return len(non_eq) < 15


def _font_char_ratio(p, doc, target_fonts) -> float:
    total_chars = 0
    matched_chars = 0
    for run in p.runs:
        non_ws = "".join(run.text.split())
        if not non_ws:
            continue
        n = len(non_ws)
        total_chars += n
        if get_effective_font_name(run, p, doc).lower() in target_fonts:
            matched_chars += n
    return (matched_chars / total_chars) if total_chars > 0 else 0.0


def is_code_paragraph(p, doc=None) -> bool:
    """true if paragraph uses a code style or >= 70% monospace characters"""
    if p is None:
        return False
    style_name = safe_style_name(p, "").lower()
    if any(k in style_name for k in _CODE_STYLE_KEYWORDS):
        return True
    return _font_char_ratio(p, doc, MONOSPACE_FONTS) >= 0.7


def is_math_or_code_paragraph(p, doc=None) -> bool:
    """true if paragraph contains OMML math, code style, or >= 70% monospace/math/symbol characters"""
    if p is None:
        return False
    if has_omml_math(p) or is_code_paragraph(p, doc):
        return True
    return _font_char_ratio(p, doc, PRESERVED_RUN_FONTS) >= 0.7
