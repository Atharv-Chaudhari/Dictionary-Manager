import React, { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { enrichWord, scrapeWord } from '../lib/api';
import { speakText } from '../lib/speech';
import type {
  DictionaryWord,
  GeminiEnrichmentResult,
  ScrapedWordPackage,
  WordSense,
} from '../types';

interface LookupViewProps {
  initialQuery?: string;
  existingWords: DictionaryWord[];
  onSaveWord: (
    word: Partial<DictionaryWord> & { word: string; definition: string }
  ) => Promise<DictionaryWord | undefined>;
  onOpenWord: (id: number | string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

const SAMPLE_WORDS = ['ephemeral', 'quixotic', 'perspicacious', 'sonder', 'mercurial'];

export function LookupView({
  initialQuery = '',
  existingWords,
  onSaveWord,
  onOpenWord,
  onNotify,
}: LookupViewProps) {
  const [mode, setMode] = useState<'scrape' | 'manual'>('scrape');
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(false);
  const [scraped, setScraped] = useState<ScrapedWordPackage | null>(null);
  const [selectedSenseIndices, setSelectedSenseIndices] = useState<number[]>([0, 1, 2]);
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [aiPreview, setAiPreview] = useState<GeminiEnrichmentResult | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Manual entry state
  const [manualWord, setManualWord] = useState('');
  const [manualPos, setManualPos] = useState('noun');
  const [manualPron, setManualPron] = useState('');
  const [manualDef, setManualDef] = useState('');
  const [manualExample, setManualExample] = useState('');
  const [manualSynonyms, setManualSynonyms] = useState('');

  const runLookup = async (term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setQuery(clean);
    setMode('scrape');
    setLoading(true);
    setError('');
    setAiPreview(null);
    try {
      const data = await scrapeWord(clean);
      setScraped(data);
      const initialIndices = data.senses.slice(0, 4).map((_, i) => i);
      setSelectedSenseIndices(initialIndices);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialQuery.trim()) {
      runLookup(initialQuery);
    }
  }, [initialQuery]);

  const matchingSaved = scraped
    ? existingWords.find((w) => w.word.toLowerCase() === scraped.word.toLowerCase())
    : undefined;

  const toggleSense = (idx: number) => {
    setSelectedSenseIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const handlePreviewEnrich = async () => {
    if (!scraped) return;
    setEnriching(true);
    try {
      const chosenSenses = selectedSenseIndices
        .map((i) => scraped.senses[i])
        .filter(Boolean);
      const res = await enrichWord(
        scraped.word,
        (chosenSenses.length ? chosenSenses : scraped.senses).map((s) => ({
          partOfSpeech: s.partOfSpeech,
          definition: s.definition,
        }))
      );
      if (!res.enabled) {
        onNotify(res.reason, 'error');
        return;
      }
      setAiPreview(res.result);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI preview failed.', 'error');
    } finally {
      setEnriching(false);
    }
  };

  const handleSaveScraped = async () => {
    if (!scraped) return;
    const chosen: WordSense[] = selectedSenseIndices
      .map((i) => scraped.senses[i])
      .filter(Boolean);
    const activeSenses = chosen.length > 0 ? chosen : scraped.senses.slice(0, 3);
    const fallbackDef =
      activeSenses[0]?.definition ||
      scraped.vocabNotes[0] ||
      scraped.slangEntries[0]?.definition ||
      aiPreview?.explanation ||
      '';

    if (!fallbackDef) {
      onNotify('No definition found to save. Try manual entry.', 'error');
      return;
    }

    setSaving(true);
    try {
      const saved = await onSaveWord({
        word: scraped.word,
        definition: fallbackDef,
        partOfSpeech: activeSenses[0]?.partOfSpeech || aiPreview?.partOfSpeech || 'unknown',
        difficulty,
        pronunciation: scraped.pronunciation,
        synonyms: scraped.synonyms,
        antonyms: scraped.antonyms,
        examples: Array.from(
          new Set([...scraped.examples, ...(aiPreview?.examples || [])])
        ).slice(0, 10),
        senses: activeSenses.length
          ? activeSenses
          : [
              {
                definition: fallbackDef,
                partOfSpeech: aiPreview?.partOfSpeech || 'unknown',
                examples: aiPreview?.examples || [],
                synonyms: scraped.synonyms,
                antonyms: scraped.antonyms,
                sources: ['Word Shelf'],
                sourceUrl: '',
              },
            ],
        baseForm:
          aiPreview?.baseForm && aiPreview.baseForm.toLowerCase() !== scraped.word.toLowerCase()
            ? aiPreview.baseForm
            : undefined,
        baseDefinition: aiPreview?.baseDefinition || undefined,
        learningAids: aiPreview
          ? { memoryHook: aiPreview.memoryHook, adLine: aiPreview.adLine }
          : undefined,
        source: activeSenses[0]?.sources?.[0] || 'Multi-Source Scraper',
      });
      onNotify(`Saved "${scraped.word}" to your shelf.`);
      if (saved) onOpenWord(saved.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save word.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualWord.trim() || !manualDef.trim()) {
      onNotify('Word and definition are required.', 'error');
      return;
    }
    setSaving(true);
    try {
      const synonyms = manualSynonyms
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const examples = manualExample.trim() ? [manualExample.trim()] : [];
      const saved = await onSaveWord({
        word: manualWord.trim(),
        definition: manualDef.trim(),
        partOfSpeech: manualPos.trim() || 'unknown',
        pronunciation: manualPron.trim(),
        difficulty,
        examples,
        synonyms,
        senses: [
          {
            definition: manualDef.trim(),
            partOfSpeech: manualPos.trim() || 'unknown',
            examples,
            synonyms,
            antonyms: [],
            sources: ['Manual Entry'],
            sourceUrl: '',
          },
        ],
        source: 'Manual Entry',
      });
      onNotify(`Added "${manualWord.trim()}" to your shelf.`);
      setManualWord('');
      setManualDef('');
      setManualExample('');
      setManualSynonyms('');
      setManualPron('');
      if (saved) onOpenWord(saved.id);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not save word.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
              Multi-Source Dictionary Lookup
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Query Free Dictionary, Merriam-Webster, Wiktionary, Vocabulary.com, Urban Dictionary, and Datamuse simultaneously.
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setMode('scrape')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === 'scrape'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Live Web Lookup
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                mode === 'manual'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Manual Entry
            </button>
          </div>
        </div>

        {mode === 'scrape' ? (
          <div className="mt-5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runLookup(query);
              }}
              className="flex flex-wrap gap-2.5"
            >
              <div className="relative min-w-[240px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Enter any English word or phrase..."
                  className="h-11 w-full rounded-lg border border-slate-300 bg-white pr-4 pl-10 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={loading || !query.trim()}
                className="inline-flex h-11 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-medium text-white whitespace-nowrap transition-colors hover:bg-indigo-700 disabled:opacity-50"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Search className="h-4 w-4" />
                )}
                Scrape Sources
              </button>
            </form>

            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Try:</span>
              {SAMPLE_WORDS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => runLookup(sample)}
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  {sample}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveManual} className="mt-6 space-y-4">
            <div className="grid gap-4 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Word or Phrase *
                </label>
                <input
                  value={manualWord}
                  onChange={(e) => setManualWord(e.target.value)}
                  placeholder="e.g. defenestration"
                  required
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Part of Speech
                </label>
                <input
                  value={manualPos}
                  onChange={(e) => setManualPos(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Difficulty
                </label>
                <select
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Definition *
              </label>
              <textarea
                rows={3}
                value={manualDef}
                onChange={(e) => setManualDef(e.target.value)}
                required
                placeholder="Write a clear definition..."
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Pronunciation (optional)
                </label>
                <input
                  value={manualPron}
                  onChange={(e) => setManualPron(e.target.value)}
                  placeholder="/.../"
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Synonyms (comma-separated)
                </label>
                <input
                  value={manualSynonyms}
                  onChange={(e) => setManualSynonyms(e.target.value)}
                  placeholder="fleeting, transient, momentary"
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Example Sentence (optional)
              </label>
              <input
                value={manualExample}
                onChange={(e) => setManualExample(e.target.value)}
                placeholder="Use the word in a sentence..."
                className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Add to Shelf
              </button>
            </div>
          </form>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {mode === 'scrape' && scraped && (
        <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {/* Scraped Word Header */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 p-6 dark:border-slate-800">
            <div>
              <div className="flex flex-wrap items-baseline gap-3">
                <h2 className="font-display text-3xl font-bold text-slate-900 dark:text-slate-50">
                  {scraped.word}
                </h2>
                {scraped.pronunciation && (
                  <span className="font-mono text-sm text-slate-500 dark:text-slate-400">
                    {scraped.pronunciation}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => speakText(scraped.word)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                {scraped.sources.map((src) => (
                  <a
                    key={src.name}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:text-indigo-600 dark:hover:text-indigo-400"
                  >
                    <span>{src.name}</span>
                    <span className="tabular-nums text-slate-400">({src.count})</span>
                  </a>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Difficulty for saved word"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'easy' | 'medium' | 'hard')}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>

              <button
                type="button"
                onClick={handlePreviewEnrich}
                disabled={enriching}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {enriching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                )}
                Preview AI Insights
              </button>

              {matchingSaved && (
                <button
                  type="button"
                  onClick={() => onOpenWord(matchingSaved.id)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 whitespace-nowrap hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300"
                >
                  <Check className="h-3.5 w-3.5" />
                  Already in shelf (View)
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveScraped}
                disabled={saving}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white whitespace-nowrap hover:bg-indigo-700 disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
                {matchingSaved ? 'Merge into Shelf' : 'Save to Shelf'}
              </button>
            </div>
          </div>

          {/* AI Preview Block */}
          {aiPreview && (
            <div className="border-b border-slate-200 bg-indigo-50/50 p-6 dark:border-slate-800 dark:bg-indigo-950/20">
              <div className="text-xs font-semibold text-indigo-700 dark:text-indigo-300">
                AI Memory Hook & Lemma Analysis
              </div>
              <p className="mt-1.5 text-sm text-slate-800 dark:text-slate-200">
                {aiPreview.explanation}
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="font-semibold text-slate-500 dark:text-slate-400">
                    Scene Hook
                  </div>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">
                    {aiPreview.memoryHook}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="font-semibold text-slate-500 dark:text-slate-400">
                    Signature Line
                  </div>
                  <p className="mt-1 italic text-slate-700 dark:text-slate-300">
                    “{aiPreview.adLine}”
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Senses Selector */}
          <div className="p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Select Senses to Save ({selectedSenseIndices.length} of {scraped.senses.length})
              </h3>
              {scraped.etymology && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Etymology included
                </span>
              )}
            </div>

            {scraped.senses.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                Standard dictionary senses were empty. Check Vocabulary.com notes or Urban Dictionary entries below.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {scraped.senses.map((sense, idx) => {
                  const checked = selectedSenseIndices.includes(idx);
                  return (
                    <label
                      key={idx}
                      className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 transition-colors ${
                        checked
                          ? 'border-indigo-300 bg-indigo-50/40 dark:border-indigo-800 dark:bg-indigo-950/30'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSense(idx)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-slate-800 dark:text-slate-200">
                          {sense.definition}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                          <span>{sense.partOfSpeech}</span>
                          <span aria-hidden="true">·</span>
                          <span>{sense.sources.join(', ')}</span>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            {scraped.etymology && (
              <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Origin & Etymology
                </h4>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {scraped.etymology}
                </p>
              </div>
            )}

            {scraped.vocabNotes.length > 0 && (
              <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Editorial Commentary (Vocabulary.com)
                </h4>
                <div className="mt-2 space-y-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {scraped.vocabNotes.map((note, idx) => (
                    <p key={idx}>{note}</p>
                  ))}
                </div>
              </div>
            )}

            {scraped.slangEntries.length > 0 && (
              <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Colloquial & Slang Usage (Urban Dictionary)
                </h4>
                <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
                  {scraped.slangEntries.map((entry, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                    >
                      <p className="leading-relaxed text-slate-800 dark:text-slate-200">
                        {entry.definition}
                      </p>
                      {entry.example && (
                        <p className="mt-1.5 italic text-slate-500 dark:text-slate-400">
                          “{entry.example}”
                        </p>
                      )}
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span className="tabular-nums">{entry.thumbsUp} upvotes</span>
                        <a
                          href={entry.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-400"
                        >
                          Source <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
