const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { applyOperation, mergeExistingWords, processQueue } = require('../scripts/process-dictionary-queue.js');

test('same spelling merges distinct senses and examples', () => {
    let words = mergeExistingWords([{
        id: 1,
        word: 'Feud',
        definition: 'A prolonged argument.',
        partOfSpeech: 'noun',
        examples: ['They had a feud.'],
        source: 'Dictionary API'
    }]);

    words = applyOperation(words, {
        operation: 'upsert',
        word: {
            id: 2,
            word: 'feud',
            definition: 'To carry on a feud.',
            partOfSpeech: 'verb',
            examples: ['They are feuding.'],
            source: 'Wiktionary'
        }
    });

    assert.equal(words.length, 1);
    assert.equal(words[0].id, 1);
    assert.equal(words[0].senses.length, 2);
    assert.deepEqual(
        words[0].senses.map(sense => sense.definition),
        ['A prolonged argument.', 'To carry on a feud.']
    );
    assert.equal(words[0].examples.length, 2);
});

test('matching senses merge examples and source attribution without duplicating', () => {
    let words = mergeExistingWords([{
        id: 1,
        word: 'feud',
        definition: 'A prolonged argument.',
        partOfSpeech: 'noun',
        examples: ['They had a feud.'],
        source: 'Dictionary API'
    }]);

    words = applyOperation(words, {
        operation: 'upsert',
        word: {
            id: 2,
            word: 'FEUD',
            definition: 'A prolonged argument.',
            partOfSpeech: 'noun',
            examples: ['The feud lasted years.'],
            source: 'Wiktionary'
        }
    });

    assert.equal(words[0].senses.length, 1);
    assert.deepEqual(words[0].senses[0].sources, ['Dictionary API', 'Wiktionary']);
    assert.equal(words[0].examples.length, 2);
});

test('same spelling merges related source references without duplicating them', () => {
    let words = mergeExistingWords([{
        id: 1,
        word: 'feud',
        definition: 'A prolonged argument.',
        partOfSpeech: 'noun',
        relatedResources: [{
            type: 'phrase',
            title: 'bad blood',
            description: 'A serious feud or long-standing grudge.',
            source: 'Wiktionary',
            sourceUrl: 'https://en.wiktionary.org/wiki/bad_blood'
        }]
    }]);

    words = applyOperation(words, {
        operation: 'upsert',
        word: {
            id: 2,
            word: 'feud',
            definition: 'A prolonged argument.',
            partOfSpeech: 'noun',
            relatedResources: [
                {
                    type: 'phrase',
                    title: 'bad blood',
                    description: 'A serious feud or long-standing grudge.',
                    source: 'Wiktionary',
                    sourceUrl: 'https://en.wiktionary.org/wiki/bad_blood'
                },
                {
                    type: 'film',
                    title: 'Feud (TV series)',
                    description: 'American anthology television series.',
                    source: 'Wikiquote',
                    sourceUrl: 'https://en.wikiquote.org/wiki/Feud_(TV_series)'
                }
            ]
        }
    });

    assert.equal(words[0].relatedResources.length, 2);
    assert.deepEqual(words[0].relatedResources.map(resource => resource.title), [
        'bad blood',
        'Feud (TV series)'
    ]);
});

test('new learning aids replace stale aids when same-spelling entries merge', () => {
    let words = mergeExistingWords([{
        id: 1,
        word: 'serendipity',
        definition: 'A fortunate discovery.',
        learningAids: {
            memoryHook: 'An old scene.',
            adLine: 'An old ad.'
        }
    }]);

    words = applyOperation(words, {
        operation: 'upsert',
        word: {
            id: 2,
            word: 'serendipity',
            definition: 'A fortunate discovery.',
            learningAids: {
                memoryHook: 'A new original scene.',
                adLine: 'A new original ad.'
            }
        }
    });

    assert.deepEqual(words[0].learningAids, {
        memoryHook: 'A new original scene.',
        adLine: 'A new original ad.'
    });
});

test('upsert with the same id replaces edited senses and references', () => {
    let words = mergeExistingWords([{
        id: 15,
        word: 'feud',
        definition: 'An old definition.',
        partOfSpeech: 'noun',
        mastered: true,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        relatedResources: [{
            type: 'phrase',
            title: 'Old phrase',
            description: 'Old reference.',
            source: 'Wiktionary',
            sourceUrl: 'https://en.wiktionary.org/wiki/old_phrase'
        }],
        learningAids: { memoryHook: 'Keep this aid.' }
    }]);

    words = applyOperation(words, {
        operation: 'upsert',
        word: {
            id: 15,
            word: 'feud',
            definition: 'A new definition.',
            partOfSpeech: 'noun',
            mastered: true,
            createdAt: '2026-02-01T00:00:00.000Z',
            updatedAt: '2026-02-02T00:00:00.000Z',
            senses: [{
                definition: 'A new definition.',
                partOfSpeech: 'noun',
                examples: ['They resolved the feud.'],
                synonyms: [],
                antonyms: [],
                sources: ['Manual Entry'],
                sourceUrl: ''
            }],
            relatedResources: [{
                type: 'film',
                title: 'New reference',
                description: 'New source.',
                source: 'Wikiquote',
                sourceUrl: 'https://en.wikiquote.org/wiki/New_reference'
            }]
        }
    });

    assert.equal(words.length, 1);
    assert.equal(words[0].definition, 'A new definition.');
    assert.deepEqual(words[0].senses.map(sense => sense.definition), ['A new definition.']);
    assert.deepEqual(words[0].relatedResources.map(resource => resource.title), ['New reference']);
    assert.equal(words[0].learningAids.memoryHook, 'Keep this aid.');
    assert.equal(words[0].createdAt, '2026-01-01T00:00:00.000Z');
    assert.equal(words[0].mastered, true);
});

test('renaming an updated entry into an existing spelling merges without duplicates', () => {
    let words = mergeExistingWords([
        { id: 16, word: 'oldname', definition: 'Original meaning.' },
        { id: 17, word: 'newname', definition: 'Existing meaning.' }
    ]);

    words = applyOperation(words, {
        operation: 'upsert',
        word: {
            id: 16,
            word: 'newname',
            definition: 'Renamed entry meaning.'
        }
    });

    assert.equal(words.length, 1);
    assert.equal(words[0].word, 'newname');
    assert.deepEqual(words[0].senses.map(sense => sense.definition), [
        'Existing meaning.',
        'Renamed entry meaning.'
    ]);
});

test('mastered updates do not replace merged senses', () => {
    let words = mergeExistingWords([{
        id: 1,
        word: 'feud',
        definition: 'A prolonged argument.',
        partOfSpeech: 'noun'
    }]);
    words = applyOperation(words, {
        operation: 'upsert',
        word: {
            id: 2,
            word: 'feud',
            definition: 'To carry on a feud.',
            partOfSpeech: 'verb'
        }
    });

    words = applyOperation(words, {
        operation: 'mastered',
        wordId: 1,
        wordText: 'feud',
        mastered: true,
        updatedAt: '2026-12-09T10:00:00Z'
    });

    assert.equal(words[0].mastered, true);
    assert.equal(words[0].senses.length, 2);
    assert.equal(words[0].updatedAt, '2026-12-09T10:00:00Z');
});

test('queue applies operations in timestamp order and removes processed requests', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dictionary-queue-'));
    try {
        const dictionaryPath = path.join(root, 'dictionary.json');
        const queuePath = path.join(root, 'sync-queue');
        fs.mkdirSync(queuePath);
        fs.writeFileSync(dictionaryPath, JSON.stringify({ words: [], metadata: {} }));

        const requests = [
            {
                requestId: 'later',
                enqueuedAt: '2026-12-09T10:00:02Z',
                operation: { operation: 'delete', wordId: 10, wordText: 'shared' }
            },
            {
                requestId: 'earlier',
                enqueuedAt: '2026-12-09T10:00:01Z',
                operation: {
                    operation: 'upsert',
                    word: { id: 10, word: 'shared', definition: 'A common meaning.' }
                }
            }
        ];
        for (const request of requests) {
            fs.writeFileSync(path.join(queuePath, `${request.requestId}.json`), JSON.stringify(request));
        }

        const result = processQueue(dictionaryPath, queuePath);
        const dictionary = JSON.parse(fs.readFileSync(dictionaryPath, 'utf8'));
        assert.deepEqual(result, { processed: 2, wordCount: 0 });
        assert.deepEqual(dictionary.words, []);
        assert.deepEqual(fs.readdirSync(queuePath), []);
        assert.equal(dictionary.metadata.processedRequests, 2);
        assert.deepEqual(dictionary.metadata.processedRequestIds, ['earlier', 'later']);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('deletions archive the complete word once before removing it from the active dictionary', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dictionary-delete-archive-'));
    try {
        const dictionaryPath = path.join(root, 'dictionary.json');
        const queuePath = path.join(root, 'sync-queue');
        const archivePath = path.join(root, 'backups', 'deleted-words.json');
        const word = {
            id: 42,
            word: 'serendipity',
            definition: 'A fortunate discovery.',
            senses: [{
                definition: 'A fortunate discovery.',
                partOfSpeech: 'noun',
                examples: ['They found the book by serendipity.'],
                synonyms: ['chance'],
                antonyms: [],
                sources: ['Dictionary API'],
                sourceUrl: ''
            }],
            relatedResources: [{
                type: 'phrase',
                title: 'Happy accident',
                description: 'A fortunate and unexpected discovery.',
                source: 'Wiktionary',
                sourceUrl: 'https://en.wiktionary.org/wiki/happy_accident'
            }]
        };
        const canonicalWord = mergeExistingWords([word])[0];
        const request = {
            requestId: 'delete-serendipity',
            enqueuedAt: '2026-12-09T10:00:00Z',
            operation: { operation: 'delete', wordId: word.id, wordText: word.word }
        };
        fs.mkdirSync(queuePath);
        fs.writeFileSync(dictionaryPath, JSON.stringify({ words: [word], metadata: {} }));
        fs.writeFileSync(
            path.join(queuePath, `${request.requestId}.json`),
            JSON.stringify(request)
        );

        processQueue(dictionaryPath, queuePath, null, archivePath);
        assert.deepEqual(JSON.parse(fs.readFileSync(dictionaryPath, 'utf8')).words, []);
        const archive = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
        assert.equal(archive.version, 1);
        assert.deepEqual(archive.deletedWords, [{
            deletionId: 'delete-serendipity:42',
            requestId: request.requestId,
            deletedAt: request.enqueuedAt,
            word: canonicalWord
        }]);

        const updatedDictionary = JSON.parse(fs.readFileSync(dictionaryPath, 'utf8'));
        updatedDictionary.words = [word];
        fs.writeFileSync(dictionaryPath, JSON.stringify(updatedDictionary));
        processQueue(dictionaryPath, queuePath, request, archivePath);

        const replayedArchive = JSON.parse(fs.readFileSync(archivePath, 'utf8'));
        assert.equal(replayedArchive.deletedWords.length, 1);
        assert.deepEqual(JSON.parse(fs.readFileSync(dictionaryPath, 'utf8')).words, []);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('legacy dispatch payload remains processable during deployment transition', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dictionary-legacy-'));
    try {
        const dictionaryPath = path.join(root, 'dictionary.json');
        const queuePath = path.join(root, 'sync-queue');
        fs.mkdirSync(queuePath);
        fs.writeFileSync(dictionaryPath, JSON.stringify({ words: [], metadata: {} }));

        const result = processQueue(dictionaryPath, queuePath, {
            requestId: 'legacy-run',
            enqueuedAt: '2026-12-09T10:00:00Z',
            operation: {
                operation: 'upsert',
                word: { id: 11, word: 'feuding', definition: 'Taking part in a feud.' }
            }
        });
        const dictionary = JSON.parse(fs.readFileSync(dictionaryPath, 'utf8'));

        assert.deepEqual(result, { processed: 1, wordCount: 1 });
        assert.equal(dictionary.words[0].word, 'feuding');
        assert.deepEqual(dictionary.metadata.processedRequestIds, ['legacy-run']);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});
