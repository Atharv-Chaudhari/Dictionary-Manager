import { useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  Search,
  Sparkles,
  Volume2,
  Wand2,
} from 'lucide-react';
import { weaveStory } from '../lib/api';
import { speakText } from '../lib/speech';
import type { DictionaryWord, VocabularyStoryResult } from '../types';

interface StoryLabViewProps {
  words: DictionaryWord[];
  onOpenWord: (id: number | string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

const TONES = [
  'Literary Vignette',
  'Film Noir Scene',
  'Journalistic Essay',
  'Everyday Dialogue',
  'Academic Commentary',
];

export function StoryLabView({ words, onOpenWord, onNotify }: StoryLabViewProps) {
  const [selectedIds, setSelectedIds] = useState<Array<number | string>>(() =>
    words
      .filter((w) => !w.mastered)
      .slice(0, 4)
      .map((w) => w.id)
  );
  const [search, setSearch] = useState('');
  const [tone, setTone] = useState(TONES[0]);
  const [generating, setGenerating] = useState(false);
  const [story, setStory] = useState<VocabularyStoryResult | null>(null);

  const selectedWords = useMemo(
    () => words.filter((w) => selectedIds.some((id) => String(id) === String(w.id))),
    [words, selectedIds]
  );

  const filteredPool = useMemo(() => {
    const q = search.trim().toLowerCase();
    return words
      .filter((w) => !q || w.word.toLowerCase().includes(q) || w.definition.toLowerCase().includes(q))
      .slice(0, 50);
  }, [words, search]);

  const toggleSelect = (id: number | string) => {
    setSelectedIds((prev) => {
      const exists = prev.some((x) => String(x) === String(id));
      if (exists) return prev.filter((x) => String(x) !== String(id));
      if (prev.length >= 6) {
        onNotify('Select up to 6 words per passage.', 'error');
        return prev;
      }
      return [...prev, id];
    });
  };

  const pickPreset = (filter: 'learning' | 'hard') => {
    const pool =
      filter === 'hard'
        ? words.filter((w) => w.difficulty === 'hard')
        : words.filter((w) => !w.mastered);
    const shuffled = [...pool].sort(() => Math.random() - 0.5).slice(0, 4);
    setSelectedIds(shuffled.map((w) => w.id));
  };

  const handleGenerate = async () => {
    if (selectedWords.length < 2) {
      onNotify('Pick at least 2 words to weave into a passage.', 'error');
      return;
    }
    setGenerating(true);
    try {
      const res = await weaveStory(
        selectedWords.map((w) => ({
          word: w.word,
          definition: w.definition,
          partOfSpeech: w.partOfSpeech,
        })),
        tone
      );
      if (!res.enabled) {
        onNotify(res.reason, 'error');
        return;
      }
      setStory(res.result);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Story generation failed.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  const renderHighlightedPassage = (passage: string) => {
    if (!selectedWords.length) return passage;
    const escaped = selectedWords
      .map((w) => w.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .sort((a, b) => b.length - a.length);
    const regex = new RegExp(`\\b(${escaped.join('|')})\\b`, 'gi');
    const parts = passage.split(regex);
    return parts.map((part, idx) => {
      const matched = selectedWords.find((w) => w.word.toLowerCase() === part.toLowerCase());
      if (!matched) return <span key={idx}>{part}</span>;
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onOpenWord(matched.id)}
          title={`${matched.word}: ${matched.definition}`}
          className="mx-0.5 rounded bg-indigo-100 px-1.5 py-0.5 font-semibold text-indigo-800 hover:bg-indigo-200 dark:bg-indigo-950 dark:text-indigo-300 dark:hover:bg-indigo-900"
        >
          {part}
        </button>
      );
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)] lg:items-start">
        {/* Left: Word Selector */}
        <aside className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Select 2–6 Words
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
              {selectedWords.length}/6
            </span>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => pickPreset('learning')}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Random To-Learn
            </button>
            <button
              type="button"
              onClick={() => pickPreset('hard')}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Random Hard
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              Clear
            </button>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter shelf words..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-8 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="mt-3 max-h-[380px] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {filteredPool.map((w) => {
              const active = selectedIds.some((id) => String(id) === String(w.id));
              return (
                <button
                  key={String(w.id)}
                  type="button"
                  onClick={() => toggleSelect(w.id)}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {w.word}
                    </div>
                    <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {w.definition}
                    </div>
                  </div>
                  <div
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                      active
                        ? 'border-indigo-600 bg-indigo-600 text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {active && <Check className="h-3 w-3" />}
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Right: Story Generator & Reader */}
        <section className="space-y-5">
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-50">
              AI Context Story Lab
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Weave multiple shelf words into a single cohesive passage to lock in their meaning and register together.
            </p>

            {selectedWords.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-1.5">
                {selectedWords.map((w) => (
                  <button
                    key={String(w.id)}
                    type="button"
                    onClick={() => toggleSelect(w.id)}
                    className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300"
                  >
                    {w.word} ×
                  </button>
                ))}
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <select
                aria-label="Passage tone"
                value={tone}
                onChange={(e) => setTone(e.target.value)}
                className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {TONES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleGenerate}
                disabled={generating || selectedWords.length < 2}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-indigo-600 px-5 text-sm font-medium text-white whitespace-nowrap hover:bg-indigo-700 disabled:opacity-50"
              >
                {generating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Wand2 className="h-4 w-4" />
                )}
                Weave Passage
              </button>
            </div>
          </div>

          {story ? (
            <article className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div>
                  <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-50">
                    {story.title}
                  </h2>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {story.tone} · Click any highlighted word to open in Library
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => speakText(story.passage, 0.92)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Read Aloud
                </button>
              </div>

              <p className="mt-5 text-base leading-8 text-slate-800 dark:text-slate-200">
                {renderHighlightedPassage(story.passage)}
              </p>

              {story.wordNotes.length > 0 && (
                <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    Contextual Usage Notes
                  </h3>
                  <dl className="mt-3 space-y-2.5">
                    {story.wordNotes.map((note) => (
                      <div key={note.word} className="text-sm">
                        <dt className="inline font-semibold text-slate-900 dark:text-slate-100">
                          {note.word}:{' '}
                        </dt>
                        <dd className="inline text-slate-600 dark:text-slate-300">
                          {note.usageNote}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </article>
          ) : (
            <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
              <Sparkles className="mb-3 h-7 w-7 text-slate-400 dark:text-slate-500" />
              <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Ready to weave a custom passage
              </p>
              <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">
                Pick 2 to 6 words on the left, choose a tone, and generate an original reading passage with interactive definitions.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
