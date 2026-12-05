// main UI controller: state, initialization, staging, and inspection flow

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

    await loadServerPresets();
    await updateHistoryCountBadge();
    updatePresetLabel();

    setupEventListeners();
    setupMobileTabs();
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
    const currentPresetLabel = document.getElementById("currentPresetNameLabel");
    if (currentPresetLabel) currentPresetLabel.textContent = name;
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
        const expModal = document.getElementById("exportOptionsModal");
        if (expModal && !expModal.classList.contains("hidden")) {
            updateExportMarginBadge();
            syncExportModalState();
            updateExportHeadingPreview();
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
    bindClick("btnStagingCreateCustom", openCustomPresetModal);
    bindClick("btnOpenPresetModalFromStaging", openPresetModal);
    bindClick("btnOpenPresetModal", openPresetModal);
    bindClick("btnClosePresetModal", closePresetModal);
    bindClick("btnOpenCreateCustomPreset", () => {
        closePresetModal();
        openCustomPresetModal();
    });

    bindClick("btnAutoFix", () => handleAutoFix("full"));
    bindClick("btnAutoFixStylesOnly", () => handleAutoFix("styles_only"));
    bindClick("btnVerifyCitations", handleVerifyCitations);

    const cpLevelsCount = document.getElementById("cpHeadingLevelsCount");
    if (cpLevelsCount) cpLevelsCount.addEventListener("change", updateHeadingCardsVisibility);

    bindClick("btnDownloadFixed", () => {
        if (currentInspection.fixedBlob) {
            triggerFileDownload(currentInspection.fixedBlob, `${stripExt(currentInspection.fileName)}_chuan_hoa.docx`);
        }
    });
    bindClick("btnDownloadAnnotated", handleDownloadAnnotated);
    bindClick("btnCloseHistory", closeHistoryModal);
    bindClick("btnClearAllHistory", handleClearAllHistory);
    bindClick("btnCloseCustomPreset", closeCustomPresetModal);
    bindClick("btnCancelCustomPreset", closeCustomPresetModal);

    const formCustomPreset = document.getElementById("formCustomPreset");
    if (formCustomPreset) formCustomPreset.addEventListener("submit", handleSaveCustomPreset);

    document.querySelectorAll(".filter-btn").forEach((btn) => {
        btn.addEventListener("click", (e) => {
            document.querySelectorAll(".filter-btn").forEach((b) => b.classList.remove("active-filter"));
            e.currentTarget.classList.add("active-filter");
            activeCategoryFilter = e.currentTarget.dataset.category;
            renderIssuesList(currentInspection.report ? currentInspection.report.issues : []);
        });
    });

    const chkSelectAll = document.getElementById("chkSelectAllIssues");
    if (chkSelectAll) {
        chkSelectAll.addEventListener("change", (e) => {
            const issues = currentInspection.report ? currentInspection.report.issues || [] : [];
            if (e.target.checked) issues.forEach((iss) => selectedIssueIds.add(iss.id));
            else selectedIssueIds.clear();
            renderIssuesList(issues);
            updateSelectedCount();
        });
    }

    bindClick("btnDeselectAllIssues", () => {
        selectedIssueIds.clear();
        const issues = currentInspection.report ? currentInspection.report.issues || [] : [];
        renderIssuesList(issues);
        updateSelectedCount();
    });

    bindClick("btnSelectErrorsOnly", () => {
        selectedIssueIds.clear();
        const issues = currentInspection.report ? currentInspection.report.issues || [] : [];
        issues.forEach((iss) => {
            if (iss.severity === "ERROR") selectedIssueIds.add(iss.id);
        });
        renderIssuesList(issues);
        updateSelectedCount();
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
    document.querySelectorAll(".exp-hn-pill").forEach((pill) => {
        pill.addEventListener("click", (e) => {
            const inp = document.getElementById("expHnPrefix");
            if (inp) {
                inp.value = e.currentTarget.dataset.val || "";
                updateExportHeadingPreview();
            }
        });
    });

    bindClick("btnOpenHeadingNumbering", openHeadingNumberingModal);
    bindClick("btnCloseHeadingNumbering", closeHeadingNumberingModal);
    bindClick("btnCancelHeadingNumbering", closeHeadingNumberingModal);
    bindClick("btnApplyHeadingNumbering", handleApplyHeadingNumbering);

    document.querySelectorAll("input[name='hnMode']").forEach((radio) => {
        radio.addEventListener("change", updateHeadingLivePreview);
    });
    const prefixInput = document.getElementById("hnPrefixInput");
    if (prefixInput) prefixInput.addEventListener("input", updateHeadingLivePreview);
    const styleSelect = document.getElementById("hnStyleSelect");
    if (styleSelect) styleSelect.addEventListener("change", updateHeadingLivePreview);
    const sepSelect = document.getElementById("hnSeparatorSelect");
    if (sepSelect) sepSelect.addEventListener("change", updateHeadingLivePreview);

    document.querySelectorAll(".hn-quick-pill").forEach((pill) => {
        pill.addEventListener("click", (e) => {
            if (prefixInput) {
                prefixInput.value = e.currentTarget.dataset.val;
                updateHeadingLivePreview();
            }
        });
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

function navigateToHome() {
    showScreen("welcome");
}

function setupMobileTabs() {
    const tabBtnPreview = document.getElementById("tabBtnPreview");
    const tabBtnIssues = document.getElementById("tabBtnIssues");
    const previewCol = document.getElementById("previewColumn");
    const issuesCol = document.getElementById("issuesColumn");

    if (!tabBtnPreview || !tabBtnIssues || !previewCol || !issuesCol) return;

    function switchMobileTab(active) {
        if (window.innerWidth >= 1024) {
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
    const stagingCard = document.getElementById("uploadStagingCard");
    if (dropZone) dropZone.classList.add("hidden");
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
    const stagingCard = document.getElementById("uploadStagingCard");
    if (stagingCard) stagingCard.classList.add("hidden");
    if (dropZone) dropZone.classList.remove("hidden");
}

function renderStagingPresetPicker() {
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    const isEn = window.i18n && window.i18n.getLanguage() === "en";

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

    if (marginSpecEl) {
        const m = (activeObj && activeObj.page_margin) || { left_cm: 3.5, top_cm: 2.5, bottom_cm: 2.5, right_cm: 2.0 };
        marginSpecEl.innerHTML = `
            <svg class="w-3 h-3 text-sky-500 dark:text-[#A1A1AA] shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16"/></svg>
            <span class="font-semibold text-slate-800 dark:text-[#D4D4D8]">${isEn ? "Margins:" : "Lề:"}</span>
            <span>${isEn ? "Left" : "Trái"} ${m.left_cm}cm • ${isEn ? "Top" : "Trên"} ${m.top_cm}cm • ${isEn ? "Bottom" : "Dưới"} ${m.bottom_cm}cm • ${isEn ? "Right" : "Phải"} ${m.right_cm}cm</span>
        `;
    }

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

    const headings = (activeObj && activeObj.headings) ? activeObj.headings : [];
    const h0 = headings.find((h) => h.level === 0);
    const h1 = headings.find((h) => h.level === 1);
    const h2 = headings.find((h) => h.level === 2);
    const citationStyle = (activeObj && (activeObj.citation_style || (activeObj.citation && activeObj.citation.style))) || "IEEE";

    const formatHeadingText = (h, fallbackText) => {
        if (!h) return fallbackText;
        const parts = [];
        if (h.font_family && h.font_family.length > 0) parts.push(h.font_family[0]);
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
            fixedBlob: null,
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
        currentInspection.fixedBlob = null;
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

    const btnDownloadFixed = document.getElementById("btnDownloadFixed");
    if (btnDownloadFixed) {
        btnDownloadFixed.classList.add("hidden");
    }

    const issues = report.issues || [];
    issues.forEach((iss, idx) => {
        if (!iss.id) {
            iss.id = `iss_${iss.category.toLowerCase()}_${idx + 1}_${iss.location && iss.location.paragraph_index ? iss.location.paragraph_index : 0}`;
        }
    });
    selectedIssueIds = new Set(issues.map((iss) => iss.id));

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
    updateSelectedCount();

    if (window.innerWidth >= 1024) {
        document.getElementById("previewColumn").classList.remove("hidden");
        document.getElementById("issuesColumn").classList.remove("hidden");
    }
}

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

        triggerFileDownload(fixedBlob, outFilename);
    } catch (err) {
        hideLoading();
        console.error("AutoFix error:", err);
        const prefix = window.i18n ? window.i18n.t("alertAutoFixError") : "Lỗi khi tự động sửa: ";
        alert(prefix + (err.message || err));
    }
}
