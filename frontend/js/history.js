// inspection history screen and storage badge management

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
                    citationVerificationCache = null;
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
                        citationVerificationCache = null;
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
    // legacy modal support
}

async function handleClearAllHistory() {
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const msg = isEn ? "Are you sure you want to clear all inspection history in this browser?" : "Bạn có chắc chắn muốn xóa toàn bộ lịch sử kiểm tra trong trình duyệt không?";
    if (!confirm(msg)) return;

    if (window.inspectionDB) {
        await window.inspectionDB.clearAll();
        citationVerificationCache = null;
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
