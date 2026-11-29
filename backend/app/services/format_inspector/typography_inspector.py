import re
from typing import List
from docx import Document
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.docx_parser.structure_extractor import StructureExtractor
from backend.app.services.docx_parser.style_extractor import (
    get_effective_font_name,
    get_effective_font_size,
    get_effective_alignment,
    get_effective_line_spacing,
    get_visible_text,
    is_toc_or_index_entry
)

class TypographyInspector:
    @staticmethod
    def _is_list_paragraph(p) -> bool:
        """Check whether paragraph uses a List style or Word list numbering (<w:numPr>)."""
        style_name = p.style.name.lower() if (p is not None and p.style and p.style.name) else ""
        if "list" in style_name:
            return True
        if p is not None and p._p.pPr is not None and p._p.pPr.numPr is not None:
            num_id = p._p.pPr.numPr.numId
            if num_id is not None and num_id.val != 0:
                return True
        return False

    @staticmethod
    def is_special_paragraph(p_text: str, in_bibliography: bool, p=None) -> bool:
        """Identify non-body paragraphs (headings, captions, title, table of contents/figures, images, bibliography)."""
        if in_bibliography:
            return True
            
        # Check paragraph style name if paragraph object is provided
        if p is not None and p.style and p.style.name:
            style_name = p.style.name.lower()
            if any(k in style_name for k in ["heading", "title", "subtitle", "caption", "toc", "table of figures", "list of", "header", "footer"]):
                return True

        text_strip = p_text.strip()
        if not text_strip or len(text_strip) < 20:
            return True

        # Exclude TOC / List of Tables / List of Figures lines with dot-leaders or tab page numbers
        if is_toc_or_index_entry(p, text_strip):
            return True

        # Heading patterns (only short title-like lines, not normal body sentences starting with 'Chương 1 trình bày...')
        if len(text_strip) < 100 and not text_strip.endswith(('.', ':', ';', ',')) and re.match(r"^(CHƯƠNG\s+\d+|CHAPTER\s+\d+|PHẦN\s+\d+|\d+\.\d+)", text_strip, re.IGNORECASE):
            return True

        # Common document labels, captions, and placeholders
        if re.match(r"^(Bảng\s+\d+|Hình\s+\d+|Table\s+\d+|Figure\s+\d+|BÁO CÁO|ĐƠN VỊ ĐÀO TẠO|Nguồn:|Source:|TÀI LIỆU THAM KHẢO|REFERENCES|BIBLIOGRAPHY|\[---|---)", text_strip, re.IGNORECASE):
            return True

        # Check for drawing or picture XML nodes
        if p is not None and hasattr(p, '_p'):
            if p._p.xpath('.//w:drawing') or p._p.xpath('.//w:pict'):
                return True

        return False

    @classmethod
    def inspect(cls, doc: Document, config: InspectionRuleConfig) -> List[IssueItem]:
        issues: List[IssueItem] = []
        rule = config.body_text
        in_bibliography = False
        _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
        strip_prefix_pattern = re.compile(
            r"^((?:CHƯƠNG|CHAPTER|PHẦN|PART|SECTION)\s+(?:[IVXLCDM]+|\d+)\s*[:\.\-–—]?|\d+(\.\d+)*\s*[:\.\-–—]?)\s*",
            re.IGNORECASE
        )

        for idx, p in enumerate(doc.paragraphs, start=1):
            if idx in cover_set:
                continue

            text_strip = get_visible_text(p._p).strip()
            if not text_strip:
                continue

            if is_toc_or_index_entry(p, text_strip):
                continue

            clean_bib = strip_prefix_pattern.sub("", text_strip).strip()
            if re.match(r"^(TÀI\s+LIỆU\s+THAM\s+KHẢO|REFERENCES|BIBLIOGRAPHY)\b", clean_bib, re.IGNORECASE):
                in_bibliography = True
                continue
            if in_bibliography and re.match(r"^(PHỤ\s+LỤC|APPENDI(?:X|CES))\b", clean_bib, re.IGNORECASE):
                in_bibliography = False
                continue

            if cls.is_special_paragraph(text_strip, in_bibliography, p):
                continue
                
            snippet = text_strip[:80] + ("..." if len(text_strip) > 80 else "")
            is_list_item = cls._is_list_paragraph(p)
            
            # 1. Paragraph alignment validation (skip list items, centered display equations, and short labels)
            if not is_list_item and len(text_strip) >= 60:
                align = get_effective_alignment(p)
                is_centered_equation = (
                    align == "CENTER"
                    and "=" in text_strip
                    and len(text_strip) < 120
                )
                if not is_centered_equation and rule.alignment == "JUSTIFY" and align != "JUSTIFY":
                    issues.append(IssueItem(
                        category="TYPOGRAPHY",
                        severity="WARNING",
                        code="TYPOGRAPHY_ALIGNMENT_INVALID",
                        message=f"Đoạn văn căn lề '{align}', trong khi quy định yêu cầu căn đều 2 bên (JUSTIFY).",
                        expected="JUSTIFY (Căn đều 2 bên)",
                        actual=align,
                        location=LocationInfo(paragraph_index=idx, snippet=snippet),
                        suggestion="Chọn đoạn văn và nhấn Ctrl + J để căn đều hai bên."
                    ))
                
            # 2. Line spacing validation
            line_spacing = get_effective_line_spacing(p)
            if abs(line_spacing - rule.line_spacing_value) > rule.line_spacing_tolerance:
                issues.append(IssueItem(
                    category="TYPOGRAPHY",
                    severity="ERROR",
                    code="TYPOGRAPHY_LINE_SPACING_INVALID",
                    message=f"Dãn dòng đoạn văn là {line_spacing} lines, không khớp quy định {rule.line_spacing_value} lines.",
                    expected=f"{rule.line_spacing_value} lines (±{rule.line_spacing_tolerance})",
                    actual=f"{line_spacing} lines",
                    location=LocationInfo(paragraph_index=idx, snippet=snippet),
                    suggestion=f"Vào hộp thoại Đoạn văn (Paragraph) -> Dãn dòng -> Đặt dãn dòng {rule.line_spacing_value}."
                ))
                
            # 3. Font family and font size validation on runs (report each defect type at most once per paragraph)
            reported_font = False
            reported_size = False
            for run in p.runs:
                r_text = run.text.strip()
                if not r_text:
                    continue

                if not reported_font:
                    font_name = get_effective_font_name(run, p, doc)
                    if font_name not in rule.font_family:
                        issues.append(IssueItem(
                            category="TYPOGRAPHY",
                            severity="ERROR",
                            code="TYPOGRAPHY_FONT_INVALID",
                            message=f"Đoạn văn sử dụng phông chữ '{font_name}', không đúng quy định ({', '.join(rule.font_family)}).",
                            expected=", ".join(rule.font_family),
                            actual=font_name,
                            location=LocationInfo(paragraph_index=idx, snippet=snippet),
                            suggestion=f"Bôi đen văn bản và chọn phông chữ {rule.font_family[0]}."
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
                            suggestion=f"Chỉnh cỡ chữ thành {rule.font_size_pt} pt."
                        ))
                        reported_size = True

                if reported_font and reported_size:
                    break
                    
        return issues
