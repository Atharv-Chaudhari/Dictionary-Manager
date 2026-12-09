const { isSameOrigin, verifySession } = require('../lib/auth');

const OWNER = 'Atharv-Chaudhari';
const REPOSITORY = 'Dictionary-Manager';

function jsonResponse(res, body, status) {
    return res.status(status).json(body);
}

function isValidOperation(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (value.operation === 'delete') {
        return ['string', 'number'].includes(typeof value.wordId) && String(value.wordId).length <= 100;
    }
    if (value.operation !== 'upsert' || !value.word || typeof value.word !== 'object' || Array.isArray(value.word)) {
        return false;
    }

    return ['string', 'number'].includes(typeof value.word.id)
        && String(value.word.id).length <= 100
        && typeof value.word.word === 'string'
        && value.word.word.trim().length > 0
        && value.word.word.length <= 200
        && typeof value.word.definition === 'string'
        && value.word.definition.trim().length > 0
        && value.word.definition.length <= 10000;
}

module.exports = async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST');
        return jsonResponse(res, { error: 'Method not allowed' }, 405);
    }
    if (!isSameOrigin(req)) {
        return jsonResponse(res, { error: 'Request origin is not allowed' }, 403);
    }
    if (!verifySession(req)) {
        return jsonResponse(res, { error: 'Sign in with the authorized GitHub account to sync' }, 401);
    }
    if (!process.env.GITHUB_TOKEN) {
        return jsonResponse(res, { error: 'Vercel GITHUB_TOKEN secret is not configured' }, 503);
    }

    let operation = req.body;
    if (typeof operation === 'string') {
        try {
            operation = JSON.parse(operation);
        } catch {
            return jsonResponse(res, { error: 'Invalid JSON' }, 400);
        }
    }
    if (!isValidOperation(operation)) {
        return jsonResponse(res, { error: 'Invalid dictionary operation' }, 400);
    }
    if (Buffer.byteLength(JSON.stringify(operation)) > 20000) {
        return jsonResponse(res, { error: 'Request is too large' }, 413);
    }

    try {
        const dispatch = await fetch(
            `https://api.github.com/repos/${OWNER}/${REPOSITORY}/dispatches`,
            {
                method: 'POST',
                headers: {
                    Accept: 'application/vnd.github+json',
                    Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
                    'Content-Type': 'application/json',
                    'X-GitHub-Api-Version': '2022-11-28',
                    'User-Agent': 'Dictionary-Manager-Vercel-Function'
                },
                body: JSON.stringify({
                    event_type: 'dictionary_sync',
                    client_payload: operation
                })
            }
        );

        if (!dispatch.ok) {
            const details = await dispatch.text();
            console.error('GitHub rejected repository dispatch:', dispatch.status, details);
            return jsonResponse(res, { error: `GitHub rejected the dispatch (${dispatch.status})` }, 502);
        }

        return jsonResponse(res, { accepted: true }, 202);
    } catch (error) {
        console.error('Could not dispatch dictionary operation:', error);
        return jsonResponse(res, { error: 'Could not reach GitHub. Try again shortly.' }, 502);
    }
};
