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

    async function fetchCategoryKinds(titles, fetchImpl) {
        const kinds = new Map();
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
            for (const [title, list] of categories) kinds.set(title, classifyCategories(list));
        }
        return kinds;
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
        let kinds = new Map();
        try {
            kinds = await fetchCategoryKinds(hits.map(hit => hit.title), fetchImpl);
        } catch (error) {
            if (typeof console !== 'undefined') console.warn('Wikiquote category lookup failed:', error);
        }
        const items = hits.map(hit => ({
            title: hit.title,
            kind: kinds.get(hit.title) || 'other',
            segments: parseSnippet(hit.snippet),
            sourceUrl: `https://en.wikiquote.org/wiki/${encodeURIComponent(hit.title.replace(/\s+/g, '_'))}`
        })).filter(item => item.segments.some(segment => segment.match));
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
        if (images.length > 1) {
            const strip = el(doc, 'div', 'film-still-strip');
            images.slice(0, 6).forEach(url => {
                const thumb = el(doc, 'button', 'film-still-thumb');
                thumb.type = 'button';
                thumb.setAttribute('aria-label', 'Show this scene');
                const img = el(doc, 'img');
                img.src = url;
                img.alt = '';
                img.loading = 'lazy';
                thumb.append(img);
                thumb.addEventListener('click', () => { main.src = url; });
                strip.append(thumb);
            });
            slot.append(strip);
        }
        const pageUrl = safeImage(still.pageUrl, 'www.themoviedb.org');
        const label = `${still.title || ''}${still.year ? ` (${still.year})` : ''}`.trim();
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
            slot.append(caption);
        }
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

    function hydrate(section, fetchImpl = globalThis.fetch) {
        if (section.dataset.ready) return;
        section.dataset.ready = '1';
        const doc = section.ownerDocument;
        const word = section.dataset.word || '';
        const state = { items: [], nextOffset: 0, total: 0, filter: 'all', loading: false };

        const chips = el(doc, 'div', 'film-quote-filters');
        const list = el(doc, 'div', 'film-quote-list');
        const status = el(doc, 'p', 'film-quote-status', 'Searching film, TV and anime quotes…');
        status.setAttribute('role', 'status');
        const actions = el(doc, 'div', 'film-quote-actions');
        const more = el(doc, 'button', 'btn btn-outline', 'Load more');
        const all = el(doc, 'button', 'btn btn-outline', 'Load all');
        more.type = all.type = 'button';
        actions.append(more, all);
        const links = el(doc, 'div', 'film-quote-links');
        links.append(el(doc, 'span', '', 'Watch or hear it in clips: '));
        for (const link of clipSearchLinks(word)) {
            const anchor = el(doc, 'a', '', link.label);
            anchor.href = link.url;
            anchor.target = '_blank';
            anchor.rel = 'noopener noreferrer';
            links.append(anchor);
        }
        const credit = el(doc, 'small', 'film-quote-credit',
            'Excerpts from Wikiquote, licensed CC BY-SA 4.0. Open a title for the full quote and contributors.');
        const stillNote = el(doc, 'small', 'film-quote-credit',
            'Film images from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.');
        stillNote.hidden = true;
        section.append(chips, status, list, actions, links, credit, stillNote);

        function visible() {
            return state.filter === 'all' ? state.items : state.items.filter(item => item.kind === state.filter);
        }

        function render() {
            list.replaceChildren();
            for (const item of visible()) {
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
                card.append(el(doc, 'span', 'related-resource-type', kindLabel(item.kind)));
                const quote = el(doc, 'blockquote');
                for (const segment of item.segments) {
                    quote.append(segment.match ? el(doc, 'mark', '', segment.text) : doc.createTextNode(segment.text));
                }
                const anchor = el(doc, 'a', 'related-resource-source', `${item.title} — Wikiquote`);
                anchor.href = item.sourceUrl;
                anchor.target = '_blank';
                anchor.rel = 'noopener noreferrer';
                card.append(quote, anchor);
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
                    chip.addEventListener('click', () => { state.filter = key; render(); });
                    chips.append(chip);
                }
            }
            const exhausted = state.nextOffset === null;
            more.hidden = all.hidden = exhausted;
            more.disabled = all.disabled = state.loading;
            if (!state.loading) {
                status.textContent = state.items.length
                    ? `${state.items.length} quote excerpt${state.items.length === 1 ? '' : 's'} found${exhausted ? '' : ' so far'}.`
                    : (exhausted ? 'No film, TV or anime quotes containing this word were found on Wikiquote.' : status.textContent);
            }
        }

        async function loadPage() {
            const page = await fetchQuotePage(word, state.nextOffset, fetchImpl);
            state.items.push(...page.items);
            state.nextOffset = page.nextOffset;
            state.total = page.total;
        }

        async function run(untilDone) {
            if (state.loading || state.nextOffset === null) return;
            state.loading = true;
            status.textContent = 'Loading more quotes…';
            render();
            try {
                do {
                    await loadPage();
                    render();
                } while (untilDone && state.nextOffset !== null);
            } catch (error) {
                status.textContent = `Could not reach Wikiquote (${error.message}). Try again.`;
            } finally {
                state.loading = false;
                render();
            }
        }

        more.addEventListener('click', () => run(false));
        all.addEventListener('click', () => run(true));
        more.hidden = all.hidden = true;
        run(false);
    }

    function autoHydrate(doc) {
        const scan = () => doc.querySelectorAll('.film-quotes[data-word]:not([data-ready])').forEach(section => hydrate(section));
        scan();
        new MutationObserver(scan).observe(doc.body || doc.documentElement, { childList: true, subtree: true });
    }

    return { parseSnippet, classifyCategories, searchUrl, fetchQuotePage, clipSearchLinks, cleanTitle, hydrate, autoHydrate };
}));
