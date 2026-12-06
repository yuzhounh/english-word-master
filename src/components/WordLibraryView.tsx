import React, { useState, useEffect } from 'react';
import { WordCard } from './ui/WordCard';
import { 
  Folder, BookOpen, Search, Download,
  RefreshCw, ChevronRight, Check, FileSpreadsheet, Layers, Loader2, ListPlus,
  Github, ExternalLink, ListChecks
} from 'lucide-react';import { WordItem, LibraryCategoryNode, SpeechAccent } from '../types';
import { getApiUrl } from '../lib/apiConfig';
import { loadLibraryBook, readLibraryJson } from '../lib/wordLibrary';
import { Pagination } from './Pagination';
import { LibraryTreeSkeleton, WordGridSkeleton } from './ui/Skeleton';
import { PageHeader } from './ui/PageHeader';
import { Button } from './ui/Button';
import { Card } from './ui/Card';
import { speakEnglish } from '../lib/speech';
import { withLibraryWordCounts } from '../lib/libraryMetadata';
import { useChromeActions, useChromeSearch } from './mobile/chrome';
import { useBackHandler } from '../hooks/useBackHandler';
import { useNotebookPreferences } from './NotebookPreferences';

interface WordLibraryViewProps {
  initialBook?: { name: string; path: string } | null;
  onStartQuizWithWords: (words: WordItem[], bookName: string) => void;
  onImportCustomList: (words: WordItem[], listName: string) => void;
  onGoToNotebook?: () => void;
  speechAccent: SpeechAccent;
  /** The view stays mounted while hidden; only the visible one may drive the phone shell. */
  active?: boolean;
}

export const WordLibraryView: React.FC<WordLibraryViewProps> = ({
  onStartQuizWithWords: startQuiz,
  initialBook,
  onImportCustomList,
  onGoToNotebook,
  speechAccent,
  active = true,
}) => {
  const libraryNodeIconClass =
    'p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 group-hover:text-brand-600 dark:group-hover:text-brand-400 shrink-0 transition-colors';
  const libraryNodeIconSmClass =
    'p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 group-hover:text-brand-600 dark:group-hover:text-brand-400 shrink-0 transition-colors';
  const breadcrumbIconClass = 'w-4 h-4 shrink-0';

  const [tree, setTree] = useState<LibraryCategoryNode[]>([]);
  const [loadingTree, setLoadingTree] = useState<boolean>(true);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [treeAttempt, setTreeAttempt] = useState(0);
  const bookRequest = React.useRef<AbortController | null>(null);
  const initialBookOpened = React.useRef(false);
  useEffect(() => () => {
    bookRequest.current?.abort();
    initialBookOpened.current = false;
  }, []);

  // Path navigation stack
  const [navPath, setNavPath] = useState<LibraryCategoryNode[]>([]);
  
  // Search query for global book search
  const [globalSearch, setGlobalSearch] = useState<string>('');

  // Selected book state
  const [selectedBook, setSelectedBook] = useState<{ name: string; path: string } | null>(null);
  const { recordVisit } = useNotebookPreferences();
  const onStartQuizWithWords = (words: WordItem[], name: string) => {
    if (selectedBook) recordVisit({ key: `library:${selectedBook.path}`, name: selectedBook.name, mode: 'quiz' });
    startQuiz(words, name);
  };
  useEffect(() => {
    if (active && selectedBook) recordVisit({ key: `library:${selectedBook.path}`, name: selectedBook.name, mode: 'browse' });
  }, [active, selectedBook, recordVisit]);
  useEffect(() => {
    if (!initialBook || !active || initialBookOpened.current) return;
    initialBookOpened.current = true;
    void handleSelectBook(initialBook);
  }, [initialBook, active]);
  const [bookWords, setBookWords] = useState<WordItem[]>([]);
  const [loadingBook, setLoadingBook] = useState<boolean>(false);
  const [bookError, setBookError] = useState<string | null>(null);
  const [bookSearch, setBookSearch] = useState<string>('');
  const [importSuccess, setImportSuccess] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(30);

  // Phone layout: the shell owns the title bar, search box and floating button.
  const chrome = useChromeActions();
  const chromeSearch = useChromeSearch();
  const mobile = !!chrome;
  const shell = active ? chrome : null;
  const globalQuery = mobile ? (selectedBook ? '' : chromeSearch) : globalSearch;
  const bookQuery = mobile ? chromeSearch : bookSearch;
  const goUp = () => {
    if (selectedBook) { bookRequest.current?.abort(); setSelectedBook(null); setImportSuccess(false); }
    else setNavPath(path => path.slice(0, -1));
    chrome?.setSearch('');
  };
  const canGoUp = !!selectedBook || navPath.length > 0;
  const goUpRef = React.useRef(goUp);
  goUpRef.current = goUp;
  useBackHandler(() => {
    if (!mobile || !active || !canGoUp) return false;
    goUpRef.current();
    return true;
  }, 5);
  useEffect(() => {
    if (!shell) return;
    shell.setTitle(selectedBook?.name ?? navPath[navPath.length - 1]?.name ?? null);
    shell.setBack(canGoUp ? () => goUpRef.current() : null);
    shell.setPlaceholder(selectedBook ? '在当前词书中搜索单词或释义' : null);
    return () => { shell.setTitle(null); shell.setBack(null); shell.setPlaceholder(null); };
  }, [shell, selectedBook, navPath, canGoUp]);
  useEffect(() => {
    if (!shell) return;
    shell.setStatus(importSuccess && selectedBook ? `已加入词本《${selectedBook.name}》` : null);
    return () => shell.setStatus(null);
  }, [shell, importSuccess, selectedBook]);
  useEffect(() => {
    if (!shell) return;
    if (!selectedBook) { shell.setFab(null); return; }
    shell.setFab({
      purpose: 'quiz', icon: ListChecks, label: '测试当前词本', disabled: loadingBook || bookWords.length === 0,
      onClick: () => { if (!loadingBook && bookWords.length > 0) onStartQuizWithWords(bookWords, selectedBook.name); },
    });
    return () => shell.setFab(null);
  }, [shell, selectedBook, loadingBook, bookWords]);

  const importBookToList = (words: WordItem[]) => {
    if (!selectedBook || words.length === 0) return;
    onImportCustomList(words, selectedBook.name);
    setImportSuccess(true);
  };

  useEffect(() => {
    if (!active || tree.length > 0) return;
    const request = new AbortController();
    let current = true;
    const timeout = window.setTimeout(() => request.abort(), 8000);
    setLoadingTree(true);
    setTreeError(null);
    void (async () => {
      try {
        const response = await fetch(getApiUrl('/api/wordlibrary/tree'), { signal: request.signal });
        const data = await readLibraryJson<{ success?: boolean; tree?: LibraryCategoryNode[]; format?: string }>(response);
        if (!data.success || !Array.isArray(data.tree)) throw new Error('无法加载词库目录。');
        if (current) setTree(withLibraryWordCounts(data.tree, data.format === 'enriched'));
      } catch {
        if (current) setTreeError('暂时无法访问官方词库，请稍后重试。');
      } finally {
        window.clearTimeout(timeout);
        if (current) setLoadingTree(false);
      }
    })();
    return () => { current = false; window.clearTimeout(timeout); request.abort(); };
  }, [active, treeAttempt]);

  // Load specific book content
  const findFolderPathToBook = (
    nodes: LibraryCategoryNode[],
    bookPath: string,
    acc: LibraryCategoryNode[] = [],
  ): LibraryCategoryNode[] | null => {
    for (const node of nodes) {
      if (node.type === 'book' && node.path === bookPath) return acc;
      if (node.type === 'folder' && node.children) {
        const found = findFolderPathToBook(node.children, bookPath, [...acc, node]);
        if (found) return found;
      }
    }
    return null;
  };

  const navigateToRoot = () => {
    bookRequest.current?.abort();
    setNavPath([]);
    setSelectedBook(null);
    setGlobalSearch('');
  };

  const navigateToFolder = (index: number) => {
    bookRequest.current?.abort();
    setNavPath(navPath.slice(0, index + 1));
    setSelectedBook(null);
  };

  const handleSelectBook = async (book: { name: string; path: string }) => {
    bookRequest.current?.abort();
    const request = new AbortController();
    bookRequest.current = request;
    setGlobalSearch('');
    chrome?.setSearch('');
    const folderPath = findFolderPathToBook(tree, book.path);
    if (folderPath) setNavPath(folderPath);

    setSelectedBook(book);
    setBookWords([]);
    setLoadingBook(true);
    setBookError(null);
    setBookSearch('');
    setImportSuccess(false);
    setCurrentPage(1);

    try {
      const words = await loadLibraryBook(book.path, request.signal);
      if (!request.signal.aborted) setBookWords(words);
    } catch (error) {
      if (!request.signal.aborted) setBookError(error instanceof Error ? error.message : '无法加载词书。');
    } finally {
      if (!request.signal.aborted) setLoadingBook(false);
    }
  };

  // Pronounce with Android native TTS in the APK and browser TTS on the web.
  const [speakingWord, setSpeakingWord] = useState<string | null>(null);

  const speakWord = (word: string, exampleSentence?: string) => {
    void speakEnglish([word, exampleSentence], {
      language: speechAccent,
      delayMs: 80,
      onTextStart: () => setSpeakingWord(word),
      onEnd: () => setSpeakingWord(null),
      onError: () => setSpeakingWord(null),
    });
  };

  // Flatten all books in tree for global search
  const getAllBooks = (nodes: LibraryCategoryNode[]): { name: string; path: string; category: string; wordCount?: number }[] => {
    let result: { name: string; path: string; category: string; wordCount?: number }[] = [];
    nodes.forEach(node => {
      if (node.type === 'book') {
        result.push({ name: node.name, path: node.path, category: node.path.split('/')[0] || '', wordCount: node.wordCount });
      } else if (node.children) {
        result = result.concat(getAllBooks(node.children));
      }
    });
    return result;
  };

  const allBooks = getAllBooks(tree);
  const filteredGlobalBooks = globalQuery.trim()
    ? allBooks.filter(b => b.name.toLowerCase().includes(globalQuery.toLowerCase().trim()) || b.path.toLowerCase().includes(globalQuery.toLowerCase().trim()))
    : [];

  // Get current active folder nodes
  const currentNodes = navPath.length > 0 ? (navPath[navPath.length - 1].children || []) : tree;

  // Filtered words inside open book
  const filteredBookWords = bookWords.filter(w =>
    w.word.toLowerCase().includes(bookQuery.toLowerCase().trim()) ||
    w.chinese.toLowerCase().includes(bookQuery.toLowerCase().trim())
  );

  const isAllBook = pageSize <= 0 || pageSize >= filteredBookWords.length;
  const pageStartIndex = isAllBook ? 0 : (currentPage - 1) * pageSize;
  const paginatedBookWords = isAllBook ? filteredBookWords : filteredBookWords.slice(pageStartIndex, pageStartIndex + pageSize);

  return (
    <div className="page-container space-y-6">

      {!mobile && <PageHeader
        badge="80,470 完整词条 · 949 本权威词书"
        badgeIcon={Layers}
        title="官方权威词库 (Word Library)"
        description="内置全国各大教材同步词汇、高考、四六级、考研英语、雅思托福及专业词汇词书。支持分类多级检索、词书在线预览、一键专项背诵与自定义导入。"
        stats={
          <div className="flex flex-col items-stretch gap-3 shrink-0">
            <div className="surface-stat rounded-xl p-4 text-center shrink-0 min-w-[140px]">
              <FileSpreadsheet className="w-6 h-6 text-brand-600 dark:text-brand-400 mx-auto mb-1" />
              <div className="text-xl font-bold text-primary">{allBooks.length}</div>
              <div className="text-xs text-muted">内置分级词书</div>
            </div>
            <a
              href="https://github.com/yuzhounh/english-word-enriched"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl surface-muted hover:bg-brand-50 dark:hover:bg-brand-900/30 border border-slate-200 dark:border-slate-600 text-secondary hover:text-brand-700 dark:hover:text-brand-300 text-xs font-medium transition-colors"
              title="前往 GitHub 查看词库开源来源"
            >
              <Github className="w-3.5 h-3.5" />
              <span className="library-source-label">数据来源：yuzhounh/english-word-enriched</span>
              <span className="library-source-label-compact hidden">词库来源</span>
              <ExternalLink className="w-3 h-3 opacity-60" />
            </a>
          </div>
        }
      />}

      {/* Breadcrumbs — folders + open book name */}
      {!mobile && !globalSearch.trim() && (
        <div data-library-breadcrumbs className="flex flex-col items-start gap-y-2 text-sm font-medium text-secondary pb-1">
          <button
            onClick={navigateToRoot}
            className={`text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 flex items-center gap-1.5 transition-colors ${navPath.length === 0 && !selectedBook ? 'text-brand-600 dark:text-brand-400 font-bold' : ''}`}
          >
            <span aria-hidden="true" className="inline-flex items-center justify-center shrink-0 leading-none"><Folder className={breadcrumbIconClass} /></span>
            <span>根目录</span>
          </button>
          {navPath.map((node, index) => (
            <span
              key={node.path}
              className="flex w-full max-w-full min-w-0 items-center gap-2.5"
              style={{ paddingLeft: `${Math.min((index + 1) * 1.25, 5)}rem` }}
            >
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              <button
                onClick={() => navigateToFolder(index)}
                className={`min-w-0 text-left text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-400 flex items-center gap-1.5 transition-colors ${!selectedBook && index === navPath.length - 1 ? 'text-brand-600 dark:text-brand-400 font-bold' : ''}`}
              >
                <span aria-hidden="true" className="inline-flex items-center justify-center shrink-0 leading-none"><Folder className={breadcrumbIconClass} /></span>
                <span className="min-w-0 break-words leading-snug">{node.name}</span>
              </button>
            </span>
          ))}
          {selectedBook && (
            <span
              className="flex w-full max-w-full min-w-0 items-center gap-2.5"
              style={{ paddingLeft: `${Math.min((navPath.length + 1) * 1.25, 5)}rem` }}
            >
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              <span className="min-w-0 text-brand-600 dark:text-brand-400 font-bold flex items-center gap-1.5">
                <BookOpen className={breadcrumbIconClass} aria-hidden="true" />
                <span className="min-w-0 break-words leading-snug">{selectedBook.name}</span>
              </span>
            </span>
          )}
        </div>
      )}

      {!selectedBook ? (
        <div className="space-y-6">
          
          {/* Global Search Bar */}
          {!mobile && <div className="library-global-search surface-card rounded-2xl p-4 shadow-xs flex items-center gap-3">
            <Search className="w-5 h-5 text-slate-400 shrink-0" />
            <input 
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="搜索全部 949 本词书（如：人教版、高考、考研英语一、雅思核心、四级...）"
              className="w-full bg-transparent text-sm text-primary placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
            />
            {globalSearch && (
              <button 
                onClick={() => setGlobalSearch('')}
                className="text-xs text-muted hover:text-primary px-2 py-1 rounded-md surface-muted"
              >
                清除
              </button>
            )}
          </div>}

          {/* Directory Loading / Error States */}
          {loadingTree && <LibraryTreeSkeleton />}

          {treeError && (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm text-red-600 font-medium">{treeError}</p>
              <button 
                type="button"
                onClick={() => setTreeAttempt(attempt => attempt + 1)}
                className="px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-bold hover:bg-red-700 transition-colors shadow-xs"
              >
                重试加载
              </button>
            </div>
          )}

          {/* Display Global Search Results */}
          {!loadingTree && globalQuery.trim() !== '' && (
                <div className="space-y-4">
              <div className="text-xs font-semibold text-slate-500">
                找到 {filteredGlobalBooks.length} 本相关词书
              </div>

              {filteredGlobalBooks.length === 0 ? (
                <div className="surface-card rounded-2xl p-8 text-center text-slate-400 text-sm">
                  未找到包含 "{globalQuery}" 的词书
                </div>
              ) : (
                <div className="library-books-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredGlobalBooks.map((book) => (
                    <button
                      type="button"
                      key={book.path}
                      onClick={() => handleSelectBook(book)}
                      className="surface-card rounded-2xl p-4 shadow-xs hover:border-brand-400 hover:shadow-md transition-all cursor-pointer group flex items-start gap-3 text-left min-w-0"
                    >
                      <div className={libraryNodeIconSmClass}>
                        <BookOpen className="w-5 h-5" />
                      </div>
                      <div className="library-node-copy min-w-0 flex-1">
                        <div className="library-node-title font-bold text-primary text-sm truncate group-hover:text-brand-600 dark:group-hover:text-brand-300 transition-colors">
                          {book.name}
                        </div>
                        <div className="library-node-count text-xs text-slate-400 mt-0.5">
                          {book.wordCount === undefined ? '词数未知' : `${book.wordCount} 词`}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Normal Folder Grid View */}
          {!loadingTree && !globalQuery.trim() && (
            <div className="library-books-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {currentNodes.map((node) => {
                if (node.type === 'folder') {
                  return (
                    <button
                      type="button"
                      key={node.path}
                      onClick={() => setNavPath([...navPath, node])}
                      className="surface-card rounded-2xl p-5 shadow-xs hover:border-brand-400 hover:shadow-md transition-all cursor-pointer group flex items-center justify-between text-left min-w-0"
                    >
                      <div className="library-node-heading flex items-center gap-3 min-w-0">
                        <div className={libraryNodeIconClass}>
                          <Folder className="w-5 h-5" />
                        </div>
                        <div className="library-node-copy min-w-0">
                          <div className="library-node-title font-bold text-primary text-sm truncate group-hover:text-brand-600 dark:group-hover:text-brand-300 transition-colors">
                            {node.name}
                          </div>
                          <div className="library-node-count text-xs text-slate-400 mt-0.5">
                            {node.bookCount} 本
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-brand-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                    </button>
                  );
                } else {
                  return (
                    <button
                      type="button"
                      key={node.path}
                      onClick={() => handleSelectBook({ name: node.name, path: node.path })}
                      className="surface-card rounded-2xl p-5 shadow-xs hover:border-brand-400 hover:shadow-md transition-all cursor-pointer group flex items-center justify-between text-left min-w-0"
                    >
                      <div className="library-node-heading flex items-center gap-3 min-w-0">
                        <div className={libraryNodeIconClass}>
                          <BookOpen className="w-5 h-5" />
                        </div>
                        <div className="library-node-copy min-w-0">
                          <div className="library-node-title font-bold text-primary text-sm truncate group-hover:text-brand-600 dark:group-hover:text-brand-300 transition-colors">
                            {node.name}
                          </div>
                          <div className="library-node-count text-xs text-slate-400 mt-0.5">
                            {node.wordCount === undefined ? '词数未知' : `${node.wordCount} 词`}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-5 h-5 text-slate-300 group-hover:text-brand-600 group-hover:translate-x-0.5 transition-all shrink-0" />
                    </button>
                  );
                }
              })}
            </div>
          )}

          {mobile && !loadingTree && !globalQuery.trim() && (
            <a className="m-source-link" href="https://github.com/yuzhounh/english-word-enriched" target="_blank" rel="noopener noreferrer">
              词库来源：yuzhounh/english-word-enriched
            </a>
          )}

        </div>
      ) : (
        /* Detailed Book View */
        <div className="space-y-6">

          {/* Search + actions toolbar */}
          {mobile ? (
            <div className="m-book-bar">
              <span>共 {bookWords.length} 词{bookQuery ? ` · 筛选 ${filteredBookWords.length}` : ''}</span>
              <button type="button" disabled={loadingBook || bookWords.length === 0}
                onClick={() => importBookToList(bookWords)}>
                <ListPlus width={18} height={18} strokeWidth={1.8} aria-hidden />
                <span>加入词本</span>
              </button>
            </div>
          ) : (
          <div className="library-book-toolbar surface-card rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bookSearch}
                onChange={(e) => {
                  setBookSearch(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="在当前词书中搜索单词或释义..."
                disabled={loadingBook}
                className="w-full pl-10 pr-4 py-2.5 text-xs surface-input rounded-xl focus:outline-none focus:border-brand-400 disabled:opacity-50"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="text-xs text-slate-500 font-medium px-1">
                共 {bookWords.length} 词{bookSearch ? ` · 筛选 ${filteredBookWords.length}` : ''}
              </span>

              <button
                onClick={() => {
                  if (bookWords.length > 0) {
                    onStartQuizWithWords(bookWords, selectedBook.name);
                  }
                }}
                disabled={loadingBook || bookWords.length === 0}
                className="flex items-center gap-2 px-4 py-2 surface-muted border border-slate-200 dark:border-slate-600 text-secondary rounded-xl text-xs font-bold hover:opacity-95 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
              >
                <ListChecks className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span>开始测试</span>
              </button>

              <button
                onClick={() => importBookToList(bookWords)}
                disabled={loadingBook || bookWords.length === 0}
                className="flex items-center gap-2 px-4 py-2 gradient-brand text-white rounded-xl text-xs font-bold hover:opacity-95 active:scale-95 transition-all cursor-pointer disabled:opacity-50"
                title="将词书加入我的词本列表"
              >
                <ListPlus className="w-4 h-4" />
                <span>加入词本</span>
              </button>
            </div>
          </div>
          )}

          {/* Import Success Banner */}
          {!mobile && importSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-500 text-white rounded-xl">
                  <Check className="w-5 h-5" />
                </div>
                <div>
                  <div className="font-bold text-emerald-900 text-sm">
                    已加入词本《{selectedBook.name}》（{bookWords.length} 个单词）
                  </div>
                  <div className="text-xs text-emerald-700 mt-0.5">
                    可在【生词本】的词本列表中查看和测试；测试中答错的单词会自动加入生词本。
                  </div>
                </div>
              </div>
              {onGoToNotebook && (
                <button
                  onClick={onGoToNotebook}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition-all shadow-xs cursor-pointer shrink-0"
                >
                  前往生词本查看词表 →
                </button>
              )}
            </div>
          )}

          {/* Book Content Loading / Error / Table */}
          {loadingBook ? (
            <WordGridSkeleton count={4} />
          ) : bookError ? (
            <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-center space-y-3">
              <p className="text-sm text-red-600 font-medium">{bookError}</p>
              <button 
                onClick={() => handleSelectBook(selectedBook)}
                className="px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-bold hover:bg-red-700 transition-colors shadow-xs"
              >
                重试加载词书
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {paginatedBookWords.map((item, idx) => (
                  <WordCard
                    key={`${item.word}-${idx}`}
                    word={item.word}
                    phonetic={item.phonetic}
                    phoneticUs={item.phoneticUs}
                    phoneticUk={item.phoneticUk}
                    speechAccent={speechAccent}
                    chinese={item.chinese}
                    exampleSentence={item.exampleSentence}
                    exampleSentenceCn={item.exampleSentenceCn}
                    isSpeaking={speakingWord === item.word}
                    onSpeak={() => speakWord(item.word, item.exampleSentence)}
                    onClick={() => speakWord(item.word, item.exampleSentence)}
                    indexLabel={pageStartIndex + idx + 1}
                  />
                ))}
              </div>

              {/* Bottom Pagination */}
              <Pagination
                currentPage={currentPage}
                pageSize={pageSize}
                totalItems={filteredBookWords.length}
                onPageChange={(p) => {
                  setCurrentPage(p);
                  window.scrollTo({ top: 300, behavior: 'smooth' });
                }}
                onPageSizeChange={(sz) => {
                  setPageSize(sz);
                  setCurrentPage(1);
                }}
              />

            </div>
          )}

        </div>
      )}

      {/* End of content */}

    </div>
  );
};
