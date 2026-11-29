from typing import List
from docx import Document
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo

class MarginInspector:
    """Inspects section page margins against configured dimensional tolerances."""

    @staticmethod
    def inspect(doc: Document, config: InspectionRuleConfig) -> List[IssueItem]:
        issues: List[IssueItem] = []
        rule = config.page_margin

        for idx, section in enumerate(doc.sections, start=1):
            top_cm = round(section.top_margin.cm, 2)
            bottom_cm = round(section.bottom_margin.cm, 2)
            left_cm = round(section.left_margin.cm, 2)
            right_cm = round(section.right_margin.cm, 2)

            # Left Margin (Binding edge)
            if abs(left_cm - rule.left_cm) > rule.tolerance_cm:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="ERROR",
                    code="MARGIN_LEFT_INVALID",
                    message=f"Phần {idx}: Lề trái là {left_cm}cm, không đúng quy định đóng gáy {rule.left_cm}cm.",
                    expected=f"{rule.left_cm} cm (±{rule.tolerance_cm}cm)",
                    actual=f"{left_cm} cm",
                    location=LocationInfo(section_index=idx),
                    suggestion=f"Vào tab Bố cục (Layout) -> Căn lề -> Tùy chỉnh lề -> Chỉnh Lề Trái thành {rule.left_cm} cm."
                ))

            # Right Margin
            if abs(right_cm - rule.right_cm) > rule.tolerance_cm:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="ERROR",
                    code="MARGIN_RIGHT_INVALID",
                    message=f"Phần {idx}: Lề phải là {right_cm}cm, không đúng quy định {rule.right_cm}cm.",
                    expected=f"{rule.right_cm} cm (±{rule.tolerance_cm}cm)",
                    actual=f"{right_cm} cm",
                    location=LocationInfo(section_index=idx),
                    suggestion=f"Vào tab Bố cục (Layout) -> Căn lề -> Tùy chỉnh lề -> Chỉnh Lề Phải thành {rule.right_cm} cm."
                ))

            # Top Margin
            if abs(top_cm - rule.top_cm) > rule.tolerance_cm:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="ERROR",
                    code="MARGIN_TOP_INVALID",
                    message=f"Phần {idx}: Lề trên là {top_cm}cm, không đúng quy định {rule.top_cm}cm.",
                    expected=f"{rule.top_cm} cm (±{rule.tolerance_cm}cm)",
                    actual=f"{top_cm} cm",
                    location=LocationInfo(section_index=idx),
                    suggestion=f"Vào tab Bố cục (Layout) -> Căn lề -> Tùy chỉnh lề -> Chỉnh Lề Trên thành {rule.top_cm} cm."
                ))

            # Bottom Margin
            if abs(bottom_cm - rule.bottom_cm) > rule.tolerance_cm:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="ERROR",
                    code="MARGIN_BOTTOM_INVALID",
                    message=f"Phần {idx}: Lề dưới là {bottom_cm}cm, không đúng quy định {rule.bottom_cm}cm.",
                    expected=f"{rule.bottom_cm} cm (±{rule.tolerance_cm}cm)",
                    actual=f"{bottom_cm} cm",
                    location=LocationInfo(section_index=idx),
                    suggestion=f"Vào tab Bố cục (Layout) -> Căn lề -> Tùy chỉnh lề -> Chỉnh Lề Dưới thành {rule.bottom_cm} cm."
                ))

        return issues
