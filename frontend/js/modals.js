// unified preset modal (view/edit/save-as) and export options modal

const CUSTOM_PRESET_FONTS = ["Times New Roman", "Arial"];

const CUSTOM_PRESET_MARGIN_SPECS = [
    { id: "cpTopMargin", labelKey: "cpTopMarginLabel", fallback: "Lề Trên (cm)", defaultVal: "2.5" },
    { id: "cpBottomMargin", labelKey: "cpBottomMarginLabel", fallback: "Lề Dưới (cm)", defaultVal: "2.5" },
    { id: "cpLeftMargin", labelKey: "cpLeftMarginLabel", fallback: "Lề Trái (cm)", defaultVal: "3.5" },
    { id: "cpRightMargin", labelKey: "cpRightMarginLabel", fallback: "Lề Phải (cm)", defaultVal: "2.0" }
];

const EXPORT_PREFIX_PILLS = [
    { val: "Chương", label: "Chương" },
    { val: "Chapter", label: "Chapter" },
    { val: "Phần", label: "Phần" },
    { val: "Part", label: "Part" },
    { val: "", label: "(Trống)", i18nKey: "expHnEmptyPill" }
];

const HEADING_LEVEL_SPECS = [
    {
        num: 1,
        level: 0,
        titleKey: "cpH1Title",
        titleFallback: "Tiêu đề cấp 1 (Heading 1 / Chương)",
        exampleKey: "cpH1Example",
        example: "Ví dụ: CHƯƠNG 1. TỔNG QUAN",
        pattern: "^(?:CHƯƠNG|CHAPTER)\\s+\\d+",
        defaultSize: 14.0,
        defaultAlign: "CENTER",
        defaultIndent: 0.0,
        defaultBold: true,
        defaultItalic: false,
        defaultUppercase: true
    },
    {
        num: 2,
        level: 1,
        titleKey: "cpH2Title",
        titleFallback: "Tiêu đề cấp 2 (Heading 2 / Đề mục 1.1)",
        exampleKey: "cpH2Example",
        example: "Ví dụ: 1.1. CƠ SỞ LÝ THUYẾT",
        pattern: "^\\d+\\.\\d+",
        defaultSize: 13.0,
        defaultAlign: "LEFT",
        defaultIndent: 0.0,
        defaultBold: true,
        defaultItalic: false,
        defaultUppercase: true
    },
    {
        num: 3,
        level: 2,
        titleKey: "cpH3Title",
        titleFallback: "Tiêu đề cấp 3 (Heading 3 / Đề mục 1.1.1)",
        exampleKey: "cpH3Example",
        example: "Ví dụ: 1.1.1. Phương pháp phân tích",
        pattern: "^\\d+\\.\\d+\\.\\d+",
        defaultSize: 13.0,
        defaultAlign: "LEFT",
        defaultIndent: 1.0,
        defaultBold: true,
        defaultItalic: false,
        defaultUppercase: false
    },
    {
        num: 4,
        level: 3,
        titleKey: "cpH4Title",
        titleFallback: "Tiêu đề cấp 4 (Heading 4 / Đề mục 1.1.1.1)",
        exampleKey: "cpH4Example",
        example: "Ví dụ: 1.1.1.1. Chi tiết thực nghiệm",
        pattern: "^\\d+\\.\\d+\\.\\d+\\.\\d+",
        defaultSize: 13.0,
        defaultAlign: "LEFT",
        defaultIndent: 1.0,
        defaultBold: true,
        defaultItalic: true,
        defaultUppercase: false
    },
    {
        num: 5,
        level: 4,
        titleKey: "cpH5Title",
        titleFallback: "Tiêu đề cấp 5 (Heading 5 / Đề mục 1.1.1.1.1)",
        exampleKey: "cpH5Example",
        example: "Ví dụ: 1.1.1.1.1. Bước triển khai con",
        pattern: "^\\d+\\.\\d+\\.\\d+\\.\\d+\\.\\d+",
        defaultSize: 13.0,
        defaultAlign: "LEFT",
        defaultIndent: 1.0,
        defaultBold: false,
        defaultItalic: true,
        defaultUppercase: false
    }
];

function parseNumericInput(id, fallback) {
    const el = document.getElementById(id);
    if (!el) return fallback;
    const val = parseFloat(el.value);
    return Number.isFinite(val) ? val : fallback;
}

function renderCustomPresetMarginInputs() {
    const grid = document.getElementById("cpMarginsGrid");
    if (!grid || grid.childElementCount > 0) return;

    grid.innerHTML = CUSTOM_PRESET_MARGIN_SPECS.map((m) => `
        <div class="form-field">
            <label for="${m.id}" data-i18n="${m.labelKey}">${m.fallback}</label>
            <input type="number" step="0.1" min="0" max="10" id="${m.id}" value="${m.defaultVal}">
        </div>
    `).join("");
}

function renderExportPrefixPills() {
    const container = document.getElementById("expHnPillsContainer");
    if (!container || container.childElementCount > 0) return;

    container.innerHTML = EXPORT_PREFIX_PILLS.map((p) => {
        const i18nAttr = p.i18nKey ? ` data-i18n="${p.i18nKey}"` : "";
        return `<button type="button" class="exp-hn-pill pill-btn" data-val="${escapeHtml(p.val)}"${i18nAttr}>${escapeHtml(p.label)}</button>`;
    }).join("");

    container.querySelectorAll(".exp-hn-pill").forEach((pill) => {
        pill.addEventListener("click", (e) => {
            const inp = document.getElementById("expHnPrefix");
            if (inp) {
                inp.value = e.currentTarget.dataset.val || "";
                updateExportHeadingPreview();
            }
        });
    });
}

function renderCustomPresetHeadingCards() {
    const container = document.getElementById("cpHeadingsContainer");
    if (!container || container.childElementCount > 0) return;

    const fontOptions = CUSTOM_PRESET_FONTS.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`).join("");
    container.innerHTML = HEADING_LEVEL_SPECS.map((spec) => {
        const alignOptions = spec.defaultAlign === "CENTER"
            ? `<option value="CENTER" data-i18n="cpAlignCenterShort">Căn giữa</option><option value="LEFT" data-i18n="cpAlignLeftShort">Căn trái</option>`
            : `<option value="LEFT" data-i18n="cpAlignLeftShort">Căn trái</option><option value="CENTER" data-i18n="cpAlignCenterShort">Căn giữa</option>`;
        const hiddenCls = spec.num > 3 ? " hidden" : "";

        return `
            <div id="cpCardH${spec.num}" class="section-subcard${hiddenCls}">
                <div class="font-semibold text-heading mb-1.5 text-[11px] flex flex-wrap items-center justify-between gap-1">
                    <span data-i18n="${spec.titleKey}">${spec.titleFallback}</span>
                    <span class="text-[10px] text-subtle" data-i18n="${spec.exampleKey}">${spec.example}</span>
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div class="form-field-xs">
                        <label for="cpH${spec.num}Font" data-i18n="cpFontLabel">Phông chữ</label>
                        <select id="cpH${spec.num}Font">${fontOptions}</select>
                    </div>
                    <div class="form-field-xs">
                        <label for="cpH${spec.num}Size" data-i18n="cpHeadingSizeLabel">Cỡ chữ (pt)</label>
                        <input type="number" step="0.5" min="8" max="36" id="cpH${spec.num}Size" value="${spec.defaultSize.toFixed(1)}">
                    </div>
                    <div class="form-field-xs">
                        <label for="cpH${spec.num}Align" data-i18n="cpHeadingAlignLabel">Căn lề</label>
                        <select id="cpH${spec.num}Align">${alignOptions}</select>
                    </div>
                    <div class="form-field-xs">
                        <label for="cpH${spec.num}Indent" data-i18n="cpHeadingIndentLabel">Thụt lề (cm)</label>
                        <input type="number" step="0.1" min="0" max="5" id="cpH${spec.num}Indent" value="${spec.defaultIndent.toFixed(1)}">
                    </div>
                </div>
                <div class="flex flex-wrap items-center gap-3 mt-2">
                    <label class="flex items-center gap-1.5 text-heading text-[11px] cursor-pointer">
                        <input type="checkbox" id="cpH${spec.num}Bold"${spec.defaultBold ? " checked" : ""} class="rounded cursor-pointer">
                        <span data-i18n="cpBold">In đậm</span>
                    </label>
                    <label class="flex items-center gap-1.5 text-heading text-[11px] cursor-pointer">
                        <input type="checkbox" id="cpH${spec.num}Italic"${spec.defaultItalic ? " checked" : ""} class="rounded cursor-pointer">
                        <span data-i18n="cpItalic">In nghiêng</span>
                    </label>
                    <label class="flex items-center gap-1.5 text-heading text-[11px] cursor-pointer">
                        <input type="checkbox" id="cpH${spec.num}Uppercase"${spec.defaultUppercase ? " checked" : ""} class="rounded cursor-pointer">
                        <span data-i18n="cpUppercase">In hoa</span>
                    </label>
                </div>
            </div>
        `;
    }).join("");

    if (window.i18n) {
        window.i18n.applyTranslations();
    }
}

let previewedPresetId = null;
let presetModalMode = "view";
let editingSourcePreset = null;
let dirtyActivePresetId = null;

function formatPresetNumber(val, decimals = null) {
    const num = Number(val);
    if (!Number.isFinite(num)) return "—";
    if (decimals !== null) return num.toFixed(decimals);
    return Number.isInteger(num) ? String(num) : String(Number(num.toFixed(2)));
}

function getPreviewFontCss(fontName) {
    const clean = String(fontName || "Times New Roman").replace(/['"]/g, "");
    const lower = clean.toLowerCase();
    const fallback = (lower.includes("arial") || lower.includes("calibri") || lower.includes("inter"))
        ? "Helvetica, Arial, sans-serif"
        : "Times, Georgia, serif";
    return `'${clean}', ${fallback}`;
}

function resolvePresetForPreview(presetId) {
    const custom = window.presetStore ? window.presetStore.getCustomPreset(presetId) : null;
    if (custom) {
        const base = serverPresets.find((p) => p.id === (custom.base_preset_id || "ctu_cict")) || serverPresets[0] || {};
        return {
            isCustom: true,
            preset: {
                ...base,
                ...custom,
                paper_size: custom.paper_size || base.paper_size || "A4",
                caption: custom.caption || base.caption || {
                    table_caption_position: "ABOVE",
                    table_caption_font_size_pt: 12,
                    figure_caption_position: "BELOW",
                    figure_caption_font_size_pt: 12
                }
            }
        };
    }

    const found = serverPresets.find((p) => p.id === presetId);
    if (found) return { isCustom: false, preset: found };
    return { isCustom: false, preset: null };
}

function getWordAlignLabel(alignCode) {
    const map = {
        CENTER: "alignCenter",
        LEFT: "alignLeft",
        RIGHT: "alignRight",
        JUSTIFY: "alignJustify"
    };
    const key = map[String(alignCode || "LEFT").toUpperCase()] || "alignLeft";
    return window.i18n ? window.i18n.term(key) : key;
}

function renderPresetPreviewFromData(preset, opts = {}) {
    const t = (key, fb) => (window.i18n ? window.i18n.t(key, fb) : fb);
    const term = (key) => (window.i18n ? window.i18n.term(key) : key);
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const detailsEl = document.getElementById("presetPreviewDetails");
    if (!detailsEl) return;

    if (!preset) {
        detailsEl.innerHTML = "";
        return;
    }

    const paper = preset.paper_size || "A4";
    const pm = preset.page_margin || {};
    const bt = preset.body_text || {};
    const bodyFont = (Array.isArray(bt.font_family) && bt.font_family.length > 0)
        ? bt.font_family[0]
        : (bt.font_family || "Times New Roman");
    const bodySizePt = Number(bt.font_size_pt) || 13;
    const bodyLineVal = Number(bt.line_spacing_value) || 1.2;
    const bodyIndentCm = Number(bt.first_line_indent_cm) || 0;
    const bodyAlign = String(bt.alignment || "JUSTIFY").toUpperCase();
    const bodyAlignCss = bodyAlign.toLowerCase();

    const pageLine = [
        paper,
        `${t("presetSpecMarginTop", "Trên")} ${formatPresetNumber(pm.top_cm, 1)}`,
        `${t("presetSpecMarginBottom", "Dưới")} ${formatPresetNumber(pm.bottom_cm, 1)}`,
        `${t("presetSpecMarginLeft", "Trái")} ${formatPresetNumber(pm.left_cm, 1)}`,
        `${t("presetSpecMarginRight", "Phải")} ${formatPresetNumber(pm.right_cm, 1)} cm`
    ].join(" • ");

    const indentSummary = bodyIndentCm > 0
        ? `${term("firstLineIndent")} ${formatPresetNumber(bodyIndentCm)} cm`
        : t("presetSpecNoIndent", "Không thụt đầu dòng");

    const normalLine = [
        bodyFont,
        `${formatPresetNumber(bodySizePt)}pt`,
        `${term("lineSpacing")} ${formatPresetNumber(bodyLineVal)}`,
        indentSummary,
        getWordAlignLabel(bodyAlign)
    ].join(" • ");

    const headings = Array.isArray(preset.headings)
        ? [...preset.headings].sort((a, b) => (a.level ?? 0) - (b.level ?? 0))
        : [];

    const headingRowsHtml = headings.map((h, idx) => {
        const levelNum = (h.level ?? idx) + 1;
        const hFont = (Array.isArray(h.font_family) && h.font_family.length > 0)
            ? h.font_family[0]
            : (h.font_family || bodyFont);
        const hSizePt = Number(h.font_size_pt) || bodySizePt;
        const hAlign = String(h.alignment || "LEFT").toUpperCase();
        const hAlignCss = hAlign.toLowerCase();
        const hIndentCm = Number(h.indent_cm) || 0;

        const sampleKey = `presetSampleH${Math.min(5, Math.max(1, levelNum))}`;
        const sampleText = t(sampleKey, `Heading ${levelNum}`);

        const specParts = [
            term(`heading${Math.min(5, Math.max(1, levelNum))}`),
            `${formatPresetNumber(hSizePt)}pt`
        ];
        if (hFont !== bodyFont) specParts.splice(1, 0, hFont);
        if (h.bold) specParts.push(term("bold"));
        if (h.italic) specParts.push(term("italic"));
        if (!h.bold && !h.italic) specParts.push(term("regular"));
        specParts.push(h.uppercase ? term("uppercase") : t("presetSpecCaseNormal", "Chữ thường"));
        specParts.push(getWordAlignLabel(hAlign));
        if (hIndentCm > 0) {
            specParts.push(`${t("presetSpecIndent", "Thụt")} ${formatPresetNumber(hIndentCm)}cm`);
        }

        const headingStyle = [
            `font-family: ${getPreviewFontCss(hFont)}`,
            `font-size: ${hSizePt}pt`,
            `font-weight: ${h.bold ? 700 : 400}`,
            `font-style: ${h.italic ? "italic" : "normal"}`,
            `text-transform: ${h.uppercase ? "uppercase" : "none"}`,
            `text-align: ${hAlignCss}`,
            `padding-left: ${hIndentCm > 0 ? `${hIndentCm}cm` : "0"}`,
            "line-height: 1.3",
            "color: #0f172a"
        ].join("; ");

        return `
            <div class="pb-2" style="border-bottom: 1px solid #f1f5f9;">
                <div style="font-family: 'Inter', system-ui, sans-serif; font-size: 10px; color: #64748b; margin-bottom: 2px;">${escapeHtml(specParts.join(" • "))}</div>
                <div style="${headingStyle}">${escapeHtml(sampleText)}</div>
            </div>
        `;
    }).join("");

    const normalSampleStyle = [
        `font-family: ${getPreviewFontCss(bodyFont)}`,
        `font-size: ${bodySizePt}pt`,
        `line-height: ${bodyLineVal}`,
        `text-align: ${bodyAlignCss}`,
        `text-indent: ${bodyIndentCm > 0 ? `${bodyIndentCm}cm` : "0"}`,
        "color: #1e293b"
    ].join("; ");

    const cap = preset.caption || {};
    const posText = (pos) => (String(pos || "").toUpperCase() === "BELOW"
        ? t("presetSpecPosBelow", "Phía dưới")
        : t("presetSpecPosAbove", "Phía trên"));

    const tblSize = cap.table_caption_font_size_pt ? ` (${formatPresetNumber(cap.table_caption_font_size_pt)}pt)` : "";
    const figSize = cap.figure_caption_font_size_pt ? ` (${formatPresetNumber(cap.figure_caption_font_size_pt)}pt)` : "";
    const citStyle = String(preset.citation_style || (preset.citation && preset.citation.style) || "IEEE").toUpperCase();
    let citLabel = citStyle;
    if (citStyle === "IEEE") {
        citLabel = "IEEE [1]";
    } else if (citStyle === "APA") {
        citLabel = isEn ? "APA (Author, Year)" : "APA (Tác giả, Năm)";
    } else if (citStyle === "FOOTNOTE") {
        citLabel = term("footnote");
    }

    const bottomRowHtml = [
        `<span><strong class="text-heading">${escapeHtml(t("presetSpecTableCaption", "Tên bảng"))}:</strong> ${escapeHtml(posText(cap.table_caption_position || "ABOVE"))}${escapeHtml(tblSize)}</span>`,
        `<span><strong class="text-heading">${escapeHtml(t("presetSpecFigureCaption", "Tên hình"))}:</strong> ${escapeHtml(posText(cap.figure_caption_position || "BELOW"))}${escapeHtml(figSize)}</span>`,
        `<span><strong class="text-heading">${escapeHtml(t("presetSpecCitations", "Trích dẫn"))}:</strong> ${escapeHtml(citLabel)}</span>`
    ].join(`<span class="text-subtle" aria-hidden="true">•</span>`);

    const summarySectionHtml = opts.hideSummaryCards
        ? ""
        : `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div class="section-box">
                <div class="text-[11px] font-bold text-heading mb-1">${escapeHtml(t("presetSpecPageTitle", "Trang & Lề giấy"))}</div>
                <div class="text-[11px] text-body leading-snug">${escapeHtml(pageLine)}</div>
            </div>
            <div class="section-box">
                <div class="text-[11px] font-bold text-heading mb-1">${escapeHtml(t("presetSpecNormalTitle", "Chính văn (Normal)"))}</div>
                <div class="text-[11px] text-body leading-snug">${escapeHtml(normalLine)}</div>
            </div>
        </div>`;

    detailsEl.innerHTML = `
        ${summarySectionHtml}

        <div class="rounded-lg p-3.5 sm:p-4 space-y-2.5" style="color-scheme: only light; background-color: #ffffff; color: #0f172a; border: 1px solid #cbd5e1;">
            <div style="font-family: 'Inter', system-ui, sans-serif; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: #64748b;">${escapeHtml(t("presetSpecPreviewTitle", "Xem trước định dạng"))}</div>
            ${headingRowsHtml}
            <div class="pt-1">
                <div style="font-family: 'Inter', system-ui, sans-serif; font-size: 10px; color: #64748b; margin-bottom: 3px;">${escapeHtml(term("normal"))} • ${escapeHtml(formatPresetNumber(bodySizePt))}pt • ${escapeHtml(term("lineSpacing"))} ${escapeHtml(formatPresetNumber(bodyLineVal))}</div>
                <div style="${normalSampleStyle}">${escapeHtml(t("presetSampleNormal", ""))}</div>
            </div>
        </div>

        <div class="card-subtle rounded-lg px-3 py-2 text-[11px] text-body flex flex-wrap items-center gap-x-2 gap-y-1">${bottomRowHtml}</div>
    `;
}

function renderPresetPreview(presetId, opts = {}) {
    previewedPresetId = presetId;
    const t = (key, fb) => (window.i18n ? window.i18n.t(key, fb) : fb);
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";

    const { preset, isCustom } = resolvePresetForPreview(presetId);

    const activeBadge = document.getElementById("presetActiveBadge");
    if (activeBadge) {
        activeBadge.classList.toggle("hidden", presetId !== activePresetId);
    }

    const delBtn = document.getElementById("btnDeleteSelectedPreset");
    if (delBtn) {
        delBtn.classList.toggle("hidden", !isCustom);
    }

    const editLabel = document.getElementById("btnEditSelectedPresetLabel");
    if (editLabel) {
        const key = isCustom ? "btnEditPreset" : "btnCustomizePreset";
        editLabel.setAttribute("data-i18n", key);
        editLabel.textContent = t(key, isCustom ? "Chỉnh sửa" : "Tùy chỉnh bản này");
    }

    const noticeEl = document.getElementById("presetSavedNotice");
    if (noticeEl) {
        if (opts.noticeKey) {
            noticeEl.textContent = t(opts.noticeKey, "");
            noticeEl.classList.remove("hidden");
        } else {
            noticeEl.textContent = "";
            noticeEl.classList.add("hidden");
        }
    }

    const descEl = document.getElementById("presetPreviewDesc");
    if (descEl) {
        descEl.textContent = (preset && preset.description) || "";
        descEl.classList.toggle("hidden", !(preset && preset.description));
    }

    renderPresetPreviewFromData(preset, { hideSummaryCards: false });
}

function syncPresetModalChrome() {
    const t = (key, fb) => (window.i18n ? window.i18n.t(key, fb) : fb);
    const modal = document.getElementById("presetModal");
    const titleEl = document.getElementById("presetModalTitle");
    const toolbar = document.getElementById("presetViewToolbar");
    const workspace = document.getElementById("presetModalWorkspace");
    const form = document.getElementById("presetEditForm");
    const preview = document.getElementById("presetPreviewDetails");
    const viewFooter = document.getElementById("presetViewFooter");
    const editFooter = document.getElementById("presetEditFooter");
    const btnSaveChanges = document.getElementById("btnSavePresetChanges");
    const btnSaveAsNew = document.getElementById("btnSavePresetAsNew");

    const isEditing = presetModalMode !== "view";
    const canOverwrite = presetModalMode === "edit" && Boolean(editingSourcePreset && editingSourcePreset.isCustom);

    if (modal) {
        modal.classList.toggle("max-w-2xl", !isEditing);
        modal.classList.toggle("is-editing", isEditing);
    }
    if (toolbar) toolbar.classList.toggle("hidden", isEditing);
    if (workspace) {
        workspace.className = isEditing
            ? "grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
            : "space-y-3";
    }
    if (form) {
        form.className = isEditing ? "lg:col-span-7 space-y-3" : "hidden space-y-3";
    }
    if (preview) {
        preview.className = isEditing ? "lg:col-span-5 space-y-3" : "space-y-3";
    }
    if (viewFooter) viewFooter.classList.toggle("hidden", isEditing);
    if (editFooter) editFooter.classList.toggle("hidden", !isEditing);

    if (titleEl) {
        let titleKey = "presetModalTitle";
        if (presetModalMode === "create") titleKey = "presetTitleCreate";
        else if (presetModalMode === "edit") titleKey = canOverwrite ? "presetTitleEdit" : "presetTitleCustomize";
        titleEl.setAttribute("data-i18n", titleKey);
        titleEl.textContent = t(titleKey, titleEl.textContent);
    }

    if (btnSaveChanges) {
        btnSaveChanges.classList.toggle("hidden", !canOverwrite);
    }
    if (btnSaveAsNew) {
        const saveAsKey = canOverwrite ? "btnSavePresetAsNew" : "btnSaveAsNewPreset";
        btnSaveAsNew.setAttribute("data-i18n", saveAsKey);
        btnSaveAsNew.textContent = t(saveAsKey, canOverwrite ? "Lưu thành mới" : "Lưu thành quy chuẩn mới");
        btnSaveAsNew.className = canOverwrite ? "btn" : "btn btn-primary";
    }
}

function ensureSelectOption(selectEl, val) {
    if (!selectEl || !val) return;
    if (!Array.from(selectEl.options).some((opt) => opt.value === val)) {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = val;
        selectEl.appendChild(opt);
    }
    selectEl.value = val;
}

function populatePresetEditForm(preset, mode) {
    renderCustomPresetMarginInputs();
    renderCustomPresetHeadingCards();

    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val;
    };
    const setChk = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.checked = Boolean(val);
    };

    const pm = (preset && preset.page_margin) || {};
    const bt = (preset && preset.body_text) || {};
    const bodyFont = (Array.isArray(bt.font_family) && bt.font_family.length > 0)
        ? bt.font_family[0]
        : (bt.font_family || "Times New Roman");

    let initialName = "";
    if (mode === "edit" && preset) {
        initialName = editingSourcePreset && editingSourcePreset.isCustom
            ? (preset.name || "")
            : `${preset.name || ""} (${isEn ? "Custom" : "Tùy chỉnh"})`;
    }
    setVal("cpName", initialName);
    setVal("cpTopMargin", pm.top_cm ?? 2.5);
    setVal("cpBottomMargin", pm.bottom_cm ?? 2.5);
    setVal("cpLeftMargin", pm.left_cm ?? 3.5);
    setVal("cpRightMargin", pm.right_cm ?? 2.0);

    ensureSelectOption(document.getElementById("cpFontName"), bodyFont);
    setVal("cpFontSize", bt.font_size_pt ?? 13.0);
    setVal("cpLineSpacing", bt.line_spacing_value ?? 1.2);
    setVal("cpFirstLineIndent", bt.first_line_indent_cm ?? 1.0);
    setVal("cpBodyAlignment", String(bt.alignment || "JUSTIFY").toUpperCase() === "LEFT" ? "LEFT" : "JUSTIFY");

    const sourceHeadings = (preset && Array.isArray(preset.headings) && preset.headings.length > 0)
        ? [...preset.headings].sort((a, b) => (a.level ?? 0) - (b.level ?? 0))
        : [];
    const levelCount = sourceHeadings.length > 0
        ? Math.min(5, Math.max(1, sourceHeadings.length))
        : 3;
    setVal("cpHeadingLevelsCount", String(levelCount));

    HEADING_LEVEL_SPECS.forEach((spec, idx) => {
        const h = sourceHeadings.find((item) => item.level === spec.level) || sourceHeadings[idx] || null;
        const hFont = h
            ? ((Array.isArray(h.font_family) && h.font_family.length > 0) ? h.font_family[0] : (h.font_family || bodyFont))
            : bodyFont;
        ensureSelectOption(document.getElementById(`cpH${spec.num}Font`), hFont);
        setVal(`cpH${spec.num}Size`, Number(h ? h.font_size_pt : spec.defaultSize).toFixed(1));
        setVal(`cpH${spec.num}Align`, String((h && h.alignment) || spec.defaultAlign).toUpperCase() === "CENTER" ? "CENTER" : "LEFT");
        setVal(`cpH${spec.num}Indent`, Number(h && h.indent_cm !== undefined ? h.indent_cm : spec.defaultIndent).toFixed(2).replace(/\.00$/, ".0"));
        setChk(`cpH${spec.num}Bold`, h ? h.bold : spec.defaultBold);
        setChk(`cpH${spec.num}Italic`, h ? h.italic : spec.defaultItalic);
        setChk(`cpH${spec.num}Uppercase`, h ? h.uppercase : spec.defaultUppercase);
    });

    const citStyle = String((preset && (preset.citation_style || (preset.citation && preset.citation.style))) || "IEEE").toUpperCase();
    setVal("cpCitationStyle", ["IEEE", "APA", "FOOTNOTE"].includes(citStyle) ? citStyle : "IEEE");

    updateHeadingCardsVisibility();
}

function buildPresetPayloadFromForm(idOverride = null) {
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const name = (document.getElementById("cpName")?.value || "").trim();
    const topMargin = parseNumericInput("cpTopMargin", 2.5);
    const bottomMargin = parseNumericInput("cpBottomMargin", 2.5);
    const leftMargin = parseNumericInput("cpLeftMargin", 3.5);
    const rightMargin = parseNumericInput("cpRightMargin", 2.0);

    const fontName = document.getElementById("cpFontName")?.value || "Times New Roman";
    const fontSize = parseNumericInput("cpFontSize", 13.0);
    const lineSpacing = parseNumericInput("cpLineSpacing", 1.2);
    const firstLineIndent = parseNumericInput("cpFirstLineIndent", 1.0);
    const bodyAlignment = document.getElementById("cpBodyAlignment")?.value || "JUSTIFY";

    const levelCount = parseInt(document.getElementById("cpHeadingLevelsCount")?.value, 10) || 3;
    const headings = HEADING_LEVEL_SPECS.slice(0, levelCount).map((spec) => {
        const hFont = document.getElementById(`cpH${spec.num}Font`)?.value || fontName;
        const hSize = parseNumericInput(`cpH${spec.num}Size`, spec.defaultSize);
        const hAlign = document.getElementById(`cpH${spec.num}Align`)?.value || spec.defaultAlign;
        const hIndent = parseNumericInput(`cpH${spec.num}Indent`, spec.defaultIndent);
        const hBold = Boolean(document.getElementById(`cpH${spec.num}Bold`)?.checked);
        const hItalic = Boolean(document.getElementById(`cpH${spec.num}Italic`)?.checked);
        const hUpper = Boolean(document.getElementById(`cpH${spec.num}Uppercase`)?.checked);
        return {
            level: spec.level,
            title_pattern: spec.pattern,
            font_family: [hFont],
            font_size_pt: hSize,
            bold: hBold,
            italic: hItalic,
            uppercase: hUpper,
            alignment: hAlign,
            indent_cm: Math.max(0, hIndent)
        };
    });

    const citationStyle = document.getElementById("cpCitationStyle")?.value || "IEEE";
    const src = editingSourcePreset || {};
    const basePresetId = src.basePresetId || "ctu_cict";
    const srcBody = src.bodyText || {};

    return {
        id: idOverride || `custom_${Date.now()}`,
        name,
        description: isEn ? `Custom preset: ${name}` : `Quy chuẩn tùy chỉnh: ${name}`,
        base_preset_id: basePresetId,
        paper_size: src.paperSize || "A4",
        orientation: src.orientation || "PORTRAIT",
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
            space_before_pt: srcBody.space_before_pt ?? 6.0,
            space_after_pt: srcBody.space_after_pt ?? 0.0,
            spacing_tolerance_pt: srcBody.spacing_tolerance_pt ?? 2.0,
            first_line_indent_cm: Math.max(0, firstLineIndent),
            indent_tolerance_cm: 0.25,
            alignment: bodyAlignment
        },
        headings,
        caption: src.caption || {
            table_caption_position: "ABOVE",
            table_caption_font_size_pt: 12.0,
            figure_caption_position: "BELOW",
            figure_caption_font_size_pt: 12.0
        },
        citation: {
            style: citationStyle,
            in_text_pattern: citationStyle === "APA"
                ? "\\((?:[A-ZÀ-Ỹa-zà-ỹ\\s&]+,\\s*\\d{4}[a-z]?(?:;\\s*)?)+\\)"
                : (citationStyle === "FOOTNOTE"
                    ? ""
                    : "\\[(\\d+(?:\\s*[-–—]\\s*\\d+)?(?:\\s*,\\s*\\d+(?:\\s*[-–—]\\s*\\d+)?)*)\\]"),
            check_unused_references: citationStyle !== "FOOTNOTE",
            check_missing_citations: citationStyle !== "FOOTNOTE",
            check_alphabetical_order: citationStyle === "APA",
            check_numbering_order: citationStyle !== "APA",
            hanging_indent_cm: citationStyle === "FOOTNOTE" ? 0.0 : 1.0
        }
    };
}

function updateLiveEditPreview() {
    if (presetModalMode === "view") return;
    const draft = buildPresetPayloadFromForm("draft_preview");
    renderPresetPreviewFromData(draft, { hideSummaryCards: true });
}

function openPresetEditor(mode = "edit", sourceId = null) {
    const modal = document.getElementById("presetModal");
    if (!modal) return;

    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    const select = document.getElementById("presetModalSelect");
    const targetId = sourceId || (select && select.value) || previewedPresetId || activePresetId;
    previewedPresetId = targetId;

    if (mode === "create") {
        presetModalMode = "create";
        const defaultBase = serverPresets[0] || {};
        editingSourcePreset = {
            id: null,
            isCustom: false,
            basePresetId: defaultBase.id || "ctu_cict",
            paperSize: defaultBase.paper_size || "A4",
            orientation: defaultBase.orientation || "PORTRAIT",
            caption: defaultBase.caption || null,
            bodyText: defaultBase.body_text || null
        };
        populatePresetEditForm(null, "create");
    } else {
        presetModalMode = "edit";
        const { preset, isCustom } = resolvePresetForPreview(targetId);
        editingSourcePreset = {
            id: targetId,
            isCustom,
            basePresetId: (preset && preset.base_preset_id) || (isCustom ? "ctu_cict" : targetId),
            paperSize: (preset && preset.paper_size) || "A4",
            orientation: (preset && preset.orientation) || "PORTRAIT",
            caption: (preset && preset.caption) || null,
            bodyText: (preset && preset.body_text) || null
        };
        populatePresetEditForm(preset, "edit");
    }

    syncPresetModalChrome();
    updateLiveEditPreview();
    if (!modal.open) modal.showModal();
    const nameInput = document.getElementById("cpName");
    if (nameInput) nameInput.focus();
}

function saveEditedPreset(asNew = true) {
    const nameInput = document.getElementById("cpName");
    if (!nameInput) return;
    if (!nameInput.value.trim()) {
        nameInput.reportValidity();
        nameInput.focus();
        return;
    }

    const canOverwrite = !asNew && presetModalMode === "edit" && editingSourcePreset && editingSourcePreset.isCustom && editingSourcePreset.id;
    const targetId = canOverwrite ? editingSourcePreset.id : `custom_${Date.now()}`;
    const payload = buildPresetPayloadFromForm(targetId);
    window.presetStore.saveCustomPreset(payload);

    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    if (canOverwrite && payload.id === activePresetId) {
        dirtyActivePresetId = payload.id;
        updatePresetLabel();
        renderStagingPresetPicker();
    }

    openPresetModal(payload.id, {
        noticeKey: canOverwrite ? "presetNoticeSavedChanges" : "presetNoticeSavedNew"
    });
}

function handleCancelPresetEdit() {
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    openPresetModal(previewedPresetId || activePresetId);
}

function refreshPresetModalLanguage() {
    const modal = document.getElementById("presetModal");
    if (!modal || !modal.open) return;

    if (presetModalMode === "view") {
        const sel = document.getElementById("presetModalSelect");
        openPresetModal(sel ? sel.value : previewedPresetId);
    } else {
        syncPresetModalChrome();
        updateLiveEditPreview();
    }
}

function openPresetModal(initialPresetId = null, opts = {}) {
    const modal = document.getElementById("presetModal");
    const select = document.getElementById("presetModalSelect");
    if (!modal || !select) return;

    presetModalMode = "view";
    editingSourcePreset = null;
    syncPresetModalChrome();

    const t = (key, fb) => (window.i18n ? window.i18n.t(key, fb) : fb);
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    const customPresets = window.presetStore ? window.presetStore.getCustomPresets() : [];

    select.innerHTML = "";

    const defaultGroup = document.createElement("optgroup");
    defaultGroup.label = t("presetGroupDefault", "Quy chuẩn mặc định");
    const sysList = serverPresets.length > 0
        ? serverPresets
        : Object.entries(KNOWN_PRESET_NAMES).map(([id, name]) => ({ id, name }));

    sysList.forEach((p) => {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = p.name;
        defaultGroup.appendChild(opt);
    });
    select.appendChild(defaultGroup);

    if (customPresets.length > 0) {
        const customGroup = document.createElement("optgroup");
        customGroup.label = t("presetGroupCustom", "Quy chuẩn tùy chỉnh");
        customPresets.forEach((p) => {
            const opt = document.createElement("option");
            opt.value = p.id;
            opt.textContent = p.name;
            customGroup.appendChild(opt);
        });
        select.appendChild(customGroup);
    }

    const candidateId = initialPresetId || activePresetId;
    const hasCandidate = Array.from(select.options).some((opt) => opt.value === candidateId);
    const selectedId = hasCandidate
        ? candidateId
        : (select.options[0] ? select.options[0].value : activePresetId);
    select.value = selectedId;

    renderPresetPreview(selectedId, opts);
    if (!modal.open) modal.showModal();
}

async function handleDeleteSelectedPreset() {
    const select = document.getElementById("presetModalSelect");
    const targetId = (select && select.value) || previewedPresetId;
    if (!targetId || !window.presetStore) return;

    const preset = window.presetStore.getCustomPreset(targetId);
    if (!preset) return;

    const t = (key, fb) => (window.i18n ? window.i18n.t(key, fb) : fb);
    if (!confirm(`${t("presetDeleteConfirm", "Bạn có chắc muốn xóa quy chuẩn")} '${preset.name}'?`)) return;

    const wasActive = targetId === window.presetStore.getActivePresetId();
    window.presetStore.deleteCustomPreset(targetId);
    if (dirtyActivePresetId === targetId) dirtyActivePresetId = null;

    if (wasActive) {
        const fallbackId = (serverPresets[0] && serverPresets[0].id) || "ctu_cict";
        window.presetStore.setActivePresetId(fallbackId);
        updatePresetLabel();
        renderStagingPresetPicker();
        if (currentInspection && currentInspection.originalBlob) {
            closePresetModal();
            await reInspectCurrentDocument(fallbackId);
            return;
        }
        openPresetModal(fallbackId);
        return;
    }

    openPresetModal();
}

async function handleApplySelectedPreset() {
    const select = document.getElementById("presetModalSelect");
    const targetId = (select && select.value) || previewedPresetId;
    if (!targetId) {
        closePresetModal();
        return;
    }
    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";
    const needsReapply = targetId !== activePresetId || targetId === dirtyActivePresetId;
    if (!needsReapply) {
        closePresetModal();
        return;
    }
    dirtyActivePresetId = null;
    await selectPreset(targetId);
}

function closePresetModal() {
    const modal = document.getElementById("presetModal");
    presetModalMode = "view";
    editingSourcePreset = null;
    if (modal && modal.open) modal.close();
}

// fallback light-dismiss for Safari when closedby="any" is unsupported
function setupDialogLightDismissFallback() {
    if ("closedBy" in HTMLDialogElement.prototype) return;
    const isOutsideDialog = (e, dlg) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dlg) => {
        let pressedOutside = false;
        dlg.addEventListener("pointerdown", (e) => {
            pressedOutside = isOutsideDialog(e, dlg);
        });
        dlg.addEventListener("pointerup", (e) => {
            if (pressedOutside && isOutsideDialog(e, dlg) && dlg.open) {
                dlg.close();
            }
            pressedOutside = false;
        });
    });
}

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

function updateHeadingCardsVisibility() {
    const select = document.getElementById("cpHeadingLevelsCount");
    const count = select ? (parseInt(select.value, 10) || 3) : 3;
    for (let i = 1; i <= 5; i++) {
        const card = document.getElementById(`cpCardH${i}`);
        if (card) {
            card.classList.toggle("hidden", i > count);
        }
    }
}
window.updateHeadingCardsVisibility = updateHeadingCardsVisibility;

function updateExportMarginBadge() {
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const marginIssues = (currentInspection && currentInspection.report && currentInspection.report.issues)
        ? currentInspection.report.issues.filter((i) => i.category === "PAGE_MARGIN")
        : [];
    const badge = document.getElementById("expMarginStatusBadge");
    if (badge) {
        if (marginIssues.length > 0) {
            const count = marginIssues.length;
            badge.textContent = isEn
                ? `${count} ${count === 1 ? "margin issue" : "margin issues"} — recommended`
                : `Có ${count} lỗi lề — nên bật`;
            badge.className = "px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300";
        } else {
            badge.textContent = isEn ? "Margins already compliant" : "Lề đã đạt chuẩn";
            badge.className = "px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300";
        }
    }
    return marginIssues.length;
}

function updateExportDryRunSummary() {
    const box = document.getElementById("expDryRunSummary");
    if (!box) return;

    const applyStyles = Boolean(document.getElementById("expApplyStyles")?.checked);
    const applyMargins = Boolean(document.getElementById("expApplyMargins")?.checked);
    const applyAnnotations = Boolean(document.getElementById("expApplyAnnotations")?.checked);

    if (!applyStyles && !applyMargins && !applyAnnotations) {
        box.classList.add("hidden");
        return;
    }

    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const issues = (currentInspection && currentInspection.report && currentInspection.report.issues) || [];
    const marginCount = issues.filter((i) => i.category === "PAGE_MARGIN" && i.code !== "PAGE_ORIENTATION_INVALID").length;
    const tier2Count = issues.filter((i) => i.requires_confirmation).length;
    const commentEst = applyMargins
        ? issues.filter((i) => !(i.category === "PAGE_MARGIN" && i.code !== "PAGE_ORIENTATION_INVALID")).length
        : issues.length;

    const lines = [];
    if (applyStyles) {
        lines.push(`<li>• ${window.i18n ? window.i18n.t("expDryRunStyles") : "Chuẩn hóa bộ Kiểu & Danh sách nhiều mức"}</li>`);
    }
    if (applyMargins) {
        const mLabel = window.i18n ? window.i18n.t("expDryRunMargins") : "Căn chỉnh lề trang theo quy chuẩn";
        const mCountTxt = isEn
            ? `${marginCount} ${marginCount === 1 ? "margin issue" : "margin issues"}`
            : `${marginCount} lỗi lề`;
        lines.push(`<li>• ${mLabel} (${mCountTxt})</li>`);
    }
    if (applyAnnotations) {
        const cLabel = window.i18n ? window.i18n.t("expDryRunComments") : "Gắn nhận xét lên các lỗi còn lại";
        const cCountTxt = isEn
            ? `~${commentEst} ${commentEst === 1 ? "issue" : "issues"}`
            : `~${commentEst} vấn đề`;
        lines.push(`<li>• ${cLabel} (${cCountTxt})</li>`);
    }

    const tier2Note = tier2Count > 0
        ? `<div class="mt-1 text-[10px] text-slate-500 dark:text-[#71717A]">${window.i18n ? window.i18n.t("expDryRunTier2Note") : ""} (${tier2Count})</div>`
        : "";

    box.classList.remove("hidden");
    box.innerHTML = `
        <div class="font-semibold text-slate-800 dark:text-[#E4E4E7] text-[11px] mb-1">${window.i18n ? window.i18n.t("expDryRunTitle") : "Tóm tắt kế hoạch xuất file"}</div>
        <ul class="space-y-0.5 text-[10.5px] text-slate-600 dark:text-[#A1A1AA]">${lines.join("")}</ul>
        ${tier2Note}
    `;
}

function openExportOptionsModal() {
    if (!currentInspection || !currentInspection.originalBlob) return;
    const modal = document.getElementById("exportOptionsModal");
    if (!modal) return;

    renderExportPrefixPills();

    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const marginCount = updateExportMarginBadge();
    const chkMargins = document.getElementById("expApplyMargins");
    if (chkMargins) {
        chkMargins.checked = marginCount > 0;
    }

    if (activeHeadingNumbering) {
        const isAuto = activeHeadingNumbering.mode === "auto";
        const rAuto = document.getElementById("expHnModeAuto");
        const rPres = document.getElementById("expHnModePreserve");
        if (rAuto) rAuto.checked = isAuto;
        if (rPres) rPres.checked = !isAuto;
        const pfx = document.getElementById("expHnPrefix");
        if (pfx && activeHeadingNumbering.prefix !== undefined) pfx.value = activeHeadingNumbering.prefix;
        const st = document.getElementById("expHnStyle");
        if (st && activeHeadingNumbering.style) st.value = activeHeadingNumbering.style;
        const sep = document.getElementById("expHnSep");
        if (sep && activeHeadingNumbering.separator !== undefined) sep.value = activeHeadingNumbering.separator;
    }

    if (window.i18n) {
        window.i18n.applyTranslations();
    }

    syncExportModalState();
    updateExportHeadingPreview();
    if (!modal.open) modal.showModal();
}

function closeExportOptionsModal() {
    const modal = document.getElementById("exportOptionsModal");
    if (modal && modal.open) modal.close();
}

function syncExportModalState() {
    const applyStyles = Boolean(document.getElementById("expApplyStyles")?.checked);
    const applyMargins = Boolean(document.getElementById("expApplyMargins")?.checked);
    const applyAnnotations = Boolean(document.getElementById("expApplyAnnotations")?.checked);

    const hnPanel = document.getElementById("expHeadingNumberingPanel");
    if (hnPanel) {
        hnPanel.classList.toggle("hidden", !applyStyles);
    }

    const selectedCount = (applyStyles ? 1 : 0) + (applyMargins ? 1 : 0) + (applyAnnotations ? 1 : 0);
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const summaryEl = document.getElementById("expSelectedSummary");
    if (summaryEl) {
        summaryEl.textContent = isEn
            ? `${selectedCount} ${selectedCount === 1 ? "option" : "options"} selected`
            : `Đã chọn ${selectedCount} chức năng`;
    }

    const valMsg = document.getElementById("expValidationMsg");
    const btnConfirm = document.getElementById("btnConfirmExport");
    if (selectedCount === 0) {
        if (valMsg) valMsg.classList.remove("hidden");
        if (btnConfirm) {
            btnConfirm.disabled = true;
            btnConfirm.classList.add("opacity-50", "cursor-not-allowed");
        }
    } else {
        if (valMsg) valMsg.classList.add("hidden");
        if (btnConfirm) {
            btnConfirm.disabled = false;
            btnConfirm.classList.remove("opacity-50", "cursor-not-allowed");
        }
    }

    updateExportDryRunSummary();
}

function updateExportHeadingPreview() {
    const isAuto = Boolean(document.getElementById("expHnModeAuto")?.checked);
    const cfgPanel = document.getElementById("expHnAutoConfig");
    if (cfgPanel) {
        cfgPanel.classList.toggle("hidden", !isAuto);
    }
    if (!isAuto) return;

    const preview = document.getElementById("expHnPreview");
    if (!preview) return;
    const prefix = (document.getElementById("expHnPrefix")?.value || "").trim();
    const style = document.getElementById("expHnStyle")?.value || "arabic";
    const sep = document.getElementById("expHnSep")?.value ?? ".";

    let c1 = "1", c2 = "2";
    if (style === "roman") { c1 = "I"; c2 = "II"; }
    else if (style === "alpha") { c1 = "A"; c2 = "B"; }
    const pfx = prefix ? `${escapeHtml(prefix)} ` : "";
    const sepEsc = escapeHtml(sep);

    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const h1a = isEn ? "GENERAL INTRODUCTION" : "GIỚI THIỆU TỔNG QUAN";
    const h2a = isEn ? "Problem Statement" : "Đặt vấn đề";
    const h3a = isEn ? "Research Scope" : "Phạm vi nghiên cứu";
    const h1b = isEn ? "THEORETICAL FOUNDATION" : "CƠ SỞ LÝ THUYẾT";

    preview.innerHTML = `
        <div class="font-bold text-slate-900 dark:text-[#FAFAFA] uppercase">${pfx}${c1}${sepEsc} ${h1a}</div>
        <div class="font-bold text-slate-800 dark:text-[#E4E4E7] pl-3">${c1}.1 ${h2a}</div>
        <div class="font-semibold text-slate-700 dark:text-[#D4D4D8] pl-6">${c1}.1.1 ${h3a}</div>
        <div class="font-bold text-slate-900 dark:text-[#FAFAFA] uppercase mt-1">${pfx}${c2}${sepEsc} ${h1b}</div>
    `;
}

async function handleConfirmExport() {
    if (!currentInspection || !currentInspection.originalBlob) return;

    const applyStyles = Boolean(document.getElementById("expApplyStyles")?.checked);
    const applyMargins = Boolean(document.getElementById("expApplyMargins")?.checked);
    const applyAnnotations = Boolean(document.getElementById("expApplyAnnotations")?.checked);
    if (!applyStyles && !applyMargins && !applyAnnotations) return;

    const isAuto = Boolean(document.getElementById("expHnModeAuto")?.checked);
    const headingNumbering = {
        mode: isAuto ? "auto" : "preserve",
        prefix: (document.getElementById("expHnPrefix")?.value || "").trim(),
        style: document.getElementById("expHnStyle")?.value || "arabic",
        separator: document.getElementById("expHnSep")?.value ?? "."
    };
    activeHeadingNumbering = headingNumbering;

    const { resolvedPresetId, customPresetPayload } = resolvePresetRequestParams(currentInspection.presetId || "ctu_cict");
    const checkFormat = currentInspection.checkFormat !== undefined ? currentInspection.checkFormat : true;
    const checkCitation = currentInspection.checkCitation !== undefined ? currentInspection.checkCitation : true;

    const wordTermLang = window.i18n ? window.i18n.getWordTermLang() : "vi";

    closeExportOptionsModal();
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    showLoading(isEn ? "Building your combined DOCX file..." : "Đang xử lý và đóng gói file DOCX theo các tùy chọn đã chọn...");

    try {
        const result = await window.apiService.exportDocument(
            currentInspection.originalBlob,
            currentInspection.fileName || "document.docx",
            resolvedPresetId,
            customPresetPayload,
            {
                applyStyles,
                applyMargins,
                applyAnnotations,
                headingNumbering,
                checkFormat,
                checkCitation,
                wordTermLang
            }
        );

        const blob = result && result.blob ? result.blob : result;
        const outFilename = (result && result.filename)
            ? result.filename
            : `${stripExt(currentInspection.fileName)}_xuat_file.docx`;

        hideLoading();
        triggerFileDownload(blob, outFilename);
    } catch (err) {
        hideLoading();
        console.error("Combined export error:", err);
        alert((isEn ? "Export error: " : "Lỗi khi xuất file: ") + (err.message || err));
    }
}
