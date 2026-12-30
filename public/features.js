/* ===== WORD SHELF STUDIO — FLASHCARDS, COMMAND PALETTE & POLISH ===== */
(function () {
    // ---- Helpers -----------------------------------------------------------
    function dict() {
        return window.dictionary || null;
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[ch]));
    }

    // ---- Scroll Progress & Back-to-Top ------------------------------------
    function setupScrollChrome() {
        const bar = document.getElementById('scrollProgressBar');
        const topBtn = document.getElementById('backToTopBtn');
        if (!bar && !topBtn) return;

        let ticking = false;
        const onScroll = () => {
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(() => {
                const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
                const pct = Math.min(100, Math.max(0, (window.scrollY / max) * 100));
                if (bar) bar.style.width = `${pct.toFixed(1)}%`;
                if (topBtn) topBtn.classList.toggle('visible', window.scrollY > 360);
                ticking = false;
            });
        };

        window.addEventListener('scroll', onScroll, { passive: true });
        topBtn?.addEventListener('click', () => {
            const calm = document.documentElement.dataset.fx === 'calm'
                || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            window.scrollTo({ top: 0, behavior: calm ? 'auto' : 'smooth' });
        });
        onScroll();
    }

    // ---- Flashcard Study Studio -------------------------------------------
    const studyState = {
        deck: 'all',
        order: [],
        index: 0,
        flipped: false
    };

    function getStudyWords() {
        const dm = dict();
        if (!dm || !Array.isArray(dm.words)) return [];
        if (studyState.deck === 'learning') return dm.words.filter(w => w.mastered !== true);
        if (studyState.deck === 'mastered') return dm.words.filter(w => w.mastered === true);
        return [...dm.words];
    }

    function buildStudyDeck(shuffle = false) {
        const list = getStudyWords();
        if (shuffle) {
            for (let i = list.length - 1; i > 0; i -= 1) {
                const j = Math.floor(Math.random() * (i + 1));
                [list[i], list[j]] = [list[j], list[i]];
            }
        }
        studyState.order = list.map(w => w.id);
        studyState.index = 0;
        studyState.flipped = false;
    }

    function currentStudyWord() {
        const dm = dict();
        if (!dm || !studyState.order.length) return null;
        const id = studyState.order[studyState.index];
        return dm.words.find(w => String(w.id) === String(id)) || null;
    }

    function renderStudy() {
        const body = document.getElementById('studyModalBody');
        if (!body) return;
        const dm = dict();
        const word = currentStudyWord();
        const total = studyState.order.length;
        const allCount = dm?.words?.length || 0;
        const learningCount = dm?.words?.filter(w => w.mastered !== true).length || 0;
        const masteredCount = dm?.words?.filter(w => w.mastered === true).length || 0;

        const deckTabs = `
            <div class="study-toolbar">
                <div class="study-deck-pills" role="group" aria-label="Study deck">
                    <button type="button" class="studio-pill${studyState.deck === 'all' ? ' active' : ''}" data-study-deck="all">All (${allCount})</button>
                    <button type="button" class="studio-pill${studyState.deck === 'learning' ? ' active' : ''}" data-study-deck="learning">Learning (${learningCount})</button>
                    <button type="button" class="studio-pill${studyState.deck === 'mastered' ? ' active' : ''}" data-study-deck="mastered">Mastered (${masteredCount})</button>
                </div>
                <button type="button" class="btn btn-outline btn-sm" id="studyShuffleBtn">
                    <i class="fas fa-shuffle" aria-hidden="true"></i> Shuffle
                </button>
            </div>
        `;

        if (!word) {
            body.innerHTML = `${deckTabs}
                <div class="study-empty">
                    <i class="fas fa-graduation-cap" aria-hidden="true"></i>
                    <h3>No words in this deck yet</h3>
                    <p>Switch decks or add a word to your shelf to start practicing.</p>
                </div>`;
            wireStudyDeckButtons(body);
            return;
        }

        const senses = dm.getWordSenses(word);
        const primaryPos = senses[0]?.partOfSpeech || word.partOfSpeech || 'word';
        const example = senses.flatMap(s => s.examples || []).find(Boolean);
        const synonyms = dm.uniqueValues(senses.flatMap(s => s.synonyms || [])).slice(0, 5);
        const isMastered = word.mastered === true;
        const progressPct = total ? (((studyState.index + 1) / total) * 100).toFixed(1) : '0';

        body.innerHTML = `
            ${deckTabs}
            <div class="study-progress-row">
                <span>Card <strong>${studyState.index + 1}</strong> of ${total}</span>
                <div class="mini-progress-track" aria-hidden="true"><div class="mini-progress-fill" style="width:${progressPct}%"></div></div>
                <span>${isMastered ? 'Mastered' : 'Learning'}</span>
            </div>

            <div class="flashcard-stage">
                <div class="flashcard${studyState.flipped ? ' is-flipped' : ''}" id="studyFlashcard" role="button" tabindex="0" aria-label="Flip flashcard">
                    <div class="flashcard-face flashcard-front">
                        <span class="flashcard-corner tl" aria-hidden="true"></span>
                        <span class="flashcard-corner br" aria-hidden="true"></span>
                        <span class="ai-tag pos">${escapeHtml(primaryPos)}</span>
                        <div class="flashcard-word">${escapeHtml(word.word)}</div>
                        ${word.pronunciation ? `<span class="flashcard-pron">${escapeHtml(word.pronunciation)}</span>` : ''}
                        <span class="flashcard-hint"><i class="fas fa-rotate" aria-hidden="true"></i> Click or press <kbd>Space</kbd> to reveal</span>
                    </div>
                    <div class="flashcard-face flashcard-back">
                        <span class="flashcard-corner tl" aria-hidden="true"></span>
                        <span class="flashcard-corner br" aria-hidden="true"></span>
                        <div class="flashcard-back-head">
                            <strong>${escapeHtml(word.word)}</strong>
                            <span class="ai-tag pos">${escapeHtml(primaryPos)}</span>
                        </div>
                        <p class="flashcard-def">${escapeHtml(word.definition)}</p>
                        ${example ? `<blockquote class="flashcard-example">&ldquo;${escapeHtml(example)}&rdquo;</blockquote>` : ''}
                        ${synonyms.length ? `<div class="flashcard-syns">${synonyms.map(s => `<span class="relation-chip synonym">${escapeHtml(s)}</span>`).join('')}</div>` : ''}
                    </div>
                </div>
            </div>

            <div class="study-controls">
                <button type="button" class="btn btn-outline" id="studyPrevBtn" ${studyState.index === 0 ? 'disabled' : ''}>
                    <i class="fas fa-arrow-left" aria-hidden="true"></i> Prev
                </button>
                <div class="study-mid-actions">
                    <button type="button" class="btn btn-outline btn-sm" id="studySpeakBtn" title="Pronounce (P)">
                        <i class="fas fa-volume-up" aria-hidden="true"></i> Pronounce
                    </button>
                    <button type="button" class="btn btn-primary btn-sm" id="studyFlipBtn">
                        <i class="fas fa-rotate" aria-hidden="true"></i> ${studyState.flipped ? 'Show word' : 'Reveal'}
                    </button>
                    <button type="button" class="btn btn-outline btn-sm${isMastered ? ' is-active' : ''}" id="studyMasterBtn" title="Toggle mastered (M)">
                        <i class="fas ${isMastered ? 'fa-check-circle' : 'fa-circle-check'}" aria-hidden="true"></i> ${isMastered ? 'Mastered' : 'Got it!'}
                    </button>
                </div>
                <button type="button" class="btn btn-outline" id="studyNextBtn" ${studyState.index >= total - 1 ? 'disabled' : ''}>
                    Next <i class="fas fa-arrow-right" aria-hidden="true"></i>
                </button>
            </div>

            <p class="study-kbd-legend">
                Shortcuts: <kbd>Space</kbd> Flip &middot; <kbd>&larr;</kbd> <kbd>&rarr;</kbd> Navigate &middot; <kbd>P</kbd> Pronounce &middot; <kbd>M</kbd> Mark mastered
            </p>
        `;

        wireStudyDeckButtons(body);
        const card = document.getElementById('studyFlashcard');
        const flip = () => {
            studyState.flipped = !studyState.flipped;
            card?.classList.toggle('is-flipped', studyState.flipped);
            const flipBtn = document.getElementById('studyFlipBtn');
            if (flipBtn) flipBtn.innerHTML = `<i class="fas fa-rotate" aria-hidden="true"></i> ${studyState.flipped ? 'Show word' : 'Reveal'}`;
        };
        card?.addEventListener('click', flip);
        card?.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
        });
        document.getElementById('studyFlipBtn')?.addEventListener('click', flip);
        document.getElementById('studySpeakBtn')?.addEventListener('click', () => dm.speakWord(word.id));
        document.getElementById('studyPrevBtn')?.addEventListener('click', () => moveStudy(-1));
        document.getElementById('studyNextBtn')?.addEventListener('click', () => moveStudy(1));
        document.getElementById('studyMasterBtn')?.addEventListener('click', async event => {
            const btn = event.currentTarget;
            btn.disabled = true;
            try {
                await dm.toggleMastered(word.id);
                renderStudy();
            } finally {
                if (btn.isConnected) btn.disabled = false;
            }
        });
    }

    function wireStudyDeckButtons(container) {
        container.querySelectorAll('[data-study-deck]').forEach(btn => {
            btn.addEventListener('click', () => {
                studyState.deck = btn.dataset.studyDeck;
                buildStudyDeck(false);
                renderStudy();
            });
        });
        document.getElementById('studyShuffleBtn')?.addEventListener('click', () => {
            buildStudyDeck(true);
            renderStudy();
        });
    }

    function moveStudy(delta) {
        const next = studyState.index + delta;
        if (next < 0 || next >= studyState.order.length) return;
        studyState.index = next;
        studyState.flipped = false;
        renderStudy();
    }

    function openStudy() {
        const modal = document.getElementById('studyModal');
        if (!modal) return;
        if (!studyState.order.length) buildStudyDeck(false);
        renderStudy();
        modal.classList.add('active');
    }

    function closeStudy() {
        document.getElementById('studyModal')?.classList.remove('active');
    }

    // ---- Command Palette (Ctrl/Cmd + K) -----------------------------------
    let paletteIndex = 0;
    let paletteItems = [];

    function buildPaletteItems(query) {
        const q = query.trim().toLocaleLowerCase();
        const dm = dict();
        const studio = window.WordStudio;
        const items = [];

        // Actions
        const actions = [
            { group: 'Actions', icon: 'fa-graduation-cap', label: 'Open Flashcard Study Studio', hint: 'Practice', run: () => openStudy() },
            { group: 'Actions', icon: 'fa-palette', label: 'Open Theme Studio', hint: 'Customize', run: () => studio?.open() },
            { group: 'Actions', icon: 'fa-dice', label: 'Surprise me with a random theme', hint: 'Studio', run: () => studio?.surpriseMe() },
            { group: 'Actions', icon: 'fa-circle-half-stroke', label: 'Toggle Light / Dark mode', hint: 'Theme', run: () => studio ? studio.toggleMode() : dm?.toggleTheme() },
            { group: 'Actions', icon: 'fa-plus', label: 'Add a new word manually', hint: 'Create', run: () => dm?.showAddWordModal() },
            { group: 'Actions', icon: 'fa-download', label: 'Export dictionary as JSON', hint: 'Backup', run: () => dm?.exportDictionary() }
        ];

        // Themes
        if (studio && Array.isArray(studio.THEMES)) {
            for (const theme of studio.THEMES) {
                actions.push({
                    group: 'Themes',
                    icon: 'fa-swatchbook',
                    label: `Theme: ${theme.name}`,
                    hint: theme.tagline,
                    run: () => studio.setTheme(theme.id)
                });
            }
        }

        // Layouts
        for (const layout of [
            { id: 'grid', label: 'Layout: Grid cards' },
            { id: 'editorial', label: 'Layout: Editorial magazine' },
            { id: 'shelf', label: 'Layout: Library shelf' },
            { id: 'compact', label: 'Layout: Compact list' }
        ]) {
            actions.push({
                group: 'Arrangements',
                icon: 'fa-table-cells-large',
                label: layout.label,
                hint: 'Switch',
                run: () => studio?.setLayout(layout.id)
            });
        }

        // Matching words from shelf
        if (dm && Array.isArray(dm.words)) {
            const matches = dm.words
                .filter(w => !q || w.word.toLocaleLowerCase().includes(q) || (w.definition || '').toLocaleLowerCase().includes(q))
                .slice(0, q ? 10 : 5);
            for (const word of matches) {
                items.push({
                    group: 'Words',
                    icon: 'fa-book',
                    label: word.word,
                    hint: (word.definition || '').slice(0, 62),
                    run: () => dm.viewWord(word.id)
                });
            }
        }

        // Offer live online lookup if query has text
        if (q) {
            items.unshift({
                group: 'Lookup',
                icon: 'fa-wand-magic-sparkles',
                label: `Look up "${query.trim()}" online`,
                hint: 'Dictionary',
                run: () => {
                    const input = document.getElementById('aiWordInput');
                    if (input) input.value = query.trim();
                    dm?.analyzeWord();
                }
            });
        }

        for (const action of actions) {
            if (!q || action.label.toLocaleLowerCase().includes(q) || action.hint.toLocaleLowerCase().includes(q) || action.group.toLocaleLowerCase().includes(q)) {
                items.push(action);
            }
        }

        return items.slice(0, 18);
    }

    function renderPaletteResults() {
        const list = document.getElementById('paletteResults');
        const input = document.getElementById('paletteInput');
        if (!list || !input) return;
        paletteItems = buildPaletteItems(input.value);
        if (paletteIndex >= paletteItems.length) paletteIndex = 0;

        if (!paletteItems.length) {
            list.innerHTML = '<p class="palette-empty">No matching words or commands.</p>';
            return;
        }

        let lastGroup = '';
        list.innerHTML = paletteItems.map((item, idx) => {
            const groupHeader = item.group !== lastGroup
                ? `<div class="palette-group">${escapeHtml(item.group)}</div>`
                : '';
            lastGroup = item.group;
            return `${groupHeader}
                <button type="button" class="palette-item${idx === paletteIndex ? ' active' : ''}" data-palette-idx="${idx}">
                    <i class="fas ${item.icon}" aria-hidden="true"></i>
                    <span class="palette-item-label">${escapeHtml(item.label)}</span>
                    <span class="palette-item-hint">${escapeHtml(item.hint)}</span>
                </button>`;
        }).join('');

        list.querySelectorAll('[data-palette-idx]').forEach(btn => {
            btn.addEventListener('click', () => {
                const chosen = paletteItems[Number(btn.dataset.paletteIdx)];
                closePalette();
                chosen?.run();
            });
        });
        list.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' });
    }

    function openPalette() {
        const modal = document.getElementById('paletteModal');
        const input = document.getElementById('paletteInput');
        if (!modal || !input) return;
        paletteIndex = 0;
        input.value = '';
        modal.classList.add('active');
        renderPaletteResults();
        requestAnimationFrame(() => input.focus());
    }

    function closePalette() {
        document.getElementById('paletteModal')?.classList.remove('active');
    }

    // ---- Global Keyboard Shortcuts ----------------------------------------
    function setupShortcuts() {
        document.addEventListener('keydown', event => {
            const tag = event.target && event.target.tagName ? event.target.tagName.toLowerCase() : '';
            const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || event.target?.isContentEditable;

            // Ctrl/Cmd + K toggles Command Palette
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                const modal = document.getElementById('paletteModal');
                if (modal?.classList.contains('active')) closePalette();
                else openPalette();
                return;
            }

            // Palette navigation
            if (document.getElementById('paletteModal')?.classList.contains('active')) {
                if (event.key === 'Escape') { closePalette(); return; }
                if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    paletteIndex = (paletteIndex + 1) % Math.max(1, paletteItems.length);
                    renderPaletteResults();
                } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    paletteIndex = (paletteIndex - 1 + Math.max(1, paletteItems.length)) % Math.max(1, paletteItems.length);
                    renderPaletteResults();
                } else if (event.key === 'Enter' && paletteItems[paletteIndex]) {
                    event.preventDefault();
                    const chosen = paletteItems[paletteIndex];
                    closePalette();
                    chosen.run();
                }
                return;
            }

            // Study Modal navigation
            if (document.getElementById('studyModal')?.classList.contains('active')) {
                if (event.key === 'Escape') { closeStudy(); return; }
                if (typing) return;
                if (event.key === ' ' || event.key === 'Enter') {
                    event.preventDefault();
                    document.getElementById('studyFlipBtn')?.click();
                } else if (event.key === 'ArrowLeft') {
                    moveStudy(-1);
                } else if (event.key === 'ArrowRight') {
                    moveStudy(1);
                } else if (event.key.toLowerCase() === 'p') {
                    document.getElementById('studySpeakBtn')?.click();
                } else if (event.key.toLowerCase() === 'm') {
                    document.getElementById('studyMasterBtn')?.click();
                }
                return;
            }

            // Word Detail modal prev/next word paging
            const wordModal = document.getElementById('wordModal');
            if (wordModal?.classList.contains('active') && !typing) {
                if (event.key === 'ArrowLeft') {
                    document.getElementById('prevWordModalBtn')?.click();
                    return;
                }
                if (event.key === 'ArrowRight') {
                    document.getElementById('nextWordModalBtn')?.click();
                    return;
                }
            }

            // "/" focuses library search when idle
            if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
                const search = document.getElementById('searchInput');
                if (search) {
                    event.preventDefault();
                    search.focus();
                }
            }
        });
    }

    function init() {
        setupScrollChrome();
        setupShortcuts();

        document.getElementById('studyOpenBtn')?.addEventListener('click', openStudy);
        document.getElementById('heroStudyBtn')?.addEventListener('click', openStudy);
        document.getElementById('studyCloseBtn')?.addEventListener('click', closeStudy);
        document.getElementById('studyModal')?.addEventListener('click', event => {
            if (event.target.id === 'studyModal') closeStudy();
        });

        document.getElementById('paletteOpenBtn')?.addEventListener('click', openPalette);
        document.getElementById('paletteInput')?.addEventListener('input', () => {
            paletteIndex = 0;
            renderPaletteResults();
        });
        document.getElementById('paletteModal')?.addEventListener('click', event => {
            if (event.target.id === 'paletteModal') closePalette();
        });
    }

    window.WordFeatures = { openStudy, closeStudy, openPalette, closePalette, init };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
}());
