const fs = require('node:fs');
const path = require('node:path');
const MAX_RELATED_RESOURCES = 8;

function uniqueStrings(values) {
    const result = [];
    const seen = new Set();
    for (const value of Array.isArray(values) ? values : []) {
        if (typeof value !== 'string' || !value.trim()) continue;
        const cleaned = value.trim();
        const key = cleaned.toLocaleLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            result.push(cleaned);
        }
    }
    return result;
}

function mergeRelatedResources(...groups) {
    const merged = [];
    const positions = new Map();
    for (const resource of groups.flat()) {
        if (!resource || typeof resource !== 'object' || Array.isArray(resource)
            || typeof resource.sourceUrl !== 'string'
            || typeof resource.title !== 'string'
            || typeof resource.description !== 'string') continue;
        const key = resource.sourceUrl;
        if (!positions.has(key)) {
            positions.set(key, merged.length);
            merged.push({ ...resource });
            continue;
        }
        const existing = merged[positions.get(key)];
        for (const field of ['imageUrl', 'artist', 'license', 'licenseUrl']) {
            if (!existing[field] && resource[field]) existing[field] = resource[field];
        }
    }
    return merged.slice(0, MAX_RELATED_RESOURCES);
}

function normalizeLearningAids(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const learningAids = {
        ...(typeof value.memoryHook === 'string' && value.memoryHook.trim()
            ? { memoryHook: value.memoryHook.trim().slice(0, 600) }
            : {}),
        ...(typeof value.adLine === 'string' && value.adLine.trim()
            ? { adLine: value.adLine.trim().slice(0, 240) }
            : {})
    };
    return Object.keys(learningAids).length ? learningAids : null;
}

function mergeLearningAids(existing, incoming) {
    const current = normalizeLearningAids(existing) || {};
    const next = normalizeLearningAids(incoming) || {};
    return normalizeLearningAids({ ...current, ...next });
}

function entryRelatedResources(entry) {
    if (!Array.isArray(entry.relatedResources)) return [];
    return entry.relatedResources.filter(resource =>
        resource
        && typeof resource === 'object'
        && typeof resource.type === 'string'
        && typeof resource.source === 'string'
        && typeof resource.title === 'string'
        && typeof resource.description === 'string'
        && typeof resource.sourceUrl === 'string'
    );
}

function wordKey(value) {
    if (typeof value !== 'string' || !value.trim()) {
        throw new Error('Every dictionary entry must have a word.');
    }
    return value.trim().toLocaleLowerCase();
}

function entrySenses(entry) {
    const sourceSenses = Array.isArray(entry.senses) && entry.senses.length
        ? entry.senses
        : [{
            definition: entry.definition || '',
            partOfSpeech: entry.partOfSpeech || 'unknown',
            examples: entry.examples || [],
            synonyms: entry.synonyms || [],
            antonyms: entry.antonyms || [],
            source: entry.source || 'Dictionary Manager',
            sourceUrl: entry.sourceUrl || ''
        }];

    return sourceSenses
        .filter(sense => sense && typeof sense === 'object' && typeof sense.definition === 'string' && sense.definition.trim())
        .map(sense => ({
            definition: sense.definition.trim(),
            partOfSpeech: sense.partOfSpeech || entry.partOfSpeech || 'unknown',
            examples: uniqueStrings(sense.examples),
            synonyms: uniqueStrings(sense.synonyms),
            antonyms: uniqueStrings(sense.antonyms),
            sources: uniqueStrings([
                ...(Array.isArray(sense.sources) ? sense.sources : []),
                ...(typeof sense.source === 'string' ? [sense.source] : [])
            ]),
            sourceUrl: typeof sense.sourceUrl === 'string' ? sense.sourceUrl : ''
        }));
}

function senseKey(sense) {
    return `${String(sense.partOfSpeech || 'unknown').trim().toLocaleLowerCase()}\u0000${sense.definition.trim().toLocaleLowerCase()}`;
}

function mergeSenses(left, right) {
    const merged = [];
    const positions = new Map();
    for (const sense of [...left, ...right]) {
        const key = senseKey(sense);
        if (!positions.has(key)) {
            positions.set(key, merged.length);
            merged.push({
                ...sense,
                examples: [...sense.examples],
                synonyms: [...sense.synonyms],
                antonyms: [...sense.antonyms],
                sources: [...sense.sources]
            });
            continue;
        }

        const current = merged[positions.get(key)];
        for (const field of ['examples', 'synonyms', 'antonyms', 'sources']) {
            const limit = field === 'sources' ? 8 : 20;
            current[field] = uniqueStrings([...current[field], ...sense[field]]).slice(0, limit);
        }
        if (!current.sourceUrl && sense.sourceUrl) current.sourceUrl = sense.sourceUrl;
    }
    return merged;
}

function refreshEntryFields(entry) {
    if (entry.senses.length) {
        const primary = entry.senses[0];
        entry.definition = primary.definition;
        entry.partOfSpeech = primary.partOfSpeech;
        entry.examples = uniqueStrings(entry.senses.flatMap(sense => sense.examples)).slice(0, 20);
        entry.synonyms = uniqueStrings(entry.senses.flatMap(sense => sense.synonyms)).slice(0, 20);
        entry.antonyms = uniqueStrings(entry.senses.flatMap(sense => sense.antonyms)).slice(0, 20);
        entry.sources = uniqueStrings(entry.senses.flatMap(sense => sense.sources));
    }
    return entry;
}

function normalizeEntry(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw new Error('Dictionary words must be objects.');
    }
    const normalized = { ...entry, word: typeof entry.word === 'string' ? entry.word.trim() : '' };
    wordKey(normalized.word);
    normalized.senses = entrySenses(entry);
    const learningAids = normalizeLearningAids(entry.learningAids);
    if (learningAids) normalized.learningAids = learningAids;
    else delete normalized.learningAids;
    if (Array.isArray(entry.relatedResources)) {
        normalized.relatedResources = mergeRelatedResources(entryRelatedResources(entry));
    } else {
        delete normalized.relatedResources;
    }
    return refreshEntryFields(normalized);
}

function mergeEntry(existing, incoming) {
    const merged = { ...existing };
    merged.senses = mergeSenses(entrySenses(existing), entrySenses(incoming));
    const learningAids = mergeLearningAids(existing.learningAids, incoming.learningAids);
    if (learningAids) merged.learningAids = learningAids;
    const relatedResources = mergeRelatedResources(
        entryRelatedResources(existing),
        entryRelatedResources(incoming)
    );
    if (relatedResources.length || Array.isArray(existing.relatedResources) || Array.isArray(incoming.relatedResources)) {
        merged.relatedResources = relatedResources;
    }
    merged.baseForm = incoming.baseForm || existing.baseForm;
    merged.baseDefinition = incoming.baseDefinition || existing.baseDefinition;
    merged.pronunciation = existing.pronunciation || incoming.pronunciation;

    const createdDates = [existing.createdAt, incoming.createdAt].filter(Boolean).sort();
    const updatedDates = [existing.updatedAt, incoming.updatedAt].filter(Boolean).sort();
    if (createdDates.length) merged.createdAt = createdDates[0];
    if (updatedDates.length) merged.updatedAt = updatedDates[updatedDates.length - 1];

    merged.mastered = existing.mastered === true || incoming.mastered === true;
    if (existing.id === incoming.id) merged.mastered = incoming.mastered === true;
    return refreshEntryFields(merged);
}

function replaceEntry(existing, incoming, submitted) {
    const replacement = {
        ...existing,
        ...incoming,
        id: existing.id,
        createdAt: existing.createdAt || incoming.createdAt,
        mastered: typeof submitted.mastered === 'boolean' ? incoming.mastered : existing.mastered
    };
    if (!Array.isArray(submitted.senses) && Array.isArray(existing.senses)) {
        const oldPrimary = existing.senses[0];
        const newPrimary = incoming.senses[0];
        if (oldPrimary && newPrimary) {
            replacement.senses = [{
                ...oldPrimary,
                ...newPrimary,
                examples: Array.isArray(submitted.examples) ? newPrimary.examples : oldPrimary.examples,
                synonyms: Array.isArray(submitted.synonyms) ? newPrimary.synonyms : oldPrimary.synonyms,
                antonyms: Array.isArray(submitted.antonyms) ? newPrimary.antonyms : oldPrimary.antonyms,
                sources: submitted.source ? [submitted.source] : oldPrimary.sources,
                sourceUrl: submitted.sourceUrl || oldPrimary.sourceUrl
            }, ...existing.senses.slice(1)];
        } else {
            replacement.senses = existing.senses;
        }
    }
    if (!Array.isArray(submitted.relatedResources) && Array.isArray(existing.relatedResources)) {
        replacement.relatedResources = existing.relatedResources;
    }
    if (submitted.learningAids === undefined && existing.learningAids) {
        replacement.learningAids = existing.learningAids;
    }
    return refreshEntryFields(replacement);
}

function mergeExistingWords(words) {
    const merged = [];
    const positions = new Map();
    for (const rawEntry of words) {
        const entry = normalizeEntry(rawEntry);
        const key = wordKey(entry.word);
        if (positions.has(key)) {
            const index = positions.get(key);
            merged[index] = mergeEntry(merged[index], entry);
        } else {
            positions.set(key, merged.length);
            merged.push(entry);
        }
    }
    return merged;
}

function applyOperation(words, operation) {
    if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
        throw new Error('Queued operations must be objects.');
    }

    if (operation.operation === 'delete') {
        const wordId = String(operation.wordId);
        const targetKey = typeof operation.wordText === 'string' && operation.wordText.trim()
            ? wordKey(operation.wordText)
            : null;
        return words.filter(entry =>
            String(entry.id) !== wordId
            && (!targetKey || wordKey(entry.word) !== targetKey)
        );
    }

    if (operation.operation === 'mastered') {
        const wordId = String(operation.wordId);
        const targetKey = typeof operation.wordText === 'string' && operation.wordText.trim()
            ? wordKey(operation.wordText)
            : null;
        const entry = words.find(item => String(item.id) === wordId
            || (targetKey && wordKey(item.word) === targetKey));
        if (entry) {
            entry.mastered = operation.mastered === true;
            entry.updatedAt = operation.updatedAt || entry.updatedAt;
        }
        return words;
    }

    if (operation.operation !== 'upsert' || !operation.word || typeof operation.word !== 'object') {
        throw new Error('Queued operation must be an upsert or delete.');
    }

    const incoming = normalizeEntry(operation.word);
    const key = wordKey(incoming.word);
    const existingIdIndex = words.findIndex(entry => String(entry.id) === String(incoming.id));
    if (existingIdIndex >= 0) {
        const existing = words[existingIdIndex];
        const replacement = replaceEntry(existing, incoming, operation.word);
        const duplicateIndex = words.findIndex((entry, index) =>
            index !== existingIdIndex && wordKey(entry.word) === key
        );
        if (duplicateIndex >= 0) {
            const duplicate = words[duplicateIndex];
            words[duplicateIndex] = mergeEntry(duplicate, {
                ...replacement,
                id: duplicate.id,
                createdAt: duplicate.createdAt || replacement.createdAt
            });
            words.splice(existingIdIndex, 1);
        } else {
            words[existingIdIndex] = replacement;
        }
        return words;
    }

    const existingIndex = words.findIndex(entry => wordKey(entry.word) === key);
    if (existingIndex < 0) {
        words.push(incoming);
    } else {
        words[existingIndex] = mergeEntry(words[existingIndex], incoming);
    }
    return words;
}

function readDeletionArchive(archivePath) {
    if (!fs.existsSync(archivePath)) {
        return { version: 1, deletedWords: [] };
    }

    const archive = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
    if (!archive || !Array.isArray(archive.deletedWords)) {
        throw new Error('The deleted-word archive must contain a deletedWords array.');
    }
    return { ...archive, version: archive.version || 1 };
}

function writeJsonAtomically(filePath, value) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.tmp`;
    fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
    fs.renameSync(temporaryPath, filePath);
}

function processQueue(
    dictionaryPath,
    queuePath,
    legacyRequest = null,
    deletionArchivePath = path.join(path.dirname(dictionaryPath), 'deleted-words.json')
) {
    const files = fs.existsSync(queuePath)
        ? fs.readdirSync(queuePath)
            .filter(name => name.endsWith('.json'))
            .sort()
            .map(name => path.join(queuePath, name))
        : [];
    const dictionary = JSON.parse(fs.readFileSync(dictionaryPath, 'utf8'));
    if (!dictionary || !Array.isArray(dictionary.words)) {
        throw new Error('The canonical dictionary must contain a words array.');
    }
    if (!files.length && !legacyRequest) return { processed: 0, wordCount: dictionary.words.length };

    const requests = files.map(file => {
        const request = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (typeof request.enqueuedAt !== 'string' || typeof request.requestId !== 'string') {
            throw new Error(`Invalid queue metadata in ${path.basename(file)}.`);
        }
        if (!request.operation || typeof request.operation !== 'object') {
            throw new Error(`Invalid operation in ${path.basename(file)}.`);
        }
        return { ...request, file };
    });
    if (legacyRequest) requests.push({ ...legacyRequest, file: '' });
    requests.sort((left, right) =>
        left.enqueuedAt.localeCompare(right.enqueuedAt)
        || left.requestId.localeCompare(right.requestId)
        || left.file.localeCompare(right.file)
    );

    let words = mergeExistingWords(dictionary.words);
    let deletionArchive = null;
    let deletionArchiveChanged = false;
    const archivedDeletionIds = new Set();
    for (const request of requests) {
        const operation = request.operation;
        if (operation.operation === 'delete') {
            const wordId = String(operation.wordId);
            const targetKey = typeof operation.wordText === 'string' && operation.wordText.trim()
                ? wordKey(operation.wordText)
                : null;
            const deletedWords = words.filter(entry =>
                String(entry.id) === wordId
                || (targetKey && wordKey(entry.word) === targetKey)
            );

            if (deletedWords.length) {
                if (!deletionArchive) {
                    deletionArchive = readDeletionArchive(deletionArchivePath);
                    for (const archivedWord of deletionArchive.deletedWords) {
                        if (typeof archivedWord.deletionId === 'string') {
                            archivedDeletionIds.add(archivedWord.deletionId);
                        }
                    }
                }

                for (const word of deletedWords) {
                    const deletionId = `${request.requestId}:${String(word.id)}`;
                    if (archivedDeletionIds.has(deletionId)) continue;
                    deletionArchive.deletedWords.push({
                        deletionId,
                        requestId: request.requestId,
                        deletedAt: request.enqueuedAt,
                        word
                    });
                    archivedDeletionIds.add(deletionId);
                    deletionArchiveChanged = true;
                }
            }
        }
        words = applyOperation(words, operation);
    }

    const updatedDictionary = {
        ...dictionary,
        words,
        metadata: {
            ...(dictionary.metadata && typeof dictionary.metadata === 'object' ? dictionary.metadata : {}),
            lastSync: new Date().toISOString(),
            totalWords: words.length,
            version: '3.0',
            source: 'GitHub Actions Durable Queue',
            processedRequests: requests.length,
            processedRequestIds: [
                ...new Set([
                    ...(
                        Array.isArray(dictionary.metadata?.processedRequestIds)
                            ? dictionary.metadata.processedRequestIds.filter(id => typeof id === 'string')
                            : []
                    ),
                    ...requests.map(request => request.requestId)
                ])
            ].slice(-500)
        }
    };

    if (deletionArchiveChanged) writeJsonAtomically(deletionArchivePath, deletionArchive);
    writeJsonAtomically(dictionaryPath, updatedDictionary);
    for (const request of requests) {
        if (request.file) fs.unlinkSync(request.file);
    }

    return { processed: requests.length, wordCount: words.length };
}

if (require.main === module) {
    let legacyRequest = null;
    if (process.env.DICTIONARY_DISPATCH_PAYLOAD) {
        const payload = JSON.parse(process.env.DICTIONARY_DISPATCH_PAYLOAD);
        if (payload && typeof payload.operation === 'string') {
            legacyRequest = {
                requestId: `legacy-${process.env.GITHUB_RUN_ID || Date.now()}`,
                enqueuedAt: new Date().toISOString(),
                operation: payload
            };
        }
    }
    const result = processQueue(
        'public/dictionary.json',
        'sync-queue',
        legacyRequest,
        'backups/deleted-words.json'
    );
    console.log(`Processed ${result.processed} queued operations; dictionary has ${result.wordCount} words.`);
    if (process.env.GITHUB_OUTPUT) {
        fs.appendFileSync(
            process.env.GITHUB_OUTPUT,
            `processed=${result.processed}\nword_count=${result.wordCount}\n`,
            'utf8'
        );
    }
}

module.exports = { applyOperation, mergeExistingWords, processQueue };
