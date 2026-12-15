import datetime
import re
from pathlib import Path
from typing import Union, BinaryIO, Tuple
from docx import Document

from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.models.report_models import (
    InspectionReport,
    CategorySummary,
    DocumentStructureSummary,
    OutlineItem,
    DocumentPreviewElement
)
from backend.app.services.docx_parser.structure_extractor import StructureExtractor, HeadingNode, DocumentStructure
from backend.app.services.docx_parser.style_extractor import get_effective_alignment, get_visible_text, safe_style_name
from backend.app.services.format_inspector.margin_inspector import MarginInspector
from backend.app.services.format_inspector.typography_inspector import TypographyInspector
from backend.app.services.format_inspector.heading_inspector import HeadingInspector
from backend.app.services.format_inspector.caption_inspector import CaptionInspector
from backend.app.services.citation_checker.citation_inspector import CitationInspector

class InspectorOrchestrator:
    """run structure extraction and enabled format/citation inspectors"""

    @classmethod
    def _convert_node(cls, node: HeadingNode) -> OutlineItem:
        return OutlineItem(
            level=node.level,
            style_name=node.style_name,
            text=node.text,
            paragraph_index=node.paragraph_index,
            is_valid_heading_style=node.is_official_heading_style,
            numbering=node.numbering,
            children=[cls._convert_node(child) for child in node.children]
        )

    @classmethod
    def inspect_loaded_document_with_structure(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        check_format: bool = True,
        check_citation: bool = True
    ) -> Tuple[InspectionReport, DocumentStructure]:
        """inspect an already-loaded Document once and return both report and extracted structure"""
        # extract structure and outline tree once per request
        max_levels = max((h.level + 1 for h in config.headings), default=len(config.headings))
        doc_struct = StructureExtractor.extract_structure(
            doc,
            body_font_size=config.body_text.font_size_pt,
            max_heading_levels=max_levels
        )
        structure_summary = DocumentStructureSummary(
            toc_found=doc_struct.toc_found,
            bibliography_heading_found=bool(doc_struct.bibliography_heading_index),
            outline_tree=[cls._convert_node(n) for n in doc_struct.outline_tree],
            total_headings_count=len(doc_struct.all_headings),
            unassigned_headings_count=len(doc_struct.unassigned_headings)
        )

        all_issues = []

        # run enabled inspectors using shared structure
        if check_format:
            all_issues.extend(MarginInspector.inspect(doc, config, doc_struct=doc_struct))
            all_issues.extend(TypographyInspector.inspect(doc, config, doc_struct=doc_struct))
            all_issues.extend(HeadingInspector.inspect(doc, config, doc_struct=doc_struct))
            all_issues.extend(CaptionInspector.inspect(doc, config, doc_struct=doc_struct))

        if check_citation:
            all_issues.extend(CitationInspector.inspect(doc, config, doc_struct=doc_struct))

        # assign deterministic IDs for selective fix matching
        for i, issue in enumerate(all_issues, start=1):
            if not issue.id:
                p_idx = issue.location.paragraph_index if issue.location and issue.location.paragraph_index else 0
                issue.id = f"iss_{issue.category.lower()}_{i}_{p_idx}"

        # summarize issues by category
        categories = ["PAGE_MARGIN", "TYPOGRAPHY", "HEADING", "CAPTION", "CITATION"]
        summary: dict = {
            cat: CategorySummary(category=cat, errors=0, warnings=0, status="PASSED")
            for cat in categories
        }

        total_errors = 0
        total_warnings = 0

        for issue in all_issues:
            cat = issue.category
            if cat not in summary:
                summary[cat] = CategorySummary(category=cat, errors=0, warnings=0, status="PASSED")

            if issue.severity == "ERROR":
                total_errors += 1
                summary[cat].errors += 1
                summary[cat].status = "FAILED"
            elif issue.severity == "WARNING":
                total_warnings += 1
                summary[cat].warnings += 1
                if summary[cat].status != "FAILED":
                    summary[cat].status = "WARNING"

        passed = (total_errors == 0)

        # build preview elements for fallback canvas
        preview_elements = []
        body_elements = list(doc._body._element)
        paragraphs = doc.paragraphs
        tables = doc.tables
        p_idx = 0
        tbl_idx = 0
        curr_sec = 1
        para_sec_map = doc_struct.paragraph_section_map
        cover_set = set(doc_struct.cover_page_paragraphs)

        for elem in body_elements:
            if elem.tag.endswith('p'):
                p_idx += 1
                if p_idx <= len(paragraphs):
                    p = paragraphs[p_idx - 1]
                    txt = get_visible_text(p._p).strip()
                    has_visual = bool(p._p.xpath('.//w:drawing') or p._p.xpath('.//w:pict'))
                    sec_idx = para_sec_map.get(p_idx, curr_sec)
                    if txt or has_visual:
                        style_name = safe_style_name(p, "Normal")
                        m_level = re.match(r"^heading\s*(\d+)$", style_name, re.IGNORECASE)
                        is_heading = bool(m_level) if txt else False
                        heading_level = int(m_level.group(1)) if is_heading else 0

                        is_cover = (p_idx in cover_set)
                        align = get_effective_alignment(p)

                        style_lower = style_name.lower()
                        is_toc_or_fig = bool(
                            txt and (
                                style_lower.startswith(("table of figures", "toc"))
                                or re.search(r"(\.{3,}|\t)\s*\d+$", txt)
                            )
                        )

                        is_caption = False
                        if txt and not is_toc_or_fig and not is_cover:
                            if style_lower == "caption" or (
                                bool(re.match(r"^(bảng|table|hình|figure|biểu đồ|đồ thị|sơ đồ)\s+", txt, re.IGNORECASE)) and
                                not is_heading
                            ):
                                is_caption = True

                        preview_elements.append(DocumentPreviewElement(
                            index=p_idx,
                            element_type="paragraph",
                            text=txt if txt else "[Hình ảnh / Sơ đồ]",
                            style_name=style_name,
                            is_heading=is_heading,
                            heading_level=heading_level,
                            is_caption=is_caption,
                            alignment=align,
                            section_index=sec_idx,
                            is_cover=is_cover,
                            is_toc_or_figure_list=is_toc_or_fig
                        ))
                    if p._p.xpath('.//w:sectPr'):
                        curr_sec = sec_idx + 1
            elif elem.tag.endswith('tbl'):
                tbl_idx += 1
                if tbl_idx <= len(tables):
                    tbl = tables[tbl_idx - 1]
                    headers = []
                    rows_data = []
                    if len(tbl.rows) > 0:
                        headers = [c.text.strip() for c in tbl.rows[0].cells]
                    for r in tbl.rows[1:6]:
                        rows_data.append([c.text.strip() for c in r.cells])
                    preview_elements.append(DocumentPreviewElement(
                        index=tbl_idx,
                        element_type="table",
                        table_index=tbl_idx,
                        table_headers=headers,
                        table_rows=rows_data,
                        section_index=curr_sec
                    ))

        report = InspectionReport(
            preset_id=config.id,
            preset_name=config.name,
            checked_at=datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            total_errors=total_errors,
            total_warnings=total_warnings,
            passed=passed,
            structure=structure_summary,
            issues=all_issues,
            summary_by_category=summary,
            preview_elements=preview_elements,
            check_format=check_format,
            check_citation=check_citation
        )
        return report, doc_struct

    @classmethod
    def inspect_loaded_document(
        cls,
        doc: Document,
        config: InspectionRuleConfig,
        check_format: bool = True,
        check_citation: bool = True
    ) -> InspectionReport:
        report, _ = cls.inspect_loaded_document_with_structure(
            doc,
            config,
            check_format=check_format,
            check_citation=check_citation
        )
        return report

    @classmethod
    def inspect_document(
        cls,
        doc_source: Union[str, Path, BinaryIO],
        config: InspectionRuleConfig,
        check_format: bool = True,
        check_citation: bool = True
    ) -> InspectionReport:
        doc = Document(doc_source)
        return cls.inspect_loaded_document(
            doc,
            config,
            check_format=check_format,
            check_citation=check_citation
        )

inspector_orchestrator = InspectorOrchestrator()
