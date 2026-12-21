// document preview (docx-preview with hidden JSZip markers and fallback), issues list, and citation verification panel

const DOCX_W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const DOCX_MARKER_RE = /⟪FC_(P|T)_(\d+)⟫/g;
const DOCX_PAGE_TOKEN_RE = /⟪FC_(PGNUM|NUMPAGES)⟫/g;
let previewRenderEpoch = 0;
let citationVerifyAbortController = null;
let citationVerifyEpoch = 0;
let citationVerifyInFlight = false;

const VERIFY_REMARK_I18N = {
    doi_verified: "verifyRemarkDoiVerified",
    doi_content_mismatch: "verifyRemarkDoiMismatch",
    title_verified: "verifyRemarkTitleVerified",
    author_mismatch: "verifyRemarkAuthorMismatch",
    year_mismatch: "verifyRemarkYearMismatch",
    near_match: "verifyRemarkNearMatch",
    not_found: "verifyRemarkNotFound",
    local_doc: "verifyRemarkLocalDoc",
    lookup_error: "verifyRemarkLookupError",
    lookup_timeout: "verifyRemarkLookupTimeout"
};

function cancelPendingCitationVerification() {
    citationVerifyEpoch += 1;
    citationVerifyInFlight = false;
    if (citationVerifyAbortController) {
        citationVerifyAbortController.abort();
        citationVerifyAbortController = null;
    }
}

function formatVerifyRemark(item, isEn) {
    if (!item) return "";
    const key = item.remark_code && VERIFY_REMARK_I18N[item.remark_code];
    if (key && window.i18n) {
        const base = window.i18n.t(key);
        if (item.remark_code === "year_mismatch" && item.matched_year) {
            return isEn ? `${base} (DB: ${item.matched_year})` : `${base} (CSDL: ${item.matched_year})`;
        }
        return base;
    }
    if (item.remarks && item.remarks.length > 0) {
        return item.remarks[0];
    }
    return "";
}

// merge NOT_FOUND and SUSPICIOUS verification items into report.issues idempotently
function mergeCitationVerificationIssues(report, verifyReport) {
    if (!report || !Array.isArray(report.issues)) return false;
    const baseIssues = report.issues.filter(
        (i) => !i._fromCitationVerify && i.code !== "CITATION_SOURCE_NOT_FOUND" && i.code !== "CITATION_SOURCE_SUSPICIOUS"
    );
    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const added = [];

    if (verifyReport && Array.isArray(verifyReport.items)) {
        verifyReport.items.forEach((item) => {
            if (item.status !== "NOT_FOUND" && item.status !== "SUSPICIOUS") return;
            const isNotFound = item.status === "NOT_FOUND";
            const remark = formatVerifyRemark(item, isEn);
            const rawSnippet = (item.raw_text || "").trim().slice(0, 140);
            added.push({
                id: `iss_cit_verify_${item.index}_${item.status.toLowerCase()}`,
                category: "CITATION",
                severity: "WARNING",
                code: isNotFound ? "CITATION_SOURCE_NOT_FOUND" : "CITATION_SOURCE_SUSPICIOUS",
                message: isNotFound
                    ? (isEn
                        ? `Reference #${item.index} could not be found in Crossref or OpenAlex.`
                        : `Tài liệu tham khảo #${item.index} không tìm thấy trên Crossref và OpenAlex.`)
                    : (isEn
                        ? `Reference #${item.index} has suspicious metadata mismatch: ${remark}`
                        : `Tài liệu tham khảo #${item.index} có dấu hiệu sai lệch thông tin: ${remark}`),
                expected: isEn ? "Verified scholarly source (title, authors, year/DOI)" : "Nguồn học thuật xác thực (tiêu đề, tác giả, năm/DOI)",
                actual: isNotFound
                    ? (isEn ? "Not found" : "Không tìm thấy")
                    : (isEn ? "Suspicious mismatch" : "Nghi vấn sai lệch"),
                location: { snippet: rawSnippet },
                suggestion: isNotFound
                    ? (isEn
                        ? "Verify the title, author names, and DOI of this reference."
                        : "Kiểm tra lại tên bài báo, tác giả và mã DOI của tài liệu tham khảo này.")
                    : (isEn
                        ? `Cross-check against matched record${item.matched_title ? ` (${item.matched_title}${item.matched_year ? `, ${item.matched_year}` : ""})` : ""}.`
                        : `Đối chiếu lại với bản ghi khớp${item.matched_title ? ` (${item.matched_title}${item.matched_year ? `, ${item.matched_year}` : ""})` : ""}.`),
                fixable: false,
                _fromCitationVerify: true
            });
        });
    }

    report.issues = baseIssues.concat(added);
    report.total_errors = report.issues.filter((i) => i.severity === "ERROR").length;
    report.total_warnings = report.issues.filter((i) => i.severity === "WARNING").length;
    report.passed = report.total_errors === 0;
    return added.length > 0;
}

function revokePreviewBlobUrls(container) {
    if (!container) return;
    container.querySelectorAll('img[src^="blob:"]').forEach((img) => {
        try {
            URL.revokeObjectURL(img.src);
        } catch (e) {}
    });
}

function buildIssueBadgesHtml(issues, isEn) {
    return issues.map((iss) => {
        const isErr = iss.severity === "ERROR";
        const badgeCls = isErr ? "badge-soft-error" : "badge-soft-warning";
        const codeLabel = getIssueCodeLabel(iss.code, isEn);
        return `<span class="doc-issue-pill ${badgeCls}"><span class="doc-issue-dot ${isErr ? "bg-rose-500" : "bg-amber-500"}"></span>${escapeHtml(codeLabel)}</span>`;
    }).join("");
}

function elementHasVisibleContent(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.localName;
    if (tag === "pPr" || tag === "bookmarkStart" || tag === "bookmarkEnd") return false;
    if (tag === "hyperlink" || tag === "fldSimple" || tag === "sdt") return true;
    // avoid placing markers after a standalone page-break run so breakPages keeps markers on the content page
    const hasBreak = (
        el.getElementsByTagNameNS(DOCX_W_NS, "br").length > 0
        || el.getElementsByTagNameNS(DOCX_W_NS, "lastRenderedPageBreak").length > 0
    );
    const hasContent = (
        el.getElementsByTagNameNS(DOCX_W_NS, "t").length > 0
        || el.getElementsByTagNameNS(DOCX_W_NS, "drawing").length > 0
        || el.getElementsByTagNameNS(DOCX_W_NS, "pict").length > 0
        || el.getElementsByTagNameNS(DOCX_W_NS, "object").length > 0
    );
    if (hasBreak && !hasContent) return false;
    return hasContent;
}

function elementHasPageBreak(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.getElementsByTagNameNS(DOCX_W_NS, "lastRenderedPageBreak").length > 0) return true;
    const brs = el.getElementsByTagNameNS(DOCX_W_NS, "br");
    for (let i = 0; i < brs.length; i++) {
        const t = brs[i].getAttributeNS(DOCX_W_NS, "type") || brs[i].getAttribute("w:type");
        if (t === "page") return true;
    }
    return false;
}

function insertHiddenMarkerRun(xmlDoc, pNode, markerText) {
    const run = xmlDoc.createElementNS(DOCX_W_NS, "w:r");
    const tNode = xmlDoc.createElementNS(DOCX_W_NS, "w:t");
    tNode.textContent = markerText;
    run.appendChild(tNode);

    let lastContentChild = null;
    for (let child = pNode.firstElementChild; child; child = child.nextElementSibling) {
        // stop before a mid-paragraph page break so the marker stays on the page where this paragraph begins
        if (lastContentChild && elementHasPageBreak(child)) break;
        if (elementHasVisibleContent(child)) {
            lastContentChild = child;
        }
    }

    if (lastContentChild) {
        pNode.insertBefore(run, lastContentChild.nextSibling);
        return;
    }

    const firstEl = pNode.firstElementChild;
    if (firstEl && firstEl.localName === "pPr") {
        pNode.insertBefore(run, firstEl.nextSibling);
    } else {
        pNode.insertBefore(run, pNode.firstChild);
    }
}

function getWordAttr(el, name) {
    if (!el) return null;
    return el.getAttributeNS(DOCX_W_NS, name) ?? el.getAttribute(`w:${name}`);
}

function isWordFlagOn(el) {
    if (!el) return false;
    const val = (getWordAttr(el, "val") || "").toLowerCase();
    return val !== "0" && val !== "false" && val !== "off";
}

function findDirectChild(parent, localName) {
    for (let c = parent.firstElementChild; c; c = c.nextElementSibling) {
        if (c.localName === localName) return c;
    }
    return null;
}

// collect flow-order paragraphs and tables including those nested inside content controls (<w:sdt>)
function collectBodyFlowNodes(parent, out = []) {
    for (let child = parent.firstElementChild; child; child = child.nextElementSibling) {
        if (child.localName === "p" || child.localName === "tbl") {
            out.push(child);
        } else if (child.localName === "sdt") {
            const sdtContent = findDirectChild(child, "sdtContent");
            if (sdtContent) collectBodyFlowNodes(sdtContent, out);
        }
    }
    return out;
}

async function parseStylePageBreakBefore(zip) {
    const stylesFile = zip.file("word/styles.xml");
    const result = new Set();
    if (!stylesFile) return result;
    const stylesDoc = new DOMParser().parseFromString(await stylesFile.async("string"), "application/xml");
    if (stylesDoc.getElementsByTagName("parsererror").length > 0) return result;

    const basedOn = {};
    const directPbb = {};
    const styles = stylesDoc.getElementsByTagNameNS(DOCX_W_NS, "style");
    for (let i = 0; i < styles.length; i++) {
        const st = styles[i];
        const sid = getWordAttr(st, "styleId");
        if (!sid) continue;
        const bo = findDirectChild(st, "basedOn");
        if (bo) basedOn[sid] = getWordAttr(bo, "val");
        const pPr = findDirectChild(st, "pPr");
        const pbb = pPr ? findDirectChild(pPr, "pageBreakBefore") : null;
        if (pbb) directPbb[sid] = isWordFlagOn(pbb);
    }

    Object.keys(directPbb).forEach((sid) => {
        let cur = sid;
        const seen = new Set();
        while (cur && !seen.has(cur)) {
            seen.add(cur);
            if (Object.prototype.hasOwnProperty.call(directPbb, cur)) {
                if (directPbb[cur]) result.add(sid);
                return;
            }
            cur = basedOn[cur];
        }
    });
    // also include child styles inheriting pageBreakBefore from a parent style
    Object.keys(basedOn).forEach((sid) => {
        if (Object.prototype.hasOwnProperty.call(directPbb, sid)) return;
        let cur = basedOn[sid];
        const seen = new Set([sid]);
        while (cur && !seen.has(cur)) {
            seen.add(cur);
            if (Object.prototype.hasOwnProperty.call(directPbb, cur)) {
                if (directPbb[cur]) result.add(sid);
                return;
            }
            cur = basedOn[cur];
        }
    });
    return result;
}

// replace cached PAGE / NUMPAGES field text in headers and footers with dynamic tokens
async function rewriteHeaderFooterPageFields(zip) {
    const entries = Object.keys(zip.files).filter((name) => /^word\/(footer|header)\d*\.xml$/i.test(name));
    const serializer = new XMLSerializer();

    for (const name of entries) {
        const xmlText = await zip.file(name).async("string");
        if (!/PAGE/i.test(xmlText)) continue;
        const xmlDoc = new DOMParser().parseFromString(xmlText, "application/xml");
        if (xmlDoc.getElementsByTagName("parsererror").length > 0) continue;

        let changed = false;
        const fldSimples = xmlDoc.getElementsByTagNameNS(DOCX_W_NS, "fldSimple");
        for (let i = 0; i < fldSimples.length; i++) {
            const fs = fldSimples[i];
            const instr = getWordAttr(fs, "instr") || "";
            const token = /\bNUMPAGES\b/i.test(instr) ? "⟪FC_NUMPAGES⟫" : (/\bPAGE\b/i.test(instr) ? "⟪FC_PGNUM⟫" : null);
            if (!token) continue;
            const ts = fs.getElementsByTagNameNS(DOCX_W_NS, "t");
            if (ts.length > 0) {
                ts[0].textContent = token;
                for (let k = 1; k < ts.length; k++) ts[k].textContent = "";
            } else {
                const run = xmlDoc.createElementNS(DOCX_W_NS, "w:r");
                const t = xmlDoc.createElementNS(DOCX_W_NS, "w:t");
                t.textContent = token;
                run.appendChild(t);
                fs.appendChild(run);
            }
            changed = true;
        }

        const paras = xmlDoc.getElementsByTagNameNS(DOCX_W_NS, "p");
        for (let pIdx = 0; pIdx < paras.length; pIdx++) {
            const p = paras[pIdx];
            const stack = [];
            const runs = Array.from(p.childNodes).filter((n) => n.nodeType === 1 && n.localName === "r");
            for (const run of runs) {
                const fldChars = run.getElementsByTagNameNS(DOCX_W_NS, "fldChar");
                if (fldChars.length > 0) {
                    const fType = getWordAttr(fldChars[0], "fldCharType");
                    if (fType === "begin") {
                        stack.push({ instr: "", inResult: false, token: null, wroteToken: false });
                    } else if (fType === "separate" && stack.length > 0) {
                        const top = stack[stack.length - 1];
                        top.inResult = true;
                        if (/\bNUMPAGES\b/i.test(top.instr)) top.token = "⟪FC_NUMPAGES⟫";
                        else if (/\bPAGE\b/i.test(top.instr)) top.token = "⟪FC_PGNUM⟫";
                    } else if (fType === "end" && stack.length > 0) {
                        const top = stack.pop();
                        if (top.token && !top.wroteToken) {
                            const newRun = xmlDoc.createElementNS(DOCX_W_NS, "w:r");
                            const t = xmlDoc.createElementNS(DOCX_W_NS, "w:t");
                            t.textContent = top.token;
                            newRun.appendChild(t);
                            p.insertBefore(newRun, run);
                            changed = true;
                        }
                    }
                    continue;
                }

                if (stack.length === 0) continue;
                const top = stack[stack.length - 1];
                if (!top.inResult) {
                    const instrs = run.getElementsByTagNameNS(DOCX_W_NS, "instrText");
                    for (let k = 0; k < instrs.length; k++) {
                        top.instr += instrs[k].textContent || "";
                    }
                } else if (top.token) {
                    const ts = run.getElementsByTagNameNS(DOCX_W_NS, "t");
                    for (let k = 0; k < ts.length; k++) {
                        if (!top.wroteToken) {
                            ts[k].textContent = top.token;
                            top.wroteToken = true;
                        } else {
                            ts[k].textContent = "";
                        }
                        changed = true;
                    }
                }
            }
        }

        if (changed) {
            zip.file(name, serializer.serializeToString(xmlDoc));
        }
    }
}

function stripLeadingLastRenderedPageBreaks(pNode) {
    let removed = false;
    for (let child = pNode.firstElementChild; child; child = child.nextElementSibling) {
        if (child.localName === "pPr" || child.localName === "bookmarkStart" || child.localName === "bookmarkEnd") {
            continue;
        }
        if (child.localName === "r") {
            const toRemove = [];
            let hitContent = false;
            for (let rc = child.firstElementChild; rc; rc = rc.nextElementSibling) {
                if (rc.localName === "rPr") continue;
                if (rc.localName === "lastRenderedPageBreak") {
                    toRemove.push(rc);
                } else {
                    hitContent = true;
                    break;
                }
            }
            if (toRemove.length > 0) {
                removed = true;
                toRemove.forEach((n) => n.remove());
            }
            if (hitContent) break;
        } else {
            break;
        }
    }
    return removed;
}

function paragraphEndsWithPageBreak(pNode) {
    let lastSig = null;
    for (let child = pNode.firstElementChild; child; child = child.nextElementSibling) {
        if (child.localName === "pPr" || child.localName === "bookmarkStart" || child.localName === "bookmarkEnd") {
            continue;
        }
        lastSig = child;
    }
    if (!lastSig || lastSig.localName !== "r") return false;
    const brs = lastSig.getElementsByTagNameNS(DOCX_W_NS, "br");
    for (let i = 0; i < brs.length; i++) {
        if (getWordAttr(brs[i], "type") === "page") return true;
    }
    return false;
}

function removeTrailingPageBreak(pNode) {
    if (!pNode) return;
    const brs = Array.from(pNode.getElementsByTagNameNS(DOCX_W_NS, "br"));
    for (const br of brs) {
        if (getWordAttr(br, "type") === "page") br.remove();
    }
}

// normalize explicit pageBreakBefore and next-page section breaks for accurate preview pagination
function preparePagination(xmlDoc, body, stylePbbSet) {
    const flowNodes = collectBodyFlowNodes(body);
    const syntheticBreakNodes = new Set();
    let justBrokePage = true;
    let prevPageBreakNode = null;

    for (const node of flowNodes) {
        if (node.localName === "tbl") {
            justBrokePage = false;
            prevPageBreakNode = null;
            continue;
        }

        const pPr = findDirectChild(node, "pPr");
        const pStyleEl = pPr ? findDirectChild(pPr, "pStyle") : null;
        const styleId = pStyleEl ? getWordAttr(pStyleEl, "val") : null;
        const styleHasPbb = Boolean(styleId && stylePbbSet.has(styleId));
        const directPbbEl = pPr ? findDirectChild(pPr, "pageBreakBefore") : null;
        const directHasPbb = isWordFlagOn(directPbbEl);

        let hasVis = false;
        for (let c = node.firstElementChild; c; c = c.nextElementSibling) {
            if (elementHasVisibleContent(c)) {
                hasVis = true;
                break;
            }
        }

        if (justBrokePage || styleHasPbb) {
            stripLeadingLastRenderedPageBreaks(node);
        } else {
            // hoist leading page break into an unstyled sibling <w:p> so docx-preview never splits numbered headings and double-increments CSS counters
            const hadLeadingLrpb = stripLeadingLastRenderedPageBreaks(node);
            if ((hadLeadingLrpb || (directHasPbb && !elementHasPageBreak(node))) && node.parentNode) {
                const breakP = xmlDoc.createElementNS(DOCX_W_NS, "w:p");
                const brRun = xmlDoc.createElementNS(DOCX_W_NS, "w:r");
                const brEl = xmlDoc.createElementNS(DOCX_W_NS, "w:br");
                brEl.setAttributeNS(DOCX_W_NS, "w:type", "page");
                brRun.appendChild(brEl);
                breakP.appendChild(brRun);
                node.parentNode.insertBefore(breakP, node);
                syntheticBreakNodes.add(breakP);
            }
        }

        const ownSectPr = pPr ? findDirectChild(pPr, "sectPr") : null;
        if (ownSectPr) {
            const secTypeEl = findDirectChild(ownSectPr, "type");
            const secType = (secTypeEl ? getWordAttr(secTypeEl, "val") : "") || "nextPage";
            // Word collapses a manual page break immediately followed by an empty next-page sectPr into one break
            if (!hasVis && prevPageBreakNode && secType !== "continuous") {
                removeTrailingPageBreak(prevPageBreakNode);
            }
            // docx-preview skips same-size section breaks when ignoreLastRenderedPageBreak is false unless a page break run is present
            if (secType !== "continuous" && !paragraphEndsWithPageBreak(node)) {
                const brRun = xmlDoc.createElementNS(DOCX_W_NS, "w:r");
                const brEl = xmlDoc.createElementNS(DOCX_W_NS, "w:br");
                brEl.setAttributeNS(DOCX_W_NS, "w:type", "page");
                brRun.appendChild(brEl);
                node.appendChild(brRun);
            }
            justBrokePage = true;
            prevPageBreakNode = null;
        } else if (paragraphEndsWithPageBreak(node)) {
            justBrokePage = true;
            prevPageBreakNode = node;
        } else if (hasVis) {
            justBrokePage = false;
            prevPageBreakNode = null;
        }
    }

    return syntheticBreakNodes;
}

function findFirstTableCellParagraph(xmlDoc, tblNode) {
    let firstRow = null;
    for (let child = tblNode.firstElementChild; child; child = child.nextElementSibling) {
        if (child.localName === "tr") {
            firstRow = child;
            break;
        }
    }
    if (!firstRow) return null;

    let firstCell = null;
    for (let child = firstRow.firstElementChild; child; child = child.nextElementSibling) {
        if (child.localName === "tc") {
            firstCell = child;
            break;
        }
    }
    if (!firstCell) return null;

    for (let child = firstCell.firstElementChild; child; child = child.nextElementSibling) {
        if (child.localName === "p") {
            return child;
        }
    }
    const createdP = xmlDoc.createElementNS(DOCX_W_NS, "w:p");
    firstCell.appendChild(createdP);
    return createdP;
}

function hasLatinFontAttr(rFonts) {
    if (!rFonts) return false;
    return Boolean(
        getWordAttr(rFonts, "ascii")
        || getWordAttr(rFonts, "hAnsi")
        || getWordAttr(rFonts, "asciiTheme")
        || getWordAttr(rFonts, "hAnsiTheme")
    );
}

// copy missing style rPr (font, bold, italic, caps, size, color) onto style-linked <w:lvl> so ::before matches Word
function inheritStyleRunPropsOnLvl(lvlEl, styleId, styleById, numDoc) {
    if (!styleId || !styleById.has(styleId)) return false;
    const inherited = {};
    const visited = new Set();
    let curId = styleId;
    while (curId && !visited.has(curId) && styleById.has(curId)) {
        visited.add(curId);
        const st = styleById.get(curId);
        const rPr = findDirectChild(st, "rPr");
        if (rPr) {
            if (!inherited.rFonts) {
                const rf = findDirectChild(rPr, "rFonts");
                if (hasLatinFontAttr(rf)) inherited.rFonts = rf;
            }
            for (const tag of ["b", "i", "caps", "sz", "color"]) {
                if (!inherited[tag]) {
                    const el = findDirectChild(rPr, tag);
                    if (el) inherited[tag] = el;
                }
            }
        }
        const basedOn = findDirectChild(st, "basedOn");
        curId = basedOn ? getWordAttr(basedOn, "val") : null;
    }

    if (Object.keys(inherited).length === 0) return false;
    let lvlRpr = findDirectChild(lvlEl, "rPr");
    let changed = false;
    if (!lvlRpr) {
        lvlRpr = numDoc.createElementNS(DOCX_W_NS, "w:rPr");
        lvlEl.appendChild(lvlRpr);
    }

    if (inherited.rFonts) {
        const curRf = findDirectChild(lvlRpr, "rFonts");
        if (!hasLatinFontAttr(curRf)) {
            if (curRf) curRf.remove();
            lvlRpr.insertBefore(numDoc.importNode(inherited.rFonts, true), lvlRpr.firstChild);
            changed = true;
        }
    }
    for (const tag of ["b", "i", "caps", "sz", "color"]) {
        if (inherited[tag] && !findDirectChild(lvlRpr, tag)) {
            lvlRpr.appendChild(numDoc.importNode(inherited[tag], true));
            changed = true;
        }
    }
    return changed;
}

// workaround for docx-preview mapping abstractNumId->numId 1:1 (which drops earlier numIds sharing an abstractNum)
async function normalizePreviewNumbering(zip, xmlDoc) {
    const numFile = zip.file("word/numbering.xml");
    if (!numFile) return;
    const numDoc = new DOMParser().parseFromString(await numFile.async("string"), "application/xml");
    if (numDoc.getElementsByTagName("parsererror").length > 0) return;

    const styleNumIds = new Set();
    const styleById = new Map();
    const stylesFile = zip.file("word/styles.xml");
    if (stylesFile) {
        const stylesDoc = new DOMParser().parseFromString(await stylesFile.async("string"), "application/xml");
        if (stylesDoc.getElementsByTagName("parsererror").length === 0) {
            const stList = stylesDoc.getElementsByTagNameNS(DOCX_W_NS, "style");
            for (let i = 0; i < stList.length; i++) {
                const sid = getWordAttr(stList[i], "styleId");
                if (sid) styleById.set(sid, stList[i]);
                const pPr = findDirectChild(stList[i], "pPr");
                const numPr = pPr ? findDirectChild(pPr, "numPr") : null;
                const numIdEl = numPr ? findDirectChild(numPr, "numId") : null;
                const val = numIdEl ? getWordAttr(numIdEl, "val") : null;
                if (val && val !== "0") styleNumIds.add(val);
            }
        }
    }

    const absMap = new Map();
    let maxAbsId = 0;
    const absList = Array.from(numDoc.getElementsByTagNameNS(DOCX_W_NS, "abstractNum"));
    let numberingDirty = false;
    for (const absEl of absList) {
        const absId = getWordAttr(absEl, "abstractNumId");
        if (absId == null) continue;
        absMap.set(absId, absEl);
        const n = parseInt(absId, 10);
        if (Number.isFinite(n) && n > maxAbsId) maxAbsId = n;
        if (styleById.size > 0) {
            const lvls = absEl.getElementsByTagNameNS(DOCX_W_NS, "lvl");
            for (let i = 0; i < lvls.length; i++) {
                const ps = findDirectChild(lvls[i], "pStyle");
                const sid = ps ? getWordAttr(ps, "val") : null;
                if (sid && inheritStyleRunPropsOnLvl(lvls[i], sid, styleById, numDoc)) {
                    numberingDirty = true;
                }
            }
        }
    }

    const numsByAbs = new Map();
    const numList = Array.from(numDoc.getElementsByTagNameNS(DOCX_W_NS, "num"));
    for (const numEl of numList) {
        const numId = getWordAttr(numEl, "numId");
        const absRef = findDirectChild(numEl, "abstractNumId");
        const absId = absRef ? getWordAttr(absRef, "val") : null;
        if (!numId || absId == null) continue;
        if (!numsByAbs.has(absId)) numsByAbs.set(absId, []);
        numsByAbs.get(absId).push({ numEl, numId, absRef });
    }

    const numIdRemap = new Map();
    const numberingRoot = numDoc.documentElement;
    const firstNumEl = numList[0] || null;

    for (const [absId, entries] of numsByAbs.entries()) {
        if (entries.length <= 1) continue;
        const absEl = absMap.get(absId);
        if (!absEl) continue;

        const hasPStyle = absEl.getElementsByTagNameNS(DOCX_W_NS, "pStyle").length > 0;
        const styleEntry = entries.find((e) => styleNumIds.has(e.numId));

        if (hasPStyle || styleEntry) {
            // unify restart aliases of style-linked multilevel lists onto the canonical numId so counters stay continuous
            const canonical = styleEntry || entries[0];
            for (const entry of entries) {
                if (entry === canonical) continue;
                numIdRemap.set(entry.numId, canonical.numId);
                entry.numEl.remove();
                numberingDirty = true;
            }
        } else {
            // clone abstractNum for independent non-style lists so each gets its own CSS counter
            for (let i = 1; i < entries.length; i++) {
                maxAbsId += 1;
                const clonedId = String(maxAbsId);
                const clonedAbs = absEl.cloneNode(true);
                clonedAbs.setAttributeNS(DOCX_W_NS, "w:abstractNumId", clonedId);
                if (firstNumEl && firstNumEl.parentNode === numberingRoot) {
                    numberingRoot.insertBefore(clonedAbs, firstNumEl);
                } else {
                    numberingRoot.appendChild(clonedAbs);
                }
                entries[i].absRef.setAttributeNS(DOCX_W_NS, "w:val", clonedId);
                numberingDirty = true;
            }
        }
    }

    if (numIdRemap.size > 0) {
        const docNumIds = xmlDoc.getElementsByTagNameNS(DOCX_W_NS, "numId");
        for (let i = 0; i < docNumIds.length; i++) {
            const curVal = getWordAttr(docNumIds[i], "val");
            if (curVal && numIdRemap.has(curVal)) {
                docNumIds[i].setAttributeNS(DOCX_W_NS, "w:val", numIdRemap.get(curVal));
            }
        }
    }

    if (numberingDirty) {
        zip.file("word/numbering.xml", new XMLSerializer().serializeToString(numDoc));
    }
}

// drop stray eastAsia-only font hints on non-CJK runs so docx-preview inherits the Latin style font like Word
function stripStrayEastAsiaFonts(xmlDoc) {
    const cjkRe = /[\u3000-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
    const runs = xmlDoc.getElementsByTagNameNS(DOCX_W_NS, "r");
    for (let i = 0; i < runs.length; i++) {
        const rPr = findDirectChild(runs[i], "rPr");
        const rFonts = rPr ? findDirectChild(rPr, "rFonts") : null;
        if (!rFonts || hasLatinFontAttr(rFonts) || !getWordAttr(rFonts, "eastAsia")) continue;
        if (cjkRe.test(runs[i].textContent || "")) continue;
        rFonts.removeAttributeNS(DOCX_W_NS, "eastAsia");
        rFonts.removeAttribute("w:eastAsia");
    }
}

// unwrap cached <w:fldSimple> runs (e.g. STYLEREF/SEQ in captions) because docx-preview drops SimpleField children
function unwrapPreviewSimpleFields(xmlDoc) {
    const fields = Array.from(xmlDoc.getElementsByTagNameNS(DOCX_W_NS, "fldSimple"));
    for (const fld of fields) {
        const instr = (getWordAttr(fld, "instr") || "").toUpperCase();
        if (/\b(PAGE|NUMPAGES)\b/.test(instr)) continue;
        const parent = fld.parentNode;
        if (!parent || !fld.firstChild) continue;
        while (fld.firstChild) {
            parent.insertBefore(fld.firstChild, fld);
        }
        parent.removeChild(fld);
    }
}

// clone originalBlob into a temporary STORE-compressed blob with hidden markers and normalized pagination/fields
async function buildMarkedDocxBlob(sourceBlob) {
    const bytes = await sourceBlob.arrayBuffer();
    const zip = await window.JSZip.loadAsync(bytes);
    const docXmlFile = zip.file("word/document.xml");
    if (!docXmlFile) {
        throw new Error("Missing word/document.xml");
    }

    const xmlText = await docXmlFile.async("string");
    const xmlDoc = new DOMParser().parseFromString(xmlText, "application/xml");
    if (xmlDoc.getElementsByTagName("parsererror").length > 0) {
        throw new Error("Failed to parse word/document.xml");
    }

    const body = xmlDoc.getElementsByTagNameNS(DOCX_W_NS, "body")[0] || xmlDoc.getElementsByTagName("w:body")[0];
    if (!body) {
        throw new Error("Missing w:body in word/document.xml");
    }

    const stylePbbSet = await parseStylePageBreakBefore(zip);
    const syntheticBreakNodes = preparePagination(xmlDoc, body, stylePbbSet);
    await normalizePreviewNumbering(zip, xmlDoc);
    stripStrayEastAsiaFonts(xmlDoc);
    unwrapPreviewSimpleFields(xmlDoc);
    await rewriteHeaderFooterPageFields(zip);

    // match backend python-docx indexing: 1-based direct <w:p> and <w:tbl> children of <w:body>
    let pIdx = 0;
    let tblIdx = 0;
    for (let child = body.firstElementChild; child; child = child.nextElementSibling) {
        if (syntheticBreakNodes.has(child)) continue;
        if (child.localName === "p") {
            pIdx += 1;
            insertHiddenMarkerRun(xmlDoc, child, `⟪FC_P_${pIdx}⟫`);
        } else if (child.localName === "tbl") {
            tblIdx += 1;
            const cellP = findFirstTableCellParagraph(xmlDoc, child);
            if (cellP) {
                insertHiddenMarkerRun(xmlDoc, cellP, `⟪FC_T_${tblIdx}⟫`);
            }
        }
    }

    const serialized = new XMLSerializer().serializeToString(xmlDoc);
    zip.file("word/document.xml", serialized);
    return zip.generateAsync({ type: "blob", compression: "STORE" });
}

// replace docx-preview word-spacing tab stops in TOC/LOT/LOF with viewport-safe flexbox dotted leaders
function normalizeTocEntries(container) {
    const tocParas = container.querySelectorAll(
        'p[class*="toc"], p[class*="mucluc"], p[class*="tableoffigures"], p[class*="banghinh"]'
    );
    tocParas.forEach((p) => {
        if (/\btocheading\b/i.test(p.className)) return;
        const tabSpans = Array.from(p.querySelectorAll(".docx-tab-stop"));
        if (tabSpans.length === 0) return;

        const lastTab = tabSpans[tabSpans.length - 1];
        // keep all tab spans mounted inside <p> so docx-preview's delayed refreshTabStops never hits a null closest("p")
        tabSpans.forEach((ts) => {
            ts.classList.remove("docx-tab-stop");
            if (ts !== lastTab) {
                ts.classList.add("fc-toc-inline-tab");
                ts.textContent = "\u00a0\u00a0";
            }
        });

        const anchor = lastTab.closest("a");
        const host = (anchor && p.contains(anchor)) ? anchor : p;
        let tabChild = lastTab;
        while (tabChild && tabChild.parentNode !== host) {
            tabChild = tabChild.parentNode;
        }
        if (!tabChild) return;

        const titleSpan = document.createElement("span");
        titleSpan.className = "fc-toc-title";
        const pageSpan = document.createElement("span");
        pageSpan.className = "fc-toc-page";

        let seenTab = false;
        Array.from(host.childNodes).forEach((child) => {
            if (child === tabChild) {
                if (tabChild !== lastTab) {
                    let hit = false;
                    Array.from(tabChild.childNodes).forEach((sub) => {
                        if (sub === lastTab || (sub.nodeType === 1 && sub.contains(lastTab))) {
                            hit = true;
                        } else if (!hit) {
                            titleSpan.appendChild(sub);
                        } else {
                            pageSpan.appendChild(sub);
                        }
                    });
                }
                seenTab = true;
                return;
            }
            if (!seenTab) titleSpan.appendChild(child);
            else pageSpan.appendChild(child);
        });

        // only convert to leader row when a trailing page number/label actually exists after the tab
        if (!pageSpan.textContent.trim()) {
            lastTab.classList.add("fc-toc-inline-tab");
            lastTab.textContent = "\u00a0";
            titleSpan.appendChild(lastTab);
            host.replaceChildren(titleSpan);
            return;
        }

        lastTab.className = "fc-toc-leader";
        lastTab.setAttribute("aria-hidden", "true");
        // keep one text child so docx-preview's delayed Range.setStart(span, 1) never throws IndexSizeError
        lastTab.textContent = " ";

        const row = document.createElement("span");
        row.className = "fc-toc-row";
        row.append(titleSpan, lastTab, pageSpan);
        host.replaceChildren(row);
        p.classList.add("fc-toc-p");
    });
}

// prevent 2-column cover textbox lines from wrapping or justifying when web fonts slightly exceed Word tab widths
function normalizeTextboxTabs(container) {
    container.querySelectorAll("svg foreignObject p").forEach((p) => {
        const tabSpans = Array.from(p.querySelectorAll(".docx-tab-stop"));
        if (tabSpans.length !== 1) return;

        const tab = tabSpans[0];
        let tabChild = tab;
        while (tabChild && tabChild.parentNode !== p) {
            tabChild = tabChild.parentNode;
        }
        if (!tabChild) return;

        const leftSpan = document.createElement("span");
        leftSpan.className = "fc-tb-left";
        const rightSpan = document.createElement("span");
        rightSpan.className = "fc-tb-right";

        let seenTab = false;
        Array.from(p.childNodes).forEach((child) => {
            if (child === tabChild) {
                if (tabChild !== tab) {
                    const leftClone = tabChild.cloneNode(false);
                    const rightClone = tabChild.cloneNode(false);
                    let hit = false;
                    Array.from(tabChild.childNodes).forEach((sub) => {
                        if (sub === tab || (sub.nodeType === 1 && sub.contains(tab))) {
                            hit = true;
                        } else if (!hit) {
                            leftClone.appendChild(sub);
                        } else {
                            rightClone.appendChild(sub);
                        }
                    });
                    if (leftClone.childNodes.length > 0) leftSpan.appendChild(leftClone);
                    if (rightClone.childNodes.length > 0) rightSpan.appendChild(rightClone);
                }
                seenTab = true;
                return;
            }
            if (!seenTab) leftSpan.appendChild(child);
            else rightSpan.appendChild(child);
        });

        if (!rightSpan.textContent.trim()) return;

        tab.className = "fc-tb-spacer";
        tab.setAttribute("aria-hidden", "true");
        tab.textContent = " ";

        const row = document.createElement("span");
        row.className = "fc-tb-row";
        row.append(leftSpan, tab, rightSpan);
        p.replaceChildren(row);
        p.classList.add("fc-tb-p");
    });
}

// drop phantom empty pages and strip dynamic PAGE/NUMPAGES fields so preview never shows misleading estimated page numbers
function stripPreviewPageNumbers(container) {
    Array.from(container.querySelectorAll("section.docx")).forEach((sec) => {
        const article = sec.querySelector("article");
        if (article && article.children.length === 0) {
            sec.remove();
            return;
        }

        sec.querySelectorAll("header, footer").forEach((hf) => {
            const tokenNodes = [];
            const walker = document.createTreeWalker(hf, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode())) {
                if (node.nodeValue && (node.nodeValue.includes("⟪FC_PGNUM⟫") || node.nodeValue.includes("⟪FC_NUMPAGES⟫"))) {
                    tokenNodes.push(node);
                }
            }
            if (tokenNodes.length === 0) return;

            const touchedParas = new Set();
            tokenNodes.forEach((tNode) => {
                const p = tNode.parentElement && tNode.parentElement.closest("p");
                if (p && hf.contains(p)) touchedParas.add(p);
                tNode.nodeValue = tNode.nodeValue.replace(DOCX_PAGE_TOKEN_RE, "");
            });

            // remove footer/header paragraphs that only held page-number labels (e.g. "Trang /", "Page of")
            touchedParas.forEach((p) => {
                const leftover = (p.textContent || "").replace(/\b(trang|page|of)\b/gi, "").replace(/[\s/|\-–—·.,:()]+/g, "");
                if (!leftover) p.remove();
            });

            if (!(hf.textContent || "").trim() && !hf.querySelector("img, svg, table")) {
                hf.remove();
            }
        });
    });
}

// expand padding-inline-start past negative hanging indent so border-left never slices numbering or bullets
function applyParagraphHighlightLayout(pEl, badgeWrap) {
    const cs = window.getComputedStyle(pEl);
    const origMargin = parseFloat(cs.marginLeft) || 0;
    const origPad = parseFloat(cs.paddingLeft) || 0;
    const origIndent = parseFloat(cs.textIndent) || 0;
    const hang = origIndent < 0 ? Math.abs(origIndent) : 0;
    const padBase = 10;
    const extraPad = hang + padBase;
    const inCell = Boolean(pEl.closest("td, th"));
    const secEl = pEl.closest("section.docx");
    const secPadLeft = secEl ? (parseFloat(window.getComputedStyle(secEl).paddingLeft) || 0) : 0;
    const minMargin = inCell ? 0 : Math.min(0, -(secPadLeft - 6));
    const newMargin = Math.max(minMargin, origMargin - extraPad);
    const newPad = origPad + extraPad;

    pEl.style.setProperty("margin-inline-start", `${newMargin}px`, "important");
    pEl.style.setProperty("padding-inline-start", `${newPad}px`, "important");
    if (badgeWrap && hang > 0) {
        badgeWrap.style.setProperty("margin-inline-start", `${-hang}px`, "important");
    }
}

// ensure each rendered page is tall enough to wrap absolute or wrapNone cover frames without vertical clipping
function ensureSectionHeightsCoverPositioned(container) {
    container.querySelectorAll("section.docx").forEach((sec) => {
        const secRect = sec.getBoundingClientRect();
        if (!secRect.height) return;
        const padBottom = parseFloat(window.getComputedStyle(sec).paddingBottom) || 0;
        let maxBottom = secRect.bottom;
        sec.querySelectorAll('[style*="position"]').forEach((el) => {
            const pos = el.style.position;
            if (pos !== "absolute" && pos !== "relative") return;
            const rect = el.getBoundingClientRect();
            if (rect.height > 0 && rect.bottom > maxBottom) {
                maxBottom = rect.bottom;
            }
            if (pos === "relative" && rect.height === 0 && el.firstElementChild) {
                const childRect = el.firstElementChild.getBoundingClientRect();
                if (childRect.bottom > maxBottom) {
                    maxBottom = childRect.bottom;
                }
            }
        });
        const needed = Math.ceil(maxBottom - secRect.top + padBottom);
        if (needed > secRect.height) {
            sec.style.minHeight = `${needed}px`;
        }
    });
}

// bind DOM ids/highlights from hidden markers and strip every marker text node from UI
function mapMarkersAndApplyIssues(container, paraIssueMap, tableIssueMap, isEn) {
    const markerNodes = [];
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
        if (node.nodeValue && node.nodeValue.includes("⟪FC_")) {
            markerNodes.push(node);
        }
    }

    const mappedParas = new Map();
    const mappedTables = new Map();

    markerNodes.forEach((textNode) => {
        const raw = textNode.nodeValue || "";
        const parentEl = textNode.parentElement;
        DOCX_MARKER_RE.lastIndex = 0;
        let match;
        while ((match = DOCX_MARKER_RE.exec(raw)) !== null) {
            const kind = match[1];
            const idx = parseInt(match[2], 10);
            if (kind === "P") {
                const pEl = parentEl ? parentEl.closest("p") : null;
                if (pEl && container.contains(pEl) && !mappedParas.has(idx)) {
                    mappedParas.set(idx, pEl);
                }
            } else if (kind === "T") {
                const tblEl = parentEl ? parentEl.closest("table") : null;
                if (tblEl && container.contains(tblEl) && !mappedTables.has(idx)) {
                    mappedTables.set(idx, tblEl);
                }
            }
        }

        const cleaned = raw.replace(DOCX_MARKER_RE, "");
        if (cleaned) {
            textNode.nodeValue = cleaned;
        } else {
            textNode.remove();
            if (parentEl && parentEl !== container && parentEl.tagName === "SPAN" && parentEl.childNodes.length === 0 && !parentEl.id) {
                parentEl.remove();
            }
        }
    });

    mappedParas.forEach((pEl, pIdx) => {
        pEl.id = `doc-elem-p-${pIdx}`;
        pEl.dataset.paraIdx = String(pIdx);
        const pIssues = paraIssueMap[pIdx] || [];
        if (pIssues.length === 0) return;

        const hasError = pIssues.some((i) => i.severity === "ERROR");
        const badgeWrap = document.createElement("span");
        badgeWrap.className = "doc-issue-badges";
        badgeWrap.innerHTML = buildIssueBadgesHtml(pIssues, isEn);

        applyParagraphHighlightLayout(pEl, badgeWrap);
        pEl.classList.add(hasError ? "doc-has-error" : "doc-has-warning");
        pEl.appendChild(badgeWrap);
    });

    mappedTables.forEach((tblEl, tblIdx) => {
        tblEl.id = `doc-elem-tbl-${tblIdx}`;
        tblEl.dataset.tableIdx = String(tblIdx);
        const tIssues = tableIssueMap[tblIdx] || [];
        if (tIssues.length === 0) return;

        const hasError = tIssues.some((i) => i.severity === "ERROR");
        tblEl.classList.add(hasError ? "doc-has-error" : "doc-has-warning");

        const badgeWrap = document.createElement("div");
        badgeWrap.className = "doc-issue-badges";
        badgeWrap.innerHTML = buildIssueBadgesHtml(tIssues, isEn);
        tblEl.insertAdjacentElement("afterend", badgeWrap);
    });
}

function renderFallbackDocumentPreview(previewContainer, report, paraIssueMap, tableIssueMap, isEn) {
    previewContainer.className = "document-a4-sheet space-y-3.5";
    previewContainer.innerHTML = "";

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
            secDiv.className = "my-5 py-1.5 px-3 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-between text-[11px] font-semibold text-slate-600";
            const isCover = Boolean(item.is_cover);
            secDiv.innerHTML = `
                <div class="flex items-center gap-2">
                    <span class="px-1.5 py-0.5 rounded bg-slate-200 text-[10px] font-bold text-slate-700">SECTION ${currSec}</span>
                    <span>${isCover ? (isEn ? "Cover Page (Protected)" : "Trang bìa (Được bảo vệ)") : (isEn ? `Section ${currSec}` : `Phần ${currSec}`)}</span>
                </div>
                <span class="text-[10px] text-slate-500">${isCover ? (isEn ? "Protected cover" : "Bỏ qua kiểm tra") : (isEn ? "Document Body" : "Nội dung văn bản")}</span>
            `;
            previewContainer.appendChild(secDiv);
        }

        if (item.element_type === "table") {
            const tblWrap = document.createElement("div");
            tblWrap.id = `doc-elem-tbl-${item.table_index}`;
            tblWrap.className = "my-4 transition-all";

            const tIssues = tableIssueMap[item.table_index] || [];
            const hasTableErr = tIssues.some((i) => i.severity === "ERROR");
            const borderAccent = tIssues.length > 0 ? (hasTableErr ? "doc-has-error" : "doc-has-warning") : "";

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
            if (tIssues.length > 0) {
                tableHtml += `<div class="doc-issue-badges">${buildIssueBadgesHtml(tIssues, isEn)}</div>`;
            }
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
                typographyStyle = `font-bold text-sm sm:text-base text-slate-950 uppercase tracking-wide mt-6 mb-2.5 pb-1 border-b border-slate-300 ${h1Align}`;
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
        } else if (item.is_toc_or_figure_list) {
            typographyStyle = "text-xs sm:text-sm text-slate-800 my-1 font-normal text-left";
        }

        if (item.is_cover) {
            pElem.classList.add("opacity-80");
        }

        pElem.className = `${borderClass} ${typographyStyle} transition-all relative group`;

        let contentHtml = "";
        if (item.is_toc_or_figure_list && item.text.includes("\t")) {
            const parts = item.text.split("\t");
            const leftPart = parts[0].trim();
            const rightPart = parts.slice(1).join(" ").trim();
            contentHtml = `
                <div class="flex items-baseline justify-between w-full gap-2">
                    <span class="shrink-0 max-w-[80%]">${escapeHtml(leftPart)}</span>
                    <span class="flex-1 border-b border-dotted border-slate-300 min-w-[20px] mb-1"></span>
                    <span class="shrink-0 font-medium text-slate-600 text-right">${escapeHtml(rightPart)}</span>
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
            ${pIssues.length > 0 ? `<div class="doc-issue-badges">${buildIssueBadgesHtml(pIssues, isEn)}</div>` : ""}
        `;

        previewContainer.appendChild(pElem);
    });
}

async function renderDocumentPreview(report, checkFormat = true) {
    const epoch = ++previewRenderEpoch;
    const previewContainer = document.getElementById("documentPreviewContent");
    const marginDiagContainer = document.getElementById("previewMarginDiagnostic");
    if (!previewContainer || !marginDiagContainer) return;

    revokePreviewBlobUrls(previewContainer);
    previewContainer.innerHTML = "";
    marginDiagContainer.innerHTML = "";

    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    // show margin banner only when format inspection ran
    if (!checkFormat) {
        marginDiagContainer.classList.add("hidden");
    } else {
        marginDiagContainer.classList.remove("hidden");
        const activePresetId = (currentInspection && currentInspection.presetId)
            || (window.presetStore && window.presetStore.getActivePresetId())
            || "ctu_cict";
        const customPreset = window.presetStore ? window.presetStore.getCustomPreset(activePresetId) : null;
        const serverPreset = (typeof serverPresets !== "undefined" && Array.isArray(serverPresets))
            ? serverPresets.find((p) => p.id === activePresetId)
            : null;
        const activeMargin = (customPreset && customPreset.page_margin)
            || (serverPreset && serverPreset.page_margin)
            || { left_cm: 3.5, top_cm: 2.5, right_cm: 2.0, bottom_cm: 2.5 };
        const paperSize = ((customPreset && customPreset.paper_size)
            || (serverPreset && serverPreset.paper_size)
            || "A4").toUpperCase();
        const marginSpecSummary = isEn
            ? `Left ${escapeHtml(activeMargin.left_cm)}cm, Top ${escapeHtml(activeMargin.top_cm)}cm, Right ${escapeHtml(activeMargin.right_cm)}cm, Bottom ${escapeHtml(activeMargin.bottom_cm)}cm`
            : `Trái ${escapeHtml(activeMargin.left_cm)}cm, Trên ${escapeHtml(activeMargin.top_cm)}cm, Phải ${escapeHtml(activeMargin.right_cm)}cm, Dưới ${escapeHtml(activeMargin.bottom_cm)}cm`;

        const marginIssues = (report.issues || []).filter((i) => i.category === "PAGE_MARGIN");
        const MARGIN_SIDE_NAMES = {
            vi: { LEFT: "Lề trái", TOP: "Lề trên", RIGHT: "Lề phải", BOTTOM: "Lề dưới" },
            en: { LEFT: "Left margin", TOP: "Top margin", RIGHT: "Right margin", BOTTOM: "Bottom margin" }
        };
        const sideMap = isEn ? MARGIN_SIDE_NAMES.en : MARGIN_SIDE_NAMES.vi;

        if (marginIssues.length > 0) {
            const secGroups = {};
            marginIssues.forEach((m) => {
                const sIdx = (m.location && m.location.section_index) || 1;
                if (!secGroups[sIdx]) secGroups[sIdx] = [];
                secGroups[sIdx].push(m);
            });

            const sectionsHtml = Object.keys(secGroups).map((sIdx) => {
                const rowsHtml = secGroups[sIdx].map((m) => {
                    let label;
                    if (m.code === "PAGE_SIZE_INVALID") {
                        label = isEn ? "Paper size" : "Khổ giấy";
                    } else if (m.code === "PAGE_ORIENTATION_INVALID") {
                        label = isEn ? "Orientation" : "Hướng giấy";
                    } else if (m.code === "PAGE_NUMBER_ON_COVER") {
                        label = isEn ? "Cover page number" : "Số trang ở bìa";
                    } else if (m.code === "PAGE_NUMBER_MISSING") {
                        label = isEn ? "Page numbering" : "Đánh số trang";
                    } else if (m.code === "PAGE_NUMBER_FORMAT_INVALID") {
                        label = isEn ? "Page number format" : "Định dạng số trang";
                    } else if (m.code === "PAGE_NUMBER_FRONT_MATTER_FORMAT_INVALID") {
                        label = isEn ? "Front-matter page numbers" : "Số trang trước Chương 1";
                    } else if (m.code === "PAGE_NUMBER_START_INVALID") {
                        label = isEn ? "Chapter 1 start page" : "Số trang bắt đầu Chương 1";
                    } else if (m.code === "PAGE_NUMBER_SECTION_SPLIT_MISSING") {
                        label = isEn ? "Section break before Ch. 1" : "Tách Section trước Chương 1";
                    } else {
                        const rawSide = m.code.replace("MARGIN_", "").replace("_INVALID", "");
                        label = sideMap[rawSide] || rawSide;
                    }
                    const reqPrefix = (
                        m.code === "PAGE_SIZE_INVALID"
                        || m.code === "PAGE_ORIENTATION_INVALID"
                        || m.code.startsWith("PAGE_NUMBER_")
                    )
                        ? (isEn ? "Standard:" : "Chuẩn:")
                        : (isEn ? "Req:" : "Chuẩn:");
                    return `<li><span class="font-medium text-heading">${escapeHtml(label)}:</span> <span class="margin-actual-val font-semibold text-danger">${escapeHtml(m.actual)}</span> <span class="text-muted">(${reqPrefix} ${escapeHtml(m.expected)})</span></li>`;
                }).join("");

                return `
                    <div class="space-y-0.5">
                        <div class="font-semibold text-heading text-[11px]">${isEn ? "Section" : "Phần"} ${sIdx}:</div>
                        <ul class="space-y-0.5 pl-3">${rowsHtml}</ul>
                    </div>
                `;
            }).join("");

            const hasPageError = marginIssues.some((m) => m.severity === "ERROR");
            const diagBadgeCls = hasPageError ? "badge-soft-error" : "badge-soft-warning";
            marginDiagContainer.innerHTML = `
                <div class="w-full space-y-2">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="px-2 py-0.5 rounded text-[10px] font-bold ${diagBadgeCls} shrink-0">${isEn ? "Page & Margin Issues" : "Cần chỉnh lề & trang"}</span>
                        <span class="text-[11px] text-subtle">${isEn ? "Standard:" : "Chuẩn:"} ${escapeHtml(paperSize)} • ${marginSpecSummary}</span>
                    </div>
                    <div class="space-y-1.5 text-xs text-body">${sectionsHtml}</div>
                </div>
            `;
            marginDiagContainer.className = "margin-diag-bar max-w-[820px] mx-auto mb-3 px-3 py-2 rounded text-[11px] flex items-center justify-between";
        } else {
            marginDiagContainer.innerHTML = `
                <div class="flex items-center gap-2">
                    <span class="px-2 py-0.5 rounded text-[10px] font-bold badge-soft-success shrink-0">${isEn ? "Valid" : "Hợp lệ"}</span>
                    <span class="text-body text-xs font-medium">${isEn ? "Margins:" : "Căn lề:"} ${marginSpecSummary}</span>
                </div>
                <span class="text-[11px] text-subtle hidden md:inline shrink-0">${isEn ? `Standard ${escapeHtml(paperSize)} Page` : `Trang chuẩn ${escapeHtml(paperSize)}`}</span>
            `;
            marginDiagContainer.className = "margin-diag-bar is-valid max-w-[820px] mx-auto mb-3 px-3 py-1.5 rounded text-[11px] flex items-center justify-between";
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

    const sourceBlob = currentInspection && currentInspection.originalBlob;
    const canUseDocxPreview = Boolean(sourceBlob && window.JSZip && window.docx && typeof window.docx.renderAsync === "function");

    if (!canUseDocxPreview) {
        renderFallbackDocumentPreview(previewContainer, report, paraIssueMap, tableIssueMap, isEn);
        return;
    }

    previewContainer.className = "docx-preview-host";
    const loadingText = window.i18n
        ? window.i18n.t("previewRenderingDocx", isEn ? "Rendering document preview..." : "Đang dựng bản xem trước văn bản...")
        : (isEn ? "Rendering document preview..." : "Đang dựng bản xem trước văn bản...");
    previewContainer.innerHTML = `<div class="card rounded-lg text-center py-16 text-xs text-muted">${escapeHtml(loadingText)}</div>`;

    let staging = null;
    try {
        const markedBlob = await buildMarkedDocxBlob(sourceBlob);
        if (epoch !== previewRenderEpoch) return;

        // render into a hidden in-DOM staging container matching mounted width so tab-stop & VML measurements match
        const stagingHost = previewContainer.parentElement || document.body;
        staging = document.createElement("div");
        staging.className = "docx-preview-host docx-preview-staging";
        const targetWidth = previewContainer.clientWidth;
        if (targetWidth > 0) {
            staging.style.width = `${targetWidth}px`;
        }
        stagingHost.appendChild(staging);

        await window.docx.renderAsync(markedBlob, staging, null, {
            className: "docx",
            inWrapper: true,
            ignoreWidth: false,
            ignoreHeight: false,
            breakPages: true,
            ignoreLastRenderedPageBreak: false,
            experimental: true,
            renderHeaders: true,
            renderFooters: true,
            renderFootnotes: true,
            renderEndnotes: true,
            useBase64URL: false
        });
        if (epoch !== previewRenderEpoch) {
            revokePreviewBlobUrls(staging);
            staging.remove();
            return;
        }

        // normalize TOC leaders, cover textbox tabs, strip estimated page numbers, then strip all hidden markers
        normalizeTocEntries(staging);
        normalizeTextboxTabs(staging);
        stripPreviewPageNumbers(staging);
        mapMarkersAndApplyIssues(staging, paraIssueMap, tableIssueMap, isEn);
        previewContainer.replaceChildren(...staging.childNodes);
        staging.remove();
        staging = null;
        ensureSectionHeightsCoverPositioned(previewContainer);
    } catch (err) {
        if (staging) {
            revokePreviewBlobUrls(staging);
            staging.remove();
            staging = null;
        }
        if (epoch !== previewRenderEpoch) return;
        console.warn("docx-preview failed, falling back to structured preview:", err);
        revokePreviewBlobUrls(previewContainer);
        renderFallbackDocumentPreview(previewContainer, report, paraIssueMap, tableIssueMap, isEn);
    }
}

function renderIssuesList(issues) {
    const container = document.getElementById("issuesListContainer");
    container.innerHTML = "";

    // margin issues live in the left preview diagnostic bar
    const nonMarginIssues = (issues || []).filter((i) => i.category !== "PAGE_MARGIN");
    const effectiveFilter = activeCategoryFilter === "PAGE_MARGIN" ? "ALL" : activeCategoryFilter;
    const categoryFiltered = effectiveFilter === "ALL"
        ? nonMarginIssues
        : nonMarginIssues.filter((i) => i.category === effectiveFilter);

    const sevFilter = (typeof activeSeverityFilter !== "undefined" && (activeSeverityFilter === "ERROR" || activeSeverityFilter === "WARNING"))
        ? activeSeverityFilter
        : "ALL";
    const allCount = categoryFiltered.length;
    const errCount = categoryFiltered.filter((i) => i.severity === "ERROR").length;
    const warnCount = categoryFiltered.filter((i) => i.severity === "WARNING").length;

    const sevCountAllEl = document.getElementById("sevCountAll");
    const sevCountErrEl = document.getElementById("sevCountError");
    const sevCountWarnEl = document.getElementById("sevCountWarning");
    if (sevCountAllEl) sevCountAllEl.textContent = String(allCount);
    if (sevCountErrEl) sevCountErrEl.textContent = String(errCount);
    if (sevCountWarnEl) sevCountWarnEl.textContent = String(warnCount);
    document.querySelectorAll(".severity-filter-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.severity === sevFilter);
    });

    const filtered = sevFilter === "ALL"
        ? categoryFiltered
        : categoryFiltered.filter((i) => i.severity === sevFilter);

    const isEn = window.i18n && window.i18n.getLanguage() === "en";
    const allMarginIssues = (issues || []).filter((i) => i.category === "PAGE_MARGIN");
    const marginCount = sevFilter === "ALL"
        ? allMarginIssues.length
        : allMarginIssues.filter((i) => i.severity === sevFilter).length;
    const countLabel = document.getElementById("filteredCountLabel");
    if (countLabel) {
        const suffix = window.i18n ? window.i18n.t("issuesSuffix") : (isEn ? "issues" : "vấn đề");
        if (effectiveFilter === "ALL" && marginCount > 0) {
            const hasPageNumIssue = allMarginIssues.some((m) => m.code && m.code.startsWith("PAGE_NUMBER_"));
            const marginNote = hasPageNumIssue
                ? (isEn
                    ? `(+${marginCount} ${marginCount === 1 ? "margin & page issue" : "margin & page issues"})`
                    : `(+${marginCount} lỗi lề & trang)`)
                : (isEn
                    ? `(+${marginCount} ${marginCount === 1 ? "margin issue" : "margin issues"})`
                    : `(+${marginCount} lỗi lề)`);
            countLabel.innerHTML = `${filtered.length} ${escapeHtml(suffix)} <button type="button" class="text-link hover:underline font-medium cursor-pointer" data-jump-margin-diag="1" title="${escapeHtml(isEn ? "View margin & page numbering diagnostics above preview" : "Xem chi tiết lỗi lề & số trang ở khung trên bản xem trước")}">${escapeHtml(marginNote)}</button>`;
            const jumpBtn = countLabel.querySelector("[data-jump-margin-diag]");
            if (jumpBtn) {
                jumpBtn.addEventListener("click", () => jumpToIssueLocation({ category: "PAGE_MARGIN" }));
            }
        } else {
            countLabel.textContent = `${filtered.length} ${suffix}`;
        }
    }

    // toggle citation source verification bar only when CITATION tab is active and a bibliography exists
    const verifyPanel = document.getElementById("citationVerifyPanel");
    if (verifyPanel) {
        const hasBibHeading = Boolean(
            currentInspection
            && currentInspection.report
            && currentInspection.report.structure
            && currentInspection.report.structure.bibliography_heading_found
        );
        const showCit = effectiveFilter === "CITATION"
            && currentInspection
            && currentInspection.checkCitation !== false
            && hasBibHeading;
        verifyPanel.classList.toggle("hidden", !showCit);
        if (showCit) {
            renderCitationVerifyResults(citationVerificationCache);
        }
    }

    if (filtered.length === 0) {
        let emptyKey = "noIssuesInCategory";
        let emptyFallback = isEn ? "No issues detected in this category." : "Không phát hiện vấn đề nào trong danh mục này.";
        if (sevFilter === "ERROR") {
            emptyKey = "noErrorsInCategory";
            emptyFallback = isEn ? "No errors in this category." : "Không có lỗi nghiêm trọng nào trong danh mục này.";
        } else if (sevFilter === "WARNING") {
            emptyKey = "noWarningsInCategory";
            emptyFallback = isEn ? "No warnings in this category." : "Không có cảnh báo nào trong danh mục này.";
        }
        const emptyText = window.i18n ? window.i18n.t(emptyKey, emptyFallback) : emptyFallback;
        container.innerHTML = `
            <div class="text-center py-16 text-slate-400 dark:text-slate-500 text-xs">
                <p data-i18n="${emptyKey}">${escapeHtml(emptyText)}</p>
            </div>
        `;
        return;
    }

    filtered.forEach((issue) => {
        const card = document.createElement("div");
        const isError = issue.severity === "ERROR";
        card.className = `issue-card ${isError ? "issue-error" : "issue-warning"}`;
        card.setAttribute("role", "button");
        card.tabIndex = 0;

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

        const reviewBadge = issue.requires_confirmation
            ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-zinc-200/80 text-zinc-700 dark:bg-[#27272A] dark:text-[#D4D4D8]">${window.i18n ? window.i18n.t("issueNeedsReviewBadge") : (isEn ? "Inferred • Needs Review" : "Suy đoán • Cần kiểm tra")}</span>`
            : "";

        const rawActualCodes = new Set(["HEADING_CASE_INVALID", "HEADING_UNNUMBERED_SECTION_HAS_PREFIX", "TYPOGRAPHY_FONT_INVALID", "HEADING_FONT_INVALID"]);
        const localize = (txt) => (window.i18n ? window.i18n.localizeWordTerms(txt) : txt);
        const msgText = localize(issue.message);
        const expectedText = localize(String(issue.expected));
        const actualText = rawActualCodes.has(issue.code) ? String(issue.actual) : localize(String(issue.actual));
        const suggestionText = issue.suggestion ? localize(issue.suggestion) : "";

        card.innerHTML = `
            <div class="flex items-center justify-between mb-1.5 gap-2">
                <div class="flex items-center gap-1.5 min-w-0 flex-wrap">
                    <span class="issue-badge inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-bold ${tagClass} truncate">
                        <span class="w-1.5 h-1.5 rounded-full ${dotColor}"></span>
                        ${escapeHtml(severityLabel)} • ${escapeHtml(catName)}
                    </span>
                    ${reviewBadge}
                </div>
                ${locText ? `<span class="issue-loc-text text-slate-400 dark:text-[#71717A] text-[11px] font-mono shrink-0">${escapeHtml(locText)}</span>` : ""}
            </div>
            <p class="issue-title font-medium text-xs text-slate-800 dark:text-[#F4F4F5] mb-1 leading-snug">${escapeHtml(msgText)}</p>
            ${
                issue.location && issue.location.snippet
                    ? `<div class="issue-snippet-box bg-slate-50 dark:bg-[#1C1C21] p-2 rounded border border-slate-200 dark:border-[#27272A] font-mono text-[11px] text-slate-600 dark:text-[#A1A1AA] mb-2 truncate">
                        "${escapeHtml(issue.location.snippet)}"
                    </div>`
                    : ""
            }
            <div class="grid grid-cols-2 gap-2 text-[11px] text-slate-500 dark:text-slate-400 mb-1.5">
                <div><span class="issue-param-label text-slate-400 dark:text-[#71717A]">${expectedLabel}</span> <span class="issue-param-expected font-semibold text-slate-700 dark:text-[#D4D4D8]">${escapeHtml(expectedText)}</span></div>
                <div><span class="issue-param-label text-slate-400 dark:text-[#71717A]">${actualLabel}</span> <span class="issue-param-actual font-semibold text-rose-600 dark:text-[#FCA5A5]">${escapeHtml(actualText)}</span></div>
            </div>
            ${
                suggestionText
                    ? `<div class="issue-suggestion-box text-slate-500 dark:text-[#A1A1AA] dark:bg-[#1C1C21] italic text-[11px] leading-snug break-words pt-1.5 px-2 py-1 rounded border-t border-slate-100 dark:border-[#27272A]">
                        ${escapeHtml(suggestionText)}
                    </div>`
                    : ""
            }
        `;

        const activateIssueCard = () => {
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
        };

        card.addEventListener("click", activateIssueCard);
        card.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                activateIssueCard();
            }
        });

        container.appendChild(card);
    });
}

// scroll preview container to target element without scrolling outer viewport
function jumpToIssueLocation(issue) {
    if (window.switchToPreviewTab && window.innerWidth < DUAL_PANE_MIN_WIDTH) {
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

        const previewRoot = document.getElementById("documentPreviewContent");
        if (previewRoot) {
            previewRoot.querySelectorAll(".doc-target-highlight").forEach((el) => {
                el.classList.remove("doc-target-highlight");
            });
        }
        const marginDiag = document.getElementById("previewMarginDiagnostic");
        if (marginDiag) {
            marginDiag.classList.remove("doc-target-highlight");
        }

        targetElem.classList.remove("doc-target-highlight");
        void targetElem.offsetWidth;
        targetElem.classList.add("doc-target-highlight");
        const onHighlightEnd = (ev) => {
            if (ev.target !== targetElem) return;
            targetElem.classList.remove("doc-target-highlight");
            targetElem.removeEventListener("animationend", onHighlightEnd);
        };
        targetElem.addEventListener("animationend", onHighlightEnd);
    }
}

async function runCitationVerification({ auto = false } = {}) {
    if (!currentInspection || !currentInspection.originalBlob || !window.apiService) return;
    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    // reuse in-memory cache on auto-run (e.g. switching presets on the same file)
    if (auto && citationVerificationCache) {
        mergeCitationVerificationIssues(currentInspection.report, citationVerificationCache);
        if (typeof updateSummaryCountStyles === "function") {
            updateSummaryCountStyles(
                currentInspection.report.total_errors,
                currentInspection.report.total_warnings,
                currentInspection.report.issues || []
            );
        }
        renderIssuesList(currentInspection.report.issues || []);
        return;
    }

    cancelPendingCitationVerification();
    const epoch = citationVerifyEpoch;
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    citationVerifyAbortController = controller;
    citationVerifyInFlight = true;

    const btn = document.getElementById("btnVerifyCitations");
    const resultsBox = document.getElementById("citationVerifyResults");
    if (btn) btn.disabled = true;
    if (resultsBox) {
        resultsBox.classList.remove("hidden");
        resultsBox.innerHTML = `<div class="text-[11px] text-slate-500 dark:text-[#A1A1AA] py-2">${window.i18n ? window.i18n.t("verifyCitationsLoading") : (isEn ? "Verifying citation sources..." : "Đang đối chiếu nguồn trích dẫn...")}</div>`;
    }

    const targetId = currentInspection.id;
    const targetBlob = currentInspection.originalBlob;
    const targetFileName = currentInspection.fileName || "document.docx";

    try {
        const verifyReport = await window.apiService.verifyDocumentCitations(
            targetBlob,
            targetFileName,
            controller ? controller.signal : null
        );
        if (epoch !== citationVerifyEpoch) return;

        citationVerifyInFlight = false;
        citationVerifyAbortController = null;
        citationVerificationCache = verifyReport;
        currentInspection.citationVerification = verifyReport;

        if (currentInspection.report) {
            mergeCitationVerificationIssues(currentInspection.report, verifyReport);
            if (typeof updateSummaryCountStyles === "function") {
                updateSummaryCountStyles(
                    currentInspection.report.total_errors,
                    currentInspection.report.total_warnings,
                    currentInspection.report.issues || []
                );
            }
        }

        if (window.inspectionDB && targetId && typeof window.inspectionDB.updateCitationVerification === "function") {
            try {
                await window.inspectionDB.updateCitationVerification(targetId, verifyReport, currentInspection.report);
            } catch (dbErr) {
                console.warn("Failed to cache citation verification in IndexedDB:", dbErr);
            }
        }

        if (epoch !== citationVerifyEpoch) return;
        renderIssuesList((currentInspection.report && currentInspection.report.issues) || []);
        renderCitationVerifyResults(verifyReport);
    } catch (err) {
        if ((err && err.name === "AbortError") || epoch !== citationVerifyEpoch) return;
        citationVerifyInFlight = false;
        citationVerifyAbortController = null;
        if (resultsBox) {
            const prefix = window.i18n ? window.i18n.t("verifyCitationsError") : (isEn ? "Verification failed: " : "Lỗi xác thực: ");
            resultsBox.classList.remove("hidden");
            resultsBox.innerHTML = `<div class="text-[11px] text-rose-600 dark:text-[#F87171] py-1">${escapeHtml(prefix + (err.message || err))}</div>`;
        }
        if (btn) {
            btn.classList.remove("hidden");
            btn.textContent = window.i18n ? window.i18n.t("btnRetryCitations") : (isEn ? "Retry Verification" : "Thử lại xác thực");
        }
    } finally {
        if (epoch === citationVerifyEpoch && btn) {
            btn.disabled = false;
        }
    }
}

async function handleVerifyCitations() {
    return runCitationVerification({ auto: false });
}

function renderCitationVerifyResults(report) {
    const resultsBox = document.getElementById("citationVerifyResults");
    const btn = document.getElementById("btnVerifyCitations");
    if (!resultsBox) return;

    const isEn = window.i18n && window.i18n.getLanguage() === "en";

    if (citationVerifyInFlight) {
        if (btn) {
            btn.classList.remove("hidden");
            btn.disabled = true;
        }
        resultsBox.classList.remove("hidden");
        resultsBox.innerHTML = `<div class="text-[11px] text-slate-500 dark:text-[#A1A1AA] py-2">${window.i18n ? window.i18n.t("verifyCitationsLoading") : (isEn ? "Verifying citation sources..." : "Đang đối chiếu nguồn trích dẫn...")}</div>`;
        return;
    }

    if (!report) {
        if (btn) {
            btn.classList.remove("hidden");
            btn.disabled = false;
            btn.textContent = window.i18n ? window.i18n.t("btnVerifyCitations") : (isEn ? "Verify Citation Sources (Crossref / OpenAlex)" : "Xác thực nguồn trích dẫn (Crossref / OpenAlex)");
        }
        resultsBox.classList.add("hidden");
        resultsBox.innerHTML = "";
        return;
    }

    const errCount = typeof report.error_count === "number"
        ? report.error_count
        : (report.items || []).filter((i) => i.status === "ERROR").length;

    // hide trigger button once verification succeeded with no lookup errors; show retry only when errors occurred
    if (btn) {
        btn.disabled = false;
        if (errCount > 0) {
            btn.classList.remove("hidden");
            btn.textContent = window.i18n ? window.i18n.t("btnRetryCitations") : (isEn ? "Retry Verification" : "Thử lại xác thực");
        } else {
            btn.classList.add("hidden");
        }
    }

    resultsBox.classList.remove("hidden");

    if (!report.items || report.items.length === 0) {
        resultsBox.innerHTML = `<div class="text-[11px] text-slate-500 dark:text-[#A1A1AA] py-1">${window.i18n ? window.i18n.t("verifyCitationsEmpty") : (isEn ? "No bibliography entries found." : "Không tìm thấy tài liệu tham khảo.")}</div>`;
        return;
    }

    const statusBadgeMap = {
        VERIFIED: { cls: "badge-soft-success", label: window.i18n ? window.i18n.t("verifyStatusVerified") : "Verified" },
        SUSPICIOUS: { cls: "badge-soft-warning", label: window.i18n ? window.i18n.t("verifyStatusSuspicious") : "Suspicious" },
        NOT_FOUND: { cls: "badge-soft-error", label: window.i18n ? window.i18n.t("verifyStatusNotFound") : "Not Found" },
        LOCAL_OR_UNINDEXED: { cls: "badge-soft-info", label: window.i18n ? window.i18n.t("verifyStatusLocal") : "Local / Legal" },
        ERROR: { cls: "badge-soft-error", label: window.i18n ? window.i18n.t("verifyStatusError") : "Error" }
    };

    const errBadgeHtml = errCount > 0
        ? `<span class="px-1.5 py-0.5 rounded badge-soft-error">${errCount} !</span>`
        : "";

    const summaryHtml = `
        <div class="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-200 dark:border-[#27272A] text-[11px]">
            <span class="font-semibold text-slate-800 dark:text-[#FAFAFA]">${window.i18n ? window.i18n.t("verifySummaryLabel") : "Verification"} (${report.total_checked})</span>
            <div class="flex flex-wrap gap-1.5 font-semibold">
                <span class="px-1.5 py-0.5 rounded badge-soft-success">${report.verified_count} ✓</span>
                <span class="px-1.5 py-0.5 rounded badge-soft-warning">${report.suspicious_count} ?</span>
                <span class="px-1.5 py-0.5 rounded badge-soft-error">${report.not_found_count} ✕</span>
                <span class="px-1.5 py-0.5 rounded badge-soft-info">${report.local_or_unindexed_count} •</span>
                ${errBadgeHtml}
            </div>
        </div>
    `;

    const itemsHtml = report.items.map((item) => {
        const meta = statusBadgeMap[item.status] || statusBadgeMap.NOT_FOUND;
        const showMeta = item.status === "VERIFIED" || item.status === "SUSPICIOUS";
        const safeDoiUrl = (showMeta && typeof item.doi_url === "string" && /^https?:\/\//i.test(item.doi_url)) ? item.doi_url : "";
        const doiLink = safeDoiUrl
            ? `<a href="${escapeHtml(safeDoiUrl)}" target="_blank" rel="noopener noreferrer" class="text-[10px] font-semibold underline text-slate-700 dark:text-[#D4D4D8]">${window.i18n ? window.i18n.t("verifyOpenDoi") : "DOI"}</a>`
            : "";
        const matchLine = (showMeta && item.matched_title)
            ? `<div class="text-[10.5px] text-slate-600 dark:text-[#A1A1AA] mt-0.5 truncate">${escapeHtml(item.matched_title)}${item.matched_year ? ` (${item.matched_year})` : ""}</div>`
            : "";
        const remarkText = formatVerifyRemark(item, isEn);
        const remarkLine = remarkText
            ? `<div class="text-[10px] text-slate-500 dark:text-[#71717A] mt-0.5">${escapeHtml(remarkText)}</div>`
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
