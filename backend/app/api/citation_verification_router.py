import logging
from io import BytesIO
from fastapi import APIRouter, UploadFile, File, HTTPException
from backend.app.api.upload_utils import read_validated_docx_upload
from backend.app.models.report_models import (
    CitationVerificationRequest,
    CitationVerificationReport
)
from backend.app.services.citation_checker.source_verifier import citation_source_verifier

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/citations", tags=["Citation Verification"])

@router.post("/verify", response_model=CitationVerificationReport, summary="Verify citation sources via academic APIs")
async def verify_citation_sources(request: CitationVerificationRequest):
    if not request.references:
        return CitationVerificationReport(
            total_checked=0,
            verified_count=0,
            suspicious_count=0,
            not_found_count=0,
            local_or_unindexed_count=0,
            items=[]
        )
    try:
        return await citation_source_verifier.verify_citations(request.references)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to verify citation sources")
        raise HTTPException(
            status_code=500,
            detail="Lỗi khi xác thực nguồn tài liệu tham khảo."
        )

@router.post("/verify-document", response_model=CitationVerificationReport, summary="Extract and verify citations from DOCX file")
async def verify_citations_from_docx(file: UploadFile = File(..., description="Microsoft Word .docx document")):
    content, _ = await read_validated_docx_upload(file)

    try:
        file_stream = BytesIO(content)
        return await citation_source_verifier.verify_document_citations(file_stream)
    except HTTPException:
        raise
    except Exception:
        logger.exception("Failed to extract and verify DOCX citations")
        raise HTTPException(
            status_code=500,
            detail="Lỗi khi trích xuất và xác thực nguồn tài liệu tham khảo."
        )
