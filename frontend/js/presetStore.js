/**
 * LocalStorage manager for persisting user-defined custom presets,
 * active preset choices, and UI preferences across browser sessions.
 */

const STORAGE_KEYS = {
    CUSTOM_PRESETS: "custom_presets",
    ACTIVE_PRESET_ID: "active_preset_id",
    UI_SETTINGS: "ui_settings"
};

class PresetStore {
    /**
     * Get all custom presets saved by the user.
     * @returns {Array<Object>}
     */
    getCustomPresets() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.CUSTOM_PRESETS) || localStorage.getItem("ctu_custom_presets");
            return raw ? JSON.parse(raw) : [];
        } catch (e) {
            console.error("Failed to read custom presets from localStorage:", e);
            return [];
        }
    }

    /**
     * Save or update a custom preset.
     * @param {Object} preset
     */
    saveCustomPreset(preset) {
        if (!preset.id) {
            preset.id = `custom_${Date.now()}`;
        }
        const presets = this.getCustomPresets();
        const existingIdx = presets.findIndex((p) => p.id === preset.id);

        if (existingIdx >= 0) {
            presets[existingIdx] = preset;
        } else {
            presets.push(preset);
        }

        try {
            localStorage.setItem(STORAGE_KEYS.CUSTOM_PRESETS, JSON.stringify(presets));
        } catch (e) {
            console.error("Failed to save custom preset to localStorage:", e);
        }
        return preset;
    }

    /**
     * Delete a custom preset by ID.
     * @param {string} presetId
     */
    deleteCustomPreset(presetId) {
        const presets = this.getCustomPresets().filter((p) => p.id !== presetId);
        try {
            localStorage.setItem(STORAGE_KEYS.CUSTOM_PRESETS, JSON.stringify(presets));
        } catch (e) {
            console.error("Failed to delete custom preset:", e);
        }
    }

    /**
     * Get a specific custom preset by ID.
     * @param {string} presetId
     * @returns {Object|null}
     */
    getCustomPreset(presetId) {
        return this.getCustomPresets().find((p) => p.id === presetId) || null;
    }

    /**
     * Get the ID of the last active preset selected by user.
     * @returns {string} Default to 'ctu_cict'
     */
    getActivePresetId() {
        return localStorage.getItem(STORAGE_KEYS.ACTIVE_PRESET_ID) || localStorage.getItem("ctu_active_preset_id") || "ctu_cict";
    }

    /**
     * Save the active preset ID selection.
     * @param {string} presetId
     */
    setActivePresetId(presetId) {
        localStorage.setItem(STORAGE_KEYS.ACTIVE_PRESET_ID, presetId);
    }

    /**
     * Retrieve user UI preferences.
     * @returns {Object}
     */
    getUISettings() {
        try {
            const raw = localStorage.getItem(STORAGE_KEYS.UI_SETTINGS) || localStorage.getItem("ctu_ui_settings");
            return raw ? JSON.parse(raw) : { theme: "system", activeCategoryFilter: "ALL", lang: "vi" };
        } catch (e) {
            return { theme: "system", activeCategoryFilter: "ALL", lang: "vi" };
        }
    }

    /**
     * Update user UI preferences.
     * @param {Object} settings
     */
    saveUISettings(settings) {
        try {
            const current = this.getUISettings();
            const updated = { ...current, ...settings };
            localStorage.setItem(STORAGE_KEYS.UI_SETTINGS, JSON.stringify(updated));
        } catch (e) {
            console.error("Failed to save UI settings:", e);
        }
    }
}

// Export singleton instance
window.presetStore = new PresetStore();
