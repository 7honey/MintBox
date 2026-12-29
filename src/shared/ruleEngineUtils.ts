import {
  ChapterApiConfig,
  EpisodeItem,
  KazumiRuleSchema,
  PlayRoute,
  RuleApiRequestConfig,
  VideoSourceRule,
} from './types';

// Built-in domestic CDN mirrors for community anime rule repository (with custom URL override support)
export const DEFAULT_RULE_REPO_MIRRORS = [
  'https://cdn.jsdelivr.net/gh/Predidit/KazumiRules@main/',
  'https://fastly.jsdelivr.net/gh/Predidit/KazumiRules@main/',
  'https://gcore.jsdelivr.net/gh/Predidit/KazumiRules@main/',
];

const FRIENDLY_RULE_NAMES: Record<string, string> = {
  giriGiriLove: 'GiriGiri 爱动漫',
  cyfz: '次元方舟动漫',
  Fantuan: '饭团动漫',
  '7sefun': '七色番动漫',
  mifun: 'MiFun 动漫',
  moonci: '月次动漫',
  lzizy: '量子动漫直链',
  zakoway: 'Zakoway 番剧',
  LMM: 'LMM 动漫',
  mutefun: 'MuteFun 动漫',
  AGE: 'AGE 动漫',
  DM84: 'DM84 动漫',
  dalvdm: '大绿动漫',
  xzh: '小站动漫',
};

export function normalizeRepoBaseUrl(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (clean.endsWith('/index.json')) {
    return clean.slice(0, -'index.json'.length);
  }
  return clean.endsWith('/') ? clean : `${clean}/`;
}

export function compareRuleVersions(remote = '0', local = '0'): number {
  const a = String(remote || '0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const b = String(local || '0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const maxLen = Math.max(a.length, b.length);
  for (let i = 0; i < maxLen; i++) {
    const diff = (a[i] || 0) - (b[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Lightweight JSONPath evaluator supporting expressions used by community API v9/v10 rules:
 * e.g. "$.list[*]", "$.info.rows[*]", "$.list[0].vod_play_from", "$.data[*]", "$.vod_name"
 */
export function evalJsonPath(root: any, expr?: string): any {
  if (root == null || !expr) return undefined;
  const trimmed = expr.trim();
  if (!trimmed || trimmed === '$') return root;

  const clean = trimmed.replace(/^\$\.?/, '');
  if (!clean) return root;

  // Tokenize property names and [idx] / [*]
  const tokens: Array<{ key?: string; index?: number | '*' }> = [];
  const regex = /([^.[\]]+)|\[(\*|\d+)\]/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(clean)) !== null) {
    if (m[1] !== undefined) {
      tokens.push({ key: m[1] });
    } else if (m[2] !== undefined) {
      tokens.push({ index: m[2] === '*' ? '*' : Number(m[2]) });
    }
  }

  let current: any = root;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (current == null) return undefined;

    if (tok.key !== undefined) {
      if (Array.isArray(current)) {
        current = current.map((item) => item?.[tok.key!]).filter((x) => x !== undefined);
      } else {
        current = current[tok.key];
      }
    } else if (tok.index === '*') {
      if (!Array.isArray(current)) return [];
      // If more tokens follow, map remaining path across elements
      if (i + 1 < tokens.length) {
        const rest = tokens.slice(i + 1);
        const mapped: any[] = [];
        for (const el of current) {
          let val = el;
          for (const rt of rest) {
            if (val == null) break;
            if (rt.key !== undefined) val = val[rt.key];
            else if (typeof rt.index === 'number') val = Array.isArray(val) ? val[rt.index] : undefined;
          }
          if (val !== undefined) mapped.push(val);
        }
        return mapped;
      }
      return current;
    } else if (typeof tok.index === 'number') {
      current = Array.isArray(current) ? current[tok.index] : undefined;
    }
  }

  return current;
}

export function evalJsonPathList(root: any, expr?: string): any[] {
  const val = evalJsonPath(root, expr);
  if (Array.isArray(val)) return val;
  if (val !== undefined && val !== null) return [val];
  return [];
}

export function evalJsonPathString(root: any, expr?: string): string {
  const val = evalJsonPath(root, expr);
  if (val == null) return '';
  if (Array.isArray(val)) return String(val[0] ?? '').trim();
  return String(val).trim();
}

export function substituteTemplate(
  raw: string,
  vars: Record<string, string | number>,
  encodeValues = false
): string {
  let out = String(raw);
  // Some upstream rules write `"@keyword"` inside query strings; preserve clean value
  for (const [k, v] of Object.entries(vars)) {
    const replacement = encodeValues ? encodeURIComponent(String(v)) : String(v);
    out = out.replace(new RegExp(`@${k}\\b`, 'g'), replacement);
  }
  return out;
}

function substituteDeep(
  val: any,
  vars: Record<string, string | number>
): any {
  if (typeof val === 'string') return substituteTemplate(val, vars, false);
  if (Array.isArray(val)) return val.map((x) => substituteDeep(x, vars));
  if (val && typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = substituteDeep(v, vars);
    }
    return out;
  }
  return val;
}

export function buildRuleApiRequest(
  reqCfg: RuleApiRequestConfig,
  vars: Record<string, string | number>,
  defaultReferer?: string,
  defaultUa?: string
): {
  url: string;
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
} {
  const method = (reqCfg.method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
  let url = substituteTemplate(reqCfg.url, vars, true);

  if (reqCfg.query && Object.keys(reqCfg.query).length > 0) {
    const params = new URLSearchParams();
    for (const [k, rawV] of Object.entries(reqCfg.query)) {
      let valStr = substituteTemplate(String(rawV ?? ''), vars, false);
      // Unwrap accidental surrounding quotes like `"@keyword"` -> keyword
      if (valStr.startsWith('"') && valStr.endsWith('"') && valStr.length >= 2) {
        valStr = valStr.slice(1, -1);
      }
      params.set(k, valStr);
    }
    const qs = params.toString();
    if (qs) {
      url += `${url.includes('?') ? '&' : '?'}${qs}`;
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain, */*',
    ...(defaultReferer ? { Referer: defaultReferer } : {}),
    ...(defaultUa ? { 'User-Agent': defaultUa } : {}),
    ...(reqCfg.headers || {}),
  };

  let body: string | undefined;
  if (method === 'POST' && reqCfg.body !== undefined) {
    const resolvedBody = substituteDeep(reqCfg.body, vars);
    if (reqCfg.bodyType === 'json' || typeof resolvedBody === 'object') {
      body = JSON.stringify(resolvedBody);
      if (!headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json';
      }
    } else {
      body = String(resolvedBody);
    }
  }

  return { url, method, headers, body };
}

function buildEpisodePageUrl(
  epPage: ChapterApiConfig['episodePage'],
  vars: Record<string, string | number>,
  fallbackUrl: string,
  baseUrl: string
): string {
  if (!epPage?.url) {
    if (/^https?:\/\//i.test(fallbackUrl)) return fallbackUrl;
    try {
      return new URL(fallbackUrl, baseUrl).toString();
    } catch {
      return fallbackUrl;
    }
  }
  let url = substituteTemplate(epPage.url, vars, false);
  if (epPage.query && Object.keys(epPage.query).length > 0) {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(epPage.query)) {
      params.set(k, substituteTemplate(String(v ?? ''), vars, false));
    }
    const qs = params.toString();
    if (qs) url += `${url.includes('?') ? '&' : '?'}${qs}`;
  }
  return url;
}

/**
 * Parse API v9/v10 chapter response into standard MintBox PlayRoute[]
 */
export function parseChapterApiResponse(
  data: any,
  cfg: ChapterApiConfig,
  baseUrl: string,
  sourceVal: string
): PlayRoute[] {
  const routes: PlayRoute[] = [];
  const format = cfg.format || 'delimited';

  if (format === 'delimited') {
    const roadSep = cfg.roadSeparator || '$$$';
    const epSep = cfg.episodeSeparator || '#';
    const fieldSep = cfg.fieldSeparator || '$';

    const rawNames = evalJsonPathString(data, cfg.roadNamesPath);
    const rawUrls = evalJsonPathString(data, cfg.roadEpisodesPath);
    if (!rawUrls) return [];

    const nameParts = rawNames ? rawNames.split(roadSep) : [];
    const groupParts = rawUrls.split(roadSep);

    groupParts.forEach((rawGroup, rIdx) => {
      const groupTrimmed = rawGroup.trim();
      if (!groupTrimmed) return;
      const rName = (nameParts[rIdx] || `线路 ${rIdx + 1}`).trim();
      const episodes: EpisodeItem[] = [];

      groupTrimmed
        .split(epSep)
        .filter(Boolean)
        .forEach((seg, eIdx) => {
          let epTitle = `第 ${eIdx + 1} 话`;
          let rawEpUrl = seg.trim();
          const sepIdx = rawEpUrl.indexOf(fieldSep);
          if (sepIdx >= 0) {
            epTitle = rawEpUrl.slice(0, sepIdx).trim() || epTitle;
            rawEpUrl = rawEpUrl.slice(sepIdx + fieldSep.length).trim();
          }

          // If rawEpUrl is already a direct .m3u8/.mp4, use it directly without extra play-page hop!
          const isDirectStream = /^https?:\/\/.+\.(m3u8|mp4)(\?|$)/i.test(rawEpUrl);
          const finalUrl = isDirectStream
            ? rawEpUrl
            : buildEpisodePageUrl(
                cfg.episodePage,
                {
                  source: sourceVal,
                  episodeUrl: rawEpUrl,
                  episodeNumber: eIdx + 1,
                  roadNumber: rIdx + 1,
                },
                rawEpUrl,
                baseUrl
              );

          if (/^https?:\/\//i.test(finalUrl)) {
            episodes.push({
              title: epTitle,
              url: finalUrl,
              needSniff: !/\.(m3u8|mp4)(\?|$)/i.test(finalUrl),
            });
          }
        });

      if (episodes.length > 0) {
        const hasDirect = episodes.some((e) => !e.needSniff);
        routes.push({
          name: hasDirect && !/m3u8/i.test(rName) ? `${rName} (直链)` : rName,
          episodes,
        });
      }
    });

    // Prefer direct m3u8/mp4 routes first
    routes.sort((a, b) => {
      const aDirect = a.episodes.some((e) => !e.needSniff) ? 1 : 0;
      const bDirect = b.episodes.some((e) => !e.needSniff) ? 1 : 0;
      return bDirect - aDirect;
    });
    return routes;
  }

  // format === 'nested'
  const roadNodes = cfg.roadsPath
    ? evalJsonPathList(data, cfg.roadsPath)
    : [data];

  roadNodes.forEach((roadNode, rIdx) => {
    const rName =
      (cfg.roadNamePath ? evalJsonPathString(roadNode, cfg.roadNamePath) : '') ||
      `在线线路 ${rIdx + 1}`;
    const epNodes = evalJsonPathList(roadNode, cfg.episodesPath);
    const episodes: EpisodeItem[] = [];

    epNodes.forEach((epNode, eIdx) => {
      const rawEpName = evalJsonPathString(epNode, cfg.episodeNamePath);
      const rawEpUrl = evalJsonPathString(epNode, cfg.episodeUrlPath);
      if (!rawEpUrl) return;
      const epTitle = /^\d+(\.\d+)?$/.test(rawEpName)
        ? `第 ${rawEpName} 话`
        : rawEpName || `第 ${eIdx + 1} 话`;
      const finalUrl = buildEpisodePageUrl(
        cfg.episodePage,
        {
          source: sourceVal,
          episodeUrl: rawEpUrl,
          episodeNumber: eIdx + 1,
          roadNumber: rIdx + 1,
        },
        rawEpUrl,
        baseUrl
      );
      if (/^https?:\/\//i.test(finalUrl)) {
        episodes.push({
          title: epTitle,
          url: finalUrl,
          needSniff: !/\.(m3u8|mp4)(\?|$)/i.test(finalUrl),
        });
      }
    });

    if (episodes.length > 0) {
      routes.push({ name: rName, episodes });
    }
  });

  return routes;
}

export function isCommunityRuleObject(item: any): item is KazumiRuleSchema {
  if (!item || typeof item !== 'object' || !item.name || !item.baseURL) {
    return false;
  }
  const hasXpath = Boolean(item.searchURL && item.searchList);
  const hasApi = Boolean(
    item.searchMode === 'api' && item.searchApiConfig?.request?.url
  );
  return hasXpath || hasApi;
}

export function convertCommunityRuleToSource(
  kRule: KazumiRuleSchema,
  repoRuleName?: string
): VideoSourceRule {
  const canonicalName = (repoRuleName || kRule.name || 'anime-rule').trim();
  const slug = canonicalName
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const displayBase = FRIENDLY_RULE_NAMES[canonicalName] || canonicalName;
  const modeLabel =
    kRule.searchMode === 'api' || kRule.chapterMode === 'api'
      ? 'API解析规则'
      : 'XPath规则';
  const ver = kRule.version || '1.0';

  return {
    id: `repo-${slug || Date.now().toString(36)}`,
    name: `${displayBase} (动漫)`,
    engine: 'kazumi_rule',
    enabled: true,
    priority: kRule.searchMode === 'api' ? 84 : 78,
    tags: ['anime'],
    repoRuleName: canonicalName,
    ruleVersion: ver,
    note: `社区动漫${modeLabel} v${ver} · ${kRule.baseURL}`,
    kazumi: kRule,
  };
}
