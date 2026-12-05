import logging
from io import BytesIO
from typing import Optional
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from backend.app.api.upload_utils import (
    parse_json_object_form,
    read_validated_docx_upload,
    resolve_preset_config_or_raise,
)
from backend.app.services.auto_fixer.doc_auto_fixer import doc_auto_fixer

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/autofix", tags=["AutoFix"])

DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


@router.post("/preview", summary="Xem trước kế hoạch chuẩn hóa DOCX (Dry-Run)")
async def preview_autofix_docx(
    file: UploadFile = File(..., description="File báo cáo định dạng .docx"),
    preset_id: str = Form("ctu_cict", description="ID quy chuẩn áp dụng"),
    custom_rules: Optional[str] = Form(None, description="Chuỗi JSON ghi đè thông số tùy biến"),
    selection: Optional[str] = Form(None, description="Chuỗi JSON các mục cần áp dụng"),
):
    """return proposed heading, style, and margin changes without mutating the DOCX"""
    content, _ = await read_validated_docx_upload(file)
    selection_dict = parse_json_object_form(selection, "selection")
    active_config = resolve_preset_config_or_raise(preset_id, custom_rules)

    try:
        return await run_in_threadpool(
            doc_auto_fixer.preview_auto_fix_plan,
            BytesIO(content),
            active_config,
            selection_dict,
        )
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to preview DOCX autofix plan")
        raise HTTPException(
            status_code=500,
            detail="Đã xảy ra lỗi khi tạo bản xem trước chuẩn hóa tài liệu.",
        )


@router.post("", summary="Tự động chuẩn hóa định dạng file DOCX và tải về bản đã sửa")
async def autofix_docx(
    file: UploadFile = File(..., description="File báo cáo định dạng .docx"),
    preset_id: str = Form("ctu_cict", description="ID quy chuẩn áp dụng"),
    custom_rules: Optional[str] = Form(None, description="Chuỗi JSON ghi đè thông số tùy biến"),
    selection: Optional[str] = Form(None, description="Chuỗi JSON các mục cần sửa"),
    mode: str = Form("full", description="Chế độ: 'full' hoặc 'styles_only'"),
):
    """apply requested style and layout fixes to the DOCX in memory"""
    content, filename = await read_validated_docx_upload(file)
    selection_dict = parse_json_object_form(selection, "selection")
    active_config = resolve_preset_config_or_raise(preset_id, custom_rules)

    try:
        fix_mode = mode
        if selection_dict and "mode" in selection_dict and selection_dict["mode"]:
            fix_mode = selection_dict["mode"]

        output_stream = await run_in_threadpool(
            doc_auto_fixer.auto_fix_document,
            BytesIO(content),
            active_config,
            selection_dict,
            fix_mode,
        )

        orig_stem = Path(filename).stem
        suffix = "_styles_chuan" if fix_mode == "styles_only" else "_chuan_hoa"
        download_filename = f"{orig_stem}{suffix}.docx"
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
        logger.exception("Failed to normalize DOCX document")
        raise HTTPException(
            status_code=500,
            detail="Đã xảy ra lỗi khi tự động chuẩn hóa tài liệu.",
        )
