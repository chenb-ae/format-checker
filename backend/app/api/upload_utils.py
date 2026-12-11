import json
import zipfile
from io import BytesIO
from typing import Any, Dict, Optional, Tuple

from fastapi import HTTPException, UploadFile
from pydantic import ValidationError

from backend.app.schemas.rule_schema import InspectionRuleConfig
from backend.app.services.preset_service import PresetNotFoundError, preset_service

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024
MAX_ZIP_ENTRIES = 2000
CHUNK_SIZE = 1024 * 1024


def _reject_json_constant(token: str):
    raise ValueError(f"Non-standard JSON constant not allowed: {token}")


def parse_json_object_form(raw_value: Optional[str], field_name: str) -> Optional[Dict[str, Any]]:
    """parse an optional JSON form field and require a JSON object"""
    if not raw_value:
        return None
    try:
        parsed = json.loads(raw_value, parse_constant=_reject_json_constant)
    except Exception:
        raise HTTPException(
            status_code=400,
            detail=f"Dữ liệu {field_name} không đúng định dạng JSON.",
        )
    if not isinstance(parsed, dict):
        raise HTTPException(
            status_code=400,
            detail=f"Dữ liệu {field_name} phải là một JSON object.",
        )
    return parsed


def resolve_preset_config_or_raise(
    preset_id: str,
    custom_rules: Optional[str] = None,
) -> InspectionRuleConfig:
    """parse custom_rules overrides and resolve InspectionRuleConfig"""
    overrides_dict = parse_json_object_form(custom_rules, "custom_rules")
    try:
        return preset_service.resolve_config(preset_id, overrides_dict)
    except PresetNotFoundError:
        raise HTTPException(
            status_code=404,
            detail=f"Không tìm thấy quy chuẩn '{preset_id}'.",
        )
    except (ValidationError, ValueError):
        raise HTTPException(
            status_code=422,
            detail="Thông số cấu hình quy chuẩn không hợp lệ.",
        )


def validate_docx_filename(filename: Optional[str]) -> str:
    """ensure upload filename is present and ends with .docx"""
    if not filename or not filename.strip():
        raise HTTPException(
            status_code=400,
            detail="Thiếu tên tệp tải lên. Vui lòng chọn tệp Microsoft Word (.docx).",
        )
    clean_name = filename.strip()
    if not clean_name.lower().endswith(".docx"):
        raise HTTPException(
            status_code=400,
            detail="Hệ thống chỉ hỗ trợ phân tích định dạng Microsoft Word (.docx).",
        )
    return clean_name


def validate_docx_bytes(content: bytes) -> None:
    """verify bytes form a valid OOXML archive within zip bomb bounds"""
    if not content:
        raise HTTPException(
            status_code=400,
            detail="Tệp tải lên rỗng hoặc không có dữ liệu.",
        )

    try:
        with zipfile.ZipFile(BytesIO(content), "r") as zf:
            infos = zf.infolist()
            if len(infos) > MAX_ZIP_ENTRIES:
                raise HTTPException(
                    status_code=400,
                    detail="Cấu trúc tệp .docx chứa quá nhiều thành phần, vượt quá giới hạn an toàn.",
                )

            total_uncompressed = sum(max(0, info.file_size) for info in infos)
            if total_uncompressed > MAX_UNCOMPRESSED_BYTES:
                raise HTTPException(
                    status_code=400,
                    detail="Dung lượng giải nén của tệp .docx vượt quá giới hạn an toàn (100 MB).",
                )

            names = {info.filename for info in infos}
            if "word/document.xml" not in names:
                raise HTTPException(
                    status_code=400,
                    detail="Tệp không phải tài liệu Word (.docx) hợp lệ (thiếu word/document.xml).",
                )
    except zipfile.BadZipFile:
        raise HTTPException(
            status_code=400,
            detail="Tệp .docx bị hỏng hoặc không đúng định dạng nén OOXML.",
        )


async def read_validated_docx_upload(file: UploadFile) -> Tuple[bytes, str]:
    """read uploaded .docx in chunks up to MAX_UPLOAD_BYTES and validate archive safety"""
    filename = validate_docx_filename(file.filename)
    buffer = bytearray()

    while True:
        chunk = await file.read(CHUNK_SIZE)
        if not chunk:
            break
        buffer.extend(chunk)
        if len(buffer) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail="Dung lượng tệp vượt quá giới hạn cho phép (tối đa 20 MB).",
            )

    content = bytes(buffer)
    validate_docx_bytes(content)
    return content, filename
