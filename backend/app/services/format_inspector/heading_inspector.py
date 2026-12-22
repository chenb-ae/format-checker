import re
from typing import List, Dict, Optional, Any
from docx import Document
from docx.oxml.ns import qn
from backend.app.schemas.rule_schema import InspectionRuleConfig, HeadingLevelRule
from backend.app.models.report_models import IssueItem, LocationInfo
from backend.app.services.docx_parser.structure_extractor import StructureExtractor, DocumentStructure
from backend.app.services.docx_parser.style_extractor import (
    get_effective_font_name,
    get_effective_font_size,
    get_effective_alignment,
    get_effective_bold,
    get_effective_italic,
    is_effectively_all_caps,
    get_visible_text,
    is_toc_or_index_entry,
    _iter_style_chain,
)

class HeadingInspector:
    """check heading hierarchy, style assignment, typography, and numbering sequence"""

    UNNUMBERED_SECTION_PATTERN = re.compile(
        r"^(LỜI\s+CẢM\s+ƠN|LỜI\s+CẢM\s+TẠ|ACKNOWLEDGEMENTS?|"
        r"LỜI\s+CAM\s+ĐOAN|DECLARATION|"
        r"TÓM\s+TẮT.*|ABSTRACT.*|"
        r"LỜI\s+MỞ\s+ĐẦU|LỜI\s+NÓI\s+ĐẦU|MỞ\s+ĐẦU|"
        r"MỤC\s+LỤC.*|TABLE\s+OF\s+CONTENTS.*|"
        r"DANH\s+MỤC.*|DANH\s+SÁCH.*|LIST\s+OF.*|"
        r"TÀI\s+LIỆU\s+THAM\s+KHẢO.*|TÀI\s+LIỆU\s+TRÍCH\s+DẪN.*|REFERENCES.*|BIBLIOGRAPHY.*|"
        r"PHỤ\s+LỤC.*|APPENDI(?:X|CES).*)\b",
        re.IGNORECASE
    )

    CHAPTER_PATTERN = re.compile(
        r"^((?i:CHƯƠNG|CHAPTER|PHẦN|PART))\s+(\d+|[IVXLCDM]+)(?=[\s:\.\-–—]|$)"
    )

    VALID_ROMAN_RE = re.compile(
        r"^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$"
    )

    SUBHEADING_PATTERN = re.compile(
        r"^((?:[IVXLCDM]+|\d+)(?:\.\d+)+)\b",
        re.IGNORECASE
    )

    ROMAN_VALUES = {'I': 1, 'V': 5, 'X': 10, 'L': 50, 'C': 100, 'D': 500, 'M': 1000}
    MANUAL_TOC_LINE_RE = re.compile(r"(?:\.{4,}\s*(?:[ivxlcdm]+|\d+)|\t\s*(?:[ivxlcdm]+|\d+))$", re.IGNORECASE)

    @staticmethod
    def _is_ooxml_bool_on(elm) -> bool:
        val = elm.get(qn("w:val"))
        return val is None or val.lower() not in ("0", "false", "off")

    @classmethod
    def _has_effective_page_break_before(cls, paragraph) -> bool:
        p_pr = paragraph._p.pPr
        if p_pr is not None:
            pbb = p_pr.find(qn("w:pageBreakBefore"))
            if pbb is not None:
                return cls._is_ooxml_bool_on(pbb)
        for style in _iter_style_chain(paragraph):
            s_elm = getattr(style, "_element", None)
            s_ppr = s_elm.find(qn("w:pPr")) if s_elm is not None else None
            if s_ppr is not None:
                s_pbb = s_ppr.find(qn("w:pageBreakBefore"))
                if s_pbb is not None:
                    return cls._is_ooxml_bool_on(s_pbb)
        return False

    @staticmethod
    def _elem_has_page_break(p_elm) -> bool:
        return any((br.get(qn("w:type")) or "").lower() == "page" for br in p_elm.iter(qn("w:br")))

    @staticmethod
    def _elem_has_new_page_sect_break(p_elm) -> bool:
        p_pr = p_elm.find(qn("w:pPr"))
        if p_pr is None:
            return False
        sect_pr = p_pr.find(qn("w:sectPr"))
        if sect_pr is None:
            return False
        s_type = sect_pr.find(qn("w:type"))
        val = (s_type.get(qn("w:val")) or "nextPage").lower() if s_type is not None else "nextPage"
        return val != "continuous"

    @classmethod
    def _count_preceding_empty_paragraphs(cls, p_elm) -> int:
        count = 0
        prev_el = p_elm.getprevious()
        while prev_el is not None and prev_el.tag == qn("w:p"):
            if get_visible_text(prev_el).strip():
                break
            if (
                cls._elem_has_page_break(prev_el)
                or prev_el.find(f".//{qn('w:sectPr')}") is not None
                or prev_el.find(f".//{qn('w:drawing')}") is not None
                or prev_el.find(f".//{qn('w:pict')}") is not None
            ):
                break
            count += 1
            prev_el = prev_el.getprevious()
        return count

    @classmethod
    def _has_explicit_break_before(cls, p_elm) -> bool:
        if cls._elem_has_page_break(p_elm):
            return True
        prev_el = p_elm.getprevious()
        while prev_el is not None and prev_el.tag == qn("w:p"):
            if cls._elem_has_page_break(prev_el) or cls._elem_has_new_page_sect_break(prev_el):
                return True
            if get_visible_text(prev_el).strip():
                break
            prev_el = prev_el.getprevious()
        return False

    @classmethod
    def _inspect_chapter_page_breaks(
        cls,
        structure: DocumentStructure,
        paragraphs: list,
        require_chapter_new_page: bool = False,
    ) -> List[IssueItem]:
        """detect manual Enter spacing before Heading 1 and optional missing chapter page breaks"""
        issues: List[IssueItem] = []
        h1_items = [
            {"paragraph_index": h.paragraph_index, "text": h.text}
            for h in structure.all_headings
            if h.level == 1
        ]
        for u in structure.unassigned_headings:
            if u.get("derived_level") == 1:
                h1_items.append({"paragraph_index": u["paragraph_index"], "text": u["text"]})
        h1_items.sort(key=lambda x: x["paragraph_index"])

        for idx_in_list, item in enumerate(h1_items):
            if idx_in_list == 0:
                continue
            p_idx = item["paragraph_index"]
            if p_idx < 1 or p_idx > len(paragraphs):
                continue
            p = paragraphs[p_idx - 1]
            snippet = item["text"][:80]

            empty_before = cls._count_preceding_empty_paragraphs(p._p)
            if empty_before >= 3:
                issues.append(IssueItem(
                    category="HEADING",
                    severity="WARNING",
                    code="HEADING_MANUAL_PAGE_BREAK_SPACES",
                    message=(
                        f"Đề mục cấp 1 '{snippet[:50]}' đang bị đẩy xuống bằng {empty_before} dòng trống (Enter liên tiếp) "
                        f"thay vì dùng ngắt trang chuẩn."
                    ),
                    expected="Ngắt trang bằng Page Break (Ctrl+Enter) hoặc Page break before",
                    actual=f"{empty_before} dòng trống liên tiếp trước đề mục",
                    location=LocationInfo(paragraph_index=p_idx, snippet=snippet),
                    suggestion="Xóa các dòng trống thừa và dùng Insert → Page Break hoặc bật 'Page break before' trong Style Heading 1.",
                    fixable=False,
                ))
                continue

            if require_chapter_new_page:
                has_break = cls._has_effective_page_break_before(p) or cls._has_explicit_break_before(p._p)
                if not has_break:
                    issues.append(IssueItem(
                        category="HEADING",
                        severity="WARNING",
                        code="HEADING_CHAPTER_NEW_PAGE_MISSING",
                        message=(
                            f"Đề mục cấp 1 '{snippet[:50]}' chưa có ngắt trang cố định đầu chương "
                            f"(Page break before / Page Break / Section Break)."
                        ),
                        expected="Bắt đầu trang mới bằng Page break before hoặc Page Break",
                        actual="Không có ngắt trang cố định",
                        location=LocationInfo(paragraph_index=p_idx, snippet=snippet),
                        suggestion="Bật 'Page break before' trong Style Heading 1 (hoặc dùng Insert → Page Break trước tên chương).",
                        fixable=True,
                    ))

        return issues

    @classmethod
    def _inspect_toc(cls, structure: DocumentStructure, paragraphs: list) -> List[IssueItem]:
        """detect manually typed TOC or missing automatic TOC on long theses"""
        if structure.toc_found:
            return []

        issues: List[IssueItem] = []
        toc_idx = structure.toc_paragraph_index
        if toc_idx is not None and 1 <= toc_idx <= len(paragraphs):
            toc_snippet = get_visible_text(paragraphs[toc_idx - 1]._p).strip()[:80]
            manual_lines = 0
            scanned = 0
            for j in range(toc_idx, min(len(paragraphs), toc_idx + 60)):
                txt = get_visible_text(paragraphs[j]._p).strip()
                if not txt:
                    continue
                scanned += 1
                if cls.MANUAL_TOC_LINE_RE.search(txt):
                    manual_lines += 1
                elif (
                    cls.CHAPTER_PATTERN.match(txt)
                    or cls.UNNUMBERED_SECTION_PATTERN.match(txt)
                ):
                    break
                if scanned >= 40:
                    break
            if manual_lines >= 1:
                issues.append(IssueItem(
                    category="HEADING",
                    severity="WARNING",
                    code="TOC_MANUAL_DETECTED",
                    message="Phát hiện Mục lục được gõ thủ công bằng dấu chấm/tab thay vì dùng Mục lục tự động của Word.",
                    expected="Mục lục tự động (Table of Contents)",
                    actual=f"Mục lục gõ tay ({manual_lines} dòng)",
                    location=LocationInfo(paragraph_index=toc_idx, snippet=toc_snippet),
                    suggestion="Xóa mục lục gõ tay và vào References → Table of Contents để tạo Mục lục tự động từ các Heading.",
                    fixable=False,
                ))
                return issues

        h1_count = (
            sum(1 for h in structure.all_headings if h.level == 1)
            + sum(1 for u in structure.unassigned_headings if u.get("derived_level") == 1)
        )
        if h1_count >= 3 and structure.total_paragraphs_count >= 40:
            issues.append(IssueItem(
                category="HEADING",
                severity="WARNING",
                code="TOC_MISSING",
                message="Tài liệu dài có nhiều chương nhưng chưa có Mục lục tự động (Table of Contents).",
                expected="Có Mục lục tự động (Table of Contents)",
                actual="Không tìm thấy Mục lục tự động",
                suggestion="Vào References → Table of Contents để chèn Mục lục tự động sau trang bìa/lời cảm ơn.",
                fixable=False,
            ))

        return issues

    @classmethod
    def _roman_to_int(cls, s: str, max_val: int = 50) -> Optional[int]:
        s = s.strip().upper()
        if not s or not cls.VALID_ROMAN_RE.match(s):
            return None
        total = 0
        prev = 0
        for c in reversed(s):
            val = cls.ROMAN_VALUES[c]
            if val < prev:
                total -= val
            else:
                total += val
                prev = val
        return total if 1 <= total <= max_val else None

    @staticmethod
    def _format_missing_sequence(label_fn, start: int, end: int, limit: int = 10) -> List[str]:
        """format up to `limit` missing items and append overflow summary"""
        total = max(0, end - start)
        items = [label_fn(i) for i in range(start, min(end, start + limit))]
        if total > limit:
            items.append(f"... (+{total - limit})")
        return items

    @classmethod
    def _int_to_roman(cls, n: int) -> str:
        val_map = [
            (1000, 'M'), (900, 'CM'), (500, 'D'), (400, 'CD'),
            (100, 'C'), (90, 'XC'), (50, 'L'), (40, 'XL'),
            (10, 'X'), (9, 'IX'), (5, 'V'), (4, 'IV'), (1, 'I')
        ]
        res = []
        for val, sym in val_map:
            while n >= val:
                res.append(sym)
                n -= val
        return ''.join(res)

    @classmethod
    def _inspect_heading_sequences(cls, structure: DocumentStructure, doc: Document) -> List[IssueItem]:
        """check skipped or duplicate chapter and subheading numbers"""
        issues: List[IssueItem] = []

        combined_headings: List[Dict[str, Any]] = []
        for h in structure.all_headings:
            combined_headings.append({
                "level": h.level,
                "text": h.text,
                "paragraph_index": h.paragraph_index,
                "section_index": h.section_index
            })
        for u in structure.unassigned_headings:
            combined_headings.append({
                "level": u["derived_level"],
                "text": u["text"],
                "paragraph_index": u["paragraph_index"],
                "section_index": u.get("section_index", 1)
            })
        combined_headings.sort(key=lambda x: x["paragraph_index"])

        seen_chapters: Dict[int, int] = {}
        prev_chapter: Optional[int] = None
        prev_chapter_kw: str = "Chương"
        is_chapter_roman: bool = False

        # subheadings keyed by parent_prefix so section breaks (e.g. landscape tables) do not reset sequence
        seen_subheadings: Dict[str, Dict[int, int]] = {}
        prev_subheading: Dict[str, Optional[int]] = {}

        for item in combined_headings:
            text_strip = item["text"].strip()
            p_idx = item["paragraph_index"]
            sec_idx = item.get("section_index", 1)

            # skip unnumbered sections from numbering checks
            if cls.UNNUMBERED_SECTION_PATTERN.match(text_strip):
                continue

            # chapter / level 1 headings
            m_ch = cls.CHAPTER_PATTERN.match(text_strip)
            if m_ch:
                pure_suffix = text_strip[m_ch.end():].lstrip(" :.-–—").strip()
                if cls.UNNUMBERED_SECTION_PATTERN.match(pure_suffix):
                    issues.append(IssueItem(
                        category="HEADING",
                        severity="WARNING",
                        code="HEADING_UNNUMBERED_SECTION_HAS_PREFIX",
                        message=(
                            f"Mục '{text_strip}' là mục học thuật độc lập, theo quy chuẩn không được gắn tiền tố Chương/Chapter. "
                            f"Cần bỏ tiền tố và đặt tên là '{pure_suffix}'."
                        ),
                        expected=pure_suffix,
                        actual=text_strip,
                        location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                        suggestion=f"Bỏ tiền tố Chương/Chapter, chuyển thành tiêu đề độc lập '{pure_suffix}'.",
                        fixable=True
                    ))
                    continue

                kw = m_ch.group(1).title()
                val_str = m_ch.group(2)
                if val_str.isdigit():
                    ch_num = int(val_str)
                    is_roman = False
                else:
                    ch_num = cls._roman_to_int(val_str)
                    is_roman = True

                if ch_num is not None:
                    if ch_num in seen_chapters:
                        orig_p_idx = seen_chapters[ch_num]
                        issues.append(IssueItem(
                            category="HEADING",
                            severity="ERROR",
                            code="HEADING_NUMBERING_DUPLICATE",
                            message=f"Trùng lặp số thứ tự chương '{kw} {val_str}' (đã xuất hiện tại đoạn {orig_p_idx}).",
                            expected=f"Số thứ tự duy nhất cho {kw} {val_str}",
                            actual=f"{kw} {val_str} (bị trùng)",
                            location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                            suggestion="Đánh số thứ tự các chương tăng dần hoặc kiểm tra phân cấp chương.",
                            fixable=False
                        ))
                    else:
                        if prev_chapter is not None:
                            if ch_num > prev_chapter + 1:
                                missing = cls._format_missing_sequence(
                                    lambda i: f"{kw} {cls._int_to_roman(i) if is_roman else i}",
                                    prev_chapter + 1,
                                    ch_num,
                                )
                                issues.append(IssueItem(
                                    category="HEADING",
                                    severity="ERROR",
                                    code="HEADING_NUMBERING_SKIPPED",
                                    message=(
                                        f"Nhảy số thứ tự chương: từ {prev_chapter_kw} "
                                        f"{cls._int_to_roman(prev_chapter) if is_chapter_roman else prev_chapter} "
                                        f"đến {kw} {val_str}. Bị thiếu: {', '.join(missing)}."
                                    ),
                                    expected=f"{kw} {cls._int_to_roman(prev_chapter + 1) if is_roman else prev_chapter + 1}",
                                    actual=f"{kw} {val_str}",
                                    location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                                    suggestion=f"Đảm bảo các chương được đánh số liên tục không ngắt quãng ({', '.join(missing)}).",
                                    fixable=False
                                ))
                            elif ch_num < prev_chapter:
                                issues.append(IssueItem(
                                    category="HEADING",
                                    severity="WARNING",
                                    code="HEADING_NUMBERING_OUT_OF_ORDER",
                                    message=f"Số thứ tự chương không theo thứ tự tăng dần: {kw} {val_str} nằm sau {prev_chapter_kw} {prev_chapter}.",
                                    expected=f"Thứ tự chương liên tục sau {prev_chapter}",
                                    actual=f"{kw} {val_str}",
                                    location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                                    suggestion="Sắp xếp hoặc đánh số lại các chương theo thứ tự tăng dần.",
                                    fixable=False
                                ))
                        elif ch_num > 1:
                            missing_ch = cls._format_missing_sequence(
                                lambda i: f"{kw} {cls._int_to_roman(i) if is_roman else i}",
                                1,
                                ch_num,
                            )
                            first_ch = f"{kw} {'I' if is_roman else '1'}"
                            issues.append(IssueItem(
                                category="HEADING",
                                severity="ERROR",
                                code="HEADING_NUMBERING_SKIPPED",
                                message=f"Số thứ tự chương bắt đầu bằng {kw} {val_str} thay vì {first_ch}. Bị thiếu: {', '.join(missing_ch)}.",
                                expected=first_ch,
                                actual=f"{kw} {val_str}",
                                location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                                suggestion=f"Bắt đầu chương đầu tiên bằng {first_ch}.",
                                fixable=False
                            ))

                        seen_chapters[ch_num] = p_idx
                        prev_chapter = ch_num
                        prev_chapter_kw = kw
                        is_chapter_roman = is_roman
                continue

            # section-scoped subheadings (1.1, 1.1.1, I.1)
            m_sec = cls.SUBHEADING_PATTERN.match(text_strip)
            if m_sec:
                full_num = m_sec.group(1)
                parts = full_num.split(".")
                if parts[-1].isdigit():
                    sec_idx_num = int(parts[-1])
                    parent_prefix = ".".join(parts[:-1])
                    scope_key = parent_prefix

                    if scope_key not in seen_subheadings:
                        seen_subheadings[scope_key] = {}
                        prev_subheading[scope_key] = None

                    if sec_idx_num in seen_subheadings[scope_key]:
                        orig_p_idx = seen_subheadings[scope_key][sec_idx_num]
                        issues.append(IssueItem(
                            category="HEADING",
                            severity="ERROR",
                            code="HEADING_NUMBERING_DUPLICATE",
                            message=(
                                f"Trùng lặp số thứ tự đề mục '{full_num}' trong mục {parent_prefix} "
                                f"(đã xuất hiện tại đoạn {orig_p_idx})."
                            ),
                            expected=f"Số thứ tự duy nhất cho {full_num}",
                            actual=f"{full_num} (bị trùng)",
                            location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                            suggestion=f"Đánh số lại đề mục {full_num} liên tục.",
                            fixable=False
                        ))
                    else:
                        prev_val = prev_subheading[scope_key]
                        if prev_val is not None:
                            if sec_idx_num > prev_val + 1:
                                missing = cls._format_missing_sequence(
                                    lambda i: f"{parent_prefix}.{i}",
                                    prev_val + 1,
                                    sec_idx_num,
                                )
                                issues.append(IssueItem(
                                    category="HEADING",
                                    severity="ERROR",
                                    code="HEADING_NUMBERING_SKIPPED",
                                    message=(
                                        f"Nhảy số thứ tự đề mục trong mục {parent_prefix}: "
                                        f"từ {parent_prefix}.{prev_val} đến {full_num}. Bị thiếu: {', '.join(missing)}."
                                    ),
                                    expected=f"{parent_prefix}.{prev_val + 1}",
                                    actual=full_num,
                                    location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                                    suggestion=f"Đảm bảo các mục con được đánh số liên tục ({', '.join(missing)}).",
                                    fixable=False
                                ))
                            elif sec_idx_num < prev_val:
                                issues.append(IssueItem(
                                    category="HEADING",
                                    severity="WARNING",
                                    code="HEADING_NUMBERING_OUT_OF_ORDER",
                                    message=(
                                        f"Số thứ tự đề mục không theo thứ tự tăng dần trong mục {parent_prefix}: "
                                        f"{full_num} nằm sau {parent_prefix}.{prev_val}."
                                    ),
                                    expected=f"Thứ tự liên tục sau {parent_prefix}.{prev_val}",
                                    actual=full_num,
                                    location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                                    suggestion=f"Sắp xếp hoặc đánh số lại các đề mục trong mục {parent_prefix}.",
                                    fixable=False
                                ))
                        elif sec_idx_num > 1:
                            missing_subs = cls._format_missing_sequence(
                                lambda i: f"{parent_prefix}.{i}",
                                1,
                                sec_idx_num,
                            )
                            issues.append(IssueItem(
                                category="HEADING",
                                severity="ERROR",
                                code="HEADING_NUMBERING_SKIPPED",
                                message=(
                                    f"Số thứ tự đề mục trong mục {parent_prefix} bắt đầu bằng {full_num} "
                                    f"thay vì {parent_prefix}.1. Bị thiếu: {', '.join(missing_subs)}."
                                ),
                                expected=f"{parent_prefix}.1",
                                actual=full_num,
                                location=LocationInfo(paragraph_index=p_idx, snippet=text_strip[:80]),
                                suggestion=f"Bắt đầu đề mục đầu tiên trong mục {parent_prefix} bằng {parent_prefix}.1.",
                                fixable=False
                            ))

                        seen_subheadings[scope_key][sec_idx_num] = p_idx
                        prev_subheading[scope_key] = sec_idx_num

        return issues

    @classmethod
    def inspect(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        doc_struct: Optional[DocumentStructure] = None
    ) -> List[IssueItem]:
        issues: List[IssueItem] = []

        # extract document structure when not supplied by orchestrator
        max_levels = max((h.level + 1 for h in config.headings), default=len(config.headings))
        if doc_struct is not None:
            structure = doc_struct
        else:
            body_font_size = config.body_text.font_size_pt
            structure = StructureExtractor.extract_structure(
                doc,
                body_font_size=body_font_size,
                max_heading_levels=max_levels
            )

        paragraphs = doc.paragraphs

        # flag missing outline when > 50 paragraphs have zero headings
        if structure.total_paragraphs_count > 50 and len(structure.all_headings) == 0:
            cover_set = set(structure.cover_page_paragraphs)
            anchor_idx = 1
            snippet = ""
            for idx_p, p_item in enumerate(paragraphs, start=1):
                vis = get_visible_text(p_item._p).strip()
                if not vis or idx_p in cover_set or is_toc_or_index_entry(p_item, vis):
                    continue
                anchor_idx = idx_p
                snippet = vis[:80]
                break
            if not snippet and paragraphs:
                snippet = get_visible_text(paragraphs[0]._p).strip()[:80]
            issues.append(IssueItem(
                category="HEADING",
                severity="ERROR",
                code="MISSING_DOCUMENT_OUTLINE",
                message=(
                    f"Tài liệu có {structure.total_paragraphs_count} đoạn văn nhưng hoàn toàn không sử dụng "
                    f"các kiểu tiêu đề chuẩn (Heading 1-{max_levels}). "
                    f"Điều này khiến tài liệu không thể tạo Mục lục tự động và không có cấu trúc phân cấp."
                ),
                expected="Sử dụng Styles (Heading 1, Heading 2, Heading 3) cho các tiêu đề",
                actual="Không có đoạn văn nào dùng Heading (tất cả là Normal hoặc chữ thường)",
                location=LocationInfo(paragraph_index=anchor_idx, snippet=snippet),
                suggestion="Vào Home → Styles: gán Heading 1 cho tên chương, Heading 2 cho mục 1.1, Heading 3 cho mục 1.1.1 để tạo dàn ý chuẩn.",
                fixable=False
            ))

        # headings not using Word heading styles
        for item in structure.unassigned_headings:
            needs_confirm = bool(item.get("requires_confirmation", False))
            conf = item.get("confidence") or ("LOW" if needs_confirm else "HIGH")
            if needs_confirm:
                issues.append(IssueItem(
                    category="HEADING",
                    severity="WARNING",
                    code="HEADING_STYLE_NOT_ASSIGNED",
                    message=(
                        f"Đoạn văn '{item['text'][:60]}' có hình thức giống tiêu đề Cấp {item['derived_level']} "
                        f"(suy đoán thị giác, không có số thứ tự) nhưng đang dùng '{item['actual_style']}'. "
                        f"Cần kiểm tra thủ công trước khi gán '{item['expected_style']}'."
                    ),
                    expected=f"Style '{item['expected_style']}' (cần xác nhận)",
                    actual=f"Style '{item['actual_style']}'",
                    location=LocationInfo(
                        paragraph_index=item["paragraph_index"],
                        snippet=item["text"][:80]
                    ),
                    suggestion=f"Kiểm tra lại xem đây có phải đề mục hay chỉ là đoạn nhấn mạnh; nếu đúng, vào Home → Styles và chọn '{item['expected_style']}'.",
                    fixable=False,
                    confidence=conf,
                    requires_confirmation=True
                ))
            else:
                issues.append(IssueItem(
                    category="HEADING",
                    severity="ERROR",
                    code="HEADING_STYLE_NOT_ASSIGNED",
                    message=(
                        f"Đoạn văn '{item['text'][:60]}' khớp với mẫu tiêu đề Cấp {item['derived_level']} "
                        f"nhưng đang sử dụng Style '{item['actual_style']}'. "
                        f"Cần gán Style '{item['expected_style']}' để tạo Mục lục tự động."
                    ),
                    expected=f"Style '{item['expected_style']}'",
                    actual=f"Style '{item['actual_style']}'",
                    location=LocationInfo(
                        paragraph_index=item["paragraph_index"],
                        snippet=item["text"][:80]
                    ),
                    suggestion=f"Vào Home → Styles: chọn đoạn văn này và gán '{item['expected_style']}'.",
                    fixable=True,
                    confidence=conf,
                    requires_confirmation=False
                ))

        # adjacent heading issues from tier 3 state machine
        for adj in structure.adjacent_heading_issues:
            issue_type = adj.get("type")
            p_idx = adj["paragraph_index"]
            text_snippet = adj["text"][:80]

            if issue_type == "SKIPPED_LEVEL":
                issues.append(IssueItem(
                    category="HEADING",
                    severity="WARNING",
                    code="HEADING_HIERARCHY_SKIPPED_LEVEL",
                    message=(
                        f"Phân cấp tiêu đề bị nhảy cấp: từ Cấp {adj['parent_level']} ('{adj.get('prev_snippet', '')}') "
                        f"nhảy trực tiếp lên Cấp {adj['current_level']} ('{text_snippet[:50]}')."
                    ),
                    expected=f"Cấp nối tiếp (Cấp {adj['parent_level'] + 1})",
                    actual=f"Cấp {adj['current_level']}",
                    location=LocationInfo(paragraph_index=p_idx, snippet=text_snippet),
                    suggestion=f"Điều chỉnh cấp đề mục để nối tiếp sau Cấp {adj['parent_level'] + 1}.",
                    fixable=False
                ))
            elif issue_type == "EMPTY_SECTION":
                next_snippet = adj.get("next_snippet", "")
                issues.append(IssueItem(
                    category="HEADING",
                    severity="WARNING",
                    code="HEADING_EMPTY_SECTION",
                    message=(
                        f"Đề mục liền kề không có nội dung: Cấp {adj['parent_level']} ('{text_snippet[:50]}') "
                        f"chưa có đoạn văn nội dung nào thì đã sang đề mục Cấp {adj['current_level']} ('{next_snippet[:50]}')."
                    ),
                    expected=f"Nội dung thân bài bên dưới Cấp {adj['parent_level']}",
                    actual=f"Chưa có nội dung trước đề mục Cấp {adj['current_level']}",
                    location=LocationInfo(paragraph_index=p_idx, snippet=text_snippet),
                    suggestion=f"Thêm nội dung thân bài cho đề mục Cấp {adj['parent_level']} này trước khi chuyển sang đề mục kế tiếp.",
                    fixable=False
                ))
            elif issue_type == "AMBIGUOUS_HIERARCHY":
                issues.append(IssueItem(
                    category="HEADING",
                    severity="ERROR",
                    code="HEADING_AMBIGUOUS_HIERARCHY",
                    message=(
                        f"Hai tiêu đề liền kề có cùng định dạng hình thức nhưng không có số thứ tự phân cấp rõ ràng "
                        f"('{adj.get('prev_snippet', '')}' và '{text_snippet[:50]}')."
                    ),
                    expected="Đánh số phân cấp rõ ràng hoặc định dạng phân biệt",
                    actual="Cùng định dạng thị giác không có số phân cấp",
                    location=LocationInfo(paragraph_index=p_idx, snippet=text_snippet),
                    suggestion="Đánh số thứ tự cho các đề mục hoặc vào Home → Styles để gán cấp tương ứng.",
                    fixable=False
                ))
            elif issue_type == "MAX_LEVEL_EXCEEDED":
                issues.append(IssueItem(
                    category="HEADING",
                    severity="WARNING",
                    code="HEADING_MAX_LEVEL_EXCEEDED",
                    message=(
                        f"Phát hiện đề mục Cấp {adj['level']} ('{text_snippet[:50]}'), "
                        f"trong khi quy chuẩn hiện tại quy định tối đa {max_levels} cấp đề mục."
                    ),
                    expected=f"Tối đa {max_levels} cấp đề mục",
                    actual=f"Cấp {adj['level']}",
                    location=LocationInfo(paragraph_index=p_idx, snippet=text_snippet),
                    suggestion=f"Hạ bậc hoặc gom nhóm đề mục để không vượt quá {max_levels} cấp quy định.",
                    fixable=False
                ))

        # non-adjacent skipped hierarchy levels (e.g. Heading 1 -> body -> Heading 3)
        reported_skipped_p = {
            adj["paragraph_index"]
            for adj in structure.adjacent_heading_issues
            if adj.get("type") == "SKIPPED_LEVEL"
        }
        for viol in structure.hierarchy_violations:
            if viol.get("type") != "SKIPPED_LEVEL":
                continue
            p_idx = viol["paragraph_index"]
            if p_idx in reported_skipped_p:
                continue
            text_snippet = viol["text"][:80]
            issues.append(IssueItem(
                category="HEADING",
                severity="WARNING",
                code="HEADING_HIERARCHY_SKIPPED_LEVEL",
                message=(
                    f"Phân cấp tiêu đề bị nhảy cấp: từ Cấp {viol['parent_level']} "
                    f"nhảy trực tiếp lên Cấp {viol['current_level']} ('{text_snippet[:50]}')."
                ),
                expected=f"Cấp nối tiếp (Cấp {viol['parent_level'] + 1})",
                actual=f"Cấp {viol['current_level']}",
                location=LocationInfo(paragraph_index=p_idx, snippet=text_snippet),
                suggestion=f"Điều chỉnh cấp đề mục để nối tiếp sau Cấp {viol['parent_level'] + 1}.",
                fixable=False
            ))

        # formatting checks on styled headings
        heading_rules_map: Dict[int, HeadingLevelRule] = {}
        for h in config.headings:
            # map rule level (0 = Chapter) to Word Heading level (1 = Heading 1)
            word_level = h.level + 1
            heading_rules_map[word_level] = h

        for node in structure.all_headings:
            rule = heading_rules_map.get(node.level)
            if not rule:
                continue

            p = paragraphs[node.paragraph_index - 1]
            text_strip = node.text
            snippet = text_strip[:60]

            # uppercase (honoring <w:caps/>)
            if rule.uppercase:
                if not is_effectively_all_caps(p, doc):
                    issues.append(IssueItem(
                        category="HEADING",
                        severity="ERROR",
                        code="HEADING_CASE_INVALID",
                        message=f"Tiêu đề {node.style_name} '{snippet}' phải được viết hoa toàn bộ.",
                        expected="UPPERCASE",
                        actual=text_strip,
                        location=LocationInfo(paragraph_index=node.paragraph_index, snippet=snippet),
                        suggestion=f"Vào Home → Font: bật All Caps hoặc chuyển chữ thành in hoa (hoặc áp dụng lại Style {node.style_name} sau khi chuẩn hóa Styles).",
                        fixable=True
                    ))

            # alignment
            actual_align = get_effective_alignment(p)
            expected_align = rule.alignment.upper()
            align_mismatch = (
                (expected_align == "CENTER" and actual_align != "CENTER")
                or (expected_align == "LEFT" and actual_align not in ("LEFT", "JUSTIFY"))
                or (expected_align == "RIGHT" and actual_align != "RIGHT")
            )
            if align_mismatch:
                issues.append(IssueItem(
                    category="HEADING",
                    severity="ERROR",
                    code="HEADING_ALIGNMENT_INVALID",
                    message=f"Tiêu đề {node.style_name} '{snippet}' căn lề '{actual_align}', không đúng quy định '{expected_align}'.",
                    expected=expected_align,
                    actual=actual_align,
                    location=LocationInfo(paragraph_index=node.paragraph_index, snippet=snippet),
                    suggestion=f"Vào Home → Paragraph → Alignment: chọn {expected_align} (hoặc áp dụng lại Style {node.style_name} sau khi chuẩn hóa Styles).",
                    fixable=True
                ))

            # bold / italic
            if rule.bold and not get_effective_bold(p, doc):
                issues.append(IssueItem(
                    category="HEADING",
                    severity="ERROR",
                    code="HEADING_BOLD_INVALID",
                    message=f"Tiêu đề {node.style_name} '{snippet}' chưa được in đậm theo quy định.",
                    expected="Bold",
                    actual="Không in đậm",
                    location=LocationInfo(paragraph_index=node.paragraph_index, snippet=snippet),
                    suggestion=f"Vào Home → Font: bật Bold (hoặc áp dụng lại Style {node.style_name} sau khi chuẩn hóa Styles).",
                    fixable=True
                ))
            if rule.italic and not get_effective_italic(p, doc):
                issues.append(IssueItem(
                    category="HEADING",
                    severity="WARNING",
                    code="HEADING_ITALIC_INVALID",
                    message=f"Tiêu đề {node.style_name} '{snippet}' cần được in nghiêng theo quy định.",
                    expected="Italic",
                    actual="Không in nghiêng",
                    location=LocationInfo(paragraph_index=node.paragraph_index, snippet=snippet),
                    suggestion=f"Vào Home → Font: bật Italic (hoặc áp dụng lại Style {node.style_name} sau khi chuẩn hóa Styles).",
                    fixable=True
                ))

            # font family and size
            reported_h_font = False
            reported_h_size = False
            for run in p.runs:
                r_text = run.text.strip()
                if not r_text:
                    continue
                if not reported_h_font:
                    font_name = get_effective_font_name(run, p, doc)
                    allowed_h_fonts_lower = {f.lower() for f in rule.font_family}
                    if font_name.lower() not in allowed_h_fonts_lower:
                        issues.append(IssueItem(
                            category="HEADING",
                            severity="ERROR",
                            code="HEADING_FONT_INVALID",
                            message=f"Tiêu đề {node.style_name} dùng phông '{font_name}', không đúng quy định ({', '.join(rule.font_family)}).",
                            expected=", ".join(rule.font_family),
                            actual=font_name,
                            location=LocationInfo(paragraph_index=node.paragraph_index, snippet=snippet),
                            suggestion=f"Vào Home → Font: chọn {rule.font_family[0]} (hoặc áp dụng lại Style {node.style_name} sau khi chuẩn hóa Styles).",
                            fixable=True
                        ))
                        reported_h_font = True

                if not reported_h_size:
                    font_size = get_effective_font_size(run, p, doc)
                    if abs(font_size - rule.font_size_pt) > 0.5:
                        issues.append(IssueItem(
                            category="HEADING",
                            severity="ERROR",
                            code="HEADING_SIZE_INVALID",
                            message=f"Cỡ chữ tiêu đề {node.style_name} là {font_size}pt, không đúng quy định {rule.font_size_pt}pt.",
                            expected=f"{rule.font_size_pt} pt",
                            actual=f"{font_size} pt",
                            location=LocationInfo(paragraph_index=node.paragraph_index, snippet=snippet),
                            suggestion=f"Vào Home → Font → Font Size: đặt {rule.font_size_pt} pt (hoặc áp dụng lại Style {node.style_name} sau khi chuẩn hóa Styles).",
                            fixable=True
                        ))
                        reported_h_size = True

                if reported_h_font and reported_h_size:
                    break

        # numbering sequence continuity and duplicates
        issues.extend(cls._inspect_heading_sequences(structure, doc))

        # chapter page breaks and automatic TOC checks
        issues.extend(cls._inspect_chapter_page_breaks(structure, paragraphs, require_chapter_new_page=config.require_chapter_new_page))
        issues.extend(cls._inspect_toc(structure, paragraphs))

        return issues
