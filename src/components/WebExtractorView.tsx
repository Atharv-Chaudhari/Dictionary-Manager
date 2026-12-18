import { useState } from 'react';
import {
  Check,
  ExternalLink,
  Globe,
  Loader2,
  Plus,
} from 'lucide-react';
import { scrapeUrl, scrapeWord } from '../lib/api';
import type { DictionaryWord, ScrapedCandidateWord, ScrapedWebpageResult } from '../types';

interface WebExtractorViewProps {
  existingWords: DictionaryWord[];
  onSaveWord: (
    word: Partial<DictionaryWord> & { word: string; definition: string }
  ) => Promise<DictionaryWord | undefined>;
  onOpenWord: (id: number | string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

const PRESET_URLS = [
  { label: 'Wikipedia: Rhetoric', url: 'https://en.wikipedia.org/wiki/Rhetoric' },
  { label: 'Wikipedia: Serendipity', url: 'https://en.wikipedia.org/wiki/Serendipity' },
  { label: 'Wikipedia: Typography', url: 'https://en.wikipedia.org/wiki/Typography' },
];

export function WebExtractorView({
  existingWords,
  onSaveWord,
  onOpenWord,
  onNotify,
}: WebExtractorViewProps) {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScrapedWebpageResult | null>(null);
  const [addingWord, setAddingWord] = useState<string | null>(null);
  const [error, setError] = useState('');

  const handleScrapeUrl = async (targetUrl?: string) => {
    const raw = (targetUrl ?? url).trim();
    if (!raw) return;
    setUrl(raw);
    setLoading(true);
    setError('');
    try {
      const data = await scrapeUrl(raw);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not extract webpage.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickAdd = async (candidate: ScrapedCandidateWord) => {
    if (!result) return;
    setAddingWord(candidate.word);
    try {
      const pkg = await scrapeWord(candidate.word);
      const topSense = pkg.senses[0];
      const definition =
        topSense?.definition ||
        pkg.vocabNotes[0] ||
        `Encountered in "${result.title}": ${candidate.context}`;

      const examples = Array.from(
        new Set([candidate.context, ...pkg.examples].filter(Boolean))
      ).slice(0, 8);

      const saved = await onSaveWord({
        word: pkg.word || candidate.word,
        definition,
        partOfSpeech: topSense?.partOfSpeech || 'unknown',
        pronunciation: pkg.pronunciation,
        synonyms: pkg.synonyms,
        antonyms: pkg.antonyms,
        examples,
        senses: pkg.senses.length
          ? pkg.senses.slice(0, 4)
          : [
              {
                definition,
                partOfSpeech: 'unknown',
                examples,
                synonyms: pkg.synonyms,
                antonyms: pkg.antonyms,
                sources: ['Web Extractor'],
                sourceUrl: result.url,
              },
            ],
        relatedResources: [
          {
            type: 'phrase',
            title: result.title,
            description: candidate.context,
            source: new URL(result.url).hostname.replace(/^www\./, ''),
            sourceUrl: result.url,
          },
        ],
      });
      onNotify(`Added "${candidate.word}" from article.`);
      if (saved) {
        // Stay on extractor so user can add multiple words, or inspect via shelf badge
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : `Could not add "${candidate.word}".`, 'error');
    } finally {
      setAddingWord(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
          Webpage Vocabulary Extractor
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Paste any public article, essay, or documentation URL to extract notable vocabulary words alongside their original sentence context.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleScrapeUrl();
          }}
          className="mt-5 flex flex-wrap gap-2.5"
        >
          <div className="relative min-w-[260px] flex-1">
            <Globe className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://en.wikipedia.org/wiki/..."
              required
              className="h-11 w-full rounded-lg border border-slate-300 bg-white pr-4 pl-10 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !url.trim()}
            className="inline-flex h-11 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-medium text-white whitespace-nowrap hover:bg-indigo-700 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
            Extract Vocabulary
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>Presets:</span>
          {PRESET_URLS.map((preset) => (
            <button
              key={preset.url}
              type="button"
              onClick={() => handleScrapeUrl(preset.url)}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
          {error}
        </div>
      )}

      {result && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr] lg:items-start">
          {/* Article Summary & Excerpts */}
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <a
                href={result.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-display text-lg font-bold text-slate-900 hover:text-indigo-600 dark:text-slate-100 dark:hover:text-indigo-400"
              >
                {result.title}
                <ExternalLink className="h-4 w-4 shrink-0" />
              </a>
              <div className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                {result.wordCount} extracted words · {result.candidateWords.length} notable terms
              </div>
              {result.description && (
                <p className="mt-2.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {result.description}
                </p>
              )}
            </div>

            {result.headings.length > 0 && (
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Page Outline
                </h3>
                <ul className="mt-2 space-y-1 text-xs text-slate-700 dark:text-slate-300">
                  {result.headings.slice(0, 8).map((h, idx) => (
                    <li key={idx} className="truncate">
                      {h}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {result.excerpts.length > 0 && (
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Key Excerpts
                </h3>
                <div className="mt-2 space-y-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {result.excerpts.slice(0, 4).map((ex, idx) => (
                    <p key={idx}>{ex}</p>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Candidate Vocabulary List */}
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Extracted Vocabulary Candidates
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click Add to scrape full definitions and attach the source sentence to your shelf.
              </p>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {result.candidateWords.map((cand) => {
                const saved = existingWords.find(
                  (w) => w.word.toLowerCase() === cand.word.toLowerCase()
                );
                const busy = addingWord === cand.word;
                return (
                  <div key={cand.word} className="flex items-start justify-between gap-4 px-6 py-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {cand.word}
                        </span>
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          ×{cand.count}
                        </span>
                      </div>
                      {cand.context && (
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          “{cand.context}”
                        </p>
                      )}
                    </div>
                    {saved ? (
                      <button
                        type="button"
                        onClick={() => onOpenWord(saved.id)}
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-emerald-600/30 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 whitespace-nowrap hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300"
                      >
                        <Check className="h-3.5 w-3.5" />
                        In shelf
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQuickAdd(cand)}
                        className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-indigo-600 whitespace-nowrap hover:bg-indigo-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                      >
                        {busy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Plus className="h-3.5 w-3.5" />
                        )}
                        Add word
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
