const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8' };
const OWNER = 'Atharv-Chaudhari';
const REPOSITORY = 'Dictionary-Manager';

function jsonResponse(body, status) {
    return new Response(JSON.stringify(body), {
        status,
        headers: JSON_HEADERS
    });
}

function secureEquals(left, right) {
    if (left.length !== right.length) return false;
    let difference = 0;
    for (let index = 0; index < left.length; index += 1) {
        difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
    }
    return difference === 0;
}

function isValidOperation(value) {
    if (!value || typeof value !== 'object') return false;
    if (value.operation === 'delete') {
        return ['string', 'number'].includes(typeof value.wordId) && String(value.wordId).length <= 100;
    }
    if (value.operation !== 'upsert' || !value.word || typeof value.word !== 'object') return false;

    return ['string', 'number'].includes(typeof value.word.id)
        && String(value.word.id).length <= 100
        && typeof value.word.word === 'string'
        && value.word.word.trim().length > 0
        && value.word.word.length <= 200
        && typeof value.word.definition === 'string'
        && value.word.definition.trim().length > 0
        && value.word.definition.length <= 10000;
}

export async function onRequestPost({ request, env }) {
    const origin = request.headers.get('Origin');
    if (!origin || origin !== new URL(request.url).origin) {
        return jsonResponse({ error: 'Request origin is not allowed' }, 403);
    }
    if (!env.GITHUB_TOKEN || !env.ADMIN_KEY) {
        return jsonResponse({ error: 'Cloudflare Pages secrets are not configured' }, 503);
    }

    const authorization = request.headers.get('Authorization') || '';
    const suppliedKey = authorization.startsWith('Bearer ')
        ? authorization.slice('Bearer '.length)
        : '';
    if (!secureEquals(suppliedKey, env.ADMIN_KEY)) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    const text = await request.text();
    if (text.length > 20000) return jsonResponse({ error: 'Request is too large' }, 413);

    let operation;
    try {
        operation = JSON.parse(text);
    } catch {
        return jsonResponse({ error: 'Invalid JSON' }, 400);
    }
    if (!isValidOperation(operation)) {
        return jsonResponse({ error: 'Invalid dictionary operation' }, 400);
    }

    const dispatch = await fetch(
        `https://api.github.com/repos/${OWNER}/${REPOSITORY}/dispatches`,
        {
            method: 'POST',
            headers: {
                'Accept': 'application/vnd.github+json',
                'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
                'Content-Type': 'application/json',
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'Dictionary-Manager-Pages-Function'
            },
            body: JSON.stringify({
                event_type: 'dictionary_sync',
                client_payload: operation
            })
        }
    );

    if (!dispatch.ok) {
        return jsonResponse({ error: `GitHub rejected the dispatch (${dispatch.status})` }, 502);
    }

    return jsonResponse({ accepted: true }, 202);
}
