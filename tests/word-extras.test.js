const assert = require('node:assert/strict');
const test = require('node:test');
const X = require('../public/word-extras.js');

const ok = body => ({ ok: true, json: async () => body });

test('parseDatamuse de-duplicates and ignores bad rows', () => {
    assert.deepEqual(X.parseDatamuse([{ word: 'glad' }, { word: 'Glad' }, {}, null, { word: 'happy' }]), ['glad', 'happy']);
});

test('fetchRelatedWords returns only groups with results and drops the word itself', async () => {
    const impl = async url => ok(url.includes('rel_syn=')
        ? [{ word: 'joyful' }, { word: 'happy' }]
        : url.includes('rel_ant=') ? [{ word: 'sad' }] : []);
    const groups = await X.fetchRelatedWords('happy', impl);
    assert.deepEqual(groups.map(g => g.key), ['syn', 'ant']);
    assert.deepEqual(groups[0].words, ['joyful']);
});

test('fetchRelatedWords throws when every group fails', async () => {
    await assert.rejects(X.fetchRelatedWords('x', async () => ({ ok: false, status: 500, json: async () => ({}) })), /unavailable/);
});

test('fetchSynonymsAndAntonyms caps at 20 and never throws', async () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ word: `w${i}` }));
    const result = await X.fetchSynonymsAndAntonyms('x', async () => ok(many));
    assert.equal(result.synonyms.length, 20);
    assert.deepEqual(await X.fetchSynonymsAndAntonyms('x', async () => { throw new Error('offline'); }), { synonyms: [], antonyms: [] });
});

test('parseTatoeba reads sentences and the next page', () => {
    const data = { results: [{ id: 7, text: ' Hello there. ', license: 'CC BY 2.0 FR' }, { id: 'bad', text: 'x' }], paging: { Sentences: { nextPage: true } } };
    const page = X.parseTatoeba(data, 2);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].sourceUrl, 'https://tatoeba.org/en/sentences/show/7');
    assert.equal(page.next, 3);
    assert.equal(X.parseTatoeba({ results: [], paging: { Sentences: { nextPage: false } } }).next, null);
});

test('parseWiktionaryExtract keeps only useful English sections', () => {
    const extract = [
        '== English ==', '=== Etymology ===', 'From Old French.', '=== Noun ===', 'ignored definition',
        '==== Synonyms ====', 'glad, joyful', '=== Derived terms ===', 'happiness',
        '== French ==', '=== Etymology ===', 'should not appear'
    ].join('\n');
    const sections = X.parseWiktionaryExtract(extract);
    assert.deepEqual(sections.map(s => s.title), ['Etymology', 'Synonyms', 'Derived terms']);
    assert.equal(sections[0].body, 'From Old French.');
    assert.deepEqual(X.parseWiktionaryExtract('== French ==\n=== Etymology ===\nx'), []);
});

function commonsPage(over = {}) {
    return {
        title: 'File:Demo.webm', index: 1,
        imageinfo: [{
            mime: 'video/webm', url: 'https://upload.wikimedia.org/a.webm', thumburl: 'https://upload.wikimedia.org/t.jpg',
            descriptionurl: 'https://commons.wikimedia.org/wiki/File:Demo.webm',
            extmetadata: { LicenseShortName: { value: 'CC BY-SA 4.0' }, Artist: { value: '<b>Ann</b>' } },
            ...over
        }]
    };
}

test('parseCommons keeps open-licensed media of the right kind and credits the author', () => {
    const data = { query: { pages: [commonsPage()] }, continue: { gsroffset: 30 } };
    const page = X.parseCommons(data, 'video');
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].artist, 'Ann');
    assert.equal(page.next, 30);
    assert.equal(X.parseCommons(data, 'svg').items.length, 0);
});

test('parseCommons rejects non-commercial, restricted and off-host files', () => {
    const nc = commonsPage({ extmetadata: { LicenseShortName: { value: 'CC BY-NC 4.0' } } });
    const restricted = commonsPage({ extmetadata: { LicenseShortName: { value: 'CC BY 4.0' }, Restrictions: { value: 'personality rights' } } });
    const offHost = commonsPage({ url: 'https://evil.example/a.webm' });
    for (const page of [nc, restricted, offHost]) {
        assert.equal(X.parseCommons({ query: { pages: [page] } }, 'video').items.length, 0);
    }
});

test('discover posts the request to /api/discover and returns items', async () => {
    let seen;
    const impl = async (url, options) => { seen = { url, body: JSON.parse(options.body) }; return ok({ enabled: true, items: [{ id: 1 }], next: '24' }); };
    const page = await X.discover('gifs', 'happy', '', impl);
    assert.equal(seen.url, '/api/discover');
    assert.deepEqual(seen.body, { type: 'gifs', query: 'happy' });
    assert.deepEqual(page, { items: [{ id: 1 }], next: '24' });
    await X.discover('videos', 'x', 'TOKEN', impl);
    assert.equal(seen.body.cursor, 'TOKEN');
});

test('discover marks switched-off providers and surfaces server errors', async () => {
    await assert.rejects(
        X.discover('gifs', 'x', '', async () => ok({ enabled: false, reason: 'Set GIPHY_API_KEY' })),
        error => error.disabled === true && /GIPHY_API_KEY/.test(error.message)
    );
    await assert.rejects(
        X.discover('web', 'x', '', async () => ({ ok: false, status: 429, json: async () => ({ error: 'rate limited' }) })),
        /rate limited/
    );
});

test('urls encode the word', () => {
    assert.ok(X.datamuseUrl('rel_syn', 'a b&c').includes('a%20b%26c'));
    assert.ok(!X.tatoebaUrl('a b', 1).includes('a b'));
});
