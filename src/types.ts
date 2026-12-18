export interface WordSense {
  definition: string;
  partOfSpeech: string;
  examples: string[];
  synonyms: string[];
  antonyms: string[];
  sources: string[];
  sourceUrl: string;
}

export interface RelatedResource {
  type: 'phrase' | 'film' | 'proverb' | 'media';
  title: string;
  description: string;
  source: string;
  sourceUrl: string;
  imageUrl?: string;
  artist?: string;
  license?: string;
  licenseUrl?: string;
}

export interface LearningAids {
  memoryHook?: string;
  adLine?: string;
}

export interface DictionaryWord {
  id: number | string;
  word: string;
  definition: string;
  partOfSpeech: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  pronunciation?: string;
  examples?: string[];
  synonyms?: string[];
  antonyms?: string[];
  source?: string;
  sources?: string[];
  senses?: WordSense[];
  baseForm?: string;
  baseDefinition?: string;
  relatedResources?: RelatedResource[];
  learningAids?: LearningAids;
  mastered?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DictionaryStoreData {
  words: DictionaryWord[];
  metadata?: {
    updatedAt?: string;
    totalWords?: number;
    processedRequestIds?: string[];
  };
}

export interface ScrapeSourceMeta {
  name: string;
  url: string;
  status: 'ok' | 'empty' | 'error';
  count: number;
  note?: string;
}

export interface ScrapedWordPackage {
  word: string;
  pronunciation: string;
  etymology: string;
  senses: WordSense[];
  synonyms: string[];
  antonyms: string[];
  examples: string[];
  vocabNotes: string[];
  slangEntries: Array<{
    definition: string;
    example: string;
    thumbsUp: number;
    sourceUrl: string;
  }>;
  sources: ScrapeSourceMeta[];
}

export interface ScrapedCandidateWord {
  word: string;
  count: number;
  context: string;
}

export interface ScrapedWebpageResult {
  url: string;
  title: string;
  description: string;
  headings: string[];
  excerpts: string[];
  wordCount: number;
  candidateWords: ScrapedCandidateWord[];
  scrapedAt: string;
}

export type DiscoverType = 'gifs' | 'videos' | 'stills' | 'web' | 'images';

export interface DiscoverItem {
  title?: string;
  id?: string;
  channel?: string;
  duration?: string;
  thumb?: string;
  watchUrl?: string;
  gif?: string;
  mp4?: string;
  pageUrl?: string;
  user?: string;
  url?: string;
  host?: string;
  description?: string;
  poster?: string;
  scenes?: string[];
  year?: number | null;
  kind?: string;
  source?: string;
}

export interface DiscoverResult {
  enabled: boolean;
  mode: 'api' | 'scraped';
  sourceLabel: string;
  items: DiscoverItem[];
  next: string | null;
}

export interface GeminiEnrichmentResult {
  baseForm: string;
  baseDefinition: string;
  explanation: string;
  partOfSpeech: string;
  examples: string[];
  memoryHook: string;
  adLine: string;
}

export interface VocabularyStoryResult {
  title: string;
  passage: string;
  tone: string;
  wordNotes: Array<{ word: string; usageNote: string }>;
}

export interface WordNuanceComparison {
  summary: string;
  comparisons: Array<{
    term: string;
    nuance: string;
    register: string;
    example: string;
  }>;
}

export type WorkspaceTab = 'library' | 'lookup' | 'extractor' | 'practice' | 'story';
