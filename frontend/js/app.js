/**
 * Main UI Application Controller:
 * Coordinates document preview, error highlighting, auto-fix,
 * IndexedDB history persistence, LocalStorage custom presets,
 * System/Light/Dark theme switching, responsive viewports, and i18n.
 */

let currentInspection = {
    id: null,
    fileName: null,
    fileSize: 0,
    originalBlob: null,
    report: null,
    fixedBlob: null,
    presetId: null,
    presetName: null
};

let activeCategoryFilter = "ALL";
let serverPresets = [];
let selectedIssueIds = new Set();
let activeHeadingNumbering = {
    mode: "preserve",
    prefix: "Chương",
    style: "arabic",
    separator: "."
};

let stagedFile = null;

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
        TYPOGRAPHY_ALIGNMENT_INVALID: "Sai căn lề",
        TYPOGRAPHY_LINE_SPACING_INVALID: "Sai dãn dòng",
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
        CAPTION_TABLE_NUMBERING_DUPLICATE: "Trùng số thứ tự bảng",
        CAPTION_TABLE_NUMBERING_SKIPPED: "Nhảy số thứ tự bảng",
        CAPTION_FIGURE_NUMBERING_DUPLICATE: "Trùng số thứ tự hình",
        CAPTION_FIGURE_NUMBERING_SKIPPED: "Nhảy số thứ tự hình",
        BIBLIOGRAPHY_SECTION_MISSING: "Thiếu mục Tài liệu tham khảo",
        CITATION_MISSING_IN_BIBLIOGRAPHY: "Trích dẫn thiếu trong danh mục",
        CITATION_UNUSED_IN_BODY: "Tài liệu chưa được trích dẫn",
        CITATION_NUMBERING_ORDER_INVALID: "Sai thứ tự trích dẫn"
    }
};

function getCategoryDisplayName(cat) {
    if (!cat) return "";
    const norm = String(cat).toUpperCase();
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const dict = isEn ? CATEGORY_DISPLAY_NAMES.en : CATEGORY_DISPLAY_NAMES.vi;
    return dict[norm] || cat;
}

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Initialize language and theme
    if (window.i18n) {
        window.i18n.init();
    }
    initTheme();
    setupSystemThemeListener();

    // 2. Load presets and history count
    await loadServerPresets();
    await updateHistoryCountBadge();
    updatePresetLabel();

    // 3. Setup event handlers
    setupEventListeners();
    setupMobileTabs();
});

/**
 * Resolve display name for standard or custom preset ID.
 * @param {string} presetId
 * @returns {string}
 */
function resolvePresetDisplayName(presetId) {
    if (!presetId) return "";

    // 1. Check custom presets
    if (window.presetStore) {
        const custom = window.presetStore.getCustomPreset(presetId);
        if (custom) {
            const prefix = window.i18n && window.i18n.getLanguage() === "en" ? "[Custom]" : "[Tùy chỉnh]";
            return `${prefix} ${custom.name}`;
        }
    }

    // 2. Check server presets list
    const found = serverPresets.find((p) => p.id === presetId);
    if (found) {
        return found.name;
    }

    // 3. Check known presets map
    if (KNOWN_PRESET_NAMES[presetId]) {
        return KNOWN_PRESET_NAMES[presetId];
    }

    return presetId;
}

/**
 * Resolve server preset ID and optional custom rules payload, falling back to an active server preset
 * when localStorage holds a deleted or stale preset ID.
 * @param {string} presetId
 * @returns {{ presetId: string, resolvedPresetId: string, customPresetPayload: Object|null }}
 */
function resolvePresetRequestParams(presetId) {
    const defaultServerId = (serverPresets.length > 0 && serverPresets[0].id) ? serverPresets[0].id : "ctu_cict";
    const isValidServerId = (id) => serverPresets.length === 0
        ? Boolean(KNOWN_PRESET_NAMES[id])
        : serverPresets.some((p) => p.id === id);

    const customPreset = window.presetStore ? window.presetStore.getCustomPreset(presetId) : null;
    if (customPreset) {
        const baseId = customPreset.base_preset_id || defaultServerId;
        return {
            presetId,
            resolvedPresetId: isValidServerId(baseId) ? baseId : defaultServerId,
            customPresetPayload: customPreset
        };
    }

    const safeId = isValidServerId(presetId) ? presetId : defaultServerId;
    return {
        presetId: safeId,
        resolvedPresetId: safeId,
        customPresetPayload: null
    };
}

/**
 * Fetch presets from server and reconcile any stale active preset ID in localStorage.
 */
async function loadServerPresets() {
    try {
        serverPresets = await window.apiService.fetchPresets();
    } catch (e) {
        console.error("Failed to fetch server presets:", e);
        serverPresets = [];
    }

    if (window.presetStore && serverPresets.length > 0) {
        const activeId = window.presetStore.getActivePresetId();
        const isServer = serverPresets.some((p) => p.id === activeId);
        const isCustom = Boolean(window.presetStore.getCustomPreset(activeId));
        if (!isServer && !isCustom) {
            window.presetStore.setActivePresetId(serverPresets[0].id || "ctu_cict");
        }
    }

    renderStagingPresetPicker();
}

/**
 * Update the preset name shown on the review action bar.
 */
function updatePresetLabel() {
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    const name = resolvePresetDisplayName(activePresetId) || "Trường CNTT & TT";
    const label = document.getElementById("docPresetName");
    if (label) {
        label.textContent = name;
    }
    const currentPresetLabel = document.getElementById("currentPresetNameLabel");
    if (currentPresetLabel) {
        currentPresetLabel.textContent = name;
    }
}

/**
 * Initialize Theme (System, Light, Dark) from storage or default to 'system'.
 */
function initTheme() {
    let themeChoice = "system";
    if (window.presetStore) {
        const settings = window.presetStore.getUISettings();
        if (settings && settings.theme) {
            themeChoice = settings.theme;
        }
    }
    applyThemeMode(themeChoice);
}

/**
 * Listen for OS system theme changes when in 'system' mode.
 */
function setupSystemThemeListener() {
    if (!window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", (e) => {
        const settings = window.presetStore ? window.presetStore.getUISettings() : {};
        if (!settings.theme || settings.theme === "system") {
            if (e.matches) {
                document.documentElement.classList.add("dark");
            } else {
                document.documentElement.classList.remove("dark");
            }
        }
    });
}

/**
 * Apply theme mode: 'system', 'light', or 'dark'.
 * @param {string} mode
 */
function applyThemeMode(mode) {
    if (mode === "dark") {
        document.documentElement.classList.add("dark");
    } else if (mode === "light") {
        document.documentElement.classList.remove("dark");
    } else {
        // System preference
        const isSystemDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
        if (isSystemDark) {
            document.documentElement.classList.add("dark");
        } else {
            document.documentElement.classList.remove("dark");
        }
    }

    if (window.presetStore) {
        window.presetStore.saveUISettings({ theme: mode });
    }

    // Update settings modal UI highlights
    updateThemeSelectionUI(mode);
}

/**
 * Update active button highlight in Settings modal theme selector.
 * @param {string} mode
 */
function updateThemeSelectionUI(mode) {
    document.querySelectorAll(".theme-choice-btn").forEach((btn) => {
        const val = btn.dataset.themeVal;
        if (val === mode) {
            btn.className = "theme-choice-btn active py-2 px-2 border rounded-md text-center font-bold bg-sky-600 text-white border-sky-600 shadow-xs";
        } else {
            btn.className = "theme-choice-btn py-2 px-2 border rounded-md text-center font-medium bg-white dark:bg-[#18181B] text-slate-700 dark:text-[#A1A1AA] border-slate-200 dark:border-[#27272A] hover:bg-slate-50 dark:hover:bg-[#202024]";
        }
    });

    const activeLang = window.i18n ? window.i18n.getLanguage() : "vi";
    document.querySelectorAll(".lang-choice-btn").forEach((btn) => {
        const val = btn.dataset.langVal;
        if (val === activeLang) {
            btn.className = "lang-choice-btn active py-2 px-3 border rounded-md text-center font-bold bg-sky-600 text-white border-sky-600 shadow-xs flex items-center justify-center gap-1.5";
        } else {
            btn.className = "lang-choice-btn py-2 px-3 border rounded-md text-center font-medium bg-white dark:bg-[#18181B] text-slate-700 dark:text-[#A1A1AA] border-slate-200 dark:border-[#27272A] hover:bg-slate-50 dark:hover:bg-[#202024] flex items-center justify-center gap-1.5";
        }
    });
}

/**
 * Setup event listeners for file upload, drag-and-drop, modals, and actions.
 */
function setupEventListeners() {
    const fileInput = document.getElementById("fileInput");
    const dropZone = document.getElementById("dropZone");

    // #dropZone is <label for="fileInput">, so native label activation opens the file dialog cleanly;
    // reset value on change so re-selecting the same filename continues to fire change events.
    if (fileInput) {
        fileInput.addEventListener("change", (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) {
                handleFileSelected(file);
                e.target.value = "";
            }
        });
    }

    // Drag and drop handling
    if (dropZone) {
        dropZone.addEventListener("dragover", (e) => {
            e.preventDefault();
            dropZone.classList.add("drag-over");
        });

        dropZone.addEventListener("dragleave", (e) => {
            e.preventDefault();
            dropZone.classList.remove("drag-over");
        });

        dropZone.addEventListener("drop", (e) => {
            e.preventDefault();
            dropZone.classList.remove("drag-over");
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleFileSelected(e.dataTransfer.files[0]);
            }
        });
    }

    // Drawer navigation controls
    const btnOpenNavDrawer = document.getElementById("btnOpenNavDrawer");
    if (btnOpenNavDrawer) {
        btnOpenNavDrawer.addEventListener("click", openNavDrawer);
    }
    const btnCloseNavDrawer = document.getElementById("btnCloseNavDrawer");
    if (btnCloseNavDrawer) {
        btnCloseNavDrawer.addEventListener("click", closeNavDrawer);
    }
    const navDrawerBackdrop = document.getElementById("navDrawerBackdrop");
    if (navDrawerBackdrop) {
        navDrawerBackdrop.addEventListener("click", closeNavDrawer);
    }
    const drawerBtnHome = document.getElementById("drawerBtnHome");
    if (drawerBtnHome) {
        drawerBtnHome.addEventListener("click", () => {
            closeNavDrawer();
            showScreen("welcome");
        });
    }
    const drawerBtnHistory = document.getElementById("drawerBtnHistory");
    if (drawerBtnHistory) {
        drawerBtnHistory.addEventListener("click", () => {
            closeNavDrawer();
            showScreen("history");
        });
    }
    const drawerBtnClearHistory = document.getElementById("drawerBtnClearHistory");
    if (drawerBtnClearHistory) {
        drawerBtnClearHistory.addEventListener("click", () => {
            handleClearAllHistory();
        });
    }

    // Top Header Navigation buttons
    const navBtnHome = document.getElementById("navBtnHome");
    if (navBtnHome) {
        navBtnHome.addEventListener("click", () => showScreen("welcome"));
    }
    const navBtnHistory = document.getElementById("navBtnHistory");
    if (navBtnHistory) {
        navBtnHistory.addEventListener("click", () => showScreen("history"));
    }

    // Full-page History view buttons
    const btnHistoryBackToHome = document.getElementById("btnHistoryBackToHome");
    if (btnHistoryBackToHome) {
        btnHistoryBackToHome.addEventListener("click", () => showScreen("welcome"));
    }
    const btnHistoryClearAll = document.getElementById("btnHistoryClearAll");
    if (btnHistoryClearAll) {
        btnHistoryClearAll.addEventListener("click", handleClearAllHistory);
    }

    // Brand logo click navigates to Home
    const brandLogoHome = document.getElementById("brandLogoHome");
    if (brandLogoHome) {
        brandLogoHome.addEventListener("click", () => showScreen("welcome"));
    }

    // Settings Dropdown Popover
    const btnOpenSettings = document.getElementById("btnOpenSettings");
    if (btnOpenSettings) {
        btnOpenSettings.addEventListener("click", (e) => {
            e.stopPropagation();
            toggleSettingsDropdown();
        });
    }
    const btnCloseSettingsDropdown = document.getElementById("btnCloseSettingsDropdown");
    if (btnCloseSettingsDropdown) {
        btnCloseSettingsDropdown.addEventListener("click", (e) => {
            e.stopPropagation();
            closeSettingsDropdown();
        });
    }
    document.addEventListener("click", (e) => {
        const container = document.getElementById("settingsContainer");
        if (container && !container.contains(e.target)) {
            closeSettingsDropdown();
        }
    });
    document.querySelectorAll(".theme-choice-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            const val = e.currentTarget.dataset.themeVal;
            applyThemeMode(val);
        });
    });
    document.querySelectorAll(".lang-choice-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            const val = e.currentTarget.dataset.langVal;
            if (window.i18n) {
                window.i18n.setLanguage(val);
                updateThemeSelectionUI(window.presetStore ? window.presetStore.getUISettings().theme || "system" : "system");
            }
        });
    });

    // Language changed event
    window.addEventListener("languageChanged", () => {
        updatePresetLabel();
        const resultsScreen = document.getElementById("resultsScreen");
        const isResultsVisible = resultsScreen && !resultsScreen.classList.contains("hidden");
        if (isResultsVisible && currentInspection && currentInspection.report) {
            displayInspectionResults(currentInspection);
        }
        const historyScreen = document.getElementById("historyScreen");
        if (historyScreen && !historyScreen.classList.contains("hidden")) {
            renderHistoryScreen();
        }
        const stagingCard = document.getElementById("uploadStagingCard");
        if (stagingCard && !stagingCard.classList.contains("hidden")) {
            renderStagingPresetPicker();
        }
        updateHistoryCountBadge();
    });

    // Staging card events
    const btnStartInspection = document.getElementById("btnStartInspection");
    const chkScopeFormat = document.getElementById("chkScopeFormat");
    const chkScopeCitation = document.getElementById("chkScopeCitation");

    const validateInspectionScope = () => {
        const hasFormat = chkScopeFormat ? chkScopeFormat.checked : true;
        const hasCitation = chkScopeCitation ? chkScopeCitation.checked : true;
        const warningEl = document.getElementById("scopeValidationWarning");

        if (!hasFormat && !hasCitation) {
            if (warningEl) warningEl.classList.remove("hidden");
            if (btnStartInspection) {
                btnStartInspection.classList.add("opacity-50", "cursor-not-allowed");
                btnStartInspection.disabled = true;
            }
            return false;
        } else {
            if (warningEl) warningEl.classList.add("hidden");
            if (btnStartInspection) {
                btnStartInspection.classList.remove("opacity-50", "cursor-not-allowed");
                btnStartInspection.disabled = false;
            }
            return true;
        }
    };

    if (chkScopeFormat) {
        chkScopeFormat.addEventListener("change", validateInspectionScope);
    }
    if (chkScopeCitation) {
        chkScopeCitation.addEventListener("change", validateInspectionScope);
    }

    if (btnStartInspection) {
        btnStartInspection.addEventListener("click", () => {
            if (stagedFile) {
                if (!validateInspectionScope()) {
                    const msg = window.i18n ? window.i18n.t("alertSelectAtLeastOneScope") : "Vui lòng chọn ít nhất một nội dung kiểm tra.";
                    alert(msg);
                    return;
                }
                const checkFormat = chkScopeFormat ? chkScopeFormat.checked : true;
                const checkCitation = chkScopeCitation ? chkScopeCitation.checked : true;
                const chosenPreset = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
                executeInspection(stagedFile, chosenPreset, checkFormat, checkCitation);
            }
        });
    }

    const btnCancelStaging = document.getElementById("btnCancelStaging");
    if (btnCancelStaging) {
        btnCancelStaging.addEventListener("click", resetStaging);
    }

    const btnChangeStagedFile = document.getElementById("btnChangeStagedFile");
    if (btnChangeStagedFile) {
        btnChangeStagedFile.addEventListener("click", () => {
            const fileInput = document.getElementById("fileInput");
            if (fileInput) {
                fileInput.value = "";
                fileInput.click();
            }
        });
    }

    const btnStagingCreateCustom = document.getElementById("btnStagingCreateCustom");
    if (btnStagingCreateCustom) {
        btnStagingCreateCustom.addEventListener("click", openCustomPresetModal);
    }

    const btnOpenPresetModalFromStaging = document.getElementById("btnOpenPresetModalFromStaging");
    if (btnOpenPresetModalFromStaging) {
        btnOpenPresetModalFromStaging.addEventListener("click", openPresetModal);
    }

    // Unified Preset Modal
    const btnOpenPresetModal = document.getElementById("btnOpenPresetModal");
    if (btnOpenPresetModal) {
        btnOpenPresetModal.addEventListener("click", openPresetModal);
    }
    const btnClosePresetModal = document.getElementById("btnClosePresetModal");
    if (btnClosePresetModal) {
        btnClosePresetModal.addEventListener("click", closePresetModal);
    }
    const btnOpenCreateCustom = document.getElementById("btnOpenCreateCustomPreset");
    if (btnOpenCreateCustom) {
        btnOpenCreateCustom.addEventListener("click", () => {
            closePresetModal();
            openCustomPresetModal();
        });
    }

    // AutoFix buttons (Full vs Styles Only)
    const btnAutoFix = document.getElementById("btnAutoFix");
    if (btnAutoFix) {
        btnAutoFix.addEventListener("click", () => handleAutoFix("full"));
    }
    const btnAutoFixStylesOnly = document.getElementById("btnAutoFixStylesOnly");
    if (btnAutoFixStylesOnly) {
        btnAutoFixStylesOnly.addEventListener("click", () => handleAutoFix("styles_only"));
    }

    const cpLevelsCount = document.getElementById("cpHeadingLevelsCount");
    if (cpLevelsCount) {
        cpLevelsCount.addEventListener("change", updateHeadingCardsVisibility);
    }

    // Download buttons
    document.getElementById("btnDownloadFixed").addEventListener("click", () => {
        if (currentInspection.fixedBlob) {
            triggerFileDownload(currentInspection.fixedBlob, `${stripExt(currentInspection.fileName)}_chuan_hoa.docx`);
        }
    });

    const btnDownloadAnnotated = document.getElementById("btnDownloadAnnotated");
    if (btnDownloadAnnotated) {
        btnDownloadAnnotated.addEventListener("click", handleDownloadAnnotated);
    }

    // History controls (handled by top nav and full-page history buttons)
    const btnCloseHistory = document.getElementById("btnCloseHistory");
    if (btnCloseHistory) {
        btnCloseHistory.addEventListener("click", closeHistoryModal);
    }
    const btnClearAllHistory = document.getElementById("btnClearAllHistory");
    if (btnClearAllHistory) {
        btnClearAllHistory.addEventListener("click", handleClearAllHistory);
    }

    // Custom preset modal toggling
    const btnCloseCustomPreset = document.getElementById("btnCloseCustomPreset");
    if (btnCloseCustomPreset) {
        btnCloseCustomPreset.addEventListener("click", closeCustomPresetModal);
    }
    const btnCancelCustomPreset = document.getElementById("btnCancelCustomPreset");
    if (btnCancelCustomPreset) {
        btnCancelCustomPreset.addEventListener("click", closeCustomPresetModal);
    }
    document.getElementById("formCustomPreset").addEventListener("submit", handleSaveCustomPreset);

    // Category filter tabs
    document.querySelectorAll(".filter-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active-filter"));
            e.currentTarget.classList.add("active-filter");
            activeCategoryFilter = e.currentTarget.dataset.category;
            renderIssuesList(currentInspection.report ? currentInspection.report.issues : []);
        });
    });

    // Selective AutoFix Toolbar controls
    const chkSelectAll = document.getElementById("chkSelectAllIssues");
    if (chkSelectAll) {
        chkSelectAll.addEventListener("change", (e) => {
            const issues = currentInspection.report ? currentInspection.report.issues || [] : [];
            if (e.target.checked) {
                issues.forEach((iss) => selectedIssueIds.add(iss.id));
            } else {
                selectedIssueIds.clear();
            }
            renderIssuesList(issues);
            updateSelectedCount();
        });
    }

    const btnDeselectAll = document.getElementById("btnDeselectAllIssues");
    if (btnDeselectAll) {
        btnDeselectAll.addEventListener("click", () => {
            selectedIssueIds.clear();
            const issues = currentInspection.report ? currentInspection.report.issues || [] : [];
            renderIssuesList(issues);
            updateSelectedCount();
        });
    }

    const btnSelectErrors = document.getElementById("btnSelectErrorsOnly");
    if (btnSelectErrors) {
        btnSelectErrors.addEventListener("click", () => {
            selectedIssueIds.clear();
            const issues = currentInspection.report ? currentInspection.report.issues || [] : [];
            issues.forEach((iss) => {
                if (iss.severity === "ERROR") {
                    selectedIssueIds.add(iss.id);
                }
            });
            renderIssuesList(issues);
            updateSelectedCount();
        });
    }

    // Heading Numbering Modal controls
    const btnOpenHN = document.getElementById("btnOpenHeadingNumbering");
    if (btnOpenHN) {
        btnOpenHN.addEventListener("click", openHeadingNumberingModal);
    }
    const btnCloseHN = document.getElementById("btnCloseHeadingNumbering");
    if (btnCloseHN) {
        btnCloseHN.addEventListener("click", closeHeadingNumberingModal);
    }
    const btnCancelHN = document.getElementById("btnCancelHeadingNumbering");
    if (btnCancelHN) {
        btnCancelHN.addEventListener("click", closeHeadingNumberingModal);
    }
    const btnApplyHN = document.getElementById("btnApplyHeadingNumbering");
    if (btnApplyHN) {
        btnApplyHN.addEventListener("click", handleApplyHeadingNumbering);
    }

    // Heading Numbering live preview inputs
    document.querySelectorAll("input[name='hnMode']").forEach((radio) => {
        radio.addEventListener("change", updateHeadingLivePreview);
    });
    const prefixInput = document.getElementById("hnPrefixInput");
    if (prefixInput) {
        prefixInput.addEventListener("input", updateHeadingLivePreview);
    }
    const styleSelect = document.getElementById("hnStyleSelect");
    if (styleSelect) {
        styleSelect.addEventListener("change", updateHeadingLivePreview);
    }
    const sepSelect = document.getElementById("hnSeparatorSelect");
    if (sepSelect) {
        sepSelect.addEventListener("change", updateHeadingLivePreview);
    }

    // Quick pills
    document.querySelectorAll(".hn-quick-pill").forEach((pill) => {
        pill.addEventListener("click", (e) => {
            if (prefixInput) {
                prefixInput.value = e.currentTarget.dataset.val;
                updateHeadingLivePreview();
            }
        });
    });
}

/**
 * Switch active application screen ('welcome' | 'results' | 'history').
 * @param {'welcome' | 'results' | 'history'} screenName
 */
function showScreen(screenName) {
    const screens = {
        welcome: document.getElementById("welcomeScreen"),
        results: document.getElementById("resultsScreen"),
        history: document.getElementById("historyScreen")
    };
    Object.keys(screens).forEach((key) => {
        if (screens[key]) {
            if (key === screenName) {
                screens[key].classList.remove("hidden");
            } else {
                screens[key].classList.add("hidden");
            }
        }
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (screenName === "history") {
        renderHistoryScreen();
    }
    if (screenName === "welcome" && !stagedFile) {
        const dropZone = document.getElementById("dropZone");
        const stagingCard = document.getElementById("uploadStagingCard");
        if (dropZone) dropZone.classList.remove("hidden");
        if (stagingCard) stagingCard.classList.add("hidden");
    }
}

/**
 * Navigate to Home / Upload screen.
 */
function navigateToHome() {
    showScreen("welcome");
}

/**
 * Setup mobile view tab switching between preview and issues columns,
 * and fix resize bugs so desktop mode is never stuck in hidden state.
 */
function setupMobileTabs() {
    const tabBtnPreview = document.getElementById("tabBtnPreview");
    const tabBtnIssues = document.getElementById("tabBtnIssues");
    const previewCol = document.getElementById("previewColumn");
    const issuesCol = document.getElementById("issuesColumn");

    if (!tabBtnPreview || !tabBtnIssues || !previewCol || !issuesCol) return;

    function switchMobileTab(active) {
        if (window.innerWidth >= 1024) {
            // Always show both on desktop
            previewCol.classList.remove("hidden");
            issuesCol.classList.remove("hidden");
            return;
        }

        if (active === "preview") {
            tabBtnPreview.classList.add("active-tab");
            tabBtnIssues.classList.remove("active-tab");
            previewCol.classList.remove("hidden");
            issuesCol.classList.add("hidden");
        } else {
            tabBtnIssues.classList.add("active-tab");
            tabBtnPreview.classList.remove("active-tab");
            issuesCol.classList.remove("hidden");
            previewCol.classList.add("hidden");
        }
    }

    tabBtnPreview.addEventListener("click", () => switchMobileTab("preview"));
    tabBtnIssues.addEventListener("click", () => switchMobileTab("issues"));

    // Ensure responsive resize restores both columns on desktop
    window.addEventListener("resize", () => {
        if (window.innerWidth >= 1024) {
            previewCol.classList.remove("hidden");
            issuesCol.classList.remove("hidden");
        } else {
            const isPreview = tabBtnPreview.classList.contains("active-tab");
            switchMobileTab(isPreview ? "preview" : "issues");
        }
    });

    window.switchToPreviewTab = () => switchMobileTab("preview");
}

/**
 * Handle newly uploaded DOCX file.
 * Validates file and stages it on the welcome screen for preset selection.
 * @param {File} file
 */
function handleFileSelected(file) {
    if (!file.name.toLowerCase().endsWith(".docx")) {
        alert(window.i18n ? window.i18n.t("alertDocxOnly") : "Hệ thống chỉ hỗ trợ định dạng .docx.");
        return;
    }

    if (file.size > 30 * 1024 * 1024) {
        alert(window.i18n ? window.i18n.t("alertFileSizeLimit") : "Dung lượng file vượt quá giới hạn 30MB.");
        return;
    }

    stagedFile = file;

    // Show welcome screen
    showScreen("welcome");

    // Populate staging card
    const nameEl = document.getElementById("stagingFileName");
    if (nameEl) nameEl.textContent = file.name;
    const sizeEl = document.getElementById("stagingFileSize");
    if (sizeEl) sizeEl.textContent = formatFileSize(file.size);

    renderStagingPresetPicker();

    const dropZone = document.getElementById("dropZone");
    const stagingCard = document.getElementById("uploadStagingCard");
    if (dropZone) dropZone.classList.add("hidden");
    if (stagingCard) stagingCard.classList.remove("hidden");
}

/**
 * Reset file staging back to initial upload dropzone.
 */
function resetStaging() {
    stagedFile = null;
    const fileInput = document.getElementById("fileInput");
    if (fileInput) fileInput.value = "";
    const chkFormat = document.getElementById("chkScopeFormat");
    if (chkFormat) chkFormat.checked = true;
    const chkCitation = document.getElementById("chkScopeCitation");
    if (chkCitation) chkCitation.checked = true;
    const warningEl = document.getElementById("scopeValidationWarning");
    if (warningEl) warningEl.classList.add("hidden");
    const btnStart = document.getElementById("btnStartInspection");
    if (btnStart) {
        btnStart.classList.remove("opacity-50", "cursor-not-allowed");
        btnStart.disabled = false;
    }
    const dropZone = document.getElementById("dropZone");
    const stagingCard = document.getElementById("uploadStagingCard");
    if (stagingCard) stagingCard.classList.add("hidden");
    if (dropZone) dropZone.classList.remove("hidden");
}

/**
 * Render the active preset summary card in the staging area.
 */
function renderStagingPresetPicker() {
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    // Resolve active preset configuration
    const custom = window.presetStore ? window.presetStore.getCustomPreset(activePresetId) : null;
    const serverPreset = serverPresets.find((p) => p.id === activePresetId);
    const activeObj = custom || serverPreset;

    const nameEl = document.getElementById("stagingPresetName");
    const badgeEl = document.getElementById("stagingPresetTypeBadge");
    const marginSpecEl = document.getElementById("stagingPresetMarginSpec");
    const fontSpecEl = document.getElementById("stagingPresetFontSpec");
    const h1SpecEl = document.getElementById("stagingPresetH1Spec");
    const h2SpecEl = document.getElementById("stagingPresetH2Spec");
    const h3SpecEl = document.getElementById("stagingPresetH3Spec");
    const citSpecEl = document.getElementById("stagingPresetCitationSpec");

    if (custom) {
        if (nameEl) nameEl.textContent = custom.name;
        if (badgeEl) {
            badgeEl.textContent = isEn ? "Custom" : "Tùy chỉnh";
            badgeEl.className = "px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-600 text-white badge-preset-custom shrink-0";
        }
    } else {
        const pName = serverPreset ? serverPreset.name : (KNOWN_PRESET_NAMES[activePresetId] || activePresetId);
        if (nameEl) nameEl.textContent = pName;
        if (badgeEl) {
            badgeEl.textContent = isEn ? "Standard" : "Mặc định";
            badgeEl.className = "px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-600 text-white badge-preset-system shrink-0";
        }
    }

    // Margins specification
    if (marginSpecEl) {
        const m = (activeObj && activeObj.page_margin) || { left_cm: 3.5, top_cm: 2.5, bottom_cm: 2.5, right_cm: 2.0 };
        marginSpecEl.innerHTML = `
            <svg class="w-3 h-3 text-sky-500 dark:text-[#A1A1AA] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"/></svg>
            <span class="font-semibold text-slate-800 dark:text-[#D4D4D8]">${isEn ? "Margins:" : "Lề:"}</span>
            <span>${isEn ? "Left" : "Trái"} ${m.left_cm}cm • ${isEn ? "Top" : "Trên"} ${m.top_cm}cm • ${isEn ? "Bottom" : "Dưới"} ${m.bottom_cm}cm • ${isEn ? "Right" : "Phải"} ${m.right_cm}cm</span>
        `;
    }

    // Body font specification
    if (fontSpecEl) {
        const b = (activeObj && activeObj.body_text) || { font_family: ["Times New Roman"], font_size_pt: 13.0, line_spacing_value: 1.2 };
        const fontName = Array.isArray(b.font_family) ? b.font_family[0] : (b.font_family || "Times New Roman");
        const lineVal = b.line_spacing_value || b.line_spacing || 1.2;
        fontSpecEl.innerHTML = `
            <svg class="w-3 h-3 text-sky-500 dark:text-[#A1A1AA] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
            <span class="font-semibold text-slate-800 dark:text-[#D4D4D8]">${isEn ? "Body:" : "Chính văn:"}</span>
            <span>${fontName} ${b.font_size_pt}pt (${lineVal} line)</span>
        `;
    }

    // Headings and citation specifications
    const headings = (activeObj && activeObj.headings) ? activeObj.headings : [];
    const h0 = headings.find((h) => h.level === 0);
    const h1 = headings.find((h) => h.level === 1);
    const h2 = headings.find((h) => h.level === 2);
    const citationStyle = (activeObj && (activeObj.citation_style || (activeObj.citation && activeObj.citation.style))) || "IEEE";

    const formatHeadingText = (h, fallbackText) => {
        if (!h) return fallbackText;
        const parts = [];
        if (h.font_family && h.font_family.length > 0) {
            parts.push(h.font_family[0]);
        }
        if (h.font_size_pt) parts.push(`${h.font_size_pt}pt`);
        if (h.uppercase) parts.push(isEn ? "Uppercase" : "In hoa");
        if (h.bold) parts.push(isEn ? "Bold" : "Đậm");
        if (h.italic) parts.push(isEn ? "Italic" : "Nghiêng");
        const align = h.alignment === "CENTER" ? (isEn ? "Center" : "Giữa") : (h.alignment === "JUSTIFY" ? (isEn ? "Justify" : "Đều") : (isEn ? "Left" : "Trái"));
        return `${parts.join(" ")} (${align})`.trim();
    };

    if (h1SpecEl) {
        const text = formatHeadingText(h0, isEn ? "14pt Bold Uppercase (Center)" : "14pt In hoa Đậm (Giữa)");
        h1SpecEl.innerHTML = `
            <span class="spec-dot w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0"></span>
            <span class="font-semibold text-slate-800 dark:text-[#D4D4D8]">Heading 1:</span>
            <span>${escapeHtml(text)}</span>
        `;
    }

    if (h2SpecEl) {
        const text = formatHeadingText(h1, isEn ? "13pt Bold (Left)" : "13pt Đậm (Trái)");
        h2SpecEl.innerHTML = `
            <span class="spec-dot w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0"></span>
            <span class="font-semibold text-slate-800 dark:text-[#D4D4D8]">Heading 2:</span>
            <span>${escapeHtml(text)}</span>
        `;
    }

    if (h3SpecEl) {
        const text = formatHeadingText(h2, isEn ? "13pt Bold (Left)" : "13pt Đậm");
        h3SpecEl.innerHTML = `
            <span class="spec-dot w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0"></span>
            <span class="font-semibold text-slate-800 dark:text-[#D4D4D8]">Heading 3:</span>
            <span>${escapeHtml(text)}</span>
        `;
    }

    if (citSpecEl) {
        citSpecEl.innerHTML = `
            <span class="spec-dot w-1.5 h-1.5 rounded-full bg-indigo-500 shrink-0"></span>
            <span class="font-semibold text-slate-800 dark:text-[#D4D4D8]">${isEn ? "Citation:" : "Trích dẫn:"}</span>
            <span>${escapeHtml(citationStyle)}</span>
        `;
    }
}

/**
 * Execute document inspection on staged file with selected preset and inspection scopes.
 * @param {File} file
 * @param {string} presetId
 * @param {boolean} checkFormat
 * @param {boolean} checkCitation
 */
async function executeInspection(file, presetId, checkFormat = true, checkCitation = true) {
    const resolved = resolvePresetRequestParams(presetId);
    presetId = resolved.presetId;
    const presetName = resolvePresetDisplayName(presetId);
    const resolvedPresetId = resolved.resolvedPresetId;
    const customPresetPayload = resolved.customPresetPayload;

    if (window.presetStore) {
        window.presetStore.setActivePresetId(presetId);
    }

    showLoading(window.i18n ? window.i18n.t("loadingAnalyzing") : "Đang tải file và phân tích cấu trúc tài liệu...");

    try {
        const report = await window.apiService.inspectDocument(
            file,
            resolvedPresetId,
            customPresetPayload,
            checkFormat,
            checkCitation
        );

        currentInspection = {
            id: null,
            fileName: file.name,
            fileSize: file.size,
            originalBlob: file,
            report,
            fixedBlob: null,
            presetId,
            presetName,
            checkFormat,
            checkCitation
        };

        // Persist to IndexedDB
        if (window.inspectionDB) {
            const recordId = await window.inspectionDB.saveInspection({
                fileName: file.name,
                fileSize: file.size,
                presetId,
                presetName,
                passed: report.passed,
                totalErrors: report.total_errors,
                totalWarnings: report.total_warnings,
                originalBlob: file,
                report,
                checkFormat,
                checkCitation
            });
            currentInspection.id = recordId;
            await updateHistoryCountBadge();
        }

        hideLoading();
        resetStaging();
        displayInspectionResults(currentInspection);
    } catch (err) {
        hideLoading();
        console.error("Inspection error:", err);
        const prefix = window.i18n ? window.i18n.t("alertInspectError") : "Lỗi khi kiểm tra tài liệu: ";
        alert(prefix + (err.message || err));
    }
}

/**
 * Download annotated document with color highlights and margin warning banner.
 */
async function handleDownloadAnnotated() {
    if (!currentInspection.originalBlob) return;

    const { resolvedPresetId, customPresetPayload } = resolvePresetRequestParams(currentInspection.presetId || "ctu_cict");

    const checkFormat = currentInspection.checkFormat !== undefined ? currentInspection.checkFormat : true;
    const checkCitation = currentInspection.checkCitation !== undefined ? currentInspection.checkCitation : true;

    showLoading(window.i18n && window.i18n.getLanguage() === "en" ? "Generating annotated review file..." : "Đang tạo bản nhận xét lỗi và chú thích...");

    try {
        const result = await window.apiService.downloadAnnotatedDocument(
            currentInspection.originalBlob,
            resolvedPresetId,
            customPresetPayload,
            checkFormat,
            checkCitation
        );

        const blob = result && result.blob ? result.blob : result;
        const outFilename = (result && result.filename) ? result.filename : `${stripExt(currentInspection.fileName)}_nhan_xet_loi.docx`;

        hideLoading();
        triggerFileDownload(blob, outFilename);
    } catch (err) {
        hideLoading();
        console.error("Download annotated error:", err);
        alert("Lỗi khi tải bản nhận xét: " + (err.message || err));
    }
}

/**
 * Re-inspect active document when user changes preset on the review screen.
 * @param {string} newPresetId
 */
async function reInspectCurrentDocument(newPresetId) {
    if (!currentInspection.originalBlob) return;

    const resolved = resolvePresetRequestParams(newPresetId);
    newPresetId = resolved.presetId;
    const presetName = resolvePresetDisplayName(newPresetId);
    const resolvedPresetId = resolved.resolvedPresetId;
    const customPresetPayload = resolved.customPresetPayload;

    const checkFormat = currentInspection.checkFormat !== undefined ? currentInspection.checkFormat : true;
    const checkCitation = currentInspection.checkCitation !== undefined ? currentInspection.checkCitation : true;

    showLoading(window.i18n ? window.i18n.t("loadingAnalyzing") : "Đang phân tích tài liệu theo quy chuẩn mới...");

    try {
        const file = new File([currentInspection.originalBlob], currentInspection.fileName, {
            type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        });
        const report = await window.apiService.inspectDocument(
            file,
            resolvedPresetId,
            customPresetPayload,
            checkFormat,
            checkCitation
        );

        currentInspection.presetId = newPresetId;
        currentInspection.presetName = presetName;
        currentInspection.report = report;
        currentInspection.fixedBlob = null;
        currentInspection.checkFormat = checkFormat;
        currentInspection.checkCitation = checkCitation;

        // Save updated record
        if (window.inspectionDB) {
            const recordId = await window.inspectionDB.saveInspection({
                fileName: currentInspection.fileName,
                fileSize: currentInspection.fileSize,
                presetId: newPresetId,
                presetName,
                passed: report.passed,
                totalErrors: report.total_errors,
                totalWarnings: report.total_warnings,
                originalBlob: currentInspection.originalBlob,
                report,
                checkFormat,
                checkCitation
            });
            currentInspection.id = recordId;
            await updateHistoryCountBadge();
        }

        hideLoading();
        displayInspectionResults(currentInspection);
    } catch (err) {
        hideLoading();
        console.error("Re-inspection error:", err);
        const prefix = window.i18n ? window.i18n.t("alertInspectError") : "Lỗi khi kiểm tra tài liệu: ";
        alert(prefix + (err.message || err));
    }
}

/**
 * Render complete inspection view (summary, issues, A4 canvas preview).
 * @param {Object} inspection
 */
function displayInspectionResults(inspection) {
    showScreen("results");

    const report = inspection.report;

    // Document header info
    document.getElementById("docFileName").textContent = inspection.fileName;
    const resolvedPresetName = inspection.presetName || resolvePresetDisplayName(inspection.presetId) || (report && report.preset_name) || inspection.presetId;
    document.getElementById("docPresetName").textContent = resolvedPresetName;
    document.getElementById("docFileSize").textContent = formatFileSize(inspection.fileSize);

    // Summary status badge
    const statusBadge = document.getElementById("inspectionStatusBadge");
    if (report.passed) {
        statusBadge.className = "px-2.5 py-0.5 rounded text-xs font-semibold badge-soft-success";
        statusBadge.textContent = window.i18n ? window.i18n.t("passedBadge") : "ĐẠT CHUẨN";
    } else {
        statusBadge.className = "px-2.5 py-0.5 rounded text-xs font-semibold badge-soft-error";
        statusBadge.textContent = window.i18n ? window.i18n.t("failedBadge") : "CÓ LỖI";
    }

    document.getElementById("summaryErrorsCount").textContent = report.total_errors;
    document.getElementById("summaryWarningsCount").textContent = report.total_warnings;

    // AutoFix download button status
    const btnDownloadFixed = document.getElementById("btnDownloadFixed");
    if (inspection.fixedBlob) {
        btnDownloadFixed.classList.remove("hidden");
    } else {
        btnDownloadFixed.classList.add("hidden");
    }

    // Set unique issue IDs
    const issues = report.issues || [];
    issues.forEach((iss, idx) => {
        if (!iss.id) {
            iss.id = `iss_${iss.category.toLowerCase()}_${idx + 1}_${iss.location && iss.location.paragraph_index ? iss.location.paragraph_index : 0}`;
        }
    });
    selectedIssueIds = new Set(issues.map((iss) => iss.id));

    const checkFormat = inspection.checkFormat !== undefined ? inspection.checkFormat : (report && report.check_format !== undefined ? report.check_format : true);
    const checkCitation = inspection.checkCitation !== undefined ? inspection.checkCitation : (report && report.check_citation !== undefined ? report.check_citation : true);

    // Toggle filter category buttons based on active inspection scopes
    document.querySelectorAll(".filter-btn").forEach((btn) => {
        const cat = btn.dataset.category;
        if (cat === "PAGE_MARGIN" || cat === "TYPOGRAPHY" || cat === "HEADING" || cat === "CAPTION") {
            btn.style.display = checkFormat ? "" : "none";
        } else if (cat === "CITATION") {
            btn.style.display = checkCitation ? "" : "none";
        }
    });

    if (!checkFormat && activeCategoryFilter !== "ALL" && activeCategoryFilter !== "CITATION") {
        activeCategoryFilter = "ALL";
    }
    if (!checkCitation && activeCategoryFilter === "CITATION") {
        activeCategoryFilter = "ALL";
    }
    document.querySelectorAll(".filter-btn").forEach((btn) => {
        if (btn.dataset.category === activeCategoryFilter) {
            btn.classList.add("active-filter");
        } else {
            btn.classList.remove("active-filter");
        }
    });

    renderDocumentPreview(report, checkFormat);
    renderIssuesList(issues);
    updateSelectedCount();

    // Ensure desktop displays both columns
    if (window.innerWidth >= 1024) {
        document.getElementById("previewColumn").classList.remove("hidden");
        document.getElementById("issuesColumn").classList.remove("hidden");
    }
}

/**
 * Update the selective issues counter, header checkbox state, and AutoFix button.
 */
function updateSelectedCount() {
    const total = currentInspection.report && currentInspection.report.issues ? currentInspection.report.issues.length : 0;
    const count = selectedIssueIds.size;
    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    const badge = document.getElementById("selectedIssuesCountBadge");
    if (badge) {
        badge.textContent = `${count}/${total}`;
    }

    const chkAll = document.getElementById("chkSelectAllIssues");
    if (chkAll) {
        if (count === total && total > 0) {
            chkAll.checked = true;
            chkAll.indeterminate = false;
        } else if (count > 0) {
            chkAll.checked = false;
            chkAll.indeterminate = true;
        } else {
            chkAll.checked = false;
            chkAll.indeterminate = false;
        }
    }

    const btnAutoFix = document.getElementById("btnAutoFix");
    if (btnAutoFix) {
        if (count === 0) {
            btnAutoFix.textContent = isEn ? "AutoFix (0 selected)" : "Tự động sửa (0 mục)";
            btnAutoFix.classList.add("opacity-50", "cursor-not-allowed");
        } else {
            btnAutoFix.textContent = isEn ? `AutoFix (${count} selected)` : `Tự động sửa (${count} mục đã chọn)`;
            btnAutoFix.classList.remove("opacity-50", "cursor-not-allowed");
        }
    }
}

/**
 * Render the full document preview on the realistic A4 canvas.
 * Shows all paragraphs (headings, body, captions) and tables in exact document flow.
 * @param {Object} report
 */
function renderDocumentPreview(report, checkFormat = true) {
    const previewContainer = document.getElementById("documentPreviewContent");
    const marginDiagContainer = document.getElementById("previewMarginDiagnostic");
    previewContainer.innerHTML = "";
    marginDiagContainer.innerHTML = "";

    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    // 1. Render margin diagnostic banner only if format inspection was active
    if (!checkFormat) {
        marginDiagContainer.classList.add("hidden");
    } else {
        marginDiagContainer.classList.remove("hidden");
        const marginIssues = (report.issues || []).filter((i) => i.category === "PAGE_MARGIN");
        const MARGIN_SIDE_NAMES = {
            vi: { LEFT: "Lề trái", TOP: "Lề trên", RIGHT: "Lề phải", BOTTOM: "Lề dưới" },
            en: { LEFT: "Left", TOP: "Top", RIGHT: "Right", BOTTOM: "Bottom" }
        };
        const sideMap = isEn ? MARGIN_SIDE_NAMES.en : MARGIN_SIDE_NAMES.vi;

        if (marginIssues.length > 0) {
            // Group margin issues by section
            const secGroups = {};
            marginIssues.forEach((m) => {
                const sIdx = (m.location && m.location.section_index) || 1;
                if (!secGroups[sIdx]) secGroups[sIdx] = [];
                secGroups[sIdx].push(m);
            });

            const issuesSummary = Object.keys(secGroups).map((sIdx) => {
                const sIssues = secGroups[sIdx];
                const sSides = sIssues.map((m) => {
                    const rawSide = m.code.replace("MARGIN_", "").replace("_INVALID", "");
                    const sideName = sideMap[rawSide] || rawSide;
                    return `${sideName}: <span class="margin-actual-val font-semibold text-rose-600 dark:text-[#FCA5A5]">${escapeHtml(m.actual)}</span> (${isEn ? "Req:" : "Chuẩn:"} ${escapeHtml(m.expected)})`;
                }).join(", ");
                return `<span class="font-medium text-slate-800 dark:text-[#FAFAFA]">${isEn ? "Section" : "Phần"} ${sIdx}:</span> ${sSides}`;
            }).join(" • ");

            marginDiagContainer.innerHTML = `
                <div class="flex items-center gap-2 flex-wrap">
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold badge-soft-error shrink-0">${isEn ? "Margin Issues" : "Cần chỉnh lề"}</span>
                    <span class="text-slate-700 dark:text-[#D4D4D8] text-xs">${issuesSummary}</span>
                </div>
                <span class="text-[11px] text-slate-400 dark:text-[#71717A] hidden md:inline shrink-0">${isEn ? "Standard: Left 3.5cm, Top 2.5cm, Right 2.0cm, Bottom 2.5cm" : "Chuẩn: Trái 3.5cm, Trên 2.5cm, Phải 2.0cm, Dưới 2.5cm"}</span>
            `;
            marginDiagContainer.className = "max-w-[820px] mx-auto mb-3 px-3 py-2 rounded-lg text-xs bg-white dark:bg-[#18181B] border border-rose-200 dark:border-[#3F3F46] dark:border-l-[3px] dark:border-l-[#EF4444] flex items-center justify-between gap-2 shadow-xs";
        } else {
            marginDiagContainer.innerHTML = `
                <div class="flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold badge-soft-success shrink-0">${isEn ? "Valid" : "Hợp lệ"}</span>
                    <span class="text-slate-700 dark:text-[#D4D4D8] text-xs font-medium">${isEn ? "Margins: Left 3.5cm (Gutter), Top 2.5cm, Right 2.0cm, Bottom 2.5cm" : "Căn lề: Trái 3.5cm (Đóng gáy), Trên 2.5cm, Phải 2.0cm, Dưới 2.5cm"}</span>
                </div>
                <span class="text-[11px] text-slate-400 dark:text-[#71717A] hidden md:inline shrink-0">${isEn ? "Standard A4 Page" : "Trang chuẩn A4"}</span>
            `;
            marginDiagContainer.className = "is-valid max-w-[820px] mx-auto mb-3 px-3 py-2 rounded-lg text-xs bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] dark:border-l-[3px] dark:border-l-[#10B981] flex items-center justify-between gap-2 shadow-xs";
        }
    }

    // 2. Map issues to paragraph index and table index
    const paraIssueMap = {};
    const tableIssueMap = {};
    (report.issues || []).forEach((iss) => {
        if (iss.location && iss.location.paragraph_index) {
            const pIdx = iss.location.paragraph_index;
            if (!paraIssueMap[pIdx]) paraIssueMap[pIdx] = [];
            paraIssueMap[pIdx].push(iss);
        }
        if (iss.location && iss.location.table_index) {
            const tIdx = iss.location.table_index;
            if (!tableIssueMap[tIdx]) tableIssueMap[tIdx] = [];
            tableIssueMap[tIdx].push(iss);
        }
    });

    const elements = report.preview_elements || [];

    if (elements.length === 0) {
        previewContainer.innerHTML = `
            <div class="text-center py-20 text-slate-400">
                <p>${isEn ? "Document preview is empty." : "Không có nội dung để hiển thị."}</p>
            </div>
        `;
        return;
    }

    let lastSectionIdx = 0;

    elements.forEach((item) => {
        // Render section divider when transitioning to a new section
        const currSec = item.section_index || 1;
        if (currSec !== lastSectionIdx) {
            lastSectionIdx = currSec;
            const secDiv = document.createElement("div");
            secDiv.className = "my-5 py-1.5 px-3 rounded-lg bg-slate-100 dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-[#A1A1AA]";
            const isCover = item.is_cover || (currSec === 1 && report.structure_summary && report.structure_summary.cover_page_paragraphs && report.structure_summary.cover_page_paragraphs.includes(item.index));
            secDiv.innerHTML = `
                <div class="flex items-center gap-2">
                    <span class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-[#27272A] text-[10px] font-bold text-slate-700 dark:text-[#E4E4E7]">SECTION ${currSec}</span>
                    <span>${isCover ? (isEn ? "Cover Page (Protected)" : "Trang bìa (Được bảo vệ)") : (isEn ? `Section ${currSec}` : `Phần ${currSec}`)}</span>
                </div>
                <span class="text-[10px] text-slate-400 dark:text-[#71717A]">${isCover ? (isEn ? "Excluded from AutoFix" : "Không tự động sửa") : (isEn ? "Document Body" : "Nội dung văn bản")}</span>
            `;
            previewContainer.appendChild(secDiv);
        }

        if (item.element_type === "table") {
            const tblWrap = document.createElement("div");
            tblWrap.id = `doc-elem-tbl-${item.table_index}`;
            tblWrap.className = "my-4 transition-all";

            const hasTableIssue = tableIssueMap[item.table_index] && tableIssueMap[item.table_index].length > 0;
            const borderAccent = hasTableIssue ? "doc-has-error" : "";

            let tableHtml = `<div class="${borderAccent}">`;
            tableHtml += `<table class="academic-preview-table">`;

            if (item.table_headers && item.table_headers.length > 0) {
                tableHtml += `<thead><tr>`;
                item.table_headers.forEach((h) => {
                    tableHtml += `<th>${escapeHtml(h || "—")}</th>`;
                });
                tableHtml += `</tr></thead>`;
            }

            if (item.table_rows && item.table_rows.length > 0) {
                tableHtml += `<tbody>`;
                item.table_rows.forEach((row) => {
                    tableHtml += `<tr>`;
                    row.forEach((c) => {
                        tableHtml += `<td>${escapeHtml(c || "")}</td>`;
                    });
                    tableHtml += `</tr>`;
                });
                tableHtml += `</tbody>`;
            }

            tableHtml += `</table></div>`;
            tblWrap.innerHTML = tableHtml;
            previewContainer.appendChild(tblWrap);
            return;
        }

        // Paragraph element
        const pElem = document.createElement("div");
        pElem.id = `doc-elem-p-${item.index}`;
        pElem.dataset.paraIdx = item.index;

        const pIssues = paraIssueMap[item.index] || [];
        const hasError = pIssues.some((i) => i.severity === "ERROR");
        const hasWarning = pIssues.some((i) => i.severity === "WARNING");

        let borderClass = "";
        if (hasError) {
            borderClass = "doc-has-error";
        } else if (hasWarning) {
            borderClass = "doc-has-warning";
        }

        let alignClass = "text-justify";
        if (item.alignment === "LEFT") alignClass = "text-left";
        else if (item.alignment === "CENTER") alignClass = "text-center";
        else if (item.alignment === "RIGHT") alignClass = "text-right";

        let typographyStyle = `text-xs sm:text-sm text-slate-900 ${alignClass} leading-relaxed mb-2.5`;

        if (item.is_heading) {
            if (item.heading_level === 1) {
                const h1Align = item.alignment === "LEFT" ? "text-left" : "text-center";
                typographyStyle = `font-bold text-sm sm:text-base text-slate-950 uppercase tracking-wide mt-6 mb-2.5 pb-1 border-b border-slate-300 dark:border-[#27272A] ${h1Align}`;
            } else if (item.heading_level === 2) {
                const h2Align = item.alignment === "CENTER" ? "text-center" : "text-left";
                typographyStyle = `font-bold text-xs sm:text-sm text-slate-900 mt-4 mb-2 ${h2Align}`;
            } else {
                const h3Align = item.alignment === "CENTER" ? "text-center" : "text-left";
                typographyStyle = `font-semibold text-xs text-slate-800 mt-3 mb-1.5 ${h3Align}`;
            }
        } else if (item.is_caption) {
            const capAlign = item.alignment === "LEFT" ? "text-left" : "text-center";
            typographyStyle = `text-xs italic ${capAlign} font-semibold text-slate-700 my-2`;
        } else if (item.is_toc_or_figure_list || item.text.includes("\t")) {
            typographyStyle = "text-xs sm:text-sm text-slate-800 my-1 font-normal text-left";
        }

        if (item.is_cover) {
            pElem.classList.add("opacity-80");
        }

        pElem.className = `${borderClass} ${typographyStyle} transition-all relative group`;

        let contentHtml = "";
        if ((item.is_toc_or_figure_list || item.text.includes("\t")) && item.text.includes("\t")) {
            const parts = item.text.split("\t");
            const leftPart = parts[0].trim();
            const rightPart = parts.slice(1).join(" ").trim();
            contentHtml = `
                <div class="flex items-baseline justify-between w-full gap-2">
                    <span class="shrink-0 max-w-[80%]">${escapeHtml(leftPart)}</span>
                    <span class="flex-1 border-b border-dotted border-slate-300 dark:border-[#3F3F46] min-w-[20px] mb-1"></span>
                    <span class="shrink-0 font-medium text-slate-600 dark:text-[#A1A1AA] text-right">${escapeHtml(rightPart)}</span>
                </div>
            `;
        } else {
            contentHtml = `<span class="flex-1 break-words">${escapeHtml(item.text)}</span>`;
        }

        pElem.innerHTML = `
            <div class="flex items-start justify-between gap-2">
                ${contentHtml}
                <span class="text-[10px] text-slate-400 font-mono select-none opacity-40 group-hover:opacity-100 shrink-0">#${item.index}</span>
            </div>
            ${
                pIssues.length > 0
                    ? `<div class="mt-1 flex flex-wrap gap-1">
                        ${pIssues
                            .map((iss) => {
                                const isErr = iss.severity === "ERROR";
                                const badgeCls = isErr ? "badge-soft-error" : "badge-soft-warning";
                                const codeLabel = isEn ? iss.code : (ISSUE_CODE_LABELS.vi[iss.code] || iss.code);
                                return `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold ${badgeCls}">
                                    <span class="w-1.5 h-1.5 rounded-full ${isErr ? "bg-rose-500" : "bg-amber-500"}"></span>
                                    ${escapeHtml(codeLabel)}
                                </span>`;
                            })
                            .join("")}
                    </div>`
                    : ""
            }
        `;

        previewContainer.appendChild(pElem);
    });
}

/**
 * Render issues list in the right editorial reviewer panel.
 * @param {Array} issues
 */
function renderIssuesList(issues) {
    const container = document.getElementById("issuesListContainer");
    container.innerHTML = "";

    const filtered = activeCategoryFilter === "ALL" ? issues : issues.filter((i) => i.category === activeCategoryFilter);

    const countLabel = document.getElementById("filteredCountLabel");
    if (countLabel) {
        const suffix = window.i18n ? window.i18n.t("issuesSuffix") : "vấn đề";
        countLabel.textContent = `${filtered.length} ${suffix}`;
    }

    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="text-center py-16 text-slate-400 dark:text-slate-500 text-xs">
                <p data-i18n="noIssuesInCategory">${isEn ? "No issues detected in this category." : "Không phát hiện vấn đề nào trong danh mục này."}</p>
            </div>
        `;
        return;
    }

    filtered.forEach((issue) => {
        const card = document.createElement("div");
        const isError = issue.severity === "ERROR";
        card.className = `issue-card ${isError ? "issue-error" : "issue-warning"}`;

        const dotColor = isError ? "bg-rose-500" : "bg-amber-500";
        const tagClass = isError ? "badge-soft-error" : "badge-soft-warning";
        const severityLabel = isError ? (isEn ? "Error" : "Lỗi") : isEn ? "Warning" : "Cảnh báo";
        const catName = getCategoryDisplayName(issue.category);

        const locText = issue.location && issue.location.paragraph_index
            ? `${isEn ? "Paragraph" : "Đoạn"} ${issue.location.paragraph_index}`
            : issue.location && issue.location.table_index
            ? `${isEn ? "Table" : "Bảng"} ${issue.location.table_index}`
            : "";

        const expectedLabel = isEn ? "Expected:" : "Quy định:";
        const actualLabel = isEn ? "Actual:" : "Thực tế:";

        const issueId = issue.id || `iss_${issue.category.toLowerCase()}_${issue.code}_${issue.location && issue.location.paragraph_index ? issue.location.paragraph_index : 0}`;
        issue.id = issueId;
        const isSelected = selectedIssueIds.has(issueId);

        card.innerHTML = `
            <div class="flex items-center justify-between mb-1.5 gap-2">
                <div class="flex items-center gap-2 min-w-0">
                    <input type="checkbox" class="issue-select-chk cursor-pointer rounded border-slate-300 dark:border-[#3F3F46] dark:bg-[#18181B] text-sky-600 focus:ring-sky-500 shrink-0" data-issue-id="${escapeHtml(issueId)}" ${isSelected ? "checked" : ""}>
                    <span class="issue-badge inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold ${tagClass} truncate">
                        <span class="w-1.5 h-1.5 rounded-full ${dotColor}"></span>
                        ${severityLabel} • ${catName}
                    </span>
                </div>
                ${locText ? `<span class="issue-loc-text text-slate-400 dark:text-[#71717A] text-[11px] font-mono shrink-0">${locText}</span>` : ""}
            </div>
            <p class="issue-title font-medium text-xs text-slate-800 dark:text-[#F4F4F5] mb-1 leading-snug">${escapeHtml(issue.message)}</p>
            ${
                issue.location && issue.location.snippet
                    ? `<div class="issue-snippet-box bg-slate-50 dark:bg-[#1C1C21] p-2 rounded border border-slate-200 dark:border-[#27272A] font-mono text-[11px] text-slate-600 dark:text-[#A1A1AA] mb-2 truncate">
                        "${escapeHtml(issue.location.snippet)}"
                    </div>`
                    : ""
            }
            <div class="grid grid-cols-2 gap-2 text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                <div><span class="issue-param-label text-slate-400 dark:text-[#71717A]">${expectedLabel}</span> <span class="issue-param-expected font-semibold text-slate-700 dark:text-[#D4D4D8]">${escapeHtml(String(issue.expected))}</span></div>
                <div><span class="issue-param-label text-slate-400 dark:text-[#71717A]">${actualLabel}</span> <span class="issue-param-actual font-semibold text-rose-600 dark:text-[#FCA5A5]">${escapeHtml(String(issue.actual))}</span></div>
            </div>
            ${
                issue.suggestion
                    ? `<div class="issue-suggestion-box text-slate-500 dark:text-[#A1A1AA] dark:bg-[#1C1C21] italic text-[11px] pt-1.5 px-2 py-1 rounded border-t border-slate-100 dark:border-[#27272A] truncate">
                        ${escapeHtml(issue.suggestion)}
                    </div>`
                    : ""
            }
        `;

        // Click on issue card to jump to corresponding document element
        card.addEventListener("click", (e) => {
            if (e.target.classList.contains("issue-select-chk")) return;

            document.querySelectorAll(".issue-card").forEach((c) => c.classList.remove("active-target"));
            card.classList.add("active-target");

            // Cache current scroll position of the issues list container
            const issuesContainer = document.getElementById("issuesListContainer");
            const preservedScrollTop = issuesContainer ? issuesContainer.scrollTop : 0;

            jumpToIssueLocation(issue);

            // Re-assert issues list scroll position
            if (issuesContainer) {
                issuesContainer.scrollTop = preservedScrollTop;
                requestAnimationFrame(() => {
                    if (issuesContainer.scrollTop !== preservedScrollTop) {
                        issuesContainer.scrollTop = preservedScrollTop;
                    }
                });
            }
        });

        const chk = card.querySelector(".issue-select-chk");
        if (chk) {
            chk.addEventListener("change", (e) => {
                if (e.target.checked) {
                    selectedIssueIds.add(issueId);
                } else {
                    selectedIssueIds.delete(issueId);
                }
                updateSelectedCount();
            });
        }

        container.appendChild(card);
    });
}

/**
 * Scroll document preview wrapper to focus on target paragraph or table
 * without triggering viewport or sibling container scrolling.
 * @param {Object} issue
 */
function jumpToIssueLocation(issue) {
    if (window.switchToPreviewTab && window.innerWidth < 1024) {
        window.switchToPreviewTab();
    }

    let targetElem = null;

    if (issue.location && issue.location.paragraph_index !== undefined && issue.location.paragraph_index !== null) {
        targetElem = document.getElementById(`doc-elem-p-${issue.location.paragraph_index}`);
    } else if (issue.location && issue.location.table_index !== undefined && issue.location.table_index !== null) {
        targetElem = document.getElementById(`doc-elem-tbl-${issue.location.table_index}`);
    } else if (issue.category === "PAGE_MARGIN") {
        targetElem = document.getElementById("previewMarginDiagnostic");
    }

    if (targetElem) {
        const wrapper = document.getElementById("documentPreviewWrapper");
        if (wrapper) {
            // Compute relative target coordinates within the scrollable preview pane
            const targetRect = targetElem.getBoundingClientRect();
            const wrapperRect = wrapper.getBoundingClientRect();
            const relativeOffsetTop = wrapper.scrollTop + (targetRect.top - wrapperRect.top);
            const targetScrollTop = relativeOffsetTop - (wrapper.clientHeight / 2) + (targetRect.height / 2);

            wrapper.scrollTo({
                top: Math.max(0, targetScrollTop),
                behavior: "smooth"
            });
        }

        // Trigger pulse highlight on target element
        targetElem.classList.remove("doc-target-highlight");
        void targetElem.offsetWidth;
        targetElem.classList.add("doc-target-highlight");
    }
}

/**
 * Handle AutoFix request for selected issues (full) or template styles only.
 * @param {string} mode 'full' or 'styles_only'
 */
async function handleAutoFix(mode = "full") {
    if (!currentInspection.originalBlob) return;

    let selectionPayload = null;
    if (mode === "styles_only") {
        selectionPayload = {
            mode: "styles_only",
            heading_numbering: activeHeadingNumbering
        };
        showLoading(window.i18n ? window.i18n.t("loadingAutoFixStylesOnly") : "Đang chuẩn hóa bộ Styles & Danh mục đa cấp trong file...");
    } else {
        if (selectedIssueIds.size === 0) {
            const msg = window.i18n ? window.i18n.t("alertSelectAtLeastOne") : "Vui lòng chọn ít nhất 1 mục cần sửa trước khi bấm Tự động sửa.";
            alert(msg);
            return;
        }

        const issues = currentInspection.report ? currentInspection.report.issues || [] : [];
        const selectedItems = issues.filter((iss) => selectedIssueIds.has(iss.id));

        const selectedParagraphs = [];
        selectedItems.forEach((iss) => {
            if (iss.location && iss.location.paragraph_index) {
                if (!selectedParagraphs.includes(iss.location.paragraph_index)) {
                    selectedParagraphs.push(iss.location.paragraph_index);
                }
            }
        });

        const fixMargins = selectedItems.some((iss) => iss.category === "PAGE_MARGIN");
        const fixCaptions = selectedItems.some((iss) => iss.category === "CAPTION");

        selectionPayload = {
            mode: "full",
            selected_paragraphs: selectedParagraphs,
            fix_margins: fixMargins,
            fix_captions: fixCaptions,
            heading_numbering: activeHeadingNumbering
        };

        showLoading(window.i18n ? window.i18n.t("loadingAutoFix") : "Đang tự động chuẩn hóa định dạng văn bản...");
    }

    const { resolvedPresetId, customPresetPayload } = resolvePresetRequestParams(currentInspection.presetId || "ctu_cict");

    try {
        const autoFixFn = (window.apiService && (window.apiService.autoFixDocument || window.apiService.autofixDocument))
            ? (window.apiService.autoFixDocument || window.apiService.autofixDocument).bind(window.apiService)
            : null;

        if (!autoFixFn) {
            throw new Error(window.i18n && window.i18n.getLanguage() === "en" ? "AutoFix service not initialized. Please refresh the page." : "Dịch vụ AutoFix chưa khởi tạo xong. Vui lòng tải lại trang.");
        }

        const result = await autoFixFn(
            currentInspection.originalBlob,
            resolvedPresetId,
            customPresetPayload,
            selectionPayload,
            mode
        );

        const fixedBlob = result && result.blob ? result.blob : result;
        const fallbackSuffix = mode === "styles_only" ? "_styles_chuan.docx" : "_chuan_hoa.docx";
        const outFilename = (result && result.filename) ? result.filename : `${stripExt(currentInspection.fileName)}${fallbackSuffix}`;

        currentInspection.fixedBlob = fixedBlob;

        // Update fixed Blob in IndexedDB
        if (window.inspectionDB && currentInspection.id) {
            await window.inspectionDB.updateFixedBlob(currentInspection.id, fixedBlob);
            await updateHistoryCountBadge();
        }

        hideLoading();
        document.getElementById("btnDownloadFixed").classList.remove("hidden");

        const successMsg = mode === "styles_only"
            ? (window.i18n ? window.i18n.t("alertAutoFixStylesSuccess") : "Đã chuẩn hóa Styles và Danh mục đa cấp thành công mà không thay đổi nội dung văn bản!")
            : (window.i18n ? window.i18n.t("alertAutoFixSuccess") : "Đã tự động sửa định dạng thành công!");
        alert(successMsg);

        // Download fixed file automatically
        triggerFileDownload(fixedBlob, outFilename);
    } catch (err) {
        hideLoading();
        console.error("AutoFix error:", err);
        const prefix = window.i18n ? window.i18n.t("alertAutoFixError") : "Lỗi khi tự động sửa: ";
        alert(prefix + (err.message || err));
    }
}

/**
 * Open Unified Presets Modal.
 */
function openPresetModal() {
    const modal = document.getElementById("presetModal");
    if (!modal) return;

    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";

    // 1. Render system presets
    const sysContainer = document.getElementById("systemPresetsListContainer");
    sysContainer.innerHTML = "";
    serverPresets.forEach((p) => {
        const isCurrent = p.id === activePresetId;
        const row = document.createElement("div");
        row.className = `preset-chip-item p-2.5 rounded-lg border cursor-pointer transition flex items-center justify-between ${
            isCurrent
                ? "active bg-sky-50 dark:bg-[#27272A] border-sky-400 dark:border-[#52525B] text-sky-950 dark:text-[#FAFAFA]"
                : "bg-white dark:bg-[#18181B] border-slate-200 dark:border-[#27272A] hover:bg-slate-50 dark:hover:bg-[#202024] text-slate-800 dark:text-[#A1A1AA]"
        }`;
        row.innerHTML = `
            <div>
                <div class="preset-name font-bold text-xs dark:text-[#FAFAFA]">${escapeHtml(p.name)}</div>
                <div class="preset-desc text-[11px] text-slate-500 dark:text-[#71717A] mt-0.5">${escapeHtml(p.description || "")}</div>
            </div>
            ${isCurrent ? `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-sky-600 dark:bg-[#3F3F46] text-white dark:text-[#FAFAFA] shrink-0 ml-2">Đang chọn</span>` : ""}
        `;
        row.addEventListener("click", () => {
            selectPreset(p.id);
        });
        sysContainer.appendChild(row);
    });

    // 2. Render custom presets
    const customContainer = document.getElementById("customPresetsListContainer");
    customContainer.innerHTML = "";
    const customPresets = window.presetStore ? window.presetStore.getCustomPresets() : [];

    if (customPresets.length === 0) {
        customContainer.innerHTML = `
            <div class="text-slate-400 dark:text-[#71717A] text-[11px] italic py-2">
                Chưa có quy chuẩn tùy chỉnh nào. Bấm nút "+ Tạo quy chuẩn mới" bên trên để tạo.
            </div>
        `;
    } else {
        customPresets.forEach((p) => {
            const isCurrent = p.id === activePresetId;
            const row = document.createElement("div");
            row.className = `preset-chip-item p-2.5 rounded-lg border cursor-pointer transition flex items-center justify-between ${
                isCurrent
                    ? "active bg-sky-50 dark:bg-[#27272A] border-sky-400 dark:border-[#52525B] text-sky-950 dark:text-[#FAFAFA]"
                    : "bg-white dark:bg-[#18181B] border-slate-200 dark:border-[#27272A] hover:bg-slate-50 dark:hover:bg-[#202024] text-slate-800 dark:text-[#A1A1AA]"
            }`;
            row.innerHTML = `
                <div class="flex-1 min-w-0 pr-2">
                    <div class="preset-name font-bold text-xs truncate dark:text-[#FAFAFA]">${escapeHtml(p.name)}</div>
                    <div class="preset-desc text-[11px] text-slate-500 dark:text-[#71717A] mt-0.5">Lề: T${p.page_margin.top_cm}cm, D${p.page_margin.bottom_cm}cm, Tr${p.page_margin.left_cm}cm, P${p.page_margin.right_cm}cm • Font: ${p.body_text.font_family[0]} ${p.body_text.font_size_pt}pt</div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                    ${isCurrent ? `<span class="px-2 py-0.5 rounded text-[10px] font-bold bg-sky-600 dark:bg-[#3F3F46] text-white dark:text-[#FAFAFA]">Đang chọn</span>` : ""}
                    <button type="button" class="btn-del-custom p-1 text-slate-400 hover:text-rose-600 transition" title="Xóa quy chuẩn này">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                    </button>
                </div>
            `;
            row.addEventListener("click", (e) => {
                if (e.target.closest(".btn-del-custom")) return;
                selectPreset(p.id);
            });
            const btnDel = row.querySelector(".btn-del-custom");
            if (btnDel) {
                btnDel.addEventListener("click", (e) => {
                    e.stopPropagation();
                    if (confirm(`Bạn có chắc muốn xóa quy chuẩn '${p.name}'?`)) {
                        window.presetStore.deleteCustomPreset(p.id);
                        openPresetModal();
                    }
                });
            }
            customContainer.appendChild(row);
        });
    }

    modal.classList.remove("hidden");
}

function closePresetModal() {
    const modal = document.getElementById("presetModal");
    if (modal) modal.classList.add("hidden");
}

/**
 * Select a preset and re-inspect active document.
 * @param {string} presetId
 */
async function selectPreset(presetId) {
    if (window.presetStore) {
        window.presetStore.setActivePresetId(presetId);
    }
    updatePresetLabel();
    renderStagingPresetPicker();
    closePresetModal();

    if (currentInspection && currentInspection.originalBlob) {
        await reInspectCurrentDocument(presetId);
    }
}

/**
 * Settings dropdown popover toggle and handlers.
 */
function toggleSettingsDropdown() {
    const dd = document.getElementById("settingsDropdown");
    if (!dd) return;
    if (dd.classList.contains("hidden")) {
        openSettingsDropdown();
    } else {
        closeSettingsDropdown();
    }
}

function openSettingsDropdown() {
    const dd = document.getElementById("settingsDropdown");
    if (!dd) return;
    const currentTheme = window.presetStore ? window.presetStore.getUISettings().theme || "system" : "system";
    updateThemeSelectionUI(currentTheme);
    dd.classList.remove("hidden");
    const btn = document.getElementById("btnOpenSettings");
    if (btn) btn.setAttribute("aria-expanded", "true");
}

function closeSettingsDropdown() {
    const dd = document.getElementById("settingsDropdown");
    if (dd && !dd.classList.contains("hidden")) {
        dd.classList.add("hidden");
        const btn = document.getElementById("btnOpenSettings");
        if (btn) btn.setAttribute("aria-expanded", "false");
    }
}

/**
 * Navigation Drawer handlers.
 */
function openNavDrawer() {
    const drawer = document.getElementById("navDrawer");
    if (drawer) {
        drawer.classList.remove("hidden");
        updateHistoryCountBadge();
    }
}

function closeNavDrawer() {
    const drawer = document.getElementById("navDrawer");
    if (drawer) {
        drawer.classList.add("hidden");
    }
}

/**
 * Dynamically show/hide Heading 1..5 cards in Custom Preset modal based on selected level count.
 */
function updateHeadingCardsVisibility() {
    const select = document.getElementById("cpHeadingLevelsCount");
    const count = select ? (parseInt(select.value, 10) || 3) : 3;
    for (let i = 1; i <= 5; i++) {
        const card = document.getElementById(`cpCardH${i}`);
        if (card) {
            if (i <= count) {
                card.classList.remove("hidden");
            } else {
                card.classList.add("hidden");
            }
        }
    }
}
window.updateHeadingCardsVisibility = updateHeadingCardsVisibility;

/**
 * Open / Close Custom Preset modal.
 */
function openCustomPresetModal() {
    const form = document.getElementById("formCustomPreset");
    if (form) form.reset();
    const cpName = document.getElementById("cpName");
    if (cpName) cpName.value = "";
    const cpTop = document.getElementById("cpTopMargin");
    if (cpTop) cpTop.value = "2.5";
    const cpBottom = document.getElementById("cpBottomMargin");
    if (cpBottom) cpBottom.value = "2.5";
    const cpLeft = document.getElementById("cpLeftMargin");
    if (cpLeft) cpLeft.value = "3.5";
    const cpRight = document.getElementById("cpRightMargin");
    if (cpRight) cpRight.value = "2.0";
    const cpFont = document.getElementById("cpFontName");
    if (cpFont) cpFont.value = "Times New Roman";
    const cpSize = document.getElementById("cpFontSize");
    if (cpSize) cpSize.value = "13.0";
    const cpLine = document.getElementById("cpLineSpacing");
    if (cpLine) cpLine.value = "1.2";
    const cpIndent = document.getElementById("cpFirstLineIndent");
    if (cpIndent) cpIndent.value = "0.0";
    const cpAlign = document.getElementById("cpBodyAlignment");
    if (cpAlign) cpAlign.value = "JUSTIFY";

    // Heading Levels Count (1 to 5)
    const cpLevels = document.getElementById("cpHeadingLevelsCount");
    if (cpLevels) cpLevels.value = "3";

    // Heading 1 defaults
    const cpH1F = document.getElementById("cpH1Font");
    if (cpH1F) cpH1F.value = "Times New Roman";
    const cpH1S = document.getElementById("cpH1Size");
    if (cpH1S) cpH1S.value = "14.0";
    const cpH1A = document.getElementById("cpH1Align");
    if (cpH1A) cpH1A.value = "CENTER";
    const cpH1B = document.getElementById("cpH1Bold");
    if (cpH1B) cpH1B.checked = true;
    const cpH1U = document.getElementById("cpH1Uppercase");
    if (cpH1U) cpH1U.checked = true;

    // Heading 2 defaults
    const cpH2F = document.getElementById("cpH2Font");
    if (cpH2F) cpH2F.value = "Times New Roman";
    const cpH2S = document.getElementById("cpH2Size");
    if (cpH2S) cpH2S.value = "13.0";
    const cpH2A = document.getElementById("cpH2Align");
    if (cpH2A) cpH2A.value = "LEFT";
    const cpH2B = document.getElementById("cpH2Bold");
    if (cpH2B) cpH2B.checked = true;
    const cpH2U = document.getElementById("cpH2Uppercase");
    if (cpH2U) cpH2U.checked = true;

    // Heading 3 defaults
    const cpH3F = document.getElementById("cpH3Font");
    if (cpH3F) cpH3F.value = "Times New Roman";
    const cpH3S = document.getElementById("cpH3Size");
    if (cpH3S) cpH3S.value = "13.0";
    const cpH3A = document.getElementById("cpH3Align");
    if (cpH3A) cpH3A.value = "LEFT";
    const cpH3B = document.getElementById("cpH3Bold");
    if (cpH3B) cpH3B.checked = true;
    const cpH3I = document.getElementById("cpH3Italic");
    if (cpH3I) cpH3I.checked = false;

    // Heading 4 defaults
    const cpH4F = document.getElementById("cpH4Font");
    if (cpH4F) cpH4F.value = "Times New Roman";
    const cpH4S = document.getElementById("cpH4Size");
    if (cpH4S) cpH4S.value = "13.0";
    const cpH4A = document.getElementById("cpH4Align");
    if (cpH4A) cpH4A.value = "LEFT";
    const cpH4B = document.getElementById("cpH4Bold");
    if (cpH4B) cpH4B.checked = true;
    const cpH4I = document.getElementById("cpH4Italic");
    if (cpH4I) cpH4I.checked = true;

    // Heading 5 defaults
    const cpH5F = document.getElementById("cpH5Font");
    if (cpH5F) cpH5F.value = "Times New Roman";
    const cpH5S = document.getElementById("cpH5Size");
    if (cpH5S) cpH5S.value = "13.0";
    const cpH5A = document.getElementById("cpH5Align");
    if (cpH5A) cpH5A.value = "LEFT";
    const cpH5B = document.getElementById("cpH5Bold");
    if (cpH5B) cpH5B.checked = false;
    const cpH5I = document.getElementById("cpH5Italic");
    if (cpH5I) cpH5I.checked = true;

    const cpCit = document.getElementById("cpCitationStyle");
    if (cpCit) cpCit.value = "IEEE";

    updateHeadingCardsVisibility();
    document.getElementById("customPresetModal").classList.remove("hidden");
}
window.openCustomPresetModal = openCustomPresetModal;

function closeCustomPresetModal() {
    document.getElementById("customPresetModal").classList.add("hidden");
}
window.closeCustomPresetModal = closeCustomPresetModal;

/**
 * Handle saving custom preset form.
 * @param {Event} e
 */
function handleSaveCustomPreset(e) {
    e.preventDefault();

    const name = document.getElementById("cpName").value.trim();
    if (!name) return;

    const topMargin = parseFloat(document.getElementById("cpTopMargin").value) || 2.5;
    const bottomMargin = parseFloat(document.getElementById("cpBottomMargin").value) || 2.5;
    const leftMargin = parseFloat(document.getElementById("cpLeftMargin").value) || 3.5;
    const rightMargin = parseFloat(document.getElementById("cpRightMargin").value) || 2.0;

    const fontName = document.getElementById("cpFontName").value || "Times New Roman";
    const fontSize = parseFloat(document.getElementById("cpFontSize").value) || 13.0;
    const lineSpacing = parseFloat(document.getElementById("cpLineSpacing").value) || 1.2;
    const rawIndent = document.getElementById("cpFirstLineIndent").value;
    const firstLineIndent = rawIndent !== "" ? parseFloat(rawIndent) : 0.0;
    const bodyAlignment = document.getElementById("cpBodyAlignment").value || "JUSTIFY";

    const h1Font = (document.getElementById("cpH1Font") && document.getElementById("cpH1Font").value) || fontName;
    const h1Size = parseFloat(document.getElementById("cpH1Size").value) || 14.0;
    const h1Align = document.getElementById("cpH1Align").value || "CENTER";
    const h1Bold = document.getElementById("cpH1Bold").checked;
    const h1Uppercase = document.getElementById("cpH1Uppercase").checked;

    const h2Font = (document.getElementById("cpH2Font") && document.getElementById("cpH2Font").value) || fontName;
    const h2Size = parseFloat(document.getElementById("cpH2Size").value) || 13.0;
    const h2Align = document.getElementById("cpH2Align").value || "LEFT";
    const h2Bold = document.getElementById("cpH2Bold").checked;
    const h2Uppercase = document.getElementById("cpH2Uppercase").checked;

    const h3Font = (document.getElementById("cpH3Font") && document.getElementById("cpH3Font").value) || fontName;
    const h3Size = parseFloat(document.getElementById("cpH3Size").value) || 13.0;
    const h3Align = document.getElementById("cpH3Align").value || "LEFT";
    const h3Bold = document.getElementById("cpH3Bold").checked;
    const h3Italic = document.getElementById("cpH3Italic").checked;

    const levelCount = parseInt(document.getElementById("cpHeadingLevelsCount").value, 10) || 3;
    const headings = [];

    // Level 0: Heading 1
    if (levelCount >= 1) {
        headings.push({
            level: 0,
            title_pattern: "^(?:CHƯƠNG|CHAPTER)\\s+\\d+",
            font_family: [h1Font],
            font_size_pt: h1Size,
            bold: h1Bold,
            italic: false,
            uppercase: h1Uppercase,
            alignment: h1Align,
            indent_cm: 0.0
        });
    }

    // Level 1: Heading 2
    if (levelCount >= 2) {
        headings.push({
            level: 1,
            title_pattern: "^\\d+\\.\\d+",
            font_family: [h2Font],
            font_size_pt: h2Size,
            bold: h2Bold,
            italic: false,
            uppercase: h2Uppercase,
            alignment: h2Align,
            indent_cm: 0.0
        });
    }

    // Level 2: Heading 3
    if (levelCount >= 3) {
        headings.push({
            level: 2,
            title_pattern: "^\\d+\\.\\d+\\.\\d+",
            font_family: [h3Font],
            font_size_pt: h3Size,
            bold: h3Bold,
            italic: h3Italic,
            uppercase: false,
            alignment: h3Align,
            indent_cm: 0.0
        });
    }

    // Level 3: Heading 4
    if (levelCount >= 4) {
        const h4Font = (document.getElementById("cpH4Font") && document.getElementById("cpH4Font").value) || fontName;
        const h4Size = parseFloat(document.getElementById("cpH4Size").value) || 13.0;
        const h4Align = document.getElementById("cpH4Align").value || "LEFT";
        const h4Bold = document.getElementById("cpH4Bold").checked;
        const h4Italic = document.getElementById("cpH4Italic").checked;
        headings.push({
            level: 3,
            title_pattern: "^\\d+\\.\\d+\\.\\d+\\.\\d+",
            font_family: [h4Font],
            font_size_pt: h4Size,
            bold: h4Bold,
            italic: h4Italic,
            uppercase: false,
            alignment: h4Align,
            indent_cm: 0.0
        });
    }

    // Level 4: Heading 5
    if (levelCount >= 5) {
        const h5Font = (document.getElementById("cpH5Font") && document.getElementById("cpH5Font").value) || fontName;
        const h5Size = parseFloat(document.getElementById("cpH5Size").value) || 13.0;
        const h5Align = document.getElementById("cpH5Align").value || "LEFT";
        const h5Bold = document.getElementById("cpH5Bold").checked;
        const h5Italic = document.getElementById("cpH5Italic").checked;
        headings.push({
            level: 4,
            title_pattern: "^\\d+\\.\\d+\\.\\d+\\.\\d+\\.\\d+",
            font_family: [h5Font],
            font_size_pt: h5Size,
            bold: h5Bold,
            italic: h5Italic,
            uppercase: false,
            alignment: h5Align,
            indent_cm: 0.0
        });
    }

    const citationStyle = document.getElementById("cpCitationStyle").value || "IEEE";

    const presetPayload = {
        id: `custom_${Date.now()}`,
        name,
        description: `Quy chuẩn tùy chỉnh ${name}`,
        base_preset_id: "ctu_cict",
        citation_style: citationStyle,
        page_margin: {
            top_cm: topMargin,
            bottom_cm: bottomMargin,
            left_cm: leftMargin,
            right_cm: rightMargin,
            tolerance_cm: 0.15
        },
        body_text: {
            font_family: [fontName],
            font_size_pt: fontSize,
            font_size_tolerance_pt: 0.5,
            line_spacing_type: "MULTIPLE",
            line_spacing_value: lineSpacing,
            line_spacing_tolerance: 0.1,
            space_before_pt: 6.0,
            space_after_pt: 0.0,
            spacing_tolerance_pt: 2.0,
            first_line_indent_cm: firstLineIndent,
            indent_tolerance_cm: 0.25,
            alignment: bodyAlignment
        },
        headings: headings,
        citation: {
            style: citationStyle,
            in_text_pattern: citationStyle === "APA" ? "\\((?:[A-ZÀ-Ỹa-zà-ỹ\\s&]+,\\s*\\d{4}[a-z]?(?:;\\s*)?)+\\)" : "\\[(\\d+(?:\\s*,\\s*\\d+)*|\\d+\\s*-\\s*\\d+)\\]",
            check_unused_references: true,
            check_missing_citations: true,
            check_alphabetical_order: citationStyle === "APA",
            check_numbering_order: citationStyle === "IEEE",
            hanging_indent_cm: 1.0
        }
    };

    window.presetStore.saveCustomPreset(presetPayload);
    closeCustomPresetModal();
    alert(window.i18n ? window.i18n.t("alertPresetSaved") : "Đã lưu quy chuẩn tùy chỉnh thành công!");
    selectPreset(presetPayload.id);
}

/**
 * Render the dedicated full-page History screen.
 */
async function renderHistoryScreen() {
    const container = document.getElementById("historyPageListContainer");
    const countText = document.getElementById("historyTotalCountText");
    const usageDetailText = document.getElementById("historyStorageUsageDetailText");
    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    if (!container) return;
    container.innerHTML = `<div class="text-center py-12 text-slate-400 text-xs">${isEn ? "Loading history..." : "Đang tải lịch sử..."}</div>`;

    if (!window.inspectionDB) return;

    try {
        const usage = await window.inspectionDB.getStorageUsage();
        if (usageDetailText) {
            usageDetailText.textContent = usage.formatted;
        }

        const items = await window.inspectionDB.getAllSummaries();
        if (countText) {
            countText.textContent = isEn ? `${items.length} documents` : `${items.length} tài liệu`;
        }

        if (items.length === 0) {
            container.innerHTML = `
                <div class="text-center py-16 bg-white dark:bg-[#121215] rounded-xl border border-slate-200 dark:border-[#27272A] p-8 shadow-xs">
                    <div class="w-12 h-12 mx-auto mb-3 rounded-full bg-slate-100 dark:bg-[#18181B] border border-transparent dark:border-[#27272A] flex items-center justify-center text-slate-400 dark:text-[#A1A1AA]">
                        <svg class="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"/></svg>
                    </div>
                    <h3 class="text-sm font-bold text-slate-800 dark:text-[#FAFAFA] mb-1">${isEn ? "No inspection history saved yet" : "Chưa có lịch sử kiểm tra nào"}</h3>
                    <p class="text-xs text-slate-400 dark:text-[#71717A] mb-4">${isEn ? "Uploaded documents will be automatically saved here for quick review." : "Các tài liệu sau khi kiểm tra sẽ tự động được lưu lại tại đây."}</p>
                    <button class="btn btn-primary cursor-pointer" onclick="showScreen('welcome')">${isEn ? "Upload document to inspect" : "Tải tài liệu lên kiểm tra"}</button>
                </div>
            `;
            return;
        }

        container.innerHTML = "";
        items.forEach((item) => {
            const card = document.createElement("div");
            card.className = "history-item-card bg-white dark:bg-[#141417] p-4 rounded-xl border border-slate-200 dark:border-[#242429] flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-300 dark:hover:border-[#3F3F46] transition shadow-xs";

            const dateStr = new Date(item.createdAt).toLocaleString("vi-VN");
            const statusBadge = item.passed
                ? `<span class="px-2.5 py-1 rounded-md text-xs font-semibold badge-soft-success">${isEn ? "PASSED" : "ĐẠT CHUẨN"}</span>`
                : `<span class="px-2.5 py-1 rounded-md text-xs font-semibold badge-soft-error">${item.totalErrors} ${isEn ? "errors" : "lỗi"}</span>`;

            card.innerHTML = `
                <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-2.5 mb-1.5">
                        <svg class="w-5 h-5 text-sky-600 dark:text-[#60A5FA] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M7 21h10a2 2 0 002-2V9.414a1 1 0 00-.293-.707l-5.414-5.414A1 1 0 0012.586 3H7a2 2 0 00-2 2v14a2 2 0 002 2z"/></svg>
                        <h4 class="font-bold text-sm text-slate-900 dark:text-[#FAFAFA] truncate" title="${escapeHtml(item.fileName)}">${escapeHtml(item.fileName)}</h4>
                        ${statusBadge}
                    </div>
                    <div class="text-xs text-slate-500 dark:text-[#71717A] flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>${dateStr}</span>
                        <span>•</span>
                        <span>${formatFileSize(item.fileSize)}</span>
                        <span>•</span>
                        <span class="text-sky-600 dark:text-[#A1A1AA] font-medium">${escapeHtml(resolvePresetDisplayName(item.presetId))}</span>
                    </div>
                </div>
                <div class="flex items-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-[#27272A]">
                    <button class="btn-review btn btn-primary flex items-center gap-1 cursor-pointer">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"/></svg>
                        <span>${isEn ? "Review" : "Xem lại"}</span>
                    </button>
                    <button class="btn-download-original btn flex items-center gap-1 cursor-pointer" title="${isEn ? "Download Original File" : "Tải file Word gốc"}">
                        <svg class="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"/></svg>
                        <span>${isEn ? "Download Original" : "Tải file gốc"}</span>
                    </button>
                    <button class="btn-delete btn hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-800 flex items-center gap-1 cursor-pointer">
                        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
                        <span>${isEn ? "Delete" : "Xóa"}</span>
                    </button>
                </div>
            `;

            card.querySelector(".btn-review").addEventListener("click", async () => {
                const fullRecord = await window.inspectionDB.getInspection(item.id);
                if (fullRecord) {
                    currentInspection = fullRecord;
                    displayInspectionResults(fullRecord);
                }
            });

            card.querySelector(".btn-download-original").addEventListener("click", async () => {
                const fullRecord = await window.inspectionDB.getInspection(item.id);
                if (fullRecord && fullRecord.originalBlob) {
                    triggerFileDownload(fullRecord.originalBlob, fullRecord.fileName);
                } else {
                    alert(isEn ? "Original file not found in storage." : "Không tìm thấy dữ liệu file gốc trong bộ nhớ.");
                }
            });

            card.querySelector(".btn-delete").addEventListener("click", async () => {
                if (confirm(`${isEn ? "Delete record for" : "Xóa lịch sử bài"} '${item.fileName}'?`)) {
                    await window.inspectionDB.deleteInspection(item.id);
                    if (currentInspection && currentInspection.id === item.id) {
                        currentInspection = {
                            id: null,
                            fileName: null,
                            fileSize: 0,
                            originalBlob: null,
                            report: null,
                            fixedBlob: null,
                            presetId: null,
                            presetName: null
                        };
                    }
                    await updateHistoryCountBadge();
                    renderHistoryScreen();
                }
            });

            container.appendChild(card);
        });
    } catch (e) {
        console.error("Failed to load history:", e);
    }
}

function openHistoryModal() {
    showScreen("history");
}

function closeHistoryModal() {
    // Legacy support
}

/**
 * Clear all inspection history records in IndexedDB.
 */
async function handleClearAllHistory() {
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const msg = isEn ? "Are you sure you want to clear all inspection history in this browser?" : "Bạn có chắc chắn muốn xóa toàn bộ lịch sử kiểm tra trong trình duyệt không?";
    if (!confirm(msg)) return;

    if (window.inspectionDB) {
        await window.inspectionDB.clearAll();
        currentInspection = {
            id: null,
            fileName: null,
            fileSize: 0,
            originalBlob: null,
            report: null,
            fixedBlob: null,
            presetId: null,
            presetName: null
        };
        await updateHistoryCountBadge();
        renderHistoryScreen();
    }
}

/**
 * Update the count badge on the History button and Drawer.
 */
async function updateHistoryCountBadge() {
    if (!window.inspectionDB) return;
    try {
        const summaries = await window.inspectionDB.getAllSummaries();
        const count = summaries.length;
        const badge = document.getElementById("historyCountBadge");
        if (badge) {
            badge.textContent = count;
            badge.classList.toggle("hidden", count === 0);
        }
        const navBadge = document.getElementById("navHistoryBadge");
        if (navBadge) {
            navBadge.textContent = count;
            navBadge.classList.toggle("hidden", count === 0);
        }
        const drawerBadge = document.getElementById("drawerHistoryBadge");
        if (drawerBadge) {
            drawerBadge.textContent = count;
        }

        // Update storage estimation in Drawer and History Modal
        if (window.inspectionDB.getStorageUsage) {
            const usage = await window.inspectionDB.getStorageUsage();
            const drawerStorageUsage = document.getElementById("drawerStorageUsage");
            if (drawerStorageUsage) {
                drawerStorageUsage.textContent = usage.formatted;
            }
            const bar = document.getElementById("drawerStorageBar");
            if (bar) {
                const pct = Math.min(100, Math.max(2, (usage.bytes / (50 * 1024 * 1024)) * 100));
                bar.style.width = `${pct}%`;
            }
            const historyStorageText = document.getElementById("historyStorageUsageText");
            if (historyStorageText) {
                historyStorageText.textContent = usage.formatted;
            }
        }
    } catch (e) {}
}

/**
 * Heading Numbering Live Preview modal handlers.
 */
function openHeadingNumberingModal() {
    const modal = document.getElementById("headingNumberingModal");
    if (!modal) return;
    modal.classList.remove("hidden");
    updateHeadingLivePreview();
}

function closeHeadingNumberingModal() {
    const modal = document.getElementById("headingNumberingModal");
    if (modal) modal.classList.add("hidden");
}

function updateHeadingLivePreview() {
    const modeAuto = document.getElementById("hnModeAuto").checked;
    const autoPanel = document.getElementById("hnAutoConfigPanel");
    if (autoPanel) {
        if (modeAuto) {
            autoPanel.classList.remove("opacity-50", "pointer-events-none");
        } else {
            autoPanel.classList.add("opacity-50", "pointer-events-none");
        }
    }

    const previewBox = document.getElementById("hnLivePreviewBox");
    if (!previewBox) return;

    if (!modeAuto) {
        previewBox.innerHTML = `
            <div class="italic text-slate-500">Giữ nguyên văn bản gốc của tiêu đề (Chỉ định dạng font chữ, cỡ chữ, và lề theo quy chuẩn).</div>
        `;
        return;
    }

    const prefix = document.getElementById("hnPrefixInput").value.trim();
    const style = document.getElementById("hnStyleSelect").value;
    const sep = document.getElementById("hnSeparatorSelect").value;

    let ch1 = "1", ch2 = "2";
    let subPrefix1 = "1", subPrefix2 = "2";

    if (style === "roman") {
        ch1 = "I"; ch2 = "II";
        subPrefix1 = "I"; subPrefix2 = "II";
    } else if (style === "alpha") {
        ch1 = "A"; ch2 = "B";
        subPrefix1 = "A"; subPrefix2 = "B";
    }

    const pfxStr = prefix ? `${prefix} ` : "";

    previewBox.innerHTML = `
        <div class="font-bold text-slate-900 dark:text-white uppercase">${pfxStr}${ch1}${sep} GIỚI THIỆU TỔNG QUAN</div>
        <div class="font-bold text-slate-800 dark:text-slate-100 pl-3">${subPrefix1}.1 Đặt vấn đề nghiên cứu</div>
        <div class="font-semibold text-slate-700 dark:text-slate-200 pl-6">${subPrefix1}.1.1 Phạm vi và đối tượng</div>
        <div class="font-bold text-slate-800 dark:text-slate-100 pl-3">${subPrefix1}.2 Mục tiêu đề tài</div>
        <div class="font-bold text-slate-900 dark:text-white uppercase mt-2">${pfxStr}${ch2}${sep} CƠ SỞ LÝ THUYẾT</div>
        <div class="font-bold text-slate-800 dark:text-slate-100 pl-3">${subPrefix2}.1 Tổng quan kiến trúc hệ thống</div>
    `;
}

function handleApplyHeadingNumbering() {
    const isAuto = document.getElementById("hnModeAuto").checked;
    const prefix = document.getElementById("hnPrefixInput").value.trim();
    const style = document.getElementById("hnStyleSelect").value;
    const sep = document.getElementById("hnSeparatorSelect").value;

    activeHeadingNumbering = {
        mode: isAuto ? "auto" : "preserve",
        prefix,
        style,
        separator: sep
    };

    closeHeadingNumberingModal();
    alert(window.i18n ? window.i18n.t("alertHnSaved") : "Đã lưu tùy chọn đánh số tiêu đề!");
}

/**
 * Utility: Show / hide global loading spinner.
 */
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

/**
 * Utility: Trigger browser file download from Blob or result object.
 */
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

/**
 * Utility: Format byte size to readable string.
 */
function formatFileSize(bytes) {
    if (!bytes || bytes === 0) return "0 KB";
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
    return (bytes / 1024).toFixed(0) + " KB";
}

/**
 * Utility: Strip extension from filename.
 */
function stripExt(name) {
    if (!name) return "document";
    return name.replace(/\.[^/.]+$/, "");
}

/**
 * Utility: Escape HTML string to prevent XSS.
 */
function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}
