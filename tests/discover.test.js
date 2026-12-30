const assert = require('node:assert/strict');
const test = require('node:test');
const handler = require('../api/discover.js');

function createResponse() {
    return {
        statusCode: 200, body: null,
        setHeader() { return this; },
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return body; }
    };
}

async function call(body, { origin = 'https://site.example', method = 'POST' } = {}) {
    const res = createResponse();
    await handler({ method, headers: { origin, host: 'site.example' }, body: typeof body === 'string' ? body : JSON.stringify(body) }, res);
    return res;
}

async function withEnv(vars, fn) {
    const saved = {};
    for (const [k, v] of Object.entries(vars)) { saved[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    handler.cache.clear();
    try { await fn(); } finally {
        for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
}

const json = body => ({ ok: true, status: 200, json: async () => body });

test('rejects wrong method, foreign origin, bad type and empty query', async () => {
    assert.equal((await call({}, { method: 'GET' })).statusCode, 405);
    assert.equal((await call({ type: 'gifs', query: 'x' }, { origin: 'https://evil.example' })).statusCode, 403);
    assert.equal((await call({ type: 'nope', query: 'x' })).statusCode, 400);
    assert.equal((await call({ type: 'gifs', query: '  ' })).statusCode, 400);
    assert.equal((await call({ type: 'gifs', query: 'x'.repeat(151) })).statusCode, 400);
    assert.equal((await call('{bad')).statusCode, 400);
});

test('answers enabled:false with the env var name when a key is missing', async () => {
    await withEnv({ GIPHY_API_KEY: undefined }, async () => {
        const res = await call({ type: 'gifs', query: 'happy' });
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.enabled, false);
        assert.match(res.body.reason, /GIPHY_API_KEY/);
    });
});

test('gifs: maps GIPHY results, drops off-host urls and returns the next offset', async () => {
    await withEnv({ GIPHY_API_KEY: 'k' }, async () => {
        const original = global.fetch;
        global.fetch = async () => json({
            data: [
                { id: 'a', title: 'ok', url: 'https://giphy.com/gifs/a', username: 'u', images: { fixed_height: { url: 'https://media2.giphy.com/a.gif', mp4: 'https://media2.giphy.com/a.mp4' } } },
                { id: 'b', title: 'bad', url: 'https://giphy.com/gifs/b', images: { fixed_height: { url: 'https://evil.example/b.gif' } } }
            ],
            pagination: { count: 24, total_count: 100 }
        });
        try {
            const res = await call({ type: 'gifs', query: 'happy' });
            assert.equal(res.body.items.length, 1);
            assert.equal(res.body.next, '24');
        } finally { global.fetch = original; }
    });
});

test('videos: only embeddable ids with valid format, and forwards the page token', async () => {
    await withEnv({ YOUTUBE_API_KEY: 'k' }, async () => {
        const original = global.fetch;
        let seen = '';
        global.fetch = async url => {
            seen = String(url);
            return json({ nextPageToken: 'TOKEN', items: [
                { id: { videoId: 'abcdefghijk' }, snippet: { title: 'Scene', channelTitle: 'Ch', thumbnails: { medium: { url: 'https://i.ytimg.com/vi/x/mq.jpg' } } } },
                { id: { videoId: 'short' }, snippet: { title: 'bad' } }
            ] });
        };
        try {
            const res = await call({ type: 'videos', query: '"serene" movie scene', cursor: 'CAUQAA' });
            assert.equal(res.body.items.length, 1);
            assert.equal(res.body.next, 'TOKEN');
            assert.match(seen, /pageToken=CAUQAA/);
            assert.match(seen, /videoEmbeddable=true/);
        } finally { global.fetch = original; }
    });
});

test('stills: picks the year match and returns TMDB image urls', async () => {
    await withEnv({ TMDB_API_KEY: 'plainkey' }, async () => {
        const original = global.fetch;
        global.fetch = async url => String(url).includes('/search/multi')
            ? json({ results: [
                { media_type: 'movie', id: 1, title: 'Heat', release_date: '1986-01-01', poster_path: '/old.jpg' },
                { media_type: 'movie', id: 2, title: 'Heat', release_date: '1995-12-15', poster_path: '/p.jpg', backdrop_path: '/b.jpg' }
            ] })
            : json({ backdrops: [{ file_path: '/s1.jpg' }, { file_path: '/s2.jpg' }] });
        try {
            const res = await call({ type: 'stills', query: 'Heat', year: 1995 });
            const item = res.body.items[0];
            assert.equal(item.year, 1995);
            assert.equal(item.poster, 'https://image.tmdb.org/t/p/w342/p.jpg');
            assert.deepEqual(item.scenes, ['https://image.tmdb.org/t/p/w780/s1.jpg', 'https://image.tmdb.org/t/p/w780/s2.jpg']);
            assert.equal(item.pageUrl, 'https://www.themoviedb.org/movie/2');
        } finally { global.fetch = original; }
    });
});

test('web: maps Brave results and strips markup', async () => {
    await withEnv({ BRAVE_API_KEY: 'k' }, async () => {
        const original = global.fetch;
        global.fetch = async () => json({
            query: { more_results_available: true },
            web: { results: [
                { title: 'A <b>page</b>', url: 'https://www.example.com/a', description: 'x &amp; y', thumbnail: { src: 'https://imgs.search.brave.com/t.jpg' } },
                { title: 'bad', url: 'javascript:alert(1)' }
            ] }
        });
        try {
            const res = await call({ type: 'web', query: 'serene idiom' });
            assert.equal(res.body.items.length, 1);
            assert.equal(res.body.items[0].title, 'A page');
            assert.equal(res.body.items[0].description, 'x & y');
            assert.equal(res.body.items[0].host, 'example.com');
            assert.equal(res.body.next, '1');
        } finally { global.fetch = original; }
    });
});

test('upstream failures return a safe error and never leak the key', async () => {
    await withEnv({ BRAVE_API_KEY: 'super-secret' }, async () => {
        const original = global.fetch;
        global.fetch = async () => ({ ok: false, status: 429, json: async () => ({}) });
        const originalError = console.error;
        console.error = () => {};
        try {
            const res = await call({ type: 'images', query: 'x' });
            assert.equal(res.statusCode, 429);
            assert.ok(!JSON.stringify(res.body).includes('super-secret'));
        } finally { global.fetch = original; console.error = originalError; }
    });
});

test('identical requests are served from the cache', async () => {
    await withEnv({ GIPHY_API_KEY: 'k' }, async () => {
        const original = global.fetch;
        let calls = 0;
        global.fetch = async () => { calls += 1; return json({ data: [], pagination: { count: 0, total_count: 0 } }); };
        try {
            await call({ type: 'gifs', query: 'Same' });
            await call({ type: 'gifs', query: 'same' });
            assert.equal(calls, 1);
        } finally { global.fetch = original; }
    });
});

test('videos: sort recent sets publishedAfter filter and keeps relevance ordering', async () => {
    await withEnv({ YOUTUBE_API_KEY: 'k' }, async () => {
        const original = global.fetch;
        let seen = '';
        global.fetch = async url => {
            seen = String(url);
            return json({ items: [] });
        };
        try {
            const res = await call({ type: 'videos', query: '"eloquent" movie scene', sort: 'recent' });
            assert.equal(res.statusCode, 200);
            assert.match(seen, /publishedAfter=/);
            assert.match(seen, /order=relevance/);
        } finally { global.fetch = original; }
    });
});

test('stills: prefers exact newer match when no year is supplied', async () => {
    await withEnv({ TMDB_API_KEY: 'plainkey' }, async () => {
        const original = global.fetch;
        global.fetch = async url => String(url).includes('/search/multi')
            ? json({ results: [
                { media_type: 'movie', id: 1, title: 'Dune', release_date: '1984-12-14', poster_path: '/old.jpg', popularity: 30 },
                { media_type: 'movie', id: 2, title: 'Dune', release_date: '2021-10-22', poster_path: '/new.jpg', popularity: 95 }
            ] })
            : json({ backdrops: [{ file_path: '/s.jpg' }] });
        try {
            const res = await call({ type: 'stills', query: 'Dune' });
            assert.equal(res.body.items[0].year, 2021);
            assert.equal(res.body.items[0].pageUrl, 'https://www.themoviedb.org/movie/2');
        } finally { global.fetch = original; }
    });
});
