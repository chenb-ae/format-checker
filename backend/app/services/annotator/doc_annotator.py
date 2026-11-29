from io import BytesIO
from typing import BinaryIO, Union, List, Dict, Tuple
from pathlib import Path

from docx import Document
from docx.shared import Pt
from docx.enum.text import WD_COLOR_INDEX

from backend.app.models.report_models import InspectionReport, IssueItem
from backend.app.services.docx_parser.structure_extractor import StructureExtractor


CATEGORY_VN = {
    "PAGE_MARGIN": "Lề trang",
    "TYPOGRAPHY": "Phông & Khổ chữ",
    "HEADING": "Đề mục / Styles",
    "CAPTION": "Bảng & Hình",
    "CITATION": "Trích dẫn",
}


class DocAnnotator:
    """
    Annotates an unedited original document with native Word Review Comments (word/comments.xml)
    and soft run highlights at the exact locations of detected errors and warnings, without
    mutating original document text or shifting paragraph indices.
    """

    @staticmethod
    def _ensure_anchor_runs(p) -> list:
        """
        Return direct <w:r> child Run wrappers suitable for python-docx native comment anchoring.
        Never mutates existing text; inserts a minimal marker run only if the paragraph has zero
        direct <w:r> children.
        """
        direct_text_runs = [r for r in p.runs if r._r.getparent() is p._p and r.text]
        if direct_text_runs:
            return direct_text_runs
        direct_any_runs = [r for r in p.runs if r._r.getparent() is p._p]
        if direct_any_runs:
            return direct_any_runs
        marker = p.add_run(" [⚠]")
        marker.font.size = Pt(9.0)
        return [marker]

    @staticmethod
    def _format_comment_block(issues: List[IssueItem]) -> str:
        lines: List[str] = []
        multi = len(issues) > 1
        for i, iss in enumerate(issues, start=1):
            icon = "❌ Lỗi" if iss.severity == "ERROR" else "⚠️ Cảnh báo"
            cat_label = CATEGORY_VN.get(iss.category, iss.category)
            prefix = f"{i}. " if multi else ""
            block = f"{prefix}[{icon} • {cat_label}] {iss.message}"
            if iss.expected or iss.actual:
                block += f"\n   • Quy định: {iss.expected or '—'} | Thực tế: {iss.actual or '—'}"
            if iss.suggestion:
                block += f"\n   • Gợi ý: {iss.suggestion}"
            lines.append(block)
        return "\n".join(lines)

    @staticmethod
    def _find_first_table_paragraph(table):
        """Find the first paragraph inside a table (preferring non-empty text) to anchor table comments."""
        fallback_p = None
        for row in table.rows:
            for cell in row.cells:
                for p in cell.paragraphs:
                    if fallback_p is None:
                        fallback_p = p
                    if p.text.strip():
                        return p
        return fallback_p

    @classmethod
    def annotate_document(
        cls,
        doc_source: Union[str, Path, BinaryIO],
        report: InspectionReport
    ) -> BytesIO:
        doc = Document(doc_source)
        issues = report.issues or []

        if not issues or not doc.paragraphs:
            output_stream = BytesIO()
            doc.save(output_stream)
            output_stream.seek(0)
            return output_stream

        para_sec_map, _ = StructureExtractor.detect_sections_and_cover(doc)

        # Map section_index -> first non-empty paragraph index in that section (1-based)
        section_anchor_p: Dict[int, int] = {}
        first_non_empty_idx: int = 1
        last_non_empty_idx: int = 1
        found_first = False
        for idx, p in enumerate(doc.paragraphs, start=1):
            if p.text.strip():
                if not found_first:
                    first_non_empty_idx = idx
                    found_first = True
                last_non_empty_idx = idx
                sec_idx = para_sec_map.get(idx, 1)
                if sec_idx not in section_anchor_p:
                    section_anchor_p[sec_idx] = idx

        # Collect anchor_key (paragraph xml element id -> (paragraph_obj, [IssueItem]))
        anchored_groups: Dict[int, Tuple[object, List[IssueItem]]] = {}

        def add_anchor_issue(target_p, iss: IssueItem):
            if target_p is None:
                return
            key = id(target_p._p)
            if key not in anchored_groups:
                anchored_groups[key] = (target_p, [])
            anchored_groups[key][1].append(iss)

        total_p = len(doc.paragraphs)
        total_tbl = len(doc.tables)

        for iss in issues:
            loc = iss.location
            if loc and loc.paragraph_index and 1 <= loc.paragraph_index <= total_p:
                add_anchor_issue(doc.paragraphs[loc.paragraph_index - 1], iss)
            elif loc and loc.table_index and 1 <= loc.table_index <= total_tbl:
                tbl_p = cls._find_first_table_paragraph(doc.tables[loc.table_index - 1])
                add_anchor_issue(tbl_p or doc.paragraphs[first_non_empty_idx - 1], iss)
            elif loc and loc.section_index:
                anchor_idx = section_anchor_p.get(loc.section_index, first_non_empty_idx)
                add_anchor_issue(doc.paragraphs[anchor_idx - 1], iss)
            else:
                # Global/document-wide warnings (e.g. BIBLIOGRAPHY_SECTION_MISSING)
                anchor_idx = last_non_empty_idx if iss.code == "BIBLIOGRAPHY_SECTION_MISSING" else first_non_empty_idx
                add_anchor_issue(doc.paragraphs[anchor_idx - 1], iss)

        # Highlight target runs and attach native Microsoft Word comments
        for _, (target_p, p_issues) in anchored_groups.items():
            has_error = any(iss.severity == "ERROR" for iss in p_issues)
            highlight_val = WD_COLOR_INDEX.PINK if has_error else WD_COLOR_INDEX.YELLOW

            anchor_runs = cls._ensure_anchor_runs(target_p)
            for r in anchor_runs:
                if r.text.strip():
                    r.font.highlight_color = highlight_val

            comment_body = cls._format_comment_block(p_issues)
            doc.add_comment(
                runs=anchor_runs,
                text=comment_body,
                author="Hệ thống Kiểm tra CTU",
                initials="CTU",
            )

        output_stream = BytesIO()
        doc.save(output_stream)
        output_stream.seek(0)
        return output_stream


doc_annotator = DocAnnotator()
