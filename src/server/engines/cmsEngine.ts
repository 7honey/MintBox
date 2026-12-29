import {
  selectMatchingClassIds,
  SourceClassEntry,
} from '../../shared/filterUtils';
import {
  EpisodeItem,
  MediaCategory,
  PlatformSettings,
  PlayRoute,
  UnifiedMediaItem,
  VideoSourceRule,
} from '../../shared/types';
import { fetchJson } from './httpClient';

interface CmsClassItem {
  type_id: number | string;
  type_pid?: number | string;
  type_name: string;
}

interface CmsVodRaw {
  vod_id: number | string;
  vod_name: string;
  type_id?: number | string;
  type_name?: string;
  vod_class?: string;
  vod_tag?: string;
  vod_pic?: string;
  vod_remarks?: string;
  vod_year?: string;
  vod_area?: string;
  vod_score?: string;
  vod_douban_score?: string;
  vod_actor?: string;
  vod_director?: string;
  vod_content?: string;
  vod_blurb?: string;
  vod_time?: string;
  vod_play_from?: string;
  vod_play_url?: string;
}

interface CmsResponse {
  code?: number;
  page?: number | string;
  pagecount?: number | string;
  total?: number | string;
  class?: CmsClassItem[];
  list?: CmsVodRaw[];
}

const dynamicCategoryCache = new Map<
  string,
  Partial<Record<MediaCategory, number[]>>
>();
const sourceClassListCache = new Map<string, SourceClassEntry[]>();

export function normalizeCmsUrl(apiUrl: string): string {
  const trimmed = apiUrl.trim();
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

export function buildCmsQueryUrl(
  apiUrl: string,
  params: Record<string, string | number | undefined>
): string {
  const base = apiUrl.trim();
  const hasQuery = base.includes('?');
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  if (!qs) return base;
  return `${base}${hasQuery ? '&' : '?'}${qs}`;
}

export function isBlockedContent(
  text: string,
  settings: PlatformSettings
): boolean {
  if (!settings.safeFilter) return false;
  const lower = text.toLowerCase();
  return settings.blockedKeywords.some((kw) => kw && lower.includes(kw.toLowerCase()));
}

export function inferCategoryFromTypeName(typeName = ''): MediaCategory {
  const t = typeName.trim();
  if (/短剧|爽剧|爽文|微剧|竖屏/.test(t)) return 'short';
  if (/动漫|动画|番|二次元|国创/.test(t)) return 'anime';
  if (/综艺|真人秀|晚会|脱口秀/.test(t)) return 'variety';
  if (/剧|连续剧|国产|大陆|欧美|韩|日|港|台|泰|海外/.test(t) && !/片|电影/.test(t)) {
    return 'tv';
  }
  if (/电影|片|院线|纪录/.test(t)) return 'movie';
  return 'movie';
}

export function stripHtmlTags(raw = ''): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseCmsPlayRoutes(
  playFrom = '',
  playUrl = ''
): PlayRoute[] {
  if (!playUrl) return [];
  const fromParts = playFrom.split('$$$');
  const urlGroups = playUrl.split('$$$');

  const routes: Array<PlayRoute & { isDirectM3u8: boolean }> = [];

  for (let i = 0; i < urlGroups.length; i++) {
    const rawGroup = urlGroups[i]?.trim();
    if (!rawGroup) continue;

    const rawName = (fromParts[i] || `线路 ${i + 1}`).trim();
    const epStrings = rawGroup.split('#').filter(Boolean);
    const episodes: EpisodeItem[] = [];

    for (let j = 0; j < epStrings.length; j++) {
      const seg = epStrings[j].trim();
      if (!seg) continue;
      let epTitle = `第 ${j + 1} 集`;
      let epUrl = seg;
      const dollarIdx = seg.indexOf('$');
      if (dollarIdx >= 0) {
        epTitle = seg.slice(0, dollarIdx).trim() || epTitle;
        epUrl = seg.slice(dollarIdx + 1).trim();
      }
      if (/^https?:\/\//i.test(epUrl)) {
        const isDirect = /\.(m3u8|mp4)(\?|$)/i.test(epUrl);
        episodes.push({
          title: epTitle,
          url: epUrl,
          needSniff: !isDirect,
        });
      }
    }

    if (episodes.length > 0) {
      const isDirectM3u8 =
        /m3u8|mp4/i.test(rawName) ||
        episodes.some((e) => /\.(m3u8|mp4)(\?|$)/i.test(e.url));
      routes.push({
        name: isDirectM3u8 && !/m3u8/i.test(rawName) ? `${rawName} (直链)` : rawName,
        episodes,
        isDirectM3u8,
      });
    }
  }

  // Prioritize direct M3U8/MP4 routes first so HTML5 player plays immediately without iframe parsing
  routes.sort((a, b) => Number(b.isDirectM3u8) - Number(a.isDirectM3u8));
  return routes.map(({ name, episodes }) => ({ name, episodes }));
}

function mapRawToUnified(
  raw: CmsVodRaw,
  source: VideoSourceRule
): UnifiedMediaItem {
  const typeName = raw.type_name || '';
  const category = inferCategoryFromTypeName(typeName);
  const score =
    raw.vod_douban_score && Number(raw.vod_douban_score) > 0
      ? String(raw.vod_douban_score)
      : raw.vod_score && Number(raw.vod_score) > 0
      ? String(raw.vod_score)
      : undefined;

  const routes = parseCmsPlayRoutes(raw.vod_play_from, raw.vod_play_url);
  const rawTags = `${raw.vod_class || ''},${raw.vod_tag || ''}`
    .split(/[,，/|\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const tags = Array.from(new Set(rawTags)).slice(0, 8);

  return {
    uid: `${source.id}:${raw.vod_id}`,
    sourceId: source.id,
    sourceName: source.name,
    engine: 'cms_vod',
    vodId: String(raw.vod_id),
    title: (raw.vod_name || '未命名影片').trim(),
    category,
    subCategory: typeName || undefined,
    cover: (raw.vod_pic || '').trim(),
    remarks: (raw.vod_remarks || '').trim() || undefined,
    year: (raw.vod_year || '').trim() || undefined,
    area: (raw.vod_area || '').trim() || undefined,
    score,
    tags: tags.length > 0 ? tags : undefined,
    actors: (raw.vod_actor || '').trim() || undefined,
    director: (raw.vod_director || '').trim() || undefined,
    description: stripHtmlTags(raw.vod_content || raw.vod_blurb || ''),
    updatedAt: raw.vod_time,
    routes: routes.length > 0 ? routes : undefined,
  };
}

export async function fetchCmsClassEntries(
  source: VideoSourceRule,
  settings: PlatformSettings
): Promise<SourceClassEntry[]> {
  const cached = sourceClassListCache.get(source.id);
  if (cached) return cached;
  if (!source.apiUrl) return [];

  try {
    const url = buildCmsQueryUrl(source.apiUrl, { ac: 'list', pg: 1 });
    const data = await fetchJson<CmsResponse>(url, {
      timeoutMs: 4500,
      cacheTtlMs: 30 * 60 * 1000,
    });
    const entries: SourceClassEntry[] = [];
    for (const cls of data.class || []) {
      const name = String(cls.type_name || '').trim();
      if (!name || isBlockedContent(name, settings)) continue;
      const idNum = Number(cls.type_id);
      if (!Number.isNaN(idNum)) {
        entries.push({ type_id: idNum, type_name: name });
      }
    }
    sourceClassListCache.set(source.id, entries);
    return entries;
  } catch {
    return [];
  }
}

export async function resolveCmsCategoryIds(
  source: VideoSourceRule,
  settings: PlatformSettings
): Promise<Partial<Record<MediaCategory, number[]>>> {
  if (source.categoryMap && Object.keys(source.categoryMap).length > 0) {
    return source.categoryMap;
  }
  const cached = dynamicCategoryCache.get(source.id);
  if (cached) return cached;
  if (!source.apiUrl) return {};

  try {
    const url = buildCmsQueryUrl(source.apiUrl, { ac: 'list', pg: 1 });
    const data = await fetchJson<CmsResponse>(url, {
      timeoutMs: 4500,
      cacheTtlMs: 30 * 60 * 1000,
    });
    const map: Partial<Record<MediaCategory, number[]>> = {
      tv: [],
      short: [],
      anime: [],
      movie: [],
      variety: [],
    };
    for (const cls of data.class || []) {
      const name = cls.type_name || '';
      if (isBlockedContent(name, settings)) continue;
      const cat = inferCategoryFromTypeName(name);
      const idNum = Number(cls.type_id);
      if (!Number.isNaN(idNum) && map[cat]) {
        map[cat]!.push(idNum);
      }
    }
    dynamicCategoryCache.set(source.id, map);
    return map;
  } catch {
    return {};
  }
}

export async function searchCmsSource(
  source: VideoSourceRule,
  keyword: string,
  settings: PlatformSettings
): Promise<UnifiedMediaItem[]> {
  if (!source.apiUrl) return [];
  const url = buildCmsQueryUrl(source.apiUrl, {
    ac: 'videolist',
    wd: keyword.trim(),
  });
  const res = await fetchJson<CmsResponse>(url, {
    timeoutMs: 5500,
    cacheTtlMs: 3 * 60 * 1000,
  });

  const list = res.list || [];
  const results: UnifiedMediaItem[] = [];
  for (const raw of list) {
    const combinedText = `${raw.vod_name || ''} ${raw.type_name || ''}`;
    if (isBlockedContent(combinedText, settings)) continue;
    const item = mapRawToUnified(raw, source);
    if (!item.routes || item.routes.length === 0) continue;
    results.push(item);
  }
  return results;
}

export async function fetchCmsCategoryList(
  source: VideoSourceRule,
  category: MediaCategory,
  page: number,
  settings: PlatformSettings,
  filters?: { genre?: string; area?: string; slotIndex?: number }
): Promise<UnifiedMediaItem[]> {
  if (!source.apiUrl) return [];

  let typeId: number | undefined;
  const hasSubFilter =
    (filters?.genre && filters.genre !== '全部') ||
    (filters?.area && filters.area !== '全部');

  if (hasSubFilter) {
    const entries = await fetchCmsClassEntries(source, settings);
    const matchedIds = selectMatchingClassIds(
      entries,
      category,
      filters?.genre,
      filters?.area
    );
    if (matchedIds.length > 0) {
      const idx = (filters?.slotIndex || 0) % matchedIds.length;
      typeId = matchedIds[idx];
    }
  }

  if (typeId === undefined && category !== 'all') {
    const map = await resolveCmsCategoryIds(source, settings);
    const ids = map[category];
    if (!ids || ids.length === 0) return [];
    // Distribute sub-categories across sources so default catalog feed has diverse genres & regions
    const idx = (filters?.slotIndex || 0) % Math.min(ids.length, 4);
    typeId = ids[idx];
  }

  const url = buildCmsQueryUrl(source.apiUrl, {
    ac: 'videolist',
    t: typeId,
    pg: page,
  });

  const res = await fetchJson<CmsResponse>(url, {
    timeoutMs: 5500,
    cacheTtlMs: 5 * 60 * 1000,
  });

  const list = res.list || [];
  const results: UnifiedMediaItem[] = [];
  for (const raw of list) {
    const combinedText = `${raw.vod_name || ''} ${raw.type_name || ''}`;
    if (isBlockedContent(combinedText, settings)) continue;
    const item = mapRawToUnified(raw, source);
    if (category !== 'all') {
      item.category = category;
    }
    if (!item.routes || item.routes.length === 0) continue;
    results.push(item);
  }
  return results;
}

export async function fetchCmsDetail(
  source: VideoSourceRule,
  vodId: string
): Promise<UnifiedMediaItem | null> {
  if (!source.apiUrl) return null;
  const url = buildCmsQueryUrl(source.apiUrl, {
    ac: 'detail',
    ids: vodId,
  });
  const res = await fetchJson<CmsResponse>(url, {
    timeoutMs: 5500,
    cacheTtlMs: 5 * 60 * 1000,
  });
  const raw = res.list?.[0];
  if (!raw) return null;
  return mapRawToUnified(raw, source);
}

export async function checkCmsSourceLatency(
  source: VideoSourceRule
): Promise<{ ok: boolean; latencyMs: number; total?: number; message: string }> {
  if (!source.apiUrl) {
    return { ok: false, latencyMs: -1, message: '缺少 apiUrl' };
  }
  const start = Date.now();
  try {
    const url = buildCmsQueryUrl(source.apiUrl, { ac: 'list', pg: 1 });
    const res = await fetchJson<CmsResponse>(url, { timeoutMs: 4500 });
    const latencyMs = Date.now() - start;
    if (Array.isArray(res.list)) {
      return {
        ok: true,
        latencyMs,
        total: Number(res.total) || res.list.length,
        message: `正常 (${res.total || res.list.length} 部资源)`,
      };
    }
    return { ok: false, latencyMs, message: '返回 JSON 结构不含 list' };
  } catch (err: any) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err?.message || '连接超时或不可达',
    };
  }
}
