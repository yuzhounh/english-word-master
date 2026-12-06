import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Navbar } from './components/Navbar';
import { QuizView } from './components/QuizView';
import { NotebookView } from './components/NotebookView';
import { WordLibraryView } from './components/WordLibraryView';
import { WrongWordsList } from './components/WrongWordsList';
import { MasteredWordsList } from './components/MasteredWordsList';
import { MobileShell } from './components/mobile/MobileShell';
import { MobileMenu } from './components/mobile/MobileMenu';
import { AuthModal } from './components/AuthModal';
import { NotebookPreferencesProvider, useNotebookPreferences } from './components/NotebookPreferences';
import { useI18n } from './i18n';
import { DEFAULT_BOOK_KEY, resolveLocalBook } from './lib/startupPreferences';
import { loadLibraryBook } from './lib/wordLibrary';
import { importLibraryNotebook, type LibraryBook } from './lib/libraryNotebook';
import { useAppVersion } from './lib/appVersion';
import { WordItem, WrongWordItem, MasteredWordItem, UserProfile, SpeechAccent, WordListGroup } from './types';
import { AppTab, NotebookSubTab, NotebookCommand } from './types/navigation';
import { useTheme } from './hooks/useTheme';
import { useCompactLayout } from './hooks/useCompactLayout';
import { loadDefaultVocabulary, loadOfflineVocabulary } from './lib/offlineVocabulary';
import { isAndroidApp } from './lib/nativeLayout';
import type { QuizRound } from './lib/quizRound';
import { exclusiveDeletedWordIds } from './lib/notebookDeletion';
import { createListStore, LEGACY_LISTS_KEY, openListDatabase } from './lib/listStore';
import { accountKey, guestLearningToImport, mergeCloudRecords, readLearningRecords, saveLearningRecords, type LearningRecords } from './lib/learningRecords';
import { useBackHandler } from './hooks/useBackHandler';
import {
  currentFirebaseUser,
  loadFirebaseAuth,
  signInWithGoogle,
  logOut,
  syncWrongWordToFirestore,
  fetchWrongWordsFromFirestore,
  removeWrongWordFromFirestore,
  syncMasteredWordToFirestore,
  fetchMasteredWordsFromFirestore,
  removeMasteredWordFromFirestore,
  moveWordToMasteredInFirestore, moveWordToWrongInFirestore,
  subscribeLearningSync, setLearningSyncUser, retryLearningSync, reportLearningReadError,
  clearConfirmedLearningChanges,
} from './lib/cloud';
import type { LearningSyncState, LearningWord } from './lib/learningSync';

const LOCAL_STORAGE_SPEECH_ACCENT_KEY = 'wordmaster_speech_accent_v1';
const DELETED_LISTS_KEY = 'wordmaster_deleted_lists_v1';
const guestListStore = createListStore(openListDatabase(), localStorage);
let serviceWorkerRegistration: Promise<ServiceWorkerRegistration> | undefined;

function combineWordLists(builtIn: WordListGroup[], custom: WordListGroup[], deleted: string[]) {
  const builtInIds = new Set(builtIn.map(list => list.id));
  return builtIn.filter(list => !deleted.includes(list.id)).map(list => {
    const extra = custom.find(item => item.id === list.id);
    if (!extra) return list;
    const merged = new Map(list.words.map(word => [word.id, word]));
    extra.words.forEach(word => merged.set(word.id, word));
    return { ...list, words: [...merged.values()], wordCount: Math.max(list.wordCount, merged.size) };
  }).concat(custom.filter(list => !builtInIds.has(list.id)));
}

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authRedirectError, setAuthRedirectError] = useState('');
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    let starting = false;
    const start = async () => {
      if (cancelled || unsubscribe || starting) return;
      starting = true;
      try {
        const client = await loadFirebaseAuth();
        if (cancelled) return;
        void client.completeGoogleRedirectSignIn().catch(error => {
          if (!cancelled) setAuthRedirectError(error?.message || 'Google 登录未完成，请重新尝试。');
        });
        unsubscribe = client.onAuthStateChanged(client.auth, firebaseUser => {
          if (cancelled) return;
          setLearningSyncUser(firebaseUser?.uid ?? null);
          setUser(firebaseUser ? {
            uid: firebaseUser.uid, email: firebaseUser.email, displayName: firebaseUser.displayName, photoURL: firebaseUser.photoURL,
          } : null);
        });
      } catch (error) {
        if (!cancelled) console.error('Authentication initialization failed:', error);
      } finally { starting = false; }
    };
    void start();
    window.addEventListener('online', start);
    return () => {
      cancelled = true;
      unsubscribe?.();
      window.removeEventListener('online', start);
      setLearningSyncUser(null);
    };
  }, []);

  const accountId = user?.uid ?? null;
  return <NotebookPreferencesProvider key={accountId ?? ''} accountId={accountId}>
    <AppContent user={user} authRedirectError={authRedirectError} clearAuthError={() => setAuthRedirectError('')} />
  </NotebookPreferencesProvider>;
}

function AppContent({ user, authRedirectError, clearAuthError }: {
  user: UserProfile | null;
  authRedirectError: string;
  clearAuthError: () => void;
}) {
  const accountId = user?.uid ?? null;
  const [listStore] = useState(() => accountId
    ? createListStore(openListDatabase(accountKey('customLists', accountId)), localStorage, accountKey(LEGACY_LISTS_KEY, accountId))
    : guestListStore);
  const { initialVisit, ready: startupReady, finishStartup, recordVisit, setQuizSource, recordCurrentQuiz, forgetBook, defaultKey } = useNotebookPreferences();
  const [usingOfflineFallback, setUsingOfflineFallback] = useState(false);
  const startupCancelled = React.useRef(false);
  const [initialLibraryBook, setInitialLibraryBook] = useState<{ name: string; path: string } | null>(null);
  const compactLayout = useCompactLayout();
  React.useLayoutEffect(() => { document.documentElement.classList.toggle('compact-layout', compactLayout); }, [compactLayout]);
  const { resolved, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState<AppTab>('quiz');
  const [notebookSubTab, setNotebookSubTab] = useState<NotebookSubTab>('wrong');
  // Phone layout: which list of the notebook is shown, the full-screen menu, and one-shot list commands.
  const [notebookTarget, setNotebookTarget] = useState('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [notebookCommand, setNotebookCommand] = useState<NotebookCommand | null>(null);
  const commandSeq = React.useRef(0);
  const appVersion = useAppVersion();
  const [speechAccent, setSpeechAccent] = useState<SpeechAccent>(() => {
    return (localStorage.getItem(LOCAL_STORAGE_SPEECH_ACCENT_KEY) as SpeechAccent) || 'en-US';
  });
  const { t } = useI18n();
  const [learningSyncState, setLearningSyncState] = useState<LearningSyncState>({ pending: 0, busy: false, error: null, durable: true });
  const [recordNotice, setRecordNotice] = useState('');
  const refreshLearning = React.useRef<() => Promise<void>>(async () => {});
  const learningRevision = React.useRef(0);
  useEffect(() => subscribeLearningSync(setLearningSyncState), []);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(!!authRedirectError);
  useEffect(() => { if (authRedirectError) setIsAuthModalOpen(true); }, [authRedirectError]);
  useBackHandler(() => { if (activeTab === 'quiz') return false; setActiveTab('quiz'); return true; }, -10);
  const [quizPool, setQuizPool] = useState<WordItem[]>([]);
  const [quizPoolName, setQuizPoolName] = useState('大学四级');
  const [quizRound, setQuizRound] = useState<QuizRound | null>(null);
  useEffect(() => {
    if (startupReady && activeTab === 'quiz' && !usingOfflineFallback) recordCurrentQuiz();
  }, [activeTab, startupReady, usingOfflineFallback, recordCurrentQuiz]);
  const [defaultQuizWords, setDefaultQuizWords] = useState<WordItem[]>([]);
  const [builtInLists, setBuiltInLists] = useState<WordListGroup[]>([]);
  const [offlineStatus, setOfflineStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [remainingStatus, setRemainingStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const loadBuiltIns = async () => {
    setOfflineStatus('loading');
    try {
      const { lists, defaultWords } = await loadDefaultVocabulary();
      setBuiltInLists(lists);
      setDefaultQuizWords(defaultWords);
      setQuizPool(current => current.length ? current : defaultWords);
      setOfflineStatus('ready');
    } catch (error) {
      console.error('内置词集读取失败', error);
      setOfflineStatus('error');
    }
  };
  useEffect(() => { void loadBuiltIns(); }, []);
  const loadOtherBooks = async () => {
    setRemainingStatus('loading');
    try {
      const lists = await loadOfflineVocabulary();
      setBuiltInLists(lists);
      setRemainingStatus('ready');
      return lists;
    } catch (error) {
      setRemainingStatus('error');
      throw error;
    }
  };
  useEffect(() => {
    if (activeTab === 'notebook' && offlineStatus === 'ready' && remainingStatus === 'idle') {
      void loadOtherBooks().catch(() => {});
    }
  }, [activeTab, offlineStatus, remainingStatus]);

  useEffect(() => {
    if (!startupReady || isAndroidApp || !import.meta.env.PROD || !('serviceWorker' in navigator)) return;
    const frame = window.requestAnimationFrame(() => {
      serviceWorkerRegistration ??= navigator.serviceWorker.register(`${import.meta.env.BASE_URL}service-worker.js`);
      void serviceWorkerRegistration.catch(() => { serviceWorkerRegistration = undefined; });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [startupReady]);

  const toggleSpeechAccent = () => {
    const next = speechAccent === 'en-US' ? 'en-GB' : 'en-US';
    setSpeechAccent(next);
    localStorage.setItem(LOCAL_STORAGE_SPEECH_ACCENT_KEY, next);
  };
  
  const [records, setRecords] = useState(() => readLearningRecords(localStorage, accountId));
  const { wrong: wrongWords, mastered: masteredWords } = records;
  const setWrongWords = (update: (words: WrongWordItem[]) => WrongWordItem[]) => {
    learningRevision.current++;
    setRecords(previous => ({ ...previous, wrong: update(previous.wrong) }));
  };
  const setMasteredWords = (update: (words: MasteredWordItem[]) => MasteredWordItem[]) => {
    learningRevision.current++;
    setRecords(previous => ({ ...previous, mastered: update(previous.mastered) }));
  };
  useEffect(() => {
    try { saveLearningRecords(localStorage, accountId, records); }
    catch { setRecordNotice('学习记录暂未保存到本机，请检查设备可用空间。'); }
  }, [accountId, records]);

  // Latest learning records for event and async handlers, so state updaters stay free of cloud writes.
  const wrongWordsRef = React.useRef(wrongWords);
  wrongWordsRef.current = wrongWords;
  const masteredWordsRef = React.useRef(masteredWords);
  masteredWordsRef.current = masteredWords;

  const [customWordLists, setCustomWordLists] = useState<WordListGroup[]>([]);
  const [guestData, setGuestData] = useState<{ records: LearningRecords; lists: WordListGroup[] } | null>(null);
  const [listsReady, setListsReady] = useState(false);
  const [listReadFailed, setListReadFailed] = useState(false);
  useEffect(() => {
    let current = true;
    void navigator.storage?.persist?.().catch(() => false);
    void listStore.load().then(saved => {
      if (!current) return;
      // Keep any list created during the brief load.
      setCustomWordLists(current => [...current, ...saved.filter(list => !current.some(added => added.id === list.id))]);
      setListsReady(true);
    }).catch(() => {
      if (!current) return;
      setListReadFailed(true);
      setListsReady(true);
      setRecordNotice('本机词本暂时无法读取，请重新打开应用。');
    });
    return () => { current = false; };
  }, [listStore]);

  const deletedListsKey = accountKey(DELETED_LISTS_KEY, accountId);
  const [deletedBuiltInIds, setDeletedBuiltInIds] = useState<string[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem(deletedListsKey) || '[]'); return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []; }
    catch { return []; }
  });
  useEffect(() => {
    try { localStorage.setItem(deletedListsKey, JSON.stringify(deletedBuiltInIds)); }
    catch { setRecordNotice('词本设置暂未保存到本机，请检查设备可用空间。'); }
  }, [deletedBuiltInIds, deletedListsKey]);

  const availableWordLists = React.useMemo(() => combineWordLists(builtInLists, customWordLists, deletedBuiltInIds),
    [builtInLists, customWordLists, deletedBuiltInIds]);

  useEffect(() => {
    if (!accountId) return;
    let current = true;
    const guest = readLearningRecords(localStorage, null);
    void guestListStore.load().catch(() => []).then(lists => {
      if (current && (guest.wrong.length || guest.mastered.length || lists.length)) setGuestData({ records: guest, lists });
    });
    return () => { current = false; };
  }, [accountId]);

  const useOfflineQuiz = () => {
    startupCancelled.current = true;
    const fromDefault = resolveLocalBook(DEFAULT_BOOK_KEY, builtInLists, wrongWords, masteredWords);
    setQuizPool(fromDefault.words.length ? fromDefault.words : defaultQuizWords);
    setQuizPoolName('大学四级');
    setQuizSource({ key: DEFAULT_BOOK_KEY, mode: 'quiz' });
    setUsingOfflineFallback(true);
    setActiveTab('quiz');
    finishStartup();
  };

  // Restore once, after bundled IDs are available. Later cloud reads and settings changes
  // must not navigate away from what the user is doing.
  useEffect(() => {
    if (startupReady || offlineStatus !== 'ready' || !listsReady) return;
    startupCancelled.current = false;
    const controller = new AbortController();
    const cancelled = () => controller.signal.aborted || startupCancelled.current;
    void (async () => {
      try {
        if (resolveLocalBook(defaultKey, availableWordLists, wrongWords, masteredWords).key !== defaultKey) forgetBook(defaultKey);
        if (initialVisit.key.startsWith('library:')) {
          const book = { path: initialVisit.key.slice(8), name: initialVisit.name || '官方词书' };
          setInitialLibraryBook(book);
          if (initialVisit.mode === 'quiz') {
            const words = await loadLibraryBook(book.path, controller.signal);
            if (!words.length) throw new Error('上次词书暂时无法加载，请联网后重试。');
            if (cancelled()) return;
            setQuizPool(words); setQuizPoolName(book.name); setActiveTab('quiz');
          } else setActiveTab('library');
          if (cancelled()) return;
          finishStartup(); recordVisit(initialVisit);
          return;
        }
        const bundled = initialVisit.key.startsWith('wrong:custom:offline-') && initialVisit.key !== DEFAULT_BOOK_KEY;
        const lists = bundled
          ? combineWordLists(await loadOtherBooks(), customWordLists, deletedBuiltInIds)
          : availableWordLists;
        if (cancelled()) return;
        const book = resolveLocalBook(initialVisit.key, lists, wrongWords, masteredWords);
        const mode = book.key === initialVisit.key && book.words.length ? initialVisit.mode : 'browse';
        if (book.key !== initialVisit.key) forgetBook(initialVisit.key);
        const [section, ...target] = book.key.split(':');
        setNotebookSubTab(section === 'mastered' ? 'mastered' : 'wrong');
        setNotebookTarget(target.join(':'));
        setQuizPool(book.words); setQuizPoolName(book.name);
        setQuizSource({ key: book.key, mode: 'quiz' });
        setActiveTab(mode === 'quiz' ? 'quiz' : 'notebook');
        finishStartup(); recordVisit({ key: book.key, mode });
      } catch {
        if (!cancelled()) useOfflineQuiz();
      }
    })();
    return () => controller.abort();
  }, [offlineStatus, listsReady, startupReady]);

  // Store only user additions; bundled vocabulary stays in the packaged asset. Saving waits for the
  // stored lists, so the empty initial state never overwrites them.
  useEffect(() => {
    if (listsReady && !listReadFailed) void listStore.save(customWordLists);
  }, [customWordLists, listsReady, listReadFailed]);

  const createCustomList = (words: WordItem[], name: string): WordListGroup => ({
      id: 'list-' + Date.now() + '-' + Math.random().toString(36).substr(2, 5),
      name,
      description: words.length > 0 ? `从词库导入，包含 ${words.length} 个单词` : '空白词本，可通过导入词汇添加单词',
      words: words,
      wordCount: words.length,
      createdAt: Date.now(),
      sourceType: 'custom',
  });

  const handleImportCustomList = (words: WordItem[], name: string) => {
    const newList = createCustomList(words, name || `自定义词表 ${customWordLists.length + 1}`);
    setCustomWordLists(previous => [newList, ...previous]);
    return newList.id;
  };

  const handleImportLibraryBook = (book: LibraryBook, words: WordItem[], mergeInto?: string) => {
    if (!listsReady || listReadFailed) return;
    const choice = mergeInto ? { mergeInto } : {
      separate: createCustomList(words, book.name),
      builtInNames: availableWordLists.filter(list => list.sourceType === 'built_in').map(list => list.name),
      officialSuffix: t('（官方词库）'),
    };
    setCustomWordLists(previous => importLibraryNotebook(previous, book, words, choice));
  };

  const openCustomList = (id: string) => {
    setNotebookSubTab('wrong');
    setNotebookTarget(`custom:${id}`);
    setActiveTab('notebook');
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleCreateEmptyWordList = (listName: string): string | null => {
    const cleanName = listName.trim();
    if (!cleanName) return null;
    if (availableWordLists.some((l) => l.name === cleanName)) return null;
    return handleImportCustomList([], cleanName);
  };

  const handleMergeWordsIntoWordList = (words: WordItem[], listName: string, listId?: string | null) => {
    const cleanName = listName || '默认词本';
    const builtIn = builtInLists.find(list => !deletedBuiltInIds.includes(list.id) && (listId ? list.id === listId : list.name === cleanName));
    if (builtIn) {
      const extra = customWordLists.find(list => list.id === builtIn.id);
      const merged = new Map((extra?.words || []).map(word => [word.id, word]));
      words.forEach(word => merged.set(word.id, word));
      const additions = { ...builtIn, sourceType: 'custom' as const, words: [...merged.values()], wordCount: merged.size };
      setCustomWordLists(previous => [...previous.filter(list => list.id !== builtIn.id), additions]);
      handleAddWordsToNotebook(words);
      return;
    }
    const existing = listId
      ? customWordLists.find((l) => l.id === listId)
      : customWordLists.find((l) => l.name === cleanName);

    if (existing) {
      const map = new Map(existing.words.map((w) => [(w.id || w.word).toLowerCase().trim(), w]));
      words.forEach((w) => map.set((w.id || w.word).toLowerCase().trim(), w));
      const mergedWords = Array.from(map.values());
      setCustomWordLists((prev) =>
        prev.map((l) =>
          l.id === existing.id
            ? {
                ...l,
                words: mergedWords,
                wordCount: mergedWords.length,
                description: `包含 ${mergedWords.length} 个单词`
              }
            : l
        )
      );
    } else {
      handleImportCustomList(words, cleanName);
    }

    handleAddWordsToNotebook(words);
  };

  const handleDeleteCustomList = (listId: string) => {
    forgetBook(`wrong:custom:${listId}`);
    const removed = exclusiveDeletedWordIds(availableWordLists, listId);
    setWrongWords(previous => previous.filter(word => !removed.has(word.id.toLowerCase().trim())));
    setMasteredWords(previous => previous.filter(word => !removed.has(word.id.toLowerCase().trim())));
    if (builtInLists.some(list => list.id === listId)) {
      setDeletedBuiltInIds(previous => [...new Set([...previous, listId])]);
    }
    if (user?.uid) {
      wrongWords.filter(word => removed.has(word.id.toLowerCase().trim())).forEach(word => {
        void removeWrongWordFromFirestore(user.uid, word.id).catch(console.error);
      });
      masteredWords.filter(word => removed.has(word.id.toLowerCase().trim())).forEach(word => {
        void removeMasteredWordFromFirestore(user.uid, word.id).catch(console.error);
      });
    }
    setCustomWordLists((prev) => prev.filter((l) => l.id !== listId));
  };

  useEffect(() => {
    if (!accountId) return;
    let mounted = true;
    let refreshing: Promise<void> | null = null;
    let lastRead = 0;
    const current = () => mounted && currentFirebaseUser()?.uid === accountId;
    const refresh = () => {
      if (refreshing) return refreshing;
      refreshing = (async () => {
        try {
          // A server-authoritative snapshot can replace the local copy only after queued edits commit.
          for (let attempt = 0; attempt < 2 && current(); attempt++) {
            try { await retryLearningSync(); } catch { return; }
            if (!current()) return;
            const revision = learningRevision.current;
            const [wrong, mastered] = await Promise.all([
              fetchWrongWordsFromFirestore(accountId), fetchMasteredWordsFromFirestore(accountId),
            ]);
            if (!current()) return;
            if (revision !== learningRevision.current) continue;
            const snapshot = mergeCloudRecords(wrong, mastered);
            setRecords(previous => current() && revision === learningRevision.current ? snapshot : previous);
            clearConfirmedLearningChanges();
            lastRead = Date.now();
            return;
          }
        } catch (error) {
          if (current()) reportLearningReadError();
        }
      })().finally(() => { refreshing = null; });
      return refreshing;
    };
    refreshLearning.current = refresh;
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRead > 30000) void refresh();
    };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted = false;
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [accountId]);

  // Google Sign In
  const handleGoogleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error('Google Sign In failed:', err);
      throw err;
    }
  };

  // Sign Out
  const handleLogout = async () => {
    try {
      await logOut();
    } catch (err) {
      console.error('Logout error:', err);
    }
  };

  const importGuestData = async () => {
    if (!accountId || !guestData || currentFirebaseUser()?.uid !== accountId) return;
    const copied = guestLearningToImport(guestData.records, {
      wrong: wrongWordsRef.current, mastered: masteredWordsRef.current,
    });
    setWrongWords(previous => [...previous, ...copied.wrong]);
    setMasteredWords(previous => [...previous, ...copied.mastered]);
    setCustomWordLists(previous => {
      const next = new Map<string, WordListGroup>(previous.map(book => [book.id, book]));
      for (const book of guestData.lists) {
        const existing = next.get(book.id);
        if (!existing) next.set(book.id, book);
        else {
          const words = new Map<string, WordItem>(book.words.map(word => [word.id, word]));
          existing.words.forEach(word => words.set(word.id, word));
          next.set(book.id, { ...existing, words: [...words.values()], wordCount: words.size });
        }
      }
      return [...next.values()];
    });
    setGuestData(null);
    setRecordNotice('已将本机游客记录导入当前账号。');
    const writes = [
      ...copied.wrong.map(word => syncWrongWordToFirestore(accountId, { ...word, copyIfMissing: true })),
      ...copied.mastered.map(word => syncMasteredWordToFirestore(accountId, { ...word, copyIfMissing: true })),
    ];
    try {
      await Promise.all(writes);
      if (currentFirebaseUser()?.uid === accountId) await refreshLearning.current();
    } catch { /* The account's durable queue retries when connectivity returns. */ }
  };

  // Add newly extracted words directly into the pending notebook. The merge is pure: it is run once on the
  // latest records to find the cloud changes and again inside the state updater.
  const mergeIntoNotebook = (previous: WrongWordItem[], words: WordItem[]) => {
    const map = new Map<string, WrongWordItem>();
    const changes: LearningWord[] = [];
    previous.forEach((w) => map.set(w.id, w));

    words.forEach((wordItem) => {
      const wordId = (wordItem.id || wordItem.word).toLowerCase().trim();
      const existing = map.get(wordId);
      if (!existing) {
        const newItem: WrongWordItem = {
          id: wordId,
          word: wordItem.word,
          phonetic: wordItem.phonetic || '',
          chinese: wordItem.chinese || '',
          exampleSentence: wordItem.exampleSentence || '',
          exampleSentenceCn: wordItem.exampleSentenceCn || '',
          errorCount: 0,
          lastErrorAt: Date.now(),
          createdAt: Date.now()
        };
        map.set(wordId, newItem);
        changes.push(wordItem);
      } else {
        // If word already exists, merge and enrich with new example sentence, phonetic or chinese definition
        const updatedItem: WrongWordItem = {
          ...existing,
          word: wordItem.word || existing.word,
          phonetic: wordItem.phonetic || existing.phonetic,
          chinese: wordItem.chinese || existing.chinese,
          exampleSentence: wordItem.exampleSentence || existing.exampleSentence,
          exampleSentenceCn: wordItem.exampleSentenceCn || existing.exampleSentenceCn
        };
        map.set(wordId, updatedItem);

        // Sync only refreshed details; a synced errorCount is added to the cloud count.
        const changed = (['word', 'phonetic', 'chinese', 'exampleSentence', 'exampleSentenceCn'] as const)
          .some((key) => updatedItem[key] !== existing[key]);
        if (changed) changes.push({ ...updatedItem, errorCount: 0 });
      }
    });

    return { words: Array.from(map.values()), changes };
  };
  const handleAddWordsToNotebook = (words: WordItem[]) => {
    const alreadyMastered = new Set(masteredWordsRef.current.map(word => word.id));
    const additions = words.filter(word => !alreadyMastered.has((word.id || word.word).toLowerCase().trim()));
    const { changes } = mergeIntoNotebook(wrongWordsRef.current, additions);
    setWrongWords((prev) => mergeIntoNotebook(prev, additions).words);
    if (user && user.uid) {
      changes.forEach((word) => {
        syncWrongWordToFirestore(user.uid, word).catch((err) => console.error('Error syncing word to Firestore:', err));
      });
    }
  };

  // Record Wrong Word (Increments error count)
  const handleRecordWrongWord = (wordItem: WordItem) => {
    const wordId = (wordItem.id || wordItem.word).toLowerCase().trim();

    setWrongWords((prev) => {
      const idx = prev.findIndex((w) => w.id === wordId);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          errorCount: updated[idx].errorCount + 1,
          lastErrorAt: Date.now()
        };
        return updated;
      } else {
        const newItem: WrongWordItem = {
          id: wordId,
          word: wordItem.word,
          phonetic: wordItem.phonetic || '',
          phoneticUs: wordItem.phoneticUs,
          phoneticUk: wordItem.phoneticUk,
          chinese: wordItem.chinese || '',
          exampleSentence: wordItem.exampleSentence || '',
          exampleSentenceCn: wordItem.exampleSentenceCn || '',
          errorCount: 1,
          lastErrorAt: Date.now(),
          createdAt: Date.now()
        };
        return [newItem, ...prev];
      }
    });

    // If it was in masteredWords, remove it since user got it wrong
    setMasteredWords((prev) => prev.filter((w) => w.id !== wordId));

    // Sync to Firestore if user logged in
    if (user && user.uid) {
      moveWordToWrongInFirestore(user.uid, {
        id: wordId,
        word: wordItem.word,
        phonetic: wordItem.phonetic || '',
        phoneticUs: wordItem.phoneticUs,
        phoneticUk: wordItem.phoneticUk,
        chinese: wordItem.chinese || '',
        exampleSentence: wordItem.exampleSentence || '',
        exampleSentenceCn: wordItem.exampleSentenceCn || '',
        errorCount: 1
      }).catch(err => {
        console.error('Error syncing wrong word to Firestore:', err);
      });
    }
  };

  // Record Mastered Word (Move from wrongWords to masteredWords)
  const handleRecordMasteredWord = (wordId: string) => {
    const cleanId = wordId.toLowerCase().trim();
    let wordItemToMaster: MasteredWordItem | null = null;

    // Find details from wrongWords
    const existingWrong = wrongWords.find(w => w.id === cleanId);
    if (existingWrong) {
      wordItemToMaster = {
        id: existingWrong.id,
        word: existingWrong.word,
        phonetic: existingWrong.phonetic || '',
        phoneticUs: existingWrong.phoneticUs,
        phoneticUk: existingWrong.phoneticUk,
        chinese: existingWrong.chinese || '',
        exampleSentence: existingWrong.exampleSentence || '',
        exampleSentenceCn: existingWrong.exampleSentenceCn || '',
        masteredAt: Date.now()
      };
    } else {
      // Find from quizPool
      const foundPool = quizPool.find(w => (w.id || w.word).toLowerCase().trim() === cleanId)
        || availableWordLists.flatMap(list => list.words).find(w => w.id.toLowerCase() === cleanId);
      if (foundPool) {
        wordItemToMaster = {
          id: cleanId,
          word: foundPool.word,
          phonetic: foundPool.phonetic || '',
          phoneticUs: foundPool.phoneticUs,
          phoneticUk: foundPool.phoneticUk,
          chinese: foundPool.chinese || '',
          exampleSentence: foundPool.exampleSentence || '',
          exampleSentenceCn: foundPool.exampleSentenceCn || '',
          masteredAt: Date.now()
        };
      }
    }

    // Remove from wrongWords
    setWrongWords((prev) => prev.filter((w) => w.id !== cleanId));
    if (user && user.uid && !wordItemToMaster) {
      removeWrongWordFromFirestore(user.uid, cleanId).catch(err => {
        console.error('Error removing wrong word from Firestore:', err);
      });
    }

    // Add to masteredWords
    if (wordItemToMaster) {
      setMasteredWords((prev) => {
        if (prev.some(m => m.id === cleanId)) return prev;
        return [wordItemToMaster!, ...prev];
      });

      if (user && user.uid) {
        moveWordToMasteredInFirestore(user.uid, wordItemToMaster).catch(err => {
          console.error('Error syncing mastered word to Firestore:', err);
        });
      }
    }
  };

  // Remove Wrong Word directly
  const handleRemoveWrongWord = (wordId: string) => {
    // Mark as mastered when manually removed from wrong words list
    handleRecordMasteredWord(wordId);
  };

  // Move Mastered Word back to Wrong Words notebook
  const handleMoveMasteredToWrongWords = (masteredItem: MasteredWordItem) => {
    const wordId = masteredItem.id;

    // Remove from mastered
    setMasteredWords((prev) => prev.filter((w) => w.id !== wordId));

    // Add back to wrongWords / pending list
    const newItem: WrongWordItem = {
      id: wordId,
      word: masteredItem.word,
      phonetic: masteredItem.phonetic || '',
      chinese: masteredItem.chinese || '',
      exampleSentence: masteredItem.exampleSentence || '',
      exampleSentenceCn: masteredItem.exampleSentenceCn || '',
      errorCount: 1,
      lastErrorAt: Date.now(),
      createdAt: Date.now()
    };

    setWrongWords((prev) => {
      if (prev.some(w => w.id === wordId)) return prev;
      return [newItem, ...prev];
    });

    if (user && user.uid) {
      moveWordToWrongInFirestore(user.uid, newItem).catch(err => {
        console.error('Error syncing word back to wrongWords in Firestore:', err);
      });
    }
  };

  // Delete Mastered Word permanently
  const handleRemoveMasteredWord = (wordId: string) => {
    setMasteredWords((prev) => prev.filter((w) => w.id !== wordId));
    if (user && user.uid) {
      removeMasteredWordFromFirestore(user.uid, wordId).catch(err => {
        console.error('Error deleting mastered word from Firestore:', err);
      });
    }
  };

  // Import wrong words; like mergeIntoNotebook, the merge is pure and the cloud changes are sent once.
  const mergeImportedWrongWords = (previous: WrongWordItem[], newItems: WrongWordItem[]) => {
    const map = new Map<string, WrongWordItem>();
    const changes: LearningWord[] = [];
    previous.forEach((w) => map.set(w.id, w));

    newItems.forEach((item) => {
      const id = (item.id || item.word).toLowerCase().trim();
      const existing = map.get(id);
      if (!existing) {
        const formatted: WrongWordItem = {
          id,
          word: item.word,
          phonetic: item.phonetic || '',
          chinese: item.chinese || item.word,
          exampleSentence: item.exampleSentence || '',
          exampleSentenceCn: item.exampleSentenceCn || '',
          errorCount: item.errorCount || 0,
          lastErrorAt: item.lastErrorAt || Date.now(),
          createdAt: item.createdAt || Date.now()
        };
        map.set(id, formatted);
        changes.push(formatted);
      } else {
        const formatted: WrongWordItem = {
          ...existing,
          word: item.word || existing.word,
          phonetic: item.phonetic || existing.phonetic,
          chinese: item.chinese || existing.chinese,
          exampleSentence: item.exampleSentence || existing.exampleSentence,
          exampleSentenceCn: item.exampleSentenceCn || existing.exampleSentenceCn
        };
        map.set(id, formatted);
        // The local count is kept, so the cloud count must not grow either.
        changes.push({ ...formatted, errorCount: 0 });
      }
    });

    return { words: Array.from(map.values()), changes };
  };
  const handleImportWrongWords = (newItems: WrongWordItem[]) => {
    const alreadyMastered = new Set(masteredWordsRef.current.map(word => word.id));
    const additions = newItems.filter(word => !alreadyMastered.has((word.id || word.word).toLowerCase().trim()));
    const { changes } = mergeImportedWrongWords(wrongWordsRef.current, additions);
    setWrongWords((prev) => mergeImportedWrongWords(prev, additions).words);
    if (user && user.uid) changes.forEach(word => { syncWrongWordToFirestore(user.uid, word).catch(err => console.error(err)); });
  };

  // Import mastered words
  const mergeImportedMasteredWords = (previous: MasteredWordItem[], newItems: MasteredWordItem[]) => {
    const map = new Map<string, MasteredWordItem>();
    const added: MasteredWordItem[] = [];
    previous.forEach((w) => map.set(w.id, w));

    newItems.forEach((item) => {
      const id = (item.id || item.word).toLowerCase().trim();
      if (!map.has(id)) {
        const formatted: MasteredWordItem = {
          id,
          word: item.word,
          phonetic: item.phonetic || '',
          chinese: item.chinese || item.word,
          exampleSentence: item.exampleSentence || '',
          exampleSentenceCn: item.exampleSentenceCn || '',
          masteredAt: item.masteredAt || Date.now()
        };
        map.set(id, formatted);
        added.push(formatted);
      }
    });

    return { words: Array.from(map.values()), added };
  };
  const handleImportMasteredWords = (newItems: MasteredWordItem[]) => {
    const { added } = mergeImportedMasteredWords(masteredWordsRef.current, newItems);
    setMasteredWords((prev) => mergeImportedMasteredWords(prev, newItems).words);
    const masteredIds = new Set(added.map(word => word.id));
    setWrongWords(previous => previous.filter(word => !masteredIds.has(word.id)));
    if (user && user.uid) added.forEach(word => { syncMasteredWordToFirestore(user.uid, word).catch(err => console.error(err)); });
  };

  if (!startupReady) return <div className="flex min-h-dvh items-center justify-center bg-surface p-6 text-center text-primary"><div>
    <p role="status">{t(offlineStatus === 'error' ? '内置词集读取失败。' : '正在打开词本…')}</p>
    {offlineStatus === 'error' && <div className="mt-4 flex flex-wrap justify-center gap-2">
      <button type="button" className="min-h-12 rounded-xl px-4 text-brand-600" onClick={() => void loadBuiltIns()}>{t('重试')}</button>
      <button type="button" className="min-h-12 rounded-xl px-4 text-brand-600" onClick={() => {
        setNotebookSubTab('wrong'); setNotebookTarget('all'); setActiveTab('notebook'); finishStartup();
      }}>{t('打开全量生词')}</button>
    </div>}
    {offlineStatus === 'ready' && <button type="button" className="mt-4 min-h-12 rounded-xl px-4 text-brand-600"
      onClick={useOfflineQuiz}>{t('用内置词集继续')}</button>}
  </div></div>;

  const startQuiz = (words: WordItem[], name: string) => {
    setUsingOfflineFallback(false);
    setMenuOpen(false);
    setQuizRound(null);
    setQuizPool(words);
    setQuizPoolName(name);
    setActiveTab('quiz');
  };
  const quiz = quizPool.length > 0 ?
    <QuizView wordPool={quizPool} wordPoolName={quizPoolName} round={quizRound} setRound={setQuizRound}
      accountId={accountId} fallbackWordPool={defaultQuizWords} onRecordWrongWord={handleRecordWrongWord}
      onRecordMasteredWord={handleRecordMasteredWord} onGoToWrongWords={() => {
        setNotebookSubTab('wrong'); setNotebookTarget('all'); setActiveTab('notebook');
      }} wrongWordsCount={wrongWords.length} speechAccent={speechAccent} />
    : <div className="quiz-container surface-card p-6 text-center text-secondary">
      <p>{t(offlineStatus === 'error' ? '内置词集读取失败。' : '当前词本暂无可测试的单词。')}</p>
      {offlineStatus === 'error' && <button type="button" className="min-h-10 px-3 text-brand-600"
        onClick={() => void loadBuiltIns()}>{t('重试')}</button>}
    </div>;
  const importLocal = guestData && !listReadFailed ? () => { void importGuestData(); } : undefined;
  const notice = recordNotice ? <div role="status" className="mx-3 mb-3 flex items-center justify-between gap-2 rounded-xl surface-card p-3 text-sm">
    <span>{t(recordNotice)}</span>
    <button type="button" className="min-h-10 px-3 text-brand-600" onClick={() => setRecordNotice('')}>{t('关闭')}</button>
  </div> : null;
  const fallbackNotice = usingOfflineFallback && activeTab === 'quiz' ? <div role="status" className="quiz-container mb-3 rounded-xl surface-card p-3 text-sm">
    {t('上次词本暂不可用，当前可练习大学四级。')}
  </div> : null;
  const loadingBooks = activeTab === 'notebook' && offlineStatus === 'ready' && remainingStatus !== 'ready' ? <div role="status" className="mx-3 mb-3 rounded-xl surface-card p-3 text-sm">
    {t(remainingStatus === 'error' ? '其他内置词集暂不可用。' : '正在读取其他内置词集…')}
    {remainingStatus === 'error' && <button type="button" className="min-h-10 px-3 text-brand-600"
      onClick={() => void loadOtherBooks().catch(() => {})}>{t('重试')}</button>}
  </div> : null;

  if (compactLayout) {
    const viewKey = activeTab === 'notebook' ? `${notebookSubTab}:${notebookTarget}` : activeTab;
    const openView = (key: string, closeMenu = true) => {
      const [first, ...rest] = key.split(':');
      if (first === 'wrong' || first === 'mastered') {
        setNotebookSubTab(first);
        setNotebookTarget(rest.join(':') || 'all');
        setActiveTab('notebook');
      } else {
        setActiveTab(first === 'library' ? 'library' : 'quiz');
      }
      if (closeMenu) {
        setMenuOpen(false);
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    };
    const sendCommand = (command: Omit<NotebookCommand, 'id'>) =>
      setNotebookCommand({ ...command, id: ++commandSeq.current });
    const manageView = (key: string) => {
      openView(key, false);
      sendCommand({ type: 'menu', target: key.split(':').slice(1).join(':') || 'all' });
    };
    const createList = () => {
      if (activeTab !== 'notebook' || notebookSubTab !== 'wrong') openView('wrong:all', false);
      sendCommand({ type: 'create' });
    };
    const dayAgo = Date.now() - 7 * 86400000;
    const counts = {
      library: 949,
      wrong: wrongWords.length,
      highError: wrongWords.filter(w => w.errorCount >= 2).length,
      recent: wrongWords.filter(w => (w.errorCount || 0) > 0 && (w.lastErrorAt || w.createdAt) >= dayAgo).length,
      mastered: masteredWords.length,
      masteredRecent: masteredWords.filter(w => (w.masteredAt || 0) >= dayAgo).length,
    };
    const wrongTitles: Record<string, string> = { all: '全量生词', high_error: '顽固难词', recent: '近期新增' };
    const masteredTitles: Record<string, string> = { all: '全量熟词', recent: '近期掌握' };
    const customList = notebookTarget.startsWith('custom:') ? availableWordLists.find(l => `custom:${l.id}` === notebookTarget) : undefined;
    const title = activeTab === 'quiz' ? t('单词测试 · {name}', { name: quizRound?.reviewingWrong ? t('本轮错词') : quizPoolName })
      : activeTab === 'library' ? t('官方词库')
      : notebookSubTab === 'wrong' ? (customList?.name ?? t(wrongTitles[notebookTarget] ?? '词本'))
      : t(masteredTitles[notebookTarget] ?? '全量熟词');
    const placeholder = activeTab === 'library' ? t('搜索全部词书（如：高考、四级、雅思）')
      : activeTab === 'notebook' ? (notebookSubTab === 'wrong' ? t('搜索单词或中文解释') : t('搜索熟词或中文解释')) : null;
    const syncText = !user ? null
      : learningSyncState.error || (learningSyncState.busy ? t('正在同步学习记录…') : learningSyncState.pending > 0 ? t('{n} 项学习记录待同步', { n: learningSyncState.pending }) : null);

    return (
      <div className="m-root font-sans">
        <MobileShell
          title={title}
          placeholder={placeholder}
          fab={null}
          status={syncText}
          resetKey={viewKey}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
          menu={
            <MobileMenu
              activeKey={viewKey}
              counts={counts}
              lists={availableWordLists.map(list => ({
                id: list.id, name: list.name, count: list.wordCount ?? list.words.length, builtIn: list.sourceType === 'built_in',
              }))}
              onClose={() => setMenuOpen(false)}
              onOpenView={openView}
              canResumeQuiz={!!quizRound && !quizRound.finished &&
                (quizRound.index > 0 || Object.keys(quizRound.answers).length > 0)}
              onManage={manageView}
              onCreateList={createList}
              isDark={resolved === 'dark'}
              onToggleTheme={toggleTheme}
              speechAccent={speechAccent}
              onToggleSpeechAccent={toggleSpeechAccent}
              user={user}
              onLogin={() => setIsAuthModalOpen(true)}
              onLogout={() => { void handleLogout(); }}
              onImportGuest={importLocal}
              sync={{ text: syncText, busy: learningSyncState.busy, onRetry: () => void refreshLearning.current() }}
              version={appVersion}
            />
          }
        >
          {notice}
          {fallbackNotice}
          {loadingBooks}
          <div className={activeTab === 'library' ? undefined : 'hidden'} aria-hidden={activeTab !== 'library'}>
            <WordLibraryView
              initialBook={initialLibraryBook}
              active={activeTab === 'library'}
              speechAccent={speechAccent}
              onStartQuizWithWords={startQuiz}
              notebooks={availableWordLists}
              canSaveNotebook={listsReady && !listReadFailed}
              onImportBook={handleImportLibraryBook}
              onGoToNotebook={openCustomList}
            />
          </div>

          {activeTab === 'quiz' && quiz}

          {activeTab === 'notebook' && notebookSubTab === 'wrong' && (
            <WrongWordsList
              hideHeader
              externalTarget={notebookTarget}
              externalCommand={notebookCommand}
              onCommandHandled={() => setNotebookCommand(null)}
              onNavigate={target => { setNotebookTarget(target); }}
              wrongWords={wrongWords}
              masteredWordIds={masteredWords.map(word => word.id)}
              customWordLists={availableWordLists}
              onRemoveWrongWord={handleRemoveWrongWord}
              onStartWrongWordsQuiz={(words, bookName) => startQuiz(words, bookName || t('生词本'))}
              onImportWrongWords={handleImportWrongWords}
              onImportToWordList={handleMergeWordsIntoWordList}
              onCreateCustomList={handleCreateEmptyWordList}
              onDeleteCustomList={remainingStatus === 'ready' ? handleDeleteCustomList : undefined}
              speechAccent={speechAccent}
            />
          )}

          {activeTab === 'notebook' && notebookSubTab === 'mastered' && (
            <MasteredWordsList
              hideHeader
              externalTarget={notebookTarget}
              externalCommand={notebookCommand}
              onCommandHandled={() => setNotebookCommand(null)}
              masteredWords={masteredWords}
              onRemoveMasteredWord={handleRemoveMasteredWord}
              onMoveToWrongWords={handleMoveMasteredToWrongWords}
              onStartMasteredWordsQuiz={(words, bookName) => startQuiz(words, bookName || t('熟词本'))}
              onImportMasteredWords={handleImportMasteredWords}
              speechAccent={speechAccent}
            />
          )}
        </MobileShell>

        <AuthModal
          isOpen={isAuthModalOpen}
          initialErrorMessage={authRedirectError}
          onClose={() => { setIsAuthModalOpen(false); clearAuthError(); }}
          onGoogleSignIn={handleGoogleSignIn}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface text-slate-800 dark:text-slate-100 flex flex-col font-sans">

      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        user={user}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onLogout={handleLogout}
        onImportGuest={importLocal}
        speechAccent={speechAccent}
        onToggleSpeechAccent={toggleSpeechAccent}
        isDark={resolved === 'dark'}
        onToggleTheme={toggleTheme}
      />

      <main className="flex-1 py-4 sm:py-8">
        {notice}
        {fallbackNotice}
        {loadingBooks}
        {user && (learningSyncState.pending > 0 || learningSyncState.error || learningSyncState.busy) && (
          <div role="status" className="mx-4 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/80 px-4 py-2 text-sm dark:bg-slate-800/80">
            <span>{learningSyncState.error || (learningSyncState.busy ? t('正在同步学习记录…') : t('{n} 项学习记录待同步', { n: learningSyncState.pending }))}</span>
            <button type="button" disabled={learningSyncState.busy} onClick={() => void refreshLearning.current()}
              className="min-h-10 min-w-10 rounded-xl px-3 text-brand-600 disabled:opacity-50 dark:text-brand-400">{t('重试同步')}</button>
          </div>
        )}
        {/* Keep library mounted so folder navigation survives tab switches */}
        <div className={activeTab === 'library' ? undefined : 'hidden'} aria-hidden={activeTab !== 'library'}>
          <WordLibraryView
            initialBook={initialLibraryBook}
            active={activeTab === 'library'}
            speechAccent={speechAccent}
            onStartQuizWithWords={startQuiz}
            notebooks={availableWordLists}
            canSaveNotebook={listsReady && !listReadFailed}
            onImportBook={handleImportLibraryBook}
            onGoToNotebook={openCustomList}
          />
        </div>

        <AnimatePresence mode="wait">
          {activeTab !== 'library' && (
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            {activeTab === 'quiz' && quiz}

            {activeTab === 'notebook' && (
              <NotebookView
                initialTarget={notebookTarget}
                onNavigate={setNotebookTarget}
                subTab={notebookSubTab}
                onSubTabChange={setNotebookSubTab}
                wrongWords={wrongWords}
                masteredWords={masteredWords}
                customWordLists={availableWordLists}
                onRemoveWrongWord={handleRemoveWrongWord}
                onStartWrongWordsQuiz={(words, bookName) => startQuiz(words, bookName || t('生词本'))}
                onImportWrongWords={handleImportWrongWords}
                onImportToWordList={handleMergeWordsIntoWordList}
                onCreateCustomList={handleCreateEmptyWordList}
                onDeleteCustomList={remainingStatus === 'ready' ? handleDeleteCustomList : undefined}
                onRemoveMasteredWord={handleRemoveMasteredWord}
                onMoveToWrongWords={handleMoveMasteredToWrongWords}
                onStartMasteredWordsQuiz={(words, bookName) => startQuiz(words, bookName || t('熟词本'))}
                onImportMasteredWords={handleImportMasteredWords}
                speechAccent={speechAccent}
              />
            )}

          </motion.div>
          )}
        </AnimatePresence>
      </main>

      <footer className="border-t border-slate-200/80 dark:border-slate-700/80 bg-white/60 dark:bg-slate-900/60 backdrop-blur-sm py-6">
        <div className="page-container text-center">
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
            {t('四选一测验 · 80,470 完整词条 · 949 本内置词书')}
          </p>
        </div>
      </footer>

      {/* Auth Modal */}
      <AuthModal
        isOpen={isAuthModalOpen}
        initialErrorMessage={authRedirectError}
        onClose={() => { setIsAuthModalOpen(false); clearAuthError(); }}
        onGoogleSignIn={handleGoogleSignIn}
      />
    </div>
  );
}
