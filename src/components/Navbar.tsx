import React from 'react';
import { BookOpen, Globe, Layers, Notebook, LogIn, LogOut, Volume2, Menu, X, Moon, Sun, User, SlidersHorizontal, AudioLines } from 'lucide-react';
import { ModalDialog } from './ui/ModalDialog';
import { UserProfile, SpeechAccent } from '../types';
import { AppTab } from '../types/navigation';
import { useClickOutside } from '../hooks/useClickOutside';
import { useCompactLayout } from '../hooks/useCompactLayout';
import { useBackHandler } from '../hooks/useBackHandler';
import { StartupSettings, useNotebookPreferences } from './NotebookPreferences';
import { useI18n } from '../i18n';

interface NavbarProps {
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  user: UserProfile | null;
  onOpenAuthModal: () => void;
  onLogout: () => void;
  onImportGuest?: () => void;
  speechAccent: SpeechAccent;
  onToggleSpeechAccent: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

const navItems = [
  { id: 'quiz' as const, label: '单词测试', icon: BookOpen },
  { id: 'library' as const, label: '官方词库', icon: Layers },
  { id: 'notebook' as const, label: '我的词本', icon: Notebook },
];

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  user,
  onOpenAuthModal,
  onLogout,
  onImportGuest,
  speechAccent,
  onToggleSpeechAccent,
  isDark,
  onToggleTheme,
}) => {
  const compactLayout = useCompactLayout();
  const { lang, setLang, t } = useI18n();
  const { rememberLast, toggleRemember } = useNotebookPreferences();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = React.useState<boolean>(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = React.useState<boolean>(false);
  const userMenuRef = React.useRef<HTMLDivElement>(null);
  const avatarButton = React.useRef<HTMLButtonElement>(null);
  const [drawerWidth, setDrawerWidth] = React.useState(() => window.matchMedia('(max-width: 1023px)').matches);
  const [isToolbarVisible, setIsToolbarVisible] = React.useState(false);
  useBackHandler(() => {
    if (isMobileMenuOpen) { setIsMobileMenuOpen(false); return true; }
    if (isUserMenuOpen) { setIsUserMenuOpen(false); return true; }
    return false;
  }, 10);
  React.useEffect(() => {
    const query = window.matchMedia('(max-width: 1023px)');
    const onResize = () => {
      setDrawerWidth(query.matches);
      if (!query.matches) setIsMobileMenuOpen(false);
    };
    query.addEventListener('change', onResize);
    return () => query.removeEventListener('change', onResize);
  }, []);

  React.useLayoutEffect(() => {
    if (!compactLayout) return;
    document.documentElement.dataset.toolbarVisible = String(isToolbarVisible || isMobileMenuOpen);
    return () => { delete document.documentElement.dataset.toolbarVisible; };
  }, [isToolbarVisible, isMobileMenuOpen, activeTab, compactLayout]);

  React.useEffect(() => {
    if (!compactLayout) return;
    setIsToolbarVisible(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [activeTab, compactLayout]);

  React.useEffect(() => {
    if (!compactLayout || !isMobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isMobileMenuOpen, compactLayout]);

  React.useEffect(() => {
    if (!compactLayout || isMobileMenuOpen) return;
    let touchStart: { x: number; y: number } | null = null;
    let gestureHandled = false;
    let revealUntil = 0;
    const isContent = (target: EventTarget | null) => target instanceof Element &&
      !target.closest('[data-app-navbar], [role="dialog"], [role="menu"], input, textarea, select');
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      touchStart = touch && isContent(event.target) ? { x: touch.clientX, y: touch.clientY } : null;
      gestureHandled = false;
      revealUntil = 0;
    };
    const onTouchMove = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch || !touchStart || gestureHandled) return;
      const dy = touch.clientY - touchStart.y;
      if (Math.abs(dy) > 20 && Math.abs(dy) > Math.abs(touch.clientX - touchStart.x)) {
        if (dy < 0) {
          setIsToolbarVisible(false);
          revealUntil = 0;
          gestureHandled = true;
        } else {
          // Show only when a downward content gesture has reached the page top.
          revealUntil = performance.now() + 800;
          if (window.scrollY <= 1) {
            setIsToolbarVisible(true);
            gestureHandled = true;
            revealUntil = 0;
          }
        }
      }
    };
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0 || !isContent(event.target)) return;
      revealUntil = event.deltaY < 0 ? performance.now() + 800 : 0;
      if (event.deltaY > 0) setIsToolbarVisible(false);
      else if (window.scrollY <= 1) { setIsToolbarVisible(true); revealUntil = 0; }
    };
    const onScroll = () => {
      if (revealUntil > performance.now() && window.scrollY <= 1) {
        setIsToolbarVisible(true);
        revealUntil = 0;
        gestureHandled = true;
      }
    };
    const onTouchEnd = () => { touchStart = null; };
    const onFocusQuiz = () => { revealUntil = 0; setIsToolbarVisible(false); };
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('wordmaster:focus-quiz', onFocusQuiz);
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('wordmaster:focus-quiz', onFocusQuiz);
    };
  }, [isMobileMenuOpen, compactLayout]);

  useClickOutside(userMenuRef, () => setIsUserMenuOpen(false), isUserMenuOpen);

  const handleTabClick = (tab: AppTab) => {
    setActiveTab(tab);
    setIsMobileMenuOpen(false);
  };

  const renderNavButton = (item: typeof navItems[number], mobile = false) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;

    const baseClass = mobile
      ? 'w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer'
      : 'flex items-center gap-1.5 px-3 py-2 rounded-lg transition-all cursor-pointer';

    const activeClass = mobile
      ? 'bg-brand-50 dark:bg-brand-900/30 text-brand-600 dark:text-brand-300 border border-brand-200/60 dark:border-brand-800/60 font-semibold shadow-xs'
      : 'bg-white dark:bg-slate-700 text-brand-600 dark:text-brand-300 shadow-sm font-semibold';

    const inactiveClass = mobile
      ? 'text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/80 hover:bg-white dark:hover:bg-slate-800 hover:border-brand-300'
      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-white/60 dark:hover:bg-slate-700/50';

    return (
      <button
        key={item.id}
        onClick={() => handleTabClick(item.id)}
        className={`${baseClass} ${isActive ? activeClass : inactiveClass}`}
      >
        <div className={`flex items-center ${mobile ? 'gap-2.5' : 'gap-1.5'}`}>
          <Icon className={`${mobile ? 'w-4 h-4' : 'w-4 h-4'} ${isActive ? 'text-brand-600 dark:text-brand-400' : 'text-slate-400'}`} />
          <span>{t(item.label)}</span>
        </div>
      </button>
    );
  };

  return (
    <header data-app-navbar
      data-toolbar-visible={!compactLayout || isToolbarVisible || isMobileMenuOpen}
      inert={compactLayout && !isToolbarVisible && !isMobileMenuOpen}
      className="app-navbar-safe-area sticky top-0 z-40 bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl border-b border-slate-200/80 dark:border-slate-700/80">
      <div className="page-container h-14 sm:h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 cursor-pointer group shrink-0" onClick={() => handleTabClick('quiz')}>
          <img src="/logo.svg" alt="WordMaster Logo" className="w-8 h-8 sm:w-9 sm:h-9 object-contain group-hover:scale-105 transition-transform" />
          <span className="font-bold text-sm sm:text-lg tracking-tight text-slate-900 dark:text-slate-100">WordMaster</span>
        </div>

        <nav className="hidden lg:flex items-center gap-0.5 bg-slate-100/70 dark:bg-slate-800/60 p-1 rounded-xl text-sm font-medium">
          {navItems.map((item) => renderNavButton(item))}
        </nav>

        {/* Desktop Controls: All settings, language, theme, and speech are collapsed into Profile Avatar Menu */}
        <div className="hidden lg:flex items-center gap-2">
          <StartupSettings desktop />
          <div className="relative" ref={userMenuRef}>
            <button
              ref={avatarButton}
              type="button"
              onClick={() => setIsUserMenuOpen(prev => !prev)}
              className="flex items-center justify-center p-0.5 rounded-full hover:ring-2 hover:ring-brand-500/50 dark:hover:ring-brand-400/50 focus-ring transition-all cursor-pointer"
              title={user && !user.isGuest ? (user.displayName || user.email || t('用户菜单')) : t('个人中心与设置')}
              aria-label={t('用户菜单')}
              aria-expanded={isUserMenuOpen}
            >
              {user && !user.isGuest && user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'User'}
                  className="w-8 h-8 rounded-full object-cover border border-slate-200/80 dark:border-slate-700 shadow-xs"
                />
              ) : user && !user.isGuest ? (
                <div className="w-8 h-8 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-300 flex items-center justify-center font-bold text-xs border border-brand-200/80 dark:border-brand-700 shadow-xs">
                  {(user.displayName || user.email || 'U')[0].toUpperCase()}
                </div>
              ) : (
                <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center text-xs border border-slate-200/80 dark:border-slate-700 shadow-xs hover:text-brand-600 dark:hover:text-brand-400">
                  <User className="w-4 h-4" />
                </div>
              )}
            </button>

            {isUserMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-white dark:bg-slate-800 shadow-elevated border border-slate-200/80 dark:border-slate-700 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
                {/* 1. Header: User Info / Guest */}
                <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-700/60 flex items-center gap-3">
                  {user && !user.isGuest && user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'User'}
                      className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200/80 dark:border-slate-700"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-brand-100 dark:bg-brand-900/50 text-brand-600 dark:text-brand-300 flex items-center justify-center font-bold text-xs shrink-0 border border-brand-200 dark:border-brand-700">
                      {user && !user.isGuest ? (user.displayName || user.email || 'U')[0].toUpperCase() : <User className="w-4 h-4" />}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {user && !user.isGuest ? (user.displayName || t('用户')) : t('游客模式')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {user && !user.isGuest ? (user.email || '') : t('未登录 (使用本地存储)')}
                    </p>
                  </div>
                </div>

                {/* 2. Collapsed Options: Language, Theme, Accent, Settings, Help */}
                <div className="p-1 space-y-0.5 border-b border-slate-100 dark:border-slate-700/60">
                  {/* Language Row (LinkFlow style 1-Click) */}
                  <button
                    type="button"
                    onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <Globe className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span>{t('界面语言')}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-brand-600 dark:text-brand-400">
                      {lang === 'zh' ? '简体中文' : 'English'}
                    </span>
                  </button>

                  {/* Theme Row */}
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      {isDark ? <Moon className="w-4 h-4 text-slate-500 dark:text-slate-400" /> : <Sun className="w-4 h-4 text-slate-500 dark:text-slate-400" />}
                      <span>{t('外观主题')}</span>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {isDark ? t('深色') : t('浅色')}
                    </span>
                  </button>

                  {/* Speech Accent Row */}
                  <button
                    type="button"
                    onClick={onToggleSpeechAccent}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <Volume2 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span>{t('朗读发音')}</span>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      {speechAccent === 'en-US' ? t('美音') : t('英音')}
                    </span>
                  </button>

                  {/* Remember Last Book Row (保持上次使用词本) */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={rememberLast}
                    onClick={toggleRemember}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <SlidersHorizontal className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span>{t('保持上次使用词本')}</span>
                    </div>
                    <span className="text-[11px] font-semibold text-brand-600 dark:text-brand-400">
                      {rememberLast ? t('开') : t('关')}
                    </span>
                  </button>

                  {/* Speech Voice Settings Dialog Trigger (朗读声音) */}
                  <button
                    type="button"
                    onClick={() => {
                      avatarButton.current?.focus();
                      setIsUserMenuOpen(false);
                      window.dispatchEvent(new CustomEvent('wordmaster:open-voice'));
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <AudioLines className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span>{t('朗读声音')}</span>
                    </div>
                  </button>

                  {/* Help Dialog Trigger (使用说明) */}
                  <button
                    type="button"
                    onClick={() => {
                      avatarButton.current?.focus();
                      setIsUserMenuOpen(false);
                      window.dispatchEvent(new CustomEvent('wordmaster:open-help'));
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700/60 rounded-xl transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5">
                      <BookOpen className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      <span>{t('使用说明')}</span>
                    </div>
                  </button>
                </div>

                {/* 3. Actions: Login / Logout */}
                <div className="p-1">
                  {onImportGuest && (
                    <button type="button" onClick={() => { setIsUserMenuOpen(false); onImportGuest(); }}
                      className="w-full min-h-10 rounded-xl px-3 py-2 text-left text-xs font-semibold text-brand-600 hover:bg-slate-100 dark:text-brand-400 dark:hover:bg-slate-700">
                      {t('将本机游客记录导入当前账号')}
                    </button>
                  )}
                  {user && !user.isGuest ? (
                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-xl transition-colors cursor-pointer"
                    >
                      <LogOut className="w-4 h-4 shrink-0" />
                      <span>{t('退出登录')}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        avatarButton.current?.focus();
                        setIsUserMenuOpen(false);
                        onOpenAuthModal();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-brand-600 dark:text-brand-400 hover:bg-brand-50 dark:hover:bg-brand-900/20 rounded-xl transition-colors cursor-pointer"
                    >
                      <LogIn className="w-4 h-4 shrink-0" />
                      <span>{t('登录 Google 账号')}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Top-Right Hamburger Button */}
        <div className="lg:hidden flex items-center">
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            className="w-9 h-9 rounded-full border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300 shadow-xs hover:border-brand-500 hover:text-brand-600 transition-colors cursor-pointer"
            aria-label={t('打开导航菜单')}
            title={t('打开导航菜单')}
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Mobile Drawer (min(72vw, 248px), Right-Aligned, 72px Header) */}
      {isMobileMenuOpen && drawerWidth && (
        <ModalDialog label={t('导航菜单')} onDismiss={() => setIsMobileMenuOpen(false)} dismissOnBackdrop
          className="navbar-drawer w-[min(72vw,248px)] h-dvh bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 rounded-l-2xl shadow-elevated open:flex flex-col justify-between overflow-hidden">
            {/* Match the main navbar's safe area and button center. */}
            <div className="app-navbar-safe-area border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
            <div className="flex items-center justify-between px-4 h-14 sm:h-16">
              <div className="flex items-center gap-2">
                <img src="/logo.svg" alt="WordMaster Logo" className="w-7 h-7 object-contain rounded-lg" />
                <span className="font-bold text-[17px] tracking-tight text-slate-900 dark:text-slate-100">WordMaster</span>
              </div>
              <button
                type="button"
                aria-label={t('关闭导航菜单')}
                onClick={() => setIsMobileMenuOpen(false)}
                className="w-9 h-9 rounded-full border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-brand-600 hover:border-brand-500 flex items-center justify-center transition-colors cursor-pointer shadow-xs"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            </div>

            {/* Drawer Body (Single-column list of tabs, pinned to top) */}
            <div className="flex-1 overflow-y-auto px-4 py-3 flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 tracking-wider">{t('功能导航')}</span>
                <div className="flex flex-col gap-1.5">
                  {navItems.map((item) => renderNavButton(item, true))}
                </div>
              </div>
            </div>

            {/* Drawer Footer (Unified rows for Theme, Speech, Account) */}
            <div className="px-4 py-3 border-t border-slate-200/80 dark:border-slate-800 flex flex-col gap-2 shrink-0 bg-white dark:bg-slate-900">
              {/* 外观主题 */}
              <button
                type="button"
                onClick={onToggleTheme}
                className="w-full flex items-center justify-between px-3.5 min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 box-border hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
                title={isDark ? t('切换浅色模式') : t('切换深色模式')}
                aria-label={isDark ? t('切换浅色模式') : t('切换深色模式')}
              >
                <div className="flex items-center gap-2.5">
                  {isDark ? <Moon className="w-5 h-5 text-slate-500 dark:text-slate-400" /> : <Sun className="w-5 h-5 text-slate-500 dark:text-slate-400" />}
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t('外观主题')}</span>
                </div>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {isDark ? t('深色') : t('浅色')}
                </span>
              </button>

              {/* 界面语言 */}
              <button
                type="button"
                onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
                className="w-full flex items-center justify-between px-3.5 min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 box-border hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
                title={lang === 'zh' ? 'Switch to English' : '切换为中文'}
                aria-label={lang === 'zh' ? 'Switch to English' : '切换为中文'}
              >
                <div className="flex items-center gap-2.5">
                  <Globe className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t('界面语言')}</span>
                </div>
                <span className="text-xs font-semibold text-brand-600 dark:text-brand-400">
                  {lang === 'zh' ? '简体中文' : 'English'}
                </span>
              </button>

              {/* 朗读发音 */}
              <button
                type="button"
                onClick={onToggleSpeechAccent}
                className="w-full flex items-center justify-between px-3.5 min-h-[46px] rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 box-border hover:bg-slate-100 dark:hover:bg-slate-700/60 transition-colors cursor-pointer"
                title={speechAccent === 'en-US' ? t('当前美音，点击切换英音') : t('当前英音，点击切换美音')}
                aria-label={speechAccent === 'en-US' ? t('当前美音') : t('当前英音')}
              >
                <div className="flex items-center gap-2.5">
                  <Volume2 className="w-5 h-5 text-slate-500 dark:text-slate-400" />
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t('朗读发音')}</span>
                </div>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  {speechAccent === 'en-US' ? t('美音') : t('英音')}
                </span>
              </button>

              {/* 账户与同步 */}
              <div className="flex items-center justify-end gap-2 min-h-[48px] pt-2 border-t border-slate-200/80 dark:border-slate-700/80 min-w-0">
                {user && !user.isGuest ? (
                  <div className="flex items-center gap-2 w-full min-w-0">
                    <div className="relative w-8 h-8 shrink-0 rounded-full overflow-hidden bg-emerald-500 text-white flex items-center justify-center text-xs font-semibold" aria-hidden="true">
                      <span>{(user.displayName || user.email || 'U').slice(0, 1).toUpperCase()}</span>
                      {user.photoURL && <img key={user.photoURL} src={user.photoURL} alt="" referrerPolicy="no-referrer" className="absolute inset-0 w-full h-full object-cover" onError={event => { event.currentTarget.style.display = 'none'; }} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate" title={user.displayName || user.email || t('用户')}>{user.displayName || user.email || t('用户')}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate" title={user.email || ''}>{user.email || ''}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsMobileMenuOpen(false);
                        onLogout();
                      }}
                      title={t('退出登录')}
                      aria-label={t('退出登录')}
                      className="w-10 h-10 min-w-10 min-h-10 shrink-0 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <LogOut className="w-5 h-5" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      onOpenAuthModal();
                    }}
                    className="w-full min-h-[44px] px-4 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full cursor-pointer inline-flex items-center justify-center transition-opacity hover:opacity-95"
                  >
                    {t('登录 Google 账号')}
                  </button>
                )}
              </div>
            </div>
        </ModalDialog>
      )}
    </header>
  );
};
