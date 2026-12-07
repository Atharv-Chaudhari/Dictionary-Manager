const jsonHeaders = { 'Content-Type': 'application/json; charset=utf-8' };

function allowedOrigin(origin, env) {
    return (env.ALLOWED_ORIGINS || '')
        .split(',')
        .map(value => value.trim())
        .filter(Boolean)
        .includes(origin);
}

function corsHeaders(origin) {
    return {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin'
    };
}

function jsonResponse(body, status, origin) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { ...jsonHeaders, ...corsHeaders(origin) }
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

export default {
    async fetch(request, env) {
        const origin = request.headers.get('Origin') || '';
        if (!allowedOrigin(origin, env)) {
            return Response.json({ error: 'Origin is not allowed' }, { status: 403 });
        }

        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders(origin) });
        }

        const url = new URL(request.url);
        if (url.pathname !== '/sync' || request.method !== 'POST') {
            return jsonResponse({ error: 'Not found' }, 404, origin);
        }
        if (!env.GITHUB_TOKEN || !env.ADMIN_KEY) {
            return jsonResponse({ error: 'Worker secrets are not configured' }, 503, origin);
        }

        const authorization = request.headers.get('Authorization') || '';
        const suppliedKey = authorization.startsWith('Bearer ')
            ? authorization.slice('Bearer '.length)
            : '';
        if (!secureEquals(suppliedKey, env.ADMIN_KEY)) {
            return jsonResponse({ error: 'Unauthorized' }, 401, origin);
        }

        const text = await request.text();
        if (text.length > 20000) return jsonResponse({ error: 'Request is too large' }, 413, origin);

        let operation;
        try {
            operation = JSON.parse(text);
        } catch {
            return jsonResponse({ error: 'Invalid JSON' }, 400, origin);
        }
        if (!isValidOperation(operation)) {
            return jsonResponse({ error: 'Invalid dictionary operation' }, 400, origin);
        }

        const dispatch = await fetch(
            `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/dispatches`,
            {
                method: 'POST',
                headers: {
                    'Accept': 'application/vnd.github+json',
                    'Authorization': `Bearer ${env.GITHUB_TOKEN}`,
                    'Content-Type': 'application/json',
                    'X-GitHub-Api-Version': '2022-11-28',
                    'User-Agent': 'Dictionary-Manager-Worker'
                },
                body: JSON.stringify({
                    event_type: 'dictionary_sync',
                    client_payload: operation
                })
            }
        );

        if (!dispatch.ok) {
            return jsonResponse({ error: `GitHub rejected the dispatch (${dispatch.status})` }, 502, origin);
        }

        return jsonResponse({ accepted: true, message: 'GitHub Actions received the save request' }, 202, origin);
    }
};
