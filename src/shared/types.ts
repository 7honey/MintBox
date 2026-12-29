export type MediaCategory = 'all' | 'tv' | 'short' | 'anime' | 'movie' | 'variety';

export interface RuleApiRequestConfig {
  method?: 'GET' | 'POST';
  url: string;
  headers?: Record<string, string>;
  query?: Record<string, any>;
  bodyType?: 'json' | 'form' | 'raw';
  body?: any;
}

export interface SearchApiConfig {
  request: RuleApiRequestConfig;
  listPath: string;
  namePath: string;
  sourcePath: string;
  coverPath?: string;
  sourceTemplate?: string;
}

export interface ChapterApiConfig {
  request: RuleApiRequestConfig;
  format?: 'delimited' | 'nested';
  roadNamesPath?: string;
  roadEpisodesPath?: string;
  roadSeparator?: string;
  episodeSeparator?: string;
  fieldSeparator?: string;
  roadsPath?: string;
  roadNamePath?: string;
  episodesPath?: string;
  episodeNamePath?: string;
  episodeUrlPath?: string;
  episodePage?: {
    url: string;
    query?: Record<string, any>;
  };
}

export interface KazumiRuleSchema {
  api?: string;
  type?: string;
  name: string;
  version?: string;
  muliSources?: boolean;
  useWebview?: boolean;
  useNativePlayer?: boolean;
  usePost?: boolean;
  useLegacyParser?: boolean;
  adBlocker?: boolean;
  userAgent?: string;
  referer?: string;
  baseURL: string;
  searchMode?: 'xpath' | 'api';
  chapterMode?: 'xpath' | 'api';
  searchApiConfig?: SearchApiConfig;
  chapterApiConfig?: ChapterApiConfig;
  searchURL: string;
  searchList: string;
  searchName: string;
  searchResult: string;
  searchCover?: string;
  chapterRoads?: string;
  chapterResult: string;
}

export interface RepoRuleEntry {
  name: string;
  version: string;
  useNativePlayer?: boolean;
  antiCrawlerEnabled?: boolean;
  author?: string;
  lastUpdate?: number;
  installed?: boolean;
  installedVersion?: string;
  hasUpdate?: boolean;
}

export interface VideoSourceRule {
  id: string;
  name: string;
  engine: 'cms_vod' | 'kazumi_rule';
  enabled: boolean;
  priority: number;
  tags: MediaCategory[];
  note?: string;
  repoRuleName?: string;
  ruleVersion?: string;
  latencyMs?: number | null;
  lastCheckedAt?: string;
  // CMS VOD fields
  apiUrl?: string;
  detailUrl?: string;
  categoryMap?: Partial<Record<MediaCategory, number[]>>;
  // Community / XPath / API Rule fields
  kazumi?: KazumiRuleSchema;
}

export interface EpisodeItem {
  title: string;
  url: string;
  needSniff?: boolean;
}

export interface PlayRoute {
  name: string;
  episodes: EpisodeItem[];
}

export interface StreamProbeCandidate {
  id: string;
  sourceId: string;
  sourceName: string;
  vodId: string;
  routeIndex: number;
  routeName: string;
  url: string;
}

export interface StreamProbeResult {
  id: string;
  sourceId: string;
  sourceName: string;
  vodId: string;
  routeIndex: number;
  routeName: string;
  url: string;
  ok: boolean;
  latencyMs: number;
  speedBps: number;
  score: number;
  grade: 'ultra' | 'fast' | 'normal' | 'slow' | 'dead';
  error?: string;
}

export interface UnifiedMediaItem {
  uid: string;
  sourceId: string;
  sourceName: string;
  engine: 'cms_vod' | 'kazumi_rule';
  vodId: string;
  title: string;
  category: MediaCategory;
  subCategory?: string;
  cover: string;
  remarks?: string;
  year?: string;
  area?: string;
  score?: string;
  tags?: string[];
  actors?: string;
  director?: string;
  description?: string;
  updatedAt?: string;
  routes?: PlayRoute[];
}

export interface AggregatedMediaGroup {
  groupKey: string;
  title: string;
  cover: string;
  category: MediaCategory;
  subCategory?: string;
  remarks?: string;
  year?: string;
  area?: string;
  score?: string;
  tags?: string[];
  updatedAt?: string;
  primary: UnifiedMediaItem;
  sources: Array<{
    sourceId: string;
    sourceName: string;
    vodId: string;
    uid: string;
    remarks?: string;
    engine: 'cms_vod' | 'kazumi_rule';
  }>;
}

export interface UserProfile {
  id: string;
  name: string;
  emoji: string;
  avatarColor: string;
  role: 'owner' | 'friend';
  createdAt: string;
}

export interface FavoriteItem {
  key: string;
  profileId: string;
  title: string;
  cover: string;
  category: MediaCategory;
  remarks?: string;
  sourceId: string;
  sourceName: string;
  vodId: string;
  addedAt: string;
}

export interface WatchHistoryItem {
  key: string;
  profileId: string;
  title: string;
  cover: string;
  category: MediaCategory;
  sourceId: string;
  sourceName: string;
  vodId: string;
  routeIndex: number;
  episodeIndex: number;
  episodeTitle: string;
  currentTime: number;
  duration: number;
  updatedAt: string;
}

export interface DanmakuItem {
  id: string;
  mediaKey: string;
  episodeIndex: number;
  timeSec: number;
  text: string;
  color: string;
  mode: 'scroll' | 'top' | 'bottom';
  authorName: string;
  createdAt: string;
}

export interface RecommendationPost {
  id: string;
  profileId: string;
  authorName: string;
  authorEmoji: string;
  authorColor: string;
  title: string;
  cover: string;
  category: MediaCategory;
  sourceId: string;
  sourceName: string;
  vodId: string;
  rating: number;
  comment: string;
  likes: string[];
  createdAt: string;
}

export interface WebDavSyncConfig {
  enabled: boolean;
  serverUrl: string;
  username: string;
  password?: string;
  hasPassword?: boolean;
  remotePath: string;
  autoSync: boolean;
  lastSyncAt?: string;
}

export interface SyncSnapshot {
  version: string;
  exportedAt: string;
  deviceLabel?: string;
  profiles: UserProfile[];
  favorites: FavoriteItem[];
  history: WatchHistoryItem[];
  sources: VideoSourceRule[];
  recommendations: RecommendationPost[];
  danmaku: DanmakuItem[];
}

export interface SyncMergeStats {
  favoritesTotal: number;
  historyTotal: number;
  sourcesTotal: number;
  profilesTotal: number;
  syncedAt: string;
}

export type DownloadTaskStatus =
  | 'queued'
  | 'downloading'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadTaskItem {
  id: string;
  title: string;
  episodeTitle: string;
  cover: string;
  category: MediaCategory;
  sourceId: string;
  sourceName: string;
  vodId: string;
  routeIndex: number;
  episodeIndex: number;
  sourceUrl: string;
  referer?: string;
  streamType: 'hls' | 'mp4';
  status: DownloadTaskStatus;
  progress: number;
  downloadedBytes: number;
  totalSegments?: number;
  doneSegments?: number;
  speedBps?: number;
  fileName?: string;
  filePath?: string;
  offlinePlayUrl?: string;
  saveFileUrl?: string;
  error?: string;
  createdAt: string;
  completedAt?: string;
}

export interface PlatformSettings {
  siteName: string;
  announcement: string;
  accessCode: string; // Empty means open access for friends on LAN/URL
  safeFilter: boolean;
  blockedKeywords: string[];
  defaultProxyStream: boolean;
  downloadsDir?: string;
  webdav?: WebDavSyncConfig;
}
