import type {
  DictionaryStoreData,
  DictionaryWord,
  DiscoverResult,
  DiscoverType,
  GeminiEnrichmentResult,
  ScrapedWebpageResult,
  ScrapedWordPackage,
  VocabularyStoryResult,
  WordNuanceComparison,
} from '../types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function fetchDictionary(): Promise<DictionaryStoreData> {
  try {
    return await requestJson<DictionaryStoreData>('/api/sync');
  } catch {
    return await requestJson<DictionaryStoreData>('/seed-dictionary.json');
  }
}

export function upsertWord(
  word: Partial<DictionaryWord> & { word: string; definition: string }
): Promise<{ accepted: boolean; word?: DictionaryWord; totalWords: number; updatedAt?: string }> {
  return requestJson('/api/sync', {
    method: 'POST',
    body: JSON.stringify({ operation: 'upsert', word }),
  });
}

export function toggleMasteredWord(
  wordId: number | string,
  wordText: string,
  mastered: boolean
): Promise<{ accepted: boolean; word?: DictionaryWord; totalWords: number }> {
  return requestJson('/api/sync', {
    method: 'POST',
    body: JSON.stringify({
      operation: 'mastered',
      wordId,
      wordText,
      mastered,
      updatedAt: new Date().toISOString(),
    }),
  });
}

export function deleteWord(
  wordId: number | string,
  wordText?: string
): Promise<{ accepted: boolean; totalWords: number }> {
  return requestJson('/api/sync', {
    method: 'POST',
    body: JSON.stringify({ operation: 'delete', wordId, wordText }),
  });
}

export function fetchDeletedWords(): Promise<{ words: DictionaryWord[] }> {
  return requestJson('/api/deleted');
}

export function restoreWord(
  wordId: number | string
): Promise<{ restored: boolean; word?: DictionaryWord; totalWords: number }> {
  return requestJson('/api/restore', {
    method: 'POST',
    body: JSON.stringify({ wordId }),
  });
}

export function scrapeWord(word: string): Promise<ScrapedWordPackage> {
  return requestJson('/api/scrape/word', {
    method: 'POST',
    body: JSON.stringify({ word }),
  });
}

export function scrapeUrl(url: string): Promise<ScrapedWebpageResult> {
  return requestJson('/api/scrape/url', {
    method: 'POST',
    body: JSON.stringify({ url }),
  });
}

export function discoverMedia(params: {
  type: DiscoverType;
  query: string;
  year?: number | null;
  cursor?: string | null;
}): Promise<DiscoverResult> {
  return requestJson('/api/discover', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export function enrichWord(
  word: string,
  senses: Array<{ partOfSpeech: string; definition: string }>
): Promise<
  | { enabled: true; model: string; result: GeminiEnrichmentResult }
  | { enabled: false; reason: string }
> {
  return requestJson('/api/enrich', {
    method: 'POST',
    body: JSON.stringify({ word, senses }),
  });
}

export function weaveStory(
  words: Array<{ word: string; definition: string; partOfSpeech?: string }>,
  tone: string
): Promise<
  | { enabled: true; model: string; result: VocabularyStoryResult }
  | { enabled: false; reason: string }
> {
  return requestJson('/api/story', {
    method: 'POST',
    body: JSON.stringify({ words, tone }),
  });
}

export function compareNuances(
  word: string,
  peers: string[]
): Promise<
  | { enabled: true; model: string; result: WordNuanceComparison }
  | { enabled: false; reason: string }
> {
  return requestJson('/api/compare', {
    method: 'POST',
    body: JSON.stringify({ word, peers }),
  });
}
