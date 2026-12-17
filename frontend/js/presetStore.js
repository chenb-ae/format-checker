// localStorage manager for custom presets, active preset, and UI settings

const STORAGE_KEYS = {
    CUSTOM_PRESETS: "custom_presets",
    SERVER_PRESETS_CACHE: "server_presets_cache",
    ACTIVE_PRESET_ID: "active_preset_id",
    UI_SETTINGS: "ui_settings"
};

const DEFAULT_UI_SETTINGS = { theme: "system", activeCategoryFilter: "ALL", lang: "vi" };
const LEGACY_APA_PATTERN = "\\((?:[A-ZÀ-Ỹa-zà-ỹ\\s&]+,\\s*\\d{4}[a-z]?(?:;\\s*)?)+\\)";
const SAFE_APA_PATTERN = "\\((?:[A-ZÀ-Ỹa-zà-ỹ\\s&]+,\\s*\\d{4}[a-z]?(?:;\\s*[A-ZÀ-Ỹa-zà-ỹ\\s&]+,\\s*\\d{4}[a-z]?)*)\\)";

function isPlainObject(val) {
    return Boolean(val) && typeof val === "object" && !Array.isArray(val);
}

function normalizeCustomPreset(preset) {
    if (!isPlainObject(preset) || typeof preset.id !== "string" || !preset.id.trim()) {
        return null;
    }
    // upgrade legacy APA regex from older localStorage records so backend regex guard accepts them
    if (isPlainObject(preset.citation) && preset.citation.in_text_pattern === LEGACY_APA_PATTERN) {
        return {
            ...preset,
            citation: {
                ...preset.citation,
                in_text_pattern: SAFE_APA_PATTERN
            }
        };
    }
    return preset;
}

function isValidServerPreset(preset) {
    return (
        isPlainObject(preset)
        && typeof preset.id === "string"
        && Boolean(preset.id.trim())
        && typeof preset.name === "string"
        && isPlainObject(preset.page_margin)
        && isPlainObject(preset.body_text)
    );
}

class PresetStore {
    getCachedServerPresets() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.SERVER_PRESETS_CACHE);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.filter(isValidServerPreset);
        } catch (e) {
            return [];
        }
    }

    saveCachedServerPresets(presets) {
        if (!Array.isArray(presets)) return;
        const valid = presets.filter(isValidServerPreset);
        if (valid.length === 0) return;
        try {
            localStorage.setItem(STORAGE_KEYS.SERVER_PRESETS_CACHE, JSON.stringify(valid));
        } catch (e) {
            console.error("Failed to cache server presets in localStorage:", e);
        }
    }

    generateCustomPresetId() {
        const suffix = Math.random().toString(36).slice(2, 6);
        return `custom_${Date.now()}_${suffix}`;
    }

    getCustomPresets() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.CUSTOM_PRESETS) || localStorage.getItem("ctu_custom_presets");
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed.map(normalizeCustomPreset).filter(Boolean);
        } catch (e) {
            console.error("Failed to read custom presets from localStorage:", e);
            return [];
        }
    }

    saveCustomPreset(preset) {
        if (!isPlainObject(preset)) return null;
        if (!preset.id) {
            preset.id = this.generateCustomPresetId();
        }
        const normalized = normalizeCustomPreset(preset) || preset;
        const presets = this.getCustomPresets();
        const existingIdx = presets.findIndex((p) => p.id === normalized.id);

        if (existingIdx >= 0) {
            presets[existingIdx] = normalized;
        } else {
            presets.push(normalized);
        }

        try {
            localStorage.setItem(STORAGE_KEYS.CUSTOM_PRESETS, JSON.stringify(presets));
        } catch (e) {
            console.error("Failed to save custom preset to localStorage:", e);
        }
        return normalized;
    }

    deleteCustomPreset(presetId) {
        const presets = this.getCustomPresets().filter((p) => p.id !== presetId);
        try {
            localStorage.setItem(STORAGE_KEYS.CUSTOM_PRESETS, JSON.stringify(presets));
        } catch (e) {
            console.error("Failed to delete custom preset:", e);
        }
    }

    getCustomPreset(presetId) {
        return this.getCustomPresets().find((p) => p.id === presetId) || null;
    }

    getActivePresetId() {
        try {
            const val = localStorage.getItem(STORAGE_KEYS.ACTIVE_PRESET_ID) || localStorage.getItem("ctu_active_preset_id");
            return (typeof val === "string" && val.trim()) ? val : "ctu_cict";
        } catch (e) {
            return "ctu_cict";
        }
    }

    setActivePresetId(presetId) {
        try {
            localStorage.setItem(STORAGE_KEYS.ACTIVE_PRESET_ID, presetId);
        } catch (e) {
            console.error("Failed to save active preset id:", e);
        }
    }

    getUISettings() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.UI_SETTINGS) || localStorage.getItem("ctu_ui_settings");
            if (!raw) return { ...DEFAULT_UI_SETTINGS };
            const parsed = JSON.parse(raw);
            return isPlainObject(parsed) ? { ...DEFAULT_UI_SETTINGS, ...parsed } : { ...DEFAULT_UI_SETTINGS };
        } catch (e) {
            return { ...DEFAULT_UI_SETTINGS };
        }
    }

    saveUISettings(settings) {
        if (!isPlainObject(settings)) return;
        try {
            const current = this.getUISettings();
            const updated = { ...current, ...settings };
            localStorage.setItem(STORAGE_KEYS.UI_SETTINGS, JSON.stringify(updated));
        } catch (e) {
            console.error("Failed to save UI settings:", e);
        }
    }
}

window.presetStore = new PresetStore();
