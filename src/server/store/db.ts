import fs from 'fs';
import path from 'path';
import { mergeSyncSnapshots } from '../../shared/syncMerge';
import {
  DanmakuItem,
  DownloadTaskItem,
  FavoriteItem,
  PlatformSettings,
  RecommendationPost,
  SyncMergeStats,
  SyncSnapshot,
  UserProfile,
  VideoSourceRule,
  WatchHistoryItem,
  WebDavSyncConfig,
} from '../../shared/types';
import { DEFAULT_PROFILES, DEFAULT_SETTINGS, DEFAULT_SOURCES } from './defaults';

export interface DatabaseSchema {
  settings: PlatformSettings;
  sources: VideoSourceRule[];
  profiles: UserProfile[];
  favorites: FavoriteItem[];
  history: WatchHistoryItem[];
  danmaku: DanmakuItem[];
  recommendations: RecommendationPost[];
  downloads: DownloadTaskItem[];
}

export class LocalStore {
  private dataDir: string;
  private filePath: string;
  private data: DatabaseSchema;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(dataDir?: string) {
    const resolvedDir =
      dataDir ||
      process.env.KAZETV_DATA_DIR ||
      path.join(process.cwd(), 'data');

    if (!fs.existsSync(resolvedDir)) {
      fs.mkdirSync(resolvedDir, { recursive: true });
    }

    this.dataDir = resolvedDir;
    this.filePath = path.join(resolvedDir, 'kazetv-db.json');
    this.data = this.load();
  }

  public getDataDir(): string {
    return this.dataDir;
  }

  private load(): DatabaseSchema {
    const initial: DatabaseSchema = {
      settings: {
        ...DEFAULT_SETTINGS,
        webdav: { ...DEFAULT_SETTINGS.webdav! },
      },
      sources: DEFAULT_SOURCES.map((s) => ({ ...s })),
      profiles: DEFAULT_PROFILES.map((p) => ({ ...p })),
      favorites: [],
      history: [],
      danmaku: [
        {
          id: 'welcome-dm-1',
          mediaKey: '__global_welcome__',
          episodeIndex: 0,
          timeSec: 2,
          text: 'MintBox 薄荷剧场弹幕系统已就绪，和朋友一起发弹幕吧！🌿',
          color: '#34d399',
          mode: 'scroll',
          authorName: 'MintBox',
          createdAt: new Date().toISOString(),
        },
      ],
      recommendations: [],
      downloads: [],
    };

    if (!fs.existsSync(this.filePath)) {
      this.writeNow(initial);
      return initial;
    }

    try {
      const raw = fs.readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
      const downloads = Array.isArray(parsed.downloads)
        ? parsed.downloads.map((d) =>
            d.status === 'downloading' || d.status === 'queued'
              ? {
                  ...d,
                  status: 'failed' as const,
                  error: '上次退出时下载未完成，点击重试即可继续下载',
                }
              : d
          )
        : [];

      let mergedSources: VideoSourceRule[] =
        Array.isArray(parsed.sources) && parsed.sources.length > 0
          ? parsed.sources.map((s) =>
              s.id === 'kazumi-template-demo'
                ? {
                    ...s,
                    id: 'xpath-template-demo',
                    name: '自定义 XPath 网页解析规则示例',
                    note: '标准 XPath 网页解析规则结构示例，支持粘贴自定义 JSON 规则导入',
                  }
                : s
            )
          : initial.sources;

      // Auto-upgrade: append any newly introduced verified domestic default sources
      const existingIds = new Set(mergedSources.map((s) => s.id));
      let addedNew = false;
      for (const defSrc of initial.sources) {
        if (!existingIds.has(defSrc.id)) {
          mergedSources.push({ ...defSrc });
          existingIds.add(defSrc.id);
          addedNew = true;
        }
      }

      const mergedSiteName =
        !parsed.settings?.siteName ||
        parsed.settings.siteName === 'KazeTV 风影' ||
        parsed.settings.siteName === 'KazeTV'
          ? initial.settings.siteName
          : parsed.settings.siteName;
      if (mergedSiteName !== parsed.settings?.siteName) addedNew = true;

      const loaded: DatabaseSchema = {
        settings: {
          ...initial.settings,
          ...(parsed.settings || {}),
          siteName: mergedSiteName,
          webdav: {
            ...initial.settings.webdav!,
            ...(parsed.settings?.webdav || {}),
          },
        },
        sources: mergedSources,
        profiles:
          Array.isArray(parsed.profiles) && parsed.profiles.length > 0
            ? parsed.profiles
            : initial.profiles,
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
        history: Array.isArray(parsed.history) ? parsed.history : [],
        danmaku: Array.isArray(parsed.danmaku) ? parsed.danmaku : initial.danmaku,
        recommendations: Array.isArray(parsed.recommendations)
          ? parsed.recommendations
          : [],
        downloads,
      };
      if (addedNew) {
        this.writeNow(loaded);
      }
      return loaded;
    } catch (err) {
      console.error('[LocalStore] Failed to parse DB, falling back to defaults:', err);
      return initial;
    }
  }

  private writeNow(payload: DatabaseSchema): void {
    try {
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.error('[LocalStore] Write error:', err);
    }
  }

  public scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.writeNow(this.data);
    }, 250);
  }

  public flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.writeNow(this.data);
  }

  public getState(): DatabaseSchema {
    return this.data;
  }

  // Settings & WebDAV config
  public getSettings(): PlatformSettings {
    return this.data.settings;
  }

  public updateSettings(patch: Partial<PlatformSettings>): PlatformSettings {
    const nextWebdav: WebDavSyncConfig = {
      ...(this.data.settings.webdav || DEFAULT_SETTINGS.webdav!),
      ...(patch.webdav || {}),
    };
    if (patch.webdav && patch.webdav.password === undefined) {
      nextWebdav.password = this.data.settings.webdav?.password || '';
    }
    this.data.settings = {
      ...this.data.settings,
      ...patch,
      webdav: nextWebdav,
    };
    this.scheduleSave();
    return this.data.settings;
  }

  // ==================== Multi-Device Sync Snapshot & Smart Merge ====================
  public exportSyncSnapshot(deviceLabel = 'MintBox-Desktop'): SyncSnapshot {
    return {
      version: '1.1.0',
      exportedAt: new Date().toISOString(),
      deviceLabel,
      profiles: this.data.profiles,
      favorites: this.data.favorites,
      history: this.data.history,
      sources: this.data.sources,
      recommendations: this.data.recommendations,
      danmaku: this.data.danmaku,
    };
  }

  public mergeWithSyncSnapshot(remote: Partial<SyncSnapshot>): {
    merged: SyncSnapshot;
    stats: SyncMergeStats;
  } {
    const local = this.exportSyncSnapshot();
    const { merged, stats } = mergeSyncSnapshots(local, remote);
    this.data.profiles = merged.profiles;
    this.data.favorites = merged.favorites;
    this.data.history = merged.history;
    this.data.sources = merged.sources;
    this.data.recommendations = merged.recommendations;
    this.data.danmaku = merged.danmaku;
    this.scheduleSave();
    return { merged, stats };
  }

  public replaceWithSyncSnapshot(remote: Partial<SyncSnapshot>): SyncMergeStats {
    if (Array.isArray(remote.profiles) && remote.profiles.length > 0) {
      this.data.profiles = remote.profiles;
    }
    if (Array.isArray(remote.favorites)) {
      this.data.favorites = remote.favorites;
    }
    if (Array.isArray(remote.history)) {
      this.data.history = remote.history;
    }
    if (Array.isArray(remote.sources) && remote.sources.length > 0) {
      this.data.sources = remote.sources;
    }
    if (Array.isArray(remote.recommendations)) {
      this.data.recommendations = remote.recommendations;
    }
    if (Array.isArray(remote.danmaku)) {
      this.data.danmaku = remote.danmaku;
    }
    this.scheduleSave();
    return {
      favoritesTotal: this.data.favorites.length,
      historyTotal: this.data.history.length,
      sourcesTotal: this.data.sources.length,
      profilesTotal: this.data.profiles.length,
      syncedAt: new Date().toISOString(),
    };
  }

  // ==================== Downloads Persistence ====================
  public getDownloads(): DownloadTaskItem[] {
    return [...this.data.downloads].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  public getDownloadById(id: string): DownloadTaskItem | undefined {
    return this.data.downloads.find((d) => d.id === id);
  }

  public upsertDownload(task: DownloadTaskItem): DownloadTaskItem {
    const idx = this.data.downloads.findIndex((d) => d.id === task.id);
    if (idx >= 0) {
      this.data.downloads[idx] = task;
    } else {
      this.data.downloads.unshift(task);
    }
    this.scheduleSave();
    return task;
  }

  public removeDownload(id: string): boolean {
    const before = this.data.downloads.length;
    this.data.downloads = this.data.downloads.filter((d) => d.id !== id);
    if (this.data.downloads.length !== before) {
      this.scheduleSave();
      return true;
    }
    return false;
  }

  // Sources & Rules
  public getSources(): VideoSourceRule[] {
    return [...this.data.sources].sort((a, b) => b.priority - a.priority);
  }

  public getSourceById(id: string): VideoSourceRule | undefined {
    return this.data.sources.find((s) => s.id === id);
  }

  public upsertSource(rule: VideoSourceRule): VideoSourceRule {
    const idx = this.data.sources.findIndex((s) => s.id === rule.id);
    if (idx >= 0) {
      this.data.sources[idx] = { ...this.data.sources[idx], ...rule };
    } else {
      this.data.sources.push(rule);
    }
    this.scheduleSave();
    return rule;
  }

  public deleteSource(id: string): boolean {
    const before = this.data.sources.length;
    this.data.sources = this.data.sources.filter((s) => s.id !== id);
    if (this.data.sources.length !== before) {
      this.scheduleSave();
      return true;
    }
    return false;
  }

  public resetDefaultSources(): VideoSourceRule[] {
    this.data.sources = DEFAULT_SOURCES.map((s) => ({ ...s }));
    this.scheduleSave();
    return this.getSources();
  }

  // Profiles
  public getProfiles(): UserProfile[] {
    return this.data.profiles;
  }

  public addProfile(name: string, emoji = '🌿', avatarColor = '#188c54'): UserProfile {
    const profile: UserProfile = {
      id: `user-${Date.now().toString(36)}`,
      name: name.trim() || '新朋友',
      emoji,
      avatarColor,
      role: 'friend',
      createdAt: new Date().toISOString(),
    };
    this.data.profiles.push(profile);
    this.scheduleSave();
    return profile;
  }

  public deleteProfile(id: string): boolean {
    if (id === 'owner') return false;
    const before = this.data.profiles.length;
    this.data.profiles = this.data.profiles.filter((p) => p.id !== id);
    if (this.data.profiles.length !== before) {
      this.data.favorites = this.data.favorites.filter((f) => f.profileId !== id);
      this.data.history = this.data.history.filter((h) => h.profileId !== id);
      this.scheduleSave();
      return true;
    }
    return false;
  }

  // Favorites
  public getFavorites(profileId: string): FavoriteItem[] {
    return this.data.favorites
      .filter((f) => f.profileId === profileId)
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
  }

  public toggleFavorite(item: Omit<FavoriteItem, 'addedAt'>): {
    favorited: boolean;
    list: FavoriteItem[];
  } {
    const existingIdx = this.data.favorites.findIndex(
      (f) =>
        f.profileId === item.profileId &&
        (f.key === item.key || f.title === item.title)
    );
    let favorited = false;
    if (existingIdx >= 0) {
      this.data.favorites.splice(existingIdx, 1);
      favorited = false;
    } else {
      this.data.favorites.unshift({
        ...item,
        addedAt: new Date().toISOString(),
      });
      favorited = true;
    }
    this.scheduleSave();
    return { favorited, list: this.getFavorites(item.profileId) };
  }

  // Watch History
  public getHistory(profileId: string): WatchHistoryItem[] {
    return this.data.history
      .filter((h) => h.profileId === profileId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 120);
  }

  public upsertHistory(item: Omit<WatchHistoryItem, 'updatedAt'>): WatchHistoryItem {
    const existingIdx = this.data.history.findIndex(
      (h) =>
        h.profileId === item.profileId &&
        (h.key === item.key || h.title === item.title)
    );
    const record: WatchHistoryItem = {
      ...item,
      updatedAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      this.data.history[existingIdx] = record;
    } else {
      this.data.history.unshift(record);
    }
    if (this.data.history.length > 500) {
      this.data.history = this.data.history.slice(0, 500);
    }
    this.scheduleSave();
    return record;
  }

  public clearHistory(profileId: string): void {
    this.data.history = this.data.history.filter((h) => h.profileId !== profileId);
    this.scheduleSave();
  }

  // Danmaku
  public getDanmaku(mediaKey: string, episodeIndex: number): DanmakuItem[] {
    return this.data.danmaku.filter(
      (d) =>
        (d.mediaKey === mediaKey && d.episodeIndex === episodeIndex) ||
        d.mediaKey === '__global_welcome__'
    );
  }

  public addDanmaku(item: Omit<DanmakuItem, 'id' | 'createdAt'>): DanmakuItem {
    const record: DanmakuItem = {
      ...item,
      id: `dm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    this.data.danmaku.push(record);
    if (this.data.danmaku.length > 5000) {
      this.data.danmaku = this.data.danmaku.slice(-5000);
    }
    this.scheduleSave();
    return record;
  }

  // Friend Recommendations
  public getRecommendations(): RecommendationPost[] {
    return [...this.data.recommendations].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
  }

  public addRecommendation(
    post: Omit<RecommendationPost, 'id' | 'likes' | 'createdAt'>
  ): RecommendationPost {
    const record: RecommendationPost = {
      ...post,
      id: `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      likes: [post.profileId],
      createdAt: new Date().toISOString(),
    };
    this.data.recommendations.unshift(record);
    this.scheduleSave();
    return record;
  }

  public toggleLikeRecommendation(
    id: string,
    profileId: string
  ): RecommendationPost | null {
    const post = this.data.recommendations.find((r) => r.id === id);
    if (!post) return null;
    if (post.likes.includes(profileId)) {
      post.likes = post.likes.filter((p) => p !== profileId);
    } else {
      post.likes.push(profileId);
    }
    this.scheduleSave();
    return post;
  }

  public deleteRecommendation(id: string): boolean {
    const before = this.data.recommendations.length;
    this.data.recommendations = this.data.recommendations.filter((r) => r.id !== id);
    if (this.data.recommendations.length !== before) {
      this.scheduleSave();
      return true;
    }
    return false;
  }
}
