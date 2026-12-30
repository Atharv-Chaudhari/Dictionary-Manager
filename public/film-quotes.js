/*
 * Film, TV and pop-culture quote finder.
 *
 * Searches the full text of Wikiquote (CC BY-SA 4.0) for every page whose quotes
 * contain the word, then pages through ALL results. Each hit is an excerpt of the
 * quote with the matching word highlighted, the title it comes from, a category
 * label (film / TV / anime / game / other) and a link back to the source page for
 * the full context and attribution.
 *
 * Film and TV hits also get scene images from TMDB (through /api/discover, when TMDB_API_KEY is set).
 *
 * Clip sites (Yarn, PlayPhrase, YouGlish, Giphy, Tenor) are linked, not scraped:
 * their terms do not allow automated scraping and the clips are copyrighted.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else {
        root.FilmQuotes = api;
        if (root.document) api.autoHydrate(root.document);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const API = 'https://en.wikiquote.org/w/api.php';
    const PAGE_SIZE = 50;
    const CATEGORY_BATCH = 50;
    const REQUEST_TIMEOUT_MS = 10000;
    const MAX_WORD_LENGTH = 100;

    const KINDS = [
        { key: 'film', label: 'Film', test: /\bfilms?\b/i, reject: /directors?|actors?|actresses|producers?|screenwriters?|critics?|composers?|characters?/i },
        { key: 'tv', label: 'TV', test: /television|tv series|sitcoms?|web series|miniseries|tv shows?/i },
        { key: 'anime', label: 'Anime & animation', test: /anime|manga|animated|animation|cartoon/i },
        { key: 'game', label: 'Video games', test: /video games?/i }
    ];

    const ENTITIES = { '&quot;': '"', '&#039;': "'", '&#39;': "'", '&amp;': '&', '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' };

    function decodeEntities(text) {
        return text.replace(/&(?:quot|#0?39|amp|lt|gt|nbsp);/g, entity => ENTITIES[entity] || entity);
    }

    /** Turns Wikiquote's snippet HTML into [{text, match}] segments, safe to render with textContent. */
    function parseSnippet(html) {
        const segments = [];
        if (typeof html !== 'string') return segments;
        const pattern = /<span class="searchmatch">([\s\S]*?)<\/span>/g;
        let last = 0;
        let found;
        const push = (raw, match) => {
            const text = decodeEntities(raw.replace(/<[^>]*>/g, ''));
            if (text) segments.push({ text, match });
        };
        while ((found = pattern.exec(html)) !== null) {
            push(html.slice(last, found.index), false);
            push(found[1], true);
            last = pattern.lastIndex;
        }
        push(html.slice(last), false);
        return segments;
    }

    function classifyCategories(categoryTitles) {
        const titles = (Array.isArray(categoryTitles) ? categoryTitles : [])
            .map(title => String(title).replace(/^Category:/i, ''));
        for (const kind of KINDS) {
            if (titles.some(title => kind.test.test(title) && !(kind.reject && kind.reject.test(title)))) {
                return kind.key;
            }
        }
        return 'other';
    }

    function kindLabel(key) {
        return (KINDS.find(kind => kind.key === key) || { label: 'Other quotes' }).label;
    }

    function searchUrl(word, offset) {
        const params = new URLSearchParams({
            action: 'query',
            list: 'search',
            srsearch: `"${word.replace(/"/g, ' ')}"`,
            srnamespace: '0',
            srlimit: String(PAGE_SIZE),
            sroffset: String(offset || 0),
            srprop: 'snippet',
            srwhat: 'text',
            format: 'json',
            formatversion: '2',
            origin: '*'
        });
        return `${API}?${params}`;
    }

    function categoriesUrl(titles, continuation) {
        const params = new URLSearchParams({
            action: 'query',
            prop: 'categories',
            titles: titles.join('|'),
            cllimit: 'max',
            format: 'json',
            formatversion: '2',
            origin: '*',
            ...(continuation || {})
        });
        return `${API}?${params}`;
    }

    async function getJson(url, fetchImpl) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
        try {
            const response = await fetchImpl(url, { signal: controller.signal });
            if (!response.ok) throw new Error(`Wikiquote returned ${response.status}`);
            return await response.json();
        } catch (error) {
            if (error.name === 'AbortError') throw new Error('Wikiquote lookup timed out');
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }

    function extractYear(title, categoryTitles) {
        const fromTitle = cleanTitle(title).year;
        if (fromTitle) return fromTitle;
        const plainTitleYear = String(title || '').match(/\((1[89]\d\d|20\d\d)\)/);
        if (plainTitleYear) return Number(plainTitleYear[1]);
        const titles = (Array.isArray(categoryTitles) ? categoryTitles : [])
            .map(item => String(item).replace(/^Category:/i, ''));
        let bestExact = null;
        let bestDecade = null;
        for (const cat of titles) {
            if (!/\b(films?|movies?|television|tv|series|anime|animated|video games?|shows?)\b/i.test(cat)) continue;
            const exact = cat.match(/\b(1[89]\d\d|20\d\d)\b(?!s)/i);
            if (exact) {
                const value = Number(exact[1]);
                if (!bestExact || value > bestExact) bestExact = value;
                continue;
            }
            const decade = cat.match(/\b(1[89]\d|20\d)0s\b/i);
            if (decade) {
                const value = Number(`${decade[1]}0`);
                if (!bestDecade || value > bestDecade) bestDecade = value;
            }
        }
        return bestExact || bestDecade || null;
    }

    function yearBucket(year) {
        if (!Number.isInteger(year)) return 'unknown';
        if (year >= 2020) return '2020s';
        if (year >= 2010) return '2010s';
        if (year >= 2000) return '2000s';
        return 'classic';
    }

    function sortByRecency(items) {
        return [...items]
            .map((item, index) => ({ item, index }))
            .sort((a, b) => {
                const ay = Number.isInteger(a.item.year) ? a.item.year : -1;
                const by = Number.isInteger(b.item.year) ? b.item.year : -1;
                if (by !== ay) return by - ay;
                return a.index - b.index;
            })
            .map(entry => entry.item);
    }

    async function fetchCategoryInfo(titles, fetchImpl) {
        const info = new Map();
        for (let start = 0; start < titles.length; start += CATEGORY_BATCH) {
            const batch = titles.slice(start, start + CATEGORY_BATCH);
            const categories = new Map(batch.map(title => [title, []]));
            let continuation = null;
            for (let round = 0; round < 10; round += 1) {
                const data = await getJson(categoriesUrl(batch, continuation), fetchImpl);
                for (const page of data.query?.pages || []) {
                    const list = categories.get(page.title);
                    if (list) list.push(...(page.categories || []).map(category => category.title));
                }
                if (!data.continue) break;
                continuation = data.continue;
            }
            for (const [title, list] of categories) {
                info.set(title, {
                    kind: classifyCategories(list),
                    year: extractYear(title, list)
                });
            }
        }
        return info;
    }

    /**
     * Fetches one page of quote hits. Resolves to
     * { items, nextOffset (null when exhausted), total }.
     * Category lookup failures degrade to "other" rather than losing the quotes.
     */
    async function fetchQuotePage(word, offset = 0, fetchImpl = globalThis.fetch) {
        const term = String(word || '').trim().slice(0, MAX_WORD_LENGTH);
        if (!term) return { items: [], nextOffset: null, total: 0 };
        const data = await getJson(searchUrl(term, offset), fetchImpl);
        const hits = (data.query?.search || []).filter(hit => typeof hit.title === 'string');
        let info = new Map();
        try {
            info = await fetchCategoryInfo(hits.map(hit => hit.title), fetchImpl);
        } catch (error) {
            if (typeof console !== 'undefined') console.warn('Wikiquote category lookup failed:', error);
        }
        const items = hits.map(hit => {
            const meta = info.get(hit.title) || { kind: 'other', year: extractYear(hit.title, []) };
            return {
                title: hit.title,
                kind: meta.kind,
                year: meta.year,
                segments: parseSnippet(hit.snippet),
                sourceUrl: `https://en.wikiquote.org/wiki/${encodeURIComponent(hit.title.replace(/\s+/g, '_'))}`
            };
        }).filter(item => item.segments.some(segment => segment.match));
        const next = data.continue?.sroffset;
        return {
            items,
            nextOffset: Number.isFinite(next) ? next : null,
            total: data.query?.searchinfo?.totalhits ?? items.length
        };
    }

    // ---- Film stills (TMDB via /api/discover) -------------------------------------

    const STILL_KINDS = new Set(['film', 'tv', 'anime']);
    const stillCache = new Map();
    const stillState = { off: false, running: 0, waiting: [] };
    const STILL_CONCURRENCY = 3;

    /** "Heat (1995 film)" -> { query: "Heat", year: 1995 }; leaves other titles untouched. */
    function cleanTitle(title) {
        const text = String(title || '').trim();
        const match = text.match(/\s*\(([^)]*(?:film|movie|tv|series|season|anime|miniseries|animated|show)[^)]*)\)\s*$/i);
        if (!match) return { query: text, year: null };
        const year = match[1].match(/\b(1[89]\d\d|20\d\d)\b/);
        return { query: text.slice(0, match.index).trim(), year: year ? Number(year[1]) : null };
    }

    function apiBase() {
        return String(globalThis.DICTIONARY_API_URL || '/api').replace(/\/$/, '');
    }

    async function requestStill(query, year, fetchImpl) {
        const response = await fetchImpl(`${apiBase()}/discover`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ type: 'stills', query, ...(year ? { year } : {}) })
        });
        let data = null;
        try { data = await response.json(); } catch { data = null; }
        if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
        if (data?.enabled === false) {
            stillState.off = true;
            return null;
        }
        return data?.items?.[0] || null;
    }

    function queueStill(title, fetchImpl) {
        const { query, year } = cleanTitle(title);
        const key = `${query.toLocaleLowerCase()}|${year || ''}`;
        if (stillCache.has(key)) return stillCache.get(key);
        const promise = new Promise(resolve => {
            const job = async () => {
                stillState.running += 1;
                try {
                    resolve(stillState.off ? null : await requestStill(query, year, fetchImpl));
                } catch {
                    resolve(null);
                } finally {
                    stillState.running -= 1;
                    const next = stillState.waiting.shift();
                    if (next) next();
                }
            };
            if (stillState.running < STILL_CONCURRENCY) job();
            else stillState.waiting.push(job);
        });
        stillCache.set(key, promise);
        return promise;
    }

    function safeImage(value, host) {
        try {
            const url = new URL(value);
            return url.protocol === 'https:' && url.hostname === host ? url.href : '';
        } catch {
            return '';
        }
    }

    function renderStill(doc, slot, still) {
        const scenes = (Array.isArray(still.scenes) ? still.scenes : []).map(url => safeImage(url, 'image.tmdb.org')).filter(Boolean);
        const poster = safeImage(still.poster, 'image.tmdb.org');
        const images = scenes.length ? scenes : (poster ? [poster] : []);
        if (!images.length) return false;
        const main = el(doc, 'img', 'film-still-main');
        main.src = images[0];
        main.alt = `Scene from ${still.title || 'the film'}`;
        main.loading = 'lazy';
        slot.append(main);
        if (poster && scenes.length) {
            const small = el(doc, 'img', 'film-still-poster');
            small.src = poster;
            small.alt = `${still.title || 'Film'} poster`;
            small.loading = 'lazy';
            slot.append(small);
        }
        const pageUrl = safeImage(still.pageUrl, 'www.themoviedb.org');
        const label = `${still.title || ''}${still.year ? ` (${still.year})` : ''}`.trim();
        const bar = el(doc, 'div', 'film-still-bar');
        if (label) {
            const caption = el(doc, 'span', 'film-still-caption', label);
            if (pageUrl) {
                caption.textContent = '';
                const link = el(doc, 'a', '', label);
                link.href = pageUrl;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                caption.append(link);
            }
            bar.append(caption);
        }
        if (images.length > 1) {
            const strip = el(doc, 'div', 'film-still-strip');
            images.slice(0, 4).forEach((url, index) => {
                const thumb = el(doc, 'button', `film-still-thumb${index === 0 ? ' active' : ''}`);
                thumb.type = 'button';
                thumb.setAttribute('aria-label', `Show scene ${index + 1}`);
                const img = el(doc, 'img');
                img.src = url;
                img.alt = '';
                img.loading = 'lazy';
                thumb.append(img);
                thumb.addEventListener('click', () => {
                    main.src = url;
                    strip.querySelectorAll('.film-still-thumb').forEach(btn => btn.classList.remove('active'));
                    thumb.classList.add('active');
                });
                strip.append(thumb);
            });
            bar.append(strip);
        }
        if (bar.childNodes.length) slot.append(bar);
        slot.classList.add('has-image');
        return true;
    }

    function watchStill(doc, slot, target, item, fetchImpl, onResult) {
        const load = () => queueStill(item.title, fetchImpl).then(still => onResult(still && renderStill(doc, slot, still)));
        const View = doc.defaultView;
        if (View && View.IntersectionObserver) {
            const observer = new View.IntersectionObserver(entries => {
                if (entries.some(entry => entry.isIntersecting)) {
                    observer.disconnect();
                    load();
                }
            }, { rootMargin: '300px' });
            observer.observe(target);
        } else {
            load();
        }
    }

    function clipSearchLinks(word) {
        const q = encodeURIComponent(word);
        return [
            { label: 'Yarn (movie & TV clips)', url: `https://getyarn.io/yarn-find?text=${q}` },
            { label: 'PlayPhrase.me', url: `https://playphrase.me/#/search?q=${q}` },
            { label: 'YouGlish (real speech on YouTube)', url: `https://youglish.com/pronounce/${q}/english` },
            { label: 'GIPHY', url: `https://giphy.com/search/${q}` },
            { label: 'Tenor GIFs', url: `https://tenor.com/search/${q}-gifs` }
        ];
    }

    // ---- Browser UI -------------------------------------------------------

    function el(doc, tag, className, text) {
        const node = doc.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    const INITIAL_VISIBLE = 6;
    const VISIBLE_STEP = 6;

    function hydrate(section, fetchImpl = globalThis.fetch) {
        if (section.dataset.ready) return;
        section.dataset.ready = '1';
        const doc = section.ownerDocument;
        const word = section.dataset.word || '';
        const state = {
            items: [],
            nextOffset: 0,
            total: 0,
            filter: 'all',
            era: 'all',
            sort: 'recent',
            visibleLimit: INITIAL_VISIBLE,
            loading: false
        };

        const controls = el(doc, 'div', 'film-quote-controls');
        const chips = el(doc, 'div', 'film-quote-filters');
        const eraChips = el(doc, 'div', 'film-quote-filters');
        controls.append(chips, eraChips);
        const list = el(doc, 'div', 'film-quote-list');
        const status = el(doc, 'p', 'film-quote-status', 'Searching film, TV and anime quotes…');
        status.setAttribute('role', 'status');
        const actions = el(doc, 'div', 'film-quote-actions');
        const showMore = el(doc, 'button', 'btn btn-outline btn-sm', 'Show more');
        const fetchMore = el(doc, 'button', 'btn btn-outline btn-sm', 'Fetch newer / more');
        showMore.type = fetchMore.type = 'button';
        actions.append(showMore, fetchMore);
        const links = el(doc, 'div', 'film-quote-links');
        links.append(el(doc, 'span', '', 'Watch or hear in clips: '));
        for (const link of clipSearchLinks(word)) {
            const anchor = el(doc, 'a', '', link.label);
            anchor.href = link.url;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            links.append(anchor);
        }
        const credit = el(doc, 'small', 'film-quote-credit',
            'Excerpts from Wikiquote (CC BY-SA 4.0), sorted newest first when release years are available.');
        const stillNote = el(doc, 'small', 'film-quote-credit',
            'Film images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.');
        stillNote.hidden = true;
        section.append(controls, status, list, actions, links, credit, stillNote);

        function filtered() {
            const base = state.items.filter(item => {
                if (state.filter !== 'all' && item.kind !== state.filter) return false;
                if (state.era !== 'all' && yearBucket(item.year) !== state.era) return false;
                return true;
            });
            return state.sort === 'recent' ? sortByRecency(base) : base;
        }

        function render() {
            const matches = filtered();
            const shownItems = matches.slice(0, state.visibleLimit);
            list.replaceChildren();
            for (const item of shownItems) {
                const card = el(doc, 'article', 'film-quote-card');
                if (STILL_KINDS.has(item.kind)) {
                    const slot = el(doc, 'div', 'film-still');
                    card.append(slot);
                    watchStill(doc, slot, card, item, fetchImpl, shown => {
                        if (shown) stillNote.hidden = false;
                        else if (stillState.off) stillNote.textContent = 'Film images turn on when TMDB_API_KEY is set on the server.';
                        stillNote.hidden = !shown && !stillState.off;
                    });
                }
                const body = el(doc, 'div', 'film-quote-card-body');
                const meta = el(doc, 'div', 'film-quote-meta');
                meta.append(el(doc, 'span', 'related-resource-type', kindLabel(item.kind)));
                if (Number.isInteger(item.year)) {
                    meta.append(el(doc, 'span', 'ai-tag year', String(item.year)));
                }
                const quote = el(doc, 'blockquote');
                for (const segment of item.segments) {
                    quote.append(segment.match ? el(doc, 'mark', '', segment.text) : doc.createTextNode(segment.text));
                }
                const anchor = el(doc, 'a', 'related-resource-source', `${item.title} — Wikiquote`);
                anchor.href = item.sourceUrl;
                anchor.target = '_blank';
                anchor.rel = 'noopener noreferrer';
                body.append(meta, quote, anchor);
                card.append(body);
                list.append(card);
            }

            const counts = new Map();
            for (const item of state.items) counts.set(item.kind, (counts.get(item.kind) || 0) + 1);
            chips.replaceChildren();
            if (counts.size > 1) {
                const entries = [['all', 'All', state.items.length], ...[...counts].map(([key, count]) => [key, kindLabel(key), count])];
                for (const [key, label, count] of entries) {
                    const chip = el(doc, 'button', `film-quote-chip${state.filter === key ? ' active' : ''}`, `${label} (${count})`);
                    chip.type = 'button';
                    chip.addEventListener('click', () => {
                        state.filter = key;
                        state.visibleLimit = INITIAL_VISIBLE;
                        render();
                    });
                    chips.append(chip);
                }
            }

            const eraCounts = new Map();
            for (const item of state.items) {
                const bucket = yearBucket(item.year);
                if (bucket !== 'unknown') eraCounts.set(bucket, (eraCounts.get(bucket) || 0) + 1);
            }
            eraChips.replaceChildren();
            if (state.items.length > 1) {
                const sortBtn = el(doc, 'button', `film-quote-chip${state.sort === 'recent' ? ' active' : ''}`,
                    state.sort === 'recent' ? 'Sorted: Newest first' : 'Sorted: Best match');
                sortBtn.type = 'button';
                sortBtn.addEventListener('click', () => {
                    state.sort = state.sort === 'recent' ? 'relevance' : 'recent';
                    state.visibleLimit = INITIAL_VISIBLE;
                    render();
                });
                eraChips.append(sortBtn);
            }
            if (eraCounts.size > 0) {
                const eraLabels = [['all', 'All eras'], ['2020s', '2020s'], ['2010s', '2010s'], ['2000s', '2000s'], ['classic', 'Pre-2000']];
                for (const [key, label] of eraLabels) {
                    const count = key === 'all' ? state.items.length : (eraCounts.get(key) || 0);
                    if (key !== 'all' && count === 0) continue;
                    const chip = el(doc, 'button', `film-quote-chip${state.era === key ? ' active' : ''}`,
                        key === 'all' ? label : `${label} (${count})`);
                    chip.type = 'button';
                    chip.addEventListener('click', () => {
                        state.era = key;
                        state.visibleLimit = INITIAL_VISIBLE;
                        render();
                    });
                    eraChips.append(chip);
                }
            }

            const hiddenCount = Math.max(0, matches.length - shownItems.length);
            const exhausted = state.nextOffset === null;
            showMore.hidden = hiddenCount === 0;
            showMore.textContent = `Show ${Math.min(VISIBLE_STEP, hiddenCount)} more (${hiddenCount} ready)`;
            fetchMore.hidden = exhausted || hiddenCount > 0;
            fetchMore.disabled = showMore.disabled = state.loading;

            if (!state.loading) {
                if (!matches.length) {
                    status.textContent = exhausted
                        ? 'No matching quotes found on Wikiquote for this filter.'
                        : 'No quotes match this filter yet — try another era or fetch more.';
                } else {
                    status.textContent = `Showing ${shownItems.length} of ${matches.length} matched quote${matches.length === 1 ? '' : 's'}${exhausted ? '' : ' (more available on Wikiquote)'}.`;
                }
            }
        }

        async function loadPage() {
            const page = await fetchQuotePage(word, state.nextOffset, fetchImpl);
            state.items.push(...page.items);
            state.nextOffset = page.nextOffset;
            state.total = page.total;
        }

        async function run() {
            if (state.loading || state.nextOffset === null) return;
            state.loading = true;
            status.textContent = 'Loading quotes…';
            render();
            try {
                await loadPage();
            } catch (error) {
                status.textContent = `Could not reach Wikiquote (${error.message}). Try again.`;
            } finally {
                state.loading = false;
                render();
            }
        }

        showMore.addEventListener('click', () => {
            state.visibleLimit += VISIBLE_STEP;
            render();
        });
        fetchMore.addEventListener('click', () => run());
        showMore.hidden = fetchMore.hidden = true;
        run();
    }

    function autoHydrate(doc) {
        const scan = () => doc.querySelectorAll('.film-quotes[data-word]:not([data-ready])').forEach(section => hydrate(section));
        scan();
        new MutationObserver(scan).observe(doc.body || doc.documentElement, { childList: true, subtree: true });
    }

    return { parseSnippet, classifyCategories, searchUrl, fetchQuotePage, clipSearchLinks, cleanTitle, extractYear, yearBucket, sortByRecency, hydrate, autoHydrate };
}));
