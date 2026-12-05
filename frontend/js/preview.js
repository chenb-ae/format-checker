// A4 document preview, issues list, Tier 2 review badge, and citation verification panel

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

function renderDocumentPreview(report, checkFormat = true) {
    const previewContainer = document.getElementById("documentPreviewContent");
    const marginDiagContainer = document.getElementById("previewMarginDiagnostic");
    previewContainer.innerHTML = "";
    marginDiagContainer.innerHTML = "";

    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    // show margin banner only when format inspection ran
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
            const secGroups = {};
            marginIssues.forEach((m) => {
                const sIdx = (m.location && m.location.section_index) || 1;
                if (!secGroups[sIdx]) secGroups[sIdx] = [];
                secGroups[sIdx].push(m);
            });

            const issuesSummary = Object.keys(secGroups).map((sIdx) => {
                const sIssues = secGroups[sIdx];
                const sSides = sIssues.map((m) => {
                    if (m.code === "PAGE_SIZE_INVALID") {
                        return `${isEn ? "Paper" : "Khổ giấy"}: <span class="margin-actual-val font-semibold text-rose-600 dark:text-[#FCA5A5]">${escapeHtml(m.actual)}</span> (${escapeHtml(m.expected)})`;
                    }
                    if (m.code === "PAGE_ORIENTATION_INVALID") {
                        return `${isEn ? "Orientation" : "Hướng"}: <span class="margin-actual-val font-semibold text-rose-600 dark:text-[#FCA5A5]">${escapeHtml(m.actual)}</span> (${escapeHtml(m.expected)})`;
                    }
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

            let tableHtml = `<div class="${borderAccent}"><table class="academic-preview-table">`;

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

        const pElem = document.createElement("div");
        pElem.id = `doc-elem-p-${item.index}`;
        pElem.dataset.paraIdx = item.index;

        const pIssues = paraIssueMap[item.index] || [];
        const hasError = pIssues.some((i) => i.severity === "ERROR");
        const hasWarning = pIssues.some((i) => i.severity === "WARNING");

        let borderClass = "";
        if (hasError) borderClass = "doc-has-error";
        else if (hasWarning) borderClass = "doc-has-warning";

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

function renderIssuesList(issues) {
    const container = document.getElementById("issuesListContainer");
    container.innerHTML = "";

    // margin issues live in the left preview diagnostic bar
    const nonMarginIssues = (issues || []).filter((i) => i.category !== "PAGE_MARGIN");
    const effectiveFilter = activeCategoryFilter === "PAGE_MARGIN" ? "ALL" : activeCategoryFilter;
    const filtered = effectiveFilter === "ALL" ? nonMarginIssues : nonMarginIssues.filter((i) => i.category === effectiveFilter);

    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const marginCount = (issues || []).filter((i) => i.category === "PAGE_MARGIN").length;
    const countLabel = document.getElementById("filteredCountLabel");
    if (countLabel) {
        const suffix = window.i18n ? window.i18n.t("issuesSuffix") : (isEn ? "issues" : "vấn đề");
        if (effectiveFilter === "ALL" && marginCount > 0) {
            const marginNote = isEn
                ? ` (+${marginCount} margin on left)`
                : ` (+${marginCount} lỗi lề bên trái)`;
            countLabel.textContent = `${filtered.length} ${suffix}${marginNote}`;
        } else {
            countLabel.textContent = `${filtered.length} ${suffix}`;
        }
    }

    // toggle citation source verification bar when CITATION tab is active
    const verifyPanel = document.getElementById("citationVerifyPanel");
    if (verifyPanel) {
        const showCit = effectiveFilter === "CITATION" && currentInspection && currentInspection.checkCitation !== false;
        verifyPanel.classList.toggle("hidden", !showCit);
        if (showCit) {
            renderCitationVerifyResults(citationVerificationCache);
        }
    }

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

        const reviewBadge = issue.requires_confirmation
            ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-zinc-200/80 text-zinc-700 dark:bg-[#27272A] dark:text-[#D4D4D8]">${window.i18n ? window.i18n.t("issueNeedsReviewBadge") : (isEn ? "Inferred • Needs Review" : "Suy đoán • Cần kiểm tra")}</span>`
            : "";

        card.innerHTML = `
            <div class="flex items-center justify-between mb-1.5 gap-2">
                <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <input type="checkbox" class="hidden issue-select-chk cursor-pointer rounded border-slate-300 dark:border-[#3F3F46] dark:bg-[#18181B] text-sky-600 focus:ring-sky-500 shrink-0" data-issue-id="${escapeHtml(issueId)}" ${isSelected ? "checked" : ""}>
                    <span class="issue-badge inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold ${tagClass} truncate">
                        <span class="w-1.5 h-1.5 rounded-full ${dotColor}"></span>
                        ${severityLabel} • ${catName}
                    </span>
                    ${reviewBadge}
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

        card.addEventListener("click", (e) => {
            if (e.target.classList.contains("issue-select-chk")) return;

            document.querySelectorAll(".issue-card").forEach((c) => c.classList.remove("active-target"));
            card.classList.add("active-target");

            const issuesContainer = document.getElementById("issuesListContainer");
            const preservedScrollTop = issuesContainer ? issuesContainer.scrollTop : 0;

            jumpToIssueLocation(issue);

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

// scroll preview container to target element without scrolling outer viewport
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
            const targetRect = targetElem.getBoundingClientRect();
            const wrapperRect = wrapper.getBoundingClientRect();
            const relativeOffsetTop = wrapper.scrollTop + (targetRect.top - wrapperRect.top);
            const targetScrollTop = relativeOffsetTop - (wrapper.clientHeight / 2) + (targetRect.height / 2);

            wrapper.scrollTo({
                top: Math.max(0, targetScrollTop),
                behavior: "smooth"
            });
        }

        targetElem.classList.remove("doc-target-highlight");
        void targetElem.offsetWidth;
        targetElem.classList.add("doc-target-highlight");
    }
}

async function handleVerifyCitations() {
    if (!currentInspection || !currentInspection.originalBlob || !window.apiService) return;
    const btn = document.getElementById("btnVerifyCitations");
    const resultsBox = document.getElementById("citationVerifyResults");
    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    if (btn) btn.disabled = true;
    if (resultsBox) {
        resultsBox.classList.remove("hidden");
        resultsBox.innerHTML = `<div class="text-[11px] text-slate-500 dark:text-[#A1A1AA] py-2">${window.i18n ? window.i18n.t("verifyCitationsLoading") : (isEn ? "Verifying citation sources..." : "Đang đối chiếu nguồn trích dẫn...")}</div>`;
    }

    try {
        const report = await window.apiService.verifyDocumentCitations(
            currentInspection.originalBlob,
            currentInspection.fileName || "document.docx"
        );
        citationVerificationCache = report;
        renderCitationVerifyResults(report);
    } catch (err) {
        if (resultsBox) {
            const prefix = window.i18n ? window.i18n.t("verifyCitationsError") : (isEn ? "Verification failed: " : "Lỗi xác thực: ");
            resultsBox.innerHTML = `<div class="text-[11px] text-rose-600 dark:text-[#F87171] py-1">${escapeHtml(prefix + (err.message || err))}</div>`;
        }
    } finally {
        if (btn) btn.disabled = false;
    }
}

function renderCitationVerifyResults(report) {
    const resultsBox = document.getElementById("citationVerifyResults");
    if (!resultsBox) return;
    if (!report) {
        resultsBox.classList.add("hidden");
        resultsBox.innerHTML = "";
        return;
    }

    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    resultsBox.classList.remove("hidden");

    if (!report.items || report.items.length === 0) {
        resultsBox.innerHTML = `<div class="text-[11px] text-slate-500 dark:text-[#A1A1AA] py-1">${window.i18n ? window.i18n.t("verifyCitationsEmpty") : (isEn ? "No bibliography entries found." : "Không tìm thấy tài liệu tham khảo.")}</div>`;
        return;
    }

    const statusBadgeMap = {
        VERIFIED: { cls: "badge-soft-success", label: window.i18n ? window.i18n.t("verifyStatusVerified") : "Verified" },
        SUSPICIOUS: { cls: "badge-soft-warning", label: window.i18n ? window.i18n.t("verifyStatusSuspicious") : "Suspicious" },
        NOT_FOUND: { cls: "badge-soft-error", label: window.i18n ? window.i18n.t("verifyStatusNotFound") : "Not Found" },
        LOCAL_OR_UNINDEXED: { cls: "badge-soft-info", label: window.i18n ? window.i18n.t("verifyStatusLocal") : "Local / Legal" }
    };

    const summaryHtml = `
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200 dark:border-[#27272A] text-[11px]">
            <span class="font-semibold text-slate-800 dark:text-[#FAFAFA]">${window.i18n ? window.i18n.t("verifySummaryLabel") : "Verification"} (${report.total_checked})</span>
            <div class="flex flex-wrap gap-1.5 font-semibold">
                <span class="px-1.5 py-0.5 rounded badge-soft-success">${report.verified_count} ✓</span>
                <span class="px-1.5 py-0.5 rounded badge-soft-warning">${report.suspicious_count} ?</span>
                <span class="px-1.5 py-0.5 rounded badge-soft-error">${report.not_found_count} ✕</span>
                <span class="px-1.5 py-0.5 rounded badge-soft-info">${report.local_or_unindexed_count} •</span>
            </div>
        </div>
    `;

    const itemsHtml = report.items.map((item) => {
        const meta = statusBadgeMap[item.status] || statusBadgeMap.NOT_FOUND;
        const safeDoiUrl = (typeof item.doi_url === "string" && /^https?:\/\//i.test(item.doi_url)) ? item.doi_url : "";
        const doiLink = safeDoiUrl
            ? `<a href="${escapeHtml(safeDoiUrl)}" target="_blank" rel="noopener noreferrer" class="text-[10px] font-semibold underline text-slate-700 dark:text-[#D4D4D8]">${window.i18n ? window.i18n.t("verifyOpenDoi") : "DOI"}</a>`
            : "";
        const matchLine = item.matched_title
            ? `<div class="text-[10.5px] text-slate-600 dark:text-[#A1A1AA] mt-0.5 truncate">${escapeHtml(item.matched_title)}${item.matched_year ? ` (${item.matched_year})` : ""}</div>`
            : "";
        const remarkLine = item.remarks && item.remarks.length > 0
            ? `<div class="text-[10px] text-slate-500 dark:text-[#71717A] mt-0.5">${escapeHtml(item.remarks[0])}</div>`
            : "";

        return `
            <div class="p-2 rounded bg-white dark:bg-[#18181B] border border-slate-200 dark:border-[#27272A] text-[11px]">
                <div class="flex items-center justify-between gap-2">
                    <span class="px-1.5 py-0.5 rounded text-[10px] font-bold ${meta.cls}">#${item.index} • ${escapeHtml(meta.label)}</span>
                    ${doiLink}
                </div>
                <div class="mt-1 font-medium text-slate-800 dark:text-[#F4F4F5] line-clamp-2">${escapeHtml(item.raw_text)}</div>
                ${matchLine}
                ${remarkLine}
            </div>
        `;
    }).join("");

    resultsBox.innerHTML = summaryHtml + `<div class="space-y-1.5 max-h-56 overflow-y-auto pr-1">${itemsHtml}</div>`;
}
