import re
from typing import List, Optional
from docx import Document
from docx.enum.section import WD_ORIENT
from docx.oxml.ns import qn
from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.docx_parser.structure_extractor import DocumentStructure, StructureExtractor

PAPER_SIZES_CM = {
    "A4": (21.0, 29.7),
    "LETTER": (21.59, 27.94),
}

_PAGE_FIELD_RE = re.compile(r"\bPAGE\b", re.IGNORECASE)


class MarginInspector:
    """check section margins, paper size, orientation, and header/footer page numbering"""

    @staticmethod
    def _has_page_field(elm) -> bool:
        if elm is None:
            return False
        for instr in elm.iter(qn("w:instrText")):
            if instr.text and _PAGE_FIELD_RE.search(instr.text):
                return True
        for fld in elm.iter(qn("w:fldSimple")):
            if _PAGE_FIELD_RE.search(fld.get(qn("w:instr")) or ""):
                return True
        return False

    @classmethod
    def _inspect_page_numbering(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        doc_struct: Optional[DocumentStructure] = None,
    ) -> List[IssueItem]:
        """check PAGE field in headers/footers for cover leaks, missing numbers, and body format"""
        if not doc.sections:
            return []

        sec_infos = []
        prev_hdr = prev_ftr = prev_fhdr = prev_fftr = False
        for idx, section in enumerate(doc.sections, start=1):
            sect_pr = section._sectPr
            tp = sect_pr.find(qn("w:titlePg"))
            has_title_pg = tp is not None and (tp.get(qn("w:val")) or "1").lower() not in ("0", "false", "off")

            def _resolve_hf(hf_attr: str, prev_val: bool) -> bool:
                hf = getattr(section, hf_attr, None)
                if hf is None:
                    return False
                if getattr(hf, "_has_definition", False):
                    return cls._has_page_field(hf._element)
                if idx > 1 and hf.is_linked_to_previous:
                    return prev_val
                return False

            cur_hdr = _resolve_hf("header", prev_hdr)
            cur_ftr = _resolve_hf("footer", prev_ftr)
            cur_fhdr = _resolve_hf("first_page_header", prev_fhdr)
            cur_fftr = _resolve_hf("first_page_footer", prev_fftr)
            prev_hdr, prev_ftr, prev_fhdr, prev_fftr = cur_hdr, cur_ftr, cur_fhdr, cur_fftr

            pg_num = sect_pr.find(qn("w:pgNumType"))
            pg_fmt = (pg_num.get(qn("w:fmt")) or "decimal") if pg_num is not None else "decimal"
            pg_start = None
            if pg_num is not None and pg_num.get(qn("w:start")) is not None:
                try:
                    pg_start = int(pg_num.get(qn("w:start")))
                except ValueError:
                    pg_start = None

            normal_has = cur_hdr or cur_ftr
            first_has = cur_fhdr or cur_fftr
            sec_infos.append({
                "index": idx,
                "has_title_pg": has_title_pg,
                "normal_has_page": normal_has,
                "first_has_page": first_has,
                "has_any_page": normal_has or (has_title_pg and first_has),
                "pg_fmt": pg_fmt,
                "pg_start": pg_start,
            })

        any_page_field = any(s["has_any_page"] for s in sec_infos)
        if not any_page_field and not config.require_page_numbering:
            return []

        if doc_struct is not None:
            para_sec_map = doc_struct.paragraph_section_map
            cover_set = set(doc_struct.cover_page_paragraphs)
        else:
            para_sec_map, cover_set = StructureExtractor.detect_sections_and_cover(doc)

        issues: List[IssueItem] = []
        cover_has_sec1 = any(para_sec_map.get(p_i, 1) == 1 for p_i in cover_set)

        # always flag cover page numbered when document has PAGE field on section 1
        if cover_has_sec1:
            s1 = sec_infos[0]
            cover_shows_page = s1["first_has_page"] if s1["has_title_pg"] else s1["normal_has_page"]
            if cover_shows_page:
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="WARNING",
                    code="PAGE_NUMBER_ON_COVER",
                    message="Phần 1 (Trang bìa) đang bị đánh số trang trong Header/Footer.",
                    expected="Không đánh số trang trên trang bìa",
                    actual="Có trường PAGE trên trang bìa",
                    location=LocationInfo(section_index=1),
                    suggestion="Bật 'Different First Page' trong Header & Footer hoặc tách Section riêng không gắn số trang cho trang bìa.",
                    fixable=False,
                ))

        if not config.require_page_numbering:
            return issues

        sec1_paras = [p_i for p_i, s_i in para_sec_map.items() if s_i == 1]
        cover_only_sec1 = len(sec_infos) > 1 and cover_has_sec1 and bool(sec1_paras) and all(p_i in cover_set for p_i in sec1_paras)
        content_secs = sec_infos[1:] if cover_only_sec1 else sec_infos

        if content_secs and not any(s["has_any_page"] for s in content_secs):
            issues.append(IssueItem(
                category="PAGE_MARGIN",
                severity="WARNING",
                code="PAGE_NUMBER_MISSING",
                message="Tài liệu chưa được đánh số trang tự động (trường PAGE) trong Header/Footer.",
                expected="Có đánh số trang (PAGE) ở phần nội dung",
                actual="Chưa có trường PAGE",
                location=LocationInfo(section_index=content_secs[0]["index"]),
                suggestion="Vào Insert → Page Number để đánh số trang tự động cho phần nội dung tài liệu.",
                fixable=False,
            ))
            return issues

        # locate Chapter 1 section and any front-matter items (TOC / unnumbered headings) before it
        first_ch = None
        front_item_secs = set()
        if doc_struct is not None:
            for h in doc_struct.all_headings:
                if h.level == 1 and not StructureExtractor.UNNUMBERED_SECTION_PATTERN.match(h.text.strip()):
                    first_ch = h
                    break
            if first_ch is not None:
                for h in doc_struct.all_headings:
                    if h.level == 1 and h.paragraph_index < first_ch.paragraph_index:
                        front_item_secs.add(h.section_index)
                toc_p = doc_struct.toc_paragraph_index
                if toc_p is not None and toc_p < first_ch.paragraph_index:
                    front_item_secs.add(para_sec_map.get(toc_p, 1))

        main_sec_idx = first_ch.section_index if first_ch is not None else None
        if main_sec_idx is None:
            numbered_content = [s for s in content_secs if s["has_any_page"]]
            if numbered_content:
                main_sec_idx = numbered_content[-1]["index"]

        if main_sec_idx is None or not (1 <= main_sec_idx <= len(sec_infos)):
            return issues

        main_sec = sec_infos[main_sec_idx - 1]
        front_secs_before_main = [
            s for s in content_secs
            if s["index"] < main_sec_idx
        ]

        # 1. check front matter before Chapter 1 is split into its own section
        if front_item_secs and not front_secs_before_main and main_sec_idx in front_item_secs:
            issues.append(IssueItem(
                category="PAGE_MARGIN",
                severity="WARNING",
                code="PAGE_NUMBER_SECTION_SPLIT_MISSING",
                message=(
                    f"Phần {main_sec_idx}: Các mục mở đầu (Mục lục, Lời cảm ơn, Tóm tắt...) đang nằm chung Section "
                    f"với Chương 1 nên không thể đánh số La Mã (i, ii...) riêng trước Chương 1."
                ),
                expected="Tách Section Break (Next Page) trước Chương 1",
                actual="Mở đầu và Chương 1 dùng chung 1 Section",
                location=LocationInfo(section_index=main_sec_idx),
                suggestion="Đặt con trỏ trước Chương 1 → Layout → Breaks → Next Page để tách Section riêng, sau đó tắt 'Link to Previous' ở Footer.",
                fixable=False,
            ))

        # 2. check front-matter sections before Chapter 1 use lowercase Roman numerals (i, ii, iii...)
        for f_sec in front_secs_before_main:
            # skip section 1 when it uses titlePg without normal-page numbering (cover-only edge case)
            f_has_page = f_sec["normal_has_page"] if (f_sec["index"] == 1 and cover_has_sec1 and f_sec["has_title_pg"]) else f_sec["has_any_page"]
            if not f_has_page:
                if f_sec["index"] > 1:
                    issues.append(IssueItem(
                        category="PAGE_MARGIN",
                        severity="WARNING",
                        code="PAGE_NUMBER_MISSING",
                        message=f"Phần {f_sec['index']} (Mở đầu trước Chương 1) chưa có trường đánh số trang (PAGE) trong Header/Footer.",
                        expected="Có đánh số trang La Mã (i, ii, iii...)",
                        actual="Chưa có trường PAGE",
                        location=LocationInfo(section_index=f_sec["index"]),
                        suggestion="Vào Insert → Page Number để chèn số trang La Mã thường (i, ii, iii...) cho phần mở đầu trước Chương 1.",
                        fixable=False,
                    ))
                continue
            if f_sec["pg_fmt"].lower() != "lowerroman":
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="WARNING",
                    code="PAGE_NUMBER_FRONT_MATTER_FORMAT_INVALID",
                    message=(
                        f"Phần {f_sec['index']} (Trước Chương 1) đang dùng định dạng số trang '{f_sec['pg_fmt']}' "
                        f"thay vì chữ số La Mã thường (i, ii, iii...)."
                    ),
                    expected="lowerRoman (i, ii, iii...)",
                    actual=f_sec["pg_fmt"],
                    location=LocationInfo(section_index=f_sec["index"]),
                    suggestion="Vào Insert → Page Number → Format Page Numbers: chọn định dạng i, ii, iii... cho phần mở đầu trước Chương 1.",
                    fixable=False,
                ))

        # 3. check main body section (starting at Chapter 1): has PAGE, decimal format, and starts at 1
        if not main_sec["has_any_page"]:
            issues.append(IssueItem(
                category="PAGE_MARGIN",
                severity="WARNING",
                code="PAGE_NUMBER_MISSING",
                message=f"Phần {main_sec['index']} (Từ Chương 1 trở đi) chưa có trường đánh số trang (PAGE) trong Header/Footer.",
                expected="Có đánh số trang Ả Rập (1, 2, 3...) từ Chương 1",
                actual="Chưa có trường PAGE",
                location=LocationInfo(section_index=main_sec["index"]),
                suggestion="Vào Insert → Page Number để đánh số trang (1, 2, 3...) cho phần nội dung chính từ Chương 1.",
                fixable=False,
            ))
        else:
            if main_sec["pg_fmt"].lower() != "decimal":
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="WARNING",
                    code="PAGE_NUMBER_FORMAT_INVALID",
                    message=f"Phần {main_sec['index']} (Nội dung chính) đang dùng định dạng số trang '{main_sec['pg_fmt']}' thay vì số Ả Rập (1, 2, 3...).",
                    expected="decimal (1, 2, 3...)",
                    actual=main_sec["pg_fmt"],
                    location=LocationInfo(section_index=main_sec["index"]),
                    suggestion="Vào Insert → Page Number → Format Page Numbers: chọn định dạng 1, 2, 3... cho phần nội dung chính.",
                    fixable=False,
                ))
            start_invalid = (
                (main_sec_idx > 1 and main_sec["pg_start"] != 1)
                or (main_sec_idx == 1 and main_sec["pg_start"] is not None and main_sec["pg_start"] != 1)
            )
            if start_invalid:
                actual_start = "Tiếp nối phần trước" if main_sec["pg_start"] is None else f"Bắt đầu từ {main_sec['pg_start']}"
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="WARNING",
                    code="PAGE_NUMBER_START_INVALID",
                    message=f"Phần {main_sec['index']} (Từ Chương 1) chưa đặt lại số trang bắt đầu từ 1 ({actual_start}).",
                    expected="Bắt đầu từ 1 (Start at: 1)",
                    actual=actual_start,
                    location=LocationInfo(section_index=main_sec["index"]),
                    suggestion="Vào Insert → Page Number → Format Page Numbers: chọn 'Start at: 1' ở Section bắt đầu Chương 1.",
                    fixable=False,
                ))

        # 4. check subsequent body sections after Chapter 1 keep decimal format
        for b_sec in sec_infos[main_sec_idx:]:
            if b_sec["has_any_page"] and b_sec["pg_fmt"].lower() != "decimal":
                issues.append(IssueItem(
                    category="PAGE_MARGIN",
                    severity="WARNING",
                    code="PAGE_NUMBER_FORMAT_INVALID",
                    message=f"Phần {b_sec['index']} (Nội dung chính) đang dùng định dạng số trang '{b_sec['pg_fmt']}' thay vì số Ả Rập (1, 2, 3...).",
                    expected="decimal (1, 2, 3...)",
                    actual=b_sec["pg_fmt"],
                    location=LocationInfo(section_index=b_sec["index"]),
                    suggestion="Vào Insert → Page Number → Format Page Numbers: chọn định dạng 1, 2, 3... cho phần nội dung chính.",
                    fixable=False,
                ))

        return issues

    @classmethod
    def inspect(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        doc_struct: Optional[DocumentStructure] = None,
    ) -> List[IssueItem]:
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

        issues.extend(cls._inspect_page_numbering(doc, config, doc_struct=doc_struct))
        return issues
