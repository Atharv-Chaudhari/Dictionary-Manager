const assert = require('node:assert/strict');
const test = require('node:test');
const workerPromise = import('../worker/index.mjs').then(module => module.default);

test('serves static paths through the Workers assets binding', async () => {
    const worker = await workerPromise;
    let forwardedRequest;
    const request = new Request('https://dictionary.example/');
    const response = await worker.fetch(request, {
        ASSETS: {
            fetch: async assetRequest => {
                forwardedRequest = assetRequest;
                return new Response('static app');
            }
        }
    });

    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'static app');
    assert.equal(forwardedRequest, request);
});

test('routes dictionary reads through the shared Vercel API handler', async () => {
    const worker = await workerPromise;
    const originalFetch = global.fetch;
    const originalToken = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = 'test-token';
    global.fetch = async (url, options) => {
        assert.match(String(url), /contents\/public\/dictionary\.json/);
        assert.equal(options.headers.Authorization, 'Bearer test-token');
        return new Response(JSON.stringify({ words: [], metadata: {} }), {
            headers: { 'Content-Type': 'application/json' }
        });
    };

    try {
        const request = new Request('https://dictionary.example/api/sync', {
            headers: { host: 'dictionary.example' }
        });
        const response = await worker.fetch(request, {});

        assert.equal(response.status, 200);
        assert.equal(response.headers.get('Cache-Control'), 'no-store');
        assert.deepEqual(await response.json(), { words: [], metadata: {} });
    } finally {
        global.fetch = originalFetch;
        if (originalToken === undefined) delete process.env.GITHUB_TOKEN;
        else process.env.GITHUB_TOKEN = originalToken;
    }
});

test('rejects oversized API request bodies before invoking a handler', async () => {
    const worker = await workerPromise;
    const request = new Request('https://dictionary.example/api/enrich', {
        method: 'POST',
        headers: {
            host: 'dictionary.example',
            origin: 'https://dictionary.example',
            'content-type': 'application/json'
        },
        body: JSON.stringify({ word: 'large', payload: 'x'.repeat(13000) })
    });
    const response = await worker.fetch(request, {});

    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'Request is too large' });
});
