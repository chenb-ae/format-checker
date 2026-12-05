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
        const val = btn.dataset.themeVal;
        if (val === mode) {
            btn.className = "theme-choice-btn active py-2 px-2 border rounded-md text-center font-bold bg-sky-600 text-white border-sky-600 shadow-xs";
        } else {
            btn.className = "theme-choice-btn py-2 px-2 border rounded-md text-center font-medium bg-white dark:bg-[#18181B] text-slate-700 dark:text-[#A1A1AA] border-slate-200 dark:border-[#27272A] hover:bg-slate-50 dark:hover:bg-[#202024]";
        }
    });

    const activeLang = window.i18n ? window.i18n.getLanguage() : "vi";
    document.querySelectorAll(".lang-choice-btn").forEach((btn) => {
        const val = btn.dataset.langVal;
        if (val === activeLang) {
            btn.className = "lang-choice-btn active py-2 px-3 border rounded-md text-center font-bold bg-sky-600 text-white border-sky-600 shadow-xs flex items-center justify-center gap-1.5";
        } else {
            btn.className = "lang-choice-btn py-2 px-3 border rounded-md text-center font-medium bg-white dark:bg-[#18181B] text-slate-700 dark:text-[#A1A1AA] border-slate-200 dark:border-[#27272A] hover:bg-slate-50 dark:hover:bg-[#202024] flex items-center justify-center gap-1.5";
        }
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
