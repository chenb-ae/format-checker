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
let activeSeverityFilter = "ALL";
let serverPresets = [];
let serverPresetsLoadState = "idle"; // idle | loading | loaded | error
let serverPresetsLoadPromise = null;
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

    // hydrate cached server presets synchronously for 0ms UI before background refresh
    if (window.presetStore && typeof window.presetStore.getCachedServerPresets === "function") {
        serverPresets = window.presetStore.getCachedServerPresets();
    }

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

// fetch server presets, cache in localStorage, and refresh open preset modal
async function loadServerPresets({ force = false } = {}) {
    if (serverPresetsLoadPromise && !force) {
        return serverPresetsLoadPromise;
    }

    serverPresetsLoadState = "loading";
    if (serverPresets.length === 0 && typeof refreshOpenPresetModalAfterServerLoad === "function") {
        refreshOpenPresetModalAfterServerLoad();
    }

    const request = (async () => {
        try {
            const fetched = await window.apiService.fetchPresets();
            if (Array.isArray(fetched) && fetched.length > 0) {
                serverPresets = fetched;
                if (window.presetStore && typeof window.presetStore.saveCachedServerPresets === "function") {
                    window.presetStore.saveCachedServerPresets(fetched);
                }
                serverPresetsLoadState = "loaded";
            } else {
                serverPresetsLoadState = serverPresets.length > 0 ? "loaded" : "error";
            }
        } catch (e) {
            console.error("Failed to fetch server presets:", e);
            // keep cached serverPresets intact when background refresh fails
            serverPresetsLoadState = "error";
        } finally {
            if (serverPresetsLoadPromise === request) {
                serverPresetsLoadPromise = null;
            }
        }

        if (window.presetStore && serverPresets.length > 0) {
            const activeId = window.presetStore.getActivePresetId();
            const isServer = serverPresets.some((p) => p.id === activeId);
            const isCustom = Boolean(window.presetStore.getCustomPreset(activeId));
            if (!isServer && !isCustom) {
                window.presetStore.setActivePresetId(serverPresets[0].id || "ctu_cict");
            }
        }

        updatePresetLabel();
        renderStagingPresetPicker();
        if (typeof refreshOpenPresetModalAfterServerLoad === "function") {
            refreshOpenPresetModalAfterServerLoad();
        }
    })();

    serverPresetsLoadPromise = request;
    return request;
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
    bindClick("btnCloseNavDrawer", () => closeNavDrawer({ restoreFocus: true }));
    bindClick("navDrawerBackdrop", () => closeNavDrawer({ restoreFocus: true }));
    bindClick("drawerBtnHome", () => { closeNavDrawer(); showScreen("welcome"); });
    bindClick("drawerBtnHistory", () => { closeNavDrawer(); showScreen("history"); });
    bindClick("drawerBtnClearHistory", () => handleClearAllHistory());
    bindClick("navBtnHome", () => showScreen("welcome"));
    bindClick("navBtnHistory", () => showScreen("history"));
    bindClick("btnHistoryBackToHome", () => showScreen("welcome"));
    bindClick("btnHistoryClearAll", handleClearAllHistory);
    bindClick("brandLogoHome", () => showScreen("welcome"));
    const brandLogoHome = document.getElementById("brandLogoHome");
    if (brandLogoHome) {
        brandLogoHome.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                showScreen("welcome");
            }
        });
    }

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
            closeSettingsDropdown({ restoreFocus: true });
        });
    }
    document.addEventListener("click", (e) => {
        const container = document.getElementById("settingsContainer");
        if (!container) return;
        if (!container.contains(e.target)) {
            closeSettingsDropdown();
        } else if (!e.target.closest(".custom-dd")) {
            closeAllCustomDroplists();
        }
    });
    document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        if (document.querySelector("dialog[open]")) return;
        const drawer = document.getElementById("navDrawer");
        if (drawer && !drawer.classList.contains("hidden")) {
            closeNavDrawer({ restoreFocus: true });
            return;
        }
        const settingsDd = document.getElementById("settingsDropdown");
        if (settingsDd && !settingsDd.classList.contains("hidden")) {
            const openSubDd = settingsDd.querySelector(".custom-dd.open");
            if (openSubDd) {
                const trigger = openSubDd.querySelector(".custom-dd-trigger");
                closeAllCustomDroplists();
                if (trigger) trigger.focus();
                return;
            }
            closeSettingsDropdown({ restoreFocus: true });
        }
    });
    document.querySelectorAll("#settingsDropdown .custom-dd-trigger").forEach((trigger) => {
        trigger.addEventListener("click", (e) => {
            e.stopPropagation();
            const dd = trigger.closest(".custom-dd");
            if (!dd) return;
            const willOpen = !dd.classList.contains("open");
            closeAllCustomDroplists(dd);
            dd.classList.toggle("open", willOpen);
            trigger.setAttribute("aria-expanded", String(willOpen));
        });
    });
    document.querySelectorAll(".theme-choice-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            const trigger = e.currentTarget.closest(".custom-dd")?.querySelector(".custom-dd-trigger");
            applyThemeMode(e.currentTarget.dataset.themeVal);
            closeAllCustomDroplists();
            if (trigger) trigger.focus();
        });
    });
    document.querySelectorAll(".lang-choice-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            const trigger = e.currentTarget.closest(".custom-dd")?.querySelector(".custom-dd-trigger");
            const val = e.currentTarget.dataset.langVal;
            if (window.i18n) {
                window.i18n.setLanguage(val);
                updateThemeSelectionUI(window.presetStore ? window.presetStore.getUISettings().theme || "system" : "system");
            }
            closeAllCustomDroplists();
            if (trigger) trigger.focus();
        });
    });
    document.querySelectorAll(".word-term-choice-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            const trigger = e.currentTarget.closest(".custom-dd")?.querySelector(".custom-dd-trigger");
            const val = e.currentTarget.dataset.wordTermVal;
            if (window.i18n) {
                window.i18n.setWordTermLang(val);
                updateThemeSelectionUI(window.presetStore ? window.presetStore.getUISettings().theme || "system" : "system");
            }
            closeAllCustomDroplists();
            if (trigger) trigger.focus();
        });
    });

    window.addEventListener("languageChanged", () => {
        updateThemeSelectionUI(window.presetStore ? window.presetStore.getUISettings().theme || "system" : "system");
        updatePresetLabel();
        const resultsScreen = document.getElementById("resultsScreen");
        const isResultsVisible = resultsScreen && !resultsScreen.classList.contains("hidden");
        if (isResultsVisible && currentInspection && currentInspection.report) {
            if (citationVerificationCache && currentInspection.checkCitation !== false && typeof mergeCitationVerificationIssues === "function") {
                mergeCitationVerificationIssues(currentInspection.report, citationVerificationCache);
            }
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

    const triggerFilePicker = () => {
        const fi = document.getElementById("fileInput");
        if (fi) {
            fi.value = "";
            fi.click();
        }
    };
    bindClick("btnCancelStaging", resetStaging);
    bindClick("btnChangeStagedFile", triggerFilePicker);
    bindClick("btnChangeResultFile", triggerFilePicker);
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

    const presetModal = document.getElementById("presetModal");
    if (presetModal) {
        presetModal.addEventListener("cancel", (e) => {
            if (typeof presetModalMode !== "undefined" && presetModalMode !== "view") {
                e.preventDefault();
                handleCancelPresetEdit();
            }
        });
        presetModal.addEventListener("close", () => {
            if (typeof presetModalMode !== "undefined") presetModalMode = "view";
            if (typeof editingSourcePreset !== "undefined") editingSourcePreset = null;
            if (typeof clearPresetEditError === "function") clearPresetEditError();
            if (typeof syncPresetModalChrome === "function") syncPresetModalChrome();
        });
    }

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

    document.querySelectorAll(".severity-filter-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            activeSeverityFilter = e.currentTarget.dataset.severity || "ALL";
            document.querySelectorAll(".severity-filter-btn").forEach((b) => {
                b.classList.toggle("active", b.dataset.severity === activeSeverityFilter);
            });
            renderIssuesList(currentInspection.report ? currentInspection.report.issues : []);
        });
    });

    bindClick("btnOpenExportModal", openExportOptionsModal);
    bindClick("btnCloseExportModal", closeExportOptionsModal);
    bindClick("btnCancelExportModal", closeExportOptionsModal);
    bindClick("btnConfirmExport", handleConfirmExport);

    ["expApplyStyles", "expApplyMargins", "expApplyBodyFont", "expApplyAnnotations"].forEach((id) => {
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
    window.syncMobileTabView = () => switchMobileTab(tabBtnIssues.classList.contains("active-tab") ? "issues" : "preview");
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
    if (typeof historyOpenEpoch !== "undefined") historyOpenEpoch += 1;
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

        if (typeof cancelPendingCitationVerification === "function") cancelPendingCitationVerification();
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
            checkCitation,
            citationVerification: null
        };

        if (window.inspectionDB) {
            try {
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
                    checkCitation,
                    citationVerification: null
                });
                currentInspection.id = recordId;
                await updateHistoryCountBadge();
            } catch (dbErr) {
                console.warn("Could not save inspection to IndexedDB:", dbErr);
            }
        }

        resetStaging();
        displayInspectionResults(currentInspection, { resetView: true });

        // auto-verify bibliography sources in background when user enabled citation check
        if (checkCitation && report && report.structure && report.structure.bibliography_heading_found && typeof runCitationVerification === "function") {
            runCitationVerification({ auto: true });
        }
    } catch (err) {
        console.error("Inspection error:", err);
        const prefix = window.i18n ? window.i18n.t("alertInspectError") : "Lỗi khi kiểm tra tài liệu: ";
        alert(prefix + (err.message || err));
    } finally {
        hideLoading();
    }
}

async function reInspectCurrentDocument(newPresetId) {
    if (!currentInspection.originalBlob) return false;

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

        // commit active preset only after backend re-inspection succeeds
        if (window.presetStore) {
            window.presetStore.setActivePresetId(newPresetId);
        }
        updatePresetLabel();
        renderStagingPresetPicker();

        // reuse cached source verification when switching preset on the same open file
        const preservedVerify = checkCitation ? (citationVerificationCache || currentInspection.citationVerification || null) : null;
        if (!preservedVerify && typeof cancelPendingCitationVerification === "function") {
            cancelPendingCitationVerification();
        }
        citationVerificationCache = preservedVerify;
        currentInspection.presetId = newPresetId;
        currentInspection.presetName = presetName;
        currentInspection.report = report;
        currentInspection.checkFormat = checkFormat;
        currentInspection.checkCitation = checkCitation;
        currentInspection.citationVerification = preservedVerify;

        const hasBibHeading = Boolean(report && report.structure && report.structure.bibliography_heading_found);
        if (checkCitation && preservedVerify && hasBibHeading && typeof mergeCitationVerificationIssues === "function") {
            mergeCitationVerificationIssues(report, preservedVerify);
        }

        if (window.inspectionDB) {
            try {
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
                    checkCitation,
                    citationVerification: preservedVerify
                });
                currentInspection.id = recordId;
                await updateHistoryCountBadge();
            } catch (dbErr) {
                console.warn("Could not save re-inspection to IndexedDB:", dbErr);
            }
        }

        displayInspectionResults(currentInspection);

        if (checkCitation && !preservedVerify && hasBibHeading && typeof runCitationVerification === "function") {
            runCitationVerification({ auto: true });
        }
        return true;
    } catch (err) {
        console.error("Re-inspection error:", err);
        const prefix = window.i18n ? window.i18n.t("alertInspectError") : "Lỗi khi kiểm tra tài liệu: ";
        alert(prefix + (err.message || err));
        return false;
    } finally {
        hideLoading();
    }
}

function updateSummaryCountStyles(errorsCount, warningsCount, issues = []) {
    const errEl = document.getElementById("summaryErrorsCount");
    if (errEl) errEl.textContent = errorsCount;
    const warnEl = document.getElementById("summaryWarningsCount");
    if (warnEl) warnEl.textContent = warningsCount;

    const errWrap = document.getElementById("summaryErrorsWrap");
    if (errWrap) {
        errWrap.className = errorsCount > 0 ? "text-danger font-semibold" : "text-ok font-semibold";
    }
    const warnWrap = document.getElementById("summaryWarningsWrap");
    if (warnWrap) {
        warnWrap.className = warningsCount > 0 ? "text-warn font-semibold" : "text-muted font-medium";
    }

    const hintEl = document.getElementById("previewHeaderHint");
    if (hintEl) {
        const hasClickableIssues = Array.isArray(issues) && issues.some((i) => i.category !== "PAGE_MARGIN");
        hintEl.classList.toggle("hidden", !hasClickableIssues);
    }
}

function displayInspectionResults(inspection, { resetView = false } = {}) {
    showScreen("results");

    if (resetView) {
        activeCategoryFilter = "ALL";
        activeSeverityFilter = "ALL";
        activeHeadingNumbering = {
            mode: "preserve",
            prefix: "Chương",
            style: "arabic",
            separator: "."
        };
        const previewWrap = document.getElementById("documentPreviewWrapper");
        if (previewWrap) previewWrap.scrollTop = 0;
        const issuesList = document.getElementById("issuesListContainer");
        if (issuesList) issuesList.scrollTop = 0;
    }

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

    const issues = report.issues || [];
    updateSummaryCountStyles(report.total_errors, report.total_warnings, issues);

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
    document.querySelectorAll(".severity-filter-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.severity === activeSeverityFilter);
    });

    renderDocumentPreview(report, checkFormat);
    renderIssuesList(issues);

    if (window.innerWidth >= DUAL_PANE_MIN_WIDTH) {
        document.getElementById("previewColumn").classList.remove("hidden");
        document.getElementById("issuesColumn").classList.remove("hidden");
    } else if (resetView && window.switchToPreviewTab) {
        window.switchToPreviewTab();
    } else if (window.syncMobileTabView) {
        window.syncMobileTabView();
    }
}
