import {
  CatalogFilterOptions,
  matchesCatalogFilters,
  selectMatchingClassIds,
  sortAggregatedGroups,
  SourceClassEntry,
} from '../shared/filterUtils';
import {
  buildRuleApiRequest,
  compareRuleVersions,
  convertCommunityRuleToSource,
  DEFAULT_RULE_REPO_MIRRORS,
  evalJsonPathList,
  evalJsonPathString,
  isCommunityRuleObject,
  normalizeRepoBaseUrl,
  parseChapterApiResponse,
  substituteTemplate,
} from '../shared/ruleEngineUtils';
import { mergeSyncSnapshots } from '../shared/syncMerge';
import {
  AggregatedMediaGroup,
  DanmakuItem,
  DownloadTaskItem,
  EpisodeItem,
  FavoriteItem,
  KazumiRuleSchema,
  MediaCategory,
  PlatformSettings,
  PlayRoute,
  RecommendationPost,
  RepoRuleEntry,
  StreamProbeCandidate,
  StreamProbeResult,
  SyncSnapshot,
  UnifiedMediaItem,
  UserProfile,
  VideoSourceRule,
  WatchHistoryItem,
  WebDavSyncConfig,
} from '../shared/types';
import {
  DEFAULT_PROFILES,
  DEFAULT_SETTINGS,
  DEFAULT_SOURCES,
} from '../server/store/defaults';

declare global {
  interface Window {
    KazeNative?: {
      httpFetchAsync: (
        reqId: string,
        url: string,
        method: string,
        headersJson: string,
        body: string
      ) => void;
      getPlatformInfo?: () => string;
      listDownloads?: () => string;
      enqueueDownload?: (itemJson: string) => string;
      retryDownload?: (taskId: string) => string;
      deleteDownload?: (taskId: string) => string;
      exportDownloadToPublic?: (taskId: string) => string;
      setDownloadDir?: (folderName: string) => string;
    };
    KazeDesktop?: {
      isElectron?: boolean;
      selectDownloadDirectory?: (
        defaultPath?: string
      ) => Promise<{ canceled: boolean; path: string }>;
    };
    __onKazeNativeHttp?: (
      reqId: string,
      ok: boolean,
      payload: string
    ) => void;
    __kazeHandleBack?: () => boolean;
  }
}

interface PendingReq {
  resolve: (val: string) => void;
  reject: (err: Error) => void;
  timer: number;
}

const pendingMap = new Map<string, PendingReq>();
const memCache = new Map<string, { exp: number; val: string }>();
const dynamicClassCache = new Map<
  string,
  Partial<Record<MediaCategory, number[]>>
>();
const sourceClassEntriesCache = new Map<string, SourceClassEntry[]>();

if (typeof window !== 'undefined') {
  window.__onKazeNativeHttp = (reqId: string, ok: boolean, payload: string) => {
    const entry = pendingMap.get(reqId);
    if (!entry) return;
    pendingMap.delete(reqId);
    window.clearTimeout(entry.timer);
    if (ok) {
      entry.resolve(payload);
    } else {
      entry.reject(new Error(payload || 'Native HTTP Error'));
    }
  };
}

export function hasAndroidNativeBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.KazeNative);
}

async function nativeFetchText(
  url: string,
  opts: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs?: number;
    cacheTtlMs?: number;
  } = {}
): Promise<string> {
  const method = opts.method || 'GET';
  const cacheKey = `${method}:${url}:${opts.body || ''}`;
  if (opts.cacheTtlMs && method === 'GET') {
    const hit = memCache.get(cacheKey);
    if (hit && hit.exp > Date.now()) return hit.val;
  }

  if (!window.KazeNative) {
    const res = await fetch(url, {
      method,
      headers: opts.headers,
      body: opts.body,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const txt = await res.text();
    if (opts.cacheTtlMs && method === 'GET') {
      memCache.set(cacheKey, { exp: Date.now() + opts.cacheTtlMs, val: txt });
    }
    return txt;
  }

  const reqId = `r_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 7)}`;
  const timeoutMs = opts.timeoutMs || 6500;

  const text = await new Promise<string>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pendingMap.delete(reqId);
      reject(new Error(`请求超时 (${timeoutMs}ms)`));
    }, timeoutMs + 500);

    pendingMap.set(reqId, { resolve, reject, timer });
    try {
      window.KazeNative!.httpFetchAsync(
        reqId,
        url,
        method,
        JSON.stringify(opts.headers || {}),
        opts.body || ''
      );
    } catch (err: any) {
      pendingMap.delete(reqId);
      window.clearTimeout(timer);
      reject(new Error(err?.message || 'Native bridge invocation error'));
    }
  });

  if (opts.cacheTtlMs && method === 'GET' && text) {
    if (memCache.size > 300) {
      const k = memCache.keys().next().value;
      if (k) memCache.delete(k);
    }
    memCache.set(cacheKey, { exp: Date.now() + opts.cacheTtlMs, val: text });
  }
  return text;
}

async function nativeFetchJson<T = any>(
  url: string,
  opts: Parameters<typeof nativeFetchText>[1] = {}
): Promise<T> {
  const txt = await nativeFetchText(url, opts);
  return JSON.parse(txt.trim().replace(/^\uFEFF/, '')) as T;
}

// ==================== Local Persistent Store on Android ====================
const DB_KEY = 'kazetv_standalone_db_v1';

interface StandaloneDb {
  settings: PlatformSettings;
  sources: VideoSourceRule[];
  profiles: UserProfile[];
  favorites: FavoriteItem[];
  history: WatchHistoryItem[];
  danmaku: DanmakuItem[];
  recommendations: RecommendationPost[];
}

function loadDb(): StandaloneDb {
  const fallback: StandaloneDb = {
    settings: { ...DEFAULT_SETTINGS },
    sources: DEFAULT_SOURCES.map((s) => ({ ...s })),
    profiles: DEFAULT_PROFILES.map((p) => ({ ...p })),
    favorites: [],
    history: [],
    danmaku: [
      {
        id: 'welcome-android-1',
        mediaKey: '__global_welcome__',
        episodeIndex: 0,
        timeSec: 2,
        text: 'MintBox 移动原生独立引擎已就绪，随时随地追剧追番！🎉',
        color: '#38bdf8',
        mode: 'scroll',
        authorName: 'MintBox',
        createdAt: new Date().toISOString(),
      },
    ],
    recommendations: [],
  };

  try {
    const raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      localStorage.setItem(DB_KEY, JSON.stringify(fallback));
      return fallback;
    }
    const parsed = JSON.parse(raw);
    let mergedSources: VideoSourceRule[] =
      Array.isArray(parsed.sources) && parsed.sources.length > 0
        ? parsed.sources.map((s: VideoSourceRule) =>
            s.id === 'kazumi-template-demo'
              ? {
                  ...s,
                  id: 'xpath-template-demo',
                  name: '自定义 XPath 网页解析规则示例',
                  note: '标准 XPath 网页解析规则结构示例，支持粘贴自定义 JSON 规则导入',
                }
              : s
          )
        : fallback.sources;

    // Auto-append newly added verified domestic sources on upgrade
    const existingIds = new Set(mergedSources.map((s) => s.id));
    let upgraded = false;
    for (const defSrc of fallback.sources) {
      if (!existingIds.has(defSrc.id)) {
        mergedSources.push({ ...defSrc });
        existingIds.add(defSrc.id);
        upgraded = true;
      }
    }

    const mergedSiteName =
      !parsed.settings?.siteName ||
      parsed.settings.siteName === 'KazeTV 风影' ||
      parsed.settings.siteName === 'KazeTV'
        ? fallback.settings.siteName
        : parsed.settings.siteName;
    if (mergedSiteName !== parsed.settings?.siteName) upgraded = true;

    const loaded: StandaloneDb = {
      settings: {
        ...fallback.settings,
        ...(parsed.settings || {}),
        siteName: mergedSiteName,
      },
      sources: mergedSources,
      profiles:
        Array.isArray(parsed.profiles) && parsed.profiles.length > 0
          ? parsed.profiles
          : fallback.profiles,
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      danmaku: Array.isArray(parsed.danmaku) ? parsed.danmaku : fallback.danmaku,
      recommendations: Array.isArray(parsed.recommendations)
        ? parsed.recommendations
        : [],
    };
    if (upgraded) {
      localStorage.setItem(DB_KEY, JSON.stringify(loaded));
    }
    return loaded;
  } catch {
    return fallback;
  }
}

let dbCache: StandaloneDb | null = null;
function getDb(): StandaloneDb {
  if (!dbCache) dbCache = loadDb();
  return dbCache;
}

function saveDb(): void {
  if (!dbCache) return;
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(dbCache));
  } catch {
    // ignore quota error
  }
}

// ==================== Helpers & Parsers ====================
function isBlocked(text: string, settings: PlatformSettings): boolean {
  if (!settings.safeFilter) return false;
  const lower = text.toLowerCase();
  return settings.blockedKeywords.some((kw) => kw && lower.includes(kw.toLowerCase()));
}

function inferCategory(typeName = ''): MediaCategory {
  const t = typeName.trim();
  if (/短剧|爽剧|爽文|微剧|竖屏/.test(t)) return 'short';
  if (/动漫|动画|番|二次元|国创/.test(t)) return 'anime';
  if (/综艺|真人秀|晚会|脱口秀/.test(t)) return 'variety';
  if (/剧|连续剧|国产|大陆|欧美|韩|日|港|台|泰|海外/.test(t) && !/片|电影/.test(t)) {
    return 'tv';
  }
  return 'movie';
}

function stripHtml(raw = ''): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildQuery(
  apiUrl: string,
  params: Record<string, string | number | undefined>
): string {
  const base = apiUrl.trim();
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  if (!qs) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${qs}`;
}

function parsePlayRoutes(playFrom = '', playUrl = ''): PlayRoute[] {
  if (!playUrl) return [];
  const fromParts = playFrom.split('$$$');
  const urlGroups = playUrl.split('$$$');
  const routes: Array<PlayRoute & { isDirect: boolean }> = [];

  for (let i = 0; i < urlGroups.length; i++) {
    const rawGroup = urlGroups[i]?.trim();
    if (!rawGroup) continue;
    const rawName = (fromParts[i] || `线路 ${i + 1}`).trim();
    const episodes: EpisodeItem[] = [];
    for (const [j, seg] of rawGroup.split('#').filter(Boolean).entries()) {
      let epTitle = `第 ${j + 1} 集`;
      let epUrl = seg.trim();
      const idx = epUrl.indexOf('$');
      if (idx >= 0) {
        epTitle = epUrl.slice(0, idx).trim() || epTitle;
        epUrl = epUrl.slice(idx + 1).trim();
      }
      if (/^https?:\/\//i.test(epUrl)) {
        const isDirect = /\.(m3u8|mp4)(\?|$)/i.test(epUrl);
        episodes.push({ title: epTitle, url: epUrl, needSniff: !isDirect });
      }
    }
    if (episodes.length > 0) {
      const isDirect =
        /m3u8|mp4/i.test(rawName) ||
        episodes.some((e) => /\.(m3u8|mp4)(\?|$)/i.test(e.url));
      routes.push({
        name: isDirect && !/m3u8/i.test(rawName) ? `${rawName} (直链)` : rawName,
        episodes,
        isDirect,
      });
    }
  }
  routes.sort((a, b) => Number(b.isDirect) - Number(a.isDirect));
  return routes.map(({ name, episodes }) => ({ name, episodes }));
}

function mapCmsVod(raw: any, source: VideoSourceRule): UnifiedMediaItem {
  const typeName = raw.type_name || '';
  const score =
    raw.vod_douban_score && Number(raw.vod_douban_score) > 0
      ? String(raw.vod_douban_score)
      : raw.vod_score && Number(raw.vod_score) > 0
      ? String(raw.vod_score)
      : undefined;
  const routes = parsePlayRoutes(raw.vod_play_from, raw.vod_play_url);
  const rawTags = `${raw.vod_class || ''},${raw.vod_tag || ''}`
    .split(/[,，/|\s]+/)
    .map((t: string) => t.trim())
    .filter(Boolean);
  const tags = Array.from(new Set(rawTags)).slice(0, 8);
  return {
    uid: `${source.id}:${raw.vod_id}`,
    sourceId: source.id,
    sourceName: source.name,
    engine: 'cms_vod',
    vodId: String(raw.vod_id),
    title: String(raw.vod_name || '未命名').trim(),
    category: inferCategory(typeName),
    subCategory: typeName || undefined,
    cover: String(raw.vod_pic || '').trim(),
    remarks: String(raw.vod_remarks || '').trim() || undefined,
    year: String(raw.vod_year || '').trim() || undefined,
    area: String(raw.vod_area || '').trim() || undefined,
    score,
    tags: tags.length > 0 ? tags : undefined,
    actors: String(raw.vod_actor || '').trim() || undefined,
    director: String(raw.vod_director || '').trim() || undefined,
    description: stripHtml(raw.vod_content || raw.vod_blurb || ''),
    updatedAt: raw.vod_time,
    routes: routes.length > 0 ? routes : undefined,
  };
}

async function fetchClassEntriesClient(
  source: VideoSourceRule,
  settings: PlatformSettings
): Promise<SourceClassEntry[]> {
  const hit = sourceClassEntriesCache.get(source.id);
  if (hit) return hit;
  if (!source.apiUrl) return [];
  try {
    const res = await nativeFetchJson(
      buildQuery(source.apiUrl, { ac: 'list', pg: 1 }),
      { timeoutMs: 4500, cacheTtlMs: 20 * 60 * 1000 }
    );
    const entries: SourceClassEntry[] = [];
    for (const cls of res.class || []) {
      const name = String(cls.type_name || '').trim();
      if (!name || isBlocked(name, settings)) continue;
      const idNum = Number(cls.type_id);
      if (!Number.isNaN(idNum)) entries.push({ type_id: idNum, type_name: name });
    }
    sourceClassEntriesCache.set(source.id, entries);
    return entries;
  } catch {
    return [];
  }
}

async function resolveCategoryMap(
  source: VideoSourceRule,
  settings: PlatformSettings
): Promise<Partial<Record<MediaCategory, number[]>>> {
  if (source.categoryMap && Object.keys(source.categoryMap).length > 0) {
    return source.categoryMap;
  }
  const hit = dynamicClassCache.get(source.id);
  if (hit) return hit;
  if (!source.apiUrl) return {};
  try {
    const res = await nativeFetchJson(buildQuery(source.apiUrl, { ac: 'list', pg: 1 }), {
      timeoutMs: 4500,
      cacheTtlMs: 20 * 60 * 1000,
    });
    const map: Partial<Record<MediaCategory, number[]>> = {
      tv: [],
      short: [],
      anime: [],
      movie: [],
      variety: [],
    };
    for (const cls of res.class || []) {
      const name = cls.type_name || '';
      if (isBlocked(name, settings)) continue;
      const cat = inferCategory(name);
      const idNum = Number(cls.type_id);
      if (!Number.isNaN(idNum) && map[cat]) map[cat]!.push(idNum);
    }
    dynamicClassCache.set(source.id, map);
    return map;
  } catch {
    return {};
  }
}

// Native Browser XPath Evaluator for Kazumi Rules!
function evalXPathNodes(doc: Document, expr: string, context: Node): Node[] {
  try {
    const relExpr =
      context !== doc && (expr.startsWith('//') || expr.startsWith('/'))
        ? `.${expr}`
        : expr;
    const snap = doc.evaluate(
      relExpr,
      context,
      null,
      XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,
      null
    );
    const out: Node[] = [];
    for (let i = 0; i < snap.snapshotLength; i++) {
      const item = snap.snapshotItem(i);
      if (item) out.push(item);
    }
    return out;
  } catch {
    return [];
  }
}

function extractDomHref(node?: Node): string {
  if (!node) return '';
  if (node.nodeType === Node.ATTRIBUTE_NODE) return (node.nodeValue || '').trim();
  if (node instanceof Element) {
    return (
      node.getAttribute('href') ||
      node.getAttribute('src') ||
      node.getAttribute('data-original') ||
      ''
    ).trim();
  }
  return (node.textContent || '').trim();
}

function resolveUrl(href: string, base: string): string {
  if (!href) return '';
  try {
    return new URL(href, base).toString();
  } catch {
    return href;
  }
}

async function searchKazumiOnDevice(
  source: VideoSourceRule,
  keyword: string
): Promise<UnifiedMediaItem[]> {
  const rule = source.kazumi;
  if (!rule) return [];

  // Mode 1: Modern API v9/v10 JSON search
  if (rule.searchMode === 'api' && rule.searchApiConfig?.request?.url) {
    const cfg = rule.searchApiConfig;
    const req = buildRuleApiRequest(
      cfg.request,
      { keyword: keyword.trim() },
      rule.referer || rule.baseURL,
      rule.userAgent
    );
    const data = await nativeFetchJson<any>(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      timeoutMs: 6000,
      cacheTtlMs: 3 * 60 * 1000,
    });
    const list = evalJsonPathList(data, cfg.listPath);
    const out: UnifiedMediaItem[] = [];
    for (const el of list.slice(0, 24)) {
      const title = evalJsonPathString(el, cfg.namePath);
      const rawSource = evalJsonPathString(el, cfg.sourcePath);
      if (!title || !rawSource) continue;
      const vodId = cfg.sourceTemplate
        ? substituteTemplate(cfg.sourceTemplate, { source: rawSource }, false)
        : rawSource;
      const cover = cfg.coverPath
        ? resolveUrl(evalJsonPathString(el, cfg.coverPath), rule.baseURL)
        : evalJsonPathString(el, '$.pic') ||
          evalJsonPathString(el, '$.vod_pic') ||
          evalJsonPathString(el, '$.images.common') ||
          '';
      out.push({
        uid: `${source.id}:${btoa(encodeURIComponent(vodId)).slice(0, 24)}`,
        sourceId: source.id,
        sourceName: source.name,
        engine: 'kazumi_rule',
        vodId,
        title,
        category: 'anime',
        subCategory: '动漫规则源',
        cover: cover ? resolveUrl(cover, rule.baseURL) : '',
        remarks: '规则直搜',
      });
    }
    return out;
  }

  // Mode 2: Classic XPath search
  if (!rule.searchURL || !rule.searchList) return [];
  const kw = encodeURIComponent(keyword.trim());
  let reqUrl = rule.searchURL.replace(/@keyword/g, kw);
  let body: string | undefined;
  if (rule.usePost) {
    const q = reqUrl.indexOf('?');
    if (q >= 0) {
      body = reqUrl.slice(q + 1);
      reqUrl = reqUrl.slice(0, q);
    } else {
      body = `wd=${kw}`;
    }
  }
  const html = await nativeFetchText(reqUrl, {
    method: rule.usePost ? 'POST' : 'GET',
    body,
    headers: { Referer: rule.referer || rule.baseURL },
    timeoutMs: 6500,
  });

  const doc = new DOMParser().parseFromString(html, 'text/html');
  const listNodes = evalXPathNodes(doc, rule.searchList, doc);
  const out: UnifiedMediaItem[] = [];
  for (const node of listNodes.slice(0, 24)) {
    const nameNode = evalXPathNodes(doc, rule.searchName, node)[0];
    const resNode = evalXPathNodes(doc, rule.searchResult, node)[0];
    const title = (nameNode?.textContent || '').trim();
    const href = resolveUrl(extractDomHref(resNode), rule.baseURL);
    if (!title || !href) continue;
    let cover = '';
    if (rule.searchCover) {
      cover = resolveUrl(
        extractDomHref(evalXPathNodes(doc, rule.searchCover, node)[0]),
        rule.baseURL
      );
    }
    out.push({
      uid: `${source.id}:${btoa(encodeURIComponent(href)).slice(0, 24)}`,
      sourceId: source.id,
      sourceName: source.name,
      engine: 'kazumi_rule',
      vodId: href,
      title,
      category: 'anime',
      subCategory: '网页规则',
      cover,
      remarks: '规则解析',
    });
  }
  return out;
}

async function detailKazumiOnDevice(
  source: VideoSourceRule,
  detailUrl: string
): Promise<UnifiedMediaItem | null> {
  const rule = source.kazumi;
  if (!rule) return null;

  // Mode 1: Modern API v9/v10 chapter endpoint
  if (rule.chapterMode === 'api' && rule.chapterApiConfig?.request?.url) {
    const cfg = rule.chapterApiConfig;
    const req = buildRuleApiRequest(
      cfg.request,
      { source: detailUrl },
      rule.referer || rule.baseURL,
      rule.userAgent
    );
    const data = await nativeFetchJson<any>(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      timeoutMs: 6500,
      cacheTtlMs: 5 * 60 * 1000,
    });
    const routes = parseChapterApiResponse(data, cfg, rule.baseURL, detailUrl);
    const metaTitle =
      evalJsonPathString(data, '$.data.vod_name') ||
      evalJsonPathString(data, '$.info.vod_name') ||
      evalJsonPathString(data, '$.list[0].vod_name') ||
      '番剧详情';
    const metaCover =
      evalJsonPathString(data, '$.data.vod_pic') ||
      evalJsonPathString(data, '$.info.vod_pic') ||
      evalJsonPathString(data, '$.list[0].vod_pic') ||
      '';
    return {
      uid: `${source.id}:${detailUrl}`,
      sourceId: source.id,
      sourceName: source.name,
      engine: 'kazumi_rule',
      vodId: detailUrl,
      title: metaTitle,
      category: 'anime',
      cover: metaCover ? resolveUrl(metaCover, rule.baseURL) : '',
      routes,
    };
  }

  // Mode 2: Classic XPath detail
  const targetUrl = resolveUrl(detailUrl, rule.baseURL);
  const html = await nativeFetchText(targetUrl, {
    headers: { Referer: rule.referer || rule.baseURL },
    timeoutMs: 6500,
  });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const title =
    doc.querySelector('h1')?.textContent?.trim() ||
    doc.title.split(/[-_|]/)[0].trim() ||
    '番剧详情';
  const cover = resolveUrl(
    doc.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
    rule.baseURL
  );
  const routes: PlayRoute[] = [];
  if (rule.chapterRoads) {
    const roads = evalXPathNodes(doc, rule.chapterRoads, doc);
    roads.forEach((rNode, rIdx) => {
      const eps = evalXPathNodes(doc, rule.chapterResult, rNode)
        .map((epNode, epIdx) => {
          const epUrl = resolveUrl(extractDomHref(epNode), rule.baseURL);
          return {
            title: (epNode.textContent || '').trim() || `第 ${epIdx + 1} 话`,
            url: epUrl,
            needSniff: !/\.(m3u8|mp4)(\?|$)/i.test(epUrl),
          };
        })
        .filter((e) => Boolean(e.url));
      if (eps.length > 0) routes.push({ name: `解析线路 ${rIdx + 1}`, episodes: eps });
    });
  }
  return {
    uid: `${source.id}:${targetUrl}`,
    sourceId: source.id,
    sourceName: source.name,
    engine: 'kazumi_rule',
    vodId: targetUrl,
    title,
    category: 'anime',
    cover,
    routes,
  };
}

function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[\s·•:：,，.。!！?？\-_~～()（）【】[\]《》<>]/g, '')
    .trim();
}

function groupItems(items: UnifiedMediaItem[]): AggregatedMediaGroup[] {
  const map = new Map<string, AggregatedMediaGroup>();
  for (const it of items) {
    const key = normalizeTitle(it.title) || it.uid;
    const ex = map.get(key);
    if (!ex) {
      map.set(key, {
        groupKey: key,
        title: it.title,
        cover: it.cover,
        category: it.category,
        subCategory: it.subCategory,
        remarks: it.remarks,
        year: it.year,
        area: it.area,
        score: it.score,
        tags: it.tags,
        updatedAt: it.updatedAt,
        primary: it,
        sources: [
          {
            sourceId: it.sourceId,
            sourceName: it.sourceName,
            vodId: it.vodId,
            uid: it.uid,
            remarks: it.remarks,
            engine: it.engine,
          },
        ],
      });
    } else {
      if (!ex.cover && it.cover) ex.cover = it.cover;
      if (!ex.score && it.score) ex.score = it.score;
      if (!ex.year && it.year) ex.year = it.year;
      if (!ex.area && it.area) ex.area = it.area;
      if (it.tags && it.tags.length > 0) {
        ex.tags = Array.from(new Set([...(ex.tags || []), ...it.tags])).slice(0, 8);
      }
      if (it.updatedAt && (!ex.updatedAt || it.updatedAt > ex.updatedAt)) {
        ex.updatedAt = it.updatedAt;
      }
      if (!ex.sources.some((s) => s.sourceId === it.sourceId && s.vodId === it.vodId)) {
        ex.sources.push({
          sourceId: it.sourceId,
          sourceName: it.sourceName,
          vodId: it.vodId,
          uid: it.uid,
          remarks: it.remarks,
          engine: it.engine,
        });
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.sources.length - a.sources.length);
}

function parseUniversalImportClient(rawInput: string): VideoSourceRule[] {
  let input = rawInput.trim();
  if (!input) return [];
  if (/^(?:mintbox|kaze|kazumi):\/\//i.test(input)) {
    const b64 = input.replace(/^(?:mintbox|kaze|kazumi):\/\//i, '').trim();
    input = decodeURIComponent(escape(atob(b64)));
  }
  if (input.startsWith('{') || input.startsWith('[')) {
    const parsed = JSON.parse(input);
    if (parsed?.api_site) {
      return Object.entries<any>(parsed.api_site)
        .filter(([, v]) => v && typeof v.api === 'string')
        .map(([k, v]) => ({
          id: `cms-${k}-${Date.now().toString(36).slice(-3)}`,
          name: v.name || k,
          engine: 'cms_vod' as const,
          enabled: true,
          priority: 75,
          tags: ['tv', 'short', 'anime', 'movie', 'variety'] as MediaCategory[],
          apiUrl: v.api.trim(),
          note: '配置导入源',
        }));
    }
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const out: VideoSourceRule[] = [];
    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      if (item.engine === 'cms_vod' || item.engine === 'kazumi_rule') {
        out.push({
          ...item,
          id: item.id || `rule-${Date.now().toString(36)}`,
          enabled: item.enabled ?? true,
          priority: item.priority ?? 75,
          tags: item.tags || ['anime', 'tv', 'movie', 'short'],
        });
      } else if (isCommunityRuleObject(item)) {
        out.push(convertCommunityRuleToSource(item as KazumiRuleSchema));
      }
    }
    return out;
  }

  return input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((line) => {
      let name = '';
      let url = line;
      if (line.includes(',')) {
        const parts = line.split(',', 2);
        name = parts[0].trim();
        url = parts[1].trim();
      }
      const host = new URL(url).hostname;
      return {
        id: `cms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        name: name || `自定义源 (${host})`,
        engine: 'cms_vod' as const,
        enabled: true,
        priority: 75,
        tags: ['tv', 'short', 'anime', 'movie', 'variety'] as MediaCategory[],
        apiUrl: url,
      };
    });
}

// ==================== Public Standalone Client API ====================
export const standaloneApi = {
  async bootstrap() {
    const db = getDb();
    const dlData = window.KazeNative?.listDownloads
      ? JSON.parse(window.KazeNative.listDownloads())
      : { downloads: [], downloadsDir: '' };
    const dlList: DownloadTaskItem[] = dlData.downloads || [];
    const wd = db.settings.webdav;

    return {
      settings: {
        siteName: db.settings.siteName,
        announcement: db.settings.announcement,
        safeFilter: db.settings.safeFilter,
        blockedKeywords: db.settings.blockedKeywords,
        defaultProxyStream: db.settings.defaultProxyStream,
        requireAccessCode: false,
        webdav: wd
          ? {
              enabled: wd.enabled,
              serverUrl: wd.serverUrl,
              username: wd.username,
              hasPassword: Boolean(wd.password),
              remotePath: wd.remotePath,
              autoSync: wd.autoSync,
              lastSyncAt: wd.lastSyncAt,
            }
          : undefined,
      },
      profiles: db.profiles,
      sourcesCount: {
        total: db.sources.length,
        enabled: db.sources.filter((s) => s.enabled).length,
      },
      downloadsCount: {
        total: dlList.length,
        active: dlList.filter(
          (d) => d.status === 'downloading' || d.status === 'queued'
        ).length,
      },
      lanUrls: [] as string[],
      downloadsDir: dlData.downloadsDir || '手机内部存储/Movies/MintBox',
      activeRoomsCount: 0,
    };
  },

  async verifyCode() {
    return { ok: true };
  },

  async catalog(
    category: MediaCategory,
    page = 1,
    sourceId = 'all',
    filters?: Pick<CatalogFilterOptions, 'genre' | 'area' | 'year' | 'sort'>
  ) {
    const db = getDb();
    const hasStrictFilter = Boolean(
      (filters?.genre && filters.genre !== '全部') ||
        (filters?.area && filters.area !== '全部') ||
        (filters?.year && filters.year !== '全部')
    );

    let active = [...db.sources]
      .sort((a, b) => b.priority - a.priority)
      .filter((s) => s.enabled && s.engine === 'cms_vod');
    if (sourceId && sourceId !== 'all') {
      active = active.filter((s) => s.id === sourceId);
    } else {
      if (category !== 'all') {
        const tagged = active.filter((s) => s.tags.includes(category));
        if (tagged.length > 0) active = tagged;
      }
      active = active.slice(0, hasStrictFilter ? 8 : 6);
    }

    const fetchSourcePage = async (
      src: VideoSourceRule,
      pg: number,
      slotIdx: number
    ): Promise<UnifiedMediaItem[]> => {
      if (!src.apiUrl) return [];
      let typeId: number | undefined;
      const hasSubFilter =
        (filters?.genre && filters.genre !== '全部') ||
        (filters?.area && filters.area !== '全部');

      if (hasSubFilter) {
        const entries = await fetchClassEntriesClient(src, db.settings);
        const matched = selectMatchingClassIds(
          entries,
          category,
          filters?.genre,
          filters?.area
        );
        if (matched.length > 0) {
          typeId = matched[slotIdx % matched.length];
        }
      }

      if (typeId === undefined && category !== 'all') {
        const cmap = await resolveCategoryMap(src, db.settings);
        const ids = cmap[category];
        if (!ids || ids.length === 0) return [];
        typeId = ids[slotIdx % Math.min(ids.length, 4)];
      }

      const res = await nativeFetchJson(
        buildQuery(src.apiUrl, { ac: 'videolist', t: typeId, pg }),
        { timeoutMs: 5500, cacheTtlMs: 4 * 60 * 1000 }
      );
      const out: UnifiedMediaItem[] = [];
      for (const raw of res.list || []) {
        if (isBlocked(`${raw.vod_name || ''} ${raw.type_name || ''}`, db.settings))
          continue;
        const item = mapCmsVod(raw, src);
        if (category !== 'all') item.category = category;
        if (!item.routes || item.routes.length === 0) continue;
        if (
          hasStrictFilter &&
          !matchesCatalogFilters(item, {
            genre: filters?.genre,
            area: filters?.area,
            year: filters?.year,
          })
        ) {
          continue;
        }
        out.push(item);
      }
      return out;
    };

    const jobs: Array<Promise<UnifiedMediaItem[]>> = [];
    active.forEach((src, idx) => {
      jobs.push(fetchSourcePage(src, page, idx));
      if (hasStrictFilter && idx < 4) {
        jobs.push(fetchSourcePage(src, page + 1, idx));
      }
    });

    const settled = await Promise.allSettled(jobs);

    const lists = settled
      .filter(
        (r): r is PromiseFulfilledResult<UnifiedMediaItem[]> =>
          r.status === 'fulfilled'
      )
      .map((r) => r.value);
    const merged: UnifiedMediaItem[] = [];
    const maxLen = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < maxLen; i++) {
      for (const l of lists) if (l[i]) merged.push(l[i]);
    }
    const grouped = groupItems(merged);
    const sorted = sortAggregatedGroups(grouped, filters?.sort || 'default');
    return { groups: sorted, page, category };
  },

  async discover() {
    const db = getDb();
    const fetchDouban = async (
      type: string,
      tag: string,
      category: MediaCategory
    ) => {
      try {
        const url = `https://movie.douban.com/j/search_subjects?type=${type}&tag=${encodeURIComponent(
          tag
        )}&page_limit=16&page_start=0`;
        const res = await nativeFetchJson(url, {
          headers: { Referer: 'https://movie.douban.com/' },
          timeoutMs: 5000,
          cacheTtlMs: 15 * 60 * 1000,
        });
        return (res.subjects || []).map((s: any) => ({
          id: String(s.id),
          title: String(s.title || ''),
          rate: String(s.rate || ''),
          cover: String(s.cover || ''),
          url: String(s.url || ''),
          episodes_info: s.episodes_info || '',
          is_new: Boolean(s.is_new),
          category,
        }));
      } catch {
        return [];
      }
    };

    const [doubanTv, doubanMovie, doubanAnime, shortCat] = await Promise.all([
      fetchDouban('tv', '热门', 'tv'),
      fetchDouban('movie', '热门', 'movie'),
      fetchDouban('tv', '日本动画', 'anime'),
      this.catalog('short', 1, 'all'),
    ]);

    return {
      doubanTv,
      doubanMovie,
      doubanAnime,
      shortDramas: shortCat.groups.slice(0, 16),
      recommendations: db.recommendations.slice(0, 6),
      activeRooms: [],
    };
  },

  async calendar() {
    const now = new Date();
    const todayDow = ((now.getDay() + 6) % 7) + 1;
    const dayMap = new Map<number, any>();
    for (let dow = 1; dow <= 7; dow++) {
      const d = new Date(now);
      d.setDate(now.getDate() + (dow - todayDow));
      dayMap.set(dow, {
        dayOfWeek: dow,
        date: `${d.getMonth() + 1}-${d.getDate()}`,
        isToday: dow === todayDow,
        episodes: [],
      });
    }

    const urls = [
      {
        region: '番剧' as const,
        url: 'https://api.bilibili.com/pgc/web/timeline?types=1&before=6&after=1',
      },
      {
        region: '国创' as const,
        url: 'https://api.bilibili.com/pgc/web/timeline?types=4&before=6&after=1',
      },
    ];

    const fetchBgm = async (): Promise<any[]> => {
      for (const u of [
        'https://api.bgmapi.com/calendar',
        'https://api.bgm.tv/calendar',
      ]) {
        try {
          const data = await nativeFetchJson<any[]>(u, {
            timeoutMs: 5500,
            cacheTtlMs: 25 * 60 * 1000,
          });
          if (Array.isArray(data) && data.length > 0) return data;
        } catch {
          // try next mirror
        }
      }
      return [];
    };

    const [bgmDays, settled] = await Promise.all([
      fetchBgm(),
      Promise.allSettled(
        urls.map(async (u) => ({
          region: u.region,
          res: await nativeFetchJson(u.url, {
            headers: { Referer: 'https://www.bilibili.com/' },
            timeoutMs: 5000,
            cacheTtlMs: 15 * 60 * 1000,
          }),
        }))
      ),
    ]);

    for (const st of settled) {
      if (st.status !== 'fulfilled') continue;
      const { region, res } = st.value;
      for (const d of res.result || []) {
        const dow = Number(d.day_of_week) || 1;
        const target = dayMap.get(dow);
        if (!target) continue;
        if (d.date) target.date = d.date;
        if (d.is_today) target.isToday = true;
        for (const ep of d.episodes || []) {
          const title = String(ep.title || '').trim();
          if (!title) continue;
          const norm = normalizeTitle(title);
          if (target.episodes.some((e: any) => normalizeTitle(e.title) === norm))
            continue;
          target.episodes.push({
            id: `${region}-${ep.season_id || ep.episode_id || title}`,
            title,
            cover: String(ep.square_cover || ep.cover || '').replace(
              /^http:\/\//i,
              'https://'
            ),
            pubIndex: String(ep.pub_index || ''),
            pubTime: String(ep.pub_time || ''),
            region,
          });
        }
      }
    }

    for (const d of bgmDays) {
      const dow = Number(d?.weekday?.id) || 0;
      const target = dayMap.get(dow);
      if (!target) continue;
      for (const item of d.items || []) {
        const cnTitle = String(item.name_cn || '').trim();
        const origTitle = String(item.name || '').trim();
        const title = cnTitle || origTitle;
        if (!title) continue;
        const score =
          item.rating?.score && Number(item.rating.score) > 0
            ? Number(item.rating.score).toFixed(1)
            : undefined;
        const rawCover = String(
          item.images?.common || item.images?.large || item.images?.medium || ''
        ).trim();
        const bgmCover = /lain\.bgm\.tv/i.test(rawCover)
          ? `https://images.weserv.nl/?url=${encodeURIComponent(
              rawCover.replace(/^https?:\/\//i, '')
            )}&w=320&output=webp`
          : rawCover.replace(/^http:\/\//i, 'https://');

        const normTitle = normalizeTitle(title);
        const normOrig = origTitle ? normalizeTitle(origTitle) : '';
        const existing = target.episodes.find((e: any) => {
          const ne = normalizeTitle(e.title);
          return (
            ne === normTitle ||
            (normOrig && ne === normOrig) ||
            (normTitle.length >= 4 && (ne.includes(normTitle) || normTitle.includes(ne)))
          );
        });
        if (existing) {
          if (!existing.score && score) existing.score = score;
          if (!existing.cover && bgmCover) existing.cover = bgmCover;
          continue;
        }
        const hasKana = /[\u3040-\u30ff]/.test(origTitle);
        target.episodes.push({
          id: `bgm-${item.id || normTitle}`,
          title,
          originalTitle: origTitle && origTitle !== title ? origTitle : undefined,
          cover: bgmCover,
          pubIndex: item.air_date ? `开播 ${item.air_date}` : '当季连载中',
          pubTime: '',
          score,
          region: hasKana || !cnTitle || cnTitle !== origTitle ? '番剧' : '国创',
        });
      }
    }

    return {
      days: [1, 2, 3, 4, 5, 6, 7].map((dow) => dayMap.get(dow)!),
    };
  },

  async search(wd: string, category: MediaCategory = 'all') {
    const start = Date.now();
    const db = getDb();
    const active = [...db.sources]
      .sort((a, b) => b.priority - a.priority)
      .filter((s) => s.enabled);

    const settled = await Promise.allSettled(
      active.map(async (src) => {
        if (src.engine === 'kazumi_rule') {
          return searchKazumiOnDevice(src, wd);
        }
        if (!src.apiUrl) return [];
        const res = await nativeFetchJson(
          buildQuery(src.apiUrl, { ac: 'videolist', wd: wd.trim() }),
          { timeoutMs: 5500, cacheTtlMs: 3 * 60 * 1000 }
        );
        const out: UnifiedMediaItem[] = [];
        for (const raw of res.list || []) {
          if (isBlocked(`${raw.vod_name || ''} ${raw.type_name || ''}`, db.settings))
            continue;
          const item = mapCmsVod(raw, src);
          if (item.routes && item.routes.length > 0) out.push(item);
        }
        return out;
      })
    );

    const all: UnifiedMediaItem[] = [];
    for (const r of settled) {
      if (r.status === 'fulfilled') all.push(...r.value);
    }
    const filtered =
      category === 'all' ? all : all.filter((i) => i.category === category);

    return {
      groups: groupItems(filtered),
      rawCount: filtered.length,
      queriedSources: active.length,
      elapsedMs: Date.now() - start,
    };
  },

  async detail(sourceId: string, vodId: string) {
    const db = getDb();
    const targetSrc = db.sources.find((s) => s.id === sourceId);
    if (!targetSrc) throw new Error('未找到对应数据源');

    let detail: UnifiedMediaItem | null = null;
    if (targetSrc.engine === 'kazumi_rule') {
      detail = await detailKazumiOnDevice(targetSrc, vodId);
    } else if (targetSrc.apiUrl) {
      const res = await nativeFetchJson(
        buildQuery(targetSrc.apiUrl, { ac: 'detail', ids: vodId }),
        { timeoutMs: 5500 }
      );
      if (res.list?.[0]) detail = mapCmsVod(res.list[0], targetSrc);
    }
    if (!detail) throw new Error('未找到影片详情');

    const norm = normalizeTitle(detail.title);
    const others = db.sources.filter((s) => s.enabled && s.id !== sourceId);
    const settled = await Promise.allSettled(
      others.map(async (src) => {
        if (src.engine === 'kazumi_rule') {
          const items = await searchKazumiOnDevice(src, detail!.title);
          return items.find((i) => normalizeTitle(i.title) === norm);
        }
        if (!src.apiUrl) return undefined;
        const res = await nativeFetchJson(
          buildQuery(src.apiUrl, { ac: 'videolist', wd: detail!.title }),
          { timeoutMs: 4500 }
        );
        for (const raw of res.list || []) {
          const mapped = mapCmsVod(raw, src);
          if (
            mapped.routes &&
            mapped.routes.length > 0 &&
            (normalizeTitle(mapped.title) === norm ||
              mapped.title.includes(detail!.title))
          ) {
            return mapped;
          }
        }
        return undefined;
      })
    );

    const alternatives: UnifiedMediaItem[] = [detail];
    for (const r of settled) {
      if (r.status === 'fulfilled' && r.value) alternatives.push(r.value);
    }
    return { detail, alternatives };
  },

  async sniff(url: string, referer?: string) {
    if (/\.m3u8(\?|$)/i.test(url)) return { streamUrl: url, type: 'hls' as const };
    if (/\.mp4(\?|$)/i.test(url)) return { streamUrl: url, type: 'mp4' as const };
    const html = await nativeFetchText(url, {
      headers: { Referer: referer || url },
      timeoutMs: 6500,
    });
    const unescaped = html.replace(/\\\//g, '/');
    const m3u8 = unescaped.match(
      /https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+\.m3u8(?:\?[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]*)?/i
    );
    if (m3u8) return { streamUrl: m3u8[0], type: 'hls' as const };
    const mp4 = unescaped.match(
      /https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+\.mp4(?:\?[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]*)?/i
    );
    if (mp4) return { streamUrl: mp4[0], type: 'mp4' as const };
    return { streamUrl: url, type: 'iframe' as const };
  },

  async probeStreams(
    candidates: StreamProbeCandidate[],
    timeoutMs = 2800
  ): Promise<{ results: StreamProbeResult[]; fastest: StreamProbeResult | null }> {
    const schemeOrigin =
      typeof window !== 'undefined' &&
      window.KazeNative?.getPlatformInfo?.()?.startsWith('ios')
        ? 'kazetv-app://appassets.kazetv.local'
        : 'https://appassets.kazetv.local';

    const toProxyUrl = (raw: string) =>
      `${schemeOrigin}/__proxy_stream__?url=${encodeURIComponent(raw)}`;

    const safeList = candidates
      .filter((c) => c && typeof c.url === 'string' && /^https?:\/\//i.test(c.url))
      .slice(0, 10);

    const probeOne = async (
      cand: StreamProbeCandidate
    ): Promise<StreamProbeResult> => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), timeoutMs);
      const start = Date.now();
      const MAX_BYTES = 180 * 1024;
      const MAX_READ_MS = 1250;

      try {
        const isMp4 = /\.mp4(\?|$)/i.test(cand.url);
        const fetchTarget = toProxyUrl(cand.url);
        const res = await fetch(fetchTarget, {
          signal: controller.signal,
          headers: isMp4 ? { Range: `bytes=0-${MAX_BYTES - 1}` } : undefined,
        });
        const latencyMs = Math.max(1, Date.now() - start);
        if (!res.ok && res.status !== 206) {
          throw new Error(`HTTP ${res.status}`);
        }

        let bytes = 0;
        let readElapsed = 1;

        if (isMp4) {
          const readStart = Date.now();
          const reader = res.body?.getReader();
          if (reader) {
            try {
              while (bytes < MAX_BYTES && Date.now() - readStart < MAX_READ_MS) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) bytes += value.byteLength;
              }
            } finally {
              reader.cancel().catch(() => {});
            }
          } else {
            bytes = (await res.arrayBuffer()).byteLength;
          }
          readElapsed = Math.max(1, Date.now() - readStart);
        } else {
          let m3u8 = await res.text();
          if (!m3u8.includes('#EXTM3U')) {
            throw new Error('非有效 M3U8 流');
          }
          const pickLine = (txt: string) =>
            txt
              .split(/\r?\n/)
              .map((l) => l.trim())
              .find((l) => l && !l.startsWith('#')) || '';

          let firstUri = pickLine(m3u8);
          if (firstUri && /\.m3u8(\?|&|$)/i.test(decodeURIComponent(firstUri))) {
            const subUrl =
              firstUri.startsWith('http') || firstUri.startsWith('kazetv-app://')
                ? firstUri
                : new URL(firstUri, fetchTarget).toString();
            const subRes = await fetch(subUrl, { signal: controller.signal });
            if (!subRes.ok) throw new Error(`HTTP ${subRes.status}`);
            m3u8 = await subRes.text();
            firstUri = pickLine(m3u8);
          }

          if (!firstUri) throw new Error('无可用分片');
          const segUrl =
            firstUri.startsWith('http') || firstUri.startsWith('kazetv-app://')
              ? firstUri
              : new URL(firstUri, fetchTarget).toString();

          const readStart = Date.now();
          const segRes = await fetch(segUrl, { signal: controller.signal });
          if (!segRes.ok) throw new Error(`分片 HTTP ${segRes.status}`);
          const reader = segRes.body?.getReader();
          if (reader) {
            try {
              while (bytes < MAX_BYTES && Date.now() - readStart < MAX_READ_MS) {
                const { done, value } = await reader.read();
                if (done) break;
                if (value) bytes += value.byteLength;
              }
            } finally {
              reader.cancel().catch(() => {});
            }
          } else {
            bytes = (await segRes.arrayBuffer()).byteLength;
          }
          readElapsed = Math.max(1, Date.now() - readStart);
        }

        if (bytes <= 0) throw new Error('分片为空');
        const speedBps = Math.round((bytes * 1000) / readElapsed);
        const grade: StreamProbeResult['grade'] =
          speedBps >= 2.2 * 1024 * 1024 && latencyMs <= 900
            ? 'ultra'
            : speedBps >= 800 * 1024 && latencyMs <= 1600
            ? 'fast'
            : speedBps >= 280 * 1024
            ? 'normal'
            : 'slow';
        const score = Math.max(1, Math.round(speedBps / 1024 - latencyMs * 0.45));

        return {
          ...cand,
          ok: true,
          latencyMs,
          speedBps,
          score,
          grade,
        };
      } catch (err: any) {
        return {
          ...cand,
          ok: false,
          latencyMs: Date.now() - start,
          speedBps: 0,
          score: -1,
          grade: 'dead',
          error:
            err?.name === 'AbortError' ? '测速超时' : err?.message || '不可用',
        };
      } finally {
        window.clearTimeout(timer);
      }
    };

    const results = (await Promise.all(safeList.map(probeOne))).sort((a, b) => {
      if (a.ok !== b.ok) return a.ok ? -1 : 1;
      if (b.score !== a.score) return b.score - a.score;
      return a.latencyMs - b.latencyMs;
    });

    return { results, fastest: results.find((r) => r.ok) || null };
  },

  async getSources() {
    return {
      sources: [...getDb().sources].sort((a, b) => b.priority - a.priority),
    };
  },

  async createSource(rule: Partial<VideoSourceRule>) {
    const db = getDb();
    const created: VideoSourceRule = {
      id: rule.id || `src-${Date.now().toString(36)}`,
      name: (rule.name || '新数据源').trim(),
      engine: rule.engine || 'cms_vod',
      enabled: rule.enabled ?? true,
      priority: Number(rule.priority ?? 80),
      tags: rule.tags || ['tv', 'short', 'anime', 'movie'],
      note: rule.note,
      apiUrl: rule.apiUrl,
      kazumi: rule.kazumi,
    };
    db.sources.push(created);
    saveDb();
    return { source: created, sources: (await this.getSources()).sources };
  },

  async updateSource(id: string, patch: Partial<VideoSourceRule>) {
    const db = getDb();
    const idx = db.sources.findIndex((s) => s.id === id);
    if (idx < 0) throw new Error('源不存在');
    db.sources[idx] = { ...db.sources[idx], ...patch, id };
    saveDb();
    return { source: db.sources[idx], sources: (await this.getSources()).sources };
  },

  async deleteSource(id: string) {
    const db = getDb();
    db.sources = db.sources.filter((s) => s.id !== id);
    saveDb();
    return { sources: (await this.getSources()).sources };
  },

  async importSources(content: string) {
    const db = getDb();
    let rules: VideoSourceRule[] = [];
    const trimmed = content.trim();
    if (/^https?:\/\/\S+\.json(\?\S*)?$/i.test(trimmed)) {
      const data = await nativeFetchJson<any>(trimmed, { timeoutMs: 6500 });
      const arr = Array.isArray(data) ? data : [data];
      rules = arr
        .filter((it) => isCommunityRuleObject(it))
        .map((it) => convertCommunityRuleToSource(it, it.name));
    } else {
      rules = parseUniversalImportClient(trimmed);
    }
    if (rules.length === 0) throw new Error('未识别出有效影视源或解析规则');
    for (const r of rules) {
      const idx = db.sources.findIndex((s) => s.id === r.id);
      if (idx >= 0) db.sources[idx] = r;
      else db.sources.push(r);
    }
    saveDb();
    return { importedCount: rules.length, sources: (await this.getSources()).sources };
  },

  async getRuleRepoIndex(repoUrl?: string): Promise<{
    repoBaseUrl: string;
    items: RepoRuleEntry[];
  }> {
    const db = getDb();
    const customBase = normalizeRepoBaseUrl(repoUrl);
    const bases = customBase ? [customBase] : DEFAULT_RULE_REPO_MIRRORS;
    let rawList: any[] | null = null;
    let usedBase = bases[0];
    let lastErr: any = null;

    for (const base of bases) {
      try {
        const res = await nativeFetchJson<any[]>(`${base}index.json`, {
          timeoutMs: 6000,
          cacheTtlMs: 3 * 60 * 1000,
        });
        if (Array.isArray(res)) {
          rawList = res;
          usedBase = base;
          break;
        }
      } catch (e) {
        lastErr = e;
      }
    }
    if (!rawList) {
      throw new Error(lastErr?.message || '无法连接在线规则仓库');
    }

    const items: RepoRuleEntry[] = rawList
      .filter((it) => it && typeof it.name === 'string')
      .map((it) => {
        const rName = String(it.name).trim();
        const match = db.sources.find(
          (s) =>
            s.engine === 'kazumi_rule' &&
            (s.repoRuleName?.toLowerCase() === rName.toLowerCase() ||
              s.kazumi?.name?.toLowerCase() === rName.toLowerCase())
        );
        const installedVersion =
          match?.ruleVersion || match?.kazumi?.version || undefined;
        const remoteVersion = String(it.version || '1.0');
        return {
          name: rName,
          version: remoteVersion,
          useNativePlayer: Boolean(it.useNativePlayer ?? true),
          antiCrawlerEnabled: Boolean(it.antiCrawlerEnabled),
          author: String(it.author || ''),
          lastUpdate: Number(it.lastUpdate) || undefined,
          installed: Boolean(match),
          installedVersion,
          hasUpdate: Boolean(
            match && compareRuleVersions(remoteVersion, installedVersion) > 0
          ),
        };
      });

    return { repoBaseUrl: usedBase, items };
  },

  async installRepoRules(names: string[], repoUrl?: string) {
    const db = getDb();
    const customBase = normalizeRepoBaseUrl(repoUrl);
    const bases = customBase ? [customBase] : DEFAULT_RULE_REPO_MIRRORS;
    const installedNames: string[] = [];
    const failedNames: string[] = [];

    for (const rName of names) {
      let ok = false;
      for (const base of bases) {
        try {
          const raw = await nativeFetchJson<KazumiRuleSchema>(
            `${base}${encodeURIComponent(rName)}.json`,
            { timeoutMs: 6000 }
          );
          if (!isCommunityRuleObject(raw)) continue;
          const converted = convertCommunityRuleToSource(raw, rName);
          const idx = db.sources.findIndex(
            (s) =>
              s.engine === 'kazumi_rule' &&
              (s.repoRuleName?.toLowerCase() === rName.toLowerCase() ||
                s.kazumi?.name?.toLowerCase() === rName.toLowerCase())
          );
          if (idx >= 0) {
            db.sources[idx] = {
              ...converted,
              id: db.sources[idx].id,
              enabled: db.sources[idx].enabled,
            };
          } else {
            db.sources.push(converted);
          }
          ok = true;
          installedNames.push(rName);
          break;
        } catch {
          // try next mirror
        }
      }
      if (!ok) failedNames.push(rName);
    }
    saveDb();
    return {
      installedCount: installedNames.length,
      installedNames,
      failedNames,
      sources: (await this.getSources()).sources,
    };
  },

  async updateAllRepoRules(repoUrl?: string) {
    const idx = await this.getRuleRepoIndex(repoUrl);
    const toUpdate = idx.items
      .filter((it) => it.installed && it.hasUpdate)
      .map((it) => it.name);
    if (toUpdate.length === 0) {
      return {
        updatedCount: 0,
        totalChecked: idx.items.length,
        sources: (await this.getSources()).sources,
      };
    }
    const res = await this.installRepoRules(toUpdate, repoUrl);
    return {
      updatedCount: res.installedCount,
      totalChecked: idx.items.length,
      sources: res.sources,
    };
  },

  async resetSources() {
    const db = getDb();
    db.sources = DEFAULT_SOURCES.map((s) => ({ ...s }));
    saveDb();
    return { sources: (await this.getSources()).sources };
  },

  async testSource(id: string) {
    const db = getDb();
    const src = db.sources.find((s) => s.id === id);
    if (!src) throw new Error('源不存在');
    const start = Date.now();
    try {
      if (src.engine === 'kazumi_rule') {
        await nativeFetchText(src.kazumi!.baseURL, { timeoutMs: 4500 });
      } else {
        await nativeFetchJson(buildQuery(src.apiUrl!, { ac: 'list', pg: 1 }), {
          timeoutMs: 4500,
        });
      }
      const latencyMs = Date.now() - start;
      src.latencyMs = latencyMs;
      saveDb();
      return { id, ok: true, latencyMs, message: '正常' };
    } catch (e: any) {
      src.latencyMs = -1;
      saveDb();
      return { id, ok: false, latencyMs: -1, message: e?.message || '超时' };
    }
  },

  async testAllSources() {
    const db = getDb();
    const results = await Promise.all(db.sources.map((s) => this.testSource(s.id)));
    return { results, sources: (await this.getSources()).sources };
  },

  async createProfile(name: string, emoji: string, avatarColor: string) {
    const db = getDb();
    const profile: UserProfile = {
      id: `u-${Date.now().toString(36)}`,
      name: name.trim(),
      emoji,
      avatarColor,
      role: 'friend',
      createdAt: new Date().toISOString(),
    };
    db.profiles.push(profile);
    saveDb();
    return { profile, profiles: db.profiles };
  },

  async deleteProfile(id: string) {
    const db = getDb();
    if (id !== 'owner') db.profiles = db.profiles.filter((p) => p.id !== id);
    saveDb();
    return { profiles: db.profiles };
  },

  async getFavorites(profileId: string) {
    return {
      favorites: getDb().favorites.filter((f) => f.profileId === profileId),
    };
  },

  async toggleFavorite(payload: Omit<FavoriteItem, 'addedAt'>) {
    const db = getDb();
    const idx = db.favorites.findIndex(
      (f) => f.profileId === payload.profileId && f.title === payload.title
    );
    let favorited = false;
    if (idx >= 0) {
      db.favorites.splice(idx, 1);
    } else {
      db.favorites.unshift({ ...payload, addedAt: new Date().toISOString() });
      favorited = true;
    }
    saveDb();
    return {
      favorited,
      list: db.favorites.filter((f) => f.profileId === payload.profileId),
    };
  },

  async getHistory(profileId: string) {
    return {
      history: getDb().history.filter((h) => h.profileId === profileId),
    };
  },

  async saveHistory(payload: Omit<WatchHistoryItem, 'updatedAt'>) {
    const db = getDb();
    const idx = db.history.findIndex(
      (h) => h.profileId === payload.profileId && h.title === payload.title
    );
    const item: WatchHistoryItem = {
      ...payload,
      updatedAt: new Date().toISOString(),
    };
    if (idx >= 0) db.history[idx] = item;
    else db.history.unshift(item);
    saveDb();
    return { item };
  },

  async clearHistory(profileId: string) {
    const db = getDb();
    db.history = db.history.filter((h) => h.profileId !== profileId);
    saveDb();
    return { ok: true };
  },

  async getDanmaku(mediaKey: string, episodeIndex: number) {
    return {
      danmaku: getDb().danmaku.filter(
        (d) =>
          (d.mediaKey === mediaKey && d.episodeIndex === episodeIndex) ||
          d.mediaKey === '__global_welcome__'
      ),
    };
  },

  async sendDanmaku(payload: Omit<DanmakuItem, 'id' | 'createdAt'>) {
    const db = getDb();
    const item: DanmakuItem = {
      ...payload,
      id: `dm-${Date.now().toString(36)}`,
      createdAt: new Date().toISOString(),
    };
    db.danmaku.push(item);
    saveDb();
    return { item };
  },

  async getRecommendations() {
    return { recommendations: getDb().recommendations };
  },

  async addRecommendation(
    payload: Omit<RecommendationPost, 'id' | 'likes' | 'createdAt'>
  ) {
    const db = getDb();
    const post: RecommendationPost = {
      ...payload,
      id: `rec-${Date.now().toString(36)}`,
      likes: [payload.profileId],
      createdAt: new Date().toISOString(),
    };
    db.recommendations.unshift(post);
    saveDb();
    return { post, recommendations: db.recommendations };
  },

  async likeRecommendation(id: string, profileId: string) {
    const db = getDb();
    const post = db.recommendations.find((r) => r.id === id) || null;
    if (post) {
      if (post.likes.includes(profileId))
        post.likes = post.likes.filter((p) => p !== profileId);
      else post.likes.push(profileId);
      saveDb();
    }
    return { post: post!, recommendations: db.recommendations };
  },

  async deleteRecommendation(id: string) {
    const db = getDb();
    db.recommendations = db.recommendations.filter((r) => r.id !== id);
    saveDb();
    return { recommendations: db.recommendations };
  },

  async getRooms() {
    return { rooms: [] };
  },

  async createRoom() {
    throw new Error(
      '安卓本机独立模式下无需服务器即可看片；如需「好友一起看」联机放映室，请先在「源与规则」中填写共享服务器地址！'
    );
  },

  async updateSettings(patch: Partial<PlatformSettings>) {
    const db = getDb();
    const nextWd: WebDavSyncConfig = {
      ...(db.settings.webdav || DEFAULT_SETTINGS.webdav!),
      ...(patch.webdav || {}),
    };
    if (patch.webdav && !patch.webdav.password) {
      nextWd.password = db.settings.webdav?.password || '';
    }
    db.settings = { ...db.settings, ...patch, webdav: nextWd };
    saveDb();
    return {
      settings: {
        siteName: db.settings.siteName,
        announcement: db.settings.announcement,
        safeFilter: db.settings.safeFilter,
        blockedKeywords: db.settings.blockedKeywords,
        defaultProxyStream: db.settings.defaultProxyStream,
        requireAccessCode: false,
        webdav: {
          ...nextWd,
          password: '',
          hasPassword: Boolean(nextWd.password),
        },
      },
    };
  },

  // ==================== 安卓本机 ↔ Windows 电脑局域网 & WebDAV 多端同步 ====================
  async exportSync(): Promise<{ snapshot: SyncSnapshot }> {
    const db = getDb();
    return {
      snapshot: {
        version: '1.1.0',
        exportedAt: new Date().toISOString(),
        deviceLabel: 'MintBox-Mobile',
        profiles: db.profiles,
        favorites: db.favorites,
        history: db.history,
        sources: db.sources,
        recommendations: db.recommendations,
        danmaku: db.danmaku,
      },
    };
  },

  async importSync(
    snapshot: Partial<SyncSnapshot>,
    mode: 'merge' | 'replace' = 'merge'
  ) {
    const db = getDb();
    const local = (await this.exportSync()).snapshot;
    if (mode === 'replace') {
      if (Array.isArray(snapshot.profiles) && snapshot.profiles.length > 0)
        db.profiles = snapshot.profiles;
      if (Array.isArray(snapshot.favorites)) db.favorites = snapshot.favorites;
      if (Array.isArray(snapshot.history)) db.history = snapshot.history;
      if (Array.isArray(snapshot.sources) && snapshot.sources.length > 0)
        db.sources = snapshot.sources;
      if (Array.isArray(snapshot.recommendations))
        db.recommendations = snapshot.recommendations;
      if (Array.isArray(snapshot.danmaku)) db.danmaku = snapshot.danmaku;
      saveDb();
      return {
        ok: true,
        stats: {
          favoritesTotal: db.favorites.length,
          historyTotal: db.history.length,
          sourcesTotal: db.sources.length,
          profilesTotal: db.profiles.length,
          syncedAt: new Date().toISOString(),
        },
      };
    }

    const { merged, stats } = mergeSyncSnapshots(local, snapshot);
    db.profiles = merged.profiles;
    db.favorites = merged.favorites;
    db.history = merged.history;
    db.sources = merged.sources;
    db.recommendations = merged.recommendations;
    db.danmaku = merged.danmaku;
    saveDb();
    return { ok: true, stats, snapshot: merged };
  },

  async peerPullPush(peerUrl: string, accessCode = '') {
    const cleanUrl =
      peerUrl.trim().replace(/\/+$/, '') + '/api/sync/peer-merge';
    const localSnap = (await this.exportSync()).snapshot;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json; charset=UTF-8',
    };
    if (accessCode) headers['x-access-code'] = accessCode;

    const respTxt = await nativeFetchText(cleanUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify({ snapshot: localSnap }),
      timeoutMs: 10000,
    });
    const parsed = JSON.parse(respTxt);
    if (!parsed?.merged) {
      throw new Error('Windows/服务端返回的同步数据无效');
    }
    const res = await this.importSync(parsed.merged, 'merge');
    return { ok: true, merged: res.snapshot, stats: res.stats };
  },

  async saveWebDavConfig(body: Partial<WebDavSyncConfig>) {
    const db = getDb();
    const cur = db.settings.webdav || DEFAULT_SETTINGS.webdav!;
    const nextCfg: WebDavSyncConfig = {
      enabled: Boolean(body.enabled ?? cur.enabled),
      serverUrl: String(body.serverUrl ?? cur.serverUrl ?? '').trim(),
      username: String(body.username ?? cur.username ?? '').trim(),
      password:
        body.password !== undefined && body.password !== ''
          ? String(body.password)
          : cur.password || '',
      remotePath:
        String(body.remotePath ?? cur.remotePath ?? 'kazetv-sync.json').trim() ||
        'kazetv-sync.json',
      autoSync: Boolean(body.autoSync ?? cur.autoSync),
      lastSyncAt: cur.lastSyncAt,
    };
    db.settings.webdav = nextCfg;
    saveDb();
    return {
      ok: true,
      webdav: {
        ...nextCfg,
        password: '',
        hasPassword: Boolean(nextCfg.password),
      },
    };
  },

  async testWebDav(body: Partial<WebDavSyncConfig>) {
    const cur = getDb().settings.webdav;
    const serverUrl = String(body.serverUrl || cur?.serverUrl || '').trim();
    const username = String(body.username || cur?.username || '').trim();
    const password =
      body.password !== undefined && body.password !== ''
        ? String(body.password)
        : cur?.password || '';
    const remotePath = String(
      body.remotePath || cur?.remotePath || 'kazetv-sync.json'
    )
      .trim()
      .replace(/^\/+/, '');
    if (!serverUrl || !username) {
      return { ok: false, message: '请填写 WebDAV 地址与账号' };
    }
    const auth = 'Basic ' + btoa(unescape(encodeURIComponent(`${username}:${password}`)));
    const fileUrl = serverUrl.replace(/\/+$/, '') + '/' + remotePath;
    try {
      await nativeFetchText(fileUrl, {
        method: 'GET',
        headers: { Authorization: auth },
        timeoutMs: 8000,
      });
      return { ok: true, message: 'WebDAV 连接与认证成功（已检测到云端同步文件）✓' };
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('404')) {
        return {
          ok: true,
          message: 'WebDAV 认证成功（云端首次同步时将自动创建备份文件）✓',
        };
      }
      if (msg.includes('401') || msg.includes('403')) {
        return { ok: false, message: 'WebDAV 账号或应用密码错误 (401/403)' };
      }
      return { ok: false, message: `连接异常: ${msg}` };
    }
  },

  async syncWebDav(
    action: 'merge' | 'push' | 'pull',
    body: Partial<WebDavSyncConfig> = {}
  ) {
    const db = getDb();
    const cur = db.settings.webdav;
    const cfg: WebDavSyncConfig = {
      enabled: Boolean(body.enabled ?? cur?.enabled ?? true),
      serverUrl: String(body.serverUrl || cur?.serverUrl || '').trim(),
      username: String(body.username || cur?.username || '').trim(),
      password:
        body.password !== undefined && body.password !== ''
          ? String(body.password)
          : cur?.password || '',
      remotePath: String(
        body.remotePath || cur?.remotePath || 'kazetv-sync.json'
      )
        .trim()
        .replace(/^\/+/, ''),
      autoSync: Boolean(body.autoSync ?? cur?.autoSync ?? false),
    };
    if (!cfg.serverUrl || !cfg.username) {
      throw new Error('请先填写 WebDAV 地址与账号');
    }
    const auth =
      'Basic ' +
      btoa(unescape(encodeURIComponent(`${cfg.username}:${cfg.password || ''}`)));
    const fileUrl = cfg.serverUrl.replace(/\/+$/, '') + '/' + cfg.remotePath;

    const pullRemote = async (): Promise<SyncSnapshot | null> => {
      try {
        const txt = await nativeFetchText(fileUrl, {
          method: 'GET',
          headers: { Authorization: auth },
          timeoutMs: 10000,
        });
        return JSON.parse(txt.trim().replace(/^\uFEFF/, '')) as SyncSnapshot;
      } catch (e: any) {
        if (String(e?.message || '').includes('404')) return null;
        throw e;
      }
    };

    const pushRemote = async (snap: SyncSnapshot) => {
      await nativeFetchText(fileUrl, {
        method: 'PUT',
        headers: {
          Authorization: auth,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: JSON.stringify(snap, null, 2),
        timeoutMs: 12000,
      });
    };

    let stats;
    if (action === 'push') {
      const snap = (await this.exportSync()).snapshot;
      await pushRemote(snap);
      stats = {
        favoritesTotal: snap.favorites.length,
        historyTotal: snap.history.length,
        sourcesTotal: snap.sources.length,
        profilesTotal: snap.profiles.length,
        syncedAt: new Date().toISOString(),
      };
    } else if (action === 'pull') {
      const remote = await pullRemote();
      if (!remote) throw new Error('云端尚无同步备份，请先执行双向同步或上传');
      stats = (await this.importSync(remote, 'replace')).stats;
    } else {
      const remote = await pullRemote();
      if (remote) {
        const mergedRes = await this.importSync(remote, 'merge');
        await pushRemote(mergedRes.snapshot!);
        stats = mergedRes.stats;
      } else {
        const snap = (await this.exportSync()).snapshot;
        await pushRemote(snap);
        stats = {
          favoritesTotal: snap.favorites.length,
          historyTotal: snap.history.length,
          sourcesTotal: snap.sources.length,
          profilesTotal: snap.profiles.length,
          syncedAt: new Date().toISOString(),
        };
      }
    }

    cfg.lastSyncAt = stats.syncedAt;
    db.settings.webdav = cfg;
    saveDb();
    return {
      ok: true,
      stats,
      webdav: {
        ...cfg,
        password: '',
        hasPassword: Boolean(cfg.password),
      },
    };
  },

  // ==================== 安卓原生离线下载桥接 ====================
  async getDownloads(): Promise<{
    downloads: DownloadTaskItem[];
    downloadsDir: string;
  }> {
    if (!window.KazeNative?.listDownloads) {
      return { downloads: [], downloadsDir: '' };
    }
    return JSON.parse(window.KazeNative.listDownloads());
  },

  async enqueueDownloads(items: any[]) {
    const created: DownloadTaskItem[] = [];
    if (window.KazeNative?.enqueueDownload) {
      for (const it of items) {
        let streamUrl = String(it.sourceUrl || '').trim();
        if (!/\.(m3u8|mp4)(\?|$)/i.test(streamUrl)) {
          const sniffed = await this.sniff(streamUrl, it.referer);
          if (sniffed.type === 'iframe') {
            throw new Error('该线路为网页嵌套源，请切换至直链/M3U8源后下载');
          }
          streamUrl = sniffed.streamUrl;
        }
        const raw = window.KazeNative.enqueueDownload(
          JSON.stringify({ ...it, sourceUrl: streamUrl })
        );
        const parsed = JSON.parse(raw);
        if (parsed?.id) created.push(parsed);
      }
    }
    const all = await this.getDownloads();
    return { created, downloads: all.downloads };
  },

  async retryDownload(id: string) {
    if (window.KazeNative?.retryDownload) {
      window.KazeNative.retryDownload(id);
    }
    const all = await this.getDownloads();
    return { downloads: all.downloads };
  },

  async deleteDownload(id: string) {
    if (window.KazeNative?.deleteDownload) {
      window.KazeNative.deleteDownload(id);
    }
    const all = await this.getDownloads();
    return { downloads: all.downloads };
  },

  async setDownloadDir(dir: string): Promise<{
    ok: boolean;
    downloadsDir: string;
  }> {
    if (window.KazeNative?.setDownloadDir) {
      const parsed = JSON.parse(window.KazeNative.setDownloadDir(dir));
      if (!parsed.ok) throw new Error(parsed.error || '设置下载文件夹失败');
      return { ok: true, downloadsDir: parsed.downloadsDir };
    }
    throw new Error('当前环境不支持修改本地存储目录');
  },

  async openOrExportDownload(taskId?: string): Promise<{
    ok: boolean;
    message?: string;
    path?: string;
  }> {
    if (taskId && window.KazeNative?.exportDownloadToPublic) {
      const raw = window.KazeNative.exportDownloadToPublic(taskId);
      try {
        return JSON.parse(raw);
      } catch {
        return { ok: true, message: raw };
      }
    }
    return {
      ok: true,
      message:
        '安卓下载视频缓存在内部空间，点击单集「导出到手机下载」即可导出至系统 Download/MintBox',
    };
  },
};
