import json
from io import BytesIO
from typing import Optional
from pathlib import Path
from urllib.parse import quote
from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.responses import StreamingResponse

from backend.app.services.preset_service import preset_service
from backend.app.services.inspector_orchestrator import inspector_orchestrator
from backend.app.services.annotator.doc_annotator import doc_annotator
from backend.app.models.report_models import InspectionReport

router = APIRouter(prefix="/inspect", tags=["Inspection"])

DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

@router.post("", response_model=InspectionReport, summary="Kiểm tra định dạng và trích dẫn file DOCX")
async def inspect_docx(
    file: UploadFile = File(..., description="File báo cáo định dạng .docx"),
    preset_id: str = Form("ctu_cict", description="ID of the preset to apply"),
    custom_rules: Optional[str] = Form(None, description="Chuỗi JSON ghi đè thông số kiểm tra tùy biến"),
    check_format: bool = Form(True, description="Bật kiểm tra định dạng và bố cục"),
    check_citation: bool = Form(True, description="Bật đối soát trích dẫn nguồn")
):
    # Validate file extension
    if not file.filename.lower().endswith(".docx"):
        raise HTTPException(
            status_code=400,
            detail="Hệ thống chỉ hỗ trợ phân tích định dạng Microsoft Word (.docx)."
        )
        
    # Parse optional custom rule overrides
    overrides_dict = None
    if custom_rules:
        try:
            overrides_dict = json.loads(custom_rules)
            if not isinstance(overrides_dict, dict):
                raise ValueError("custom_rules phải là một JSON object.")
        except Exception as e:
            raise HTTPException(
                status_code=400,
                detail=f"Dữ liệu custom_rules không đúng định dạng JSON: {str(e)}"
            )
            
    # Resolve base preset with custom overrides
    try:
        active_config = preset_service.resolve_config(preset_id, overrides_dict)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Lỗi thông số kiểm tra không hợp lệ: {str(e)}")
        
    # Load file into memory stream and run inspection pipeline
    try:
        content = await file.read()
        file_stream = BytesIO(content)
        report = inspector_orchestrator.inspect_document(
            file_stream,
            active_config,
            check_format=check_format,
            check_citation=check_citation
        )
        return report
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Đã xảy ra lỗi trong quá trình bóc tách và phân tích tài liệu: {str(e)}"
        )

@router.post("/annotated", summary="Tải file gốc chưa chỉnh sửa đã được đánh dấu/nhận xét các vị trí lỗi")
async def download_annotated_docx(
    file: UploadFile = File(..., description="File báo cáo định dạng .docx"),
    preset_id: str = Form("ctu_cict", description="ID of the preset to apply"),
    custom_rules: Optional[str] = Form(None, description="Chuỗi JSON ghi đè thông số kiểm tra tùy biến"),
    check_format: bool = Form(True, description="Bật kiểm tra định dạng và bố cục"),
    check_citation: bool = Form(True, description="Bật đối soát trích dẫn nguồn")
):
    if not file.filename.lower().endswith(".docx"):
        raise HTTPException(
            status_code=400,
            detail="Hệ thống chỉ hỗ trợ phân tích định dạng Microsoft Word (.docx)."
        )

    overrides_dict = None
    if custom_rules:
        try:
            overrides_dict = json.loads(custom_rules)
        except Exception as e:
            raise HTTPException(status_code=400, detail=str(e))

    try:
        active_config = preset_service.resolve_config(preset_id, overrides_dict)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

    try:
        content = await file.read()
        file_stream = BytesIO(content)
        report = inspector_orchestrator.inspect_document(
            file_stream,
            active_config,
            check_format=check_format,
            check_citation=check_citation
        )

        # Generate annotated document stream
        annotated_stream = doc_annotator.annotate_document(BytesIO(content), report)

        orig_stem = Path(file.filename).stem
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
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Lỗi khi tạo bản nhận xét tài liệu: {str(e)}"
        )
