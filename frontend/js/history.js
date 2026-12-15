// inspection history screen and storage badge management

let historyOpenEpoch = 0;

async function openHistoryRecord(itemId, source = "history") {
    if (!window.inspectionDB) return;
    const epoch = ++historyOpenEpoch;
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    try {
        const fullRecord = await window.inspectionDB.getInspection(itemId);
        if (epoch !== historyOpenEpoch) return;
        if (!fullRecord) {
            alert(isEn
                ? "This history record was already deleted."
                : "Bản ghi lịch sử này đã bị xóa.");
            await updateHistoryCountBadge();
            if (source === "history") {
                renderHistoryScreen();
            }
            return;
        }
        if (typeof cancelPendingCitationVerification === "function") cancelPendingCitationVerification();
        citationVerificationCache = fullRecord.citationVerification || null;
        if (citationVerificationCache && fullRecord.report && fullRecord.checkCitation !== false && typeof mergeCitationVerificationIssues === "function") {
            mergeCitationVerificationIssues(fullRecord.report, citationVerificationCache);
        }
        currentInspection = fullRecord;
        displayInspectionResults(fullRecord, { resetView: true });
    } catch (e) {
        console.error("Failed to open history record:", e);
    }
}

function syncClearHistoryButtons(count) {
    const isEmpty = !count;
    ["btnHistoryClearAll", "drawerBtnClearHistory"].forEach((id) => {
        const btn = document.getElementById(id);
        if (btn) btn.disabled = isEmpty;
    });
}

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
        syncClearHistoryButtons(items.length);
        if (countText) {
            countText.textContent = isEn ? `${items.length} documents` : `${items.length} tài liệu`;
        }

        if (items.length === 0) {
            container.innerHTML = `
                <div class="text-center py-16 card rounded-xl p-8 shadow-xs">
                    <div class="icon-tile w-12 h-12 mx-auto mb-3 rounded-full flex items-center justify-center">
                        <svg class="icon w-6 h-6" aria-hidden="true"><use href="/assets/icons.svg?v=20#i-doc-text"/></svg>
                    </div>
                    <h3 class="text-sm font-bold text-heading mb-1">${isEn ? "No inspection history saved yet" : "Chưa có lịch sử kiểm tra nào"}</h3>
                    <p class="text-xs text-subtle mb-4">${isEn ? "Uploaded documents will be automatically saved here for quick review." : "Các tài liệu sau khi kiểm tra sẽ tự động được lưu lại tại đây."}</p>
                    <button type="button" id="btnHistoryEmptyUpload" class="btn btn-primary cursor-pointer">${isEn ? "Upload document to inspect" : "Tải tài liệu lên kiểm tra"}</button>
                </div>
            `;
            const emptyBtn = container.querySelector("#btnHistoryEmptyUpload");
            if (emptyBtn) {
                emptyBtn.addEventListener("click", () => showScreen("welcome"));
            }
            return;
        }

        container.innerHTML = "";
        items.forEach((item) => {
            const card = document.createElement("div");
            card.className = "history-item-card bg-white dark:bg-[#141417] p-4 rounded-xl border border-slate-200 dark:border-[#242429] flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-slate-300 dark:hover:border-[#3F3F46] transition shadow-xs";

            const dateStr = new Date(item.createdAt).toLocaleString(isEn ? "en-US" : "vi-VN");
            const resolvedPreset = resolvePresetDisplayName(item.presetId);
            const presetLbl = (resolvedPreset && resolvedPreset !== item.presetId)
                ? resolvedPreset
                : (item.presetName || resolvedPreset);
            const statusBadge = item.passed
                ? `<span class="px-2.5 py-1 rounded-md text-xs font-semibold badge-soft-success shrink-0">${isEn ? "PASSED" : "ĐẠT CHUẨN"}</span>`
                : `<span class="px-2.5 py-1 rounded-md text-xs font-semibold badge-soft-error shrink-0">${item.totalErrors} ${isEn ? (item.totalErrors === 1 ? "error" : "errors") : "lỗi"}</span>`;
            const warningBadge = item.totalWarnings > 0
                ? `<span class="px-2.5 py-1 rounded-md text-xs font-semibold badge-soft-warning shrink-0">${item.totalWarnings} ${isEn ? (item.totalWarnings === 1 ? "warning" : "warnings") : "cảnh báo"}</span>`
                : "";

            card.innerHTML = `
                <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-center gap-2 mb-1.5">
                        <svg class="icon w-5 h-5 text-link" aria-hidden="true"><use href="/assets/icons.svg?v=20#i-file"/></svg>
                        <h4 class="font-bold text-sm text-heading truncate" title="${escapeHtml(item.fileName)}">${escapeHtml(item.fileName)}</h4>
                        ${statusBadge}${warningBadge}
                    </div>
                    <div class="text-xs text-subtle flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>${dateStr}</span>
                        <span>•</span>
                        <span>${formatFileSize(item.fileSize)}</span>
                        <span>•</span>
                        <span class="text-muted font-medium">${escapeHtml(presetLbl)}</span>
                    </div>
                </div>
                <div class="flex items-center gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-theme">
                    <button type="button" class="btn-review btn btn-primary gap-1">
                        <svg class="icon w-3.5 h-3.5" aria-hidden="true"><use href="/assets/icons.svg?v=20#i-eye"/></svg>
                        <span>${isEn ? "Review" : "Xem lại"}</span>
                    </button>
                    <button type="button" class="btn-download-original btn gap-1" title="${isEn ? "Download Original File" : "Tải file Word gốc"}">
                        <svg class="icon w-3.5 h-3.5 text-link" aria-hidden="true"><use href="/assets/icons.svg?v=20#i-download"/></svg>
                        <span>${isEn ? "Download Original" : "Tải file gốc"}</span>
                    </button>
                    <button type="button" class="btn-delete btn btn-danger gap-1">
                        <svg class="icon w-3.5 h-3.5" aria-hidden="true"><use href="/assets/icons.svg?v=20#i-trash"/></svg>
                        <span>${isEn ? "Delete" : "Xóa"}</span>
                    </button>
                </div>
            `;

            card.querySelector(".btn-review").addEventListener("click", () => {
                openHistoryRecord(item.id, "history");
            });

            card.querySelector(".btn-download-original").addEventListener("click", async () => {
                const fullRecord = await window.inspectionDB.getInspection(item.id);
                if (fullRecord && fullRecord.originalBlob) {
                    triggerFileDownload(fullRecord.originalBlob, fullRecord.fileName);
                } else {
                    alert(isEn ? "Original file not found in storage." : "Không tìm thấy dữ liệu file gốc trong bộ nhớ.");
                    if (!fullRecord) {
                        await updateHistoryCountBadge();
                        renderHistoryScreen();
                    }
                }
            });

            card.querySelector(".btn-delete").addEventListener("click", async () => {
                if (confirm(`${isEn ? "Delete record for" : "Xóa lịch sử bài"} '${item.fileName}'?`)) {
                    historyOpenEpoch += 1;
                    await window.inspectionDB.deleteInspection(item.id);
                    if (currentInspection && currentInspection.id === item.id) {
                        if (typeof cancelPendingCitationVerification === "function") cancelPendingCitationVerification();
                        citationVerificationCache = null;
                        currentInspection = {
                            id: null,
                            fileName: null,
                            fileSize: 0,
                            originalBlob: null,
                            report: null,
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

async function handleClearAllHistory() {
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const msg = isEn ? "Are you sure you want to clear all inspection history in this browser?" : "Bạn có chắc chắn muốn xóa toàn bộ lịch sử kiểm tra trong trình duyệt không?";
    if (!confirm(msg)) return;

    if (window.inspectionDB) {
        historyOpenEpoch += 1;
        await window.inspectionDB.clearAll();
        if (typeof cancelPendingCitationVerification === "function") cancelPendingCitationVerification();
        citationVerificationCache = null;
        currentInspection = {
            id: null,
            fileName: null,
            fileSize: 0,
            originalBlob: null,
            report: null,
            presetId: null,
            presetName: null
        };
        await updateHistoryCountBadge();
        renderHistoryScreen();
    }
}

function renderWelcomeRecentSection(summaries) {
    const recentSection = document.getElementById("welcomeRecentSection");
    const recentList = document.getElementById("welcomeRecentList");
    if (!recentSection || !recentList) return;

    const recentItems = Array.isArray(summaries) ? summaries.slice(0, 3) : [];
    if (recentItems.length === 0) {
        recentSection.classList.add("hidden");
        recentList.innerHTML = "";
        return;
    }

    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const viewAllBtn = document.getElementById("btnWelcomeViewAllHistory");
    if (viewAllBtn) {
        const baseLbl = window.i18n ? window.i18n.t("welcomeRecentViewAll", isEn ? "View all" : "Xem tất cả") : (isEn ? "View all" : "Xem tất cả");
        viewAllBtn.textContent = `${baseLbl} (${summaries.length})`;
    }

    recentList.innerHTML = "";
    recentItems.forEach((item) => {
        const rowBtn = document.createElement("button");
        rowBtn.type = "button";
        rowBtn.className = "recent-doc-btn";
        const resolvedPreset = resolvePresetDisplayName(item.presetId);
        const presetLbl = (resolvedPreset && resolvedPreset !== item.presetId)
            ? resolvedPreset
            : (item.presetName || resolvedPreset);
        const statusHtml = item.passed
            ? `<span class="px-2 py-0.5 rounded text-[10px] font-semibold badge-soft-success shrink-0">${isEn ? "PASSED" : "ĐẠT CHUẨN"}</span>`
            : `<span class="px-2 py-0.5 rounded text-[10px] font-semibold badge-soft-error shrink-0">${item.totalErrors} ${isEn ? (item.totalErrors === 1 ? "error" : "errors") : "lỗi"}</span>`;
        const warnHtml = item.totalWarnings > 0
            ? `<span class="px-2 py-0.5 rounded text-[10px] font-semibold badge-soft-warning shrink-0">${item.totalWarnings} ${isEn ? (item.totalWarnings === 1 ? "warning" : "warnings") : "cảnh báo"}</span>`
            : "";

        rowBtn.innerHTML = `
            <div class="min-w-0 flex items-center gap-2.5">
                <svg class="icon text-link" aria-hidden="true"><use href="/assets/icons.svg?v=20#i-file"/></svg>
                <div class="min-w-0">
                    <div class="text-xs font-bold text-heading truncate">${escapeHtml(item.fileName)}</div>
                    <div class="text-[11px] text-subtle truncate">${escapeHtml(presetLbl)} • ${formatFileSize(item.fileSize)}</div>
                </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">${statusHtml}${warnHtml}</div>
        `;
        rowBtn.addEventListener("click", () => {
            openHistoryRecord(item.id, "welcome");
        });
        recentList.appendChild(rowBtn);
    });

    recentSection.classList.remove("hidden");
}

async function updateHistoryCountBadge() {
    if (!window.inspectionDB) return;
    try {
        const summaries = await window.inspectionDB.getAllSummaries();
        const count = summaries.length;
        syncClearHistoryButtons(count);
        const navBadge = document.getElementById("navHistoryBadge");
        if (navBadge) {
            navBadge.textContent = count;
            navBadge.classList.toggle("hidden", count === 0);
        }
        const drawerBadge = document.getElementById("drawerHistoryBadge");
        if (drawerBadge) {
            drawerBadge.textContent = count;
        }

        renderWelcomeRecentSection(summaries);

        if (window.inspectionDB.getStorageUsage) {
            const usage = await window.inspectionDB.getStorageUsage();
            const drawerStorageUsage = document.getElementById("drawerStorageUsage");
            if (drawerStorageUsage) {
                drawerStorageUsage.textContent = usage.formatted;
            }
        }
    } catch (e) {}
}
