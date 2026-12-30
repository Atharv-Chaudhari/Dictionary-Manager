/*
 * Extra learning material for a word, fetched live from open, CORS-enabled sources
 * (nothing here is scraped and nothing is saved, so the sync schema is unchanged):
 *
 *   Related words   Datamuse        synonyms, antonyms, similar, associated, collocations, rhymes
 *   Real sentences  Tatoeba         community example sentences (CC BY / CC0, credited)
 *   Deep dive       Wiktionary      etymology, derived terms, quotations, translations, usage notes
 *   Media           Wikimedia Commons  open-licensed videos, SVGs, GIFs and images (credited)
 *   Server tools    /api/discover   GIFs (GIPHY), movie/TV/anime clips (YouTube embeds), web and image
 *                                   search (Brave) -- each switches on when its key is set on the server
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else {
        root.WordExtras = api;
        if (root.document) api.autoHydrate(root.document);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    const TIMEOUT_MS = 10000;
    const MAX_WORD_LENGTH = 100;
    const MEDIA_HOSTS = ['upload.wikimedia.org', 'commons.wikimedia.org'];

    const DATAMUSE_GROUPS = [
        { key: 'syn', rel: 'rel_syn', label: 'Synonyms' },
        { key: 'ant', rel: 'rel_ant', label: 'Antonyms' },
        { key: 'ml', rel: 'ml', label: 'Similar in meaning' },
        { key: 'trg', rel: 'rel_trg', label: 'Often used alongside' },
        { key: 'jjb', rel: 'rel_jjb', label: 'Adjectives that describe it' },
        { key: 'jja', rel: 'rel_jja', label: 'Nouns it describes' },
        { key: 'bgb', rel: 'rel_bgb', label: 'Often comes before' },
        { key: 'bga', rel: 'rel_bga', label: 'Often comes after' },
        { key: 'gen', rel: 'rel_spc', label: 'Broader terms' },
        { key: 'spc', rel: 'rel_gen', label: 'More specific terms' },
        { key: 'rhy', rel: 'rel_rhy', label: 'Rhymes' }
    ];

    const WIKTIONARY_SECTIONS = /^(etymology|pronunciation|alternative forms|usage notes|synonyms|antonyms|hypernyms|hyponyms|derived terms|related terms|descendants|translations|quotations|see also|collocations)\b/i;

    // ---- Shared helpers -----------------------------------------------------

    async function getJson(url, fetchImpl) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
        try {
            const response = await fetchImpl(url, { signal: controller.signal });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.json();
        } catch (error) {
            throw new Error(error.name === 'AbortError' ? 'request timed out' : error.message);
        } finally {
            clearTimeout(timer);
        }
    }

    function cleanWord(word) {
        return String(word || '').trim().slice(0, MAX_WORD_LENGTH);
    }

    function plainText(html) {
        return String(html || '')
            .replace(/<[^>]*>/g, '')
            .replace(/&(quot|#0?39|amp|lt|gt|nbsp);/g, (_, name) => ({ quot: '"', '#039': "'", '#39': "'", amp: '&', lt: '<', gt: '>', nbsp: ' ' }[name]))
            .replace(/\s+/g, ' ')
            .trim();
    }

    function safeUrl(value, hosts) {
        if (typeof value !== 'string' || value.length > 2048) return '';
        try {
            const url = new URL(value);
            return url.protocol === 'https:' && hosts.includes(url.hostname) ? url.href : '';
        } catch {
            return '';
        }
    }

    // ---- Datamuse -------------------------------------------------------------

    function datamuseUrl(rel, word, max = 1000) {
        const query = rel === 'ml' ? 'ml' : rel;
        return `https://api.datamuse.com/words?${query}=${encodeURIComponent(word)}&max=${max}`;
    }

    function parseDatamuse(data) {
        const seen = new Set();
        const words = [];
        for (const item of Array.isArray(data) ? data : []) {
            const text = typeof item?.word === 'string' ? item.word.trim() : '';
            const key = text.toLocaleLowerCase();
            if (text && !seen.has(key)) {
                seen.add(key);
                words.push(text);
            }
        }
        return words;
    }

    /** Resolves to [{key,label,words}] for every group that has results; failed groups are skipped. */
    async function fetchRelatedWords(word, fetchImpl = globalThis.fetch, groups = DATAMUSE_GROUPS) {
        const term = cleanWord(word);
        if (!term) return [];
        const settled = await Promise.allSettled(groups.map(group => getJson(datamuseUrl(group.rel, term), fetchImpl)));
        if (settled.every(result => result.status === 'rejected')) throw new Error('Datamuse is unavailable');
        return groups
            .map((group, index) => ({
                key: group.key,
                label: group.label,
                words: settled[index].status === 'fulfilled'
                    ? parseDatamuse(settled[index].value).filter(w => w.toLocaleLowerCase() !== term.toLocaleLowerCase())
                    : []
            }))
            .filter(group => group.words.length);
    }

    /** Top synonyms and antonyms, shaped for the saved dictionary entry (<= 20 each). */
    async function fetchSynonymsAndAntonyms(word, fetchImpl = globalThis.fetch) {
        try {
            const groups = await fetchRelatedWords(word, fetchImpl, DATAMUSE_GROUPS.slice(0, 2));
            const pick = key => (groups.find(group => group.key === key)?.words || []).filter(w => w.length <= 100).slice(0, 20);
            return { synonyms: pick('syn'), antonyms: pick('ant') };
        } catch {
            return { synonyms: [], antonyms: [] };
        }
    }

    // ---- Tatoeba --------------------------------------------------------------

    function tatoebaUrl(word, page = 1) {
        const params = new URLSearchParams({ from: 'eng', query: word, sort: 'relevance', orphans: 'no', unapproved: 'no', page: String(page) });
        return `https://tatoeba.org/en/api_v0/search?${params}`;
    }

    function parseTatoeba(data, page = 1) {
        const items = (Array.isArray(data?.results) ? data.results : [])
            .filter(sentence => sentence && typeof sentence.text === 'string' && sentence.text.trim() && Number.isInteger(sentence.id))
            .map(sentence => ({
                text: sentence.text.trim(),
                license: typeof sentence.license === 'string' ? sentence.license : '',
                sourceUrl: `https://tatoeba.org/en/sentences/show/${sentence.id}`
            }));
        const paging = data?.paging?.Sentences;
        const hasNext = Boolean(paging?.nextPage);
        return { items, next: hasNext ? page + 1 : null };
    }

    async function fetchSentences(word, page = 1, fetchImpl = globalThis.fetch) {
        const term = cleanWord(word);
        if (!term) return { items: [], next: null };
        return parseTatoeba(await getJson(tatoebaUrl(term, page), fetchImpl), page);
    }

    // ---- Wiktionary deep dive --------------------------------------------------

    function wiktionaryUrl(word) {
        const params = new URLSearchParams({
            action: 'query', prop: 'extracts', explaintext: '1', exsectionformat: 'wiki',
            titles: word, redirects: '1', format: 'json', formatversion: '2', origin: '*'
        });
        return `https://en.wiktionary.org/w/api.php?${params}`;
    }

    /** Splits a plain-text extract into the English entry's useful sections. */
    function parseWiktionaryExtract(extract) {
        const text = typeof extract === 'string' ? extract : '';
        const heading = /^(={2,6})[ \t]*(.+?)[ \t]*\1[ \t]*$/gm;
        const marks = [];
        let found;
        while ((found = heading.exec(text)) !== null) {
            marks.push({ level: found[1].length, name: found[2], start: found.index, bodyStart: heading.lastIndex });
        }
        const englishIndex = marks.findIndex(mark => mark.level === 2 && /^english$/i.test(mark.name));
        if (englishIndex < 0) return [];
        const sections = [];
        for (let i = englishIndex + 1; i < marks.length; i += 1) {
            if (marks[i].level === 2) break;
            const body = text.slice(marks[i].bodyStart, i + 1 < marks.length ? marks[i + 1].start : text.length).trim();
            if (body && WIKTIONARY_SECTIONS.test(marks[i].name)) sections.push({ title: marks[i].name, body });
        }
        return sections;
    }

    async function fetchWiktionaryDetails(word, fetchImpl = globalThis.fetch) {
        const term = cleanWord(word);
        if (!term) return [];
        const data = await getJson(wiktionaryUrl(term), fetchImpl);
        const page = data?.query?.pages?.[0];
        if (!page || page.missing) return [];
        return parseWiktionaryExtract(page.extract);
    }

    // ---- Wikimedia Commons media ----------------------------------------------

    const MEDIA_KINDS = {
        video: { label: 'Videos', filter: 'filetype:video', accepts: mime => /^video\//.test(mime) || mime === 'application/ogg' },
        svg: { label: 'SVG graphics', filter: 'filetype:drawing', accepts: mime => mime === 'image/svg+xml' },
        image: { label: 'GIFs & images', filter: 'filetype:bitmap', accepts: mime => /^image\//.test(mime) && mime !== 'image/svg+xml' }
    };

    function commonsUrl(word, kind, offset = 0) {
        const params = new URLSearchParams({
            action: 'query', generator: 'search', gsrsearch: `${word} ${MEDIA_KINDS[kind].filter}`,
            gsrnamespace: '6', gsrlimit: '30', gsroffset: String(offset),
            prop: 'imageinfo', iiprop: 'url|mime|extmetadata', iiurlwidth: '480',
            format: 'json', formatversion: '2', origin: '*'
        });
        return `https://commons.wikimedia.org/w/api.php?${params}`;
    }

    function openLicense(metadata) {
        const license = plainText(metadata.LicenseShortName?.value);
        const restrictions = plainText(metadata.Restrictions?.value);
        const creativeCommons = /creative commons|cc\s*[-]?by|cc0/i.test(license)
            && !/non.?commercial|no.?derivatives|cc.?by.?nc|cc.?by.?nd/i.test(license);
        const publicDomain = /public domain/i.test(license) && metadata.Copyrighted?.value === 'False';
        return (creativeCommons || publicDomain) && !restrictions ? license : '';
    }

    function parseCommons(data, kind) {
        const accepts = MEDIA_KINDS[kind].accepts;
        const pages = (Array.isArray(data?.query?.pages) ? data.query.pages : [])
            .slice().sort((a, b) => (a.index || 0) - (b.index || 0));
        const items = [];
        for (const page of pages) {
            const info = page.imageinfo?.[0];
            if (!info || !accepts(info.mime || '')) continue;
            const metadata = info.extmetadata || {};
            const license = openLicense(metadata);
            const url = safeUrl(info.url, MEDIA_HOSTS);
            const sourceUrl = safeUrl(info.descriptionurl, MEDIA_HOSTS);
            if (!license || !url || !sourceUrl) continue;
            items.push({
                kind,
                mime: info.mime,
                title: String(page.title || '').replace(/^File:/i, '').slice(0, 200),
                url,
                thumbUrl: safeUrl(info.thumburl, MEDIA_HOSTS),
                sourceUrl,
                license,
                artist: plainText(metadata.Artist?.value || metadata.Credit?.value).slice(0, 180)
            });
        }
        const next = data?.continue?.gsroffset;
        return { items, next: Number.isFinite(next) ? next : null };
    }

    async function fetchMedia(word, kind, offset = 0, fetchImpl = globalThis.fetch) {
        const term = cleanWord(word);
        if (!term) return { items: [], next: null };
        return parseCommons(await getJson(commonsUrl(term, kind, offset), fetchImpl), kind);
    }

    // ---- Server tools (/api/discover) -----------------------------------------

    function apiBase() {
        return String(globalThis.DICTIONARY_API_URL || '/api').replace(/\/$/, '');
    }

    /** Calls the server-side web tool. Throws an Error with .disabled = true when the key is not set. */
    async function discover(type, query, cursor = '', fetchImpl = globalThis.fetch, extra = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
            const response = await fetchImpl(`${apiBase()}/discover`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type, query, ...(cursor ? { cursor } : {}), ...extra }),
                signal: controller.signal
            });
            let data = null;
            try { data = await response.json(); } catch { data = null; }
            if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
            if (data?.enabled === false) {
                const error = new Error(data.reason || 'This source is not switched on.');
                error.disabled = true;
                throw error;
            }
            return { items: Array.isArray(data?.items) ? data.items : [], next: data?.next ?? null };
        } catch (error) {
            if (error.name === 'AbortError') throw new Error('request timed out');
            throw error;
        } finally {
            clearTimeout(timer);
        }
    }

    // ---- Browser UI -----------------------------------------------------------

    function el(doc, tag, className, text) {
        const node = doc.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;
        return node;
    }

    /** A <details> block whose content loads the first time it opens. */
    function lazySection(doc, title, icon, load, openByDefault = false) {
        const details = el(doc, 'details', 'word-extra');
        const summary = el(doc, 'summary');
        const i = el(doc, 'i', `fas ${icon}`);
        i.setAttribute('aria-hidden', 'true');
        summary.append(i, doc.createTextNode(` ${title}`));
        const body = el(doc, 'div', 'word-extra-body');
        details.append(summary, body);
        let started = false;
        const start = () => {
            if (started || !details.open) return;
            started = true;
            load(body);
        };
        details.addEventListener('toggle', start);
        if (openByDefault) { details.open = true; start(); }
        return details;
    }

    function status(doc, body, text) {
        let node = body.querySelector(':scope > .word-extra-status');
        if (!node) {
            node = el(doc, 'p', 'word-extra-status');
            node.setAttribute('role', 'status');
            body.prepend(node);
        }
        node.textContent = text;
    }

    /** Wires a paged list with clean client-side windowing so grids never drag vertically. */
    function pagedList(doc, body, fetchPage, renderItem, noun, firstCursor = 0, pageStep = 8) {
        const list = el(doc, 'div', 'word-extra-list');
        const actions = el(doc, 'div', 'film-quote-actions');
        const more = el(doc, 'button', 'btn btn-outline btn-sm', 'Show more');
        more.type = 'button';
        more.hidden = true;
        actions.append(more);
        body.append(list, actions);
        const state = { cursor: firstCursor, buffered: [], shown: 0, loading: false };

        function flush(count) {
            const next = state.buffered.slice(state.shown, state.shown + count);
            for (const item of next) list.append(renderItem(item));
            state.shown += next.length;
        }

        function updateUi() {
            const remainingBuffered = state.buffered.length - state.shown;
            more.hidden = remainingBuffered === 0 && state.cursor === null;
            if (remainingBuffered > 0) {
                more.textContent = `Show ${Math.min(pageStep, remainingBuffered)} more`;
            } else if (state.cursor !== null) {
                more.textContent = `Load more ${noun}`;
            }
            const label = state.buffered.length === 1 && !noun.includes('&') ? noun.replace(/s$/, '') : noun;
            status(doc, body, state.buffered.length
                ? `Showing ${state.shown} of ${state.buffered.length} ${label}${state.cursor === null ? '' : ' (more available)'}.`
                : (state.cursor === null ? `No ${noun} found.` : `No ${noun} on this page yet — try Load more.`));
        }

        async function loadNext() {
            if (state.loading || state.cursor === null) return;
            state.loading = true;
            more.disabled = true;
            status(doc, body, `Loading ${noun}…`);
            try {
                const page = await fetchPage(state.cursor);
                state.buffered.push(...page.items);
                state.cursor = page.next;
                flush(pageStep);
                updateUi();
            } catch (error) {
                if (error.disabled) {
                    state.cursor = null;
                    status(doc, body, error.message);
                } else {
                    status(doc, body, `Could not load ${noun} (${error.message}). Try again.`);
                }
            } finally {
                state.loading = false;
                more.disabled = false;
                if (state.cursor === null && state.shown >= state.buffered.length) more.hidden = true;
            }
        }

        more.addEventListener('click', () => {
            if (state.buffered.length > state.shown) {
                flush(pageStep);
                updateUi();
            } else {
                loadNext();
            }
        });
        loadNext();
    }

    function chipGroup(doc, group) {
        const wrap = el(doc, 'div', 'word-extra-group');
        wrap.append(el(doc, 'h4', '', `${group.label} (${group.words.length})`));
        const chips = el(doc, 'div', 'word-extra-chips');
        const INITIAL = 16;
        const build = limit => {
            chips.replaceChildren(...group.words.slice(0, limit).map(w => el(doc, 'span', 'word-extra-chip', w)));
            if (group.words.length > limit) {
                const toggle = el(doc, 'button', 'film-quote-chip', `Show all ${group.words.length}`);
                toggle.type = 'button';
                toggle.addEventListener('click', () => build(Infinity));
                chips.append(toggle);
            }
        };
        build(INITIAL);
        wrap.append(chips);
        return wrap;
    }

    function mediaNode(doc, item) {
        const card = el(doc, 'figure', `word-extra-media${item.kind === 'svg' ? ' is-svg' : ''}`);
        const frame = el(doc, 'div', 'media-frame');
        if (item.kind === 'video') {
            const video = el(doc, 'video');
            video.controls = true;
            video.preload = 'none';
            video.src = item.url;
            if (item.thumbUrl) video.poster = item.thumbUrl;
            frame.append(video);
        } else {
            const img = el(doc, 'img');
            img.src = item.kind === 'svg' ? item.url : (item.mime === 'image/gif' ? item.url : (item.thumbUrl || item.url));
            img.alt = item.title;
            img.loading = 'lazy';
            frame.append(img);
        }
        const caption = el(doc, 'figcaption');
        const link = el(doc, 'a', '', item.title);
        link.href = item.sourceUrl;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        caption.append(link, doc.createTextNode(` · ${item.artist ? `${item.artist} · ` : ''}${item.license}`));
        card.append(frame, caption);
        return card;
    }

    const GIPHY_HOSTS = ['giphy.com'];

    function externalLink(doc, text, url, className) {
        const anchor = el(doc, 'a', className || '', text);
        anchor.href = url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        return anchor;
    }

    function gifNode(doc, item) {
        const gif = safeUrl(item.gif, GIPHY_HOSTS);
        const page = safeUrl(item.pageUrl, GIPHY_HOSTS);
        const card = el(doc, 'figure', 'word-extra-media');
        if (!gif || !page) return card;
        const img = el(doc, 'img');
        img.src = gif;
        img.alt = item.title || 'GIF';
        img.loading = 'lazy';
        const link = externalLink(doc, '', page);
        link.append(img);
        const caption = el(doc, 'figcaption');
        caption.append(doc.createTextNode(`via GIPHY${item.user ? ` · ${item.user}` : ''}`));
        card.append(link, caption);
        return card;
    }

    function clipNode(doc, item) {
        const card = el(doc, 'figure', 'word-extra-media word-extra-clip');
        const id = /^[\w-]{11}$/.test(item.id || '') ? item.id : '';
        const thumb = safeUrl(item.thumb, ['ytimg.com']);
        if (!id) return card;
        const play = el(doc, 'button', 'word-extra-play');
        play.type = 'button';
        play.setAttribute('aria-label', `Play ${item.title || 'clip'}`);
        if (thumb) {
            const img = el(doc, 'img');
            img.src = thumb;
            img.alt = '';
            img.loading = 'lazy';
            play.append(img);
        }
        const icon = el(doc, 'span', 'word-extra-play-icon', '▶');
        icon.setAttribute('aria-hidden', 'true');
        play.append(icon);
        play.addEventListener('click', () => {
            const frame = el(doc, 'iframe');
            frame.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
            frame.title = item.title || 'Video clip';
            frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
            frame.allowFullscreen = true;
            frame.referrerPolicy = 'strict-origin-when-cross-origin';
            play.replaceWith(frame);
        });
        const caption = el(doc, 'figcaption');
        caption.append(
            doc.createTextNode(`${item.title || 'Clip'}${item.channel ? ` · ${item.channel} · ` : ' · '}`),
            externalLink(doc, 'YouTube', `https://www.youtube.com/watch?v=${id}`)
        );
        card.append(play, caption);
        return card;
    }

    function webNode(doc, item) {
        const card = el(doc, 'article', 'word-extra-web');
        const text = el(doc, 'div');
        text.append(
            externalLink(doc, item.title, item.url, 'word-extra-web-title'),
            el(doc, 'small', 'word-extra-web-host', item.host || ''),
            el(doc, 'p', '', item.description || '')
        );
        const thumb = safeUrl(item.thumb, ['brave.com']);
        if (thumb) {
            const img = el(doc, 'img');
            img.src = thumb;
            img.alt = '';
            img.loading = 'lazy';
            card.append(img);
        }
        card.append(text);
        return card;
    }

    function pictureNode(doc, item) {
        const card = el(doc, 'figure', 'word-extra-media');
        const thumb = safeUrl(item.thumb, ['brave.com']);
        if (!thumb || !item.pageUrl) return card;
        const img = el(doc, 'img');
        img.src = thumb;
        img.alt = item.title || '';
        img.loading = 'lazy';
        const link = externalLink(doc, '', item.pageUrl);
        link.append(img);
        const caption = el(doc, 'figcaption');
        caption.append(doc.createTextNode(item.host || 'Source'));
        card.append(link, caption);
        return card;
    }

    /** Preset chips above a holder that is rebuilt whenever a chip is picked. */
    function chipped(doc, body, presets, build) {
        const chips = el(doc, 'div', 'film-quote-filters');
        const holder = el(doc, 'div', 'word-extra-holder');
        body.append(chips, holder);
        const select = preset => {
            for (const chip of chips.children) chip.classList.toggle('active', chip.dataset.label === preset.label);
            holder.replaceChildren();
            build(holder, preset);
        };
        for (const preset of presets) {
            const chip = el(doc, 'button', 'film-quote-chip', preset.label);
            chip.type = 'button';
            chip.dataset.label = preset.label;
            chip.addEventListener('click', () => select(preset));
            chips.append(chip);
        }
        select(presets[0]);
        return { holder, select };
    }

    function hydrate(section, fetchImpl = globalThis.fetch, options = {}) {
        if (section.dataset.ready) return;
        section.dataset.ready = '1';
        const doc = section.ownerDocument;
        const word = section.dataset.word || '';

        section.append(
            lazySection(doc, 'Related words, synonyms & antonyms', 'fa-diagram-project', async body => {
                status(doc, body, 'Loading related words…');
                try {
                    const groups = await fetchRelatedWords(word, fetchImpl);
                    status(doc, body, groups.length ? 'Source: Datamuse.' : 'No related words found.');
                    for (const group of groups) body.append(chipGroup(doc, group));
                } catch (error) {
                    status(doc, body, `Could not load related words (${error.message}).`);
                }
            }, true),
            lazySection(doc, 'Real example sentences', 'fa-comments', body => {
                pagedList(doc, body, page => fetchSentences(word, page, fetchImpl), item => {
                    const row = el(doc, 'blockquote', 'word-extra-sentence', item.text);
                    const link = el(doc, 'a', '', ` Tatoeba${item.license ? ` · ${item.license}` : ''}`);
                    link.href = item.sourceUrl;
                    link.target = '_blank';
                    link.rel = 'noopener noreferrer';
                    row.append(link);
                    return row;
                }, 'example sentences', 1);
            }),
            lazySection(doc, 'Etymology, derived terms, quotations & usage', 'fa-book-open', async body => {
                status(doc, body, 'Loading Wiktionary…');
                try {
                    const details = await fetchWiktionaryDetails(word, fetchImpl);
                    status(doc, body, details.length ? 'Source: Wiktionary (CC BY-SA).' : 'No extra Wiktionary details found.');
                    for (const part of details) {
                        const block = el(doc, 'details', 'word-extra-sub');
                        block.append(el(doc, 'summary', '', part.title), el(doc, 'p', 'word-extra-prose', part.body));
                        if (/^(etymology|usage notes)/i.test(part.title)) block.open = true;
                        body.append(block);
                    }
                } catch (error) {
                    status(doc, body, `Could not load Wiktionary (${error.message}).`);
                }
            }),
            ...Object.entries(MEDIA_KINDS).map(([kind, config]) => lazySection(doc, `${config.label} (open licence)`, kind === 'video' ? 'fa-film' : 'fa-images', body => {
                pagedList(doc, body, offset => fetchMedia(word, kind, offset, fetchImpl), item => mediaNode(doc, item), config.label.toLowerCase());
            }))
        );

        const quoted = `"${word}"`;
        section.append(
            lazySection(doc, 'Movie, TV & anime clips (YouTube)', 'fa-clapperboard', body => {
                const presets = [
                    { label: 'Movie scenes', q: `${quoted} movie scene`, sort: 'recent' },
                    { label: 'TV scenes', q: `${quoted} tv show scene`, sort: 'recent' },
                    { label: 'Anime scenes', q: `${quoted} anime scene`, sort: 'recent' },
                    { label: 'Speeches & talks', q: `${quoted} speech`, sort: 'recent' },
                    { label: 'Classic films', q: `${quoted} movie scene`, sort: '' }
                ];
                chipped(doc, body, presets, (holder, preset) =>
                    pagedList(doc, holder, cursor => discover('videos', preset.q, cursor, fetchImpl, preset.sort ? { sort: preset.sort } : {}), item => clipNode(doc, item), 'clips', '', 6));
                body.append(el(doc, 'small', 'film-quote-credit', 'Recent presets focus on clips from the last 5 years. Clips play inside YouTube\u2019s own embedded player.'));
            }),
            lazySection(doc, 'Animated GIFs (GIPHY)', 'fa-face-grin-tears', body => {
                pagedList(doc, body, cursor => discover('gifs', word, cursor, fetchImpl), item => gifNode(doc, item), 'GIFs', '');
                body.append(el(doc, 'small', 'film-quote-credit', 'Powered by GIPHY.'));
            }),
            lazySection(doc, 'Pictures from the web', 'fa-image', body => {
                const presets = [
                    { label: 'Pictures', q: word },
                    { label: 'Movie scenes', q: `${word} movie scene` },
                    { label: 'Anime', q: `${word} anime` },
                    { label: 'Illustrations', q: `${word} illustration meaning` }
                ];
                chipped(doc, body, presets, (holder, preset) =>
                    pagedList(doc, holder, cursor => discover('images', preset.q, cursor, fetchImpl), item => pictureNode(doc, item), 'pictures', ''));
                body.append(el(doc, 'small', 'film-quote-credit', 'Thumbnails from Brave Search. Each links to the page it came from, where its licence applies.'));
            }),
            lazySection(doc, 'Search the web for this word', 'fa-globe', body => {
                const form = el(doc, 'form', 'word-extra-search');
                const input = el(doc, 'input');
                input.type = 'search';
                input.value = `${word} `;
                input.placeholder = `Ask anything about \u201c${word}\u201d\u2026`;
                input.setAttribute('aria-label', 'Web search');
                const go = el(doc, 'button', 'btn btn-primary', 'Search');
                go.type = 'submit';
                form.append(input, go);
                body.append(form);
                const presets = [
                    { label: 'Meaning & usage', q: `${word} meaning usage examples` },
                    { label: 'Idioms & proverbs', q: `${word} idiom proverb` },
                    { label: 'Movie & TV quotes', q: `${quoted} movie quotes dialogue` },
                    { label: 'Memory tricks', q: `${word} mnemonic how to remember` },
                    { label: 'Word origin', q: `${word} word origin etymology` }
                ];
                const run = (holder, query) =>
                    pagedList(doc, holder, cursor => discover('web', query, cursor, fetchImpl), item => webNode(doc, item), 'web results', '');
                const { holder } = chipped(doc, body, presets, (target, preset) => {
                    input.value = preset.q;
                    run(target, preset.q);
                });
                form.addEventListener('submit', event => {
                    event.preventDefault();
                    const query = input.value.trim();
                    if (!query) return;
                    for (const chip of body.querySelectorAll('.film-quote-chip')) chip.classList.remove('active');
                    holder.replaceChildren();
                    run(holder, query.slice(0, 150));
                });
                body.append(el(doc, 'small', 'film-quote-credit', 'Web results come from Brave Search. Open a result for the full page.'));
            })
        );
    }

    function autoHydrate(doc) {
        const scan = () => doc.querySelectorAll('.word-extras[data-word]:not([data-ready])').forEach(section => hydrate(section));
        scan();
        new MutationObserver(scan).observe(doc.body || doc.documentElement, { childList: true, subtree: true });
    }

    return {
        datamuseUrl, parseDatamuse, fetchRelatedWords, fetchSynonymsAndAntonyms,
        tatoebaUrl, parseTatoeba, fetchSentences,
        parseWiktionaryExtract, fetchWiktionaryDetails,
        commonsUrl, parseCommons, fetchMedia,
        discover,
        hydrate, autoHydrate
    };
}));
