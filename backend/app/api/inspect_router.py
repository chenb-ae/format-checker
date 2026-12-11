import logging
from io import BytesIO
from typing import Optional
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.concurrency import run_in_threadpool

from backend.app.api.upload_utils import (
    read_validated_docx_upload,
    resolve_preset_config_or_raise,
)
from backend.app.services.inspector_orchestrator import inspector_orchestrator
from backend.app.models.report_models import InspectionReport

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/inspect", tags=["Inspection"])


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
