/**
 * Internationalization (i18n) module:
 * Supports Vietnamese (vi) and English (en) with live UI language switching.
 */

const translations = {
    vi: {
        // App brand & navigation
        appTitle: "Kiểm tra Định dạng Tài liệu",
        appSubtitle: "Trường Đại học Cần Thơ • Chuẩn hóa Báo cáo & Khóa luận",
        navHome: "Trang chủ",
        navHistory: "Lịch sử",
        navSettings: "Cài đặt",
        pageTitle: "Kiểm tra Định dạng Tài liệu - Đại học Cần Thơ",

        // Preset unified selector
        btnPreset: "Quy chuẩn",
        presetModalTitle: "Chọn Bộ Quy Chuẩn Định Dạng",
        presetSystemSection: "Quy chuẩn mặc định các Khoa / Trường",
        presetCustomSection: "Quy chuẩn tùy chỉnh của bạn",
        btnCreateCustomPreset: "+ Tạo quy chuẩn tùy chỉnh mới",

        // Settings modal
        settingsModalTitle: "Cài đặt Giao diện & Ngôn ngữ",
        settingThemeTitle: "Chế độ giao diện",
        themeSystem: "Hệ thống",
        themeLight: "Sáng",
        themeDark: "Tối",
        settingLangTitle: "Ngôn ngữ hiển thị",
        langVi: "Tiếng Việt",
        langEn: "English",

        // Welcome screen
        dropzoneTitle: "Nhấp để chọn hoặc kéo thả file",
        dropzoneHint: "Hỗ trợ file Microsoft Word (.docx) dung lượng dưới 30MB",
        featStyleTitle: "Cây phân cấp Styles",
        featStyleDesc: "Kiểm tra Normal vs Heading 1-3",
        featMarginTitle: "Căn lề đóng gáy",
        featMarginDesc: "Kiểm tra lề 4 phía và dãn dòng",
        featCitationTitle: "Đối soát Trích dẫn",
        featCitationDesc: "Đối chiếu trích dẫn IEEE / APA",
        featAutofixTitle: "Tự động chuẩn hóa",
        featAutofixDesc: "Tự động sửa định dạng và tải về file mới",

        // Results screen header
        presetLabel: "Quy chuẩn",
        errorsLabel: "lỗi",
        warningsLabel: "cảnh báo",
        passedBadge: "ĐẠT CHUẨN",
        failedBadge: "CÓ LỖI",
        btnAutoFix: "Tự động sửa lỗi",
        btnAutoFixStylesOnly: "Chỉ chuẩn hóa Styles",
        btnAutoFixStylesOnlyTitle: "Chỉ cấu hình Styles và Danh mục đa cấp (Multilevel list) vào file, giữ nguyên 100% nội dung văn bản",
        btnDownloadFixed: "Tải file đã sửa",
        btnDownloadAnnotated: "Tải bản nhận xét lỗi",
        btnDownloadHistoryOriginal: "Tải file gốc",
        btnChangeFile: "Đổi file",
        stagingTitle: "Tài liệu đã sẵn sàng kiểm tra",
        stagingPresetLabel: "Quy chuẩn định dạng áp dụng:",
        btnStagingCreateCustom: "Tạo quy chuẩn tùy chỉnh",
        btnChangePreset: "Đổi quy chuẩn",
        stagingQuickSwitch: "Chuyển nhanh quy chuẩn:",
        presetDefaultBadge: "Mặc định",
        presetCustomBadge: "Tùy chỉnh",
        stagingScopeLabel: "Nội dung kiểm tra:",
        checkScopeFormat: "Kiểm tra định dạng",
        checkScopeFormatDesc: "Lề trang, phông chữ, đề mục Styles, bảng & hình",
        checkScopeCitation: "Đối soát trích dẫn nguồn",
        checkScopeCitationDesc: "Đối chiếu trích dẫn trong bài và danh mục tham khảo",
        alertSelectAtLeastOneScope: "Vui lòng chọn ít nhất một nội dung kiểm tra.",
        btnStartInspection: "Bắt đầu quét kiểm tra",
        btnChangeStagedFile: "Chọn file khác",

        // Mobile tabs
        mobileTabPreview: "Xem trước văn bản",
        mobileTabIssues: "Danh sách vấn đề",

        // Document preview panel
        previewHeaderTitle: "Xem trước văn bản (Trang A4)",
        previewHeaderHint: "Bấm vào bất kỳ lỗi nào bên phải để cuộn tới vị trí trên văn bản",
        outlineTitle: "Mục lục",
        noOutline: "Không có đề mục Heading nào.",

        // Issues panel
        issuesHeaderTitle: "Chi tiết vấn đề phát hiện",
        issuesSuffix: "vấn đề",
        filterAll: "Tất cả",
        filterPageMargin: "Lề trang",
        filterTypography: "Phông chữ",
        filterHeading: "Đề mục",
        filterCaption: "Bảng & Hình",
        filterCitation: "Trích dẫn",
        catPageMargin: "Lề trang",
        catTypography: "Phông chữ",
        catHeading: "Đề mục",
        catCaption: "Bảng & Hình",
        catCitation: "Trích dẫn",
        noIssuesInCategory: "Không phát hiện vấn đề nào trong danh mục này.",
        btnLocate: "Xem vị trí",
        severityError: "Lỗi",
        severityWarning: "Cảnh báo",
        selectAllLabel: "Chọn tất cả",
        btnDeselectAll: "Bỏ chọn tất cả",
        btnSelectErrorsOnly: "Chỉ chọn Lỗi",
        selectedBadge: "Đã chọn",
        alertSelectAtLeastOne: "Vui lòng chọn ít nhất 1 mục cần sửa trước khi bấm Tự động sửa.",

        // History modal & page
        historyTitle: "Lịch sử kiểm tra",
        historySubtitle: "Danh sách các tài liệu đã được kiểm tra trên thiết bị này",
        historyDesc: "Dữ liệu được lưu an toàn trong trình duyệt của bạn.",
        historyEmpty: "Chưa có lịch sử kiểm tra nào được lưu.",
        historyEmptyHint: "Các lần kiểm tra sẽ tự động lưu trong trình duyệt.",
        historyLoading: "Đang tải lịch sử...",
        historyStorageUsage: "Dung lượng lưu trữ:",
        btnClearAllHistory: "Xóa tất cả lịch sử",
        confirmClearAllHistory: "Bạn có chắc chắn muốn xóa toàn bộ lịch sử kiểm tra trong trình duyệt không?",
        btnReview: "Xem lại",
        btnDelete: "Xóa",
        btnClose: "Đóng",
        confirmDeleteHistory: "Xóa lịch sử bài kiểm tra",

        // Custom preset modal
        customPresetTitle: "Tạo Bộ Quy Chuẩn Tùy Chỉnh",
        cpNameLabel: "Tên quy chuẩn:",
        cpNamePlaceholder: "Ví dụ: Quy chuẩn Luận văn Thầy Nam 2026",
        cpSectionMargins: "1. Căn lề trang (cm)",
        cpTopMarginLabel: "Lề Trên (cm)",
        cpBottomMarginLabel: "Lề Dưới (cm)",
        cpLeftMarginLabel: "Lề Trái (cm)",
        cpRightMarginLabel: "Lề Phải (cm)",
        cpSectionBody: "2. Định dạng Chính văn (Normal / Body)",
        cpFontLabel: "Phông chữ",
        cpFontSizeLabel: "Cỡ chữ chính (pt)",
        cpLineSpacingLabel: "Dãn dòng (lines)",
        cpFirstLineIndent: "Thụt đầu dòng (cm)",
        cpAlignment: "Căn lề đoạn văn",
        cpSectionHeadings: "3. Định dạng Đề mục / Tiêu đề (Headings)",
        cpLevelsCountLabel: "Số cấp quy định:",
        cpH1Title: "Tiêu đề cấp 1 (Heading 1 / Chương)",
        cpH2Title: "Tiêu đề cấp 2 (Heading 2 / Đề mục 1.1)",
        cpH3Title: "Tiêu đề cấp 3 (Heading 3 / Đề mục 1.1.1)",
        cpH4Title: "Tiêu đề cấp 4 (Heading 4 / Đề mục 1.1.1.1)",
        cpH5Title: "Tiêu đề cấp 5 (Heading 5 / Đề mục 1.1.1.1.1)",
        cpBold: "In đậm",
        cpItalic: "In nghiêng",
        cpUppercase: "In hoa",
        cpSectionCitation: "4. Kiểu trích dẫn tài liệu tham khảo",
        btnCancel: "Hủy",
        btnSavePreset: "Lưu Quy chuẩn",
        alertPresetSaved: "Đã lưu thành công bộ quy chuẩn vào trình duyệt!",

        // Heading numbering modal
        btnHeadingNumbering: "Đánh số đề mục",
        headingNumberingModalTitle: "Tùy chọn Đánh số Tiêu đề",
        hnModePreserve: "Giữ nguyên câu chữ gốc (Không tự thêm số/chữ)",
        hnModeAuto: "Tự động đánh số theo mẫu",
        hnPrefixLabel: "Tiền tố Cấp 1:",
        hnStyleLabel: "Kiểu đánh số:",
        hnSeparatorLabel: "Dấu phân cách:",
        hnPreviewTitle: "Xem trước kết quả áp dụng:",
        hnBtnApply: "Lưu tùy chọn",
        hnBtnCancel: "Hủy",
        alertHnSaved: "Đã lưu tùy chọn đánh số tiêu đề!",

        // Loading messages
        loadingAnalyzing: "Đang tải file và phân tích cấu trúc tài liệu...",
        loadingAutoFix: "Đang tự động chuẩn hóa định dạng văn bản...",
        loadingAutoFixStylesOnly: "Đang chuẩn hóa bộ Styles & Danh mục đa cấp trong file...",
        loadingProcessing: "Đang xử lý tài liệu...",

        // Alerts
        alertDocxOnly: "Hệ thống chỉ hỗ trợ phân tích định dạng Microsoft Word (.docx).",
        alertFileSizeLimit: "Dung lượng file vượt quá giới hạn 30MB. Vui lòng nén hoặc giảm dung lượng ảnh trong tài liệu trước khi tải lên!",
        alertInspectError: "Lỗi khi kiểm tra tài liệu: ",
        alertAutoFixError: "Lỗi khi tự động sửa: ",
        alertAutoFixSuccess: "Đã tự động sửa định dạng thành công!",
        alertAutoFixStylesSuccess: "Đã chuẩn hóa Styles và Danh mục đa cấp thành công mà không thay đổi nội dung văn bản!"
    },
    en: {
        // App brand & navigation
        appTitle: "Academic Document Inspector",
        appSubtitle: "Can Tho University • Thesis & Report Verification",
        navHome: "Home",
        navHistory: "History",
        navSettings: "Settings",
        pageTitle: "Academic Document Inspector - Can Tho University",

        // Preset unified selector
        btnPreset: "Preset",
        presetModalTitle: "Select Formatting Preset",
        presetSystemSection: "Default Faculty Presets",
        presetCustomSection: "Your Custom Presets",
        btnCreateCustomPreset: "+ Create Custom Preset",

        // Settings modal
        settingsModalTitle: "Interface & Language Settings",
        settingThemeTitle: "Theme Mode",
        themeSystem: "System",
        themeLight: "Light",
        themeDark: "Dark",
        settingLangTitle: "Display Language",
        langVi: "Tiếng Việt",
        langEn: "English",

        // Welcome screen
        dropzoneTitle: "Click to select or drag & drop",
        dropzoneHint: "Supports Microsoft Word (.docx) files up to 30MB",
        featStyleTitle: "Style Hierarchy",
        featStyleDesc: "Inspect Normal vs Heading 1-3",
        featMarginTitle: "Margins & Gutter",
        featMarginDesc: "Inspect 4-side margins & line spacing",
        featCitationTitle: "Citation Check",
        featCitationDesc: "Verify IEEE / APA citation integrity",
        featAutofixTitle: "Auto-Standardize",
        featAutofixDesc: "Auto-correct formatting and download clean DOCX",

        // Results screen header
        presetLabel: "Preset",
        errorsLabel: "errors",
        warningsLabel: "warnings",
        passedBadge: "PASSED",
        failedBadge: "ISSUES FOUND",
        btnAutoFix: "AutoFix Formatting",
        btnAutoFixStylesOnly: "Normalize Styles Only",
        btnAutoFixStylesOnlyTitle: "Only configure Styles and Multilevel lists in the file, keeping 100% of document content unchanged",
        btnDownloadFixed: "Download Fixed File",
        btnDownloadAnnotated: "Download Annotated Report",
        btnDownloadHistoryOriginal: "Download Original",
        btnChangeFile: "Change File",
        stagingTitle: "Document Ready for Inspection",
        stagingPresetLabel: "Applied Formatting Preset:",
        btnStagingCreateCustom: "Create Custom Preset",
        btnChangePreset: "Change Preset",
        stagingQuickSwitch: "Quick switch preset:",
        presetDefaultBadge: "Default",
        presetCustomBadge: "Custom",
        stagingScopeLabel: "Inspection scope:",
        checkScopeFormat: "Format & Layout Check",
        checkScopeFormatDesc: "Margins, typography, heading styles, captions",
        checkScopeCitation: "Citation & Source Crosscheck",
        checkScopeCitationDesc: "Crosscheck in-text citations against bibliography (IEEE / APA)",
        alertSelectAtLeastOneScope: "Please select at least one inspection type.",
        btnStartInspection: "Start Inspection",
        btnChangeStagedFile: "Change File",

        // Mobile tabs
        mobileTabPreview: "Document Preview",
        mobileTabIssues: "Issues List",

        // Document preview panel
        previewHeaderTitle: "Document Preview (A4 Canvas)",
        previewHeaderHint: "Click any issue card on the right to jump directly to its position",
        outlineTitle: "Outline",
        noOutline: "No headings found in document.",

        // Issues panel
        issuesHeaderTitle: "Detected Formatting Issues",
        issuesSuffix: "issues",
        filterAll: "All",
        filterPageMargin: "Margins",
        filterTypography: "Typography",
        filterHeading: "Headings",
        filterCaption: "Tables & Figures",
        filterCitation: "Citations",
        catPageMargin: "Margins",
        catTypography: "Typography",
        catHeading: "Headings",
        catCaption: "Tables & Figures",
        catCitation: "Citations",
        noIssuesInCategory: "No issues detected in this category.",
        btnLocate: "Locate",
        severityError: "Error",
        severityWarning: "Warning",
        selectAllLabel: "Select All",
        btnDeselectAll: "Deselect All",
        btnSelectErrorsOnly: "Errors Only",
        selectedBadge: "Selected",
        alertSelectAtLeastOne: "Please select at least 1 issue to fix before running AutoFix.",

        // History modal & page
        historyTitle: "Inspection History",
        historySubtitle: "Documents inspected and formatted on this device",
        historyDesc: "All records are securely stored locally in your browser.",
        historyEmpty: "No inspection history saved yet.",
        historyEmptyHint: "Completed inspections will automatically appear here.",
        historyLoading: "Loading history...",
        historyStorageUsage: "Storage used:",
        btnClearAllHistory: "Clear All History",
        confirmClearAllHistory: "Are you sure you want to clear all inspection history in this browser?",
        btnReview: "Review",
        btnDelete: "Delete",
        btnClose: "Close",
        confirmDeleteHistory: "Delete inspection record for",

        // Custom preset modal
        customPresetTitle: "Create Custom Formatting Preset",
        cpNameLabel: "Preset Name:",
        cpNamePlaceholder: "e.g. Master Thesis Guidelines 2026",
        cpSectionMargins: "1. Page Margins (cm)",
        cpTopMarginLabel: "Top Margin (cm)",
        cpBottomMarginLabel: "Bottom Margin (cm)",
        cpLeftMarginLabel: "Left Margin (cm)",
        cpRightMarginLabel: "Right Margin (cm)",
        cpSectionBody: "2. Body Text Formatting (Normal / Body)",
        cpFontLabel: "Font Family",
        cpFontSizeLabel: "Body Font Size (pt)",
        cpLineSpacingLabel: "Line Spacing (lines)",
        cpFirstLineIndent: "First Line Indent (cm)",
        cpAlignment: "Paragraph Alignment",
        cpSectionHeadings: "3. Heading Formatting (Headings)",
        cpLevelsCountLabel: "Heading levels:",
        cpH1Title: "Level 1 Heading (Heading 1 / Chapter)",
        cpH2Title: "Level 2 Heading (Heading 2 / 1.1)",
        cpH3Title: "Level 3 Heading (Heading 3 / 1.1.1)",
        cpH4Title: "Level 4 Heading (Heading 4 / 1.1.1.1)",
        cpH5Title: "Level 5 Heading (Heading 5 / 1.1.1.1.1)",
        cpBold: "Bold",
        cpItalic: "Italic",
        cpUppercase: "Uppercase",
        cpSectionCitation: "4. Citation Style",
        btnCancel: "Cancel",
        btnSavePreset: "Save Preset",
        alertPresetSaved: "Successfully saved custom preset to browser storage!",

        // Heading numbering modal
        btnHeadingNumbering: "Heading Numbering",
        headingNumberingModalTitle: "Heading Numbering Options",
        hnModePreserve: "Preserve original text (Do not add numbers)",
        hnModeAuto: "Auto-number headings with prefix & style",
        hnPrefixLabel: "Heading 1 Prefix:",
        hnStyleLabel: "Numbering Style:",
        hnSeparatorLabel: "Separator:",
        hnPreviewTitle: "Live Preview:",
        hnBtnApply: "Apply Settings",
        hnBtnCancel: "Cancel",
        alertHnSaved: "Heading numbering options applied!",

        // Loading messages
        loadingAnalyzing: "Uploading and analyzing document structure...",
        loadingAutoFix: "Automatically fixing document formatting...",
        loadingAutoFixStylesOnly: "Normalizing document Styles & Multilevel lists...",
        loadingProcessing: "Processing document...",

        // Alerts
        alertDocxOnly: "Only Microsoft Word (.docx) files are supported.",
        alertFileSizeLimit: "File size exceeds 30MB limit. Please compress images before uploading.",
        alertInspectError: "Document inspection error: ",
        alertAutoFixError: "AutoFix error: ",
        alertAutoFixSuccess: "Document formatting fixed successfully!",
        alertAutoFixStylesSuccess: "Successfully normalized Styles and Multilevel lists without touching document content!"
    }
};

class I18nManager {
    constructor() {
        this.currentLang = "vi";
    }

    /**
     * Initialize language from localStorage (ui_settings) or fallback to 'vi'.
     */
    init() {
        try {
            const raw = localStorage.getItem("ui_settings");
            if (raw) {
                const settings = JSON.parse(raw);
                if (settings.lang === "en" || settings.lang === "vi") {
                    this.currentLang = settings.lang;
                }
            }
        } catch (e) {
            this.currentLang = "vi";
        }
        this.applyTranslations();
    }

    /**
     * Get current active language code.
     * @returns {string} 'vi' | 'en'
     */
    getLanguage() {
        return this.currentLang;
    }

    /**
     * Translate key into current language.
     * @param {string} key
     * @param {string} [fallback]
     * @returns {string}
     */
    t(key, fallback = "") {
        const langData = translations[this.currentLang] || translations.vi;
        if (langData && langData[key] !== undefined) {
            return langData[key];
        }
        const viData = translations.vi;
        if (viData && viData[key] !== undefined) {
            return viData[key];
        }
        return fallback || key;
    }

    /**
     * Switch language and update DOM.
     * @param {string} lang 'vi' | 'en'
     */
    setLanguage(lang) {
        if (lang !== "vi" && lang !== "en") return;
        this.currentLang = lang;

        // Persist to ui_settings
        if (window.presetStore) {
            window.presetStore.saveUISettings({ lang });
        } else {
            try {
                const raw = localStorage.getItem("ui_settings");
                const current = raw ? JSON.parse(raw) : {};
                current.lang = lang;
                localStorage.setItem("ui_settings", JSON.stringify(current));
            } catch (e) {}
        }

        this.applyTranslations();

        // Dispatch event for dynamic re-rendering
        window.dispatchEvent(new CustomEvent("languageChanged", { detail: { lang } }));
    }

    /**
     * Toggle between 'vi' and 'en'.
     */
    toggleLanguage() {
        const nextLang = this.currentLang === "vi" ? "en" : "vi";
        this.setLanguage(nextLang);
    }

    /**
     * Apply translations to all DOM elements with data-i18n attributes.
     */
    applyTranslations() {
        document.documentElement.lang = this.currentLang;

        // Update document title
        document.title = this.currentLang === "vi"
            ? "Kiểm tra Định dạng Tài liệu - Đại học Cần Thơ"
            : "Academic Document Inspector - Can Tho University";

        // Translate textContent
        document.querySelectorAll("[data-i18n]").forEach((el) => {
            const key = el.getAttribute("data-i18n");
            const translated = this.t(key);
            if (translated) {
                el.textContent = translated;
            }
        });

        // Translate placeholder
        document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
            const key = el.getAttribute("data-i18n-placeholder");
            const translated = this.t(key);
            if (translated) {
                el.placeholder = translated;
            }
        });

        // Translate title
        document.querySelectorAll("[data-i18n-title]").forEach((el) => {
            const key = el.getAttribute("data-i18n-title");
            const translated = this.t(key);
            if (translated) {
                el.title = translated;
            }
        });
    }
}

window.i18n = new I18nManager();
