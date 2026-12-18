import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type {
  DictionaryStoreData,
  DictionaryWord,
  LearningAids,
  RelatedResource,
  WordSense,
} from './types.ts';

const BUNDLED_DATA_DIR = path.resolve(process.cwd(), 'data');
const SEED_PATH = path.join(BUNDLED_DATA_DIR, 'seed-dictionary.json');

function resolveWritableDataDir(): string {
  if (process.env.VERCEL) {
    return path.join(os.tmpdir(), 'word-shelf-data');
  }
  try {
    fs.accessSync(BUNDLED_DATA_DIR, fs.constants.W_OK);
    return BUNDLED_DATA_DIR;
  } catch {
    return path.join(os.tmpdir(), 'word-shelf-data');
  }
}

const DATA_DIR = resolveWritableDataDir();
const STORE_PATH = path.join(DATA_DIR, 'dictionary.json');
const DELETED_PATH = path.join(DATA_DIR, 'deleted-words.json');

function uniqueStrings(values: unknown[], limit = 20): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    if (typeof val !== 'string') continue;
    const trimmed = val.trim();
    if (!trimmed) continue;
    const key = trimmed.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= limit) break;
  }
  return out;
}

export function normalizeSenses(word: Partial<DictionaryWord>): WordSense[] {
  const rawSenses =
    Array.isArray(word.senses) && word.senses.length > 0
      ? word.senses
      : word.definition
        ? [
            {
              definition: word.definition,
              partOfSpeech: word.partOfSpeech || 'unknown',
              examples: word.examples || [],
              synonyms: word.synonyms || [],
              antonyms: word.antonyms || [],
              sources: word.sources || (word.source ? [word.source] : []),
              sourceUrl: '',
            },
          ]
        : [];

  return rawSenses
    .filter((s) => s && typeof s.definition === 'string' && s.definition.trim().length > 0)
    .map((s) => ({
      definition: s.definition.trim().slice(0, 10000),
      partOfSpeech: (s.partOfSpeech || word.partOfSpeech || 'unknown').slice(0, 80),
      examples: uniqueStrings(Array.isArray(s.examples) ? s.examples : [], 20),
      synonyms: uniqueStrings(Array.isArray(s.synonyms) ? s.synonyms : [], 20),
      antonyms: uniqueStrings(Array.isArray(s.antonyms) ? s.antonyms : [], 20),
      sources: uniqueStrings(Array.isArray(s.sources) ? s.sources : [], 8),
      sourceUrl: typeof s.sourceUrl === 'string' ? s.sourceUrl.slice(0, 2048) : '',
    }));
}

export function mergeSenseRecords(senses: WordSense[]): WordSense[] {
  const merged: WordSense[] = [];
  const positions = new Map<string, number>();

  for (const sense of senses) {
    const key = `${sense.partOfSpeech.toLocaleLowerCase()}\u0000${sense.definition.trim().toLocaleLowerCase()}`;
    const existingIdx = positions.get(key);
    if (existingIdx === undefined) {
      positions.set(key, merged.length);
      merged.push({
        ...sense,
        examples: uniqueStrings(sense.examples, 20),
        synonyms: uniqueStrings(sense.synonyms, 20),
        antonyms: uniqueStrings(sense.antonyms, 20),
        sources: uniqueStrings(sense.sources, 8),
      });
      continue;
    }

    const existing = merged[existingIdx];
    existing.examples = uniqueStrings([...existing.examples, ...sense.examples], 20);
    existing.synonyms = uniqueStrings([...existing.synonyms, ...sense.synonyms], 20);
    existing.antonyms = uniqueStrings([...existing.antonyms, ...sense.antonyms], 20);
    existing.sources = uniqueStrings([...existing.sources, ...sense.sources], 8);
    if (!existing.sourceUrl && sense.sourceUrl) {
      existing.sourceUrl = sense.sourceUrl;
    }
  }

  return merged.slice(0, 20);
}

function mergeRelatedResources(...groups: RelatedResource[][]): RelatedResource[] {
  const merged: RelatedResource[] = [];
  const seen = new Set<string>();
  for (const resource of groups.flat()) {
    if (!resource || typeof resource.sourceUrl !== 'string' || !resource.sourceUrl) continue;
    if (seen.has(resource.sourceUrl)) continue;
    seen.add(resource.sourceUrl);
    merged.push(resource);
    if (merged.length >= 8) break;
  }
  return merged;
}

function mergeLearningAids(
  existing?: LearningAids,
  incoming?: LearningAids
): LearningAids | undefined {
  const memoryHook =
    typeof incoming?.memoryHook === 'string' && incoming.memoryHook.trim()
      ? incoming.memoryHook.trim().slice(0, 600)
      : typeof existing?.memoryHook === 'string'
        ? existing.memoryHook.trim().slice(0, 600)
        : '';
  const adLine =
    typeof incoming?.adLine === 'string' && incoming.adLine.trim()
      ? incoming.adLine.trim().slice(0, 240)
      : typeof existing?.adLine === 'string'
        ? existing.adLine.trim().slice(0, 240)
        : '';
  return memoryHook || adLine ? { memoryHook, adLine } : undefined;
}

function mergeWordEntries(words: DictionaryWord[]): DictionaryWord[] {
  const merged: DictionaryWord[] = [];
  const positions = new Map<string, number>();

  for (const raw of words) {
    if (!raw || typeof raw.word !== 'string' || !raw.word.trim()) continue;
    const key = raw.word.trim().toLocaleLowerCase();
    const senses = normalizeSenses(raw);
    const incoming: DictionaryWord = {
      ...raw,
      word: raw.word.trim(),
      senses,
      definition: senses[0]?.definition || raw.definition || '',
      partOfSpeech: senses[0]?.partOfSpeech || raw.partOfSpeech || 'unknown',
      examples: uniqueStrings(senses.flatMap((s) => s.examples), 20),
      synonyms: uniqueStrings(senses.flatMap((s) => s.synonyms), 20),
      antonyms: uniqueStrings(senses.flatMap((s) => s.antonyms), 20),
      sources: uniqueStrings(senses.flatMap((s) => s.sources), 8),
    };

    const existingIdx = positions.get(key);
    if (existingIdx === undefined) {
      positions.set(key, merged.length);
      merged.push(incoming);
      continue;
    }

    const existing = merged[existingIdx];
    existing.senses = mergeSenseRecords([...(existing.senses || []), ...senses]);
    existing.definition = existing.senses[0]?.definition || existing.definition;
    existing.partOfSpeech = existing.senses[0]?.partOfSpeech || existing.partOfSpeech;
    existing.examples = uniqueStrings(existing.senses.flatMap((s) => s.examples), 20);
    existing.synonyms = uniqueStrings(existing.senses.flatMap((s) => s.synonyms), 20);
    existing.antonyms = uniqueStrings(existing.senses.flatMap((s) => s.antonyms), 20);
    existing.sources = uniqueStrings(existing.senses.flatMap((s) => s.sources), 8);
    existing.mastered =
      String(existing.id) === String(incoming.id)
        ? incoming.mastered === true
        : existing.mastered === true || incoming.mastered === true;
    existing.difficulty = incoming.difficulty || existing.difficulty || 'medium';
    existing.baseForm = incoming.baseForm || existing.baseForm;
    existing.baseDefinition = incoming.baseDefinition || existing.baseDefinition;
    existing.pronunciation = incoming.pronunciation || existing.pronunciation;
    existing.updatedAt =
      incoming.updatedAt > existing.updatedAt ? incoming.updatedAt : existing.updatedAt;
    existing.relatedResources = mergeRelatedResources(
      incoming.relatedResources || [],
      existing.relatedResources || []
    );
    existing.learningAids = mergeLearningAids(existing.learningAids, incoming.learningAids);
  }

  return merged;
}

function ensureStoreInitialized(): DictionaryStoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    if (fs.existsSync(SEED_PATH)) {
      const seedRaw = fs.readFileSync(SEED_PATH, 'utf8');
      const parsed = JSON.parse(seedRaw) as DictionaryStoreData;
      const initial: DictionaryStoreData = {
        words: mergeWordEntries(Array.isArray(parsed.words) ? parsed.words : []),
        metadata: {
          updatedAt: new Date().toISOString(),
          totalWords: Array.isArray(parsed.words) ? parsed.words.length : 0,
          processedRequestIds: [],
        },
      };
      fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const empty: DictionaryStoreData = {
      words: [],
      metadata: { updatedAt: new Date().toISOString(), totalWords: 0, processedRequestIds: [] },
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(empty, null, 2), 'utf8');
    return empty;
  }

  const raw = fs.readFileSync(STORE_PATH, 'utf8');
  const data = JSON.parse(raw) as DictionaryStoreData;
  return {
    words: Array.isArray(data.words) ? data.words : [],
    metadata: data.metadata || {},
  };
}

function persistStore(data: DictionaryStoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

function archiveDeletedWord(word: DictionaryWord): void {
  try {
    let archived: DictionaryWord[] = [];
    if (fs.existsSync(DELETED_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DELETED_PATH, 'utf8'));
      if (Array.isArray(parsed)) archived = parsed;
    }
    const filtered = archived.filter((item) => String(item.id) !== String(word.id));
    filtered.unshift({ ...word, updatedAt: new Date().toISOString() });
    fs.writeFileSync(DELETED_PATH, JSON.stringify(filtered.slice(0, 500), null, 2), 'utf8');
  } catch {
    // Non-fatal archive error
  }
}

export function getDeletedWords(): DictionaryWord[] {
  try {
    if (!fs.existsSync(DELETED_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(DELETED_PATH, 'utf8'));
    return Array.isArray(parsed) ? (parsed as DictionaryWord[]) : [];
  } catch {
    return [];
  }
}

export function restoreDeletedWord(wordId: number | string): {
  data: DictionaryStoreData;
  word?: DictionaryWord;
} {
  const deleted = getDeletedWords();
  const target = deleted.find((w) => String(w.id) === String(wordId));
  if (!target) {
    throw new Error('Archived word not found.');
  }
  const remainingDeleted = deleted.filter((w) => String(w.id) !== String(wordId));
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DELETED_PATH, JSON.stringify(remainingDeleted, null, 2), 'utf8');
  } catch {
    // Non-fatal archive update error
  }
  const result = applySyncOperation({
    operation: 'upsert',
    word: {
      ...target,
      word: target.word,
      definition: target.definition,
    },
  });
  return { data: result.data, word: result.word };
}

export function getDictionaryData(): DictionaryStoreData {
  return ensureStoreInitialized();
}

export type SyncOperation =
  | {
      operation: 'upsert';
      word: Partial<DictionaryWord> & { word: string; definition: string };
    }
  | {
      operation: 'delete';
      wordId: number | string;
      wordText?: string;
    }
  | {
      operation: 'mastered';
      wordId: number | string;
      wordText?: string;
      mastered: boolean;
      updatedAt?: string;
    };

export function applySyncOperation(op: SyncOperation): {
  requestId: string;
  data: DictionaryStoreData;
  word?: DictionaryWord;
} {
  const store = ensureStoreInitialized();
  const requestId = randomUUID();
  const now = new Date().toISOString();

  if (op.operation === 'delete') {
    const target = store.words.find(
      (w) =>
        String(w.id) === String(op.wordId) ||
        (op.wordText && w.word.trim().toLocaleLowerCase() === op.wordText.trim().toLocaleLowerCase())
    );
    if (target) archiveDeletedWord(target);
    store.words = store.words.filter(
      (w) =>
        String(w.id) !== String(op.wordId) &&
        !(
          op.wordText &&
          w.word.trim().toLocaleLowerCase() === op.wordText.trim().toLocaleLowerCase()
        )
    );
  } else if (op.operation === 'mastered') {
    store.words = store.words.map((w) => {
      const matches =
        String(w.id) === String(op.wordId) ||
        (op.wordText && w.word.trim().toLocaleLowerCase() === op.wordText.trim().toLocaleLowerCase());
      if (!matches) return w;
      return {
        ...w,
        mastered: Boolean(op.mastered),
        updatedAt: op.updatedAt || now,
      };
    });
  } else if (op.operation === 'upsert') {
    const incomingRaw = op.word;
    const existingById = store.words.find((w) => String(w.id) === String(incomingRaw.id));
    const senses = normalizeSenses(incomingRaw);
    const normalized: DictionaryWord = {
      id: incomingRaw.id ?? Date.now() + Math.random(),
      word: incomingRaw.word.trim().slice(0, 200),
      definition: (senses[0]?.definition || incomingRaw.definition || '').trim().slice(0, 10000),
      partOfSpeech: (incomingRaw.partOfSpeech || senses[0]?.partOfSpeech || 'unknown').slice(0, 80),
      difficulty:
        incomingRaw.difficulty === 'easy' ||
        incomingRaw.difficulty === 'medium' ||
        incomingRaw.difficulty === 'hard'
          ? incomingRaw.difficulty
          : existingById?.difficulty || 'medium',
      pronunciation: (incomingRaw.pronunciation || existingById?.pronunciation || '').slice(0, 200),
      examples: uniqueStrings(senses.flatMap((s) => s.examples), 20),
      synonyms: uniqueStrings(senses.flatMap((s) => s.synonyms), 20),
      antonyms: uniqueStrings(senses.flatMap((s) => s.antonyms), 20),
      source: (incomingRaw.source || existingById?.source || 'Dictionary Manager').slice(0, 100),
      sources: uniqueStrings(senses.flatMap((s) => s.sources), 8),
      senses,
      baseForm: incomingRaw.baseForm?.trim().slice(0, 200) || existingById?.baseForm,
      baseDefinition:
        incomingRaw.baseDefinition?.trim().slice(0, 10000) || existingById?.baseDefinition,
      relatedResources: Array.isArray(incomingRaw.relatedResources)
        ? incomingRaw.relatedResources.slice(0, 8)
        : existingById?.relatedResources,
      learningAids: mergeLearningAids(existingById?.learningAids, incomingRaw.learningAids),
      mastered:
        incomingRaw.mastered !== undefined
          ? Boolean(incomingRaw.mastered)
          : existingById?.mastered === true,
      createdAt: incomingRaw.createdAt || existingById?.createdAt || now,
      updatedAt: now,
    };

    if (existingById) {
      const remaining = store.words.filter((w) => String(w.id) !== String(existingById.id));
      store.words = mergeWordEntries([...remaining, normalized]);
    } else {
      store.words = mergeWordEntries([...store.words, normalized]);
    }
  }

  const processed = Array.isArray(store.metadata?.processedRequestIds)
    ? [...store.metadata.processedRequestIds, requestId].slice(-100)
    : [requestId];

  store.metadata = {
    updatedAt: now,
    totalWords: store.words.length,
    processedRequestIds: processed,
  };

  persistStore(store);

  const affectedWord =
    op.operation === 'upsert'
      ? store.words.find(
          (w) =>
            String(w.id) === String(op.word.id) ||
            w.word.toLocaleLowerCase() === op.word.word.trim().toLocaleLowerCase()
        )
      : op.operation === 'mastered'
        ? store.words.find((w) => String(w.id) === String(op.wordId))
        : undefined;

  return { requestId, data: store, word: affectedWord };
}
