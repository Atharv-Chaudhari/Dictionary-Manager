const assert = require('node:assert/strict');
const test = require('node:test');
const FilmQuotes = require('../public/film-quotes.js');

test('parseSnippet splits highlighted matches and decodes entities', () => {
    const segments = FilmQuotes.parseSnippet('He said &quot;<span class="searchmatch">serendipity</span>&quot; &amp; <b>left</b>');
    assert.deepEqual(segments, [
        { text: 'He said "', match: false },
        { text: 'serendipity', match: true },
        { text: '" & left', match: false }
    ]);
});

test('parseSnippet never returns markup', () => {
    const segments = FilmQuotes.parseSnippet('<img src=x onerror=alert(1)><span class="searchmatch">a</span>');
    assert.ok(segments.every(segment => !segment.text.includes('<')));
});

test('classifyCategories labels films, TV, anime and games', () => {
    assert.equal(FilmQuotes.classifyCategories(['Category:1999 films']), 'film');
    assert.equal(FilmQuotes.classifyCategories(['Category:American television series']), 'tv');
    assert.equal(FilmQuotes.classifyCategories(['Category:Anime and manga']), 'anime');
    assert.equal(FilmQuotes.classifyCategories(['Category:Video games']), 'game');
    assert.equal(FilmQuotes.classifyCategories(['Category:American film directors']), 'other');
    assert.equal(FilmQuotes.classifyCategories([]), 'other');
});

function mockFetch(pages) {
    const calls = [];
    const impl = async url => {
        calls.push(String(url));
        const parsed = new URL(url);
        const params = parsed.searchParams;
        if (params.get('list') === 'search') {
            const offset = Number(params.get('sroffset'));
            const page = pages[offset];
            return { ok: true, json: async () => ({
                ...(page.next !== undefined ? { continue: { sroffset: page.next } } : {}),
                query: { searchinfo: { totalhits: 3 }, search: page.hits }
            }) };
        }
        return { ok: true, json: async () => ({ query: { pages: params.get('titles').split('|').map(title => ({
            title,
            categories: [{ title: title === 'Some Film' ? 'Category:2001 films' : 'Category:Quotes' }]
        })) } }) };
    };
    return { impl, calls };
}

test('fetchQuotePage returns classified excerpts and the next offset', async () => {
    const { impl, calls } = mockFetch({
        0: { next: 50, hits: [
            { title: 'Some Film', snippet: 'a <span class="searchmatch">word</span> here' },
            { title: 'No Match', snippet: 'nothing highlighted' }
        ] }
    });
    const page = await FilmQuotes.fetchQuotePage('word', 0, impl);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].kind, 'film');
    assert.equal(page.items[0].sourceUrl, 'https://en.wikiquote.org/wiki/Some_Film');
    assert.equal(page.nextOffset, 50);
    assert.match(calls[0], /srsearch=%22word%22/);
});

test('fetchQuotePage reports exhaustion when there is no continuation', async () => {
    const { impl } = mockFetch({ 50: { hits: [{ title: 'Last', snippet: '<span class="searchmatch">w</span>' }] } });
    const page = await FilmQuotes.fetchQuotePage('w', 50, impl);
    assert.equal(page.nextOffset, null);
    assert.equal(page.items[0].kind, 'other');
});

test('quotes survive a failing category lookup', async () => {
    const impl = async url => {
        if (new URL(url).searchParams.get('list') === 'search') {
            return { ok: true, json: async () => ({ query: { search: [{ title: 'T', snippet: '<span class="searchmatch">x</span>' }] } }) };
        }
        return { ok: false, status: 500, json: async () => ({}) };
    };
    const page = await FilmQuotes.fetchQuotePage('x', 0, impl);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].kind, 'other');
});

test('clip links are URL-encoded', () => {
    const links = FilmQuotes.clipSearchLinks('a b&c');
    assert.ok(links.every(link => link.url.startsWith('https://') && !link.url.includes('a b')));
});

test('cleanTitle strips film/TV qualifiers and extracts the year', () => {
    assert.deepEqual(FilmQuotes.cleanTitle('Heat (1995 film)'), { query: 'Heat', year: 1995 });
    assert.deepEqual(FilmQuotes.cleanTitle('The Office (U.S. TV series)'), { query: 'The Office', year: null });
    assert.deepEqual(FilmQuotes.cleanTitle('Casablanca'), { query: 'Casablanca', year: null });
    assert.deepEqual(FilmQuotes.cleanTitle('Paris (disambiguation)'), { query: 'Paris (disambiguation)', year: null });
});

test('extractYear and sortByRecency prioritize newer movies and TV titles', () => {
    assert.equal(FilmQuotes.extractYear('Dune: Part Two (2024 film)', []), 2024);
    assert.equal(FilmQuotes.extractYear('Some Show', ['Category:2022 television series']), 2022);
    assert.equal(FilmQuotes.extractYear('Recent Series', ['Category:2020s American television series']), 2020);
    assert.equal(FilmQuotes.extractYear('Old Novel', ['Category:1950 novels']), null);
    assert.equal(FilmQuotes.yearBucket(2025), '2020s');
    assert.equal(FilmQuotes.yearBucket(2016), '2010s');
    assert.equal(FilmQuotes.yearBucket(2004), '2000s');
    assert.equal(FilmQuotes.yearBucket(1994), 'classic');
    assert.equal(FilmQuotes.yearBucket(null), 'unknown');

    const sorted = FilmQuotes.sortByRecency([
        { title: 'Old Film', year: 1958 },
        { title: 'Unknown', year: null },
        { title: 'New Film', year: 2025 },
        { title: 'Mid Film', year: 2018 }
    ]);
    assert.deepEqual(sorted.map(item => item.title), ['New Film', 'Mid Film', 'Old Film', 'Unknown']);
});
