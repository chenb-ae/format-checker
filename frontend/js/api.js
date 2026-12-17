// API client for the FastAPI backend

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const DEFAULT_FETCH_TIMEOUT_MS = 60000;

function getApiBaseUrl() {
    const isHttpsPage = typeof window !== "undefined" && window.location && window.location.protocol === "https:";
    const normalizeUrl = (raw) => {
        let base = raw.trim().replace(/\/+$/, "");
        if (isHttpsPage && base.startsWith("http://") && !base.includes("localhost") && !base.includes("127.0.0.1")) {
            base = "https://" + base.slice("http://".length);
        }
        if (!base.endsWith("/api/v1")) {
            base += "/api/v1";
        }
        return base;
    };

    const customUrl = localStorage.getItem("backend_api_url") || localStorage.getItem("ctu_backend_api_url");
    if (customUrl && customUrl.trim()) {
        return normalizeUrl(customUrl);
    }

    if (typeof window !== "undefined" && window.APP_CONFIG && window.APP_CONFIG.BACKEND_API_URL && window.APP_CONFIG.BACKEND_API_URL.trim()) {
        return normalizeUrl(window.APP_CONFIG.BACKEND_API_URL);
    }

    // resolve local dev server API URL
    if (typeof window !== "undefined" && window.location) {
        const port = window.location.port;
        const host = window.location.hostname;
        if (port && port !== "8000" && (host === "localhost" || host === "127.0.0.1" || host.startsWith("192.168.") || host.startsWith("10.") || host.startsWith("172."))) {
            return `${window.location.protocol}//${host}:8000/api/v1`;
        }
    }

    return "/api/v1";
}

// clone into an in-memory Blob before FormData upload so mobile browsers
// do not invalidate cloud-backed File handles after clearing the file input
async function ensureUploadableBlob(fileOrBlob) {
    if (!fileOrBlob) return null;
    try {
        if (typeof fileOrBlob.arrayBuffer === "function") {
            const buf = await fileOrBlob.arrayBuffer();
            return new Blob([buf], { type: DOCX_MIME });
        }
    } catch (e) {
        // fallback to original Blob/File if already buffered
    }
    return fileOrBlob;
}

// CORS-safe fetch with deadline timeout and mobile network error hints
async function safeFetch(url, options = {}) {
    const {
        timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
        signal: callerSignal = null,
        ...fetchOptions
    } = options;

    let signal = callerSignal;
    let fallbackTimer = null;
    let fallbackTimedOut = false;
    let fallbackController = null;
    let onCallerAbort = null;

    if (typeof timeoutMs === "number" && timeoutMs > 0) {
        if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" && (!callerSignal || typeof AbortSignal.any === "function")) {
            const timeoutSignal = AbortSignal.timeout(timeoutMs);
            signal = callerSignal ? AbortSignal.any([callerSignal, timeoutSignal]) : timeoutSignal;
        } else if (typeof AbortController !== "undefined") {
            fallbackController = new AbortController();
            if (callerSignal) {
                if (callerSignal.aborted) {
                    fallbackController.abort(callerSignal.reason);
                } else {
                    onCallerAbort = () => fallbackController.abort(callerSignal.reason);
                    callerSignal.addEventListener("abort", onCallerAbort, { once: true });
                }
            }
            fallbackTimer = setTimeout(() => {
                fallbackTimedOut = true;
                fallbackController.abort();
            }, timeoutMs);
            signal = fallbackController.signal;
        }
    }

    try {
        const init = {
            mode: "cors",
            credentials: "omit",
            ...fetchOptions
        };
        if (signal) init.signal = signal;
        return await fetch(url, init);
    } catch (err) {
        const isEn = window.i18n && window.i18n.getLanguage() === "en";
        const isTimeout = fallbackTimedOut || (err && err.name === "TimeoutError");
        if (isTimeout) {
            const secs = Math.max(1, Math.round(timeoutMs / 1000));
            throw new Error(
                isEn
                    ? `Request timed out after ${secs}s. Please check your connection or try again.`
                    : `Yêu cầu quá thời gian chờ (${secs} giây). Máy chủ có thể đang khởi động lại hoặc mạng chậm, vui lòng thử lại.`,
                { cause: err }
            );
        }
        if ((err && err.name === "AbortError") || (callerSignal && callerSignal.aborted)) {
            throw err;
        }
        const msg = (err && err.message) ? err.message : String(err);
        if (/failed to fetch|load failed|networkerror/i.test(msg)) {
            throw new Error(
                isEn
                    ? "Could not connect to the server (Failed to fetch). On mobile, please ensure the .docx file is downloaded locally on your device and check your network connection, then try again."
                    : "Không thể kết nối tới máy chủ (Failed to fetch). Nếu dùng điện thoại, vui lòng tải file .docx về bộ nhớ máy trước khi chọn và kiểm tra kết nối mạng rồi thử lại.",
                { cause: err }
            );
        }
        throw err;
    } finally {
        if (fallbackTimer !== null) clearTimeout(fallbackTimer);
        if (callerSignal && onCallerAbort) {
            callerSignal.removeEventListener("abort", onCallerAbort);
        }
    }
}

function extractFilenameFromDisposition(response, fallbackName) {
    const disposition = response.headers.get("Content-Disposition");
    if (disposition) {
        const match = disposition.match(/filename\*=UTF-8''([^;]+)/i) || disposition.match(/filename="?([^";]+)"?/i);
        if (match && match[1]) {
            try {
                return decodeURIComponent(match[1]);
            } catch (e) {
                return match[1];
            }
        }
    }
    return fallbackName;
}

async function assertOk(response, fallbackPrefix = null) {
    if (response.ok) return response;

    let errorDetail = "";
    try {
        const errJson = await response.json();
        const rawDetail = errJson && errJson.detail;
        if (typeof rawDetail === "string") {
            errorDetail = rawDetail;
        } else if (Array.isArray(rawDetail)) {
            errorDetail = rawDetail
                .map((item) => {
                    if (typeof item === "string") return item;
                    if (item && typeof item === "object") return item.msg || JSON.stringify(item);
                    return String(item);
                })
                .filter(Boolean)
                .join("; ");
        } else if (rawDetail && typeof rawDetail === "object") {
            errorDetail = rawDetail.message || JSON.stringify(rawDetail);
        }
    } catch (e) {}

    if (!errorDetail) {
        const statusMsg = response.statusText || `HTTP ${response.status}`;
        errorDetail = fallbackPrefix ? `${fallbackPrefix}: ${statusMsg}` : statusMsg;
    }
    throw new Error(errorDetail);
}

class ApiService {
    get baseUrl() {
        return getApiBaseUrl();
    }

    async fetchPresets() {
        const response = await safeFetch(`${this.baseUrl}/presets`);
        await assertOk(response, "Failed to load presets");
        return await response.json();
    }

    async inspectDocument(file, presetId, customRules = null, checkFormat = true, checkCitation = true, fileNameOverride = null) {
        const safeBlob = await ensureUploadableBlob(file);
        const uploadName = fileNameOverride || (file && file.name) || "document.docx";
        const formData = new FormData();
        formData.append("file", safeBlob, uploadName);
        formData.append("preset_id", presetId);
        formData.append("check_format", String(checkFormat));
        formData.append("check_citation", String(checkCitation));

        if (customRules) {
            formData.append("custom_rules", typeof customRules === "string" ? customRules : JSON.stringify(customRules));
        }

        const response = await safeFetch(`${this.baseUrl}/inspect`, {
            method: "POST",
            body: formData
        });

        await assertOk(response);
        return await response.json();
    }

    // combined export: styles + multilevel list, page margins, and comments
    async exportDocument(file, fileName, presetId, customRules = null, options = {}) {
        const safeBlob = await ensureUploadableBlob(file);
        const uploadName = fileName || (file && file.name) || "document.docx";
        const formData = new FormData();
        formData.append("file", safeBlob, uploadName);
        formData.append("preset_id", presetId);
        formData.append("apply_styles", String(Boolean(options.applyStyles)));
        formData.append("apply_margins", String(Boolean(options.applyMargins)));
        formData.append("apply_body_font", String(Boolean(options.applyBodyFont)));
        formData.append("apply_annotations", String(Boolean(options.applyAnnotations)));
        formData.append("check_format", String(options.checkFormat !== undefined ? options.checkFormat : true));
        formData.append("check_citation", String(options.checkCitation !== undefined ? options.checkCitation : true));
        formData.append("word_term_lang", options.wordTermLang || "vi");

        if (customRules) {
            formData.append("custom_rules", typeof customRules === "string" ? customRules : JSON.stringify(customRules));
        }
        if (options.headingNumbering) {
            formData.append(
                "heading_numbering",
                typeof options.headingNumbering === "string"
                    ? options.headingNumbering
                    : JSON.stringify(options.headingNumbering)
            );
        }

        const response = await safeFetch(`${this.baseUrl}/export`, {
            method: "POST",
            body: formData
        });

        await assertOk(response);

        const blob = await response.blob();
        const filename = extractFilenameFromDisposition(response, "tai_lieu_xuat.docx");
        return { blob, filename };
    }

    async verifyDocumentCitations(file, fileNameOverride = null, signal = null) {
        const safeBlob = await ensureUploadableBlob(file);
        const uploadName = fileNameOverride || (file && file.name) || "document.docx";
        const formData = new FormData();
        formData.append("file", safeBlob, uploadName);

        const fetchOpts = { method: "POST", body: formData };
        if (signal) fetchOpts.signal = signal;

        const response = await safeFetch(`${this.baseUrl}/citations/verify-document`, fetchOpts);
        await assertOk(response);
        return await response.json();
    }
}

window.apiService = new ApiService();
