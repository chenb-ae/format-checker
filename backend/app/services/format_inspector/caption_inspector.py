import re
from typing import List, Dict, Optional, Set, Tuple
from docx import Document
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.citation_checker.citation_inspector import CitationInspector
from backend.app.services.docx_parser.structure_extractor import StructureExtractor, DocumentStructure
from backend.app.services.docx_parser.style_extractor import (
    STRIP_SECTION_PREFIX_RE,
    get_visible_text,
    is_toc_or_index_entry,
    get_effective_font_size,
    get_effective_bold,
    get_effective_italic,
    get_effective_alignment,
    is_effectively_all_caps,
    safe_style_name,
)

class CaptionInspector:
    """check table/figure caption presence, position, numbering sequence, and abbreviation list order"""

    # require uppercase valid Roman numerals with delimiter boundary so prose like 'Bảng và hình' never matches 'Bảng v'
    _VALID_ROMAN = r"(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})(?=[\s:\.\-–—]|$)"
    CAPTION_TABLE_REGEX = re.compile(
        rf"^((?i:Bảng|Table))\s+((?:{_VALID_ROMAN}|\d+)(?:\.\d+)?)(?=[\s:\.\-–—]|$)"
    )
    CAPTION_FIGURE_REGEX = re.compile(
        rf"^((?i:Hình|Figure|Biểu đồ|Đồ thị|Sơ đồ|Chart))\s+((?:{_VALID_ROMAN}|\d+)(?:\.\d+)?)(?=[\s:\.\-–—]|$)"
    )
    _ABBREV_HEADING_RE = re.compile(
        r"^(?:"
        r"(?:DANH\s+MỤC|DANH\s+SÁCH|BẢNG)\s+(?:CÁC\s+)?(?:(?:TỪ|CHỮ|THUẬT\s+NGỮ)\s+VIẾT\s+TẮT|K[ÝÍ]\s+HIỆU|THUẬT\s+NGỮ)"
        r"(?:\s*(?:,|&|/|VÀ)\s*(?:CÁC\s+)?(?:(?:TỪ|CHỮ|THUẬT\s+NGỮ)\s+VIẾT\s+TẮT|VIẾT\s+TẮT|K[ÝÍ]\s+HIỆU|THUẬT\s+NGỮ))*"
        r"|(?:CÁC\s+)?(?:(?:TỪ|CHỮ)\s+VIẾT\s+TẮT|K[ÝÍ]\s+HIỆU(?:\s*(?:,|&|/|VÀ)\s*(?:(?:TỪ|CHỮ)\s+)?VIẾT\s+TẮT)?)"
        r"|LIST\s+OF\s+(?:ABBREVIATIONS?|ACRONYMS?|SYMBOLS?)(?:\s*(?:,|&|/|AND)\s*(?:ABBREVIATIONS?|ACRONYMS?|SYMBOLS?|TERMS?))*"
        r"|ABBREVIATIONS?(?:\s*(?:,|&|/|AND)\s*(?:ACRONYMS?|SYMBOLS?|TERMS?))?"
        r"|ACRONYMS?|NOMENCLATURE|GLOSSARY"
        r")\s*[:\-–—]?$",
        re.IGNORECASE,
    )
    _ABBREV_STT_COL_RE = re.compile(r"^(?:stt|tt|no\.?|#|số\s*thứ\s*tự)$", re.IGNORECASE)
    _ABBREV_TERM_COL_RE = re.compile(r"(?:viết\s*tắt|k[ýí]\s*hiệu|thuật\s*ngữ|abbrev|acronym|symbol|term)", re.IGNORECASE)
    _ABBREV_MEANING_COL_RE = re.compile(
        r"(?:giải\s*thích|diễn\s*giải|ý\s*nghĩa|nghĩa|tên\s*đầy\s*đủ|nội\s*dung|meaning|definition|description|full)",
        re.IGNORECASE,
    )
    _ABBREV_LINE_RE = re.compile(
        r"^([A-Za-zÀ-Ỹà-ỹĐđ0-9][A-Za-zÀ-Ỹà-ỹĐđ0-9/._-]{0,20}(?:\s*/\s*[A-Za-zÀ-Ỹà-ỹĐđ0-9._-]{1,15})?)\s*(?:\t|\s*[:–—-]\s+)\S"
    )
    _ALNUM_START_RE = re.compile(r"^[A-Za-zÀ-Ỹà-ỹĐđ0-9]")
    _NUM_ONLY_RE = re.compile(r"^\d+\.?$")
    _CHAPTER_EXIT_RE = re.compile(r"^(?:chương|chapter|phần|part)\s+(?:\d+|[IVXLCDM]+)\b", re.IGNORECASE)

    @classmethod
    def _is_abbreviation_heading(cls, paragraph, text_strip: str) -> bool:
        """true if paragraph heads an abbreviation, symbol, or glossary section"""
        if not text_strip or len(text_strip) > 85 or text_strip.startswith(("-", "•", "*")):
            return False
        if is_toc_or_index_entry(paragraph, text_strip):
            return False
        clean_t = STRIP_SECTION_PREFIX_RE.sub("", text_strip).strip()
        return bool(clean_t and cls._ABBREV_HEADING_RE.match(clean_t))

    @classmethod
    def _find_abbrev_order_violations(
        cls,
        entries: List[Tuple[str, Optional[int], str]],
    ) -> List[Tuple[str, str, Optional[int], str]]:
        """return adjacent (prev_term, curr_term, p_idx, snippet) pairs out of Vietnamese A-Z order"""
        violations: List[Tuple[str, str, Optional[int], str]] = []
        prev_term: Optional[str] = None
        prev_key = None
        for raw_term, p_idx, snippet in entries:
            term = " ".join(raw_term.split()).rstrip(":.- ").strip()
            if not term:
                # empty sentinel resets ordering across sub-group divider rows
                prev_term = None
                prev_key = None
                continue
            if not cls._ALNUM_START_RE.match(term):
                continue
            curr_key = CitationInspector._vietnamese_sort_key(term)
            if prev_term is not None and curr_key < prev_key:
                violations.append((prev_term, term, p_idx, snippet))
            prev_term = term
            prev_key = curr_key
        return violations

    @classmethod
    def _build_abbrev_order_issue(
        cls,
        violations: List[Tuple[str, str, Optional[int], str]],
        *,
        table_index: Optional[int] = None,
        paragraph_index: Optional[int] = None,
        snippet: str = "",
    ) -> IssueItem:
        examples = ", ".join(f"'{curr}' đứng sau '{prev}'" for prev, curr, _, _ in violations[:3])
        if len(violations) > 3:
            examples += ", ..."
        return IssueItem(
            category="HEADING",
            severity="WARNING",
            code="ABBREVIATION_ORDER_INVALID",
            message=f"Danh mục từ viết tắt chưa sắp xếp theo thứ tự bảng chữ cái (A–Z): {examples}.",
            expected="Sắp xếp theo thứ tự bảng chữ cái (A–Z)",
            actual=f"Có {len(violations)} cặp sai thứ tự A–Z",
            location=LocationInfo(
                paragraph_index=paragraph_index,
                table_index=table_index,
                snippet=snippet or f"{violations[0][0]} → {violations[0][1]}",
            ),
            suggestion="Sắp xếp lại các mục trong Danh mục từ viết tắt theo thứ tự bảng chữ cái A–Z.",
            fixable=False,
        )

    @classmethod
    def _inspect_abbreviation_table(cls, table, table_idx: int) -> Optional[IssueItem]:
        """check Vietnamese A-Z ordering of terms inside an abbreviation table"""
        rows = list(table.rows)
        if len(rows) < 2:
            return None

        r0_texts = [" ".join(c.text.split()) for c in rows[0].cells]
        has_header = any(
            cls._ABBREV_STT_COL_RE.match(t)
            or cls._ABBREV_TERM_COL_RE.search(t)
            or cls._ABBREV_MEANING_COL_RE.search(t)
            for t in r0_texts
            if t
        )
        start_row = 1 if has_header else 0
        term_col = 0
        if has_header:
            matched_term = next((idx for idx, t in enumerate(r0_texts) if cls._ABBREV_TERM_COL_RE.search(t)), None)
            if matched_term is not None:
                term_col = matched_term
            else:
                non_stt = next((idx for idx, t in enumerate(r0_texts) if t and not cls._ABBREV_STT_COL_RE.match(t)), 0)
                term_col = non_stt
        elif len(r0_texts) >= 2:
            # headerless table with numeric index column in col 0
            col0_vals = [" ".join(r.cells[0].text.split()) for r in rows if len(r.cells) >= 2 and r.cells[0].text.strip()]
            if col0_vals and all(cls._NUM_ONLY_RE.match(v) for v in col0_vals):
                term_col = 1

        entries: List[Tuple[str, Optional[int], str]] = []
        for row in rows[start_row:]:
            cells = row.cells
            if len(cells) <= term_col:
                continue
            # full-width merged divider row resets alphabetical sequence for the next sub-group
            if len(cells) > 1 and len({id(c._tc) for c in cells}) == 1:
                entries.append(("", None, ""))
                continue
            term = " ".join(cells[term_col].text.split())
            if not term:
                continue
            entries.append((term, None, term[:80]))

        violations = cls._find_abbrev_order_violations(entries)
        if not violations:
            return None
        return cls._build_abbrev_order_issue(violations, table_index=table_idx)

    @classmethod
    def _inspect_caption_sequences(cls, doc: Document, cover_set: Optional[Set[int]] = None) -> List[IssueItem]:
        """check skipped or duplicate table and figure caption numbers"""
        issues: List[IssueItem] = []

        seen_items: Dict[str, Dict[int, int]] = {}
        prev_items: Dict[str, Optional[int]] = {}
        prev_labels: Dict[str, Optional[str]] = {}
        if cover_set is None:
            _, cover_set = StructureExtractor.detect_sections_and_cover(doc)

        for p_idx, p in enumerate(doc.paragraphs, start=1):
            if p_idx in cover_set:
                continue
            text_strip = get_visible_text(p._p).strip()
            if not text_strip or len(text_strip) >= 220:
                continue

            # skip TOC / list of figures index lines
            if is_toc_or_index_entry(p, text_strip):
                continue

            m_tbl = cls.CAPTION_TABLE_REGEX.match(text_strip)
            m_fig = cls.CAPTION_FIGURE_REGEX.match(text_strip)

            if not m_tbl and not m_fig:
                continue

            if m_tbl:
                category = "TABLE"
                kw = m_tbl.group(1).title()
                num_part = m_tbl.group(2)
            else:
                category = "FIGURE"
                kw = m_fig.group(1).title()
                num_part = m_fig.group(2)

            parts = num_part.split(".")
            if len(parts) == 2 and parts[1].isdigit():
                group_key = f"{category}_{parts[0]}"
                prefix = f"{kw} {parts[0]}."
                item_idx = int(parts[1])
                full_label = f"{kw} {num_part}"
            elif len(parts) == 1 and parts[0].isdigit():
                group_key = f"{category}_GLOBAL"
                prefix = f"{kw} "
                item_idx = int(parts[0])
                full_label = f"{kw} {num_part}"
            else:
                continue

            if group_key not in seen_items:
                seen_items[group_key] = {}
                prev_items[group_key] = None
                prev_labels[group_key] = None

            # duplicate caption number
            item_name = "bảng" if category == "TABLE" else "hình/biểu đồ"
            if item_idx in seen_items[group_key]:
                orig_p_idx = seen_items[group_key][item_idx]
                issues.append(IssueItem(
                    category="CAPTION",
                    severity="ERROR",
                    code=f"CAPTION_{category}_NUMBERING_DUPLICATE",
                    message=f"Trùng lặp số thứ tự {item_name} '{full_label}' (đã xuất hiện tại đoạn {orig_p_idx}).",
                    expected=f"Số thứ tự duy nhất cho {full_label}",
                    actual=f"{full_label} (bị trùng)",
                    location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                    suggestion=f"Đánh số lại {item_name} này hoặc kiểm tra các mục bị trùng lặp."
                ))
            else:
                # sequence continuity check
                prev_idx = prev_items[group_key]
                prev_lbl = prev_labels[group_key]
                if prev_idx is not None:
                    if item_idx > prev_idx + 1:
                        total_gap = item_idx - prev_idx - 1
                        limit = min(item_idx, prev_idx + 11)
                        missing = [f"{prefix}{i}" for i in range(prev_idx + 1, limit)]
                        if total_gap > 10:
                            missing.append(f"... (+{total_gap - 10})")
                        issues.append(IssueItem(
                            category="CAPTION",
                            severity="ERROR",
                            code=f"CAPTION_{category}_NUMBERING_SKIPPED",
                            message=(
                                f"Nhảy số thứ tự tên {item_name}: từ {prev_lbl} "
                                f"nhảy trực tiếp đến {full_label}. Bị thiếu: {', '.join(missing)}."
                            ),
                            expected=f"{prefix}{prev_idx + 1}",
                            actual=full_label,
                            location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                            suggestion=f"Đảm bảo các {item_name} được đánh số liên tục không ngắt quãng ({', '.join(missing)})."
                        ))
                    elif item_idx < prev_idx:
                        issues.append(IssueItem(
                            category="CAPTION",
                            severity="WARNING",
                            code=f"CAPTION_{category}_NUMBERING_OUT_OF_ORDER",
                            message=(
                                f"Số thứ tự {item_name} không theo thứ tự tăng dần: "
                                f"{full_label} nằm sau {prev_lbl}."
                            ),
                            expected=f"Thứ tự liên tục sau {prev_lbl}",
                            actual=full_label,
                            location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                            suggestion=f"Kiểm tra thứ tự các {item_name} hoặc đánh số lại theo thứ tự tăng dần."
                        ))
                elif item_idx > 1:
                    # starts at 2+ instead of 1
                    total_gap = item_idx - 1
                    limit = min(item_idx, 11)
                    missing_start = [f"{prefix}{i}" for i in range(1, limit)]
                    if total_gap > 10:
                        missing_start.append(f"... (+{total_gap - 10})")
                    issues.append(IssueItem(
                        category="CAPTION",
                        severity="ERROR",
                        code=f"CAPTION_{category}_NUMBERING_SKIPPED",
                        message=(
                            f"Số thứ tự {item_name} bắt đầu bằng {full_label} "
                            f"thay vì {prefix}1. Bị thiếu: {', '.join(missing_start)}."
                        ),
                        expected=f"{prefix}1",
                        actual=full_label,
                        location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                        suggestion=f"Bắt đầu tên {item_name} đầu tiên trong phần này bằng {prefix}1."
                    ))

                seen_items[group_key][item_idx] = p_idx
                prev_items[group_key] = item_idx
                prev_labels[group_key] = full_label

        return issues

    NOTE_PREFIX_REGEX = re.compile(r"^(Nguồn|Source)\s*:", re.IGNORECASE)

    @classmethod
    def _inspect_caption_and_note_formatting(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        cover_set: Set[int],
    ) -> List[IssueItem]:
        """check font size, weight, alignment of table/figure captions and source notes"""
        issues: List[IssueItem] = []
        rule = config.caption

        for p_idx, p in enumerate(doc.paragraphs, start=1):
            if p_idx in cover_set:
                continue
            style_lower = safe_style_name(p, "").lower()
            if style_lower.startswith("heading"):
                continue
            text_strip = get_visible_text(p._p).strip()
            if not text_strip or len(text_strip) >= 220 or is_toc_or_index_entry(p, text_strip):
                continue

            first_run = next((r for r in p.runs if r.text.strip()), None)
            if first_run is None:
                continue

            is_tbl_cap = bool(cls.CAPTION_TABLE_REGEX.match(text_strip))
            is_fig_cap = bool(cls.CAPTION_FIGURE_REGEX.match(text_strip))
            if is_tbl_cap or is_fig_cap:
                exp_sz = rule.table_caption_font_size_pt if is_tbl_cap else rule.figure_caption_font_size_pt
                exp_bold = rule.table_caption_bold if is_tbl_cap else rule.figure_caption_bold
                exp_italic = rule.table_caption_italic if is_tbl_cap else rule.figure_caption_italic
                exp_upper = rule.table_caption_uppercase if is_tbl_cap else rule.figure_caption_uppercase
                exp_align = (rule.table_caption_alignment if is_tbl_cap else rule.figure_caption_alignment).upper()
                label = "tên bảng" if is_tbl_cap else "tên hình"

                actual_sz = get_effective_font_size(first_run, p, doc)
                actual_bold = get_effective_bold(p, doc)
                actual_align = get_effective_alignment(p)

                mismatches = []
                if abs(actual_sz - exp_sz) > 0.5:
                    mismatches.append(f"cỡ chữ {actual_sz}pt (quy định {exp_sz}pt)")
                if actual_bold != exp_bold:
                    mismatches.append(f"{'in đậm' if actual_bold else 'không đậm'} (quy định {'in đậm' if exp_bold else 'không đậm'})")
                if exp_italic and not get_effective_italic(p, doc):
                    mismatches.append("chưa in nghiêng")
                if exp_upper and not is_effectively_all_caps(p, doc):
                    mismatches.append("chưa viết in hoa")
                align_ok = (actual_align == exp_align) or (exp_align == "LEFT" and actual_align == "JUSTIFY")
                if not align_ok:
                    mismatches.append(f"căn lề {actual_align} (quy định {exp_align})")

                if mismatches:
                    exp_parts = [f"{exp_sz}pt", "Đậm" if exp_bold else "Thường"]
                    if exp_italic:
                        exp_parts.append("Nghiêng")
                    if exp_upper:
                        exp_parts.append("In hoa")
                    exp_parts.append(exp_align)
                    cap_style_hint = "Caption Table" if is_tbl_cap else "Caption Figure"
                    issues.append(IssueItem(
                        category="CAPTION",
                        severity="WARNING",
                        code="CAPTION_FORMAT_INVALID",
                        message=f"Định dạng {label} chưa đúng quy chuẩn: {'; '.join(mismatches)}.",
                        expected=", ".join(exp_parts),
                        actual="; ".join(mismatches),
                        location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                        suggestion=f"Vào Home → Font / Paragraph: chỉnh cỡ chữ {exp_sz} pt và căn lề {exp_align} cho {label} (hoặc áp dụng Style '{cap_style_hint}' sau khi chuẩn hóa Styles).",
                        fixable=False,
                    ))
                continue

            if cls.NOTE_PREFIX_REGEX.match(text_strip):
                actual_sz = get_effective_font_size(first_run, p, doc)
                note_mismatches = []
                if abs(actual_sz - rule.note_font_size_pt) > 0.5:
                    note_mismatches.append(f"cỡ chữ {actual_sz}pt (quy định {rule.note_font_size_pt}pt)")
                if rule.note_bold and not get_effective_bold(p, doc):
                    note_mismatches.append("chưa in đậm")
                if rule.note_italic and not get_effective_italic(p, doc):
                    note_mismatches.append("chưa in nghiêng")
                if rule.note_uppercase and not is_effectively_all_caps(p, doc):
                    note_mismatches.append("chưa viết in hoa")
                if note_mismatches:
                    note_exp = [f"{rule.note_font_size_pt}pt"]
                    if rule.note_bold:
                        note_exp.append("In đậm")
                    if rule.note_italic:
                        note_exp.append("In nghiêng")
                    if rule.note_uppercase:
                        note_exp.append("In hoa")
                    issues.append(IssueItem(
                        category="CAPTION",
                        severity="WARNING",
                        code="CAPTION_NOTE_FORMAT_INVALID",
                        message=f"Định dạng dòng Nguồn/Ghi chú chưa đúng quy chuẩn: {'; '.join(note_mismatches)}.",
                        expected=", ".join(note_exp),
                        actual="; ".join(note_mismatches),
                        location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                        suggestion=f"Vào Home → Font: chỉnh cỡ chữ {rule.note_font_size_pt} pt" + (" và bật Italic cho dòng nguồn." if rule.note_italic else " cho dòng nguồn."),
                        fixable=False,
                    ))

        return issues

    @classmethod
    def inspect(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        doc_struct: Optional[DocumentStructure] = None
    ) -> List[IssueItem]:
        issues: List[IssueItem] = []
        body = doc._body._element
        elements = list(body)
        if doc_struct is not None:
            cover_set = set(doc_struct.cover_page_paragraphs)
            cover_tables = set(doc_struct.cover_table_indices)
        else:
            _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
            cover_tables = StructureExtractor.detect_cover_tables(doc, cover_set)

        table_idx = 0
        figure_idx = 0
        p_running_idx = 0
        paragraphs = doc.paragraphs
        tables = doc.tables
        heading_level_by_p: Dict[int, int] = {}
        if doc_struct is not None:
            for h in doc_struct.all_headings:
                heading_level_by_p[h.paragraph_index] = h.level
            for uh in doc_struct.unassigned_headings:
                heading_level_by_p.setdefault(uh["paragraph_index"], uh["derived_level"])

        in_abbrev_section = False
        abbrev_heading_level = 1
        abbrev_table_seen = False
        abbrev_para_entries: List[Tuple[str, Optional[int], str]] = []

        def _flush_abbrev_paras():
            if not abbrev_table_seen and len(abbrev_para_entries) >= 2:
                violations = cls._find_abbrev_order_violations(abbrev_para_entries)
                if violations:
                    _, _, bad_p, bad_snip = violations[0]
                    issues.append(cls._build_abbrev_order_issue(violations, paragraph_index=bad_p, snippet=bad_snip))
            abbrev_para_entries.clear()

        table_caption_pattern = re.compile(
            rf"^(?i:Bảng|Table)(?:\s*[:\.]|\s+\d+|\s+{cls._VALID_ROMAN})"
        )
        figure_caption_pattern = re.compile(
            rf"^(?i:Hình|Figure|Biểu đồ|Đồ thị|Sơ đồ|Chart)(?:\s*[:\.]|\s+\d+|\s+{cls._VALID_ROMAN})"
        )

        for i, elem in enumerate(elements):
            if elem.tag.endswith('p'):
                p_running_idx += 1
                if p_running_idx in cover_set:
                    continue

                p_obj = paragraphs[p_running_idx - 1] if p_running_idx <= len(paragraphs) else None
                p_vis = get_visible_text(elem).strip()
                if p_obj is not None and p_vis and not is_toc_or_index_entry(p_obj, p_vis):
                    if cls._is_abbreviation_heading(p_obj, p_vis):
                        _flush_abbrev_paras()
                        in_abbrev_section = True
                        abbrev_heading_level = heading_level_by_p.get(p_running_idx, 1)
                        abbrev_table_seen = False
                    elif in_abbrev_section:
                        h_lvl = heading_level_by_p.get(p_running_idx)
                        if h_lvl is not None:
                            is_exit = h_lvl <= abbrev_heading_level
                        else:
                            s_low = safe_style_name(p_obj, "").lower()
                            is_exit = (
                                s_low.startswith(("heading", "title"))
                                or bool(StructureExtractor.UNNUMBERED_SECTION_PATTERN.match(p_vis))
                                or bool(cls._CHAPTER_EXIT_RE.match(p_vis))
                            )
                        if is_exit:
                            _flush_abbrev_paras()
                            in_abbrev_section = False
                        elif not abbrev_table_seen:
                            m_abbr = cls._ABBREV_LINE_RE.match(p_vis)
                            if m_abbr:
                                abbrev_para_entries.append((m_abbr.group(1), p_running_idx, p_vis[:80]))

                if elem.xpath('.//w:drawing') or elem.xpath('.//w:pict'):
                    figure_idx += 1
                    # allow caption placed in the same paragraph as the drawing (e.g. image + Shift+Enter + 'Hình 1.1: ...')
                    curr_fig_lines = [ln.strip() for ln in get_visible_text(elem).splitlines() if ln.strip()]
                    if any(figure_caption_pattern.search(ln) for ln in curr_fig_lines):
                        continue
                    prev_fig_text = ""
                    for j in range(i - 1, -1, -1):
                        if elements[j].tag.endswith('p'):
                            prev_fig_text = get_visible_text(elements[j])
                            if prev_fig_text.strip():
                                break
                    next_fig_text = ""
                    for j in range(i + 1, len(elements)):
                        if elements[j].tag.endswith('p'):
                            next_fig_text = get_visible_text(elements[j])
                            if next_fig_text.strip():
                                break

                    has_fig_above = bool(figure_caption_pattern.search(prev_fig_text.strip()))
                    has_fig_below = bool(figure_caption_pattern.search(next_fig_text.strip()))
                    exp_fig_pos = config.caption.figure_caption_position

                    if exp_fig_pos == "BELOW":
                        if has_fig_above and not has_fig_below:
                            issues.append(IssueItem(
                                category="CAPTION",
                                severity="WARNING",
                                code="CAPTION_FIGURE_POSITION_INVALID",
                                message=f"Tên Hình {figure_idx} đang đặt PHÍA TRÊN hình ('{prev_fig_text.strip()[:60]}'). Quy định yêu cầu đặt PHÍA DƯỚI hình.",
                                expected="PHÍA DƯỚI hình",
                                actual="PHÍA TRÊN hình",
                                location=LocationInfo(paragraph_index=p_running_idx, snippet=prev_fig_text.strip()[:60]),
                                suggestion="Di chuyển tên hình xuống ngay phía dưới hình.",
                                fixable=False,
                            ))
                        elif not has_fig_below:
                            issues.append(IssueItem(
                                category="CAPTION",
                                severity="WARNING",
                                code="CAPTION_FIGURE_MISSING",
                                message=f"Thiếu tên hình phía dưới Hình {figure_idx}.",
                                expected="Tên hình ở phía dưới",
                                actual="Không tìm thấy hoặc sai định dạng",
                                location=LocationInfo(paragraph_index=p_running_idx),
                                suggestion="Thêm tên hình theo định dạng: Hình X.Y: Tên hình",
                                fixable=False,
                            ))
                    elif exp_fig_pos == "ABOVE":
                        if has_fig_below and not has_fig_above:
                            issues.append(IssueItem(
                                category="CAPTION",
                                severity="WARNING",
                                code="CAPTION_FIGURE_POSITION_INVALID",
                                message=f"Tên Hình {figure_idx} đang đặt PHÍA DƯỚI hình ('{next_fig_text.strip()[:60]}'). Quy định yêu cầu đặt PHÍA TRÊN hình.",
                                expected="PHÍA TRÊN hình",
                                actual="PHÍA DƯỚI hình",
                                location=LocationInfo(paragraph_index=p_running_idx, snippet=next_fig_text.strip()[:60]),
                                suggestion="Di chuyển tên hình lên ngay phía trên hình.",
                                fixable=False,
                            ))
                        elif not has_fig_above:
                            issues.append(IssueItem(
                                category="CAPTION",
                                severity="WARNING",
                                code="CAPTION_FIGURE_MISSING",
                                message=f"Thiếu tên hình phía trên Hình {figure_idx}.",
                                expected="Tên hình ở phía trên",
                                actual="Không tìm thấy hoặc sai định dạng",
                                location=LocationInfo(paragraph_index=p_running_idx),
                                suggestion="Thêm tên hình theo định dạng: Hình X.Y: Tên hình",
                                fixable=False,
                            ))

            elif elem.tag.endswith('tbl'):
                table_idx += 1
                if table_idx in cover_tables:
                    continue
                if in_abbrev_section:
                    # abbreviation/symbol tables do not require numbered captions; check A-Z ordering instead
                    abbrev_table_seen = True
                    abbrev_para_entries.clear()
                    if table_idx <= len(tables):
                        ord_issue = cls._inspect_abbreviation_table(tables[table_idx - 1], table_idx)
                        if ord_issue is not None:
                            issues.append(ord_issue)
                    continue

                # nearest non-empty paragraph before table
                prev_text = ""
                for j in range(i - 1, -1, -1):
                    if elements[j].tag.endswith('p'):
                        prev_text = get_visible_text(elements[j])
                        if prev_text.strip():
                            break

                # nearest non-empty paragraph after table
                next_text = ""
                for j in range(i + 1, len(elements)):
                    if elements[j].tag.endswith('p'):
                        next_text = get_visible_text(elements[j])
                        if next_text.strip():
                            break

                has_caption_above = bool(table_caption_pattern.search(prev_text.strip()))
                has_caption_below = bool(table_caption_pattern.search(next_text.strip()))

                expected_pos = config.caption.table_caption_position

                if expected_pos == "ABOVE":
                    if has_caption_below and not has_caption_above:
                        issues.append(IssueItem(
                            category="CAPTION",
                            severity="WARNING",
                            code="CAPTION_TABLE_POSITION_INVALID",
                            message=f"Tên Bảng {table_idx} đang đặt ở PHÍA DƯỚI bảng ('{next_text.strip()[:60]}'). Theo quy chuẩn trình bày, tên bảng phải đặt ở PHÍA TRÊN bảng.",
                            expected="PHÍA TRÊN bảng",
                            actual="PHÍA DƯỚI bảng",
                            location=LocationInfo(table_index=table_idx, snippet=next_text.strip()[:60]),
                            suggestion="Chuyển đoạn văn tên bảng lên phía trên bảng.",
                            fixable=True
                        ))
                    elif not has_caption_above:
                        issues.append(IssueItem(
                            category="CAPTION",
                            severity="WARNING",
                            code="CAPTION_TABLE_MISSING",
                            message=f"Thiếu tên bảng phía trên Bảng {table_idx}.",
                            expected="Tên bảng ở phía trên",
                            actual="Không tìm thấy hoặc sai định dạng",
                            location=LocationInfo(table_index=table_idx),
                            suggestion="Thêm tên bảng theo định dạng: Bảng X.Y: Tên bảng",
                            fixable=False,
                        ))
                elif expected_pos == "BELOW":
                    if has_caption_above and not has_caption_below:
                        issues.append(IssueItem(
                            category="CAPTION",
                            severity="WARNING",
                            code="CAPTION_TABLE_POSITION_INVALID",
                            message=f"Tên Bảng {table_idx} đặt PHÍA TRÊN bảng. Quy định yêu cầu đặt PHÍA DƯỚI.",
                            expected="PHÍA DƯỚI bảng",
                            actual="PHÍA TRÊN bảng",
                            location=LocationInfo(table_index=table_idx, snippet=prev_text.strip()[:60]),
                            suggestion="Chuyển đoạn văn tên bảng xuống phía dưới bảng.",
                            fixable=True,
                        ))
                    elif not has_caption_below:
                        issues.append(IssueItem(
                            category="CAPTION",
                            severity="WARNING",
                            code="CAPTION_TABLE_MISSING",
                            message=f"Thiếu tên bảng phía dưới Bảng {table_idx}.",
                            expected="Tên bảng ở phía dưới",
                            actual="Không tìm thấy hoặc sai định dạng",
                            location=LocationInfo(table_index=table_idx),
                            suggestion="Thêm tên bảng theo định dạng: Bảng X.Y: Tên bảng",
                            fixable=False,
                        ))

        _flush_abbrev_paras()
        issues.extend(cls._inspect_caption_sequences(doc, cover_set=cover_set))
        issues.extend(cls._inspect_caption_and_note_formatting(doc, config, cover_set))

        return issues
