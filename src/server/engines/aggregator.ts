import {
  CatalogFilterOptions,
  matchesCatalogFilters,
  sortAggregatedGroups,
} from '../../shared/filterUtils';
import {
  AggregatedMediaGroup,
  MediaCategory,
  PlatformSettings,
  UnifiedMediaItem,
  VideoSourceRule,
} from '../../shared/types';
import {
  checkCmsSourceLatency,
  fetchCmsCategoryList,
  fetchCmsDetail,
  searchCmsSource,
} from './cmsEngine';
import { fetchJson } from './httpClient';
import {
  checkKazumiRuleLatency,
  fetchKazumiDetail,
  searchKazumiRule,
} from './kazumiEngine';

export function normalizeMediaTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[\s·•:：,，.。!！?？\-_~～()（）【】[\]《》<>]/g, '')
    .replace(/(国语|粤语|高清|超清|蓝光|中字|未删减|完整版|全集|hd|bd|1080p|4k)$/i, '')
    .trim();
}

export function groupAggregatedItems(
  items: UnifiedMediaItem[]
): AggregatedMediaGroup[] {
  const map = new Map<string, AggregatedMediaGroup>();

  for (const item of items) {
    const normKey = normalizeMediaTitle(item.title) || item.uid;
    const existing = map.get(normKey);

    if (!existing) {
      map.set(normKey, {
        groupKey: normKey,
        title: item.title,
        cover: item.cover,
        category: item.category,
        subCategory: item.subCategory,
        remarks: item.remarks,
        year: item.year,
        area: item.area,
        score: item.score,
        tags: item.tags,
        updatedAt: item.updatedAt,
        primary: item,
        sources: [
          {
            sourceId: item.sourceId,
            sourceName: item.sourceName,
            vodId: item.vodId,
            uid: item.uid,
            remarks: item.remarks,
            engine: item.engine,
          },
        ],
      });
    } else {
      // Upgrade cover/score/remarks/year/area if current primary lacks them
      if (!existing.cover && item.cover) existing.cover = item.cover;
      if (!existing.score && item.score) existing.score = item.score;
      if (!existing.remarks && item.remarks) existing.remarks = item.remarks;
      if (!existing.year && item.year) existing.year = item.year;
      if (!existing.area && item.area) existing.area = item.area;
      if (item.tags && item.tags.length > 0) {
        existing.tags = Array.from(
          new Set([...(existing.tags || []), ...item.tags])
        ).slice(0, 8);
      }
      if (
        item.updatedAt &&
        (!existing.updatedAt || item.updatedAt > existing.updatedAt)
      ) {
        existing.updatedAt = item.updatedAt;
      }

      const alreadyHasSource = existing.sources.some(
        (s) => s.sourceId === item.sourceId && s.vodId === item.vodId
      );
      if (!alreadyHasSource) {
        existing.sources.push({
          sourceId: item.sourceId,
          sourceName: item.sourceName,
          vodId: item.vodId,
          uid: item.uid,
          remarks: item.remarks,
          engine: item.engine,
        });
      }
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.sources.length - a.sources.length
  );
}

/**
 * 多源并发聚合搜索（Kazumi 核心体验：一次检索，聚合全部启用源）
 */
export async function aggregateSearch(
  sources: VideoSourceRule[],
  keyword: string,
  settings: PlatformSettings,
  categoryFilter: MediaCategory = 'all'
): Promise<{
  groups: AggregatedMediaGroup[];
  rawCount: number;
  queriedSources: number;
  elapsedMs: number;
}> {
  const start = Date.now();
  const activeSources = sources.filter((s) => s.enabled);

  const settled = await Promise.allSettled(
    activeSources.map(async (source) => {
      if (source.engine === 'kazumi_rule') {
        return searchKazumiRule(source, keyword);
      }
      return searchCmsSource(source, keyword, settings);
    })
  );

  const allItems: UnifiedMediaItem[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled' && Array.isArray(res.value)) {
      allItems.push(...res.value);
    }
  }

  const filtered =
    categoryFilter === 'all'
      ? allItems
      : allItems.filter((item) => item.category === categoryFilter);

  const groups = groupAggregatedItems(filtered);

  return {
    groups,
    rawCount: filtered.length,
    queriedSources: activeSources.length,
    elapsedMs: Date.now() - start,
  };
}

/**
 * 获取分类片库瀑布流（支持多源聚合 + 题材/地区/年份多维筛选 + 智能排序）
 */
export async function fetchAggregatedCatalog(
  sources: VideoSourceRule[],
  category: MediaCategory,
  page: number,
  settings: PlatformSettings,
  specificSourceId?: string,
  filters?: Pick<CatalogFilterOptions, 'genre' | 'area' | 'year' | 'sort'>
): Promise<{
  groups: AggregatedMediaGroup[];
  page: number;
  category: MediaCategory;
}> {
  const hasStrictFilter = Boolean(
    (filters?.genre && filters.genre !== '全部') ||
      (filters?.area && filters.area !== '全部') ||
      (filters?.year && filters.year !== '全部')
  );

  let active = sources.filter((s) => s.enabled && s.engine === 'cms_vod');
  if (specificSourceId && specificSourceId !== 'all') {
    active = active.filter((s) => s.id === specificSourceId);
  } else {
    if (category !== 'all') {
      const tagged = active.filter((s) => s.tags.includes(category));
      if (tagged.length > 0) active = tagged;
    }
    // Query more sources in parallel when filtering by genre/area/year so results are rich
    active = active.slice(0, hasStrictFilter ? 8 : 6);
  }

  const jobs: Array<Promise<UnifiedMediaItem[]>> = [];
  active.forEach((src, idx) => {
    jobs.push(
      fetchCmsCategoryList(src, category, page, settings, {
        genre: filters?.genre,
        area: filters?.area,
        slotIndex: idx,
      })
    );
    // When strict year/area/genre filters are active, also fetch page+1 on top 4 sources for denser results
    if (hasStrictFilter && idx < 4) {
      jobs.push(
        fetchCmsCategoryList(src, category, page + 1, settings, {
          genre: filters?.genre,
          area: filters?.area,
          slotIndex: idx,
        })
      );
    }
  });

  const settled = await Promise.allSettled(jobs);

  const merged: UnifiedMediaItem[] = [];
  const lists = settled
    .filter(
      (r): r is PromiseFulfilledResult<UnifiedMediaItem[]> =>
        r.status === 'fulfilled'
    )
    .map((r) => r.value);

  const maxLen = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < maxLen; i++) {
    for (const list of lists) {
      const it = list[i];
      if (!it) continue;
      if (
        hasStrictFilter &&
        !matchesCatalogFilters(it, {
          genre: filters?.genre,
          area: filters?.area,
          year: filters?.year,
        })
      ) {
        continue;
      }
      merged.push(it);
    }
  }

  const grouped = groupAggregatedItems(merged);
  const sorted = sortAggregatedGroups(grouped, filters?.sort || 'default');

  return {
    groups: sorted,
    page,
    category,
  };
}

/**
 * 获取单个源的视频详情 + 自动并发查找同名备选换源列表
 */
export async function fetchMediaDetailWithAlternatives(
  sources: VideoSourceRule[],
  sourceId: string,
  vodId: string,
  settings: PlatformSettings
): Promise<{
  detail: UnifiedMediaItem | null;
  alternatives: UnifiedMediaItem[];
}> {
  const targetSource = sources.find((s) => s.id === sourceId);
  if (!targetSource) {
    return { detail: null, alternatives: [] };
  }

  const detail =
    targetSource.engine === 'kazumi_rule'
      ? await fetchKazumiDetail(targetSource, vodId)
      : await fetchCmsDetail(targetSource, vodId);

  if (!detail) {
    return { detail: null, alternatives: [] };
  }

  // Query other enabled sources for exact/close title match so user can 1-click switch sources!
  const otherSources = sources.filter(
    (s) => s.enabled && s.id !== targetSource.id
  );
  const normTarget = normalizeMediaTitle(detail.title);

  const settled = await Promise.allSettled(
    otherSources.map(async (src) => {
      const items =
        src.engine === 'kazumi_rule'
          ? await searchKazumiRule(src, detail.title)
          : await searchCmsSource(src, detail.title, settings);
      return items.find(
        (it) =>
          normalizeMediaTitle(it.title) === normTarget ||
          it.title.includes(detail.title) ||
          detail.title.includes(it.title)
      );
    })
  );

  const alternatives: UnifiedMediaItem[] = [detail];
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value) {
      alternatives.push(r.value);
    }
  }

  return { detail, alternatives };
}

export async function testSourceHealth(source: VideoSourceRule) {
  if (source.engine === 'kazumi_rule') {
    return checkKazumiRuleLatency(source);
  }
  return checkCmsSourceLatency(source);
}

/**
 * 国内直连豆瓣实时榜单（热门剧集 / 热门电影 / 日本动画 / 热门综艺 / 豆瓣高分）
 */
export interface DoubanSubjectItem {
  id: string;
  title: string;
  rate: string;
  cover: string;
  url: string;
  episodes_info?: string;
  is_new?: boolean;
  category: MediaCategory;
}

export async function fetchDoubanTrending(
  kind: 'tv' | 'movie' | 'anime' | 'variety'
): Promise<DoubanSubjectItem[]> {
  const queryMap: Record<
    typeof kind,
    { type: string; tag: string; category: MediaCategory }
  > = {
    tv: { type: 'tv', tag: '热门', category: 'tv' },
    movie: { type: 'movie', tag: '热门', category: 'movie' },
    anime: { type: 'tv', tag: '日本动画', category: 'anime' },
    variety: { type: 'tv', tag: '综艺', category: 'variety' },
  };

  const cfg = queryMap[kind];
  const url = `https://movie.douban.com/j/search_subjects?type=${cfg.type}&tag=${encodeURIComponent(
    cfg.tag
  )}&page_limit=16&page_start=0`;

  try {
    const res = await fetchJson<{ subjects?: any[] }>(url, {
      headers: {
        Referer: 'https://movie.douban.com/',
      },
      timeoutMs: 5000,
      cacheTtlMs: 20 * 60 * 1000,
    });
    return (res.subjects || []).map((s) => ({
      id: String(s.id),
      title: String(s.title || ''),
      rate: String(s.rate || ''),
      cover: String(s.cover || ''),
      url: String(s.url || ''),
      episodes_info: s.episodes_info || '',
      is_new: Boolean(s.is_new),
      category: cfg.category,
    }));
  } catch {
    return [];
  }
}

/**
 * 国内直连 Bangumi (api.bgmapi.com 镜像 + api.bgm.tv) & Bilibili (番剧 + 国创) 双源融合完整每日新番放送表
 */
export interface AnimeCalendarDay {
  dayOfWeek: number; // 1 (Mon) .. 7 (Sun)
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

function normalizeBgmCover(rawUrl = ''): string {
  const clean = rawUrl.trim();
  if (!clean) return '';
  if (/lain\.bgm\.tv/i.test(clean)) {
    const stripped = clean.replace(/^https?:\/\//i, '');
    return `https://images.weserv.nl/?url=${encodeURIComponent(stripped)}&w=320&output=webp`;
  }
  return clean.replace(/^http:\/\//i, 'https://');
}

function calcWeekDateLabels(): Record<number, { date: string; isToday: boolean }> {
  const now = new Date();
  const todayDow = ((now.getDay() + 6) % 7) + 1; // 1=Mon .. 7=Sun
  const out: Record<number, { date: string; isToday: boolean }> = {};
  for (let dow = 1; dow <= 7; dow++) {
    const d = new Date(now);
    d.setDate(now.getDate() + (dow - todayDow));
    out[dow] = {
      date: `${d.getMonth() + 1}-${d.getDate()}`,
      isToday: dow === todayDow,
    };
  }
  return out;
}

async function fetchBangumiCalendarRaw(): Promise<any[]> {
  const mirrors = [
    'https://api.bgmapi.com/calendar',
    'https://api.bgm.tv/calendar',
  ];
  for (const url of mirrors) {
    try {
      const data = await fetchJson<any[]>(url, {
        headers: {
          'User-Agent': 'MintBox/1.0 (https://github.com/7honey/MintBox)',
          Accept: 'application/json',
        },
        timeoutMs: 5500,
        cacheTtlMs: 25 * 60 * 1000,
      });
      if (Array.isArray(data) && data.length > 0) return data;
    } catch {
      // try next mirror
    }
  }
  return [];
}

export async function fetchDomesticAnimeCalendar(): Promise<AnimeCalendarDay[]> {
  const weekLabels = calcWeekDateLabels();
  const dayMap = new Map<number, AnimeCalendarDay>();
  for (let dow = 1; dow <= 7; dow++) {
    dayMap.set(dow, {
      dayOfWeek: dow,
      date: weekLabels[dow].date,
      isToday: weekLabels[dow].isToday,
      episodes: [],
    });
  }

  const biliUrls = [
    {
      region: '番剧' as const,
      url: 'https://api.bilibili.com/pgc/web/timeline?types=1&before=6&after=1',
    },
    {
      region: '国创' as const,
      url: 'https://api.bilibili.com/pgc/web/timeline?types=4&before=6&after=1',
    },
  ];

  const [bgmDays, biliSettled] = await Promise.all([
    fetchBangumiCalendarRaw(),
    Promise.allSettled(
      biliUrls.map(async ({ region, url }) => {
        const res = await fetchJson<{ code: number; result?: any[] }>(url, {
          headers: { Referer: 'https://www.bilibili.com/' },
          timeoutMs: 5000,
          cacheTtlMs: 20 * 60 * 1000,
        });
        return { region, days: res.result || [] };
      })
    ),
  ]);

  // 1. Add Bilibili first (has crisp domestic covers, exact Beijing pubTime, pubIndex, and 国创!)
  for (const item of biliSettled) {
    if (item.status !== 'fulfilled') continue;
    const { region, days } = item.value;
    for (const d of days) {
      const dow = Number(d.day_of_week) || 1;
      const target = dayMap.get(dow);
      if (!target) continue;
      if (d.date) target.date = d.date;
      if (d.is_today) target.isToday = true;

      for (const ep of d.episodes || []) {
        const title = String(ep.title || '').trim();
        if (!title) continue;
        const norm = normalizeMediaTitle(title);
        if (target.episodes.some((e) => normalizeMediaTitle(e.title) === norm))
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

  // 2. Merge complete Bangumi seasonal airing calendar (~114 shows Mon–Sun!)
  for (const d of bgmDays) {
    const dow = Number(d?.weekday?.id) || 0;
    const target = dayMap.get(dow);
    if (!target) continue;

    for (const item of d.items || []) {
      const cnTitle = String(item.name_cn || '').trim();
      const origTitle = String(item.name || '').trim();
      const title = cnTitle || origTitle;
      if (!title) continue;

      const scoreVal =
        item.rating?.score && Number(item.rating.score) > 0
          ? Number(item.rating.score).toFixed(1)
          : undefined;
      const bgmCover = normalizeBgmCover(
        item.images?.common || item.images?.large || item.images?.medium || ''
      );

      const normTitle = normalizeMediaTitle(title);
      const normOrig = origTitle ? normalizeMediaTitle(origTitle) : '';

      // If already added by Bilibili, enrich with Bangumi score & originalTitle!
      const existing = target.episodes.find((e) => {
        const ne = normalizeMediaTitle(e.title);
        return (
          ne === normTitle ||
          (normOrig && ne === normOrig) ||
          (normTitle.length >= 4 && (ne.includes(normTitle) || normTitle.includes(ne)))
        );
      });

      if (existing) {
        if (!existing.score && scoreVal) existing.score = scoreVal;
        if (!existing.originalTitle && origTitle && origTitle !== existing.title) {
          existing.originalTitle = origTitle;
        }
        if (!existing.cover && bgmCover) existing.cover = bgmCover;
        continue;
      }

      // Infer region lightly (pure Japanese kana/original name vs Chinese-origin donghua)
      const hasKana = /[\u3040-\u30ff]/.test(origTitle);
      const region: '番剧' | '国创' =
        hasKana || !cnTitle || cnTitle !== origTitle ? '番剧' : '国创';

      target.episodes.push({
        id: `bgm-${item.id || normTitle}`,
        title,
        originalTitle: origTitle && origTitle !== title ? origTitle : undefined,
        cover: bgmCover,
        pubIndex: item.air_date ? `开播 ${item.air_date}` : '当季连载中',
        pubTime: '',
        score: scoreVal,
        region,
      });
    }
  }

  return [1, 2, 3, 4, 5, 6, 7].map((dow) => dayMap.get(dow)!);
}
