import logging
from io import BytesIO
from typing import Optional
from pathlib import Path
from urllib.parse import quote
from docx import Document
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from backend.app.api.upload_utils import (
    read_validated_docx_upload,
    resolve_preset_config_or_raise,
)
from backend.app.services.inspector_orchestrator import inspector_orchestrator
from backend.app.services.annotator.doc_annotator import doc_annotator
from backend.app.models.report_models import InspectionReport

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/inspect", tags=["Inspection"])

DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def _inspect_and_annotate(
    content: bytes,
    active_config,
    check_format: bool,
    check_citation: bool,
) -> BytesIO:
    """load docx once, inspect with shared structure, and attach Word review comments"""
    doc = Document(BytesIO(content))
    report, doc_struct = inspector_orchestrator.inspect_loaded_document_with_structure(
        doc,
        active_config,
        check_format=check_format,
        check_citation=check_citation,
    )
    doc_annotator.annotate_loaded_document(doc, report, doc_struct=doc_struct)
    output_stream = BytesIO()
    doc.save(output_stream)
    output_stream.seek(0)
    return output_stream


@router.post("", response_model=InspectionReport, summary="Kiểm tra định dạng và trích dẫn file DOCX")
async def inspect_docx(
    file: UploadFile = File(..., description="File báo cáo định dạng .docx"),
    preset_id: str = Form("ctu_cict", description="ID quy chuẩn áp dụng"),
    custom_rules: Optional[str] = Form(None, description="Chuỗi JSON ghi đè thông số kiểm tra tùy biến"),
    check_format: bool = Form(True, description="Bật kiểm tra định dạng và bố cục"),
    check_citation: bool = Form(True, description="Bật đối soát trích dẫn nguồn")
):
    content, _ = await read_validated_docx_upload(file)
    active_config = resolve_preset_config_or_raise(preset_id, custom_rules)

    try:
        report = await run_in_threadpool(
            inspector_orchestrator.inspect_document,
            BytesIO(content),
            active_config,
            check_format,
            check_citation,
        )
        return report
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to inspect DOCX document")
        raise HTTPException(
            status_code=500,
            detail="Đã xảy ra lỗi trong quá trình bóc tách và phân tích tài liệu."
        )


@router.post("/annotated", summary="Tải file gốc chưa chỉnh sửa đã được đánh dấu/nhận xét các vị trí lỗi")
async def download_annotated_docx(
    file: UploadFile = File(..., description="File báo cáo định dạng .docx"),
    preset_id: str = Form("ctu_cict", description="ID quy chuẩn áp dụng"),
    custom_rules: Optional[str] = Form(None, description="Chuỗi JSON ghi đè thông số kiểm tra tùy biến"),
    check_format: bool = Form(True, description="Bật kiểm tra định dạng và bố cục"),
    check_citation: bool = Form(True, description="Bật đối soát trích dẫn nguồn")
):
    content, filename = await read_validated_docx_upload(file)
    active_config = resolve_preset_config_or_raise(preset_id, custom_rules)

    try:
        annotated_stream = await run_in_threadpool(
            _inspect_and_annotate,
            content,
            active_config,
            check_format,
            check_citation,
        )

        orig_stem = Path(filename).stem
        download_filename = f"{orig_stem}_nhan_xet_loi.docx"
        encoded_filename = quote(download_filename)

        return StreamingResponse(
            annotated_stream,
            media_type=DOCX_MIME_TYPE,
            headers={
                "Content-Disposition": f"attachment; filename*=UTF-8''{encoded_filename}",
                "Access-Control-Expose-Headers": "Content-Disposition"
            }
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to generate annotated DOCX document")
        raise HTTPException(
            status_code=500,
            detail="Đã xảy ra lỗi khi tạo bản nhận xét tài liệu."
        )
