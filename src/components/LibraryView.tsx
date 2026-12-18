import { useMemo, useState } from 'react';
import {
  ArchiveRestore,
  Check,
  Cloud,
  Download,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  Volume2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  exportAnkiTsv,
  exportDictionaryCsv,
  exportDictionaryJson,
  getDailySpotlightIndex,
} from '../lib/export';
import { speakText } from '../lib/speech';
import type { DictionaryWord } from '../types';
import { WordInspector } from './WordInspector';

interface LibraryViewProps {
  words: DictionaryWord[];
  loading: boolean;
  selectedId: number | string | null;
  onSelectId: (id: number | string) => void;
  onToggleMastered: (word: DictionaryWord) => Promise<void>;
  onUpdateWord: (
    word: Partial<DictionaryWord> & { word: string; definition: string }
  ) => Promise<DictionaryWord | undefined>;
  onDeleteWord: (word: DictionaryWord) => Promise<void>;
  onLookupTerm: (term: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
  deletedWords: DictionaryWord[];
  onLoadDeleted: () => Promise<void>;
  onRestoreDeleted: (wordId: number | string) => Promise<void>;
  isDark: boolean;
  onToggleTheme: () => void;
  user: User | null;
  authReady: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  canImportStarter: boolean;
  importingStarter: boolean;
  onImportStarter: (count: number) => Promise<void>;
}

type StatusFilter = 'all' | 'learning' | 'mastered';
type SortKey = 'updated' | 'alpha' | 'difficulty' | 'learning';

export function LibraryView({
  words,
  loading,
  selectedId,
  onSelectId,
  onToggleMastered,
  onUpdateWord,
  onDeleteWord,
  onLookupTerm,
  onNotify,
  deletedWords,
  onLoadDeleted,
  onRestoreDeleted,
  isDark,
  onToggleTheme,
  user,
  authReady,
  onSignIn,
  onSignOut,
  canImportStarter,
  importingStarter,
  onImportStarter,
}: LibraryViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [posFilter, setPosFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('updated');
  const [showArchive, setShowArchive] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  const stats = useMemo(() => {
    const mastered = words.filter((w) => w.mastered).length;
    const enriched = words.filter((w) => Boolean(w.learningAids?.memoryHook)).length;
    return {
      total: words.length,
      mastered,
      learning: words.length - mastered,
      enriched,
    };
  }, [words]);

  const partsOfSpeech = useMemo(() => {
    const set = new Set<string>();
    for (const w of words) {
      if (w.partOfSpeech) set.add(w.partOfSpeech.toLowerCase());
    }
    return Array.from(set).sort();
  }, [words]);

  const spotlightWord = useMemo(() => {
    const pool = words.filter((w) => !w.mastered);
    const list = pool.length > 0 ? pool : words;
    if (list.length === 0) return null;
    return list[getDailySpotlightIndex(list.length)];
  }, [words]);

  const filteredWords = useMemo(() => {
    const q = query.trim().toLowerCase();
    const diffRank: Record<string, number> = { hard: 0, medium: 1, easy: 2 };

    return words
      .filter((w) => {
        if (statusFilter === 'mastered' && !w.mastered) return false;
        if (statusFilter === 'learning' && w.mastered) return false;
        if (posFilter !== 'all' && (w.partOfSpeech || '').toLowerCase() !== posFilter) {
          return false;
        }
        if (difficultyFilter !== 'all' && (w.difficulty || 'medium') !== difficultyFilter) {
          return false;
        }
        if (!q) return true;
        return (
          w.word.toLowerCase().includes(q) ||
          w.definition.toLowerCase().includes(q) ||
          (w.baseForm || '').toLowerCase().includes(q) ||
          (w.synonyms || []).some((s) => s.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => {
        if (sortBy === 'alpha') return a.word.localeCompare(b.word);
        if (sortBy === 'difficulty') {
          return (diffRank[a.difficulty || 'medium'] ?? 1) - (diffRank[b.difficulty || 'medium'] ?? 1);
        }
        if (sortBy === 'learning') {
          if (Boolean(a.mastered) !== Boolean(b.mastered)) {
            return a.mastered ? 1 : -1;
          }
        }
        return (b.updatedAt || '').localeCompare(a.updatedAt || '');
      });
  }, [words, query, statusFilter, posFilter, difficultyFilter, sortBy]);

  const selectedWord = useMemo(() => {
    if (!words.length) return null;
    return words.find((w) => String(w.id) === String(selectedId)) || filteredWords[0] || words[0];
  }, [words, selectedId, filteredWords]);

  const handleOpenArchive = async () => {
    await onLoadDeleted();
    setShowArchive(true);
  };

  return (
    <div className="space-y-5">
      {/* Workspace Toolbar & Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Shelf Total</div>
            <div className="font-display text-lg font-bold text-slate-900 tabular-nums dark:text-slate-50">
              {stats.total}
            </div>
          </div>
          <div className="h-7 w-px bg-slate-200 dark:bg-slate-800" />
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">To Learn</div>
            <div className="font-display text-lg font-bold text-indigo-600 tabular-nums dark:text-indigo-400">
              {stats.learning}
            </div>
          </div>
          <div className="h-7 w-px bg-slate-200 dark:bg-slate-800" />
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Mastered</div>
            <div className="font-display text-lg font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
              {stats.mastered}
            </div>
          </div>
          <div className="hidden h-7 w-px bg-slate-200 sm:block dark:bg-slate-800" />
          <div className="hidden sm:block">
            <div className="text-xs text-slate-500 dark:text-slate-400">AI Enriched</div>
            <div className="font-display text-lg font-bold text-slate-900 tabular-nums dark:text-slate-50">
              {stats.enriched}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {spotlightWord && (
            <button
              type="button"
              onClick={() => onSelectId(spotlightWord.id)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              Today’s word: {spotlightWord.word}
            </button>
          )}

          <button
            type="button"
            onClick={handleOpenArchive}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <ArchiveRestore className="h-3.5 w-3.5" />
            Archive
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu((v) => !v)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
            {showExportMenu && (
              <div className="absolute right-0 z-20 mt-1.5 w-44 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => {
                    exportDictionaryJson(words);
                    setShowExportMenu(false);
                    onNotify('Exported JSON backup.');
                  }}
                  className="block w-full rounded-md px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  JSON Backup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportDictionaryCsv(words);
                    setShowExportMenu(false);
                    onNotify('Exported CSV spreadsheet.');
                  }}
                  className="block w-full rounded-md px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  CSV Spreadsheet
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportAnkiTsv(words);
                    setShowExportMenu(false);
                    onNotify('Exported Anki TSV deck.');
                  }}
                  className="block w-full rounded-md px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Anki Deck (TSV)
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          {authReady && (
            user ? (
              <div className="flex items-center gap-2 border-l border-slate-200 pl-2 dark:border-slate-700">
                <span className="hidden items-center gap-1.5 text-xs font-medium text-emerald-700 xl:inline-flex dark:text-emerald-400">
                  <Cloud className="h-3.5 w-3.5" />
                  Synced · {user.displayName || user.email}
                </span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-medium text-indigo-700 whitespace-nowrap transition-colors hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-900"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign in to sync
              </button>
            )
          )}
        </div>
      </div>

      {/* First-Time Cloud Starter Import Banner */}
      {user && canImportStarter && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-indigo-200 bg-indigo-50/60 px-5 py-4 dark:border-indigo-900 dark:bg-indigo-950/30">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Your cloud shelf is ready for cross-device sync
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Import curated starter words into your Firestore account, or start adding your own from Lookup.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={importingStarter}
              onClick={() => onImportStarter(10)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-800 whitespace-nowrap hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {importingStarter && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Import 10 Starter Words
            </button>
            <button
              type="button"
              disabled={importingStarter}
              onClick={() => onImportStarter(130)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-xs font-medium text-white whitespace-nowrap hover:bg-indigo-700 disabled:opacity-50"
            >
              {importingStarter && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Import All 130 Curated Words
            </button>
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)] lg:items-start">
        {/* Left: Word List & Filters */}
        <aside className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search words, definitions, synonyms..."
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-8 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  { id: 'all', label: `All (${stats.total})` },
                  { id: 'learning', label: `To Learn (${stats.learning})` },
                  { id: 'mastered', label: `Mastered (${stats.mastered})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`flex-1 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap tabular-nums transition-colors ${
                    statusFilter === tab.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-slate-100'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <select
                aria-label="Filter by part of speech"
                value={posFilter}
                onChange={(e) => setPosFilter(e.target.value)}
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All POS</option>
                {partsOfSpeech.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by difficulty"
                value={difficultyFilter}
                onChange={(e) => setDifficultyFilter(e.target.value)}
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All levels</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>

              <select
                aria-label="Sort words"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="updated">Recent</option>
                <option value="alpha">A to Z</option>
                <option value="difficulty">Hardest</option>
                <option value="learning">Unmastered</option>
              </select>
            </div>
          </div>

          <div className="max-h-[calc(100vh-310px)] min-h-[340px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {loading ? (
              <div className="space-y-3 p-4">
                {Array.from({ length: 7 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-14 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800"
                  />
                ))}
              </div>
            ) : filteredWords.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No matching words
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {query
                    ? `Look up "${query}" across live dictionaries to add it.`
                    : 'Adjust your filters or add a new word.'}
                </p>
                {query && (
                  <button
                    type="button"
                    onClick={() => onLookupTerm(query)}
                    className="mt-3 inline-flex h-8 items-center rounded-lg bg-indigo-600 px-3 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    Look up “{query}”
                  </button>
                )}
              </div>
            ) : (
              filteredWords.map((item) => {
                const isSelected = selectedWord && String(selectedWord.id) === String(item.id);
                return (
                  <div
                    key={String(item.id)}
                    onClick={() => onSelectId(item.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectId(item.id);
                      }
                    }}
                    className={`group flex cursor-pointer items-start justify-between gap-3 px-4 py-3 transition-colors ${
                      isSelected
                        ? 'bg-indigo-50/80 dark:bg-indigo-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span
                          className={`truncate font-display text-sm font-semibold ${
                            isSelected
                              ? 'text-indigo-700 dark:text-indigo-300'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {item.word}
                        </span>
                        {item.pronunciation && (
                          <span className="truncate font-mono text-[11px] text-slate-400 dark:text-slate-500">
                            {item.pronunciation}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
                        {item.definition}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
                        <span>{item.partOfSpeech || 'word'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{item.difficulty || 'medium'}</span>
                        {item.mastered && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700 dark:text-emerald-400">
                              <Check className="h-3 w-3" />
                              Mastered
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        speakText(item.word);
                      }}
                      title="Pronounce"
                      className="mt-0.5 shrink-0 rounded p-1.5 text-slate-400 opacity-70 transition-opacity hover:bg-slate-200/70 hover:text-slate-700 group-hover:opacity-100 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* Right: Detailed Word Inspector */}
        <section className="min-w-0">
          <WordInspector
            word={selectedWord}
            allWords={words}
            onToggleMastered={onToggleMastered}
            onUpdateWord={onUpdateWord}
            onDeleteWord={onDeleteWord}
            onSelectWordById={onSelectId}
            onLookupTerm={onLookupTerm}
            onNotify={onNotify}
          />
        </section>
      </div>

      {/* Deleted Archive Modal */}
      {showArchive && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[80vh] w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Archived & Deleted Words
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Restore any previously removed word back to your shelf.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowArchive(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto p-2 dark:divide-slate-800">
              {deletedWords.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  No archived words yet.
                </p>
              ) : (
                deletedWords.map((item) => (
                  <div
                    key={String(item.id)}
                    className="flex items-center justify-between gap-3 px-3 py-3"
                  >
                    <div className="min-w-0">
                      <div className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.word}
                      </div>
                      <p className="line-clamp-1 text-xs text-slate-500 dark:text-slate-400">
                        {item.definition}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRestoreDeleted(item.id)}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:border-slate-700 dark:text-indigo-400 dark:hover:bg-indigo-950/50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restore
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
