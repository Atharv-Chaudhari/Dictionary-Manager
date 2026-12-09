const OWNER = 'Atharv-Chaudhari';
const REPOSITORY = 'Dictionary-Manager';
const MAX_ID_LENGTH = 32;

function isValidId(value) {
    if (!['string', 'number'].includes(typeof value)) return false;
    const text = String(value);
    const number = Number(text);
    return text.length <= MAX_ID_LENGTH
        && /^\d+(?:\.\d+)?$/.test(text)
        && Number.isFinite(number)
        && number > 0
        && number <= Number.MAX_SAFE_INTEGER;
}

function isSameOrigin(req) {
    const origin = req.headers.origin;
    const host = req.headers.host;
    if (typeof origin !== 'string' || typeof host !== 'string') return false;

    try {
        const parsedOrigin = new URL(origin);
        return parsedOrigin.protocol === 'https:' && parsedOrigin.host.toLowerCase() === host.toLowerCase();
    } catch {
        return false;
    }
}

function jsonResponse(res, body, status) {
    return res.status(status).json(body);
}

function isValidOperation(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    if (value.operation === 'delete') {
        return isValidId(value.wordId);
    }
    if (value.operation !== 'upsert' || !value.word || typeof value.word !== 'object' || Array.isArray(value.word)) {
        return false;
    }

    const word = value.word;
    const validStringArray = (items, maxItems, maxLength) => items === undefined
        || (Array.isArray(items)
            && items.length <= maxItems
            && items.every((item) => typeof item === 'string' && item.length <= maxLength));
    const validDate = (date) => date === undefined
        || (typeof date === 'string' && date.length <= 64 && Number.isFinite(Date.parse(date)));

    return isValidId(word.id)
        && typeof value.word.word === 'string'
        && word.word.trim().length > 0
        && word.word.length <= 200
        && typeof value.word.definition === 'string'
        && word.definition.trim().length > 0
        && word.definition.length <= 10000
        && (word.partOfSpeech === undefined || (typeof word.partOfSpeech === 'string' && word.partOfSpeech.length <= 80))
        && (word.difficulty === undefined || ['easy', 'medium', 'hard'].includes(word.difficulty))
        && (word.pronunciation === undefined || (typeof word.pronunciation === 'string' && word.pronunciation.length <= 200))
        && validStringArray(word.examples, 20, 1000)
        && validStringArray(word.synonyms, 20, 100)
        && validStringArray(word.antonyms, 20, 100)
        && (word.source === undefined || (typeof word.source === 'string' && word.source.length <= 100))
        && (word.mastered === undefined || typeof word.mastered === 'boolean')
        && validDate(word.createdAt)
        && validDate(word.updatedAt);
}

function normalizeOperation(operation) {
    if (operation.operation === 'delete') {
        return { operation: 'delete', wordId: operation.wordId };
    }

    const word = operation.word;
    const now = new Date().toISOString();
    return {
        operation: 'upsert',
        word: {
            id: word.id,
            word: word.word.trim(),
            definition: word.definition.trim(),
            partOfSpeech: word.partOfSpeech || 'unknown',
            difficulty: word.difficulty || 'medium',
            pronunciation: word.pronunciation || '',
            examples: word.examples || [],
            synonyms: word.synonyms || [],
            antonyms: word.antonyms || [],
            source: word.source || 'Dictionary Manager',
            mastered: word.mastered === true,
            createdAt: word.createdAt || now,
            updatedAt: word.updatedAt || now
        }
    };
}

async function getDictionary() {
    const response = await fetch(
        `https://api.github.com/repos/${OWNER}/${REPOSITORY}/contents/public/dictionary.json?ref=main`,
        {
            headers: {
                Accept: 'application/vnd.github.raw+json',
                Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
                'Cache-Control': 'no-cache',
                'X-GitHub-Api-Version': '2022-11-28',
                'User-Agent': 'Dictionary-Manager-Vercel-Function'
            }
        }
    );

    if (!response.ok) {
        const details = await response.text();
        console.error('GitHub dictionary read failed:', response.status, details);
        let reason = '';
        try {
            const responseBody = JSON.parse(details);
            if (typeof responseBody.message === 'string') reason = responseBody.message.slice(0, 200);
        } catch {
            reason = '';
        }
        throw new Error(`GitHub dictionary read failed (${response.status})${reason ? `: ${reason}` : ''}`);
    }

    const dictionary = await response.json();
    if (!dictionary || !Array.isArray(dictionary.words)) {
        throw new Error('GitHub returned an invalid dictionary format');
    }

    return dictionary;
}

module.exports = async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');
    if (!process.env.GITHUB_TOKEN) {
        return jsonResponse(res, { error: 'Vercel GITHUB_TOKEN secret is not configured' }, 503);
    }
    if (req.method === 'GET') {
        try {
            return jsonResponse(res, await getDictionary(), 200);
        } catch (error) {
            console.error('Could not load the latest dictionary:', error);
            return jsonResponse(res, { error: error.message || 'Could not load the latest dictionary.' }, 502);
        }
    }
    if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST');
        return jsonResponse(res, { error: 'Method not allowed' }, 405);
    }
    if (!isSameOrigin(req)) {
        return jsonResponse(res, { error: 'Request origin is not allowed' }, 403);
    }

    let operation = req.body;
    if (typeof operation === 'string') {
        if (Buffer.byteLength(operation) > 20000) {
            return jsonResponse(res, { error: 'Request is too large' }, 413);
        }
        try {
            operation = JSON.parse(operation);
        } catch {
            return jsonResponse(res, { error: 'Invalid JSON' }, 400);
        }
    }
    if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
        return jsonResponse(res, { error: 'Invalid dictionary operation' }, 400);
    }
    if (Buffer.byteLength(JSON.stringify(operation)) > 20000) {
        return jsonResponse(res, { error: 'Request is too large' }, 413);
    }
    if (!isValidOperation(operation)) {
        return jsonResponse(res, { error: 'Invalid dictionary operation' }, 400);
    }
    operation = normalizeOperation(operation);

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
            let reason = '';
            try {
                const responseBody = JSON.parse(details);
                if (typeof responseBody.message === 'string') reason = responseBody.message.slice(0, 200);
            } catch {
                reason = '';
            }
            console.error('GitHub rejected repository dispatch:', dispatch.status, details);
            const error = `GitHub rejected the dispatch (${dispatch.status})${reason ? `: ${reason}` : ''}`;
            return jsonResponse(res, { error }, 502);
        }

        return jsonResponse(res, { accepted: true }, 202);
    } catch (error) {
        console.error('Could not dispatch dictionary operation:', error);
        return jsonResponse(res, { error: 'Could not reach GitHub. Try again shortly.' }, 502);
    }
};
