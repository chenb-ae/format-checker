// i18n dictionary, Word UI terms, and live UI switcher for vi and en

const WORD_TERMS = {
    vi: {
        styles: "Kiểu",
        style: "Kiểu",
        normal: "Bình thường",
        heading: "Đầu đề",
        heading1: "Đầu đề 1",
        heading2: "Đầu đề 2",
        heading3: "Đầu đề 3",
        heading4: "Đầu đề 4",
        heading5: "Đầu đề 5",
        headingRange: "Đầu đề 1–5",
        headingRange3: "Đầu đề 1–3",
        caption: "Chú thích",
        listParagraph: "Đoạn của Danh sách",
        tableText: "Nội dung bảng",
        multilevelList: "Danh sách nhiều mức",
        section: "phần",
        sections: "phần",
        toc: "Mục lục",
        comments: "nhận xét",
        commentsTitle: "Nhận xét",
        lineSpacing: "Giãn dòng",
        firstLineIndent: "Thụt lề dòng đầu",
        footnote: "Chú thích cuối trang",
        bold: "In đậm",
        italic: "In nghiêng",
        uppercase: "IN HOA",
        regular: "Thường",
        alignCenter: "Căn giữa",
        alignLeft: "Căn trái",
        alignRight: "Căn phải",
        alignJustify: "Căn đều"
    },
    en: {
        styles: "Styles",
        style: "Style",
        normal: "Normal",
        heading: "Heading",
        heading1: "Heading 1",
        heading2: "Heading 2",
        heading3: "Heading 3",
        heading4: "Heading 4",
        heading5: "Heading 5",
        headingRange: "Heading 1–5",
        headingRange3: "Heading 1–3",
        caption: "Caption",
        listParagraph: "List Paragraph",
        tableText: "Table Text",
        multilevelList: "Multilevel List",
        section: "Section",
        sections: "sections",
        toc: "Table of Contents",
        comments: "Comments",
        commentsTitle: "Comments",
        lineSpacing: "Line Spacing",
        firstLineIndent: "First Line Indent",
        footnote: "Footnote",
        bold: "Bold",
        italic: "Italic",
        uppercase: "UPPERCASE",
        regular: "Regular",
        alignCenter: "Center",
        alignLeft: "Left",
        alignRight: "Right",
        alignJustify: "Justify"
    }
};

const WORD_TERM_QUOTED_TRANSLATABLE = {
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
    "Italic": "In nghiêng"
};

// longest-first replacements mirroring backend word_terms.py
const WORD_TERM_REPLACEMENTS = [
    [/\bList Paragraph\b/g, "Đoạn của Danh sách"],
    [/\bMultilevel List\b/g, "Danh sách nhiều mức"],
    [/\bTable of Contents\b/g, "Mục lục"],
    [/\bTable Text\b/g, "Nội dung bảng"],
    [/\bFirst Line Indent\b/g, "Thụt lề dòng đầu"],
    [/\bSpacing Before\b/g, "Khoảng cách trước"],
    [/\bSpacing After\b/g, "Khoảng cách sau"],
    [/\bLine Spacing\b/g, "Giãn dòng"],
    [/\bCustom Margins\b/g, "Lề Tùy chỉnh"],
    [/\bInsert Footnote\b/g, "Chèn Chú thích cuối trang"],
    [/\bFont Size\b/g, "Cỡ chữ"],
    [/\bAll Caps\b/g, "Chữ hoa tất cả"],
    [/\bHeading\s+([1-5])([–-])([1-5])\b/g, "Đầu đề $1$2$3"],
    [/\bHeading\s+([1-5])\b/g, "Đầu đề $1"],
    [/\bHeadings?\b/g, "Đầu đề"],
    [/\bWord\s+Styles?\b/g, "Kiểu"],
    [/\bStyles?\b/g, "Kiểu"],
    [/\bNormal\b/g, "Bình thường"],
    [/\bCaption\b/g, "Chú thích"],
    [/\bFootnote\b/g, "Chú thích cuối trang"],
    [/\bHome\b/g, "Trang đầu"],
    [/\bLayout\b/g, "Bố trí"],
    [/\bReferences\b/g, "Tham chiếu"],
    [/\bParagraph\b/g, "Đoạn văn"],
    [/\bFont\b/g, "Phông chữ"],
    [/\bAlignment\b/g, "Căn lề"],
    [/\bMargins\b/g, "Lề"],
    [/\bOrientation\b/g, "Hướng"],
    [/\bSize\b/g, "Kích cỡ"],
    [/\bJUSTIFY\b/g, "Căn đều"],
    [/\bCENTER\b/g, "Căn giữa"],
    [/\bLEFT\b/g, "Căn trái"],
    [/\bRIGHT\b/g, "Căn phải"],
    [/\b(?:PORTRAIT|Portrait)\b/g, "Dọc"],
    [/\b(?:LANDSCAPE|Landscape)\b/g, "Ngang"],
    [/\bUPPERCASE\b/g, "In hoa"],
    [/\bBold\b/g, "In đậm"],
    [/\bItalic\b/g, "In nghiêng"]
];

const translations = {
    vi: {
        // app brand & navigation
        appTitle: "Kiểm tra Định dạng Tài liệu",
        navHome: "Trang chủ",
        navHistory: "Lịch sử",
        navSettings: "Cài đặt",
        pageTitle: "Kiểm tra Định dạng Tài liệu - Đại học Cần Thơ",

        // preset unified selector and editor
        presetModalTitle: "Chọn Bộ Quy Chuẩn Định Dạng",
        presetTitleEdit: "Chỉnh Sửa Quy Chuẩn",
        presetTitleCustomize: "Tùy Chỉnh Quy Chuẩn",
        presetTitleCreate: "Tạo Quy Chuẩn Mới",
        presetGroupDefault: "Quy chuẩn mặc định",
        presetGroupCustom: "Quy chuẩn tùy chỉnh",
        presetActiveBadge: "Đang áp dụng",
        btnChangeShort: "Đổi",
        btnEditPreset: "Chỉnh sửa",
        btnCustomizePreset: "Tùy chỉnh bản này",
        btnCreatePresetShort: "Tạo mới",
        btnDeleteShort: "Xóa",
        btnApplyPreset: "Áp dụng quy chuẩn này",
        btnSavePresetChanges: "Lưu thay đổi",
        btnSavePresetAsNew: "Lưu thành mới",
        btnSaveAsNewPreset: "Lưu thành quy chuẩn mới",
        presetNoticeSavedChanges: "Đã lưu thay đổi",
        presetNoticeSavedNew: "Đã lưu quy chuẩn mới",
        presetDeleteConfirm: "Bạn có chắc muốn xóa quy chuẩn",
        presetSpecPageTitle: "Trang & Lề giấy",
        presetSpecNormalTitle: "Chính văn ({normal})",
        presetSpecPreviewTitle: "Xem trước định dạng ({heading} & {normal})",
        presetSpecMarginTop: "Trên",
        presetSpecMarginBottom: "Dưới",
        presetSpecMarginLeft: "Trái",
        presetSpecMarginRight: "Phải",
        presetSpecNoIndent: "Không thụt đầu dòng",
        presetSpecIndent: "Thụt",
        presetSpecCaseNormal: "Chữ thường",
        presetSpecTableCaption: "{caption} bảng",
        presetSpecFigureCaption: "{caption} hình",
        presetSpecPosAbove: "Phía trên",
        presetSpecPosBelow: "Phía dưới",
        presetSpecCitations: "Trích dẫn",
        presetSampleH1: "Chương 1. Tiêu đề cấp 1",
        presetSampleH2: "1.1. Tiêu đề cấp 2",
        presetSampleH3: "1.1.1. Tiêu đề cấp 3",
        presetSampleH4: "1.1.1.1. Tiêu đề cấp 4",
        presetSampleH5: "1.1.1.1.1. Tiêu đề cấp 5",
        presetSampleNormal: "Đoạn văn chính văn được trình bày thống nhất về phông chữ, cỡ chữ, giãn dòng và thụt đầu dòng để người dùng hình dung ngay bố cục thực tế của tài liệu.",
        drawerOrgTitle: "Đại học Cần Thơ",
        drawerAppSubtitle: "Kiểm tra Định dạng Tài liệu",

        // settings modal
        settingsModalTitle: "Cài đặt Giao diện & Ngôn ngữ",
        settingThemeTitle: "Chế độ giao diện",
        themeSystem: "Hệ thống",
        themeLight: "Sáng",
        themeDark: "Tối",
        settingLangTitle: "Ngôn ngữ hiển thị",
        settingWordTermTitle: "Thuật ngữ Microsoft Word",
        settingWordTermHint: "Tên lệnh & kiểu theo giao diện Word bạn dùng",

        // welcome screen
        dropzoneTitle: "Nhấp để chọn hoặc kéo thả file",
        dropzoneHint: "Hỗ trợ file Microsoft Word (.docx) dung lượng dưới 20MB",
        welcomeRecentTitle: "Kiểm tra gần đây",
        welcomeRecentViewAll: "Xem tất cả",

        // results screen header
        presetLabel: "Quy chuẩn",
        errorsLabel: "lỗi",
        warningsLabel: "cảnh báo",
        passedBadge: "ĐẠT CHUẨN",
        failedBadge: "CÓ LỖI",
        btnOpenExportModal: "Xuất file DOCX...",
        exportModalTitle: "Tùy chọn xuất file DOCX",
        exportModalSubtitle: "Chọn một hoặc gộp nhiều chức năng dưới đây để xử lý và tải về 1 file duy nhất.",
        expStylesTitle: "Chuẩn hóa bộ {styles} & {multilevelList}",
        expStylesDesc: "Cài sẵn bộ {styles} chuẩn ({normal}, {headingRange}, {caption}, {listParagraph}, {tableText}) và {multilevelList} vào file.",
        expHnTitle: "Cấu hình Đánh số đề mục",
        expHnExplain: "Quy định cách Word tự động đánh số ({multilevelList}) khi bạn gán {headingRange}. Nhờ đó các mục Chương / 1.1 / 1.1.1 sẽ tự tăng số và tạo {toc} tự động chính xác.",
        expHnPreserveLabel: "Giữ nguyên kiểu đánh số hiện có trong file (khuyên dùng nếu file đã có {multilevelList})",
        expHnAutoLabel: "Thiết lập mẫu đánh số tự động mới (Chương 1. / 1.1 / 1.1.1...)",
        expHnPrefixLabel: "Tiền tố Cấp 1 ({heading1}):",
        expHnPrefixHint: "VD: Chương, Chapter, Phần...",
        expHnEmptyPill: "(Trống)",
        expHnStyleLabel: "Kiểu số Cấp 1:",
        expHnStyleArabic: "1, 2, 3... (Ả Rập)",
        expHnStyleRoman: "I, II, III... (La Mã)",
        expHnStyleAlpha: "A, B, C... (Chữ cái)",
        expHnSepLabel: "Dấu phân cách:",
        expHnSepDot: "Dấu chấm ( . )",
        expHnSepColon: "Dấu hai chấm ( : )",
        expHnSepSpace: "Khoảng trắng",
        expMarginsTitle: "Tự động căn chỉnh lề & khổ giấy",
        expMarginsDesc: "Tự động đặt lại kích thước lề Trên / Dưới / Trái / Phải và chuẩn hóa khổ giấy (A4, giữ nguyên hướng ngang/dọc) cho tất cả các {section} theo quy chuẩn.",
        expAnnotTitle: "Gắn nhận xét lỗi vào file",
        expAnnotDesc: "Đánh dấu màu nhẹ và chèn {comments} tại từng vị trí lỗi để bạn tự kiểm tra và sửa trong Word. Nếu đã bật căn chỉnh lề trang, các nhận xét lỗi lề sẽ tự động bỏ qua.",
        expValidationMsg: "Vui lòng chọn ít nhất 1 chức năng để xuất file.",
        btnConfirmExport: "Tạo & Tải file DOCX",
        btnChangeFile: "Đổi file",
        stagingPresetLabel: "Quy chuẩn định dạng áp dụng:",
        btnStagingCreateCustom: "Tạo quy chuẩn tùy chỉnh",
        stagingScopeLabel: "Nội dung kiểm tra:",
        checkScopeFormat: "Kiểm tra định dạng",
        checkScopeFormatDesc: "Lề trang, phông chữ, đề mục ({styles}), bảng & hình",
        checkScopeCitation: "Đối soát trích dẫn nguồn",
        checkScopeCitationDesc: "Đối chiếu trích dẫn trong bài và danh mục tham khảo",
        alertSelectAtLeastOneScope: "Vui lòng chọn ít nhất một nội dung kiểm tra.",
        btnStartInspection: "Bắt đầu quét kiểm tra",
        btnChangeStagedFile: "Chọn file khác",

        // mobile tabs
        mobileTabPreview: "Xem trước văn bản",
        mobileTabIssues: "Danh sách vấn đề",

        // document preview panel
        previewHeaderTitle: "Xem trước văn bản (Trang A4)",
        previewHeaderHint: "Bấm vào bất kỳ lỗi nào bên phải để cuộn tới vị trí trên văn bản",

        // issues panel
        issuesHeaderTitle: "Chi tiết vấn đề phát hiện",
        issuesSuffix: "vấn đề",
        filterAll: "Tất cả",
        filterPageMargin: "Lề trang",
        filterTypography: "Phông chữ",
        filterHeading: "Đề mục",
        filterCaption: "Bảng & Hình",
        filterCitation: "Trích dẫn",
        noIssuesInCategory: "Không phát hiện vấn đề nào trong danh mục này.",

        // history modal & page
        historyTitle: "Lịch sử kiểm tra tài liệu",
        historySubtitle: "Danh sách các tài liệu đã được kiểm tra và chuẩn hóa trên thiết bị này",
        historyBtnNewInspect: "Kiểm tra tài liệu mới",
        historyBtnClearAll: "Xóa tất cả",
        historyStatTotal: "Tổng số tài liệu",
        historyStatStorage: "Bộ nhớ lưu trữ",
        historyStatStatus: "Trạng thái lưu trữ",
        historyStatLocalSafe: "Lưu an toàn trên trình duyệt",
        historyStorageLabel: "Dung lượng đã chiếm:",
        btnClearAllHistory: "Xóa tất cả lịch sử",
        btnClose: "Đóng",

        // preset editor fields
        cpNameLabel: "Tên quy chuẩn:",
        cpNamePlaceholder: "Ví dụ: Quy chuẩn Luận văn Thầy Nam 2026",
        cpSectionMargins: "1. Căn lề trang (cm)",
        cpTopMarginLabel: "Lề Trên (cm)",
        cpBottomMarginLabel: "Lề Dưới (cm)",
        cpLeftMarginLabel: "Lề Trái (cm)",
        cpRightMarginLabel: "Lề Phải (cm)",
        cpSectionBody: "2. Định dạng Chính văn ({normal})",
        cpFontLabel: "Phông chữ",
        cpFontSizeLabel: "Cỡ chữ chính (pt)",
        cpHeadingSizeLabel: "Cỡ chữ (pt)",
        cpHeadingIndentLabel: "Thụt lề (cm)",
        cpLineSpacingLabel: "{lineSpacing} (lines)",
        cpFirstLineIndent: "{firstLineIndent} (cm)",
        cpAlignment: "Căn lề đoạn văn",
        cpHeadingAlignLabel: "Căn lề",
        cpAlignJustify: "Căn đều 2 bên (Justified)",
        cpAlignLeft: "Căn trái (Left)",
        cpAlignCenterShort: "Căn giữa",
        cpAlignLeftShort: "Căn trái",
        cpSectionHeadings: "3. Định dạng Đề mục / Tiêu đề ({heading})",
        cpLevelsCountLabel: "Số cấp quy định:",
        cpLevelOpt1: "1 cấp (Heading 1)",
        cpLevelOpt2: "2 cấp (Heading 1 - 2)",
        cpLevelOpt3: "3 cấp (Heading 1 - 3)",
        cpLevelOpt4: "4 cấp (Heading 1 - 4)",
        cpLevelOpt5: "5 cấp (Heading 1 - 5)",
        cpH1Title: "Tiêu đề cấp 1 ({heading1} / Chương)",
        cpH2Title: "Tiêu đề cấp 2 ({heading2} / Đề mục 1.1)",
        cpH3Title: "Tiêu đề cấp 3 ({heading3} / Đề mục 1.1.1)",
        cpH4Title: "Tiêu đề cấp 4 ({heading4} / Đề mục 1.1.1.1)",
        cpH5Title: "Tiêu đề cấp 5 ({heading5} / Đề mục 1.1.1.1.1)",
        cpH1Example: "Ví dụ: CHƯƠNG 1. TỔNG QUAN",
        cpH2Example: "Ví dụ: 1.1. CƠ SỞ LÝ THUYẾT",
        cpH3Example: "Ví dụ: 1.1.1. Phương pháp phân tích",
        cpH4Example: "Ví dụ: 1.1.1.1. Chi tiết thực nghiệm",
        cpH5Example: "Ví dụ: 1.1.1.1.1. Bước triển khai con",
        cpBold: "In đậm",
        cpItalic: "In nghiêng",
        cpUppercase: "In hoa",
        cpSectionCitation: "4. Kiểu trích dẫn tài liệu tham khảo",
        cpCitIeee: "Chuẩn IEEE (Chỉ số thứ tự trong ngoặc vuông: [1], [2], [1-3])",
        cpCitApa: "Chuẩn APA (Tác giả, Năm: (Nguyen, 2021), (Tran & Le, 2022))",
        cpCitFootnote: "{footnote}",
        btnCancel: "Hủy",

        // loading messages
        loadingAnalyzing: "Đang tải file và phân tích cấu trúc tài liệu...",
        loadingProcessing: "Đang xử lý tài liệu...",

        // alerts
        alertDocxOnly: "Hệ thống chỉ hỗ trợ phân tích định dạng Microsoft Word (.docx).",
        alertFileSizeLimit: "Dung lượng file vượt quá giới hạn 20MB. Vui lòng nén hoặc giảm dung lượng ảnh trong tài liệu trước khi tải lên!",
        alertInspectError: "Lỗi khi kiểm tra tài liệu: ",

        // citation verification & dry-run
        btnVerifyCitations: "Xác thực nguồn trích dẫn (Crossref / OpenAlex)",
        verifyCitationsHint: "Đối chiếu danh mục tài liệu tham khảo với cơ sở dữ liệu học thuật Crossref & OpenAlex.",
        verifyCitationsLoading: "Đang đối chiếu nguồn trích dẫn...",
        verifyStatusVerified: "Xác thực",
        verifyStatusSuspicious: "Nghi ngờ",
        verifyStatusNotFound: "Không tìm thấy",
        verifyStatusLocal: "Nội bộ / Pháp quy",
        verifyStatusError: "Lỗi tra cứu",
        verifyCitationsEmpty: "Không tìm thấy mục tài liệu tham khảo nào trong văn bản.",
        verifyCitationsError: "Không thể xác thực nguồn trích dẫn: ",
        verifySummaryLabel: "Kết quả xác thực nguồn",
        verifyOpenDoi: "Mở DOI",
        issueNeedsReviewBadge: "Suy đoán • Cần kiểm tra",
        expDryRunTitle: "Tóm tắt kế hoạch xuất file",
        expDryRunStyles: "Chuẩn hóa bộ {styles} & {multilevelList}",
        expDryRunMargins: "Căn chỉnh lề & khổ giấy chuẩn theo quy chuẩn",
        expDryRunComments: "Gắn {comments} lên các lỗi còn lại",
        expDryRunTier2Note: "Lưu ý: các đề mục suy đoán thị giác (chưa đánh số) được giữ nguyên để tránh nhận nhầm."
    },
    en: {
        // app brand & navigation
        appTitle: "Academic Document Inspector",
        navHome: "Home",
        navHistory: "History",
        navSettings: "Settings",
        pageTitle: "Academic Document Inspector - Can Tho University",

        // preset unified selector and editor
        presetModalTitle: "Select Formatting Preset",
        presetTitleEdit: "Edit Preset",
        presetTitleCustomize: "Customize Preset",
        presetTitleCreate: "Create New Preset",
        presetGroupDefault: "Default Presets",
        presetGroupCustom: "Custom Presets",
        presetActiveBadge: "Active",
        btnChangeShort: "Change",
        btnEditPreset: "Edit",
        btnCustomizePreset: "Customize",
        btnCreatePresetShort: "New",
        btnDeleteShort: "Delete",
        btnApplyPreset: "Apply this preset",
        btnSavePresetChanges: "Save Changes",
        btnSavePresetAsNew: "Save as New",
        btnSaveAsNewPreset: "Save as New Preset",
        presetNoticeSavedChanges: "Changes saved",
        presetNoticeSavedNew: "New preset saved",
        presetDeleteConfirm: "Are you sure you want to delete preset",
        presetSpecPageTitle: "Page & Margins",
        presetSpecNormalTitle: "Body Text ({normal})",
        presetSpecPreviewTitle: "Visual Preview ({heading} & {normal})",
        presetSpecMarginTop: "Top",
        presetSpecMarginBottom: "Bottom",
        presetSpecMarginLeft: "Left",
        presetSpecMarginRight: "Right",
        presetSpecNoIndent: "No indent",
        presetSpecIndent: "Indent",
        presetSpecCaseNormal: "Normal case",
        presetSpecTableCaption: "Table {caption}",
        presetSpecFigureCaption: "Figure {caption}",
        presetSpecPosAbove: "Above",
        presetSpecPosBelow: "Below",
        presetSpecCitations: "Citations",
        presetSampleH1: "Chapter 1. Level 1 Heading",
        presetSampleH2: "1.1. Level 2 Heading",
        presetSampleH3: "1.1.1. Level 3 Heading",
        presetSampleH4: "1.1.1.1. Level 4 Heading",
        presetSampleH5: "1.1.1.1.1. Level 5 Heading",
        presetSampleNormal: "Body paragraphs follow uniform font family, size, line spacing, and first-line indentation rules so you can preview the real page layout immediately.",
        drawerOrgTitle: "Can Tho University",
        drawerAppSubtitle: "Academic Document Inspector",

        // settings modal
        settingsModalTitle: "Interface & Language Settings",
        settingThemeTitle: "Theme Mode",
        themeSystem: "System",
        themeLight: "Light",
        themeDark: "Dark",
        settingLangTitle: "Display Language",
        settingWordTermTitle: "Microsoft Word Terms",
        settingWordTermHint: "Menu & style names matching your Word UI",

        // welcome screen
        dropzoneTitle: "Click to select or drag & drop",
        dropzoneHint: "Supports Microsoft Word (.docx) files up to 20MB",
        welcomeRecentTitle: "Recent Inspections",
        welcomeRecentViewAll: "View all",

        // results screen header
        presetLabel: "Preset",
        errorsLabel: "errors",
        warningsLabel: "warnings",
        passedBadge: "PASSED",
        failedBadge: "ISSUES FOUND",
        btnOpenExportModal: "Export DOCX...",
        exportModalTitle: "Export DOCX Options",
        exportModalSubtitle: "Select one or combine multiple options below to process and download a single file.",
        expStylesTitle: "Normalize {styles} & {multilevelList}",
        expStylesDesc: "Configure standard {styles} ({normal}, {headingRange}, {caption}, {listParagraph}, {tableText}) and {multilevelList} in the file.",
        expHnTitle: "Heading Numbering Configuration",
        expHnExplain: "Defines how Word auto-numbers {headingRange} in the {multilevelList} so chapters and subsections number automatically for an accurate {toc}.",
        expHnPreserveLabel: "Preserve existing numbering in the file (recommended if the file already has a {multilevelList})",
        expHnAutoLabel: "Configure a new auto-numbering pattern (Chapter 1. / 1.1 / 1.1.1...)",
        expHnPrefixLabel: "Level 1 Prefix ({heading1}):",
        expHnPrefixHint: "e.g. Chapter, Part, Section...",
        expHnEmptyPill: "(None)",
        expHnStyleLabel: "Level 1 Number Style:",
        expHnStyleArabic: "1, 2, 3... (Arabic)",
        expHnStyleRoman: "I, II, III... (Roman)",
        expHnStyleAlpha: "A, B, C... (Letters)",
        expHnSepLabel: "Separator:",
        expHnSepDot: "Period ( . )",
        expHnSepColon: "Colon ( : )",
        expHnSepSpace: "Space",
        expMarginsTitle: "Auto-Fix Margins & Paper Size",
        expMarginsDesc: "Automatically set Top / Bottom / Left / Right margins and normalize paper size (A4, preserving portrait/landscape orientation) across all {sections}.",
        expAnnotTitle: "Attach Issue Comments to File",
        expAnnotDesc: "Highlight detected issues and insert {comments} at each location for review in Word. If Auto-Fix Page Margins is enabled, margin comments are omitted automatically.",
        expValidationMsg: "Please select at least 1 option to export.",
        btnConfirmExport: "Build & Download DOCX",
        btnChangeFile: "Change File",
        stagingPresetLabel: "Applied Formatting Preset:",
        btnStagingCreateCustom: "Create Custom Preset",
        stagingScopeLabel: "Inspection scope:",
        checkScopeFormat: "Format & Layout Check",
        checkScopeFormatDesc: "Margins, typography, headings ({styles}), captions",
        checkScopeCitation: "Citation & Source Crosscheck",
        checkScopeCitationDesc: "Crosscheck in-text citations against bibliography (IEEE / APA)",
        alertSelectAtLeastOneScope: "Please select at least one inspection type.",
        btnStartInspection: "Start Inspection",
        btnChangeStagedFile: "Change File",

        // mobile tabs
        mobileTabPreview: "Document Preview",
        mobileTabIssues: "Issues List",

        // document preview panel
        previewHeaderTitle: "Document Preview (A4 Canvas)",
        previewHeaderHint: "Click any issue card on the right to jump directly to its position",

        // issues panel
        issuesHeaderTitle: "Detected Formatting Issues",
        issuesSuffix: "issues",
        filterAll: "All",
        filterPageMargin: "Margins",
        filterTypography: "Typography",
        filterHeading: "Headings",
        filterCaption: "Tables & Figures",
        filterCitation: "Citations",
        noIssuesInCategory: "No issues detected in this category.",

        // history modal & page
        historyTitle: "Inspection History",
        historySubtitle: "Documents inspected and formatted on this device",
        historyBtnNewInspect: "Inspect New Document",
        historyBtnClearAll: "Clear All",
        historyStatTotal: "Total Documents",
        historyStatStorage: "Storage Used",
        historyStatStatus: "Storage Status",
        historyStatLocalSafe: "Safely stored in browser",
        historyStorageLabel: "Storage used:",
        btnClearAllHistory: "Clear All History",
        btnClose: "Close",

        // preset editor fields
        cpNameLabel: "Preset Name:",
        cpNamePlaceholder: "e.g. Master Thesis Guidelines 2026",
        cpSectionMargins: "1. Page Margins (cm)",
        cpTopMarginLabel: "Top Margin (cm)",
        cpBottomMarginLabel: "Bottom Margin (cm)",
        cpLeftMarginLabel: "Left Margin (cm)",
        cpRightMarginLabel: "Right Margin (cm)",
        cpSectionBody: "2. Body Text Formatting ({normal})",
        cpFontLabel: "Font Family",
        cpFontSizeLabel: "Body Font Size (pt)",
        cpHeadingSizeLabel: "Font Size (pt)",
        cpHeadingIndentLabel: "Indent (cm)",
        cpLineSpacingLabel: "{lineSpacing} (lines)",
        cpFirstLineIndent: "{firstLineIndent} (cm)",
        cpAlignment: "Paragraph Alignment",
        cpHeadingAlignLabel: "Alignment",
        cpAlignJustify: "Justified",
        cpAlignLeft: "Left",
        cpAlignCenterShort: "Center",
        cpAlignLeftShort: "Left",
        cpSectionHeadings: "3. Heading Formatting ({heading})",
        cpLevelsCountLabel: "Heading levels:",
        cpLevelOpt1: "1 level (Heading 1)",
        cpLevelOpt2: "2 levels (Heading 1 - 2)",
        cpLevelOpt3: "3 levels (Heading 1 - 3)",
        cpLevelOpt4: "4 levels (Heading 1 - 4)",
        cpLevelOpt5: "5 levels (Heading 1 - 5)",
        cpH1Title: "Level 1 Heading ({heading1} / Chapter)",
        cpH2Title: "Level 2 Heading ({heading2} / 1.1)",
        cpH3Title: "Level 3 Heading ({heading3} / 1.1.1)",
        cpH4Title: "Level 4 Heading ({heading4} / 1.1.1.1)",
        cpH5Title: "Level 5 Heading ({heading5} / 1.1.1.1.1)",
        cpH1Example: "e.g. CHAPTER 1. INTRODUCTION",
        cpH2Example: "e.g. 1.1. THEORETICAL FOUNDATION",
        cpH3Example: "e.g. 1.1.1. Methodology",
        cpH4Example: "e.g. 1.1.1.1. Experimental Setup",
        cpH5Example: "e.g. 1.1.1.1.1. Detailed Procedure",
        cpBold: "Bold",
        cpItalic: "Italic",
        cpUppercase: "Uppercase",
        cpSectionCitation: "4. Citation Style",
        cpCitIeee: "IEEE Style (Square-bracket numbers: [1], [2], [1-3])",
        cpCitApa: "APA Style (Author, Year: (Nguyen, 2021), (Tran & Le, 2022))",
        cpCitFootnote: "{footnote}",
        btnCancel: "Cancel",

        // loading messages
        loadingAnalyzing: "Uploading and analyzing document structure...",
        loadingProcessing: "Processing document...",

        // alerts
        alertDocxOnly: "Only Microsoft Word (.docx) files are supported.",
        alertFileSizeLimit: "File size exceeds 20MB limit. Please compress images before uploading.",
        alertInspectError: "Document inspection error: ",

        // citation verification & dry-run
        btnVerifyCitations: "Verify Citation Sources (Crossref / OpenAlex)",
        verifyCitationsHint: "Cross-check bibliography entries against Crossref & OpenAlex academic databases.",
        verifyCitationsLoading: "Verifying citation sources...",
        verifyStatusVerified: "Verified",
        verifyStatusSuspicious: "Suspicious",
        verifyStatusNotFound: "Not Found",
        verifyStatusLocal: "Local / Legal",
        verifyStatusError: "Lookup Error",
        verifyCitationsEmpty: "No bibliography entries found in this document.",
        verifyCitationsError: "Citation verification failed: ",
        verifySummaryLabel: "Source Verification Summary",
        verifyOpenDoi: "Open DOI",
        issueNeedsReviewBadge: "Inferred • Needs Review",
        expDryRunTitle: "Export Plan Summary",
        expDryRunStyles: "Normalize {styles} & {multilevelList}",
        expDryRunMargins: "Normalize page margins & paper size according to preset",
        expDryRunComments: "Attach {comments} on remaining issues",
        expDryRunTier2Note: "Note: unnumbered visually-inferred headings are left untouched to avoid false detection."
    }
};

class I18nManager {
    constructor() {
        this.currentLang = "vi";
        this.wordTermLang = "vi";
        this.hasExplicitWordTermLang = false;
    }

    // init language and Word terminology preference from localStorage
    init() {
        try {
            const raw = localStorage.getItem("ui_settings");
            if (raw) {
                const settings = JSON.parse(raw);
                if (settings.lang === "en" || settings.lang === "vi") {
                    this.currentLang = settings.lang;
                }
                if (settings.wordTermLang === "en" || settings.wordTermLang === "vi") {
                    this.wordTermLang = settings.wordTermLang;
                    this.hasExplicitWordTermLang = true;
                } else {
                    this.wordTermLang = this.currentLang;
                }
            }
        } catch (e) {
            this.currentLang = "vi";
            this.wordTermLang = "vi";
        }
        this.applyTranslations();
    }

    getLanguage() {
        return this.currentLang;
    }

    getWordTermLang() {
        return this.wordTermLang;
    }

    term(termKey) {
        const map = WORD_TERMS[this.wordTermLang] || WORD_TERMS.vi;
        if (map && map[termKey] !== undefined) {
            return map[termKey];
        }
        return (WORD_TERMS.vi && WORD_TERMS.vi[termKey]) || termKey;
    }

    // translate canonical English Word UI terms while protecting user snippets in single quotes
    localizeWordTerms(text) {
        if (!text) return "";
        if (this.wordTermLang === "en") return text;

        const placeholders = [];
        let masked = String(text).replace(/'([^']*)'/g, (fullMatch, inner) => {
            const idx = placeholders.length;
            if (Object.prototype.hasOwnProperty.call(WORD_TERM_QUOTED_TRANSLATABLE, inner)) {
                placeholders.push(`'${WORD_TERM_QUOTED_TRANSLATABLE[inner]}'`);
            } else {
                placeholders.push(fullMatch);
            }
            return `\u0000QT${idx}\u0000`;
        });

        WORD_TERM_REPLACEMENTS.forEach(([regex, repl]) => {
            masked = masked.replace(regex, repl);
        });

        placeholders.forEach((val, idx) => {
            masked = masked.replace(`\u0000QT${idx}\u0000`, val);
        });
        return masked;
    }

    t(key, fallback = "") {
        const langData = translations[this.currentLang] || translations.vi;
        let raw = "";
        if (langData && langData[key] !== undefined) {
            raw = langData[key];
        } else if (translations.vi && translations.vi[key] !== undefined) {
            raw = translations.vi[key];
        } else {
            return fallback || key;
        }
        const termMap = WORD_TERMS[this.wordTermLang] || WORD_TERMS.vi;
        return String(raw).replace(/\{([a-zA-Z0-9_]+)\}/g, (m, k) => (
            Object.prototype.hasOwnProperty.call(termMap, k) ? termMap[k] : m
        ));
    }

    setLanguage(lang) {
        if (lang !== "vi" && lang !== "en") return;
        this.currentLang = lang;
        if (!this.hasExplicitWordTermLang) {
            this.wordTermLang = lang;
        }

        if (window.presetStore) {
            const patch = this.hasExplicitWordTermLang ? { lang } : { lang, wordTermLang: this.wordTermLang };
            window.presetStore.saveUISettings(patch);
        } else {
            try {
                const raw = localStorage.getItem("ui_settings");
                const current = raw ? JSON.parse(raw) : {};
                current.lang = lang;
                if (!this.hasExplicitWordTermLang) current.wordTermLang = this.wordTermLang;
                localStorage.setItem("ui_settings", JSON.stringify(current));
            } catch (e) {}
        }

        this.applyTranslations();

        // notify listeners to re-render dynamic views
        window.dispatchEvent(new CustomEvent("languageChanged", { detail: { lang, wordTermLang: this.wordTermLang } }));
    }

    setWordTermLang(termLang) {
        if (termLang !== "vi" && termLang !== "en") return;
        this.wordTermLang = termLang;
        this.hasExplicitWordTermLang = true;

        if (window.presetStore) {
            window.presetStore.saveUISettings({ wordTermLang: termLang });
        } else {
            try {
                const raw = localStorage.getItem("ui_settings");
                const current = raw ? JSON.parse(raw) : {};
                current.wordTermLang = termLang;
                localStorage.setItem("ui_settings", JSON.stringify(current));
            } catch (e) {}
        }

        this.applyTranslations();
        window.dispatchEvent(new CustomEvent("languageChanged", { detail: { lang: this.currentLang, wordTermLang: termLang } }));
    }

    // apply translations to elements with data-i18n attributes
    applyTranslations() {
        document.documentElement.lang = this.currentLang;

        document.title = this.currentLang === "vi"
            ? "Kiểm tra Định dạng Tài liệu - Đại học Cần Thơ"
            : "Academic Document Inspector - Can Tho University";

        document.querySelectorAll("[data-i18n]").forEach((el) => {
            const key = el.getAttribute("data-i18n");
            const translated = this.t(key);
            if (translated) {
                el.textContent = translated;
            }
        });

        document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
            const key = el.getAttribute("data-i18n-placeholder");
            const translated = this.t(key);
            if (translated) {
                el.placeholder = translated;
            }
        });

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
