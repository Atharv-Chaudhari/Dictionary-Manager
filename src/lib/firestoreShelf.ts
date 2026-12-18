import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type { DictionaryWord, LearningAids, RelatedResource, WordSense } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface ShelfMeta {
  ownerId: string;
  starterSeeded: boolean;
  seededCount: number;
}

export function toValidWordId(wordText: string, existingId?: number | string): string {
  if (
    typeof existingId === 'string' &&
    existingId.length >= 1 &&
    existingId.length <= 128 &&
    /^[a-zA-Z0-9_\-]+$/.test(existingId)
  ) {
    return existingId;
  }
  const baseSlug = wordText
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);

  if (baseSlug) return baseSlug;

  // Deterministic safe fallback for non-ASCII phrases
  let hash = 0;
  for (let i = 0; i < wordText.length; i++) {
    hash = (hash * 31 + wordText.charCodeAt(i)) >>> 0;
  }
  return `w-${hash.toString(36)}`;
}

function clampString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function clampStringArray(val: unknown, maxItems: number, maxLen = 400): string[] {
  if (!Array.isArray(val)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of val) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeSenses(senses: WordSense[] | undefined): WordSense[] {
  if (!Array.isArray(senses)) return [];
  return senses
    .filter((s) => s && typeof s.definition === 'string' && s.definition.trim())
    .slice(0, 10)
    .map((s) => ({
      definition: clampString(s.definition, 2000),
      partOfSpeech: clampString(s.partOfSpeech || 'unknown', 80) || 'unknown',
      examples: clampStringArray(s.examples, 8, 500),
      synonyms: clampStringArray(s.synonyms, 12, 80),
      antonyms: clampStringArray(s.antonyms, 12, 80),
      sources: clampStringArray(s.sources, 6, 80),
      sourceUrl: clampString(s.sourceUrl, 1000),
    }));
}

function sanitizeResources(resources: RelatedResource[] | undefined): RelatedResource[] {
  if (!Array.isArray(resources)) return [];
  return resources
    .filter((r) => r && typeof r.title === 'string' && typeof r.sourceUrl === 'string' && r.sourceUrl)
    .slice(0, 8)
    .map((r) => {
      const cleaned: RelatedResource = {
        type: r.type === 'film' || r.type === 'proverb' || r.type === 'media' ? r.type : 'phrase',
        title: clampString(r.title, 200),
        description: clampString(r.description, 500),
        source: clampString(r.source, 100),
        sourceUrl: clampString(r.sourceUrl, 1000),
      };
      if (r.imageUrl) cleaned.imageUrl = clampString(r.imageUrl, 1000);
      if (r.artist) cleaned.artist = clampString(r.artist, 120);
      if (r.license) cleaned.license = clampString(r.license, 80);
      if (r.licenseUrl) cleaned.licenseUrl = clampString(r.licenseUrl, 1000);
      return cleaned;
    });
}

function sanitizeLearningAids(aids?: LearningAids): LearningAids | undefined {
  if (!aids) return undefined;
  const memoryHook = clampString(aids.memoryHook, 600);
  const adLine = clampString(aids.adLine, 240);
  if (!memoryHook && !adLine) return undefined;
  const out: LearningAids = {};
  if (memoryHook) out.memoryHook = memoryHook;
  if (adLine) out.adLine = adLine;
  return out;
}

function buildFirestoreWordFields(
  uid: string,
  payload: Partial<DictionaryWord> & { word: string; definition: string }
): Record<string, unknown> {
  const difficulty =
    payload.difficulty === 'easy' || payload.difficulty === 'hard' ? payload.difficulty : 'medium';
  const docData: Record<string, unknown> = {
    ownerId: uid,
    word: clampString(payload.word, 200),
    definition: clampString(payload.definition, 5000),
    partOfSpeech: clampString(payload.partOfSpeech || 'unknown', 80) || 'unknown',
    difficulty,
    mastered: Boolean(payload.mastered),
  };

  const pronunciation = clampString(payload.pronunciation, 200);
  if (pronunciation) docData.pronunciation = pronunciation;

  const source = clampString(payload.source, 100);
  if (source) docData.source = source;

  const baseForm = clampString(payload.baseForm, 200);
  if (baseForm) docData.baseForm = baseForm;

  const baseDefinition = clampString(payload.baseDefinition, 5000);
  if (baseDefinition) docData.baseDefinition = baseDefinition;

  const examples = clampStringArray(payload.examples, 12, 500);
  if (examples.length) docData.examples = examples;

  const synonyms = clampStringArray(payload.synonyms, 20, 80);
  if (synonyms.length) docData.synonyms = synonyms;

  const antonyms = clampStringArray(payload.antonyms, 20, 80);
  if (antonyms.length) docData.antonyms = antonyms;

  const sources = clampStringArray(payload.sources, 8, 80);
  if (sources.length) docData.sources = sources;

  const senses = sanitizeSenses(payload.senses);
  if (senses.length) docData.senses = senses;

  const relatedResources = sanitizeResources(payload.relatedResources);
  if (relatedResources.length) docData.relatedResources = relatedResources;

  const learningAids = sanitizeLearningAids(payload.learningAids);
  if (learningAids) docData.learningAids = learningAids;

  return docData;
}

function toIsoDate(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') return value;
  return new Date().toISOString();
}

function mapDocToWord(id: string, data: DocumentData): DictionaryWord {
  return {
    id,
    word: String(data.word || ''),
    definition: String(data.definition || ''),
    partOfSpeech: String(data.partOfSpeech || 'unknown'),
    difficulty:
      data.difficulty === 'easy' || data.difficulty === 'hard' ? data.difficulty : 'medium',
    pronunciation: typeof data.pronunciation === 'string' ? data.pronunciation : '',
    examples: Array.isArray(data.examples) ? data.examples : [],
    synonyms: Array.isArray(data.synonyms) ? data.synonyms : [],
    antonyms: Array.isArray(data.antonyms) ? data.antonyms : [],
    source: typeof data.source === 'string' ? data.source : undefined,
    sources: Array.isArray(data.sources) ? data.sources : [],
    senses: Array.isArray(data.senses) ? data.senses : [],
    baseForm: typeof data.baseForm === 'string' ? data.baseForm : undefined,
    baseDefinition: typeof data.baseDefinition === 'string' ? data.baseDefinition : undefined,
    relatedResources: Array.isArray(data.relatedResources) ? data.relatedResources : [],
    learningAids:
      data.learningAids && typeof data.learningAids === 'object' ? data.learningAids : undefined,
    mastered: data.mastered === true,
    createdAt: toIsoDate(data.createdAt),
    updatedAt: toIsoDate(data.updatedAt),
  };
}

export function subscribeUserWords(
  uid: string,
  onWords: (words: DictionaryWord[]) => void,
  onError: (err: Error) => void
): () => void {
  const path = `users/${uid}/words`;
  const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(250));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => mapDocToWord(d.id, d.data()));
      onWords(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function upsertWordInFirestore(
  uid: string,
  payload: Partial<DictionaryWord> & { word: string; definition: string }
): Promise<DictionaryWord> {
  const wordId = toValidWordId(payload.word, payload.id);
  const docPath = `users/${uid}/words/${wordId}`;
  const ref = doc(db, docPath);

  let exists = false;
  try {
    const snap = await getDoc(ref);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  const fields = buildFirestoreWordFields(uid, payload);

  try {
    if (exists) {
      const updatePayload: Record<string, unknown> = { ...fields, updatedAt: serverTimestamp() };
      delete updatePayload.ownerId;
      await updateDoc(ref, updatePayload);
    } else {
      await setDoc(ref, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const fresh = await getDoc(ref);
    if (fresh.exists()) {
      return mapDocToWord(fresh.id, fresh.data());
    }
  } catch (error) {
    handleFirestoreError(error, exists ? OperationType.UPDATE : OperationType.CREATE, docPath);
  }

  return {
    ...payload,
    id: wordId,
    partOfSpeech: String(fields.partOfSpeech),
    createdAt: payload.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function toggleMasteredInFirestore(
  uid: string,
  word: DictionaryWord,
  mastered: boolean
): Promise<void> {
  const wordId = toValidWordId(word.word, word.id);
  const docPath = `users/${uid}/words/${wordId}`;
  try {
    await updateDoc(doc(db, docPath), {
      mastered,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, docPath);
  }
}

export async function archiveAndDeleteWordInFirestore(
  uid: string,
  word: DictionaryWord
): Promise<string> {
  const wordId = toValidWordId(word.word, word.id);
  const wordPath = `users/${uid}/words/${wordId}`;
  const archivePath = `users/${uid}/archivedWords/${wordId}`;

  try {
    const snap = await getDoc(doc(db, wordPath));
    const batch = writeBatch(db);
    if (snap.exists()) {
      const existingData = snap.data();
      batch.set(doc(db, archivePath), {
        ...existingData,
        ownerId: uid,
        archivedAt: serverTimestamp(),
      });
    } else {
      const fields = buildFirestoreWordFields(uid, word);
      batch.set(doc(db, archivePath), {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        archivedAt: serverTimestamp(),
      });
    }
    batch.delete(doc(db, wordPath));
    await batch.commit();
    return wordId;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, wordPath);
  }
}

export async function fetchUserArchivedWords(uid: string): Promise<DictionaryWord[]> {
  const path = `users/${uid}/archivedWords`;
  try {
    const q = query(collection(db, path), orderBy('archivedAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapDocToWord(d.id, d.data()));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function restoreArchivedWordInFirestore(
  uid: string,
  wordIdInput: number | string
): Promise<DictionaryWord | undefined> {
  const wordId = String(wordIdInput);
  const archivePath = `users/${uid}/archivedWords/${wordId}`;
  const wordPath = `users/${uid}/words/${wordId}`;

  try {
    const snap = await getDoc(doc(db, archivePath));
    if (!snap.exists()) return undefined;
    const data = snap.data();
    const { archivedAt: _archivedAt, ...rest } = data;
    const batch = writeBatch(db);
    batch.set(doc(db, wordPath), {
      ...rest,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, archivePath));
    await batch.commit();
    return mapDocToWord(wordId, rest);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, wordPath);
  }
}

export async function fetchShelfMeta(uid: string): Promise<ShelfMeta | null> {
  const path = `users/${uid}/meta/shelf`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      ownerId: String(data.ownerId || uid),
      starterSeeded: data.starterSeeded === true,
      seededCount: Number(data.seededCount || 0),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function importStarterWordsToFirestore(
  uid: string,
  starterWords: DictionaryWord[],
  countLimit: number
): Promise<number> {
  const selected = starterWords.slice(0, countLimit);
  const metaPath = `users/${uid}/meta/shelf`;

  try {
    // Commit in chunks of 25 operations to stay comfortably within Firestore batch limits
    for (let i = 0; i < selected.length; i += 25) {
      const chunk = selected.slice(i, i + 25);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const wordId = toValidWordId(item.word);
        const fields = buildFirestoreWordFields(uid, item);
        batch.set(doc(db, `users/${uid}/words/${wordId}`), {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (i + 25 >= selected.length) {
        const metaSnap = await getDoc(doc(db, metaPath));
        if (metaSnap.exists()) {
          batch.update(doc(db, metaPath), {
            starterSeeded: true,
            seededCount: selected.length,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, metaPath), {
            ownerId: uid,
            starterSeeded: true,
            seededCount: selected.length,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
    return selected.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/words`);
  }
}
