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
