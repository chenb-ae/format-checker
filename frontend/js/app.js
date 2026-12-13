// main UI controller: state, initialization, staging, and inspection flow

let currentInspection = {
    id: null,
    fileName: null,
    fileSize: 0,
    originalBlob: null,
    report: null,
    presetId: null,
    presetName: null
};

let activeCategoryFilter = "ALL";
let serverPresets = [];
let citationVerificationCache = null;
let activeHeadingNumbering = {
    mode: "preserve",
    prefix: "Chương",
    style: "arabic",
    separator: "."
};

let stagedFile = null;

document.addEventListener("DOMContentLoaded", async () => {
    if (window.i18n) {
        window.i18n.init();
    }
    initTheme();
    setupSystemThemeListener();

    // bind UI controls immediately so controls work before backend presets finish loading
    setupEventListeners();
    setupMobileTabs();
    syncActiveNav("welcome");
    updatePresetLabel();
    renderStagingPresetPicker();

    await Promise.all([
        loadServerPresets(),
        updateHistoryCountBadge()
    ]);
    updatePresetLabel();
    renderStagingPresetPicker();
});

function resolvePresetDisplayName(presetId) {
    if (!presetId) return "";

    if (window.presetStore) {
        const custom = window.presetStore.getCustomPreset(presetId);
        if (custom) {
            const prefix = window.i18n && window.i18n.getLanguage() === "en" ? "[Custom]" : "[Tùy chỉnh]";
            return `${prefix} ${custom.name}`;
        }
    }

    const found = serverPresets.find((p) => p.id === presetId);
    if (found) return found.name;

    if (KNOWN_PRESET_NAMES[presetId]) return KNOWN_PRESET_NAMES[presetId];

    return presetId;
}

// fall back to an active server preset when localStorage holds a deleted or stale ID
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

// fetch server presets and drop stale active preset IDs from localStorage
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

function updatePresetLabel() {
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    const name = resolvePresetDisplayName(activePresetId) || "Trường CNTT & TT";
    const label = document.getElementById("docPresetName");
    if (label) label.textContent = name;
}

function setupEventListeners() {
    const fileInput = document.getElementById("fileInput");
    const dropZone = document.getElementById("dropZone");

    // #dropZone is <label for="fileInput">, so reset value on change to allow re-selecting the same file
    if (fileInput) {
        fileInput.addEventListener("change", async (e) => {
            const file = e.target.files && e.target.files[0];
            if (file) {
                await handleFileSelected(file);
                e.target.value = "";
            }
        });
    }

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

    const bindClick = (id, fn) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("click", fn);
    };

    bindClick("btnOpenNavDrawer", openNavDrawer);
    bindClick("btnCloseNavDrawer", closeNavDrawer);
    bindClick("navDrawerBackdrop", closeNavDrawer);
    bindClick("drawerBtnHome", () => { closeNavDrawer(); showScreen("welcome"); });
    bindClick("drawerBtnHistory", () => { closeNavDrawer(); showScreen("history"); });
    bindClick("drawerBtnClearHistory", () => handleClearAllHistory());
    bindClick("navBtnHome", () => showScreen("welcome"));
    bindClick("navBtnHistory", () => showScreen("history"));
    bindClick("btnHistoryBackToHome", () => showScreen("welcome"));
    bindClick("btnHistoryClearAll", handleClearAllHistory);
    bindClick("brandLogoHome", () => showScreen("welcome"));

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
        btn.addEventListener("click", (e) => applyThemeMode(e.currentTarget.dataset.themeVal));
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
    document.querySelectorAll(".word-term-choice-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            const val = e.currentTarget.dataset.wordTermVal;
            if (window.i18n) {
                window.i18n.setWordTermLang(val);
                updateThemeSelectionUI(window.presetStore ? window.presetStore.getUISettings().theme || "system" : "system");
            }
        });
    });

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
        const welcomeScreen = document.getElementById("welcomeScreen");
        const stagingCard = document.getElementById("uploadStagingCard");
        if ((welcomeScreen && !welcomeScreen.classList.contains("hidden")) || (stagingCard && !stagingCard.classList.contains("hidden"))) {
            renderStagingPresetPicker();
        }
        updateHistoryCountBadge();
        const expModal = document.getElementById("exportOptionsModal");
        if (expModal && expModal.open) {
            updateExportMarginBadge();
            syncExportModalState();
            updateExportHeadingPreview();
        }
        if (typeof refreshPresetModalLanguage === "function") {
            refreshPresetModalLanguage();
        }
    });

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
        }
        if (warningEl) warningEl.classList.add("hidden");
        if (btnStartInspection) {
            btnStartInspection.classList.remove("opacity-50", "cursor-not-allowed");
            btnStartInspection.disabled = false;
        }
        return true;
    };

    if (chkScopeFormat) chkScopeFormat.addEventListener("change", validateInspectionScope);
    if (chkScopeCitation) chkScopeCitation.addEventListener("change", validateInspectionScope);

    if (btnStartInspection) {
        btnStartInspection.addEventListener("click", () => {
            if (!stagedFile) return;
            if (!validateInspectionScope()) {
                const msg = window.i18n ? window.i18n.t("alertSelectAtLeastOneScope") : "Vui lòng chọn ít nhất một nội dung kiểm tra.";
                alert(msg);
                return;
            }
            const checkFormat = chkScopeFormat ? chkScopeFormat.checked : true;
            const checkCitation = chkScopeCitation ? chkScopeCitation.checked : true;
            const chosenPreset = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
            executeInspection(stagedFile, chosenPreset, checkFormat, checkCitation);
        });
    }

    bindClick("btnCancelStaging", resetStaging);
    bindClick("btnChangeStagedFile", () => {
        const fi = document.getElementById("fileInput");
        if (fi) {
            fi.value = "";
            fi.click();
        }
    });
    bindClick("btnStagingCreateCustom", () => openPresetEditor("create"));
    bindClick("btnStagingPresetCard", () => openPresetModal());
    bindClick("btnWelcomePresetCard", () => openPresetModal());
    bindClick("btnWelcomeViewAllHistory", () => showScreen("history"));
    bindClick("btnOpenPresetModal", () => openPresetModal());
    bindClick("btnClosePresetModal", closePresetModal);
    bindClick("btnCancelPresetModal", closePresetModal);
    bindClick("btnApplySelectedPreset", handleApplySelectedPreset);
    bindClick("btnDeleteSelectedPreset", handleDeleteSelectedPreset);
    bindClick("btnEditSelectedPreset", () => openPresetEditor("edit"));
    bindClick("btnOpenCreateCustomPreset", () => openPresetEditor("create"));
    bindClick("btnCancelPresetEdit", handleCancelPresetEdit);
    bindClick("btnSavePresetChanges", () => saveEditedPreset(false));
    bindClick("btnSavePresetAsNew", () => saveEditedPreset(true));

    const presetModalSelect = document.getElementById("presetModalSelect");
    if (presetModalSelect) {
        presetModalSelect.addEventListener("change", (e) => renderPresetPreview(e.target.value));
    }

    const presetEditForm = document.getElementById("presetEditForm");
    if (presetEditForm) {
        presetEditForm.addEventListener("input", updateLiveEditPreview);
        presetEditForm.addEventListener("change", updateLiveEditPreview);
        presetEditForm.addEventListener("submit", (e) => {
            e.preventDefault();
            const canOverwrite = presetModalMode === "edit" && Boolean(editingSourcePreset && editingSourcePreset.isCustom);
            saveEditedPreset(!canOverwrite);
        });
    }

    bindClick("btnVerifyCitations", handleVerifyCitations);

    const cpLevelsCount = document.getElementById("cpHeadingLevelsCount");
    if (cpLevelsCount) cpLevelsCount.addEventListener("change", updateHeadingCardsVisibility);

    if (typeof setupDialogLightDismissFallback === "function") {
        setupDialogLightDismissFallback();
    }

    document.querySelectorAll(".filter-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active-filter"));
            e.currentTarget.classList.add("active-filter");
            activeCategoryFilter = e.currentTarget.dataset.category;
            renderIssuesList(currentInspection.report ? currentInspection.report.issues : []);
        });
    });

    bindClick("btnOpenExportModal", openExportOptionsModal);
    bindClick("btnCloseExportModal", closeExportOptionsModal);
    bindClick("btnCancelExportModal", closeExportOptionsModal);
    bindClick("btnConfirmExport", handleConfirmExport);

    ["expApplyStyles", "expApplyMargins", "expApplyAnnotations"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener("change", syncExportModalState);
    });
    ["expHnModePreserve", "expHnModeAuto", "expHnPrefix", "expHnStyle", "expHnSep"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener("change", updateExportHeadingPreview);
            el.addEventListener("input", updateExportHeadingPreview);
        }
    });
}

function syncActiveNav(screenName) {
    const isHistory = screenName === "history";
    [
        ["navBtnHome", !isHistory],
        ["drawerBtnHome", !isHistory],
        ["navBtnHistory", isHistory],
        ["drawerBtnHistory", isHistory]
    ].forEach(([id, isActive]) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.toggle("active", isActive);
        if (isActive) {
            el.setAttribute("aria-current", "page");
        } else {
            el.removeAttribute("aria-current");
        }
    });
}

function showScreen(screenName) {
    const screens = {
        welcome: document.getElementById("welcomeScreen"),
        results: document.getElementById("resultsScreen"),
        history: document.getElementById("historyScreen")
    };
    Object.keys(screens).forEach((key) => {
        if (screens[key]) {
            screens[key].classList.toggle("hidden", key !== screenName);
        }
    });
    syncActiveNav(screenName);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (screenName === "history") {
        renderHistoryScreen();
    }
    if (screenName === "welcome" && !stagedFile) {
        const dropZone = document.getElementById("dropZone");
        const quickPanel = document.getElementById("welcomeQuickPanel");
        const stagingCard = document.getElementById("uploadStagingCard");
        if (dropZone) dropZone.classList.remove("hidden");
        if (quickPanel) quickPanel.classList.remove("hidden");
        if (stagingCard) stagingCard.classList.add("hidden");
    }
}

function setupMobileTabs() {
    const tabBtnPreview = document.getElementById("tabBtnPreview");
    const tabBtnIssues = document.getElementById("tabBtnIssues");
    const previewCol = document.getElementById("previewColumn");
    const issuesCol = document.getElementById("issuesColumn");

    if (!tabBtnPreview || !tabBtnIssues || !previewCol || !issuesCol) return;

    function switchMobileTab(active) {
        if (window.innerWidth >= DUAL_PANE_MIN_WIDTH) {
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

    window.addEventListener("resize", () => {
        if (window.innerWidth >= DUAL_PANE_MIN_WIDTH) {
            previewCol.classList.remove("hidden");
            issuesCol.classList.remove("hidden");
        } else {
            const isPreview = tabBtnPreview.classList.contains("active-tab");
            switchMobileTab(isPreview ? "preview" : "issues");
        }
    });

    window.switchToPreviewTab = () => switchMobileTab("preview");
}

// validate and stage uploaded DOCX file
async function handleFileSelected(file) {
    const fileName = (file && file.name) ? file.name : "document.docx";
    if (!fileName.toLowerCase().endsWith(".docx")) {
        alert(window.i18n ? window.i18n.t("alertDocxOnly") : "Hệ thống chỉ hỗ trợ định dạng .docx.");
        return;
    }

    if (file.size > 20 * 1024 * 1024) {
        alert(window.i18n ? window.i18n.t("alertFileSizeLimit") : "Dung lượng file vượt quá giới hạn 20MB.");
        return;
    }

    // buffer bytes in RAM so mobile browsers do not invalidate the File handle
    try {
        const buffer = await file.arrayBuffer();
        const memBlob = new Blob([buffer], {
            type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        });
        memBlob.name = fileName;
        stagedFile = memBlob;
    } catch (readErr) {
        console.warn("Could not pre-buffer file via arrayBuffer, falling back to File object:", readErr);
        stagedFile = file;
    }

    showScreen("welcome");

    const nameEl = document.getElementById("stagingFileName");
    if (nameEl) nameEl.textContent = file.name;
    const sizeEl = document.getElementById("stagingFileSize");
    if (sizeEl) sizeEl.textContent = formatFileSize(file.size);

    renderStagingPresetPicker();

    const dropZone = document.getElementById("dropZone");
    const quickPanel = document.getElementById("welcomeQuickPanel");
    const stagingCard = document.getElementById("uploadStagingCard");
    if (dropZone) dropZone.classList.add("hidden");
    if (quickPanel) quickPanel.classList.add("hidden");
    if (stagingCard) stagingCard.classList.remove("hidden");
}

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
    const quickPanel = document.getElementById("welcomeQuickPanel");
    const stagingCard = document.getElementById("uploadStagingCard");
    if (stagingCard) stagingCard.classList.add("hidden");
    if (dropZone) dropZone.classList.remove("hidden");
    if (quickPanel) quickPanel.classList.remove("hidden");
}

function renderStagingPresetPicker() {
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    const custom = window.presetStore ? window.presetStore.getCustomPreset(activePresetId) : null;
    const serverPreset = serverPresets.find((p) => p.id === activePresetId);

    const displayName = custom
        ? custom.name
        : (serverPreset ? serverPreset.name : (KNOWN_PRESET_NAMES[activePresetId] || activePresetId));
    const badgeText = custom ? (isEn ? "Custom" : "Tùy chỉnh") : (isEn ? "Standard" : "Mặc định");
    const badgeCls = custom ? "badge-preset-custom" : "badge-preset-system";

    ["stagingPresetName", "welcomePresetName"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.textContent = displayName;
    });
    ["stagingPresetTypeBadge", "welcomePresetBadge"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.textContent = badgeText;
            el.className = badgeCls;
        }
    });
}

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

        citationVerificationCache = null;
        currentInspection = {
            id: null,
            fileName: file.name,
            fileSize: file.size,
            originalBlob: file,
            report,
            presetId,
            presetName,
            checkFormat,
            checkCitation
        };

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

        citationVerificationCache = null;
        currentInspection.presetId = newPresetId;
        currentInspection.presetName = presetName;
        currentInspection.report = report;
        currentInspection.checkFormat = checkFormat;
        currentInspection.checkCitation = checkCitation;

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

function displayInspectionResults(inspection) {
    showScreen("results");

    const report = inspection.report;
    document.getElementById("docFileName").textContent = inspection.fileName;
    const resolvedPresetName = inspection.presetName || resolvePresetDisplayName(inspection.presetId) || (report && report.preset_name) || inspection.presetId;
    document.getElementById("docPresetName").textContent = resolvedPresetName;
    document.getElementById("docFileSize").textContent = formatFileSize(inspection.fileSize);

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

    const issues = report.issues || [];
    issues.forEach((iss, idx) => {
        if (!iss.id) {
            iss.id = `iss_${iss.category.toLowerCase()}_${idx + 1}_${iss.location && iss.location.paragraph_index ? iss.location.paragraph_index : 0}`;
        }
    });

    const checkFormat = inspection.checkFormat !== undefined ? inspection.checkFormat : (report && report.check_format !== undefined ? report.check_format : true);
    const checkCitation = inspection.checkCitation !== undefined ? inspection.checkCitation : (report && report.check_citation !== undefined ? report.check_citation : true);

    document.querySelectorAll(".filter-btn").forEach((btn) => {
        const cat = btn.dataset.category;
        if (cat === "PAGE_MARGIN") {
            btn.style.display = "none";
        } else if (cat === "TYPOGRAPHY" || cat === "HEADING" || cat === "CAPTION") {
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
        btn.classList.toggle("active-filter", btn.dataset.category === activeCategoryFilter);
    });

    renderDocumentPreview(report, checkFormat);
    renderIssuesList(issues);

    if (window.innerWidth >= DUAL_PANE_MIN_WIDTH) {
        document.getElementById("previewColumn").classList.remove("hidden");
        document.getElementById("issuesColumn").classList.remove("hidden");
    } else if (window.switchToPreviewTab) {
        window.switchToPreviewTab();
    }
}
