// preset, custom preset, heading numbering, and unified export modals

function openPresetModal() {
    const modal = document.getElementById("presetModal");
    if (!modal) return;

    const activePresetId = window.presetStore ? window.presetStore.getActivePresetId() : "ctu_cict";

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
        row.addEventListener("click", () => selectPreset(p.id));
        sysContainer.appendChild(row);
    });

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

function openCustomPresetModal() {
    const form = document.getElementById("formCustomPreset");
    if (form) form.reset();
    const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val;
    };
    const setChk = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.checked = val;
    };

    setVal("cpName", "");
    setVal("cpTopMargin", "2.5");
    setVal("cpBottomMargin", "2.5");
    setVal("cpLeftMargin", "3.5");
    setVal("cpRightMargin", "2.0");
    setVal("cpFontName", "Times New Roman");
    setVal("cpFontSize", "13.0");
    setVal("cpLineSpacing", "1.2");
    setVal("cpFirstLineIndent", "0.0");
    setVal("cpBodyAlignment", "JUSTIFY");
    setVal("cpHeadingLevelsCount", "3");

    setVal("cpH1Font", "Times New Roman");
    setVal("cpH1Size", "14.0");
    setVal("cpH1Align", "CENTER");
    setChk("cpH1Bold", true);
    setChk("cpH1Uppercase", true);

    setVal("cpH2Font", "Times New Roman");
    setVal("cpH2Size", "13.0");
    setVal("cpH2Align", "LEFT");
    setChk("cpH2Bold", true);
    setChk("cpH2Uppercase", true);

    setVal("cpH3Font", "Times New Roman");
    setVal("cpH3Size", "13.0");
    setVal("cpH3Align", "LEFT");
    setChk("cpH3Bold", true);
    setChk("cpH3Italic", false);

    setVal("cpH4Font", "Times New Roman");
    setVal("cpH4Size", "13.0");
    setVal("cpH4Align", "LEFT");
    setChk("cpH4Bold", true);
    setChk("cpH4Italic", true);

    setVal("cpH5Font", "Times New Roman");
    setVal("cpH5Size", "13.0");
    setVal("cpH5Align", "LEFT");
    setChk("cpH5Bold", false);
    setChk("cpH5Italic", true);

    setVal("cpCitationStyle", "IEEE");

    updateHeadingCardsVisibility();
    document.getElementById("customPresetModal").classList.remove("hidden");
}
window.openCustomPresetModal = openCustomPresetModal;

function closeCustomPresetModal() {
    document.getElementById("customPresetModal").classList.add("hidden");
}
window.closeCustomPresetModal = closeCustomPresetModal;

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
            in_text_pattern: citationStyle === "APA"
                ? "\\((?:[A-ZÀ-Ỹa-zà-ỹ\\s&]+,\\s*\\d{4}[a-z]?(?:;\\s*)?)+\\)"
                : "\\[(\\d+(?:\\s*[-–—]\\s*\\d+)?(?:\\s*,\\s*\\d+(?:\\s*[-–—]\\s*\\d+)?)*)\\]",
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
        autoPanel.classList.toggle("opacity-50", !modeAuto);
        autoPanel.classList.toggle("pointer-events-none", !modeAuto);
    }

    const previewBox = document.getElementById("hnLivePreviewBox");
    if (!previewBox) return;

    if (!modeAuto) {
        previewBox.innerHTML = `<div class="italic text-slate-500">Giữ nguyên văn bản gốc của tiêu đề (Chỉ định dạng font chữ, cỡ chữ, và lề theo quy chuẩn).</div>`;
        return;
    }

    const prefix = document.getElementById("hnPrefixInput").value.trim();
    const style = document.getElementById("hnStyleSelect").value;
    const sep = document.getElementById("hnSeparatorSelect").value;

    let ch1 = "1", ch2 = "2", subPrefix1 = "1", subPrefix2 = "2";
    if (style === "roman") {
        ch1 = "I"; ch2 = "II"; subPrefix1 = "I"; subPrefix2 = "II";
    } else if (style === "alpha") {
        ch1 = "A"; ch2 = "B"; subPrefix1 = "A"; subPrefix2 = "B";
    }

    const pfxStr = prefix ? `${escapeHtml(prefix)} ` : "";
    const sepEsc = escapeHtml(sep);
    previewBox.innerHTML = `
        <div class="font-bold text-slate-900 dark:text-white uppercase">${pfxStr}${ch1}${sepEsc} GIỚI THIỆU TỔNG QUAN</div>
        <div class="font-bold text-slate-800 dark:text-slate-100 pl-3">${subPrefix1}.1 Đặt vấn đề nghiên cứu</div>
        <div class="font-semibold text-slate-700 dark:text-slate-200 pl-6">${subPrefix1}.1.1 Phạm vi và đối tượng</div>
        <div class="font-bold text-slate-800 dark:text-slate-100 pl-3">${subPrefix1}.2 Mục tiêu đề tài</div>
        <div class="font-bold text-slate-900 dark:text-white uppercase mt-2">${pfxStr}${ch2}${sepEsc} CƠ SỞ LÝ THUYẾT</div>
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

function updateExportMarginBadge() {
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const marginIssues = (currentInspection && currentInspection.report && currentInspection.report.issues)
        ? currentInspection.report.issues.filter((i) => i.category === "PAGE_MARGIN")
        : [];
    const badge = document.getElementById("expMarginStatusBadge");
    if (badge) {
        if (marginIssues.length > 0) {
            badge.textContent = isEn
                ? `${marginIssues.length} margin issue(s) — recommended`
                : `Có ${marginIssues.length} lỗi lề — nên bật`;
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
    const marginCount = issues.filter((i) => i.category === "PAGE_MARGIN").length;
    const tier2Count = issues.filter((i) => i.requires_confirmation).length;
    const commentEst = applyMargins ? issues.filter((i) => i.category !== "PAGE_MARGIN").length : issues.length;

    const lines = [];
    if (applyStyles) {
        lines.push(`<li>• ${window.i18n ? window.i18n.t("expDryRunStyles") : (isEn ? "Normalize Styles & Multilevel List" : "Chuẩn hóa Styles & Multilevel List")}</li>`);
    }
    if (applyMargins) {
        const mLabel = window.i18n ? window.i18n.t("expDryRunMargins") : (isEn ? "Normalize page margins" : "Căn chỉnh lề trang");
        lines.push(`<li>• ${mLabel} (${marginCount} ${isEn ? "issue(s)" : "lỗi lề"})</li>`);
    }
    if (applyAnnotations) {
        const cLabel = window.i18n ? window.i18n.t("expDryRunComments") : (isEn ? "Attach Word Review Comments" : "Gắn Word Review Comments");
        lines.push(`<li>• ${cLabel} (~${commentEst} ${isEn ? "issue(s)" : "vấn đề"})</li>`);
    }

    const tier2Note = tier2Count > 0
        ? `<div class="mt-1 text-[10px] text-slate-500 dark:text-[#71717A]">${window.i18n ? window.i18n.t("expDryRunTier2Note") : ""} (${tier2Count})</div>`
        : "";

    box.classList.remove("hidden");
    box.innerHTML = `
        <div class="font-semibold text-slate-800 dark:text-[#E4E4E7] text-[11px] mb-1">${window.i18n ? window.i18n.t("expDryRunTitle") : "Dry-Run Summary"}</div>
        <ul class="space-y-0.5 text-[10.5px] text-slate-600 dark:text-[#A1A1AA]">${lines.join("")}</ul>
        ${tier2Note}
    `;
}

function openExportOptionsModal() {
    if (!currentInspection || !currentInspection.originalBlob) return;
    const modal = document.getElementById("exportOptionsModal");
    if (!modal) return;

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

    const setTxt = (id, vi, en) => {
        const el = document.getElementById(id);
        if (el) el.textContent = isEn ? en : vi;
    };
    setTxt("exportModalTitle", "Tùy chọn xuất file DOCX", "Export DOCX Options");
    setTxt("exportModalSubtitle", "Chọn một hoặc gộp nhiều chức năng dưới đây để xử lý và tải về 1 file duy nhất.", "Combine one or more safe options below and download a single DOCX file.");
    setTxt("expStylesTitle", "Chuẩn hóa bộ Styles & Danh mục đa cấp (Multilevel List)", "Normalize Styles & Multilevel List");
    setTxt("expStylesDesc", "Cài sẵn bộ Style chuẩn (Normal, Heading 1–5, Caption, List, Table Text) và danh mục đa cấp vào file, giữ nguyên nội dung chữ gốc.", "Configure standard Word Styles (Normal, Heading 1–5, Caption, List, Table Text) and Multilevel List without altering body text.");
    setTxt("expHnTitle", "Cấu hình Đánh số đề mục (bổ trợ cho Chuẩn hóa Styles)", "Heading Numbering (part of Normalize Styles)");
    setTxt("expHnExplain", "Quy định cách Word tự động đánh số (Multilevel List) khi bạn gán Heading 1–5. Nhờ đó các mục Chương / 1.1 / 1.1.1 sẽ tự tăng số và tạo Mục lục tự động chuẩn xác.", "Defines how Word auto-numbers Heading 1–5 in the Multilevel List so chapters and subsections number automatically for Table of Contents.");
    setTxt("expHnPreserveLabel", "Giữ nguyên kiểu đánh số hiện có trong file (khuyên dùng nếu file đã có Multilevel List)", "Preserve existing numbering in the file");
    setTxt("expHnAutoLabel", "Thiết lập mẫu đánh số tự động mới (Chương 1. / 1.1 / 1.1.1...)", "Configure a new auto-numbering pattern (Chapter 1. / 1.1 / 1.1.1...)");
    setTxt("expMarginsTitle", "Tự động căn chỉnh lề trang", "Auto-Fix Page Margins");
    setTxt("expMarginsDesc", "Tự động đặt lại kích thước lề Trên / Dưới / Trái / Phải cho tất cả các phần (Section) đúng theo quy chuẩn. Không chỉnh sửa nội dung văn bản.", "Automatically set Top / Bottom / Left / Right margins across all sections according to the active preset without changing text.");
    setTxt("expAnnotTitle", "Gắn nhận xét lỗi vào file (Word Comments)", "Attach Review Comments (Word Comments)");
    setTxt("expAnnotDesc", "Đánh dấu màu nhẹ và chèn nhận xét (Review Comments) tại từng vị trí lỗi để bạn tự kiểm tra và sửa trong Word. Nếu đã bật căn lề trang, các nhận xét lỗi lề sẽ tự động bỏ qua.", "Highlight detected issues and insert native Word Review Comments. Margin comments are omitted automatically if Auto-Fix Page Margins is enabled.");
    setTxt("btnConfirmExport", "Tạo & Tải file DOCX", "Build & Download DOCX");
    setTxt("btnCancelExportModal", "Hủy", "Cancel");
    setTxt("btnCloseExportModal", "Đóng", "Close");

    syncExportModalState();
    updateExportHeadingPreview();
    modal.classList.remove("hidden");
}

function closeExportOptionsModal() {
    const modal = document.getElementById("exportOptionsModal");
    if (modal) modal.classList.add("hidden");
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
            ? `${selectedCount} option(s) selected`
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
                checkCitation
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
