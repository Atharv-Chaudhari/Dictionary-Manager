import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  HelpCircle,
  RotateCw,
  Shuffle,
  Volume2,
} from 'lucide-react';
import { speakText } from '../lib/speech';
import type { DictionaryWord } from '../types';

interface PracticeViewProps {
  words: DictionaryWord[];
  onToggleMastered: (word: DictionaryWord) => Promise<void>;
  onOpenWord: (id: number | string) => void;
}

type DeckScope = 'learning' | 'hard' | 'all' | 'enriched';
type PracticeMode = 'flashcards' | 'quiz';

export function PracticeView({ words, onToggleMastered, onOpenWord }: PracticeViewProps) {
  const [mode, setMode] = useState<PracticeMode>('flashcards');
  const [scope, setScope] = useState<DeckScope>('learning');
  const [reverseCard, setReverseCard] = useState(false);
  const [deckSeed, setDeckSeed] = useState(0);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHook, setShowHook] = useState(false);

  // Quiz state
  const [quizIndex, setQuizIndex] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState<string | null>(null);
  const [score, setScore] = useState({ correct: 0, total: 0, streak: 0 });

  const deck = useMemo(() => {
    let pool = words;
    if (scope === 'learning') pool = words.filter((w) => !w.mastered);
    else if (scope === 'hard') pool = words.filter((w) => w.difficulty === 'hard');
    else if (scope === 'enriched') pool = words.filter((w) => Boolean(w.learningAids?.memoryHook));

    const arr = [...pool];
    if (deckSeed > 0) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = (i * 17 + deckSeed * 31) % (i + 1);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
    }
    return arr;
  }, [words, scope, deckSeed]);

  useEffect(() => {
    setIndex(0);
    setFlipped(false);
    setShowHook(false);
    setQuizIndex(0);
    setSelectedChoice(null);
  }, [scope, deckSeed, mode]);

  const currentCard = deck[index] || null;

  useEffect(() => {
    if (mode !== 'flashcards') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.code === 'ArrowRight') {
        setIndex((i) => (deck.length ? (i + 1) % deck.length : 0));
        setFlipped(false);
        setShowHook(false);
      } else if (e.code === 'ArrowLeft') {
        setIndex((i) => (deck.length ? (i - 1 + deck.length) % deck.length : 0));
        setFlipped(false);
        setShowHook(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mode, deck.length]);

  const quizQuestion = useMemo(() => {
    if (deck.length < 4) return null;
    const target = deck[quizIndex % deck.length];
    const distractors = words
      .filter((w) => String(w.id) !== String(target.id))
      .sort((a, b) => {
        const ha = (a.word.charCodeAt(0) + quizIndex * 13) % 97;
        const hb = (b.word.charCodeAt(0) + quizIndex * 13) % 97;
        return ha - hb;
      })
      .slice(0, 3);
    const options = [target, ...distractors].sort((a, b) => a.word.localeCompare(b.word));
    return { target, options };
  }, [deck, words, quizIndex]);

  const handleSelectQuizOption = (option: DictionaryWord) => {
    if (selectedChoice !== null || !quizQuestion) return;
    const id = String(option.id);
    setSelectedChoice(id);
    const isCorrect = id === String(quizQuestion.target.id);
    setScore((prev) => ({
      correct: prev.correct + (isCorrect ? 1 : 0),
      total: prev.total + 1,
      streak: isCorrect ? prev.streak + 1 : 0,
    }));
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setMode('flashcards')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'flashcards'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Flashcard Deck
          </button>
          <button
            type="button"
            onClick={() => setMode('quiz')}
            className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
              mode === 'quiz'
                ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Recall Quiz
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Study deck filter"
            value={scope}
            onChange={(e) => setScope(e.target.value as DeckScope)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="learning">To Learn ({words.filter((w) => !w.mastered).length})</option>
            <option value="hard">Hard Words ({words.filter((w) => w.difficulty === 'hard').length})</option>
            <option value="enriched">AI Enriched ({words.filter((w) => w.learningAids?.memoryHook).length})</option>
            <option value="all">All Words ({words.length})</option>
          </select>

          {mode === 'flashcards' && (
            <button
              type="button"
              onClick={() => {
                setReverseCard((r) => !r);
                setFlipped(false);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <RotateCw className="h-3.5 w-3.5" />
              {reverseCard ? 'Def → Word' : 'Word → Def'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setDeckSeed((s) => s + 1)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <Shuffle className="h-3.5 w-3.5" />
            Shuffle
          </button>
        </div>
      </div>

      {deck.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            No cards in this deck filter
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Switch to “All Words” or add/enrich more words to study this subset.
          </p>
        </div>
      ) : mode === 'flashcards' && currentCard ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums dark:text-slate-400">
            <span>
              Card {index + 1} of {deck.length}
            </span>
            <span>Shortcuts: Space to flip · ← / → to navigate</span>
          </div>

          <div
            onClick={() => setFlipped((f) => !f)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setFlipped((f) => !f);
            }}
            className="flex min-h-[340px] cursor-pointer flex-col justify-between rounded-xl border border-slate-200 bg-white p-8 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700"
          >
            <div className="flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
              <span>
                {flipped
                  ? reverseCard
                    ? 'Word'
                    : 'Definition & Usage'
                  : reverseCard
                    ? 'Prompt Definition'
                    : 'Prompt Word'}
              </span>
              <span>
                {currentCard.partOfSpeech} · {currentCard.difficulty || 'medium'}
              </span>
            </div>

            <div className="my-auto py-6 text-center">
              {(!flipped && !reverseCard) || (flipped && reverseCard) ? (
                <div>
                  <h2 className="font-display text-4xl font-bold text-slate-900 dark:text-slate-50">
                    {currentCard.word}
                  </h2>
                  {currentCard.pronunciation && (
                    <div className="mt-2 font-mono text-sm text-slate-500 dark:text-slate-400">
                      {currentCard.pronunciation}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      speakText(currentCard.word);
                    }}
                    className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                    Pronounce
                  </button>
                </div>
              ) : (
                <div className="mx-auto max-w-2xl space-y-3">
                  <p className="text-xl leading-relaxed font-medium text-slate-900 dark:text-slate-100">
                    {currentCard.definition}
                  </p>
                  {currentCard.examples?.[0] && (
                    <p className="text-sm italic text-slate-500 dark:text-slate-400">
                      “{currentCard.examples[0]}”
                    </p>
                  )}
                  {currentCard.learningAids?.adLine && (
                    <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                      {currentCard.learningAids.adLine}
                    </p>
                  )}
                </div>
              )}

              {showHook && currentCard.learningAids?.memoryHook && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="mx-auto mt-5 max-w-xl rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300"
                >
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                    Memory hook:{' '}
                  </span>
                  {currentCard.learningAids.memoryHook}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
              <span>Click card to flip</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenWord(currentCard.id);
                }}
                className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Open in Inspector
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setIndex((i) => (i - 1 + deck.length) % deck.length);
                  setFlipped(false);
                  setShowHook(false);
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Previous
              </button>
              <button
                type="button"
                onClick={() => setFlipped((f) => !f)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Eye className="h-3.5 w-3.5" />
                Flip
              </button>
              {currentCard.learningAids?.memoryHook && (
                <button
                  type="button"
                  onClick={() => setShowHook((h) => !h)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <HelpCircle className="h-3.5 w-3.5" />
                  {showHook ? 'Hide Hook' : 'Hint'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleMastered(currentCard)}
                className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-4 text-xs font-medium transition-colors ${
                  currentCard.mastered
                    ? 'border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                {currentCard.mastered ? 'Mastered' : 'Mark Mastered'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIndex((i) => (i + 1) % deck.length);
                  setFlipped(false);
                  setShowHook(false);
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : quizQuestion ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 text-xs text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
            <span>
              Question {quizIndex + 1} · Deck size {deck.length}
            </span>
            <span>
              Score: {score.correct}/{score.total} · Streak: {score.streak}
            </span>
          </div>

          <div className="py-6">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Which word matches this {quizQuestion.target.partOfSpeech} definition?
            </div>
            <p className="mt-2 font-display text-xl font-semibold leading-relaxed text-slate-900 dark:text-slate-100">
              {quizQuestion.target.definition}
            </p>
            {quizQuestion.target.examples?.[0] && (
              <p className="mt-2 text-sm italic text-slate-500 dark:text-slate-400">
                “
                {quizQuestion.target.examples[0].replace(
                  new RegExp(`\\b${quizQuestion.target.word}\\b`, 'gi'),
                  '_____'
                )}
                ”
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {quizQuestion.options.map((opt) => {
              const id = String(opt.id);
              const isTarget = id === String(quizQuestion.target.id);
              const isPicked = selectedChoice === id;
              let stateClass =
                'border-slate-200 bg-white text-slate-900 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:hover:bg-slate-800';
              if (selectedChoice !== null) {
                if (isTarget) {
                  stateClass =
                    'border-emerald-500 bg-emerald-50 text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200';
                } else if (isPicked) {
                  stateClass =
                    'border-rose-500 bg-rose-50 text-rose-900 dark:border-rose-500 dark:bg-rose-950/60 dark:text-rose-200';
                }
              }

              return (
                <button
                  key={id}
                  type="button"
                  disabled={selectedChoice !== null}
                  onClick={() => handleSelectQuizOption(opt)}
                  className={`flex items-center justify-between rounded-lg border px-4 py-3.5 text-left transition-colors ${stateClass}`}
                >
                  <div>
                    <div className="font-display text-sm font-semibold">{opt.word}</div>
                    {opt.pronunciation && (
                      <div className="font-mono text-xs opacity-70">{opt.pronunciation}</div>
                    )}
                  </div>
                  {selectedChoice !== null && isTarget && (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      Correct
                    </span>
                  )}
                  {selectedChoice !== null && isPicked && !isTarget && (
                    <span className="text-xs font-medium text-rose-700 dark:text-rose-300">
                      Incorrect
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {selectedChoice !== null && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => speakText(quizQuestion.target.word)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  Pronounce “{quizQuestion.target.word}”
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWord(quizQuestion.target.id)}
                  className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  Inspect word
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuizIndex((q) => q + 1);
                  setSelectedChoice(null);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Next Question
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Add at least 4 words to your shelf to run the multiple-choice quiz.
        </div>
      )}
    </div>
  );
}
