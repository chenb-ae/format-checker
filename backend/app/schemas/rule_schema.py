from typing import List, Optional
from pydantic import BaseModel, Field

class MarginRule(BaseModel):
    top_cm: float = Field(2.5, description="Lề trên (cm)")
    bottom_cm: float = Field(2.5, description="Lề dưới (cm)")
    left_cm: float = Field(3.5, description="Lề trái đóng gáy (cm)")
    right_cm: float = Field(2.0, description="Lề phải (cm)")
    tolerance_cm: float = Field(0.15, description="Dung sai cho phép lệch (cm)")

class TypographyRule(BaseModel):
    font_family: List[str] = Field(default_factory=lambda: ["Times New Roman"], description="Danh sách phông chữ hợp lệ")
    font_size_pt: float = Field(13.0, description="Cỡ chữ chính (pt)")
    font_size_tolerance_pt: float = Field(0.5, description="Dung sai cỡ chữ (pt)")
    line_spacing_type: str = Field("MULTIPLE", description="MULTIPLE | EXACT | AT_LEAST | SINGLE")
    line_spacing_value: float = Field(1.2, description="Khoảng cách dòng (ví dụ 1.2 lines hoặc 1.3 lines)")
    line_spacing_tolerance: float = Field(0.1, description="Dung sai dãn dòng")
    space_before_pt: float = Field(6.0, description="Dãn đoạn trước (pt)")
    space_after_pt: float = Field(0.0, description="Dãn đoạn sau (pt)")
    spacing_tolerance_pt: float = Field(2.0, description="Dung sai dãn đoạn (pt)")
    first_line_indent_cm: float = Field(1.0, description="Thụt đầu dòng đoạn văn (cm)")
    indent_tolerance_cm: float = Field(0.25, description="Dung sai thụt đầu dòng (cm)")
    alignment: str = Field("JUSTIFY", description="Căn lề đoạn văn (JUSTIFY, LEFT, CENTER, RIGHT)")

class HeadingLevelRule(BaseModel):
    level: int = Field(..., description="Cấp đề mục: 1 (Heading 1), 2 (Heading 2), 3 (Heading 3)")
    title_pattern: Optional[str] = Field(None, description="Regex nhận diện đề mục, ví dụ ^\\d+\\.\\d+")
    font_family: List[str] = Field(default_factory=lambda: ["Times New Roman"])
    font_size_pt: float = Field(13.0)
    bold: bool = Field(True)
    italic: bool = Field(False)
    uppercase: bool = Field(False)
    alignment: str = Field("LEFT", description="LEFT | CENTER | RIGHT")
    indent_cm: float = Field(0.0, description="Thụt lề tiêu đề")

class CaptionRule(BaseModel):
    table_caption_position: str = Field("ABOVE", description="Vị trí tên bảng: ABOVE | BELOW")
    table_caption_font_size_pt: float = Field(12.0)
    table_caption_bold: bool = Field(False)
    table_caption_alignment: str = Field("LEFT", description="LEFT | CENTER")
    
    figure_caption_position: str = Field("BELOW", description="Vị trí tên hình: BELOW | ABOVE")
    figure_caption_font_size_pt: float = Field(12.0)
    figure_caption_bold: bool = Field(False)
    figure_caption_alignment: str = Field("CENTER", description="CENTER | LEFT")
    
    note_font_size_pt: float = Field(10.0, description="Cỡ chữ nguồn / ghi chú")
    note_italic: bool = Field(True)

class CitationRule(BaseModel):
    style: str = Field("IEEE", description="IEEE | APA | FOOTNOTE")
    in_text_pattern: str = Field(r"\[(\d+(?:\s*[-–—]\s*\d+)?(?:\s*,\s*\d+(?:\s*[-–—]\s*\d+)?)*)\]", description="Regex trích dẫn trong bài")
    check_unused_references: bool = Field(True, description="Kiểm tra tài liệu tham khảo không dùng đến")
    check_missing_citations: bool = Field(True, description="Kiểm tra trích dẫn thiếu trong danh mục")
    check_alphabetical_order: bool = Field(False, description="Kiểm tra thứ tự bảng chữ cái ABC (đối với APA)")
    check_numbering_order: bool = Field(True, description="Kiểm tra số thứ tự liên tục (đối với IEEE)")
    hanging_indent_cm: float = Field(1.0, description="Thụt đầu dòng treo ở danh mục tham khảo")

class InspectionRuleConfig(BaseModel):
    id: str = Field(..., description="Mã định danh duy nhất của preset")
    name: str = Field(..., description="Tên hiển thị của quy chuẩn/khoa")
    description: str = Field("", description="Mô tả chi tiết quy định áp dụng")
    faculty: str = Field("", description="Khoa/Trường/Bộ môn áp dụng")
    paper_size: str = Field("A4", description="Khổ giấy quy chuẩn")
    orientation: str = Field("PORTRAIT", description="PORTRAIT | LANDSCAPE")
    page_margin: MarginRule = Field(default_factory=MarginRule)
    body_text: TypographyRule = Field(default_factory=TypographyRule)
    headings: List[HeadingLevelRule] = Field(default_factory=list)
    caption: CaptionRule = Field(default_factory=CaptionRule)
    citation: CitationRule = Field(default_factory=CitationRule)
