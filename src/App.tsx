/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Plus, RotateCcw, X } from 'lucide-react';
import { LibraryView } from './components/LibraryView';
import { LookupView } from './components/LookupView';
import { PracticeView } from './components/PracticeView';
import { StoryLabView } from './components/StoryLabView';
import { WebExtractorView } from './components/WebExtractorView';
import {
  deleteWord,
  fetchDeletedWords,
  fetchDictionary,
  restoreWord,
  toggleMasteredWord,
  upsertWord,
} from './lib/api';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import {
  archiveAndDeleteWordInFirestore,
  fetchShelfMeta,
  fetchUserArchivedWords,
  importStarterWordsToFirestore,
  restoreArchivedWordInFirestore,
  subscribeUserWords,
  toggleMasteredInFirestore,
  upsertWordInFirestore,
} from './lib/firestoreShelf';
import type { DictionaryWord, WorkspaceTab } from './types';

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'error';
  undoWordId?: number | string;
}

const NAV_ITEMS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'library', label: 'Library' },
  { id: 'lookup', label: 'Lookup' },
  { id: 'extractor', label: 'Web Extractor' },
  { id: 'practice', label: 'Practice' },
  { id: 'story', label: 'Story Lab' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('library');
  const [words, setWords] = useState<DictionaryWord[]>([]);
  const [deletedWords, setDeletedWords] = useState<DictionaryWord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<number | string | null>(null);
  const [lookupSeed, setLookupSeed] = useState('');
  const [toast, setToast] = useState<ToastState | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [canImportStarter, setCanImportStarter] = useState(false);
  const [importingStarter, setImportingStarter] = useState(false);

  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = window.localStorage.getItem('word-shelf-theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    window.localStorage.setItem('word-shelf-theme', isDark ? 'dark' : 'light');
  }, [isDark]);

  const notify = useCallback(
    (message: string, tone: 'info' | 'error' = 'info', undoWordId?: number | string) => {
      const id = Date.now();
      setToast({ id, message, tone, undoWordId });
      window.setTimeout(() => {
        setToast((curr) => (curr?.id === id ? null : curr));
      }, 5000);
    },
    []
  );

  // Auth readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const loadLocalDictionary = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchDictionary();
      const loaded = Array.isArray(data.words) ? data.words : [];
      setWords(loaded);
      setSelectedId((prev) => {
        if (prev && loaded.some((w) => String(w.id) === String(prev))) return prev;
        return loaded[0]?.id ?? null;
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load dictionary.', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  // Switch between real-time Firestore cloud sync (signed in) and local/starter catalog (signed out)
  useEffect(() => {
    if (!authReady) return;

    if (!user) {
      setCanImportStarter(false);
      void loadLocalDictionary();
      return;
    }

    setLoading(true);
    const uid = user.uid;
    let cancelled = false;

    void fetchShelfMeta(uid)
      .then((meta) => {
        if (!cancelled) {
          setCanImportStarter(!meta?.starterSeeded);
        }
      })
      .catch(() => {
        // Non-fatal meta check
      });

    const unsubscribe = subscribeUserWords(
      uid,
      (cloudWords) => {
        if (cancelled) return;
        setWords(cloudWords);
        setSelectedId((prev) => {
          if (prev && cloudWords.some((w) => String(w.id) === String(prev))) return prev;
          return cloudWords[0]?.id ?? null;
        });
        setLoading(false);
      },
      (err) => {
        if (cancelled) return;
        setLoading(false);
        notify(err.message || 'Cloud sync failed.', 'error');
      }
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [authReady, user, loadLocalDictionary, notify]);

  const handleSignIn = async () => {
    try {
      const signedInUser = await signInWithGoogle();
      notify(`Signed in as ${signedInUser.displayName || signedInUser.email}.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google sign-in cancelled or failed.', 'error');
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
      setDeletedWords([]);
      notify('Signed out. Viewing local catalog.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sign-out failed.', 'error');
    }
  };

  const handleImportStarter = async (count: number) => {
    if (!user) return;
    setImportingStarter(true);
    try {
      const data = await fetchDictionary();
      const seedList = Array.isArray(data.words) ? data.words : [];
      if (seedList.length === 0) {
        notify('Starter dictionary catalog is empty.', 'error');
        return;
      }
      const imported = await importStarterWordsToFirestore(user.uid, seedList, count);
      setCanImportStarter(false);
      notify(`Imported ${imported} curated words to your cloud shelf.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Starter import failed.', 'error');
    } finally {
      setImportingStarter(false);
    }
  };

  const handleUpsertWord = async (
    payload: Partial<DictionaryWord> & { word: string; definition: string }
  ): Promise<DictionaryWord | undefined> => {
    if (user) {
      const saved = await upsertWordInFirestore(user.uid, payload);
      setSelectedId(saved.id);
      return saved;
    }

    const res = await upsertWord(payload);
    const updated = res.word;
    if (updated) {
      setWords((prev) => {
        const idx = prev.findIndex(
          (w) =>
            String(w.id) === String(updated.id) ||
            w.word.toLowerCase() === updated.word.toLowerCase()
        );
        if (idx === -1) return [updated, ...prev];
        const next = [...prev];
        next[idx] = updated;
        return next;
      });
      setSelectedId(updated.id);
    } else {
      await loadLocalDictionary();
    }
    return updated;
  };

  const handleToggleMastered = async (word: DictionaryWord) => {
    const nextMastered = !word.mastered;
    setWords((prev) =>
      prev.map((w) =>
        String(w.id) === String(word.id) ? { ...w, mastered: nextMastered } : w
      )
    );
    try {
      if (user) {
        await toggleMasteredInFirestore(user.uid, word, nextMastered);
      } else {
        await toggleMasteredWord(word.id, word.word, nextMastered);
      }
      notify(
        nextMastered ? `Marked "${word.word}" as mastered.` : `Moved "${word.word}" back to learning.`
      );
    } catch (err) {
      setWords((prev) =>
        prev.map((w) =>
          String(w.id) === String(word.id) ? { ...w, mastered: word.mastered } : w
        )
      );
      notify(err instanceof Error ? err.message : 'Could not update status.', 'error');
    }
  };

  const handleDeleteWord = async (word: DictionaryWord) => {
    try {
      if (user) {
        const deletedId = await archiveAndDeleteWordInFirestore(user.uid, word);
        notify(`Archived "${word.word}".`, 'info', deletedId);
        return;
      }

      await deleteWord(word.id, word.word);
      setWords((prev) => {
        const next = prev.filter((w) => String(w.id) !== String(word.id));
        if (String(selectedId) === String(word.id)) {
          setSelectedId(next[0]?.id ?? null);
        }
        return next;
      });
      notify(`Archived "${word.word}".`, 'info', word.id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete word.', 'error');
    }
  };

  const handleLoadDeleted = async () => {
    try {
      if (user) {
        const list = await fetchUserArchivedWords(user.uid);
        setDeletedWords(list);
        return;
      }
      const res = await fetchDeletedWords();
      setDeletedWords(res.words || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load archive.', 'error');
    }
  };

  const handleRestoreWord = async (wordId: number | string) => {
    try {
      if (user) {
        const restored = await restoreArchivedWordInFirestore(user.uid, wordId);
        if (restored) {
          setSelectedId(restored.id);
        }
        setDeletedWords((prev) => prev.filter((w) => String(w.id) !== String(wordId)));
        setToast(null);
        notify(`Restored "${restored?.word || 'word'}" to your cloud shelf.`);
        return;
      }

      const res = await restoreWord(wordId);
      if (res.word) {
        setWords((prev) => [
          res.word!,
          ...prev.filter((w) => String(w.id) !== String(res.word!.id)),
        ]);
        setSelectedId(res.word.id);
      } else {
        await loadLocalDictionary();
      }
      setDeletedWords((prev) => prev.filter((w) => String(w.id) !== String(wordId)));
      setToast(null);
      notify(`Restored "${res.word?.word || 'word'}" to your shelf.`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not restore word.', 'error');
    }
  };

  const handleOpenWordInLibrary = (id: number | string) => {
    setSelectedId(id);
    setActiveTab('library');
  };

  const handleLookupTerm = (term: string) => {
    setLookupSeed(term);
    setActiveTab('lookup');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-8 px-4 sm:px-6">
          {/* Zone 1: Single text wordmark */}
          <a
            href="#library"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('library');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 dark:text-slate-50"
          >
            Word Shelf
          </a>

          {/* Zone 2: Single-line navigation links */}
          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`border-b-2 py-5 whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'border-indigo-600 text-slate-900 dark:border-indigo-400 dark:text-slate-50'
                      : 'border-transparent hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => {
                setLookupSeed('');
                setActiveTab('lookup');
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Word
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          aria-label="Mobile Navigation"
          className="flex items-center gap-4 overflow-x-auto border-t border-slate-100 px-4 md:hidden dark:border-slate-800"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`border-b-2 py-2.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-indigo-600 text-slate-900 dark:border-indigo-400 dark:text-slate-50'
                    : 'border-transparent text-slate-500 dark:text-slate-400'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
        {activeTab === 'library' && (
          <LibraryView
            words={words}
            loading={loading}
            selectedId={selectedId}
            onSelectId={setSelectedId}
            onToggleMastered={handleToggleMastered}
            onUpdateWord={handleUpsertWord}
            onDeleteWord={handleDeleteWord}
            onLookupTerm={handleLookupTerm}
            onNotify={notify}
            deletedWords={deletedWords}
            onLoadDeleted={handleLoadDeleted}
            onRestoreDeleted={handleRestoreWord}
            isDark={isDark}
            onToggleTheme={() => setIsDark((d) => !d)}
            user={user}
            authReady={authReady}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            canImportStarter={canImportStarter}
            importingStarter={importingStarter}
            onImportStarter={handleImportStarter}
          />
        )}

        {activeTab === 'lookup' && (
          <LookupView
            initialQuery={lookupSeed}
            existingWords={words}
            onSaveWord={handleUpsertWord}
            onOpenWord={handleOpenWordInLibrary}
            onNotify={notify}
          />
        )}

        {activeTab === 'extractor' && (
          <WebExtractorView
            existingWords={words}
            onSaveWord={handleUpsertWord}
            onOpenWord={handleOpenWordInLibrary}
            onNotify={notify}
          />
        )}

        {activeTab === 'practice' && (
          <PracticeView
            words={words}
            onToggleMastered={handleToggleMastered}
            onOpenWord={handleOpenWordInLibrary}
          />
        )}

        {activeTab === 'story' && (
          <StoryLabView
            words={words}
            onOpenWord={handleOpenWordInLibrary}
            onNotify={notify}
          />
        )}
      </main>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-5 bottom-5 z-50 flex items-center gap-3 rounded-lg border px-4 py-3 text-xs font-medium shadow-lg ${
            toast.tone === 'error'
              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200'
              : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'
          }`}
        >
          <span>{toast.message}</span>
          {toast.undoWordId !== undefined && (
            <button
              type="button"
              onClick={() => handleRestoreWord(toast.undoWordId!)}
              className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
            >
              <RotateCcw className="h-3 w-3" />
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
