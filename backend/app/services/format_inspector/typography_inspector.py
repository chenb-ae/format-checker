import re
from typing import Iterator, List, Optional, Tuple
from docx import Document
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.docx_parser.structure_extractor import StructureExtractor, DocumentStructure
from backend.app.services.docx_parser.style_extractor import (
    MATH_AND_SYMBOL_FONTS,
    MONOSPACE_FONTS,
    PRESERVED_RUN_FONTS,
    get_effective_font_name,
    get_effective_font_size,
    get_effective_alignment,
    get_effective_line_spacing_detail,
    get_effective_spacing_before,
    get_effective_spacing_after,
    get_effective_first_line_indent,
    get_visible_text,
    is_appendix_heading,
    is_bibliography_heading,
    is_code_paragraph,
    is_standalone_math_paragraph,
    is_toc_or_index_entry,
    safe_style_name
)


class TypographyInspector:
    @staticmethod
    def _is_list_paragraph(p) -> bool:
        """true if paragraph uses a List style or <w:numPr>"""
        style_name = safe_style_name(p, "").lower()
        if "list" in style_name:
            return True
        if p is not None and p._p.pPr is not None and p._p.pPr.numPr is not None:
            num_id = p._p.pPr.numPr.numId
            if num_id is not None and num_id.val != 0:
                return True
        return False

    @staticmethod
    def is_centered_equation(p, text_strip: str) -> bool:
        """true for legacy plain-text centered equations containing '='"""
        return (
            get_effective_alignment(p) == "CENTER"
            and "=" in text_strip
            and len(text_strip) < 120
        )

    @classmethod
    def is_special_paragraph(cls, p_text: str, in_bibliography: bool, p=None, doc=None) -> bool:
        """true for non-body paragraphs (headings, captions, TOC, images, math, code, bibliography)"""
        if in_bibliography:
            return True

        if p is not None:
            style_name = safe_style_name(p, "").lower()
            if any(k in style_name for k in ["heading", "title", "subtitle", "caption", "toc", "table of figures", "list of", "header", "footer"]):
                return True

        text_strip = p_text.strip()

        # display math and code blocks before length/text heuristics
        if p is not None and hasattr(p, "_p"):
            if is_standalone_math_paragraph(p, text_strip):
                return True
            if is_code_paragraph(p, doc):
                return True

        if not text_strip or len(text_strip) < 20:
            return True

        # skip TOC and list of tables/figures entries
        if is_toc_or_index_entry(p, text_strip):
            return True

        # only match short heading-like lines, not body sentences starting with "Chương 1 ..."
        if len(text_strip) < 100 and not text_strip.endswith(('.', ':', ';', ',')) and re.match(r"^(CHƯƠNG\s+\d+|CHAPTER\s+\d+|PHẦN\s+\d+|\d+\.\d+)", text_strip, re.IGNORECASE):
            return True

        # captions, titles, and placeholders
        if re.match(
            r"^(?:(?i:Bảng|Hình|Table|Figure|Biểu\s+đồ|Đồ\s+thị|Sơ\s+đồ|Chart)\s+(?:\d+|[IVXLCDM]+(?=[\s:\.\-–—]|$))|"
            r"(?i:BÁO CÁO|ĐƠN VỊ ĐÀO TẠO|Nguồn:|Source:|TÀI LIỆU THAM KHẢO|REFERENCES|BIBLIOGRAPHY|\[---|---))",
            text_strip,
        ):
            return True

        # drawing or picture nodes
        if p is not None and hasattr(p, '_p'):
            if p._p.xpath('.//w:drawing') or p._p.xpath('.//w:pict'):
                return True

        return False

    @classmethod
    def iter_body_paragraphs(
        cls,
        doc: Document,
        doc_struct: Optional[DocumentStructure] = None,
    ) -> Iterator[Tuple[int, object, str]]:
        """yield (1-based index, paragraph, visible text) for body paragraphs eligible for typography check or sync"""
        in_bibliography = False
        if doc_struct is not None:
            cover_set = set(doc_struct.cover_page_paragraphs)
            unassigned_p_set = {u["paragraph_index"] for u in doc_struct.unassigned_headings}
        else:
            _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
            unassigned_p_set = set()

        for idx, p in enumerate(doc.paragraphs, start=1):
            if idx in cover_set:
                continue

            text_strip = get_visible_text(p._p).strip()
            if not text_strip:
                continue

            if is_toc_or_index_entry(p, text_strip):
                continue

            # toggle bibliography state before unassigned_p_set skip so unstyled "TÀI LIỆU THAM KHẢO" still protects entries
            if is_bibliography_heading(p, text_strip, cover_set, idx):
                in_bibliography = True
                continue
            if in_bibliography and is_appendix_heading(p, text_strip):
                in_bibliography = False
                continue

            if idx in unassigned_p_set:
                continue

            if cls.is_special_paragraph(text_strip, in_bibliography, p, doc):
                continue

            yield idx, p, text_strip

    @classmethod
    def inspect(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        doc_struct: Optional[DocumentStructure] = None
    ) -> List[IssueItem]:
        issues: List[IssueItem] = []
        rule = config.body_text
        allowed_fonts_lower = {f.lower() for f in rule.font_family}

        for idx, p, text_strip in cls.iter_body_paragraphs(doc, doc_struct):
            snippet = text_strip[:80] + ("..." if len(text_strip) > 80 else "")
            is_list_item = cls._is_list_paragraph(p)

            # alignment, paragraph spacing, and first-line indent checks on body paragraphs
            if not is_list_item and len(text_strip) >= 60:
                align = get_effective_alignment(p)
                if not cls.is_centered_equation(p, text_strip):
                    expected_align = (rule.alignment or "JUSTIFY").upper()
                    if align != expected_align:
                        issues.append(IssueItem(
                            category="TYPOGRAPHY",
                            severity="WARNING",
                            code="TYPOGRAPHY_ALIGNMENT_INVALID",
                            message=f"Đoạn văn căn lề '{align}', trong khi quy định yêu cầu '{expected_align}'.",
                            expected=expected_align,
                            actual=align,
                            location=LocationInfo(paragraph_index=idx, snippet=snippet),
                            suggestion=f"Vào Home → Paragraph → Alignment: chọn {expected_align} (hoặc áp dụng lại Style Normal sau khi chuẩn hóa Styles)."
                        ))

                    sb = get_effective_spacing_before(p)
                    if abs(sb - rule.space_before_pt) > rule.spacing_tolerance_pt:
                        issues.append(IssueItem(
                            category="TYPOGRAPHY",
                            severity="WARNING",
                            code="TYPOGRAPHY_SPACE_BEFORE_INVALID",
                            message=f"Khoảng cách trước đoạn là {sb}pt, quy định yêu cầu {rule.space_before_pt}pt.",
                            expected=f"{rule.space_before_pt} pt (±{rule.spacing_tolerance_pt}pt)",
                            actual=f"{sb} pt",
                            location=LocationInfo(paragraph_index=idx, snippet=snippet),
                            suggestion=f"Vào Home → Paragraph → Spacing Before: đặt {rule.space_before_pt} pt (hoặc áp dụng lại Style Normal sau khi chuẩn hóa Styles)."
                        ))

                    sa = get_effective_spacing_after(p)
                    if abs(sa - rule.space_after_pt) > rule.spacing_tolerance_pt:
                        issues.append(IssueItem(
                            category="TYPOGRAPHY",
                            severity="WARNING",
                            code="TYPOGRAPHY_SPACE_AFTER_INVALID",
                            message=f"Khoảng cách sau đoạn là {sa}pt, quy định yêu cầu {rule.space_after_pt}pt.",
                            expected=f"{rule.space_after_pt} pt (±{rule.spacing_tolerance_pt}pt)",
                            actual=f"{sa} pt",
                            location=LocationInfo(paragraph_index=idx, snippet=snippet),
                            suggestion=f"Vào Home → Paragraph → Spacing After: đặt {rule.space_after_pt} pt (hoặc áp dụng lại Style Normal sau khi chuẩn hóa Styles)."
                        ))

                    if rule.first_line_indent_cm >= 0:
                        fli = get_effective_first_line_indent(p)
                        if abs(fli - rule.first_line_indent_cm) > rule.indent_tolerance_cm:
                            issues.append(IssueItem(
                                category="TYPOGRAPHY",
                                severity="WARNING",
                                code="TYPOGRAPHY_INDENT_INVALID",
                                message=f"Thụt đầu dòng là {fli}cm, quy định yêu cầu {rule.first_line_indent_cm}cm.",
                                expected=f"{rule.first_line_indent_cm} cm (±{rule.indent_tolerance_cm}cm)",
                                actual=f"{fli} cm",
                                location=LocationInfo(paragraph_index=idx, snippet=snippet),
                                suggestion=f"Vào Home → Paragraph → First Line Indent: đặt {rule.first_line_indent_cm} cm (hoặc áp dụng lại Style Normal sau khi chuẩn hóa Styles)."
                            ))

            # line spacing check (supports both multiple 'lines' and exact/atLeast 'pt')
            line_spacing, ls_unit = get_effective_line_spacing_detail(p)
            if ls_unit == "pt":
                exp_pt = round(rule.font_size_pt * rule.line_spacing_value, 1)
                tol_pt = round(rule.font_size_pt * rule.line_spacing_tolerance + 1.0, 1)
                if abs(line_spacing - exp_pt) > tol_pt:
                    issues.append(IssueItem(
                        category="TYPOGRAPHY",
                        severity="ERROR",
                        code="TYPOGRAPHY_LINE_SPACING_INVALID",
                        message=f"Dãn dòng đoạn văn đang đặt cố định {line_spacing}pt, không khớp quy định {rule.line_spacing_value} lines.",
                        expected=f"{rule.line_spacing_value} lines (±{rule.line_spacing_tolerance})",
                        actual=f"{line_spacing} pt",
                        location=LocationInfo(paragraph_index=idx, snippet=snippet),
                        suggestion=f"Vào Home → Paragraph → Line Spacing: chuyển sang Multiple {rule.line_spacing_value} (hoặc áp dụng lại Style Normal sau khi chuẩn hóa Styles)."
                    ))
            elif abs(line_spacing - rule.line_spacing_value) > rule.line_spacing_tolerance:
                issues.append(IssueItem(
                    category="TYPOGRAPHY",
                    severity="ERROR",
                    code="TYPOGRAPHY_LINE_SPACING_INVALID",
                    message=f"Dãn dòng đoạn văn là {line_spacing} lines, không khớp quy định {rule.line_spacing_value} lines.",
                    expected=f"{rule.line_spacing_value} lines (±{rule.line_spacing_tolerance})",
                    actual=f"{line_spacing} lines",
                    location=LocationInfo(paragraph_index=idx, snippet=snippet),
                    suggestion=f"Vào Home → Paragraph → Line Spacing: đặt {rule.line_spacing_value} (hoặc áp dụng lại Style Normal sau khi chuẩn hóa Styles)."
                ))

            # font family and size check (report each defect once per paragraph; skip inline math/code/symbol runs)
            reported_font = False
            reported_size = False
            for run in p.runs:
                r_text = run.text.strip()
                if not r_text:
                    continue

                font_name = get_effective_font_name(run, p, doc)
                if font_name.lower() in PRESERVED_RUN_FONTS:
                    continue

                if not reported_font and font_name.lower() not in allowed_fonts_lower:
                    issues.append(IssueItem(
                        category="TYPOGRAPHY",
                        severity="ERROR",
                        code="TYPOGRAPHY_FONT_INVALID",
                        message=f"Đoạn văn sử dụng phông chữ '{font_name}', không đúng quy định ({', '.join(rule.font_family)}).",
                        expected=", ".join(rule.font_family),
                        actual=font_name,
                        location=LocationInfo(paragraph_index=idx, snippet=snippet),
                        suggestion=f"Vào Home → Font: chọn {rule.font_family[0]} (hoặc áp dụng lại Style Normal sau khi chuẩn hóa Styles)."
                    ))
                    reported_font = True

                if not reported_size:
                    font_size = get_effective_font_size(run, p, doc)
                    if abs(font_size - rule.font_size_pt) > rule.font_size_tolerance_pt:
                        issues.append(IssueItem(
                            category="TYPOGRAPHY",
                            severity="ERROR",
                            code="TYPOGRAPHY_SIZE_INVALID",
                            message=f"Cỡ chữ thân bài là {font_size}pt, không đúng quy định {rule.font_size_pt}pt.",
                            expected=f"{rule.font_size_pt} pt",
                            actual=f"{font_size} pt",
                            location=LocationInfo(paragraph_index=idx, snippet=snippet),
                            suggestion=f"Vào Home → Font → Font Size: đặt {rule.font_size_pt} pt (hoặc áp dụng lại Style Normal sau khi chuẩn hóa Styles)."
                        ))
                        reported_size = True

                if reported_font and reported_size:
                    break

        return issues
