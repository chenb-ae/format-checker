// API client for the FastAPI backend

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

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

// CORS-safe fetch with mobile network error hints
async function safeFetch(url, options = {}) {
    try {
        return await fetch(url, {
            mode: "cors",
            credentials: "omit",
            ...options
        });
    } catch (err) {
        const isEn = window.i18n && window.i18n.getLanguage() === "en";
        const msg = (err && err.message) ? err.message : String(err);
        if (/failed to fetch|load failed|networkerror/i.test(msg)) {
            throw new Error(
                isEn
                    ? "Could not connect to the server (Failed to fetch). On mobile, please ensure the .docx file is downloaded locally on your device and check your network connection, then try again."
                    : "Không thể kết nối tới máy chủ (Failed to fetch). Nếu dùng điện thoại, vui lòng tải file .docx về bộ nhớ máy trước khi chọn và kiểm tra kết nối mạng rồi thử lại."
            );
        }
        throw err;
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

class ApiService {
    get baseUrl() {
        return getApiBaseUrl();
    }

    async fetchPresets() {
        const response = await safeFetch(`${this.baseUrl}/presets`);
        if (!response.ok) {
            throw new Error(`Failed to load presets: ${response.statusText}`);
        }
        return await response.json();
    }

    async fetchPresetDetail(presetId) {
        const response = await safeFetch(`${this.baseUrl}/presets/${presetId}`);
        if (!response.ok) {
            throw new Error(`Failed to load preset ${presetId}: ${response.statusText}`);
        }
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

        if (!response.ok) {
            let errorDetail = response.statusText;
            try {
                const errJson = await response.json();
                errorDetail = errJson.detail || errorDetail;
            } catch (e) {}
            throw new Error(errorDetail);
        }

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
        formData.append("apply_annotations", String(Boolean(options.applyAnnotations)));
        formData.append("check_format", String(options.checkFormat !== undefined ? options.checkFormat : true));
        formData.append("check_citation", String(options.checkCitation !== undefined ? options.checkCitation : true));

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

        if (!response.ok) {
            let errorDetail = response.statusText;
            try {
                const errJson = await response.json();
                errorDetail = errJson.detail || errorDetail;
            } catch (e) {}
            throw new Error(errorDetail);
        }

        const blob = await response.blob();
        const filename = extractFilenameFromDisposition(response, "tai_lieu_xuat.docx");
        return { blob, filename };
    }

    async autofixDocument(file, presetId, customRules = null, selection = null, mode = "full", fileNameOverride = null) {
        const safeBlob = await ensureUploadableBlob(file);
        const uploadName = fileNameOverride || (file && file.name) || "document.docx";
        const formData = new FormData();
        formData.append("file", safeBlob, uploadName);
        formData.append("preset_id", presetId);
        formData.append("mode", mode);

        if (customRules) {
            formData.append("custom_rules", typeof customRules === "string" ? customRules : JSON.stringify(customRules));
        }
        if (selection) {
            formData.append("selection", typeof selection === "string" ? selection : JSON.stringify(selection));
        }

        const response = await safeFetch(`${this.baseUrl}/autofix`, {
            method: "POST",
            body: formData
        });

        if (!response.ok) {
            let errorDetail = response.statusText;
            try {
                const errJson = await response.json();
                errorDetail = errJson.detail || errorDetail;
            } catch (e) {}
            throw new Error(errorDetail);
        }

        const blob = await response.blob();
        const filename = extractFilenameFromDisposition(response, "chuan_hoa.docx");
        return { blob, filename };
    }

    async autoFixDocument(file, presetId, customRules = null, selection = null, mode = "full", fileNameOverride = null) {
        return await this.autofixDocument(file, presetId, customRules, selection, mode, fileNameOverride);
    }

    async downloadAnnotatedDocument(file, presetId, customRules = null, checkFormat = true, checkCitation = true, fileNameOverride = null) {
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

        const response = await safeFetch(`${this.baseUrl}/inspect/annotated`, {
            method: "POST",
            body: formData
        });

        if (!response.ok) {
            let errorDetail = response.statusText;
            try {
                const errJson = await response.json();
                errorDetail = errJson.detail || errorDetail;
            } catch (e) {}
            throw new Error(errorDetail);
        }

        const blob = await response.blob();
        const filename = extractFilenameFromDisposition(response, "nhan_xet_loi.docx");
        return { blob, filename };
    }

    async verifyCitations(references) {
        const response = await safeFetch(`${this.baseUrl}/citations/verify`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ references: references || [] })
        });
        if (!response.ok) {
            let errorDetail = response.statusText;
            try {
                const errJson = await response.json();
                errorDetail = errJson.detail || errorDetail;
            } catch (e) {}
            throw new Error(errorDetail);
        }
        return await response.json();
    }

    async verifyDocumentCitations(file, fileNameOverride = null) {
        const safeBlob = await ensureUploadableBlob(file);
        const uploadName = fileNameOverride || (file && file.name) || "document.docx";
        const formData = new FormData();
        formData.append("file", safeBlob, uploadName);

        const response = await safeFetch(`${this.baseUrl}/citations/verify-document`, {
            method: "POST",
            body: formData
        });
        if (!response.ok) {
            let errorDetail = response.statusText;
            try {
                const errJson = await response.json();
                errorDetail = errJson.detail || errorDetail;
            } catch (e) {}
            throw new Error(errorDetail);
        }
        return await response.json();
    }

    async previewAutoFix(file, presetId, customRules = null, selection = null, fileNameOverride = null) {
        const safeBlob = await ensureUploadableBlob(file);
        const uploadName = fileNameOverride || (file && file.name) || "document.docx";
        const formData = new FormData();
        formData.append("file", safeBlob, uploadName);
        formData.append("preset_id", presetId);
        if (customRules) {
            formData.append("custom_rules", typeof customRules === "string" ? customRules : JSON.stringify(customRules));
        }
        if (selection) {
            formData.append("selection", typeof selection === "string" ? selection : JSON.stringify(selection));
        }

        const response = await safeFetch(`${this.baseUrl}/autofix/preview`, {
            method: "POST",
            body: formData
        });
        if (!response.ok) {
            let errorDetail = response.statusText;
            try {
                const errJson = await response.json();
                errorDetail = errJson.detail || errorDetail;
            } catch (e) {}
            throw new Error(errorDetail);
        }
        return await response.json();
    }
}

window.apiService = new ApiService();
