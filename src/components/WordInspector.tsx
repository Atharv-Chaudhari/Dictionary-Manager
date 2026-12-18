import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Check,
  Compass,
  Edit3,
  ExternalLink,
  Film,
  GitCompare,
  Image as ImageIcon,
  Loader2,
  Pin,
  Quote,
  Sparkles,
  Trash2,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { compareNuances, discoverMedia, enrichWord } from '../lib/api';
import { formatShortDate } from '../lib/export';
import { speakText } from '../lib/speech';
import type {
  DictionaryWord,
  DiscoverItem,
  DiscoverResult,
  DiscoverType,
  RelatedResource,
  WordNuanceComparison,
} from '../types';

interface WordInspectorProps {
  word: DictionaryWord | null;
  allWords: DictionaryWord[];
  onToggleMastered: (word: DictionaryWord) => Promise<void>;
  onUpdateWord: (
    word: Partial<DictionaryWord> & { word: string; definition: string }
  ) => Promise<DictionaryWord | undefined>;
  onDeleteWord: (word: DictionaryWord) => Promise<void>;
  onSelectWordById: (id: number | string) => void;
  onLookupTerm: (term: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

const DISCOVER_TABS: Array<{ id: DiscoverType; label: string }> = [
  { id: 'stills', label: 'Film Stills' },
  { id: 'videos', label: 'Videos' },
  { id: 'gifs', label: 'GIFs' },
  { id: 'images', label: 'Images' },
  { id: 'web', label: 'Web Context' },
];

function MediaThumbnail({
  src,
  alt,
  fallbackLabel,
}: {
  src?: string;
  alt: string;
  fallbackLabel: string;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="flex h-36 w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 text-center dark:border-slate-800 dark:bg-slate-800/70">
        <ImageIcon className="h-5 w-5 text-slate-400 dark:text-slate-500" />
        <span className="line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
          {fallbackLabel}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className="h-36 w-full rounded-lg border border-slate-200 object-cover dark:border-slate-800"
    />
  );
}

export function WordInspector({
  word,
  allWords,
  onToggleMastered,
  onUpdateWord,
  onDeleteWord,
  onSelectWordById,
  onLookupTerm,
  onNotify,
}: WordInspectorProps) {
  const [editing, setEditing] = useState(false);
  const [editDef, setEditDef] = useState('');
  const [editPos, setEditPos] = useState('');
  const [editPron, setEditPron] = useState('');
  const [editBaseForm, setEditBaseForm] = useState('');
  const [editExamples, setEditExamples] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [enriching, setEnriching] = useState(false);
  const [enrichSummary, setEnrichSummary] = useState<{
    explanation: string;
    examples: string[];
  } | null>(null);

  const [comparing, setComparing] = useState(false);
  const [nuanceData, setNuanceData] = useState<WordNuanceComparison | null>(null);

  const [discoverType, setDiscoverType] = useState<DiscoverType>('stills');
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverResult, setDiscoverResult] = useState<DiscoverResult | null>(null);
  const [discoverError, setDiscoverError] = useState('');

  useEffect(() => {
    setEditing(false);
    setEnrichSummary(null);
    setNuanceData(null);
    setDiscoverResult(null);
    setDiscoverError('');
    if (word) {
      setEditDef(word.definition || '');
      setEditPos(word.partOfSpeech || 'unknown');
      setEditPron(word.pronunciation || '');
      setEditBaseForm(word.baseForm || '');
      setEditExamples((word.examples || []).join('\n'));
      setDiscoverQuery(word.word);
    }
  }, [word?.id]);

  if (!word) {
    return (
      <div className="flex min-h-[480px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <BookOpen className="mb-3 h-8 w-8 text-slate-400 dark:text-slate-500" />
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
          Select a word to inspect
        </h2>
        <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
          Choose any entry from your shelf to explore definitions across sources, generate AI memory hooks, compare synonyms, or discover media context.
        </p>
      </div>
    );
  }

  const senses =
    word.senses && word.senses.length > 0
      ? word.senses
      : [
          {
            definition: word.definition,
            partOfSpeech: word.partOfSpeech || 'unknown',
            examples: word.examples || [],
            synonyms: word.synonyms || [],
            antonyms: word.antonyms || [],
            sources: word.sources || (word.source ? [word.source] : ['Word Shelf']),
            sourceUrl: '',
          },
        ];

  const allSynonyms = Array.from(
    new Set([...(word.synonyms || []), ...senses.flatMap((s) => s.synonyms || [])])
  ).slice(0, 16);

  const allAntonyms = Array.from(
    new Set([...(word.antonyms || []), ...senses.flatMap((s) => s.antonyms || [])])
  ).slice(0, 12);

  const allExamples = Array.from(
    new Set([...(word.examples || []), ...senses.flatMap((s) => s.examples || [])])
  ).slice(0, 8);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDef.trim()) {
      onNotify('Definition cannot be empty.', 'error');
      return;
    }
    setSavingEdit(true);
    try {
      const parsedExamples = editExamples
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

      const updatedSenses = [...senses];
      updatedSenses[0] = {
        ...updatedSenses[0],
        definition: editDef.trim(),
        partOfSpeech: editPos.trim() || 'unknown',
        examples: parsedExamples.length ? parsedExamples : updatedSenses[0].examples,
      };

      await onUpdateWord({
        ...word,
        word: word.word,
        definition: editDef.trim(),
        partOfSpeech: editPos.trim() || 'unknown',
        pronunciation: editPron.trim(),
        baseForm: editBaseForm.trim() || undefined,
        senses: updatedSenses,
        examples: parsedExamples,
      });
      setEditing(false);
      onNotify(`Saved changes to "${word.word}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save changes.', 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDifficultyChange = async (difficulty: 'easy' | 'medium' | 'hard') => {
    try {
      await onUpdateWord({
        ...word,
        word: word.word,
        definition: word.definition,
        difficulty,
      });
      onNotify(`Marked "${word.word}" as ${difficulty}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update difficulty.', 'error');
    }
  };

  const handleEnrich = async () => {
    setEnriching(true);
    try {
      const res = await enrichWord(
        word.word,
        senses.map((s) => ({ partOfSpeech: s.partOfSpeech, definition: s.definition }))
      );
      if (!res.enabled) {
        onNotify(res.reason, 'error');
        return;
      }
      const { result } = res;
      setEnrichSummary({
        explanation: result.explanation,
        examples: result.examples,
      });

      const mergedExamples = Array.from(
        new Set([...(word.examples || []), ...result.examples])
      ).slice(0, 10);

      const updatedSenses = [...senses];
      if (updatedSenses[0]) {
        updatedSenses[0] = {
          ...updatedSenses[0],
          examples: Array.from(
            new Set([...(updatedSenses[0].examples || []), ...result.examples])
          ).slice(0, 8),
        };
      }

      await onUpdateWord({
        ...word,
        word: word.word,
        definition: word.definition,
        partOfSpeech:
          word.partOfSpeech === 'unknown' && result.partOfSpeech
            ? result.partOfSpeech
            : word.partOfSpeech,
        baseForm:
          result.baseForm && result.baseForm.toLowerCase() !== word.word.toLowerCase()
            ? result.baseForm
            : word.baseForm,
        baseDefinition: result.baseDefinition || word.baseDefinition,
        senses: updatedSenses,
        examples: mergedExamples,
        learningAids: {
          memoryHook: result.memoryHook,
          adLine: result.adLine,
        },
      });
      onNotify(`Saved AI memory hook & examples for "${word.word}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI enrichment failed.', 'error');
    } finally {
      setEnriching(false);
    }
  };

  const handleCompareNuances = async () => {
    setComparing(true);
    try {
      const res = await compareNuances(word.word, allSynonyms.slice(0, 4));
      if (!res.enabled) {
        onNotify(res.reason, 'error');
        return;
      }
      setNuanceData(res.result);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Nuance comparison failed.', 'error');
    } finally {
      setComparing(false);
    }
  };

  const handleDiscover = async (nextType?: DiscoverType, cursor?: string | null) => {
    const activeType = nextType ?? discoverType;
    const query = (discoverQuery || word.word).trim();
    if (!query) return;
    if (nextType) setDiscoverType(nextType);
    setDiscoverLoading(true);
    setDiscoverError('');
    try {
      const res = await discoverMedia({
        type: activeType,
        query,
        cursor: cursor ?? null,
      });
      if (cursor && discoverResult) {
        setDiscoverResult({
          ...res,
          items: [...discoverResult.items, ...res.items],
        });
      } else {
        setDiscoverResult(res);
      }
    } catch (err) {
      setDiscoverError(err instanceof Error ? err.message : 'Media discovery failed.');
    } finally {
      setDiscoverLoading(false);
    }
  };

  const handlePinResource = async (item: DiscoverItem) => {
    const sourceUrl = item.pageUrl || item.watchUrl || item.url || '';
    if (!sourceUrl) return;
    const newResource: RelatedResource = {
      type: discoverType === 'stills' ? 'film' : 'media',
      title: item.title || `${word.word} (${discoverType})`,
      description:
        item.description ||
        (item.channel ? `Video by ${item.channel}` : '') ||
        (item.user ? `Shared by ${item.user}` : '') ||
        discoverResult?.sourceLabel ||
        'Discovered media',
      source: discoverResult?.sourceLabel || item.source || 'Discovery',
      sourceUrl,
      imageUrl: item.poster || item.scenes?.[0] || item.gif || item.thumb || undefined,
    };

    const existing = word.relatedResources || [];
    if (existing.some((r) => r.sourceUrl === newResource.sourceUrl)) {
      onNotify('This reference is already pinned to this word.');
      return;
    }

    try {
      await onUpdateWord({
        ...word,
        word: word.word,
        definition: word.definition,
        relatedResources: [newResource, ...existing].slice(0, 8),
      });
      onNotify(`Pinned "${newResource.title}" to "${word.word}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not pin resource.', 'error');
    }
  };

  const handleRemoveResource = async (sourceUrl: string) => {
    const next = (word.relatedResources || []).filter((r) => r.sourceUrl !== sourceUrl);
    try {
      await onUpdateWord({
        ...word,
        word: word.word,
        definition: word.definition,
        relatedResources: next,
      });
      onNotify('Removed reference.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not remove reference.', 'error');
    }
  };

  const handleRelatedWordClick = (term: string) => {
    const existing = allWords.find((w) => w.word.toLowerCase() === term.toLowerCase());
    if (existing) {
      onSelectWordById(existing.id);
    } else {
      onLookupTerm(term);
    }
  };

  return (
    <article className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Header */}
      <div className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
                {word.word}
              </h2>
              {word.pronunciation && (
                <span className="font-mono text-sm text-slate-500 dark:text-slate-400">
                  {word.pronunciation}
                </span>
              )}
              <button
                type="button"
                onClick={() => speakText(word.word)}
                title="Pronounce word"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Volume2 className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {word.partOfSpeech || 'unknown'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{(word.sources && word.sources.join(', ')) || word.source || 'Dictionary Manager'}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Updated {formatShortDate(word.updatedAt)}</span>
              {word.mastered && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                    <Check className="h-3.5 w-3.5" />
                    Mastered
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Word difficulty"
              value={word.difficulty || 'medium'}
              onChange={(e) =>
                handleDifficultyChange(e.target.value as 'easy' | 'medium' | 'hard')
              }
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="easy">Easy</option>
              <option value="medium">Medium</option>
              <option value="hard">Hard</option>
            </select>

            <button
              type="button"
              onClick={() => onToggleMastered(word)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                word.mastered
                  ? 'border-emerald-600/30 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Check className="h-3.5 w-3.5" />
              {word.mastered ? 'Mastered' : 'Mark mastered'}
            </button>

            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Edit3 className="h-3.5 w-3.5" />
              {editing ? 'Cancel' : 'Edit'}
            </button>

            <button
              type="button"
              onClick={() => onDeleteWord(word)}
              title="Archive & delete word"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:text-slate-400 dark:hover:border-rose-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-300"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {word.baseForm && word.baseForm.toLowerCase() !== word.word.toLowerCase() && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-800/50">
            <span className="font-medium text-slate-700 dark:text-slate-300">Base lemma: </span>
            <button
              type="button"
              onClick={() => handleRelatedWordClick(word.baseForm!)}
              className="font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              {word.baseForm}
            </button>
            {word.baseDefinition && (
              <span className="text-slate-600 dark:text-slate-300"> — {word.baseDefinition}</span>
            )}
          </div>
        )}

        {editing && (
          <form
            onSubmit={handleSaveEdit}
            className="mt-5 space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/40"
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Part of speech
                </label>
                <input
                  value={editPos}
                  onChange={(e) => setEditPos(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Pronunciation
                </label>
                <input
                  value={editPron}
                  onChange={(e) => setEditPron(e.target.value)}
                  placeholder="/.../"
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                  Base form (optional)
                </label>
                <input
                  value={editBaseForm}
                  onChange={(e) => setEditBaseForm(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Primary definition
              </label>
              <textarea
                rows={2}
                value={editDef}
                onChange={(e) => setEditDef(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
                Example sentences (one per line)
              </label>
              <textarea
                rows={3}
                value={editExamples}
                onChange={(e) => setEditExamples(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="h-9 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save changes
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Senses & Definitions */}
      <div className="border-t border-slate-200 p-6 dark:border-slate-800">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
          Definitions & Senses
        </h3>
        <ol className="mt-3 space-y-4">
          {senses.map((sense, idx) => (
            <li key={`${sense.partOfSpeech}-${idx}`} className="flex gap-3">
              <span className="mt-0.5 font-mono text-xs font-medium text-slate-400 tabular-nums dark:text-slate-500">
                {String(idx + 1).padStart(2, '0')}.
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200">
                  {sense.definition}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{sense.partOfSpeech}</span>
                  {sense.sources?.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{sense.sources.join(', ')}</span>
                    </>
                  )}
                  {sense.sourceUrl && (
                    <>
                      <span aria-hidden="true">·</span>
                      <a
                        href={sense.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        Source <ExternalLink className="h-3 w-3" />
                      </a>
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ol>

        {allExamples.length > 0 && (
          <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800/80">
            <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Usage Examples
            </h4>
            <ul className="mt-2.5 space-y-2">
              {allExamples.map((ex, idx) => (
                <li
                  key={idx}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300"
                >
                  <span className="italic">“{ex}”</span>
                  <button
                    type="button"
                    onClick={() => speakText(ex)}
                    title="Hear sentence"
                    className="mt-0.5 shrink-0 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {(allSynonyms.length > 0 || allAntonyms.length > 0) && (
          <div className="mt-6 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2 dark:border-slate-800/80">
            {allSynonyms.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Synonyms (click to inspect or look up)
                </h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {allSynonyms.map((syn) => {
                    const saved = allWords.some(
                      (w) => w.word.toLowerCase() === syn.toLowerCase()
                    );
                    return (
                      <button
                        key={syn}
                        type="button"
                        onClick={() => handleRelatedWordClick(syn)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                          saved
                            ? 'border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                        }`}
                      >
                        {syn}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {allAntonyms.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Antonyms
                </h4>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {allAntonyms.map((ant) => (
                    <button
                      key={ant}
                      type="button"
                      onClick={() => handleRelatedWordClick(ant)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                    >
                      {ant}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* AI Lexical Insights & Nuance Comparison */}
      <div className="border-t border-slate-200 p-6 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              AI Memory Hooks & Nuance Study
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generate vivid scene hooks, punchy usage lines, or compare synonym registers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCompareNuances}
              disabled={comparing}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {comparing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <GitCompare className="h-3.5 w-3.5" />
              )}
              Compare Nuances
            </button>
            <button
              type="button"
              onClick={handleEnrich}
              disabled={enriching}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-medium text-white whitespace-nowrap transition-colors hover:bg-indigo-700 disabled:opacity-50"
            >
              {enriching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {word.learningAids?.memoryHook ? 'Refresh AI Insights' : 'Enrich with AI'}
            </button>
          </div>
        </div>

        {(word.learningAids?.memoryHook || word.learningAids?.adLine || enrichSummary) && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {word.learningAids?.memoryHook && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  Scene Memory Hook
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                  {word.learningAids.memoryHook}
                </p>
              </div>
            )}
            {word.learningAids?.adLine && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <div className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
                  Signature Line
                </div>
                <p className="mt-1.5 text-sm font-medium leading-relaxed text-slate-800 dark:text-slate-200">
                  “{word.learningAids.adLine}”
                </p>
              </div>
            )}
          </div>
        )}

        {enrichSummary && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Lexical Explanation
            </div>
            <p className="mt-1 leading-relaxed">{enrichSummary.explanation}</p>
          </div>
        )}

        {nuanceData && (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Synonym Register & Nuance Matrix
              </div>
              <button
                type="button"
                onClick={() => setNuanceData(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{nuanceData.summary}</p>
            <div className="mt-3 divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-700 dark:border-slate-700">
              {nuanceData.comparisons.map((item) => (
                <div key={item.term} className="grid gap-1 py-2.5 sm:grid-cols-[140px_1fr]">
                  <div>
                    <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                      {item.term}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {item.register}
                    </div>
                  </div>
                  <div className="text-sm text-slate-700 dark:text-slate-300">
                    <p>{item.nuance}</p>
                    {item.example && (
                      <p className="mt-1 text-xs italic text-slate-500 dark:text-slate-400">
                        “{item.example}”
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Cultural References & Live Media Discovery */}
      <div className="border-t border-slate-200 p-6 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Cultural References & Media Context
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Film mentions, idioms, proverbs, Wikimedia visuals, and live web discovery.
            </p>
          </div>
        </div>

        {word.relatedResources && word.relatedResources.length > 0 && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {word.relatedResources.map((res) => (
              <div
                key={res.sourceUrl}
                className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
              >
                <div>
                  {res.imageUrl && (
                    <div className="mb-2.5">
                      <MediaThumbnail
                        src={res.imageUrl}
                        alt={res.title}
                        fallbackLabel={res.title}
                      />
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <a
                      href={res.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-sm text-slate-900 hover:text-indigo-600 hover:underline dark:text-slate-100 dark:hover:text-indigo-400"
                    >
                      {res.title}
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRemoveResource(res.sourceUrl)}
                      title="Unpin reference"
                      className="shrink-0 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {res.type === 'film' ? (
                      <Film className="h-3 w-3" />
                    ) : res.type === 'media' ? (
                      <ImageIcon className="h-3 w-3" />
                    ) : (
                      <Quote className="h-3 w-3" />
                    )}
                    <span className="capitalize">{res.type}</span>
                    <span aria-hidden="true">·</span>
                    <span>{res.source}</span>
                  </div>
                  {res.description && (
                    <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {res.description}
                    </p>
                  )}
                </div>
                {res.artist && (
                  <div className="text-[11px] text-slate-400 dark:text-slate-500">
                    By {res.artist} {res.license ? `· ${res.license}` : ''}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Live Media Discovery Workbench */}
        <div className="mt-5 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {DISCOVER_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleDiscover(tab.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    discoverType === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleDiscover();
              }}
              className="flex flex-1 items-center gap-2 sm:max-w-xs"
            >
              <input
                value={discoverQuery}
                onChange={(e) => setDiscoverQuery(e.target.value)}
                placeholder="Search context..."
                className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={discoverLoading}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-900 px-3 text-xs font-medium text-white whitespace-nowrap hover:bg-slate-800 disabled:opacity-50 dark:border-slate-700 dark:bg-indigo-600 dark:hover:bg-indigo-700"
              >
                {discoverLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Compass className="h-3.5 w-3.5" />
                )}
                Find
              </button>
            </form>
          </div>

          {discoverError && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
              {discoverError}
            </div>
          )}

          {discoverResult && (
            <div className="mt-4">
              <div className="mb-2.5 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {discoverResult.sourceLabel} · {discoverResult.items.length} results
                </span>
                {discoverResult.next && (
                  <button
                    type="button"
                    disabled={discoverLoading}
                    onClick={() => handleDiscover(discoverType, discoverResult.next)}
                    className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    Load more
                  </button>
                )}
              </div>

              {discoverResult.items.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                  No results found for “{discoverQuery}”. Try a broader phrase or film title.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {discoverResult.items.slice(0, 6).map((item, idx) => {
                    const img =
                      item.poster || item.scenes?.[0] || item.gif || item.thumb || '';
                    const href = item.pageUrl || item.watchUrl || item.url || '#';
                    return (
                      <div
                        key={`${href}-${idx}`}
                        className="flex flex-col justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-800/30"
                      >
                        <div>
                          {(img || discoverType !== 'web') && (
                            <MediaThumbnail
                              src={img}
                              alt={item.title || word.word}
                              fallbackLabel={item.title || word.word}
                            />
                          )}
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mt-2 block line-clamp-2 text-xs font-medium text-slate-900 hover:text-indigo-600 hover:underline dark:text-slate-100 dark:hover:text-indigo-400"
                          >
                            {item.title || item.host || 'Reference'}
                          </a>
                          {(item.channel || item.host || item.description) && (
                            <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">
                              {item.channel
                                ? `${item.channel}${item.duration ? ` · ${item.duration}` : ''}`
                                : item.description || item.host}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                          >
                            {discoverType === 'videos' ? (
                              <Video className="h-3 w-3" />
                            ) : (
                              <ExternalLink className="h-3 w-3" />
                            )}
                            Open
                          </a>
                          <button
                            type="button"
                            onClick={() => handlePinResource(item)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950/60"
                          >
                            <Pin className="h-3 w-3" />
                            Pin to word
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
