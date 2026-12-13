// shared UI constants and DOM/format helpers

const DUAL_PANE_MIN_WIDTH = 1200;

const KNOWN_PRESET_NAMES = {
    ctu_cict: "Trường CNTT & TT - ĐH Cần Thơ (CICT)",
    ctu_kinhte: "Trường Kinh tế - ĐH Cần Thơ (CSE)",
    ctu_luat: "Khoa Luật - ĐH Cần Thơ",
    ctu_moitruong: "Khoa Môi trường & TNTN - ĐH Cần Thơ"
};

const CATEGORY_DISPLAY_NAMES = {
    vi: {
        PAGE_MARGIN: "Lề trang",
        TYPOGRAPHY: "Phông chữ",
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
        TYPOGRAPHY_ALIGNMENT_INVALID: "Sai căn lề",
        TYPOGRAPHY_LINE_SPACING_INVALID: "Sai dãn dòng",
        TYPOGRAPHY_SPACE_BEFORE_INVALID: "Sai khoảng cách trước đoạn",
        TYPOGRAPHY_SPACE_AFTER_INVALID: "Sai khoảng cách sau đoạn",
        TYPOGRAPHY_INDENT_INVALID: "Sai thụt đầu dòng",
        TYPOGRAPHY_FONT_INVALID: "Sai phông chữ",
        TYPOGRAPHY_SIZE_INVALID: "Sai cỡ chữ",
        HEADING_STYLE_NOT_ASSIGNED: "Chưa gán Style",
        HEADING_HIERARCHY_SKIPPED_LEVEL: "Nhảy cấp tiêu đề",
        HEADING_FONT_INVALID: "Sai phông tiêu đề",
        HEADING_SIZE_INVALID: "Sai cỡ chữ tiêu đề",
        HEADING_ALIGNMENT_INVALID: "Sai căn lề tiêu đề",
        HEADING_BOLD_INVALID: "Chưa in đậm tiêu đề",
        HEADING_NUMBERING_DUPLICATE: "Trùng số tiêu đề",
        HEADING_NUMBERING_SKIPPED: "Nhảy số tiêu đề",
        HEADING_NUMBERING_ORDER_INVALID: "Sai thứ tự số tiêu đề",
        CAPTION_TABLE_POSITION_INVALID: "Sai vị trí tên bảng",
        CAPTION_TABLE_MISSING: "Thiếu tên bảng",
        CAPTION_FIGURE_POSITION_INVALID: "Sai vị trí tên hình",
        CAPTION_FIGURE_MISSING: "Thiếu tên hình",
        CAPTION_FORMAT_INVALID: "Sai định dạng tên bảng/hình",
        CAPTION_NOTE_FORMAT_INVALID: "Sai định dạng dòng nguồn",
        CAPTION_TABLE_NUMBERING_DUPLICATE: "Trùng số thứ tự bảng",
        CAPTION_TABLE_NUMBERING_SKIPPED: "Nhảy số thứ tự bảng",
        CAPTION_FIGURE_NUMBERING_DUPLICATE: "Trùng số thứ tự hình",
        CAPTION_FIGURE_NUMBERING_SKIPPED: "Nhảy số thứ tự hình",
        BIBLIOGRAPHY_SECTION_MISSING: "Thiếu mục Tài liệu tham khảo",
        CITATION_MISSING_IN_BIBLIOGRAPHY: "Trích dẫn thiếu trong danh mục",
        CITATION_UNUSED_REFERENCE: "Tài liệu chưa được trích dẫn",
        CITATION_UNUSED_IN_BODY: "Tài liệu chưa được trích dẫn",
        CITATION_NUMBERING_ORDER_INVALID: "Sai thứ tự trích dẫn",
        CITATION_APA_ALPHABETICAL_ORDER_INVALID: "Sai thứ tự A-Z APA",
        CITATION_FOOTNOTE_MISSING: "Thiếu Footnote",
        CITATION_FOOTNOTE_EMPTY: "Footnote rỗng"
    }
};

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
