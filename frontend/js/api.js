/**
 * API client service communicating with the stateless FastAPI backend.
 */

/**
 * Resolves the backend API base URL:
 * 1. Checks localStorage for a custom user-configured backend URL (e.g. direct Cloud Run link set in UI).
 * 2. Checks window.APP_CONFIG.BACKEND_API_URL (configured in config.js for production Vercel direct calls).
 * 3. Falls back to relative path "/api/v1" (for local development or same-origin deployment).
 */
function getApiBaseUrl() {
    const customUrl = localStorage.getItem("backend_api_url") || localStorage.getItem("ctu_backend_api_url");
    if (customUrl && customUrl.trim()) {
        let base = customUrl.trim().replace(/\/+$/, "");
        if (!base.endsWith("/api/v1")) {
            base += "/api/v1";
        }
        return base;
    }

    if (typeof window !== "undefined" && window.APP_CONFIG && window.APP_CONFIG.BACKEND_API_URL && window.APP_CONFIG.BACKEND_API_URL.trim()) {
        let base = window.APP_CONFIG.BACKEND_API_URL.trim().replace(/\/+$/, "");
        if (!base.endsWith("/api/v1")) {
            base += "/api/v1";
        }
        return base;
    }

    // Dynamic resolution for local dev server (PC and mobile on same LAN)
    if (typeof window !== "undefined" && window.location) {
        const port = window.location.port;
        const host = window.location.hostname;
        if (port && port !== "8000" && (host === "localhost" || host === "127.0.0.1" || host.startsWith("192.168.") || host.startsWith("10.") || host.startsWith("172."))) {
            return `${window.location.protocol}//${host}:8000/api/v1`;
        }
    }

    return "/api/v1";
}

class ApiService {
    get baseUrl() {
        return getApiBaseUrl();
    }

    /**
     * Fetch list of all default server presets.
     * @returns {Promise<Array<Object>>}
     */
    async fetchPresets() {
        const response = await fetch(`${this.baseUrl}/presets`);
        if (!response.ok) {
            throw new Error(`Failed to load presets: ${response.statusText}`);
        }
        return await response.json();
    }

    /**
     * Fetch full configuration specification for a specific preset ID.
     * @param {string} presetId
     * @returns {Promise<Object>}
     */
    async fetchPresetDetail(presetId) {
        const response = await fetch(`${this.baseUrl}/presets/${presetId}`);
        if (!response.ok) {
            throw new Error(`Failed to load preset ${presetId}: ${response.statusText}`);
        }
        return await response.json();
    }

    /**
     * Inspect a DOCX document against a preset, optional custom rule overrides, and selected check scopes.
     * @param {File|Blob} file
     * @param {string} presetId
     * @param {Object|null} customRules
     * @param {boolean} checkFormat
     * @param {boolean} checkCitation
     * @returns {Promise<Object>} Inspection diagnostic report
     */
    async inspectDocument(file, presetId, customRules = null, checkFormat = true, checkCitation = true) {
        const formData = new FormData();
        formData.append("file", file, file.name || "document.docx");
        formData.append("preset_id", presetId);
        formData.append("check_format", String(checkFormat));
        formData.append("check_citation", String(checkCitation));

        if (customRules) {
            formData.append("custom_rules", JSON.stringify(customRules));
        }

        const response = await fetch(`${this.baseUrl}/inspect`, {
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

    /**
     * Run AutoFix on a DOCX document and return the corrected DOCX binary Blob.
     * @param {File|Blob} file
     * @param {string} presetId
     * @param {Object|null} customRules
     * @param {Object|null} selection Optional selective fix configuration
     * @param {string} mode 'full' or 'styles_only'
     * @returns {Promise<{ blob: Blob, filename: string }>}
     */
    async autofixDocument(file, presetId, customRules = null, selection = null, mode = "full") {
        const formData = new FormData();
        formData.append("file", file, file.name || "document.docx");
        formData.append("preset_id", presetId);
        formData.append("mode", mode);

        if (customRules) {
            formData.append("custom_rules", typeof customRules === "string" ? customRules : JSON.stringify(customRules));
        }

        if (selection) {
            formData.append("selection", typeof selection === "string" ? selection : JSON.stringify(selection));
        }

        const response = await fetch(`${this.baseUrl}/autofix`, {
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
        
        // Extract filename from Content-Disposition header if available
        let filename = "chuan_hoa.docx";
        const disposition = response.headers.get("Content-Disposition");
        if (disposition) {
            const match = disposition.match(/filename\*=UTF-8''([^;]+)/i) || disposition.match(/filename="?([^";]+)"?/i);
            if (match && match[1]) {
                filename = decodeURIComponent(match[1]);
            }
        }

        return { blob, filename };
    }

    /**
     * Alias for autofixDocument with camelCase naming.
     */
    async autoFixDocument(file, presetId, customRules = null, selection = null, mode = "full") {
        return await this.autofixDocument(file, presetId, customRules, selection, mode);
    }

    /**
     * Download the unedited original document annotated with error comments and highlights.
     * @param {File|Blob} file
     * @param {string} presetId
     * @param {Object|null} customRules
     * @param {boolean} checkFormat
     * @param {boolean} checkCitation
     * @returns {Promise<{ blob: Blob, filename: string }>}
     */
    async downloadAnnotatedDocument(file, presetId, customRules = null, checkFormat = true, checkCitation = true) {
        const formData = new FormData();
        formData.append("file", file, file.name || "document.docx");
        formData.append("preset_id", presetId);
        formData.append("check_format", String(checkFormat));
        formData.append("check_citation", String(checkCitation));

        if (customRules) {
            formData.append("custom_rules", typeof customRules === "string" ? customRules : JSON.stringify(customRules));
        }

        const response = await fetch(`${this.baseUrl}/inspect/annotated`, {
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
        let filename = "nhan_xet_loi.docx";
        const disposition = response.headers.get("Content-Disposition");
        if (disposition) {
            const match = disposition.match(/filename\*=UTF-8''([^;]+)/i) || disposition.match(/filename="?([^";]+)"?/i);
            if (match && match[1]) {
                filename = decodeURIComponent(match[1]);
            }
        }
        return { blob, filename };
    }
}

// Export singleton instance
window.apiService = new ApiService();
