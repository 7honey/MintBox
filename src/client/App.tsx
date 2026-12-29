import React, { useEffect, useMemo, useState } from 'react';
import {
  Lock,
  Moon,
  RefreshCw,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { ChibiMascot, CuteNavIcon } from './components/CuteIcons';
import {
  api,
  BootstrapResponse,
  DiscoverResponse,
  getApiBaseUrl,
  isIosBrowser,
  isNativeIosApp,
  isStandaloneIosPwa,
  setStoredAccessCode,
} from './api';
import { CATEGORY_LABELS, MediaCard } from './components/MediaCard';
import { CalendarView } from './pages/CalendarView';
import { CatalogView } from './pages/CatalogView';
import { DiscoverView } from './pages/DiscoverView';
import { DownloadsView } from './pages/DownloadsView';
import { FriendsView } from './pages/FriendsView';
import { LibraryView } from './pages/LibraryView';
import { PlayerTarget, PlayerView } from './pages/PlayerView';
import { SourcesView } from './pages/SourcesView';
import { SyncView } from './pages/SyncView';
import {
  AggregatedMediaGroup,
  DownloadTaskItem,
  FavoriteItem,
  MediaCategory,
  UnifiedMediaItem,
  UserProfile,
  VideoSourceRule,
  WatchHistoryItem,
} from '../shared/types';

type NavTab =
  | 'discover'
  | 'catalog'
  | 'calendar'
  | 'library'
  | 'downloads'
  | 'sync'
  | 'friends'
  | 'sources';

const PROFILE_STORAGE_KEY = 'kazetv_active_profile_id';
const THEME_STORAGE_KEY = 'kazetv_theme_v2';

export const App: React.FC = () => {
  // Default to calm, safe, fresh Light-Green & Pure-White theme
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return saved === 'dark';
  });

  const [tab, setTab] = useState<NavTab>('discover');
  const [catalogCategory, setCatalogCategory] = useState<MediaCategory>('all');
  const [playerTarget, setPlayerTarget] = useState<PlayerTarget | null>(null);

  // Bootstrap & Auth State
  const [boot, setBoot] = useState<BootstrapResponse | null>(null);
  const [needAuth, setNeedAuth] = useState(false);
  const [codeInput, setCodeInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [activeDownloadsCount, setActiveDownloadsCount] = useState(0);
  const [dismissIosTip, setDismissIosTip] = useState<boolean>(
    () => localStorage.getItem('kazetv_dismiss_ios_tip') === '1'
  );

  // Core Data State
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>(
    () => localStorage.getItem(PROFILE_STORAGE_KEY) || 'owner'
  );
  const [sources, setSources] = useState<VideoSourceRule[]>([]);
  const [discoverData, setDiscoverData] = useState<DiscoverResponse | null>(
    null
  );
  const [discoverLoading, setDiscoverLoading] = useState(true);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [history, setHistory] = useState<WatchHistoryItem[]>([]);

  // Global Multi-Source Search State
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState<MediaCategory>('all');
  const [searchYearFilter, setSearchYearFilter] = useState<string>('全部');
  const [searchResults, setSearchResults] = useState<AggregatedMediaGroup[]>(
    []
  );
  const [searchMeta, setSearchMeta] = useState<{
    rawCount: number;
    queriedSources: number;
    elapsedMs: number;
  } | null>(null);
  const [searching, setSearching] = useState(false);

  // Theme Sync
  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
      localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem(THEME_STORAGE_KEY, 'light');
    }
  }, [dark]);

  // Android Native Back Gesture / Hardware Back Button Integration
  useEffect(() => {
    window.__kazeHandleBack = () => {
      if (playerTarget) {
        setPlayerTarget(null);
        return true;
      }
      if (activeQuery) {
        setActiveQuery('');
        return true;
      }
      if (tab !== 'discover') {
        setTab('discover');
        return true;
      }
      return false;
    };
    return () => {
      delete window.__kazeHandleBack;
    };
  }, [playerTarget, activeQuery, tab]);

  const loadBootstrapAndHome = async () => {
    try {
      const b = await api.bootstrap();
      setBoot(b);
      setProfiles(b.profiles);
      setActiveDownloadsCount(b.downloadsCount?.active || 0);

      const [srcRes, discRes] = await Promise.all([
        api.getSources(),
        api.discover(),
      ]);
      setNeedAuth(false);
      setSources(srcRes.sources);
      setDiscoverData(discRes);
    } catch (err: any) {
      if (err?.message === 'UNAUTHORIZED_CODE') {
        setNeedAuth(true);
      }
    } finally {
      setDiscoverLoading(false);
    }
  };

  useEffect(() => {
    loadBootstrapAndHome();
  }, []);

  const currentProfile = useMemo<UserProfile>(() => {
    return (
      profiles.find((p) => p.id === activeProfileId) ||
      profiles[0] || {
        id: 'owner',
        name: '站长本人',
        emoji: '🌿',
        avatarColor: '#188850',
        role: 'owner',
        createdAt: '',
      }
    );
  }, [profiles, activeProfileId]);

  const refreshProfileData = (profileId: string) => {
    api
      .getFavorites(profileId)
      .then((r) => setFavorites(r.favorites))
      .catch(() => {});
    api
      .getHistory(profileId)
      .then((r) => setHistory(r.history))
      .catch(() => {});
  };

  useEffect(() => {
    if (!needAuth && currentProfile.id) {
      refreshProfileData(currentProfile.id);
    }
  }, [needAuth, currentProfile.id]);

  const handleUnlockCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      await api.verifyCode(codeInput.trim());
      setStoredAccessCode(codeInput.trim());
      setNeedAuth(false);
      setDiscoverLoading(true);
      await loadBootstrapAndHome();
    } catch (err: any) {
      setAuthError(err?.message || '访问口令错误');
    }
  };

  const executeSearch = async (keyword: string, cat: MediaCategory = 'all') => {
    const q = keyword.trim();
    if (!q) {
      setActiveQuery('');
      return;
    }
    setPlayerTarget(null);
    setActiveQuery(q);
    setSearchInput(q);
    setSearchCategory(cat);
    setSearchYearFilter('全部');
    setSearching(true);
    try {
      const res = await api.search(q, cat);
      setSearchResults(res.groups);
      setSearchMeta({
        rawCount: res.rawCount,
        queriedSources: res.queriedSources,
        elapsedMs: res.elapsedMs,
      });
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleQuickSearchAndPlay = async (
    title: string,
    category: MediaCategory = 'all'
  ) => {
    setPlayerTarget(null);
    setActiveQuery(title);
    setSearchInput(title);
    setSearchCategory('all');
    setSearching(true);
    try {
      const res = await api.search(title, 'all');
      setSearchResults(res.groups);
      setSearchMeta({
        rawCount: res.rawCount,
        queriedSources: res.queriedSources,
        elapsedMs: res.elapsedMs,
      });
      if (res.groups.length > 0) {
        const best =
          res.groups.find((g) => g.category === category) || res.groups[0];
        setActiveQuery('');
        setPlayerTarget({
          sourceId: best.primary.sourceId,
          vodId: best.primary.vodId,
        });
      }
    } finally {
      setSearching(false);
    }
  };

  const handlePlayDirect = (
    sourceId: string,
    vodId: string,
    initialRouteIndex?: number,
    initialEpisodeIndex?: number,
    initialTime?: number,
    joinRoomId?: string
  ) => {
    setActiveQuery('');
    setPlayerTarget({
      sourceId,
      vodId,
      initialRouteIndex,
      initialEpisodeIndex,
      initialTime,
      joinRoomId,
    });
  };

  const handlePlayOfflineTask = (task: DownloadTaskItem) => {
    setActiveQuery('');
    setPlayerTarget({
      sourceId: task.sourceId || 'offline',
      vodId: task.vodId || task.id,
      offlineTask: task,
    });
  };

  const handleToggleFavorite = async (item: UnifiedMediaItem) => {
    const res = await api.toggleFavorite({
      key: item.title,
      profileId: currentProfile.id,
      title: item.title,
      cover: item.cover,
      category: item.category,
      remarks: item.remarks,
      sourceId: item.sourceId,
      sourceName: item.sourceName,
      vodId: item.vodId,
    });
    setFavorites(res.list);
  };

  if (needAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#f4fbf7] dark:bg-[#0c1511]">
        <form
          onSubmit={handleUnlockCode}
          className="w-full max-w-sm p-6 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] shadow-xl space-y-4 text-center"
        >
          <div className="w-20 h-20 mx-auto rounded-3xl bg-brand-50 dark:bg-brand-900/40 p-1.5 border border-brand-200/80 shadow-sm flex items-center justify-center">
            <ChibiMascot variant="avatar" className="w-full h-full" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-800 dark:text-slate-100">
              {boot?.settings.siteName || 'MintBox 薄荷剧场'}
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              朋友专属追剧空间，请输入访问口令进入
            </p>
          </div>
          <input
            type="password"
            required
            value={codeInput}
            onChange={(e) => setCodeInput(e.target.value)}
            placeholder="输入访问口令..."
            className="w-full px-4 py-2.5 rounded-xl text-sm bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 text-center focus:outline-none focus:ring-2 focus:ring-brand-200"
          />
          {authError && <p className="text-xs text-rose-500">{authError}</p>}
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-sm font-semibold shadow-sm"
          >
            进入空间
          </button>
        </form>
      </div>
    );
  }

  const navItems: Array<{
    id: NavTab;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'discover',
      label: '发现首页',
      shortLabel: '发现',
      icon: <CuteNavIcon name="discover" className="w-5 h-5" />,
    },
    {
      id: 'catalog',
      label: '全品片库',
      shortLabel: '片库',
      icon: <CuteNavIcon name="catalog" className="w-5 h-5" />,
    },
    {
      id: 'calendar',
      label: '追番日历',
      shortLabel: '追番',
      icon: <CuteNavIcon name="calendar" className="w-5 h-5" />,
    },
    {
      id: 'library',
      label: '我的追剧',
      shortLabel: '追剧',
      icon: <CuteNavIcon name="library" className="w-5 h-5" />,
    },
    {
      id: 'downloads',
      label: '离线下载',
      shortLabel: '下载',
      icon: <CuteNavIcon name="downloads" className="w-5 h-5" />,
      badge: activeDownloadsCount,
    },
    {
      id: 'sync',
      label: '多端同步',
      shortLabel: '同步',
      icon: <CuteNavIcon name="sync" className="w-5 h-5" />,
    },
    {
      id: 'friends',
      label: '好友空间',
      shortLabel: '好友',
      icon: <CuteNavIcon name="friends" className="w-5 h-5" />,
      badge: discoverData?.activeRooms?.length || 0,
    },
    {
      id: 'sources',
      label: '源与规则',
      shortLabel: '源设置',
      icon: <CuteNavIcon name="sources" className="w-5 h-5" />,
    },
  ];

  const mobilePrimaryTabs: NavTab[] = [
    'discover',
    'catalog',
    'library',
    'downloads',
    'sync',
    'sources',
  ];

  const enabledSourceCount = sources.filter((s) => s.enabled).length;

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#f4fbf7] text-slate-800 dark:bg-[#0c1511] dark:text-slate-100">
      {/* Desktop Left Slim Navigation Sidebar (Fresh Mint-Green & Pure White) */}
      <aside className="hidden md:flex md:w-52 lg:w-56 shrink-0 flex-col justify-between border-r border-[#dcefe4] dark:border-[#1c2e24] bg-white/95 dark:bg-[#101a15]/95 backdrop-blur-md px-3 py-5 sticky top-0 h-screen">
        <div className="space-y-5 overflow-y-auto">
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => {
              setPlayerTarget(null);
              setActiveQuery('');
              setTab('discover');
            }}
            className="flex items-center gap-2.5 px-2.5 text-left"
          >
            <img
              src="./icons/logo-mintbox.png"
              alt="MintBox"
              className="w-9 h-9 rounded-2xl shadow-sm ring-2 ring-brand-100 dark:ring-brand-800/70"
            />
            <div>
              <div className="text-sm font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
                {boot?.settings.siteName || 'MintBox 薄荷剧场'}
              </div>
              <div className="text-[10px] text-brand-600 dark:text-brand-400 font-medium">
                ● {enabledSourceCount} 个直连源就绪
              </div>
            </div>
          </button>

          {/* Navigation Links */}
          <nav className="space-y-1">
            {navItems.map((item) => {
              const active =
                !playerTarget && !activeQuery && tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setPlayerTarget(null);
                    setActiveQuery('');
                    setTab(item.id);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all border ${
                    active
                      ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 dark:border-brand-700/60 font-semibold'
                      : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-brand-50 dark:hover:bg-brand-950/40 hover:text-brand-700 dark:hover:text-brand-300'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                        active
                          ? 'bg-white text-brand-700 dark:bg-brand-800 dark:text-brand-100'
                          : 'bg-brand-100 dark:bg-brand-900/50 text-brand-700 dark:text-brand-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Profile Quick Switcher */}
        <div className="pt-4 border-t border-[#e4f3ea] dark:border-[#1c2e24]">
          <button
            type="button"
            onClick={() => {
              setPlayerTarget(null);
              setActiveQuery('');
              setTab('friends');
            }}
            className="w-full p-2.5 rounded-xl bg-[#f4fbf7] dark:bg-[#16261d] border border-[#dcefe4] dark:border-[#22382c] hover:border-brand-400 flex items-center gap-2.5 text-left transition-colors"
          >
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center text-base shrink-0"
              style={{ backgroundColor: `${currentProfile.avatarColor}20` }}
            >
              {currentProfile.emoji}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold truncate">
                {currentProfile.name}
              </div>
              <div className="text-[10px] text-slate-400">切换朋友档案</div>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Pure-White / Frosted Mint Top Header with iOS Notch Safe Area */}
        <header className="sticky top-0 z-30 pt-safe backdrop-blur-md bg-white/90 dark:bg-[#0f1914]/90 border-b border-[#dcefe4] dark:border-[#1c2e24] px-4 md:px-7 py-3">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-2.5">
            {/* Mobile Logo */}
            <button
              type="button"
              onClick={() => {
                setPlayerTarget(null);
                setActiveQuery('');
                setTab('discover');
              }}
              className="md:hidden flex items-center gap-2 shrink-0"
            >
              <img
                src="./icons/logo-mintbox.png"
                alt="MintBox"
                className="w-8 h-8 rounded-xl shadow-sm ring-1 ring-brand-200"
              />
            </button>

            {/* Multi-Source Global Search Form */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                executeSearch(searchInput, 'all');
              }}
              className="flex-1 max-w-xl relative"
            >
              <Search className="w-4 h-4 text-brand-600/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="搜索电视剧 / 短剧 / 动漫 / 电影..."
                className="w-full pl-10 pr-16 py-2 rounded-xl text-xs md:text-sm bg-[#f6fcf8] dark:bg-[#14221a] border border-[#e0f2e8] dark:border-[#233a2d] focus:bg-white dark:focus:bg-[#17281f] focus:border-brand-300 focus:outline-none focus:ring-2 focus:ring-brand-100 transition-all"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setActiveQuery('');
                  }}
                  className="absolute right-12 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2.5 py-1 rounded-lg bg-brand-100 hover:bg-brand-200/80 text-brand-700 border border-brand-200 text-xs font-semibold transition-colors"
              >
                搜索
              </button>
            </form>

            {/* Right Quick Utilities (including Mobile quick access to 追番表 & 好友) */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPlayerTarget(null);
                  setActiveQuery('');
                  setTab('calendar');
                }}
                className={`md:hidden p-1.5 rounded-xl border transition-colors ${
                  tab === 'calendar' && !playerTarget
                    ? 'bg-brand-100 border-brand-200 text-brand-700'
                    : 'bg-[#f6fcf8] dark:bg-[#14221a] border-[#e0f2e8] dark:border-[#233a2d] text-slate-600 dark:text-brand-300'
                }`}
                title="追番日历"
              >
                <CuteNavIcon name="calendar" className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setPlayerTarget(null);
                  setActiveQuery('');
                  setTab('friends');
                }}
                className={`md:hidden inline-flex items-center gap-1 px-2 py-1.5 rounded-xl border text-xs font-medium ${
                  tab === 'friends' && !playerTarget
                    ? 'bg-brand-100 border-brand-200 text-brand-700'
                    : 'bg-[#f6fcf8] dark:bg-[#14221a] border-[#e0f2e8] dark:border-[#233a2d]'
                }`}
                title="好友空间与一起看"
              >
                <span>{currentProfile.emoji}</span>
              </button>

              <button
                type="button"
                onClick={() => setDark((d) => !d)}
                className="p-2 rounded-xl bg-[#f4fbf7] dark:bg-[#14221a] border border-[#dcefe4] dark:border-[#233a2d] text-slate-600 dark:text-slate-300 hover:text-brand-600 transition-colors"
                title={dark ? '切换浅绿清爽模式' : '切换夜间护眼模式'}
              >
                {dark ? (
                  <Sun className="w-4 h-4" />
                ) : (
                  <Moon className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </header>

        {/* iOS Safari Native Fullscreen Install Banner */}
        {isIosBrowser() &&
          !isNativeIosApp() &&
          !isStandaloneIosPwa() &&
          !dismissIosTip && (
            <div className="mx-4 mt-3 md:mx-7 px-3.5 py-2.5 rounded-2xl bg-brand-100/80 dark:bg-brand-900/40 border border-brand-200 dark:border-brand-700 flex flex-wrap items-center justify-between gap-2 text-xs text-brand-800 dark:text-brand-200">
              <span>
                📱 检测到 iPhone / iPad：点击 Safari 底部「分享 → 添加到主屏幕」，或安装描述文件即可全屏像原生 App 一样追剧！
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`${getApiBaseUrl()}/api/ios/install.mobileconfig`}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-[#111c16] border border-brand-200 text-brand-700 dark:text-brand-200 font-semibold"
                >
                  下载描述文件
                </a>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem('kazetv_dismiss_ios_tip', '1');
                    setDismissIosTip(true);
                  }}
                  className="p-1 text-slate-400 hover:text-slate-600"
                  aria-label="关闭提示"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

        {/* Main Viewport */}
        <main className="flex-1 px-4 md:px-7 py-5 pb-24 md:pb-8 max-w-7xl w-full mx-auto">
          {playerTarget ? (
            <PlayerView
              target={playerTarget}
              currentProfile={currentProfile}
              isFavorited={favorites.some(
                (f) =>
                  f.sourceId === playerTarget.sourceId &&
                  f.vodId === playerTarget.vodId
              )}
              defaultProxyStream={
                boot?.settings.defaultProxyStream ?? false
              }
              savedHistory={history.find(
                (h) =>
                  h.sourceId === playerTarget.sourceId &&
                  h.vodId === playerTarget.vodId
              )}
              onBack={() => setPlayerTarget(null)}
              onToggleFavorite={handleToggleFavorite}
              onHistoryUpdated={() => refreshProfileData(currentProfile.id)}
              onGoDownloads={() => {
                setPlayerTarget(null);
                setTab('downloads');
              }}
            />
          ) : activeQuery ? (
            /* Multi-Source Search Results View */
            <div className="space-y-5 pb-10">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-base md:text-lg font-bold">
                    “{activeQuery}” 的多源聚合检索结果
                  </h1>
                  {searchMeta && !searching && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      并发检索 {searchMeta.queriedSources} 个启用源，合并为{' '}
                      {searchResults.length} 部作品（共 {searchMeta.rawCount}{' '}
                      条源记录，耗时 {searchMeta.elapsedMs} ms）
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setActiveQuery('')}
                  className="px-3 py-1.5 rounded-xl text-xs bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] font-medium"
                >
                  关闭搜索
                </button>
              </div>

              {/* Search Results Category + Auto-Extracted Year Filter Pills */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      'all',
                      'anime',
                      'movie',
                      'tv',
                      'short',
                      'variety',
                    ] as MediaCategory[]
                  ).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => executeSearch(activeQuery, cat)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                        searchCategory === cat
                          ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 font-semibold'
                          : 'bg-white dark:bg-[#111c16] border-[#e0f2e8] dark:border-[#1f3328]'
                      }`}
                    >
                      {CATEGORY_LABELS[cat]}
                    </button>
                  ))}
                </div>

                {!searching && searchResults.length > 0 && (() => {
                  const years = Array.from(
                    new Set(
                      searchResults
                        .map((g) => String(g.year || '').match(/\d{4}/)?.[0])
                        .filter((y): y is string => Boolean(y))
                    )
                  )
                    .sort((a, b) => b.localeCompare(a))
                    .slice(0, 10);
                  if (years.length <= 1) return null;
                  return (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs text-slate-400 mr-1">年份</span>
                      {['全部', ...years].map((yr) => (
                        <button
                          key={yr}
                          type="button"
                          onClick={() => setSearchYearFilter(yr)}
                          className={`px-2.5 py-1 rounded-lg text-xs border transition-colors ${
                            searchYearFilter === yr
                              ? 'bg-brand-100 text-brand-700 border-brand-200 font-semibold'
                              : 'bg-white dark:bg-[#111c16] border-[#e0f2e8] dark:border-[#1f3328] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {yr}
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </div>

              {searching ? (
                <div className="py-16 flex flex-col items-center justify-center text-slate-500">
                  <ChibiMascot variant="search" floating className="w-24 h-24 mb-2" />
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 dark:text-brand-300">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-brand-500" />
                    少女正在并发翻找全部 {enabledSourceCount} 个直连影视源...
                  </span>
                </div>
              ) : (() => {
                const visibleSearchResults =
                  searchYearFilter === '全部'
                    ? searchResults
                    : searchResults.filter((g) =>
                        String(g.year || '').includes(searchYearFilter)
                      );
                if (visibleSearchResults.length === 0) {
                  return (
                    <div className="py-16 flex flex-col items-center justify-center text-center text-slate-400 text-sm space-y-2">
                      <ChibiMascot variant="search" className="w-24 h-24 opacity-90" />
                      <p>未检索到相关影片，可尝试缩短关键词或在「源与规则」中开启更多资源源～</p>
                    </div>
                  );
                }
                return (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                    {visibleSearchResults.map((group) => {
                      const meta = [group.year, group.area, group.remarks]
                        .filter(Boolean)
                        .slice(0, 2)
                        .join(' · ');
                      return (
                        <MediaCard
                          key={group.groupKey}
                          title={group.title}
                          cover={group.cover}
                          remarks={meta || group.remarks}
                          score={group.score}
                          category={group.category}
                          subCategory={group.subCategory}
                          sourceCount={group.sources.length}
                          sourceBadge={group.primary.sourceName}
                          onClick={() =>
                            handlePlayDirect(
                              group.primary.sourceId,
                              group.primary.vodId
                            )
                          }
                        />
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          ) : tab === 'discover' ? (
            <DiscoverView
              data={discoverData}
              loading={discoverLoading}
              announcement={boot?.settings.announcement || ''}
              history={history}
              onPlayDirect={handlePlayDirect}
              onQuickSearchAndPlay={handleQuickSearchAndPlay}
              onNavigateCatalog={(cat) => {
                setCatalogCategory(cat);
                setTab('catalog');
              }}
            />
          ) : tab === 'catalog' ? (
            <CatalogView
              initialCategory={catalogCategory}
              sources={sources}
              onCategoryChange={setCatalogCategory}
              onSelectGroup={(g) =>
                handlePlayDirect(g.primary.sourceId, g.primary.vodId)
              }
            />
          ) : tab === 'calendar' ? (
            <CalendarView onQuickSearchAndPlay={handleQuickSearchAndPlay} />
          ) : tab === 'library' ? (
            <LibraryView
              profile={currentProfile}
              favorites={favorites}
              history={history}
              onPlayDirect={handlePlayDirect}
              onClearHistory={() => {
                api
                  .clearHistory(currentProfile.id)
                  .then(() => setHistory([]));
              }}
            />
          ) : tab === 'downloads' ? (
            <DownloadsView
              onPlayOffline={handlePlayOfflineTask}
              onActiveCountChange={setActiveDownloadsCount}
            />
          ) : tab === 'sync' ? (
            <SyncView
              lanUrls={boot?.lanUrls || []}
              initialWebDav={boot?.settings.webdav}
              onSyncCompleted={() => {
                loadBootstrapAndHome();
                refreshProfileData(currentProfile.id);
              }}
            />
          ) : tab === 'friends' ? (
            <FriendsView
              currentProfile={currentProfile}
              profiles={profiles}
              onSwitchProfile={(p) => {
                setActiveProfileId(p.id);
                localStorage.setItem(PROFILE_STORAGE_KEY, p.id);
              }}
              onProfilesChanged={setProfiles}
              onPlayDirect={handlePlayDirect}
              onQuickSearchAndPlay={handleQuickSearchAndPlay}
            />
          ) : (
            <SourcesView
              sources={sources}
              settings={
                boot?.settings || {
                  siteName: 'MintBox 薄荷剧场',
                  announcement: '',
                  safeFilter: true,
                  blockedKeywords: [],
                  defaultProxyStream: false,
                  requireAccessCode: false,
                }
              }
              onSourcesChanged={setSources}
              onSettingsChanged={(newSettings) => {
                if (boot) setBoot({ ...boot, settings: newSettings });
              }}
              onReloadBootstrap={() => {
                setDiscoverLoading(true);
                loadBootstrapAndHome();
              }}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar with iOS Home Indicator Safe Area */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 pb-safe bg-white/95 dark:bg-[#101a15]/95 backdrop-blur-md border-t border-[#dcefe4] dark:border-[#1c2e24] grid grid-cols-6 py-1.5 px-1">
        {mobilePrimaryTabs.map((id) => {
          const item = navItems.find((n) => n.id === id)!;
          const active = !playerTarget && !activeQuery && tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPlayerTarget(null);
                setActiveQuery('');
                setTab(item.id);
              }}
              className={`relative flex flex-col items-center justify-center py-1 mx-0.5 rounded-xl gap-0.5 text-[10px] font-medium transition-colors ${
                active
                  ? 'bg-brand-100/80 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300 font-semibold'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
              {item.badge && item.badge > 0 ? (
                <span className="absolute top-0.5 right-2 w-2 h-2 rounded-full bg-brand-500" />
              ) : null}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
