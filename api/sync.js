const { randomUUID } = require('node:crypto');

const OWNER = 'Atharv-Chaudhari';
const REPOSITORY = 'Dictionary-Manager';
const MAX_ID_LENGTH = 32;
const MAX_SENSES = 20;
const MAX_RELATED_RESOURCES = 8;
const MAX_MEMORY_HOOK_LENGTH = 600;
const MAX_AD_LINE_LENGTH = 240;
const MAX_OPERATION_BYTES = 100000;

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

function isValidDate(value) {
    return value === undefined
        || (typeof value === 'string' && value.length <= 64 && Number.isFinite(Date.parse(value)));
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
        return isValidId(value.wordId)
            && (value.wordText === undefined
                || (typeof value.wordText === 'string' && value.wordText.trim().length > 0 && value.wordText.length <= 200));
    }
    if (value.operation === 'mastered') {
        return isValidId(value.wordId)
            && typeof value.mastered === 'boolean'
            && isValidDate(value.updatedAt)
            && (value.wordText === undefined
                || (typeof value.wordText === 'string' && value.wordText.trim().length > 0 && value.wordText.length <= 200));
    }
    if (value.operation !== 'upsert' || !value.word || typeof value.word !== 'object' || Array.isArray(value.word)) {
        return false;
    }

    const word = value.word;
    const validStringArray = (items, maxItems, maxLength) => items === undefined
        || (Array.isArray(items)
            && items.length <= maxItems
            && items.every((item) => typeof item === 'string' && item.length <= maxLength));
    const validHttpsUrl = (url) => {
        if (url === undefined || url === '') return true;
        if (typeof url !== 'string' || url.length > 2048) return false;
        try {
            return new URL(url).protocol === 'https:';
        } catch {
            return false;
        }
    };
    const validUrlHost = (value, hosts) => {
        if (typeof value !== 'string' || value.length > 2048) return false;
        try {
            const url = new URL(value);
            return url.protocol === 'https:' && hosts.includes(url.hostname);
        } catch {
            return false;
        }
    };
    const validSense = (sense) => sense
        && typeof sense === 'object'
        && !Array.isArray(sense)
        && typeof sense.definition === 'string'
        && sense.definition.trim().length > 0
        && sense.definition.length <= 10000
        && (sense.partOfSpeech === undefined || (typeof sense.partOfSpeech === 'string' && sense.partOfSpeech.length <= 80))
        && validStringArray(sense.examples, 20, 1000)
        && validStringArray(sense.synonyms, 20, 100)
        && validStringArray(sense.antonyms, 20, 100)
        && validStringArray(sense.sources, 8, 200)
        && (sense.source === undefined || (typeof sense.source === 'string' && sense.source.length <= 200))
        && validHttpsUrl(sense.sourceUrl);
    const validRelatedResource = (resource) => {
        if (!resource || typeof resource !== 'object' || Array.isArray(resource)) return false;
        const validTypeAndSource = (
            (resource.type === 'phrase' && resource.source === 'Wiktionary')
            || ((resource.type === 'film' || resource.type === 'proverb') && resource.source === 'Wikiquote')
            || (resource.type === 'media' && resource.source === 'Wikimedia Commons')
        );
        if (!validTypeAndSource
            || typeof resource.title !== 'string'
            || !resource.title.trim()
            || resource.title.length > 200
            || typeof resource.description !== 'string'
            || resource.description.length > 500) return false;

        const sourceHosts = resource.source === 'Wiktionary'
            ? ['en.wiktionary.org']
            : resource.source === 'Wikiquote'
                ? ['en.wikiquote.org']
                : ['commons.wikimedia.org'];
        if (!validUrlHost(resource.sourceUrl, sourceHosts)) return false;
        if (resource.type !== 'media') {
            return resource.imageUrl === undefined
                && resource.artist === undefined
                && resource.license === undefined
                && resource.licenseUrl === undefined;
        }
        return validUrlHost(resource.imageUrl, ['thumb.wikimedia.org', 'upload.wikimedia.org'])
            && typeof resource.license === 'string'
            && resource.license.trim().length > 0
            && resource.license.length <= 100
            && (resource.artist === undefined || (typeof resource.artist === 'string' && resource.artist.length <= 180))
            && (resource.licenseUrl === undefined
                || resource.licenseUrl === ''
                || validUrlHost(resource.licenseUrl, ['creativecommons.org']));
    };
    const validLearningAids = (learningAids) => learningAids
        && typeof learningAids === 'object'
        && !Array.isArray(learningAids)
        && (learningAids.memoryHook === undefined
            || (typeof learningAids.memoryHook === 'string' && learningAids.memoryHook.length <= MAX_MEMORY_HOOK_LENGTH))
        && (learningAids.adLine === undefined
            || (typeof learningAids.adLine === 'string' && learningAids.adLine.length <= MAX_AD_LINE_LENGTH))
        && Boolean(
            (typeof learningAids.memoryHook === 'string' && learningAids.memoryHook.trim())
            || (typeof learningAids.adLine === 'string' && learningAids.adLine.trim())
        );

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
        && (word.senses === undefined
            || (Array.isArray(word.senses) && word.senses.length <= MAX_SENSES && word.senses.every(validSense)))
        && (word.baseForm === undefined || (typeof word.baseForm === 'string' && word.baseForm.length <= 200))
        && (word.baseDefinition === undefined || (typeof word.baseDefinition === 'string' && word.baseDefinition.length <= 10000))
        && (word.relatedResources === undefined
            || (Array.isArray(word.relatedResources)
                && word.relatedResources.length <= MAX_RELATED_RESOURCES
                && word.relatedResources.every(validRelatedResource)))
        && (word.learningAids === undefined || validLearningAids(word.learningAids))
        && (word.mastered === undefined || typeof word.mastered === 'boolean')
        && isValidDate(word.createdAt)
        && isValidDate(word.updatedAt);
}

function normalizeOperation(operation) {
    if (operation.operation === 'delete') {
        return {
            operation: 'delete',
            wordId: operation.wordId,
            ...(operation.wordText ? { wordText: operation.wordText.trim() } : {})
        };
    }
    if (operation.operation === 'mastered') {
        return {
            operation: 'mastered',
            wordId: operation.wordId,
            wordText: operation.wordText ? operation.wordText.trim() : '',
            mastered: operation.mastered,
            updatedAt: operation.updatedAt || new Date().toISOString()
        };
    }

    const word = operation.word;
    const now = new Date().toISOString();
    const normalizedWord = {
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
    };
    if (Array.isArray(word.senses)) {
        normalizedWord.senses = word.senses.map((sense) => ({
            definition: sense.definition.trim(),
            partOfSpeech: sense.partOfSpeech || normalizedWord.partOfSpeech,
            examples: sense.examples || [],
            synonyms: sense.synonyms || [],
            antonyms: sense.antonyms || [],
            sources: sense.sources || (sense.source ? [sense.source] : []),
            sourceUrl: sense.sourceUrl || ''
        }));
    }
    if (word.baseForm) normalizedWord.baseForm = word.baseForm.trim();
    if (word.baseDefinition) normalizedWord.baseDefinition = word.baseDefinition.trim();
    if (Array.isArray(word.relatedResources)) {
        normalizedWord.relatedResources = word.relatedResources.map(resource => ({
            type: resource.type,
            title: resource.title.trim(),
            description: resource.description.trim(),
            source: resource.source,
            sourceUrl: resource.sourceUrl,
            ...(resource.imageUrl ? { imageUrl: resource.imageUrl } : {}),
            ...(resource.artist ? { artist: resource.artist.trim() } : {}),
            ...(resource.license ? { license: resource.license.trim() } : {}),
            ...(resource.licenseUrl ? { licenseUrl: resource.licenseUrl } : {})
        }));
    }
    if (word.learningAids) {
        normalizedWord.learningAids = {
            ...(word.learningAids.memoryHook ? { memoryHook: word.learningAids.memoryHook.trim().slice(0, MAX_MEMORY_HOOK_LENGTH) } : {}),
            ...(word.learningAids.adLine ? { adLine: word.learningAids.adLine.trim().slice(0, MAX_AD_LINE_LENGTH) } : {})
        };
    }

    return {
        operation: 'upsert',
        word: normalizedWord
    };
}

function githubHeaders() {
    return {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Dictionary-Manager-API'
    };
}

async function getQueueEntry(path) {
    const response = await fetch(
        `https://api.github.com/repos/${OWNER}/${REPOSITORY}/contents/${path}?ref=main`,
        { headers: githubHeaders() }
    );
    if (response.status === 404) return null;
    if (!response.ok) return null;
    const file = await response.json();
    if (typeof file.content !== 'string') return null;
    return Buffer.from(file.content, 'base64').toString('utf8');
}

async function writeQueueEntry(path, body) {
    const url = `https://api.github.com/repos/${OWNER}/${REPOSITORY}/contents/${path}`;
    const encodedContent = Buffer.from(body, 'utf8').toString('base64');

    for (let attempt = 0; attempt < 6; attempt++) {
        let response;
        try {
            response = await fetch(url, {
                method: 'PUT',
                headers: { ...githubHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    message: `Queue dictionary operation ${path.split('/').pop()}`,
                    content: encodedContent,
                    branch: 'main'
                })
            });
        } catch (error) {
            if (attempt === 5) throw new Error(`Could not persist the dictionary request: ${error.message}`);
            await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
            continue;
        }

        if (response.ok) return;
        const details = await response.text();
        if (response.status === 409 || response.status === 422) {
            const existing = await getQueueEntry(path);
            if (existing === body) return;
            if (attempt < 5) {
                await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
                continue;
            }
        }
        console.error('GitHub queue write failed:', response.status, details);
        let reason = '';
        try {
            const responseBody = JSON.parse(details);
            if (typeof responseBody.message === 'string') reason = responseBody.message.slice(0, 200);
        } catch {
            reason = '';
        }
        throw new Error(`GitHub could not queue this change (${response.status})${reason ? `: ${reason}` : ''}`);
    }

    throw new Error('GitHub could not queue this change after several attempts.');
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
        return jsonResponse(res, { error: 'GITHUB_TOKEN is not configured for this deployment' }, 503);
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
        if (Buffer.byteLength(operation) > MAX_OPERATION_BYTES) {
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
    if (Buffer.byteLength(JSON.stringify(operation)) > MAX_OPERATION_BYTES) {
        return jsonResponse(res, { error: 'Request is too large' }, 413);
    }
    if (!isValidOperation(operation)) {
        return jsonResponse(res, { error: 'Invalid dictionary operation' }, 400);
    }
    operation = normalizeOperation(operation);

    const requestId = randomUUID();
    const enqueuedAt = new Date().toISOString();
    const queuePath = `sync-queue/${Date.now()}-${requestId}.json`;
    const queuedRequest = JSON.stringify({ requestId, enqueuedAt, operation });

    try {
        await writeQueueEntry(queuePath, queuedRequest);
    } catch (error) {
        console.error('Could not persist dictionary operation:', error);
        return jsonResponse(res, { error: error.message || 'Could not queue this change.' }, 502);
    }

    let workerNotified = false;
    try {
        const dispatch = await fetch(
            `https://api.github.com/repos/${OWNER}/${REPOSITORY}/dispatches`,
            {
                method: 'POST',
                headers: { ...githubHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    event_type: 'dictionary_sync',
                    client_payload: { requestId }
                })
            }
        );

        if (!dispatch.ok) {
            const details = await dispatch.text();
            console.error('GitHub rejected repository dispatch:', dispatch.status, details);
        } else {
            workerNotified = true;
        }
    } catch (error) {
        console.error('Could not dispatch dictionary operation:', error);
    }

    return jsonResponse(res, {
        accepted: true,
        requestId,
        enqueuedAt,
        workerNotified,
        message: workerNotified
            ? 'Change persisted in the GitHub queue.'
            : 'Change persisted; the scheduled worker will process it.'
    }, 202);
};
