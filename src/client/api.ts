import { CatalogFilterOptions } from '../shared/filterUtils';
import {
  AggregatedMediaGroup,
  DanmakuItem,
  DownloadTaskItem,
  FavoriteItem,
  MediaCategory,
  PlatformSettings,
  RecommendationPost,
  RepoRuleEntry,
  StreamProbeCandidate,
  StreamProbeResult,
  SyncMergeStats,
  SyncSnapshot,
  UnifiedMediaItem,
  UserProfile,
  VideoSourceRule,
  WatchHistoryItem,
  WebDavSyncConfig,
} from '../shared/types';
import { hasAndroidNativeBridge, standaloneApi } from './standaloneEngine';

const STORAGE_SERVER_KEY = 'kazetv_remote_server_url';
const STORAGE_ACCESS_CODE_KEY = 'kazetv_access_code';

export function getApiBaseUrl(): string {
  const custom = localStorage.getItem(STORAGE_SERVER_KEY)?.trim() || '';
  return custom.replace(/\/+$/, '');
}

export function isNativeIosApp(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.KazeNative?.getPlatformInfo?.()?.startsWith('ios'))
  );
}

export function isIosBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isStandaloneIosPwa(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (window.navigator as any).standalone ||
      window.matchMedia?.('(display-mode: standalone)').matches
  );
}

export function isStandaloneAndroid(): boolean {
  return hasAndroidNativeBridge() && !getApiBaseUrl();
}

function getNativeSchemeOrigin(): string {
  return isNativeIosApp()
    ? 'kazetv-app://appassets.kazetv.local'
    : 'https://appassets.kazetv.local';
}

export function setApiBaseUrl(url: string): void {
  const clean = url.trim().replace(/\/+$/, '');
  if (clean) {
    localStorage.setItem(STORAGE_SERVER_KEY, clean);
  } else {
    localStorage.removeItem(STORAGE_SERVER_KEY);
  }
}

export function getStoredAccessCode(): string {
  return localStorage.getItem(STORAGE_ACCESS_CODE_KEY) || '';
}

export function setStoredAccessCode(code: string): void {
  if (code) {
    localStorage.setItem(STORAGE_ACCESS_CODE_KEY, code.trim());
  } else {
    localStorage.removeItem(STORAGE_ACCESS_CODE_KEY);
  }
}

export function getWebSocketUrl(): string {
  const base = getApiBaseUrl();
  if (base && /^https?:\/\//i.test(base)) {
    return `${base.replace(/^http/i, 'ws')}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function proxyImageUrl(rawUrl?: string): string {
  if (!rawUrl) return '';
  if (
    rawUrl.startsWith('data:') ||
    rawUrl.startsWith('/api/proxy/image') ||
    rawUrl.includes('/__proxy_image__')
  ) {
    return rawUrl;
  }
  if (isStandaloneAndroid()) {
    return `${getNativeSchemeOrigin()}/__proxy_image__?url=${encodeURIComponent(
      rawUrl
    )}`;
  }
  const base = getApiBaseUrl();
  return `${base}/api/proxy/image?url=${encodeURIComponent(rawUrl)}`;
}

export function proxyStreamUrl(rawUrl: string, referer?: string): string {
  const ref = referer ? `&referer=${encodeURIComponent(referer)}` : '';
  if (isStandaloneAndroid()) {
    return `${getNativeSchemeOrigin()}/__proxy_stream__?url=${encodeURIComponent(
      rawUrl
    )}${ref}`;
  }
  const base = getApiBaseUrl();
  return `${base}/api/proxy/stream?url=${encodeURIComponent(rawUrl)}${ref}`;
}

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const base = getApiBaseUrl();
  const accessCode = getStoredAccessCode();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(accessCode ? { 'x-access-code': accessCode } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };

  const res = await fetch(`${base}${path}`, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    throw new Error('UNAUTHORIZED_CODE');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `请求失败 (${res.status})`);
  }
  return data as T;
}

export interface BootstrapResponse {
  settings: Omit<PlatformSettings, 'accessCode'> & {
    requireAccessCode: boolean;
  };
  profiles: UserProfile[];
  sourcesCount: { total: number; enabled: number };
  downloadsCount?: { total: number; active: number };
  lanUrls?: string[];
  downloadsDir?: string;
  activeRoomsCount: number;
}

export function resolveOfflineUrl(url?: string): string {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return `${getApiBaseUrl()}${url}`;
}

export interface DoubanCardItem {
  id: string;
  title: string;
  rate: string;
  cover: string;
  url: string;
  episodes_info?: string;
  is_new?: boolean;
  category: MediaCategory;
}

export interface DiscoverResponse {
  doubanTv: DoubanCardItem[];
  doubanMovie: DoubanCardItem[];
  doubanAnime: DoubanCardItem[];
  shortDramas: AggregatedMediaGroup[];
  recommendations: RecommendationPost[];
  activeRooms: any[];
}

export interface AnimeCalendarDay {
  dayOfWeek: number;
  date: string;
  isToday: boolean;
  episodes: Array<{
    id: string;
    title: string;
    originalTitle?: string;
    cover: string;
    pubIndex: string;
    pubTime: string;
    score?: string;
    region: '番剧' | '国创';
  }>;
}

export const api = {
  bootstrap: () =>
    isStandaloneAndroid()
      ? standaloneApi.bootstrap()
      : request<BootstrapResponse>('/api/bootstrap'),
  verifyCode: (code: string) =>
    isStandaloneAndroid()
      ? standaloneApi.verifyCode()
      : request<{ ok: boolean }>('/api/auth/verify', {
          method: 'POST',
          body: JSON.stringify({ code }),
        }),
  discover: () =>
    isStandaloneAndroid()
      ? standaloneApi.discover()
      : request<DiscoverResponse>('/api/discover'),
  calendar: () =>
    isStandaloneAndroid()
      ? standaloneApi.calendar()
      : request<{ days: AnimeCalendarDay[] }>('/api/calendar'),
  catalog: (
    category: MediaCategory,
    page = 1,
    sourceId = 'all',
    filters?: Pick<CatalogFilterOptions, 'genre' | 'area' | 'year' | 'sort'>
  ) => {
    if (isStandaloneAndroid()) {
      return standaloneApi.catalog(category, page, sourceId, filters);
    }
    const qs = new URLSearchParams({
      category,
      page: String(page),
      sourceId,
    });
    if (filters?.genre && filters.genre !== '全部')
      qs.set('genre', filters.genre);
    if (filters?.area && filters.area !== '全部') qs.set('area', filters.area);
    if (filters?.year && filters.year !== '全部') qs.set('year', filters.year);
    if (filters?.sort && filters.sort !== 'default')
      qs.set('sort', filters.sort);
    return request<{
      groups: AggregatedMediaGroup[];
      page: number;
      category: MediaCategory;
    }>(`/api/catalog?${qs.toString()}`);
  },
  search: (wd: string, category: MediaCategory = 'all') =>
    isStandaloneAndroid()
      ? standaloneApi.search(wd, category)
      : request<{
          groups: AggregatedMediaGroup[];
          rawCount: number;
          queriedSources: number;
          elapsedMs: number;
        }>(
          `/api/search?wd=${encodeURIComponent(wd)}&category=${encodeURIComponent(
            category
          )}`
        ),
  detail: (sourceId: string, vodId: string) =>
    isStandaloneAndroid()
      ? standaloneApi.detail(sourceId, vodId)
      : request<{
          detail: UnifiedMediaItem;
          alternatives: UnifiedMediaItem[];
        }>(
          `/api/detail?sourceId=${encodeURIComponent(
            sourceId
          )}&vodId=${encodeURIComponent(vodId)}`
        ),
  sniff: (url: string, referer?: string) =>
    isStandaloneAndroid()
      ? standaloneApi.sniff(url, referer)
      : request<{ streamUrl: string; type: 'hls' | 'mp4' | 'iframe' }>(
          `/api/sniff?url=${encodeURIComponent(url)}${
            referer ? `&referer=${encodeURIComponent(referer)}` : ''
          }`
        ),
  probeStreams: (candidates: StreamProbeCandidate[], timeoutMs = 2800) =>
    isStandaloneAndroid()
      ? standaloneApi.probeStreams(candidates, timeoutMs)
      : request<{
          results: StreamProbeResult[];
          fastest: StreamProbeResult | null;
        }>('/api/streams/probe', {
          method: 'POST',
          body: JSON.stringify({ candidates, timeoutMs }),
        }),

  // Sources & Rules
  getSources: () =>
    isStandaloneAndroid()
      ? standaloneApi.getSources()
      : request<{ sources: VideoSourceRule[] }>('/api/sources'),
  createSource: (rule: Partial<VideoSourceRule>) =>
    isStandaloneAndroid()
      ? standaloneApi.createSource(rule)
      : request<{ source: VideoSourceRule; sources: VideoSourceRule[] }>(
          '/api/sources',
          {
            method: 'POST',
            body: JSON.stringify(rule),
          }
        ),
  updateSource: (id: string, patch: Partial<VideoSourceRule>) =>
    isStandaloneAndroid()
      ? standaloneApi.updateSource(id, patch)
      : request<{ source: VideoSourceRule; sources: VideoSourceRule[] }>(
          `/api/sources/${encodeURIComponent(id)}`,
          {
            method: 'PUT',
            body: JSON.stringify(patch),
          }
        ),
  deleteSource: (id: string) =>
    isStandaloneAndroid()
      ? standaloneApi.deleteSource(id)
      : request<{ sources: VideoSourceRule[] }>(
          `/api/sources/${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        ),
  importSources: (content: string) =>
    isStandaloneAndroid()
      ? standaloneApi.importSources(content)
      : request<{ importedCount: number; sources: VideoSourceRule[] }>(
          '/api/sources/import',
          {
            method: 'POST',
            body: JSON.stringify({ content }),
          }
        ),
  getRuleRepoIndex: (repoUrl?: string) =>
    isStandaloneAndroid()
      ? standaloneApi.getRuleRepoIndex(repoUrl)
      : request<{ repoBaseUrl: string; items: RepoRuleEntry[] }>(
          `/api/rules/repo${
            repoUrl ? `?repoUrl=${encodeURIComponent(repoUrl)}` : ''
          }`
        ),
  installRepoRules: (names: string[], repoUrl?: string) =>
    isStandaloneAndroid()
      ? standaloneApi.installRepoRules(names, repoUrl)
      : request<{
          installedCount: number;
          installedNames: string[];
          failedNames: string[];
          sources: VideoSourceRule[];
        }>('/api/rules/repo/install', {
          method: 'POST',
          body: JSON.stringify({ names, repoUrl }),
        }),
  updateAllRepoRules: (repoUrl?: string) =>
    isStandaloneAndroid()
      ? standaloneApi.updateAllRepoRules(repoUrl)
      : request<{
          updatedCount: number;
          totalChecked: number;
          sources: VideoSourceRule[];
        }>('/api/rules/repo/update-all', {
          method: 'POST',
          body: JSON.stringify({ repoUrl }),
        }),
  resetSources: () =>
    isStandaloneAndroid()
      ? standaloneApi.resetSources()
      : request<{ sources: VideoSourceRule[] }>('/api/sources/reset', {
          method: 'POST',
        }),
  testSource: (id: string) =>
    isStandaloneAndroid()
      ? standaloneApi.testSource(id)
      : request<{ id: string; ok: boolean; latencyMs: number; message: string }>(
          `/api/sources/${encodeURIComponent(id)}/test`,
          { method: 'POST' }
        ),
  testAllSources: () =>
    isStandaloneAndroid()
      ? standaloneApi.testAllSources()
      : request<{ results: any[]; sources: VideoSourceRule[] }>(
          '/api/sources/test-all',
          { method: 'POST' }
        ),

  // Profiles
  createProfile: (name: string, emoji: string, avatarColor: string) =>
    isStandaloneAndroid()
      ? standaloneApi.createProfile(name, emoji, avatarColor)
      : request<{ profile: UserProfile; profiles: UserProfile[] }>(
          '/api/profiles',
          {
            method: 'POST',
            body: JSON.stringify({ name, emoji, avatarColor }),
          }
        ),
  deleteProfile: (id: string) =>
    isStandaloneAndroid()
      ? standaloneApi.deleteProfile(id)
      : request<{ profiles: UserProfile[] }>(
          `/api/profiles/${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        ),

  // Favorites & History
  getFavorites: (profileId: string) =>
    isStandaloneAndroid()
      ? standaloneApi.getFavorites(profileId)
      : request<{ favorites: FavoriteItem[] }>(
          `/api/favorites?profileId=${encodeURIComponent(profileId)}`
        ),
  toggleFavorite: (payload: Omit<FavoriteItem, 'addedAt'>) =>
    isStandaloneAndroid()
      ? standaloneApi.toggleFavorite(payload)
      : request<{ favorited: boolean; list: FavoriteItem[] }>(
          '/api/favorites/toggle',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          }
        ),
  getHistory: (profileId: string) =>
    isStandaloneAndroid()
      ? standaloneApi.getHistory(profileId)
      : request<{ history: WatchHistoryItem[] }>(
          `/api/history?profileId=${encodeURIComponent(profileId)}`
        ),
  saveHistory: (payload: Omit<WatchHistoryItem, 'updatedAt'>) =>
    isStandaloneAndroid()
      ? standaloneApi.saveHistory(payload)
      : request<{ item: WatchHistoryItem }>('/api/history', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
  clearHistory: (profileId: string) =>
    isStandaloneAndroid()
      ? standaloneApi.clearHistory(profileId)
      : request<{ ok: boolean }>(
          `/api/history?profileId=${encodeURIComponent(profileId)}`,
          { method: 'DELETE' }
        ),

  // Danmaku
  getDanmaku: (mediaKey: string, episodeIndex: number) =>
    isStandaloneAndroid()
      ? standaloneApi.getDanmaku(mediaKey, episodeIndex)
      : request<{ danmaku: DanmakuItem[] }>(
          `/api/danmaku?mediaKey=${encodeURIComponent(
            mediaKey
          )}&episodeIndex=${episodeIndex}`
        ),
  sendDanmaku: (payload: Omit<DanmakuItem, 'id' | 'createdAt'>) =>
    isStandaloneAndroid()
      ? standaloneApi.sendDanmaku(payload)
      : request<{ item: DanmakuItem }>('/api/danmaku', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

  // Recommendations & Rooms
  getRecommendations: () =>
    isStandaloneAndroid()
      ? standaloneApi.getRecommendations()
      : request<{ recommendations: RecommendationPost[] }>('/api/recommendations'),
  addRecommendation: (
    payload: Omit<RecommendationPost, 'id' | 'likes' | 'createdAt'>
  ) =>
    isStandaloneAndroid()
      ? standaloneApi.addRecommendation(payload)
      : request<{
          post: RecommendationPost;
          recommendations: RecommendationPost[];
        }>('/api/recommendations', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
  likeRecommendation: (id: string, profileId: string) =>
    isStandaloneAndroid()
      ? standaloneApi.likeRecommendation(id, profileId)
      : request<{
          post: RecommendationPost;
          recommendations: RecommendationPost[];
        }>(`/api/recommendations/${encodeURIComponent(id)}/like`, {
          method: 'POST',
          body: JSON.stringify({ profileId }),
        }),
  deleteRecommendation: (id: string) =>
    isStandaloneAndroid()
      ? standaloneApi.deleteRecommendation(id)
      : request<{ recommendations: RecommendationPost[] }>(
          `/api/recommendations/${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        ),

  getRooms: () =>
    isStandaloneAndroid()
      ? standaloneApi.getRooms()
      : request<{ rooms: any[] }>('/api/rooms'),
  createRoom: (payload: any) =>
    isStandaloneAndroid()
      ? standaloneApi.createRoom()
      : request<{ room: any }>('/api/rooms', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

  updateSettings: (patch: Partial<PlatformSettings>) =>
    isStandaloneAndroid()
      ? standaloneApi.updateSettings(patch)
      : request<{ settings: any }>('/api/settings', {
          method: 'PUT',
          body: JSON.stringify(patch),
        }),

  // Multi-Device Sync (Windows <-> Android LAN / WebDAV / Snapshot)
  exportSync: () =>
    isStandaloneAndroid()
      ? standaloneApi.exportSync()
      : request<{ snapshot: SyncSnapshot }>('/api/sync/export'),
  importSync: (
    snapshot: Partial<SyncSnapshot>,
    mode: 'merge' | 'replace' = 'merge'
  ) =>
    isStandaloneAndroid()
      ? standaloneApi.importSync(snapshot, mode)
      : request<{ ok: boolean; stats: SyncMergeStats; snapshot: SyncSnapshot }>(
          '/api/sync/import',
          {
            method: 'POST',
            body: JSON.stringify({ snapshot, mode }),
          }
        ),
  peerSyncWithDevice: (peerUrl: string, accessCode = '') =>
    isStandaloneAndroid()
      ? standaloneApi.peerPullPush(peerUrl, accessCode)
      : request<{ ok: boolean; merged: SyncSnapshot; stats: SyncMergeStats }>(
          '/api/sync/peer-pull-push',
          {
            method: 'POST',
            body: JSON.stringify({ peerUrl, accessCode }),
          }
        ),
  saveWebDavConfig: (cfg: Partial<WebDavSyncConfig>) =>
    isStandaloneAndroid()
      ? standaloneApi.saveWebDavConfig(cfg)
      : request<{ ok: boolean; webdav: WebDavSyncConfig }>(
          '/api/sync/webdav/config',
          {
            method: 'POST',
            body: JSON.stringify(cfg),
          }
        ),
  testWebDav: (cfg: Partial<WebDavSyncConfig>) =>
    isStandaloneAndroid()
      ? standaloneApi.testWebDav(cfg)
      : request<{ ok: boolean; message: string }>('/api/sync/webdav/test', {
          method: 'POST',
          body: JSON.stringify(cfg),
        }),
  syncWebDav: (
    action: 'merge' | 'push' | 'pull',
    cfg: Partial<WebDavSyncConfig> = {}
  ) =>
    isStandaloneAndroid()
      ? standaloneApi.syncWebDav(action, cfg)
      : request<{
          ok: boolean;
          stats: SyncMergeStats;
          webdav: WebDavSyncConfig;
        }>('/api/sync/webdav/sync', {
          method: 'POST',
          body: JSON.stringify({ action, ...cfg }),
        }),

  // Offline Video Downloads
  getDownloads: () =>
    isStandaloneAndroid()
      ? standaloneApi.getDownloads()
      : request<{ downloads: DownloadTaskItem[]; downloadsDir: string }>(
          '/api/downloads'
        ),
  enqueueDownloads: (items: any[]) =>
    isStandaloneAndroid()
      ? standaloneApi.enqueueDownloads(items)
      : request<{ created: DownloadTaskItem[]; downloads: DownloadTaskItem[] }>(
          '/api/downloads',
          {
            method: 'POST',
            body: JSON.stringify({ items }),
          }
        ),
  retryDownload: (id: string) =>
    isStandaloneAndroid()
      ? standaloneApi.retryDownload(id)
      : request<{ downloads: DownloadTaskItem[] }>(
          `/api/downloads/${encodeURIComponent(id)}/retry`,
          { method: 'POST' }
        ),
  deleteDownload: (id: string) =>
    isStandaloneAndroid()
      ? standaloneApi.deleteDownload(id)
      : request<{ downloads: DownloadTaskItem[] }>(
          `/api/downloads/${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        ),
  setDownloadDir: (dir: string) =>
    isStandaloneAndroid()
      ? standaloneApi.setDownloadDir(dir)
      : request<{ ok: boolean; downloadsDir: string }>('/api/downloads/dir', {
          method: 'PUT',
          body: JSON.stringify({ dir }),
        }),
  openOrExportDownload: (taskId?: string) =>
    isStandaloneAndroid()
      ? standaloneApi.openOrExportDownload(taskId)
      : request<{ ok: boolean; path?: string; message?: string }>(
          '/api/downloads/open-folder',
          { method: 'POST' }
        ),
};
