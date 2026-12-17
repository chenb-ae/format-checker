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

function closeAllCustomDroplists(exceptDd = null) {
    const container = document.getElementById("settingsDropdown");
    if (!container) return;
    container.querySelectorAll(".custom-dd.open").forEach((dd) => {
        if (dd === exceptDd) return;
        dd.classList.remove("open");
        const trigger = dd.querySelector(".custom-dd-trigger");
        if (trigger) trigger.setAttribute("aria-expanded", "false");
    });
}

function syncCustomDroplistTrigger(ddName) {
    const dd = document.querySelector(`#settingsDropdown .custom-dd[data-dd="${ddName}"]`);
    if (!dd) return;
    const activeItem = dd.querySelector(".custom-dd-item.active");
    const valEl = dd.querySelector(".dd-val");
    if (!activeItem || !valEl) return;
    const labelEl = activeItem.querySelector(".custom-dd-label");
    valEl.textContent = (labelEl ? labelEl.textContent : activeItem.textContent).trim();
}

function updateThemeSelectionUI(mode) {
    document.querySelectorAll(".theme-choice-btn").forEach((btn) => {
        const isActive = btn.dataset.themeVal === mode;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-selected", String(isActive));
    });

    const activeLang = window.i18n ? window.i18n.getLanguage() : "vi";
    document.querySelectorAll(".lang-choice-btn").forEach((btn) => {
        const isActive = btn.dataset.langVal === activeLang;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-selected", String(isActive));
    });

    const activeTermLang = window.i18n ? window.i18n.getWordTermLang() : activeLang;
    document.querySelectorAll(".word-term-choice-btn").forEach((btn) => {
        const isActive = btn.dataset.wordTermVal === activeTermLang;
        btn.classList.toggle("active", isActive);
        btn.setAttribute("aria-selected", String(isActive));
    });

    syncCustomDroplistTrigger("theme");
    syncCustomDroplistTrigger("lang");
    syncCustomDroplistTrigger("word-term");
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
    closeAllCustomDroplists();
    const currentTheme = window.presetStore ? window.presetStore.getUISettings().theme || "system" : "system";
    updateThemeSelectionUI(currentTheme);
    dd.classList.remove("hidden");
    const btn = document.getElementById("btnOpenSettings");
    if (btn) btn.setAttribute("aria-expanded", "true");
}

function closeSettingsDropdown({ restoreFocus = false } = {}) {
    closeAllCustomDroplists();
    const dd = document.getElementById("settingsDropdown");
    if (dd && !dd.classList.contains("hidden")) {
        dd.classList.add("hidden");
        const btn = document.getElementById("btnOpenSettings");
        if (btn) {
            btn.setAttribute("aria-expanded", "false");
            if (restoreFocus) btn.focus();
        }
    }
}

function openNavDrawer() {
    const drawer = document.getElementById("navDrawer");
    if (drawer) {
        drawer.classList.remove("hidden");
        const openBtn = document.getElementById("btnOpenNavDrawer");
        if (openBtn) openBtn.setAttribute("aria-expanded", "true");
        if (typeof updateHistoryCountBadge === "function") {
            updateHistoryCountBadge();
        }
        const closeBtn = document.getElementById("btnCloseNavDrawer");
        if (closeBtn) closeBtn.focus({ preventScroll: true });
    }
}

function closeNavDrawer({ restoreFocus = false } = {}) {
    const drawer = document.getElementById("navDrawer");
    if (drawer && !drawer.classList.contains("hidden")) {
        drawer.classList.add("hidden");
        const openBtn = document.getElementById("btnOpenNavDrawer");
        if (openBtn) {
            openBtn.setAttribute("aria-expanded", "false");
            if (restoreFocus) openBtn.focus();
        }
    }
}
