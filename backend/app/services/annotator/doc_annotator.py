from typing import List, Dict, Tuple, Optional, Set

from docx import Document
from docx.enum.text import WD_COLOR_INDEX

from backend.app.models.report_models import InspectionReport, IssueItem
from backend.app.services.docx_parser.structure_extractor import StructureExtractor, DocumentStructure
from backend.app.services.docx_parser.style_extractor import get_visible_text, is_toc_or_index_entry
from backend.app.services.word_terms import localize_word_terms, normalize_word_term_lang

# issue codes whose actual field carries free user text or font names that must not be localized
_RAW_ACTUAL_CODES = frozenset({
    "HEADING_CASE_INVALID",
    "HEADING_UNNUMBERED_SECTION_HAS_PREFIX",
    "TYPOGRAPHY_FONT_INVALID",
    "HEADING_FONT_INVALID",
})


CATEGORY_VN = {
    "PAGE_MARGIN": "Lề trang",
    "TYPOGRAPHY": "Phông & Khổ chữ",
    "HEADING": "Đề mục / Styles",
    "CAPTION": "Bảng & Hình",
    "CITATION": "Trích dẫn",
}


class DocAnnotator:
    """attach Word comments and run highlights without editing original text or paragraph indices"""

    @staticmethod
    def _ensure_anchor_runs(p) -> list:
        """return direct <w:r> runs for comment anchoring without mutating visible text"""
        direct_text_runs = [r for r in p.runs if r._r.getparent() is p._p and r.text]
        if direct_text_runs:
            return direct_text_runs
        direct_any_runs = [r for r in p.runs if r._r.getparent() is p._p]
        if direct_any_runs:
            return direct_any_runs
        # insert an empty run so commentRangeStart/End anchor cleanly without altering visible text
        return [p.add_run("")]

    @staticmethod
    def _format_comment_block(issues: List[IssueItem], word_term_lang: str = "vi") -> str:
        term_lang = normalize_word_term_lang(word_term_lang)
        lines: List[str] = []
        multi = len(issues) > 1
        for i, iss in enumerate(issues, start=1):
            icon = "❌ Lỗi" if iss.severity == "ERROR" else "⚠️ Cảnh báo"
            if iss.category == "HEADING":
                cat_label = "Đề mục / Kiểu" if term_lang == "vi" else "Đề mục / Styles"
            else:
                cat_label = CATEGORY_VN.get(iss.category, iss.category)
            prefix = f"{i}. " if multi else ""
            msg = localize_word_terms(iss.message, term_lang)
            block = f"{prefix}[{icon} • {cat_label}] {msg}"
            if iss.expected is not None or iss.actual is not None:
                exp_raw = str(iss.expected) if iss.expected not in (None, "") else ""
                act_raw = str(iss.actual) if iss.actual not in (None, "") else ""
                exp = localize_word_terms(exp_raw, term_lang) if exp_raw else "—"
                if not act_raw:
                    act = "—"
                elif iss.code in _RAW_ACTUAL_CODES:
                    act = act_raw
                else:
                    act = localize_word_terms(act_raw, term_lang)
                block += f"\n   • Quy định: {exp} | Thực tế: {act}"
            if iss.suggestion:
                sug = localize_word_terms(iss.suggestion, term_lang)
                block += f"\n   • Gợi ý: {sug}"
            lines.append(block)
        return "\n".join(lines)

    @staticmethod
    def _find_first_table_paragraph(table):
        fallback_p = None
        for row in table.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    if fallback_p is None:
                        fallback_p = p
                    if get_visible_text(p._p).strip():
                        return p
        return fallback_p

    @classmethod
    def annotate_loaded_document(
        cls,
        doc: Document,
        report: InspectionReport,
        exclude_categories: Optional[Set[str]] = None,
        doc_struct: Optional[DocumentStructure] = None,
        word_term_lang: str = "vi",
    ) -> Document:
        issues = report.issues or []
        if exclude_categories:
            issues = [iss for iss in issues if iss.category not in exclude_categories]

        paragraphs = doc.paragraphs
        if not issues or not paragraphs:
            return doc

        if not hasattr(doc, "add_comment"):
            raise RuntimeError(
                "Tính năng gắn nhận xét Word (Comments) yêu cầu python-docx>=1.2.0."
            )

        if doc_struct is not None:
            para_sec_map = doc_struct.paragraph_section_map
            cover_set = set(doc_struct.cover_page_paragraphs)
        else:
            para_sec_map, cover_list = StructureExtractor.detect_sections_and_cover(doc)
            cover_set = set(cover_list)

        # map section_index -> first safe non-cover/non-TOC paragraph (falling back to non-empty)
        section_anchor_p: Dict[int, int] = {}
        section_fallback_p: Dict[int, int] = {}
        first_body_idx: Optional[int] = None
        last_body_idx: Optional[int] = None
        first_non_empty_idx: int = 1
        last_non_empty_idx: int = 1
        found_first = False
        for idx, p in enumerate(paragraphs, start=1):
            vis_txt = get_visible_text(p._p).strip()
            if not vis_txt:
                continue
            if not found_first:
                first_non_empty_idx = idx
                found_first = True
            last_non_empty_idx = idx
            sec_idx = para_sec_map.get(idx, 1)
            if sec_idx not in section_fallback_p:
                section_fallback_p[sec_idx] = idx

            if idx in cover_set or is_toc_or_index_entry(p, vis_txt):
                continue
            if first_body_idx is None:
                first_body_idx = idx
            last_body_idx = idx
            if sec_idx not in section_anchor_p:
                section_anchor_p[sec_idx] = idx

        safe_first_idx = first_body_idx or first_non_empty_idx
        safe_last_idx = last_body_idx or last_non_empty_idx

        # group issues by paragraph xml id
        anchored_groups: Dict[int, Tuple[object, List[IssueItem]]] = {}

        def add_anchor_issue(target_p, iss: IssueItem):
            if target_p is None:
                return
            key = id(target_p._p)
            if key not in anchored_groups:
                anchored_groups[key] = (target_p, [])
            anchored_groups[key][1].append(iss)

        tables = doc.tables
        total_p = len(paragraphs)
        total_tbl = len(tables)

        for iss in issues:
            loc = iss.location
            if loc and loc.paragraph_index and 1 <= loc.paragraph_index <= total_p:
                add_anchor_issue(paragraphs[loc.paragraph_index - 1], iss)
            elif loc and loc.table_index and 1 <= loc.table_index <= total_tbl:
                tbl_p = cls._find_first_table_paragraph(tables[loc.table_index - 1])
                add_anchor_issue(tbl_p or paragraphs[safe_first_idx - 1], iss)
            elif loc and loc.section_index:
                anchor_idx = section_anchor_p.get(loc.section_index, safe_first_idx)
                add_anchor_issue(paragraphs[anchor_idx - 1], iss)
            else:
                # anchor document-wide warnings (e.g. missing bibliography) outside cover/TOC
                anchor_idx = safe_last_idx if iss.code == "BIBLIOGRAPHY_SECTION_MISSING" else safe_first_idx
                add_anchor_issue(paragraphs[anchor_idx - 1], iss)

        # highlight runs and attach comments
        for _, (target_p, p_issues) in anchored_groups.items():
            has_error = any(iss.severity == "ERROR" for iss in p_issues)
            highlight_val = WD_COLOR_INDEX.PINK if has_error else WD_COLOR_INDEX.YELLOW

            anchor_runs = cls._ensure_anchor_runs(target_p)
            for r in anchor_runs:
                if r.text.strip():
                    r.font.highlight_color = highlight_val

            comment_body = cls._format_comment_block(p_issues, word_term_lang=word_term_lang)
            doc.add_comment(
                runs=anchor_runs,
                text=comment_body,
                author="Format Checker",
                initials="FC",
            )

        return doc


doc_annotator = DocAnnotator()
