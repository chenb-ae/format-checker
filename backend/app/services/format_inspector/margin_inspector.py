from typing import List
from docx import Document
from docx.enum.section import WD_ORIENT
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo

PAPER_SIZES_CM = {
    "A4": (21.0, 29.7),
    "LETTER": (21.59, 27.94),
}


class MarginInspector:
    """check section margins, paper size, and orientation against rule tolerances"""

    @staticmethod
    def inspect(doc: Document, config: InspectionRuleConfig) -> List[IssueItem]:
        issues: List[IssueItem] = []
        rule = config.page_margin
        expected_paper = (config.paper_size or "A4").upper()
        expected_orient = (config.orientation or "PORTRAIT").upper()

        for idx, section in enumerate(doc.sections, start=1):
            # orientation and paper size checks
            if section.page_width is not None and section.page_height is not None:
                w_cm = round(section.page_width.cm, 2)
                h_cm = round(section.page_height.cm, 2)
                actual_orient = (
                    "LANDSCAPE"
                    if section.orientation == WD_ORIENT.LANDSCAPE or w_cm > h_cm
                    else "PORTRAIT"
                )
                if actual_orient != expected_orient:
                    is_localized_landscape = (
                        len(doc.sections) > 1
                        and actual_orient == "LANDSCAPE"
                        and expected_orient == "PORTRAIT"
                    )
                    issues.append(IssueItem(
                        category="PAGE_MARGIN",
                        severity="WARNING" if is_localized_landscape else "ERROR",
                        code="PAGE_ORIENTATION_INVALID",
                        message=f"Phần {idx}: Hướng giấy là {actual_orient}, không đúng quy định {expected_orient}.",
                        expected=expected_orient,
                        actual=actual_orient,
                        location=LocationInfo(section_index=idx),
                        suggestion=f"Vào Layout → Orientation: chọn {expected_orient.title()}.",
                        fixable=False,
                    ))

                if expected_paper in PAPER_SIZES_CM:
                    exp_short, exp_long = PAPER_SIZES_CM[expected_paper]
                    act_short, act_long = min(w_cm, h_cm), max(w_cm, h_cm)
                    if abs(act_short - exp_short) > 0.35 or abs(act_long - exp_long) > 0.35:
                        issues.append(IssueItem(
                            category="PAGE_MARGIN",
                            severity="ERROR",
                            code="PAGE_SIZE_INVALID",
                            message=f"Phần {idx}: Khổ giấy là {w_cm}x{h_cm}cm, không đúng chuẩn {expected_paper} ({exp_short}x{exp_long}cm).",
                            expected=f"{expected_paper} ({exp_short}x{exp_long} cm)",
                            actual=f"{w_cm}x{h_cm} cm",
                            location=LocationInfo(section_index=idx),
                            suggestion=f"Vào Layout → Size: chọn {expected_paper}.",
                            fixable=False,
                        ))

            if any(
                m is None
                for m in (section.top_margin, section.bottom_margin, section.left_margin, section.right_margin)
            ):
                continue

            top_cm = round(section.top_margin.cm, 2)
            bottom_cm = round(section.bottom_margin.cm, 2)
            gutter_cm = round(section.gutter.cm, 2) if section.gutter is not None else 0.0
            left_cm = round(section.left_margin.cm + gutter_cm, 2)
            right_cm = round(section.right_margin.cm, 2)

            # left margin (binding edge)
            if abs(left_cm - rule.left_cm) > rule.tolerance_cm:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="ERROR",
                    code="MARGIN_LEFT_INVALID",
                    message=f"Phần {idx}: Lề trái là {left_cm}cm, không đúng quy định đóng gáy {rule.left_cm}cm.",
                    expected=f"{rule.left_cm} cm (±{rule.tolerance_cm}cm)",
                    actual=f"{left_cm} cm",
                    location=LocationInfo(section_index=idx),
                    suggestion=f"Vào Layout → Margins → Custom Margins: đặt Lề Trái thành {rule.left_cm} cm."
                ))

            if abs(right_cm - rule.right_cm) > rule.tolerance_cm:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="ERROR",
                    code="MARGIN_RIGHT_INVALID",
                    message=f"Phần {idx}: Lề phải là {right_cm}cm, không đúng quy định {rule.right_cm}cm.",
                    expected=f"{rule.right_cm} cm (±{rule.tolerance_cm}cm)",
                    actual=f"{right_cm} cm",
                    location=LocationInfo(section_index=idx),
                    suggestion=f"Vào Layout → Margins → Custom Margins: đặt Lề Phải thành {rule.right_cm} cm."
                ))

            if abs(top_cm - rule.top_cm) > rule.tolerance_cm:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="ERROR",
                    code="MARGIN_TOP_INVALID",
                    message=f"Phần {idx}: Lề trên là {top_cm}cm, không đúng quy định {rule.top_cm}cm.",
                    expected=f"{rule.top_cm} cm (±{rule.tolerance_cm}cm)",
                    actual=f"{top_cm} cm",
                    location=LocationInfo(section_index=idx),
                    suggestion=f"Vào Layout → Margins → Custom Margins: đặt Lề Trên thành {rule.top_cm} cm."
                ))

            if abs(bottom_cm - rule.bottom_cm) > rule.tolerance_cm:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="ERROR",
                    code="MARGIN_BOTTOM_INVALID",
                    message=f"Phần {idx}: Lề dưới là {bottom_cm}cm, không đúng quy định {rule.bottom_cm}cm.",
                    expected=f"{rule.bottom_cm} cm (±{rule.tolerance_cm}cm)",
                    actual=f"{bottom_cm} cm",
                    location=LocationInfo(section_index=idx),
                    suggestion=f"Vào Layout → Margins → Custom Margins: đặt Lề Dưới thành {rule.bottom_cm} cm."
                ))

        return issues
