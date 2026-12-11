// theme, settings dropdown, and navigation drawer controls

function initTheme() {
    let themeChoice = "system";
    if (window.presetStore) {
        const settings = window.presetStore.getUISettings();
        if (settings && settings.theme) {
            themeChoice = settings.theme;
        }
    }
    applyThemeMode(themeChoice);
}

function setupSystemThemeListener() {
    if (!window.matchMedia) return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", (e) => {
        const settings = window.presetStore ? window.presetStore.getUISettings() : {};
        if (!settings.theme || settings.theme === "system") {
            if (e.matches) {
                document.documentElement.classList.add("dark");
            } else {
                document.documentElement.classList.remove("dark");
            }
        }
    });
}

function applyThemeMode(mode) {
    if (mode === "dark") {
        document.documentElement.classList.add("dark");
    } else if (mode === "light") {
        document.documentElement.classList.remove("dark");
    } else {
        const isSystemDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
        if (isSystemDark) {
            document.documentElement.classList.add("dark");
        } else {
            document.documentElement.classList.remove("dark");
        }
    }

    if (window.presetStore) {
        window.presetStore.saveUISettings({ theme: mode });
    }

    updateThemeSelectionUI(mode);
}

function updateThemeSelectionUI(mode) {
    document.querySelectorAll(".theme-choice-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.themeVal === mode);
    });

    const activeLang = window.i18n ? window.i18n.getLanguage() : "vi";
    document.querySelectorAll(".lang-choice-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.langVal === activeLang);
    });

    const activeTermLang = window.i18n ? window.i18n.getWordTermLang() : activeLang;
    document.querySelectorAll(".word-term-choice-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.wordTermVal === activeTermLang);
    });
}

function toggleSettingsDropdown() {
    const dd = document.getElementById("settingsDropdown");
    if (!dd) return;
    if (dd.classList.contains("hidden")) {
        openSettingsDropdown();
    } else {
        closeSettingsDropdown();
    }
}

function openSettingsDropdown() {
    const dd = document.getElementById("settingsDropdown");
    if (!dd) return;
    const currentTheme = window.presetStore ? window.presetStore.getUISettings().theme || "system" : "system";
    updateThemeSelectionUI(currentTheme);
    dd.classList.remove("hidden");
    const btn = document.getElementById("btnOpenSettings");
    if (btn) btn.setAttribute("aria-expanded", "true");
}

function closeSettingsDropdown() {
    const dd = document.getElementById("settingsDropdown");
    if (dd && !dd.classList.contains("hidden")) {
        dd.classList.add("hidden");
        const btn = document.getElementById("btnOpenSettings");
        if (btn) btn.setAttribute("aria-expanded", "false");
    }
}

function openNavDrawer() {
    const drawer = document.getElementById("navDrawer");
    if (drawer) {
        drawer.classList.remove("hidden");
        if (typeof updateHistoryCountBadge === "function") {
            updateHistoryCountBadge();
        }
    }
}

function closeNavDrawer() {
    const drawer = document.getElementById("navDrawer");
    if (drawer) {
        drawer.classList.add("hidden");
    }
}
