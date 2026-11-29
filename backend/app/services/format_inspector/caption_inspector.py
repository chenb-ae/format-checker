import re
from typing import List, Dict, Optional
from docx import Document
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.docx_parser.structure_extractor import StructureExtractor
from backend.app.services.docx_parser.style_extractor import get_visible_text, is_toc_or_index_entry

class CaptionInspector:
    """Inspects table and figure caption presence, format, relative positioning, and numbering sequence."""

    CAPTION_TABLE_REGEX = re.compile(
        r"^(Bảng|Table)\s+((?:[IVXLCDM]+|\d+)(?:\.\d+)?)",
        re.IGNORECASE
    )
    CAPTION_FIGURE_REGEX = re.compile(
        r"^(Hình|Figure|Biểu đồ|Đồ thị|Sơ đồ|Chart)\s+((?:[IVXLCDM]+|\d+)(?:\.\d+)?)",
        re.IGNORECASE
    )

    @classmethod
    def _inspect_caption_sequences(cls, doc: Document) -> List[IssueItem]:
        """Inspect sequence continuity and detect skipped or duplicate table and figure captions."""
        issues: List[IssueItem] = []

        seen_items: Dict[str, Dict[int, int]] = {}
        prev_items: Dict[str, Optional[int]] = {}
        prev_labels: Dict[str, Optional[str]] = {}
        _, cover_set = StructureExtractor.detect_sections_and_cover(doc)

        for p_idx, p in enumerate(doc.paragraphs, start=1):
            if p_idx in cover_set:
                continue
            text_strip = get_visible_text(p._p).strip()
            if not text_strip:
                continue

            # Ignore Word generated table of figures, TOC, or dot/tab index entries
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

            # 1. Duplicate check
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
                # 2. Sequence continuity check
                prev_idx = prev_items[group_key]
                prev_lbl = prev_labels[group_key]
                if prev_idx is not None:
                    if item_idx > prev_idx + 1:
                        missing = [f"{prefix}{i}" for i in range(prev_idx + 1, item_idx)]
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
                    # Starts at 2 or higher instead of 1
                    missing_start = [f"{prefix}{i}" for i in range(1, item_idx)]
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

    @classmethod
    def inspect(cls, doc: Document, config: InspectionRuleConfig) -> List[IssueItem]:
        issues: List[IssueItem] = []
        body = doc._body._element
        elements = list(body)
        _, cover_set = StructureExtractor.detect_sections_and_cover(doc)
        cover_tables = StructureExtractor.detect_cover_tables(doc, cover_set)

        table_idx = 0
        for i, elem in enumerate(elements):
            if elem.tag.endswith('tbl'):
                table_idx += 1
                if table_idx in cover_tables:
                    continue

                # Locate the nearest non-empty paragraph immediately before the table
                prev_text = ""
                for j in range(i - 1, -1, -1):
                    if elements[j].tag.endswith('p'):
                        prev_text = get_visible_text(elements[j])
                        if prev_text.strip():
                            break

                # Locate the nearest non-empty paragraph immediately after the table
                next_text = ""
                for j in range(i + 1, len(elements)):
                    if elements[j].tag.endswith('p'):
                        next_text = get_visible_text(elements[j])
                        if next_text.strip():
                            break

                caption_pattern = re.compile(r"^(Bảng|Table)(\s*[:\.]|\s+\d+|\s+[IVXLCDM]+)", re.IGNORECASE)
                has_caption_above = bool(caption_pattern.search(prev_text.strip()))
                has_caption_below = bool(caption_pattern.search(next_text.strip()))

                expected_pos = config.caption.table_caption_position

                if expected_pos == "ABOVE":
                    if has_caption_below and not has_caption_above:
                        issues.append(IssueItem(
                            category="CAPTION",
                            severity="WARNING",
                            code="CAPTION_TABLE_POSITION_INVALID",
                            message=f"Tên Bảng {table_idx} đang đặt ở PHÍA DƯỚI bảng ('{next_text.strip()[:60]}'). Theo quy chuẩn trình bày, tên bảng phải đặt ở PHÍA TRÊN bảng.",
                            expected="PHÍA TRÊN bảng (ABOVE)",
                            actual="PHÍA DƯỚI bảng (BELOW)",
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
                            suggestion="Thêm tên bảng theo định dạng: Bảng X.Y: Tên bảng"
                        ))
                elif expected_pos == "BELOW":
                    if has_caption_above and not has_caption_below:
                        issues.append(IssueItem(
                            category="CAPTION",
                            severity="ERROR",
                            code="CAPTION_TABLE_POSITION_INVALID",
                            message=f"Tên Bảng {table_idx} đặt PHÍA TRÊN bảng. Quy định yêu cầu đặt PHÍA DƯỚI.",
                            expected="PHÍA DƯỚI bảng (BELOW)",
                            actual="PHÍA TRÊN bảng (ABOVE)",
                            location=LocationInfo(table_index=table_idx, snippet=prev_text.strip()[:60]),
                            suggestion="Chuyển đoạn văn tên bảng xuống phía dưới bảng."
                        ))

        # Check caption numbering sequences and duplicates
        issues.extend(cls._inspect_caption_sequences(doc))

        return issues
