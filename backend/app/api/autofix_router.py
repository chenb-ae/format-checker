import json
from io import BytesIO
from typing import Optional
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, UploadFile, File, Form, HTTPException
from fastapi.responses import StreamingResponse

from backend.app.services.preset_service import preset_service
from backend.app.services.auto_fixer.doc_auto_fixer import doc_auto_fixer

router = APIRouter(prefix="/autofix", tags=["AutoFix"])

DOCX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

@router.post("", summary="Automatically normalize and re-style DOCX file, returning a corrected document")
async def autofix_docx(
    file: UploadFile = File(..., description="Target DOCX report to be normalized"),
    preset_id: str = Form("ctu_cict", description="ID of the preset to apply (e.g. ctu_cict, ctu_kinhte)"),
    custom_rules: Optional[str] = Form(None, description="Optional JSON string of rule overrides"),
    selection: Optional[str] = Form(None, description="Optional JSON string of selected issues/categories/paragraphs to fix"),
    mode: str = Form("full", description="Fix mode: 'full' (apply to all content) or 'styles_only' (normalize styles & numbering without touching document content)")
):
    """
    Accepts a DOCX file and rule configuration, applies style and layout corrections in memory,
    and returns the normalized DOCX document as a downloadable binary stream.
    If selection is provided, only selected issues and paragraphs are corrected.
    """
    # 1. Validate file extension
    if not file.filename.lower().endswith(".docx"):
        raise HTTPException(
            status_code=400,
            detail="Only Microsoft Word documents (.docx) are supported."
        )

    # 2. Parse custom rule overrides if supplied
    overrides_dict = None
    if custom_rules:
        try:
            overrides_dict = json.loads(custom_rules)
            if not isinstance(overrides_dict, dict):
                raise ValueError("custom_rules must be a valid JSON object.")
        except Exception as e:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid custom_rules JSON: {str(e)}"
            )

    # 3. Parse selective fix options if supplied
    selection_dict = None
    if selection:
        try:
            selection_dict = json.loads(selection)
            if not isinstance(selection_dict, dict):
                raise ValueError("selection must be a valid JSON object.")
        except Exception as e:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid selection JSON: {str(e)}"
            )

    # 4. Resolve active inspection configuration
    try:
        active_config = preset_service.resolve_config(preset_id, overrides_dict)
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Invalid configuration parameters: {str(e)}")

    # 5. Perform in-memory auto-fix (with optional selective fix filter and mode)
    try:
        content = await file.read()
        input_stream = BytesIO(content)

        fix_mode = mode
        if selection_dict and "mode" in selection_dict and selection_dict["mode"]:
            fix_mode = selection_dict["mode"]

        output_stream = doc_auto_fixer.auto_fix_document(
            input_stream,
            active_config,
            selection=selection_dict,
            mode=fix_mode
        )

        # Build output filename based on fix mode
        orig_stem = Path(file.filename).stem
        suffix = "_styles_chuan" if fix_mode == "styles_only" else "_chuan_hoa"
        download_filename = f"{orig_stem}{suffix}.docx"
        encoded_filename = quote(download_filename)

        return StreamingResponse(
            output_stream,
            media_type=DOCX_MIME_TYPE,
            headers={
                "Content-Disposition": f"attachment; filename*=UTF-8''{encoded_filename}",
                "Access-Control-Expose-Headers": "Content-Disposition"
            }
        )
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"An error occurred while normalizing the document: {str(e)}"
        )
