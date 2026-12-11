import re
from typing import List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, StrictStr, field_validator


class _StrictRuleModel(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)


def _validate_non_empty_fonts(fonts: List[str]) -> List[str]:
    cleaned = [f.strip() for f in fonts if isinstance(f, str) and f.strip()]
    if not cleaned:
        raise ValueError("Danh sách phông chữ phải có ít nhất một giá trị hợp lệ.")
    return cleaned


def _validate_regex_pattern(pattern: Optional[str]) -> Optional[str]:
    if pattern is None:
        return None
    if not pattern.strip():
        raise ValueError("Biểu thức regex không được để trống.")
    try:
        re.compile(pattern)
    except re.error as exc:
        raise ValueError(f"Biểu thức regex không hợp lệ: {exc}") from exc
    return pattern


class MarginRule(_StrictRuleModel):
    top_cm: float = Field(2.5, ge=0, le=20, description="Lề trên (cm)")
    bottom_cm: float = Field(2.5, ge=0, le=20, description="Lề dưới (cm)")
    left_cm: float = Field(3.5, ge=0, le=20, description="Lề trái đóng gáy (cm)")
    right_cm: float = Field(2.0, ge=0, le=20, description="Lề phải (cm)")
    tolerance_cm: float = Field(0.15, ge=0, le=5, description="Dung sai cho phép lệch (cm)")


class TypographyRule(_StrictRuleModel):
    font_family: List[str] = Field(default_factory=lambda: ["Times New Roman"], min_length=1, description="Danh sách phông chữ hợp lệ")
    font_size_pt: float = Field(13.0, gt=0, le=144, description="Cỡ chữ chính (pt)")
    font_size_tolerance_pt: float = Field(0.5, ge=0, le=20, description="Dung sai cỡ chữ (pt)")
    line_spacing_type: Literal["MULTIPLE", "EXACT", "AT_LEAST", "SINGLE"] = Field("MULTIPLE", description="MULTIPLE | EXACT | AT_LEAST | SINGLE")
    line_spacing_value: float = Field(1.2, gt=0, le=10, description="Khoảng cách dòng (ví dụ 1.2 lines hoặc 1.3 lines)")
    line_spacing_tolerance: float = Field(0.1, ge=0, le=5, description="Dung sai dãn dòng")
    space_before_pt: float = Field(6.0, ge=0, le=144, description="Dãn đoạn trước (pt)")
    space_after_pt: float = Field(0.0, ge=0, le=144, description="Dãn đoạn sau (pt)")
    spacing_tolerance_pt: float = Field(2.0, ge=0, le=36, description="Dung sai dãn đoạn (pt)")
    first_line_indent_cm: float = Field(1.0, ge=0, le=10, description="Thụt đầu dòng đoạn văn (cm)")
    indent_tolerance_cm: float = Field(0.25, ge=0, le=5, description="Dung sai thụt đầu dòng (cm)")
    alignment: Literal["JUSTIFY", "LEFT", "CENTER", "RIGHT"] = Field("JUSTIFY", description="Căn lề đoạn văn (JUSTIFY, LEFT, CENTER, RIGHT)")

    @field_validator("font_family")
    @classmethod
    def check_font_family(cls, v: List[str]) -> List[str]:
        return _validate_non_empty_fonts(v)


class HeadingLevelRule(_StrictRuleModel):
    level: int = Field(..., ge=0, le=8, description="Cấp đề mục: 0 (Heading 1), 1 (Heading 2), ...")
    title_pattern: Optional[str] = Field(None, description="Regex nhận diện đề mục, ví dụ ^\\d+\\.\\d+")
    font_family: List[str] = Field(default_factory=lambda: ["Times New Roman"], min_length=1)
    font_size_pt: float = Field(13.0, gt=0, le=144)
    bold: bool = Field(True)
    italic: bool = Field(False)
    uppercase: bool = Field(False)
    alignment: Literal["LEFT", "CENTER", "RIGHT", "JUSTIFY"] = Field("LEFT", description="LEFT | CENTER | RIGHT | JUSTIFY")
    indent_cm: float = Field(0.0, ge=0, le=10, description="Thụt lề tiêu đề")

    @field_validator("font_family")
    @classmethod
    def check_font_family(cls, v: List[str]) -> List[str]:
        return _validate_non_empty_fonts(v)

    @field_validator("title_pattern")
    @classmethod
    def check_title_pattern(cls, v: Optional[str]) -> Optional[str]:
        return _validate_regex_pattern(v)


class CaptionRule(_StrictRuleModel):
    table_caption_position: Literal["ABOVE", "BELOW"] = Field("ABOVE", description="Vị trí tên bảng: ABOVE | BELOW")
    table_caption_font_size_pt: float = Field(12.0, gt=0, le=144)
    table_caption_bold: bool = Field(False)
    table_caption_alignment: Literal["LEFT", "CENTER", "RIGHT"] = Field("LEFT", description="LEFT | CENTER")

    figure_caption_position: Literal["BELOW", "ABOVE"] = Field("BELOW", description="Vị trí tên hình: BELOW | ABOVE")
    figure_caption_font_size_pt: float = Field(12.0, gt=0, le=144)
    figure_caption_bold: bool = Field(False)
    figure_caption_alignment: Literal["CENTER", "LEFT", "RIGHT"] = Field("CENTER", description="CENTER | LEFT")

    note_font_size_pt: float = Field(10.0, gt=0, le=144, description="Cỡ chữ nguồn / ghi chú")
    note_italic: bool = Field(True)


class CitationRule(_StrictRuleModel):
    style: Literal["IEEE", "APA", "FOOTNOTE"] = Field("IEEE", description="IEEE | APA | FOOTNOTE")
    in_text_pattern: str = Field(r"\[(\d+(?:\s*[-–—]\s*\d+)?(?:\s*,\s*\d+(?:\s*[-–—]\s*\d+)?)*)\]", description="Regex trích dẫn trong bài")
    check_unused_references: bool = Field(True, description="Kiểm tra tài liệu tham khảo không dùng đến")
    check_missing_citations: bool = Field(True, description="Kiểm tra trích dẫn thiếu trong danh mục")
    check_alphabetical_order: bool = Field(False, description="Kiểm tra thứ tự bảng chữ cái ABC (đối với APA)")
    check_numbering_order: bool = Field(True, description="Kiểm tra số thứ tự liên tục (đối với IEEE)")
    hanging_indent_cm: float = Field(1.0, ge=0, le=10, description="Thụt đầu dòng treo ở danh mục tham khảo")

    @field_validator("in_text_pattern")
    @classmethod
    def check_in_text_pattern(cls, v: str) -> str:
        if not v:
            return ""
        return _validate_regex_pattern(v) or ""


class HeadingNumberingConfig(_StrictRuleModel):
    mode: Literal["preserve", "auto"] = "preserve"
    prefix: StrictStr = Field("Chương", max_length=32)
    style: Literal["arabic", "roman", "alpha"] = "arabic"
    separator: Literal[".", ":", " ", ""] = "."


class InspectionRuleConfig(_StrictRuleModel):
    id: str = Field(..., min_length=1, description="Mã định danh duy nhất của preset")
    name: str = Field(..., min_length=1, description="Tên hiển thị của quy chuẩn/khoa")
    description: str = Field("", description="Mô tả chi tiết quy định áp dụng")
    faculty: str = Field("", description="Khoa/Trường/Bộ môn áp dụng")
    paper_size: Literal["A4", "LETTER"] = Field("A4", description="Khổ giấy quy chuẩn")
    orientation: Literal["PORTRAIT", "LANDSCAPE"] = Field("PORTRAIT", description="PORTRAIT | LANDSCAPE")
    page_margin: MarginRule = Field(default_factory=MarginRule)
    body_text: TypographyRule = Field(default_factory=TypographyRule)
    headings: List[HeadingLevelRule] = Field(default_factory=list, min_length=1)
    caption: CaptionRule = Field(default_factory=CaptionRule)
    citation: CitationRule = Field(default_factory=CitationRule)

    @field_validator("paper_size", "orientation", mode="before")
    @classmethod
    def normalize_uppercase_enums(cls, v):
        return v.strip().upper() if isinstance(v, str) else v
