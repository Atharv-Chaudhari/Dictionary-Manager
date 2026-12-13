const assert = require('node:assert/strict');
const test = require('node:test');
const handler = require('../api/sync.js');

function createResponse() {
    return {
        statusCode: 200,
        body: null,
        setHeader() {
            return this;
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return body;
        }
    };
}

test('sync rejects related images hosted outside Wikimedia', async () => {
    const previousToken = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = 'test-token';
    const response = createResponse();
    try {
        await handler({
            method: 'POST',
            headers: {
                origin: 'https://dictionary.example',
                host: 'dictionary.example'
            },
            body: {
                operation: 'upsert',
                word: {
                    id: 123,
                    word: 'feud',
                    definition: 'A prolonged argument.',
                    relatedResources: [{
                        type: 'media',
                        title: 'Example image',
                        description: '',
                        source: 'Wikimedia Commons',
                        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Example.jpg',
                        imageUrl: 'https://untrusted.example/image.jpg',
                        license: 'CC BY 4.0'
                    }]
                }
            }
        }, response);
    } finally {
        if (previousToken === undefined) delete process.env.GITHUB_TOKEN;
        else process.env.GITHUB_TOKEN = previousToken;
    }

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.error, 'Invalid dictionary operation');
});

test('sync rejects learning aids exceeding the documented limits', async () => {
    const previousToken = process.env.GITHUB_TOKEN;
    process.env.GITHUB_TOKEN = 'test-token';
    const response = createResponse();
    try {
        await handler({
            method: 'POST',
            headers: {
                origin: 'https://dictionary.example',
                host: 'dictionary.example'
            },
            body: {
                operation: 'upsert',
                word: {
                    id: 124,
                    word: 'feud',
                    definition: 'A prolonged argument.',
                    learningAids: { adLine: 'x'.repeat(241) }
                }
            }
        }, response);
    } finally {
        if (previousToken === undefined) delete process.env.GITHUB_TOKEN;
        else process.env.GITHUB_TOKEN = previousToken;
    }

    assert.equal(response.statusCode, 400);
    assert.equal(response.body.error, 'Invalid dictionary operation');
});
