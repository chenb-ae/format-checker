import logging
from io import BytesIO
from pathlib import Path
from typing import Optional
from urllib.parse import quote

from docx import Document
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import ValidationError

from backend.app.api.upload_utils import (
    parse_json_object_form,
    read_validated_docx_upload,
    resolve_preset_config_or_raise,
)
from backend.app.schemas.rule_schema import HeadingNumberingConfig
from backend.app.services.docx_parser.structure_extractor import StructureExtractor
from backend.app.services.inspector_orchestrator import inspector_orchestrator
from backend.app.services.auto_fixer.doc_auto_fixer import doc_auto_fixer
from backend.app.services.annotator.doc_annotator import doc_annotator
from backend.app.services.word_terms import normalize_word_term_lang

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/export", tags=["Export"])

DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _build_export_docx(
    content: bytes,
    active_config,
    apply_styles: bool,
    apply_margins: bool,
    apply_annotations: bool,
    hn_dict: Optional[dict],
    check_format: bool,
    check_citation: bool,
    word_term_lang: str = "vi",
    apply_body_font: bool = False,
) -> BytesIO:
    """run combined styles, margins, body typography sync, and post-normalization comments in worker thread"""
    doc = Document(BytesIO(content))

    # snapshot original structure before style normalization so tier-2 headings stay protected during body sync
    pre_struct = None
    if apply_body_font:
        max_levels = max((h.level + 1 for h in active_config.headings), default=len(active_config.headings))
        pre_struct = StructureExtractor.extract_structure(
            doc,
            body_font_size=active_config.body_text.font_size_pt,
            max_heading_levels=max_levels,
        )

    if apply_styles:
        doc_auto_fixer.configure_document_styles(doc, active_config)
        doc_auto_fixer.ensure_heading_multilevel_list(doc, hn_dict)

    if apply_margins:
        doc_auto_fixer.fix_margins(doc, active_config)

    if apply_body_font:
        doc_auto_fixer.sync_body_typography(doc, active_config, doc_struct=pre_struct)

    # inspect post-normalization document so fixed style/margin/body issues are not commented
    if apply_annotations:
        report, doc_struct = inspector_orchestrator.inspect_loaded_document_with_structure(
            doc,
            active_config,
            check_format=check_format,
            check_citation=check_citation,
        )
        # do not blanket-exclude PAGE_MARGIN so unfixed orientation warnings still receive comments
        doc_annotator.annotate_loaded_document(
            doc,
            report,
            exclude_categories=None,
            doc_struct=doc_struct,
            word_term_lang=word_term_lang,
        )

    output_stream = BytesIO()
    doc.save(output_stream)
    output_stream.seek(0)
    return output_stream


@router.post("", summary="Xuất 1 file DOCX kết hợp nhiều tùy chọn (Styles & Multilevel List, Căn lề, Đồng bộ định dạng thân bài, Nhận xét lỗi)")
async def export_combined_docx(
    file: UploadFile = File(..., description="File báo cáo định dạng .docx"),
    preset_id: str = Form("ctu_cict", description="ID của quy chuẩn áp dụng"),
    custom_rules: Optional[str] = Form(None, description="JSON ghi đè thông số tùy biến"),
    apply_styles: bool = Form(False, description="Chuẩn hóa bộ Styles & Multilevel List (không sửa nội dung chữ)"),
    apply_margins: bool = Form(False, description="Tự động căn chỉnh lề trang và khổ giấy chuẩn (giữ nguyên hướng ngang/dọc) cho các Section theo quy chuẩn"),
    apply_body_font: bool = Form(False, description="Đồng bộ phông chữ, cỡ chữ, giãn dòng, căn lề, khoảng cách đoạn và thụt đầu dòng cho đoạn thân bài"),
    apply_annotations: bool = Form(False, description="Gắn nhận xét lỗi (Word Review Comments) và highlight"),
    heading_numbering: Optional[str] = Form(None, description="JSON cấu hình đánh số đề mục (bổ trợ cho chuẩn hóa Styles)"),
    check_format: bool = Form(True, description="Bật kiểm tra định dạng khi gắn nhận xét"),
    check_citation: bool = Form(True, description="Bật đối soát trích dẫn khi gắn nhận xét"),
    word_term_lang: str = Form("vi", description="Ngôn ngữ thuật ngữ Microsoft Word cho nhận xét ('vi' hoặc 'en')"),
):
    """
    combine styles + multilevel list, page margins, body typography sync, and word review comments in one DOCX

    apply normalization steps first so post-normalization inspect skips already-fixed issues
    """
    if not (apply_styles or apply_margins or apply_body_font or apply_annotations):
        raise HTTPException(
            status_code=400,
            detail="Vui lòng chọn ít nhất một chức năng xuất file (Chuẩn hóa Styles, Căn lề trang, Đồng bộ định dạng thân bài, hoặc Gắn nhận xét lỗi)."
        )

    content, filename = await read_validated_docx_upload(file)
    hn_dict = parse_json_object_form(heading_numbering, "heading_numbering")
    if hn_dict is not None:
        try:
            hn_dict = HeadingNumberingConfig(**hn_dict).model_dump()
        except ValidationError:
            raise HTTPException(
                status_code=422,
                detail="Thông số heading_numbering không hợp lệ.",
            )
    active_config = resolve_preset_config_or_raise(preset_id, custom_rules)
    term_lang = normalize_word_term_lang(word_term_lang)

    try:
        output_stream = await run_in_threadpool(
            _build_export_docx,
            content,
            active_config,
            apply_styles,
            apply_margins,
            apply_annotations,
            hn_dict,
            check_format,
            check_citation,
            term_lang,
            apply_body_font,
        )

        orig_stem = Path(filename).stem
        parts = []
        if apply_styles:
            parts.append("styles")
        if apply_margins:
            parts.append("can_le")
        if apply_body_font:
            parts.append("than_bai")
        if apply_annotations:
            parts.append("nhan_xet")
        suffix = "_".join(parts) if parts else "xuat_file"
        download_filename = f"{orig_stem}_{suffix}.docx"
        encoded_filename = quote(download_filename)

        return StreamingResponse(
            output_stream,
            media_type=DOCX_MIME_TYPE,
            headers={
                "Content-Disposition": f"attachment; filename*=UTF-8''{encoded_filename}",
                "Access-Control-Expose-Headers": "Content-Disposition",
            },
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to export combined DOCX document")
        raise HTTPException(
            status_code=500,
            detail="Đã xảy ra lỗi khi xuất tài liệu."
        )
