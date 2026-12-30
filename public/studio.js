/* ===== WORD SHELF — MULTI-THEME & ARRANGEMENT STUDIO ===== */
(function () {
    const STORAGE_KEY = 'word-shelf-studio-v1';

    const THEMES = [
        {
            id: 'botanical',
            name: 'Botanical Paper',
            tagline: 'Warm cream, emerald & gold leaf',
            swatches: ['#f5f3ec', '#0b7a6d', '#c59b38'],
            metaLight: '#f5f3ec',
            metaDark: '#0e1815',
            defaultMode: 'light',
            defaultFont: 'serif'
        },
        {
            id: 'midnight',
            name: 'Midnight Aurora',
            tagline: 'Obsidian glass, violet & cyan',
            swatches: ['#0c0e1a', '#8b5cf6', '#22d3ee'],
            metaLight: '#f2f1fb',
            metaDark: '#0c0e1a',
            defaultMode: 'dark',
            defaultFont: 'grotesk'
        },
        {
            id: 'editorial',
            name: 'Sunset Editorial',
            tagline: 'Alabaster, terracotta & amber',
            swatches: ['#fbf4ec', '#c84b31', '#d97706'],
            metaLight: '#fbf4ec',
            metaDark: '#1c120f',
            defaultMode: 'light',
            defaultFont: 'playfair'
        },
        {
            id: 'retro',
            name: 'Classic Library',
            tagline: 'Mahogany, brass & crimson ribbon',
            swatches: ['#1a130e', '#d4a259', '#b84038'],
            metaLight: '#f5ede0',
            metaDark: '#1a130e',
            defaultMode: 'dark',
            defaultFont: 'cormorant'
        },
        {
            id: 'ocean',
            name: 'Sea Glass',
            tagline: 'Misty fjord, cerulean & coral',
            swatches: ['#ebf4f8', '#0284c7', '#f06458'],
            metaLight: '#ebf4f8',
            metaDark: '#0b1822',
            defaultMode: 'light',
            defaultFont: 'outfit'
        },
        {
            id: 'sakura',
            name: 'Blossom Studio',
            tagline: 'Pearl blush, plum & rose gold',
            swatches: ['#fdf2f6', '#b03060', '#e07a9c'],
            metaLight: '#fdf2f6',
            metaDark: '#1d1016',
            defaultMode: 'light',
            defaultFont: 'dmserif'
        }
    ];

    const ACCENTS = [
        { id: 'theme', label: 'Theme', color: null },
        { id: 'emerald', label: 'Emerald', color: '#0d9488' },
        { id: 'violet', label: 'Violet', color: '#7c3aed' },
        { id: 'terracotta', label: 'Terracotta', color: '#d04a2f' },
        { id: 'ocean', label: 'Cerulean', color: '#0284c7' },
        { id: 'rose', label: 'Rose', color: '#c0265f' },
        { id: 'amber', label: 'Amber', color: '#c97a16' }
    ];

    const LAYOUTS = [
        { id: 'grid', label: 'Grid', icon: 'fa-grip' },
        { id: 'editorial', label: 'Editorial', icon: 'fa-newspaper' },
        { id: 'shelf', label: 'Shelf', icon: 'fa-book-bookmark' },
        { id: 'compact', label: 'Compact', icon: 'fa-list' }
    ];

    const CARD_STYLES = [
        { id: 'elevated', label: 'Elevated' },
        { id: 'glass', label: 'Glass' },
        { id: 'framed', label: 'Bookplate' }
    ];

    const FONTS = [
        { id: 'theme', label: 'Theme pair' },
        { id: 'serif', label: 'Fraunces' },
        { id: 'playfair', label: 'Playfair' },
        { id: 'cormorant', label: 'Cormorant' },
        { id: 'dmserif', label: 'DM Serif' },
        { id: 'grotesk', label: 'Space Grotesk' },
        { id: 'outfit', label: 'Outfit' },
        { id: 'sans', label: 'Clean Sans' }
    ];

    const DENSITIES = [
        { id: 'airy', label: 'Airy' },
        { id: 'balanced', label: 'Balanced' },
        { id: 'compact', label: 'Compact' }
    ];

    const DEFAULTS = {
        theme: 'botanical',
        mode: 'light',
        accent: 'theme',
        layout: 'grid',
        cardStyle: 'elevated',
        font: 'theme',
        density: 'balanced',
        fx: 'full'
    };

    function loadState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                const oldTheme = localStorage.getItem('word-shelf-theme');
                const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
                return {
                    ...DEFAULTS,
                    mode: oldTheme === 'dark' || (!oldTheme && prefersDark) ? 'dark' : 'light'
                };
            }
            const parsed = JSON.parse(raw);
            return {
                theme: THEMES.some(t => t.id === parsed.theme) ? parsed.theme : DEFAULTS.theme,
                mode: parsed.mode === 'dark' ? 'dark' : 'light',
                accent: ACCENTS.some(a => a.id === parsed.accent) ? parsed.accent : DEFAULTS.accent,
                layout: LAYOUTS.some(l => l.id === parsed.layout) ? parsed.layout : DEFAULTS.layout,
                cardStyle: CARD_STYLES.some(c => c.id === parsed.cardStyle) ? parsed.cardStyle : DEFAULTS.cardStyle,
                font: FONTS.some(f => f.id === parsed.font) ? parsed.font : DEFAULTS.font,
                density: DENSITIES.some(d => d.id === parsed.density) ? parsed.density : DEFAULTS.density,
                fx: parsed.fx === 'calm' ? 'calm' : 'full'
            };
        } catch {
            return { ...DEFAULTS };
        }
    }

    let state = loadState();

    function saveState() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
            localStorage.setItem('word-shelf-theme', state.mode);
        } catch {
            // ignore storage errors
        }
    }

    function applyState() {
        const root = document.documentElement;
        const themeObj = THEMES.find(t => t.id === state.theme) || THEMES[0];
        const fontChoice = state.font === 'theme' ? themeObj.defaultFont : state.font;

        root.dataset.theme = state.theme;
        root.dataset.mode = state.mode;
        root.dataset.accent = state.accent;
        root.dataset.layout = state.layout;
        root.dataset.card = state.cardStyle;
        root.dataset.font = fontChoice;
        root.dataset.density = state.density;
        root.dataset.fx = state.fx;

        if (document.body) {
            document.body.classList.toggle('dark-theme', state.mode === 'dark');
        }

        const metaTheme = document.getElementById('metaThemeColor');
        if (metaTheme) {
            metaTheme.setAttribute('content', state.mode === 'dark' ? themeObj.metaDark : themeObj.metaLight);
        }

        const toggleBtn = document.getElementById('themeToggle');
        if (toggleBtn) {
            const isDark = state.mode === 'dark';
            toggleBtn.setAttribute('aria-pressed', String(isDark));
            const icon = toggleBtn.querySelector('i');
            if (icon) icon.className = isDark ? 'fas fa-sun' : 'fas fa-moon';
            const label = toggleBtn.querySelector('span');
            if (label) label.textContent = isDark ? 'Light' : 'Dark';
        }

        const grid = document.getElementById('wordsGrid');
        if (grid) {
            grid.dataset.layout = state.layout;
        }

        document.querySelectorAll('[data-layout-btn]').forEach(btn => {
            const active = btn.dataset.layoutBtn === state.layout;
            btn.classList.toggle('active', active);
            btn.setAttribute('aria-pressed', String(active));
        });

        syncDrawerUI();
    }

    function syncDrawerUI() {
        const drawer = document.getElementById('studioDrawer');
        if (!drawer) return;

        drawer.querySelectorAll('[data-studio-theme]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.studioTheme === state.theme);
            btn.setAttribute('aria-pressed', String(btn.dataset.studioTheme === state.theme));
        });
        drawer.querySelectorAll('[data-studio-mode]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.studioMode === state.mode);
            btn.setAttribute('aria-pressed', String(btn.dataset.studioMode === state.mode));
        });
        drawer.querySelectorAll('[data-studio-accent]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.studioAccent === state.accent);
            btn.setAttribute('aria-pressed', String(btn.dataset.studioAccent === state.accent));
        });
        drawer.querySelectorAll('[data-studio-layout]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.studioLayout === state.layout);
            btn.setAttribute('aria-pressed', String(btn.dataset.studioLayout === state.layout));
        });
        drawer.querySelectorAll('[data-studio-card]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.studioCard === state.cardStyle);
            btn.setAttribute('aria-pressed', String(btn.dataset.studioCard === state.cardStyle));
        });
        drawer.querySelectorAll('[data-studio-font]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.studioFont === state.font);
            btn.setAttribute('aria-pressed', String(btn.dataset.studioFont === state.font));
        });
        drawer.querySelectorAll('[data-studio-density]').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.studioDensity === state.density);
            btn.setAttribute('aria-pressed', String(btn.dataset.studioDensity === state.density));
        });
        const fxBtn = drawer.querySelector('[data-studio-fx-toggle]');
        if (fxBtn) {
            const on = state.fx === 'full';
            fxBtn.classList.toggle('active', on);
            fxBtn.setAttribute('aria-pressed', String(on));
            fxBtn.innerHTML = `<i class="fas ${on ? 'fa-wand-magic-sparkles' : 'fa-leaf'}" aria-hidden="true"></i> ${on ? 'Ambient FX: On' : 'Ambient FX: Calm'}`;
        }
    }

    function update(patch) {
        state = { ...state, ...patch };
        saveState();
        applyState();
    }

    function pickTheme(themeId, switchMode = true) {
        const themeObj = THEMES.find(t => t.id === themeId);
        if (!themeObj) return;
        update({
            theme: themeObj.id,
            ...(switchMode ? { mode: themeObj.defaultMode } : {}),
            accent: 'theme'
        });
    }

    function surpriseMe() {
        const pick = list => list[Math.floor(Math.random() * list.length)];
        const candidates = THEMES.filter(t => t.id !== state.theme);
        const nextTheme = pick(candidates.length ? candidates : THEMES);
        const nextCard = pick(CARD_STYLES);
        const nextLayout = pick(['grid', 'editorial', 'shelf']);
        update({
            theme: nextTheme.id,
            mode: nextTheme.defaultMode,
            accent: 'theme',
            cardStyle: nextCard.id,
            layout: nextLayout,
            font: 'theme',
            fx: 'full'
        });
        if (window.dictionary && window.dictionary.showToast) {
            window.dictionary.showToast(`Studio theme: ${nextTheme.name} · ${nextCard.label}`, 'info');
        }
    }

    function openDrawer() {
        const backdrop = document.getElementById('studioBackdrop');
        const drawer = document.getElementById('studioDrawer');
        if (!drawer) return;
        backdrop?.classList.add('active');
        drawer.classList.add('active');
        drawer.setAttribute('aria-hidden', 'false');
        document.getElementById('studioToggleBtn')?.setAttribute('aria-expanded', 'true');
        syncDrawerUI();
    }

    function closeDrawer() {
        const backdrop = document.getElementById('studioBackdrop');
        const drawer = document.getElementById('studioDrawer');
        if (!drawer) return;
        backdrop?.classList.remove('active');
        drawer.classList.remove('active');
        drawer.setAttribute('aria-hidden', 'true');
        document.getElementById('studioToggleBtn')?.setAttribute('aria-expanded', 'false');
    }

    function buildDrawerContent() {
        const body = document.getElementById('studioDrawerBody');
        if (!body || body.dataset.built) return;
        body.dataset.built = '1';

        body.innerHTML = `
            <div class="studio-section">
                <div class="studio-section-head">
                    <h3><i class="fas fa-swatchbook" aria-hidden="true"></i> Themes</h3>
                    <button type="button" class="btn btn-outline btn-sm" id="studioSurpriseBtn">
                        <i class="fas fa-dice" aria-hidden="true"></i> Surprise me
                    </button>
                </div>
                <div class="studio-theme-grid">
                    ${THEMES.map(theme => `
                        <button type="button" class="studio-theme-card" data-studio-theme="${theme.id}" aria-pressed="false">
                            <span class="studio-theme-swatches" aria-hidden="true">
                                ${theme.swatches.map(color => `<span style="background:${color}"></span>`).join('')}
                            </span>
                            <strong>${theme.name}</strong>
                            <small>${theme.tagline}</small>
                        </button>
                    `).join('')}
                </div>
            </div>

            <div class="studio-section">
                <h3><i class="fas fa-circle-half-stroke" aria-hidden="true"></i> Appearance</h3>
                <div class="studio-segmented">
                    <button type="button" class="studio-pill" data-studio-mode="light" aria-pressed="false">
                        <i class="fas fa-sun" aria-hidden="true"></i> Light
                    </button>
                    <button type="button" class="studio-pill" data-studio-mode="dark" aria-pressed="false">
                        <i class="fas fa-moon" aria-hidden="true"></i> Dark
                    </button>
                </div>
            </div>

            <div class="studio-section">
                <h3><i class="fas fa-droplet" aria-hidden="true"></i> Accent</h3>
                <div class="studio-accent-row">
                    ${ACCENTS.map(accent => `
                        <button type="button" class="studio-accent-dot${accent.id === 'theme' ? ' is-default' : ''}"
                                data-studio-accent="${accent.id}" aria-label="${accent.label} accent"
                                title="${accent.label}" aria-pressed="false">
                            ${accent.color ? `<span style="background:${accent.color}"></span>` : '<span>Auto</span>'}
                        </button>
                    `).join('')}
                </div>
            </div>

            <div class="studio-section">
                <h3><i class="fas fa-table-cells-large" aria-hidden="true"></i> Shelf Arrangement</h3>
                <div class="studio-grid-4">
                    ${LAYOUTS.map(layout => `
                        <button type="button" class="studio-pill studio-pill-stack" data-studio-layout="${layout.id}" aria-pressed="false">
                            <i class="fas ${layout.icon}" aria-hidden="true"></i>
                            <span>${layout.label}</span>
                        </button>
                    `).join('')}
                </div>
            </div>

            <div class="studio-section">
                <h3><i class="fas fa-clone" aria-hidden="true"></i> Card Style</h3>
                <div class="studio-segmented">
                    ${CARD_STYLES.map(card => `
                        <button type="button" class="studio-pill" data-studio-card="${card.id}" aria-pressed="false">${card.label}</button>
                    `).join('')}
                </div>
            </div>

            <div class="studio-section">
                <h3><i class="fas fa-font" aria-hidden="true"></i> Display Typography</h3>
                <div class="studio-chip-grid">
                    ${FONTS.map(font => `
                        <button type="button" class="studio-pill" data-studio-font="${font.id}" aria-pressed="false">${font.label}</button>
                    `).join('')}
                </div>
            </div>

            <div class="studio-section">
                <h3><i class="fas fa-sliders" aria-hidden="true"></i> Spacing &amp; Feel</h3>
                <div class="studio-segmented" style="margin-bottom:10px">
                    ${DENSITIES.map(density => `
                        <button type="button" class="studio-pill" data-studio-density="${density.id}" aria-pressed="false">${density.label}</button>
                    `).join('')}
                </div>
                <button type="button" class="studio-pill studio-pill-full" data-studio-fx-toggle aria-pressed="true">
                    <i class="fas fa-wand-magic-sparkles" aria-hidden="true"></i> Ambient FX: On
                </button>
            </div>

            <div class="studio-footer">
                <button type="button" class="btn btn-outline btn-sm" id="studioResetBtn">
                    <i class="fas fa-rotate-left" aria-hidden="true"></i> Reset studio
                </button>
                <span class="studio-saved-note"><i class="fas fa-check" aria-hidden="true"></i> Saved automatically</span>
            </div>
        `;

        // Replace hidden auto icon with clean short label for default accent dot
        const autoDot = body.querySelector('[data-studio-accent="theme"]');
        if (autoDot) autoDot.innerHTML = '<span>Auto</span>';

        body.querySelectorAll('[data-studio-theme]').forEach(btn => {
            btn.addEventListener('click', () => pickTheme(btn.dataset.studioTheme, true));
        });
        body.querySelectorAll('[data-studio-mode]').forEach(btn => {
            btn.addEventListener('click', () => update({ mode: btn.dataset.studioMode }));
        });
        body.querySelectorAll('[data-studio-accent]').forEach(btn => {
            btn.addEventListener('click', () => update({ accent: btn.dataset.studioAccent }));
        });
        body.querySelectorAll('[data-studio-layout]').forEach(btn => {
            btn.addEventListener('click', () => update({ layout: btn.dataset.studioLayout }));
        });
        body.querySelectorAll('[data-studio-card]').forEach(btn => {
            btn.addEventListener('click', () => update({ cardStyle: btn.dataset.studioCard }));
        });
        body.querySelectorAll('[data-studio-font]').forEach(btn => {
            btn.addEventListener('click', () => update({ font: btn.dataset.studioFont }));
        });
        body.querySelectorAll('[data-studio-density]').forEach(btn => {
            btn.addEventListener('click', () => update({ density: btn.dataset.studioDensity }));
        });
        body.querySelector('[data-studio-fx-toggle]')?.addEventListener('click', () => {
            update({ fx: state.fx === 'full' ? 'calm' : 'full' });
        });
        document.getElementById('studioSurpriseBtn')?.addEventListener('click', surpriseMe);
        document.getElementById('studioResetBtn')?.addEventListener('click', () => {
            state = { ...DEFAULTS };
            saveState();
            applyState();
        });
    }

    function init() {
        buildDrawerContent();
        applyState();

        document.getElementById('studioToggleBtn')?.addEventListener('click', () => {
            const drawer = document.getElementById('studioDrawer');
            if (drawer?.classList.contains('active')) closeDrawer();
            else openDrawer();
        });
        document.getElementById('studioCloseBtn')?.addEventListener('click', closeDrawer);
        document.getElementById('studioBackdrop')?.addEventListener('click', closeDrawer);
        document.getElementById('heroStudioBtn')?.addEventListener('click', openDrawer);
        document.getElementById('heroSurpriseBtn')?.addEventListener('click', surpriseMe);

        document.querySelectorAll('[data-layout-btn]').forEach(btn => {
            btn.addEventListener('click', () => update({ layout: btn.dataset.layoutBtn }));
        });

        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                const drawer = document.getElementById('studioDrawer');
                if (drawer?.classList.contains('active')) closeDrawer();
            }
        });
    }

    // Apply immediately to avoid flash of default theme
    applyState();

    window.WordStudio = {
        THEMES,
        getState: () => ({ ...state }),
        setMode: mode => update({ mode: mode === 'dark' ? 'dark' : 'light' }),
        toggleMode: () => update({ mode: state.mode === 'dark' ? 'light' : 'dark' }),
        setTheme: id => pickTheme(id, true),
        setLayout: layout => update({ layout }),
        surpriseMe,
        open: openDrawer,
        close: closeDrawer,
        init
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}());
