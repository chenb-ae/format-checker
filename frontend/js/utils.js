// shared UI constants and DOM/format helpers

const DUAL_PANE_MIN_WIDTH = 1200;

const KNOWN_PRESET_NAMES = {
    ctu_cict: "Trường CNTT & TT - ĐH Cần Thơ (CICT)",
    ctu_kinhte: "Trường Kinh tế - ĐH Cần Thơ (CSE)",
    ctu_ktdien: "Khoa Kỹ thuật điện - Trường Bách khoa - ĐH Cần Thơ",
    ctu_luat: "Khoa Luật - ĐH Cần Thơ",
    ctu_moitruong: "Khoa Môi trường & TNTN - BM. QLMT & TNTN",
    ctu_sdh_q1799: "Khoa Sau đại học - ĐH Cần Thơ (QĐ 1799 — ThS/TS)",
    ctu_thuysan: "Trường Thủy sản - ĐH Cần Thơ",
    ctu_tndd: "Khoa Môi trường & TNTN - BM. Tài nguyên Đất đai (2026)"
};

const CATEGORY_DISPLAY_NAMES = {
    vi: {
        PAGE_MARGIN: "Lề trang",
        TYPOGRAPHY: "Chính văn",
        HEADING: "Đề mục",
        CAPTION: "Bảng & Hình",
        CITATION: "Trích dẫn"
    },
    en: {
        PAGE_MARGIN: "Margins",
        TYPOGRAPHY: "Typography",
        HEADING: "Headings",
        CAPTION: "Tables & Figures",
        CITATION: "Citations"
    }
};

const ISSUE_CODE_LABELS = {
    vi: {
        MARGIN_LEFT_INVALID: "Lệch lề trái",
        MARGIN_RIGHT_INVALID: "Lệch lề phải",
        MARGIN_TOP_INVALID: "Lệch lề trên",
        MARGIN_BOTTOM_INVALID: "Lệch lề dưới",
        PAGE_SIZE_INVALID: "Sai khổ giấy",
        PAGE_ORIENTATION_INVALID: "Sai hướng giấy",
        PAGE_NUMBER_ON_COVER: "Trang bìa có số trang",
        PAGE_NUMBER_MISSING: "Thiếu đánh số trang",
        PAGE_NUMBER_FORMAT_INVALID: "Sai định dạng số trang",
        PAGE_NUMBER_FRONT_MATTER_FORMAT_INVALID: "Số trang trước Chương 1 sai định dạng",
        PAGE_NUMBER_START_INVALID: "Chương 1 chưa bắt đầu lại từ trang 1",
        PAGE_NUMBER_SECTION_SPLIT_MISSING: "Chưa tách Section trước Chương 1",
        TYPOGRAPHY_ALIGNMENT_INVALID: "Sai căn lề",
        TYPOGRAPHY_LINE_SPACING_INVALID: "Sai dãn dòng",
        TYPOGRAPHY_SPACE_BEFORE_INVALID: "Sai khoảng cách trước đoạn",
        TYPOGRAPHY_SPACE_AFTER_INVALID: "Sai khoảng cách sau đoạn",
        TYPOGRAPHY_INDENT_INVALID: "Sai thụt đầu dòng",
        TYPOGRAPHY_FONT_INVALID: "Sai phông chữ",
        TYPOGRAPHY_SIZE_INVALID: "Sai cỡ chữ",
        HEADING_STYLE_NOT_ASSIGNED: "Chưa gán Style",
        HEADING_HIERARCHY_SKIPPED_LEVEL: "Nhảy cấp tiêu đề",
        HEADING_AMBIGUOUS_HIERARCHY: "Phân cấp đề mục mơ hồ",
        HEADING_MAX_LEVEL_EXCEEDED: "Vượt quá số cấp đề mục",
        HEADING_FONT_INVALID: "Sai phông tiêu đề",
        HEADING_SIZE_INVALID: "Sai cỡ chữ tiêu đề",
        HEADING_ALIGNMENT_INVALID: "Sai căn lề tiêu đề",
        HEADING_BOLD_INVALID: "Chưa in đậm tiêu đề",
        HEADING_ITALIC_INVALID: "Sai kiểu chữ nghiêng tiêu đề",
        HEADING_CASE_INVALID: "Sai kiểu chữ hoa/thường tiêu đề",
        HEADING_EMPTY_SECTION: "Đề mục không có nội dung",
        HEADING_UNNUMBERED_SECTION_HAS_PREFIX: "Mục đặc biệt không được đánh số",
        HEADING_NUMBERING_DUPLICATE: "Trùng số tiêu đề",
        HEADING_NUMBERING_SKIPPED: "Nhảy số tiêu đề",
        HEADING_NUMBERING_ORDER_INVALID: "Sai thứ tự số tiêu đề",
        HEADING_NUMBERING_OUT_OF_ORDER: "Sai thứ tự đánh số tiêu đề",
        HEADING_MANUAL_PAGE_BREAK_SPACES: "Đẩy trang bằng nhiều dòng trống",
        HEADING_CHAPTER_NEW_PAGE_MISSING: "Chương chưa ngắt trang mới",
        TOC_MANUAL_DETECTED: "Mục lục gõ thủ công",
        TOC_MISSING: "Thiếu mục lục tự động",
        MISSING_DOCUMENT_OUTLINE: "Thiếu cây đề mục (Outline)",
        ABBREVIATION_ORDER_INVALID: "Sai thứ tự A-Z danh mục viết tắt",
        CAPTION_TABLE_POSITION_INVALID: "Sai vị trí tên bảng",
        CAPTION_TABLE_MISSING: "Thiếu tên bảng",
        CAPTION_FIGURE_POSITION_INVALID: "Sai vị trí tên hình",
        CAPTION_FIGURE_MISSING: "Thiếu tên hình",
        CAPTION_FORMAT_INVALID: "Sai định dạng tên bảng/hình",
        CAPTION_NOTE_FORMAT_INVALID: "Sai định dạng dòng nguồn",
        CAPTION_TABLE_NUMBERING_DUPLICATE: "Trùng số thứ tự bảng",
        CAPTION_TABLE_NUMBERING_SKIPPED: "Nhảy số thứ tự bảng",
        CAPTION_TABLE_NUMBERING_OUT_OF_ORDER: "Sai thứ tự đánh số bảng",
        CAPTION_FIGURE_NUMBERING_DUPLICATE: "Trùng số thứ tự hình",
        CAPTION_FIGURE_NUMBERING_SKIPPED: "Nhảy số thứ tự hình",
        CAPTION_FIGURE_NUMBERING_OUT_OF_ORDER: "Sai thứ tự đánh số hình",
        BIBLIOGRAPHY_SECTION_MISSING: "Thiếu mục Tài liệu tham khảo",
        CITATION_MISSING_IN_BIBLIOGRAPHY: "Trích dẫn thiếu trong danh mục",
        CITATION_UNUSED_REFERENCE: "Tài liệu chưa được trích dẫn",
        CITATION_UNUSED_IN_BODY: "Tài liệu chưa được trích dẫn",
        CITATION_NUMBERING_ORDER_INVALID: "Sai thứ tự trích dẫn",
        CITATION_NUMBERING_DISCONTINUOUS: "Danh mục trích dẫn không liên tục",
        CITATION_NUMBERING_DUPLICATE: "Trùng số tài liệu tham khảo",
        CITATION_SOURCE_NOT_FOUND: "Không tìm thấy nguồn trích dẫn",
        CITATION_SOURCE_SUSPICIOUS: "Nguồn trích dẫn nghi vấn",
        CITATION_APA_ALPHABETICAL_ORDER_INVALID: "Sai thứ tự A-Z APA",
        CITATION_FOOTNOTE_MISSING: "Thiếu Footnote",
        CITATION_FOOTNOTE_EMPTY: "Footnote rỗng"
    },
    en: {
        MARGIN_LEFT_INVALID: "Invalid left margin",
        MARGIN_RIGHT_INVALID: "Invalid right margin",
        MARGIN_TOP_INVALID: "Invalid top margin",
        MARGIN_BOTTOM_INVALID: "Invalid bottom margin",
        PAGE_SIZE_INVALID: "Invalid paper size",
        PAGE_ORIENTATION_INVALID: "Invalid page orientation",
        PAGE_NUMBER_ON_COVER: "Page number on cover",
        PAGE_NUMBER_MISSING: "Missing page numbering",
        PAGE_NUMBER_FORMAT_INVALID: "Invalid page number format",
        PAGE_NUMBER_FRONT_MATTER_FORMAT_INVALID: "Invalid front-matter page number format",
        PAGE_NUMBER_START_INVALID: "Chapter 1 does not restart at page 1",
        PAGE_NUMBER_SECTION_SPLIT_MISSING: "Missing section break before Chapter 1",
        TYPOGRAPHY_ALIGNMENT_INVALID: "Invalid alignment",
        TYPOGRAPHY_LINE_SPACING_INVALID: "Invalid line spacing",
        TYPOGRAPHY_SPACE_BEFORE_INVALID: "Invalid spacing before",
        TYPOGRAPHY_SPACE_AFTER_INVALID: "Invalid spacing after",
        TYPOGRAPHY_INDENT_INVALID: "Invalid first-line indent",
        TYPOGRAPHY_FONT_INVALID: "Invalid font family",
        TYPOGRAPHY_SIZE_INVALID: "Invalid font size",
        HEADING_STYLE_NOT_ASSIGNED: "Heading style not assigned",
        HEADING_HIERARCHY_SKIPPED_LEVEL: "Skipped heading level",
        HEADING_AMBIGUOUS_HIERARCHY: "Ambiguous heading hierarchy",
        HEADING_MAX_LEVEL_EXCEEDED: "Max heading depth exceeded",
        HEADING_FONT_INVALID: "Invalid heading font",
        HEADING_SIZE_INVALID: "Invalid heading size",
        HEADING_ALIGNMENT_INVALID: "Invalid heading alignment",
        HEADING_BOLD_INVALID: "Heading not bold",
        HEADING_ITALIC_INVALID: "Invalid heading italic style",
        HEADING_CASE_INVALID: "Invalid heading letter case",
        HEADING_EMPTY_SECTION: "Empty heading section",
        HEADING_UNNUMBERED_SECTION_HAS_PREFIX: "Special heading should not be numbered",
        HEADING_NUMBERING_DUPLICATE: "Duplicate heading number",
        HEADING_NUMBERING_SKIPPED: "Skipped heading number",
        HEADING_NUMBERING_ORDER_INVALID: "Invalid heading number order",
        HEADING_NUMBERING_OUT_OF_ORDER: "Heading numbering out of order",
        HEADING_MANUAL_PAGE_BREAK_SPACES: "Manual blank-line page break",
        HEADING_CHAPTER_NEW_PAGE_MISSING: "Chapter missing new-page break",
        TOC_MANUAL_DETECTED: "Manual table of contents",
        TOC_MISSING: "Missing automatic TOC",
        MISSING_DOCUMENT_OUTLINE: "Missing document outline",
        ABBREVIATION_ORDER_INVALID: "Abbreviation list not alphabetical",
        CAPTION_TABLE_POSITION_INVALID: "Invalid table caption position",
        CAPTION_TABLE_MISSING: "Missing table caption",
        CAPTION_FIGURE_POSITION_INVALID: "Invalid figure caption position",
        CAPTION_FIGURE_MISSING: "Missing figure caption",
        CAPTION_FORMAT_INVALID: "Invalid caption format",
        CAPTION_NOTE_FORMAT_INVALID: "Invalid source note format",
        CAPTION_TABLE_NUMBERING_DUPLICATE: "Duplicate table number",
        CAPTION_TABLE_NUMBERING_SKIPPED: "Skipped table number",
        CAPTION_TABLE_NUMBERING_OUT_OF_ORDER: "Table numbering out of order",
        CAPTION_FIGURE_NUMBERING_DUPLICATE: "Duplicate figure number",
        CAPTION_FIGURE_NUMBERING_SKIPPED: "Skipped figure number",
        CAPTION_FIGURE_NUMBERING_OUT_OF_ORDER: "Figure numbering out of order",
        BIBLIOGRAPHY_SECTION_MISSING: "Missing bibliography section",
        CITATION_MISSING_IN_BIBLIOGRAPHY: "Citation missing in bibliography",
        CITATION_UNUSED_REFERENCE: "Uncited reference",
        CITATION_UNUSED_IN_BODY: "Uncited reference",
        CITATION_NUMBERING_ORDER_INVALID: "Invalid citation order",
        CITATION_NUMBERING_DISCONTINUOUS: "Discontinuous reference numbering",
        CITATION_NUMBERING_DUPLICATE: "Duplicate reference number",
        CITATION_SOURCE_NOT_FOUND: "Citation source not found",
        CITATION_SOURCE_SUSPICIOUS: "Suspicious citation source",
        CITATION_APA_ALPHABETICAL_ORDER_INVALID: "APA list not alphabetical",
        CITATION_FOOTNOTE_MISSING: "Missing footnote",
        CITATION_FOOTNOTE_EMPTY: "Empty footnote"
    }
};

function getIssueCodeLabel(code, isEn = false) {
    if (!code) return "";
    const dict = isEn ? ISSUE_CODE_LABELS.en : ISSUE_CODE_LABELS.vi;
    return (dict && dict[code]) || code;
}

function getCategoryDisplayName(cat) {
    if (!cat) return "";
    const norm = String(cat).toUpperCase();
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const dict = isEn ? CATEGORY_DISPLAY_NAMES.en : CATEGORY_DISPLAY_NAMES.vi;
    return dict[norm] || cat;
}

function showLoading(msg) {
    const overlay = document.getElementById("loadingOverlay");
    const msgEl = document.getElementById("loadingMessage");
    if (msgEl && msg) msgEl.textContent = msg;
    if (overlay) overlay.classList.remove("hidden");
}

function hideLoading() {
    const overlay = document.getElementById("loadingOverlay");
    if (overlay) overlay.classList.add("hidden");
}

function triggerFileDownload(blobOrResult, defaultFilename) {
    let blob = blobOrResult;
    let filename = defaultFilename;
    if (blobOrResult && blobOrResult.blob) {
        blob = blobOrResult.blob;
        if (blobOrResult.filename) {
            filename = blobOrResult.filename;
        }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || "document_chuan_hoa.docx";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return "0 KB";
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    return (bytes / 1024).toFixed(0) + " KB";
}

function stripExt(name) {
    if (!name) return "document";
    return name.replace(/\.[^/.]+$/, "");
}

function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
