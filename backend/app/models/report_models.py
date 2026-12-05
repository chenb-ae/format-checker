from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field

class LocationInfo(BaseModel):
    paragraph_index: Optional[int] = None
    table_index: Optional[int] = None
    section_index: Optional[int] = None
    snippet: Optional[str] = None

class IssueItem(BaseModel):
    id: Optional[str] = None
    category: str = Field(..., description="PAGE_MARGIN | TYPOGRAPHY | HEADING | CAPTION | CITATION")
    severity: str = Field("ERROR", description="ERROR | WARNING | INFO")
    code: str = Field(..., description="Unique error identifier code, e.g. MARGIN_LEFT_INVALID")
    message: str = Field(..., description="Detailed diagnostic message")
    expected: Any = Field(..., description="Expected rule standard value")
    actual: Any = Field(..., description="Actual value extracted from the document")
    location: Optional[LocationInfo] = None
    suggestion: Optional[str] = Field(None, description="Actionable correction recommendation")
    fixable: bool = True
    confidence: Optional[str] = None
    requires_confirmation: bool = False

class CategorySummary(BaseModel):
    category: str
    errors: int = 0
    warnings: int = 0
    status: str = "PASSED"  # PASSED | WARNING | FAILED

class OutlineItem(BaseModel):
    level: int
    style_name: str
    text: str
    paragraph_index: int
    is_valid_heading_style: bool = True
    numbering: Optional[str] = None
    children: List["OutlineItem"] = Field(default_factory=list)

class DocumentStructureSummary(BaseModel):
    toc_found: bool = False
    bibliography_heading_found: bool = False
    outline_tree: List[OutlineItem] = Field(default_factory=list)
    total_headings_count: int = 0
    unassigned_headings_count: int = 0

class DocumentPreviewElement(BaseModel):
    index: int
    element_type: str = "paragraph"  # paragraph | table
    text: str = ""
    style_name: str = "Normal"
    is_heading: bool = False
    heading_level: int = 0
    is_caption: bool = False
    alignment: str = "LEFT"  # LEFT | CENTER | RIGHT | JUSTIFY
    section_index: int = 1
    is_cover: bool = False
    is_toc_or_figure_list: bool = False
    table_index: Optional[int] = None
    table_headers: Optional[List[str]] = None
    table_rows: Optional[List[List[str]]] = None

class InspectionReport(BaseModel):
    preset_id: str
    preset_name: str
    checked_at: str
    total_errors: int
    total_warnings: int
    passed: bool = Field(True, description="True if 0 critical errors were detected")
    structure: Optional[DocumentStructureSummary] = None
    issues: List[IssueItem] = Field(default_factory=list)
    summary_by_category: Dict[str, CategorySummary] = Field(default_factory=dict)
    preview_elements: List[DocumentPreviewElement] = Field(default_factory=list)
    check_format: bool = True
    check_citation: bool = True

class VerifiedSourceItem(BaseModel):
    index: int
    raw_text: str
    status: str = Field(..., description="VERIFIED | SUSPICIOUS | NOT_FOUND | LOCAL_OR_UNINDEXED | ERROR")
    confidence: float = 0.0
    matched_title: Optional[str] = None
    matched_authors: List[str] = Field(default_factory=list)
    matched_year: Optional[int] = None
    matched_venue: Optional[str] = None
    doi: Optional[str] = None
    doi_url: Optional[str] = None
    remarks: List[str] = Field(default_factory=list)

class CitationVerificationRequest(BaseModel):
    references: List[str] = Field(..., description="List of raw bibliography citation strings to verify")

class CitationVerificationReport(BaseModel):
    total_checked: int = 0
    verified_count: int = 0
    suspicious_count: int = 0
    not_found_count: int = 0
    local_or_unindexed_count: int = 0
    items: List[VerifiedSourceItem] = Field(default_factory=list)
