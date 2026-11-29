from io import BytesIO
from fastapi import APIRouter, UploadFile, File, HTTPException
from backend.app.models.report_models import (
    CitationVerificationRequest,
    CitationVerificationReport
)
from backend.app.services.citation_checker.source_verifier import citation_source_verifier

router = APIRouter(prefix="/citations", tags=["Citation Verification"])

@router.post("/verify", response_model=CitationVerificationReport, summary="Verify citation sources via academic APIs")
async def verify_citation_sources(request: CitationVerificationRequest):
    """Verify an array of citation reference strings against Crossref and OpenAlex."""
    if not request.references:
        return CitationVerificationReport(
            total_checked=0,
            verified_count=0,
            suspicious_count=0,
            not_found_count=0,
            local_or_unindexed_count=0,
            items=[]
        )
    return await citation_source_verifier.verify_citations(request.references)

@router.post("/verify-document", response_model=CitationVerificationReport, summary="Extract and verify citations from DOCX file")
async def verify_citations_from_docx(file: UploadFile = File(..., description="Microsoft Word .docx document")):
    """Extract bibliography references from an uploaded DOCX file and verify their existence."""
    if not file.filename.lower().endswith(".docx"):
        raise HTTPException(
            status_code=400,
            detail="Hệ thống chỉ hỗ trợ phân tích định dạng Microsoft Word (.docx)."
        )

    try:
        content = await file.read()
        file_stream = BytesIO(content)
        return await citation_source_verifier.verify_document_citations(file_stream)
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Lỗi khi trích xuất và xác thực nguồn tài liệu tham khảo: {str(e)}"
        )
