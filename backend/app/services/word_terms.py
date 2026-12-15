import re
from typing import Optional

_QUOTED_TRANSLATABLE = {
    "Normal": "Bình thường",
    "Heading 1": "Đầu đề 1",
    "Heading 2": "Đầu đề 2",
    "Heading 3": "Đầu đề 3",
    "Heading 4": "Đầu đề 4",
    "Heading 5": "Đầu đề 5",
    "List Paragraph": "Đoạn của Danh sách",
    "Caption": "Chú thích",
    "Table Text": "Nội dung bảng",
    "JUSTIFY": "Căn đều",
    "CENTER": "Căn giữa",
    "LEFT": "Căn trái",
    "RIGHT": "Căn phải",
    "PORTRAIT": "Dọc",
    "LANDSCAPE": "Ngang",
    "UPPERCASE": "In hoa",
    "Bold": "In đậm",
    "Italic": "In nghiêng",
}

_EN_ENUM_TOKENS = {
    "JUSTIFY": "Justify",
    "CENTER": "Center",
    "LEFT": "Left",
    "RIGHT": "Right",
    "PORTRAIT": "Portrait",
    "LANDSCAPE": "Landscape",
    "UPPERCASE": "Uppercase",
}

_EN_ENUM_RE = re.compile(r"\b(JUSTIFY|CENTER|LEFT|RIGHT|PORTRAIT|LANDSCAPE|UPPERCASE)\b")

# longest-first replacements so multi-word Word commands match before single words
_TERM_REPLACEMENTS = [
    (re.compile(r"\bList Paragraph\b"), "Đoạn của Danh sách"),
    (re.compile(r"\bMultilevel List\b"), "Danh sách nhiều mức"),
    (re.compile(r"\bTable of Contents\b"), "Mục lục"),
    (re.compile(r"\bTable Text\b"), "Nội dung bảng"),
    (re.compile(r"\bFirst Line Indent\b"), "Thụt lề dòng đầu"),
    (re.compile(r"\bSpacing Before\b"), "Khoảng cách trước"),
    (re.compile(r"\bSpacing After\b"), "Khoảng cách sau"),
    (re.compile(r"\bLine Spacing\b"), "Giãn dòng"),
    (re.compile(r"\bCustom Margins\b"), "Lề Tùy chỉnh"),
    (re.compile(r"\bInsert Footnote\b"), "Chèn Chú thích cuối trang"),
    (re.compile(r"\bFont Size\b"), "Cỡ chữ"),
    (re.compile(r"\bAll Caps\b"), "Chữ hoa tất cả"),
    (re.compile(r"\bHeading\s+([1-5])([–-])([1-5])\b"), r"Đầu đề \1\2\3"),
    (re.compile(r"\bHeading\s+([1-5])\b"), r"Đầu đề \1"),
    (re.compile(r"\bHeadings?\b"), "Đầu đề"),
    (re.compile(r"\bWord\s+Styles?\b"), "Kiểu"),
    (re.compile(r"\bStyles?\b"), "Kiểu"),
    (re.compile(r"\bNormal\b"), "Bình thường"),
    (re.compile(r"\bCaption\b"), "Chú thích"),
    (re.compile(r"\bFootnote\b"), "Chú thích cuối trang"),
    (re.compile(r"\bHome\b"), "Trang đầu"),
    (re.compile(r"\bLayout\b"), "Bố trí"),
    (re.compile(r"\bReferences\b"), "Tham chiếu"),
    (re.compile(r"\bParagraph\b"), "Đoạn văn"),
    (re.compile(r"\bFont\b"), "Phông chữ"),
    (re.compile(r"\bAlignment\b"), "Căn lề"),
    (re.compile(r"\bMargins\b"), "Lề"),
    (re.compile(r"\bOrientation\b"), "Hướng"),
    (re.compile(r"\bSize\b"), "Kích cỡ"),
    (re.compile(r"\bJUSTIFY\b"), "Căn đều"),
    (re.compile(r"\bCENTER\b"), "Căn giữa"),
    (re.compile(r"\bLEFT\b"), "Căn trái"),
    (re.compile(r"\bRIGHT\b"), "Căn phải"),
    (re.compile(r"\b(?:PORTRAIT|Portrait)\b"), "Dọc"),
    (re.compile(r"\b(?:LANDSCAPE|Landscape)\b"), "Ngang"),
    (re.compile(r"\bUPPERCASE\b"), "In hoa"),
    (re.compile(r"\bBold\b"), "In đậm"),
    (re.compile(r"\bItalic\b"), "In nghiêng"),
]

_SINGLE_QUOTED_RE = re.compile(r"(?<!\w)'([^'\n]+)'(?!\w)")


def normalize_word_term_lang(lang: Optional[str]) -> str:
    """normalize requested Word terminology language to 'vi' or 'en'"""
    return "en" if (lang or "").strip().lower() == "en" else "vi"


def localize_word_terms(text: Optional[str], word_term_lang: str = "vi") -> str:
    """translate canonical English Word UI terms in text while protecting user snippets in single quotes"""
    if not text:
        return "" if text is None else text

    is_en = normalize_word_term_lang(word_term_lang) == "en"
    quoted_map = _EN_ENUM_TOKENS if is_en else _QUOTED_TRANSLATABLE

    # stash single-quoted spans so user snippets like 'Home Automation Systems' stay intact
    placeholders = []

    def _stash(match: re.Match) -> str:
        inner = match.group(1)
        idx = len(placeholders)
        if inner in quoted_map:
            placeholders.append(f"'{quoted_map[inner]}'")
        else:
            placeholders.append(match.group(0))
        return f"\x00QT{idx}\x00"

    masked = _SINGLE_QUOTED_RE.sub(_stash, text)
    if is_en:
        masked = _EN_ENUM_RE.sub(lambda m: _EN_ENUM_TOKENS.get(m.group(0), m.group(0)), masked)
    else:
        for pattern, repl in _TERM_REPLACEMENTS:
            masked = pattern.sub(repl, masked)

    for idx, val in enumerate(placeholders):
        masked = masked.replace(f"\x00QT{idx}\x00", val)
    return masked
