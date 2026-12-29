import * as cheerio from 'cheerio';
import { DOMParser } from '@xmldom/xmldom';
import xpath from 'xpath';
import { URL } from 'url';
import {
  buildRuleApiRequest,
  convertCommunityRuleToSource,
  evalJsonPathList,
  evalJsonPathString,
  isCommunityRuleObject,
  parseChapterApiResponse,
  substituteTemplate,
} from '../../shared/ruleEngineUtils';
import {
  EpisodeItem,
  KazumiRuleSchema,
  MediaCategory,
  PlayRoute,
  UnifiedMediaItem,
  VideoSourceRule,
} from '../../shared/types';
import { DEFAULT_UA, fetchJson, fetchText } from './httpClient';

function resolveRelativeUrl(href: string, baseURL: string): string {
  if (!href) return '';
  try {
    return new URL(href.trim(), baseURL).toString();
  } catch {
    return href.trim();
  }
}

function htmlToXmlDocument(html: string): Document {
  // Normalize malformed HTML into valid XHTML via Cheerio so XPath queries work reliably
  const $ = cheerio.load(html, { xmlMode: false });
  $('script, style, noscript, iframe').remove();
  const xhtml = $.xml();
  const parser = new DOMParser({
    errorHandler: {
      warning: () => {},
      error: () => {},
      fatalError: () => {},
    },
  });
  return parser.parseFromString(xhtml, 'text/xml');
}

function toRelativeXpath(expr: string): string {
  const trimmed = expr.trim();
  if (!trimmed) return '.';
  if (trimmed.startsWith('//')) return `.${trimmed}`;
  if (trimmed.startsWith('/')) return `.${trimmed}`;
  return trimmed;
}

function extractNodeString(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node.trim();
  if (typeof node.nodeValue === 'string' && node.nodeValue.trim()) {
    return node.nodeValue.trim();
  }
  if (typeof node.textContent === 'string') {
    return node.textContent.trim();
  }
  return '';
}

function extractNodeHref(node: any): string {
  if (!node) return '';
  if (typeof node === 'string') return node.trim();
  if (node.nodeType === 2 && typeof node.nodeValue === 'string') {
    // Attribute node (@href or @src)
    return node.nodeValue.trim();
  }
  if (typeof node.getAttribute === 'function') {
    return (
      node.getAttribute('href') ||
      node.getAttribute('src') ||
      node.getAttribute('data-original') ||
      node.getAttribute('data-src') ||
      ''
    ).trim();
  }
  return '';
}

/**
 * 执行社区规则检索（同时支持 API v9/v10 JSON 检索与经典 XPath 网页检索）
 */
export async function searchKazumiRule(
  source: VideoSourceRule,
  keyword: string
): Promise<UnifiedMediaItem[]> {
  const rule = source.kazumi;
  if (!rule) return [];

  const category: MediaCategory =
    rule.type === 'movie'
      ? 'movie'
      : rule.type === 'tv'
      ? 'tv'
      : rule.type === 'short'
      ? 'short'
      : 'anime';

  // Mode 1: Modern API v9/v10 JSON search (searchMode === 'api')
  if (rule.searchMode === 'api' && rule.searchApiConfig?.request?.url) {
    const cfg = rule.searchApiConfig;
    const req = buildRuleApiRequest(
      cfg.request,
      { keyword: keyword.trim() },
      rule.referer || rule.baseURL,
      rule.userAgent || DEFAULT_UA
    );
    const data = await fetchJson<any>(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      timeoutMs: 6000,
      cacheTtlMs: 3 * 60 * 1000,
    });
    const list = evalJsonPathList(data, cfg.listPath);
    const items: UnifiedMediaItem[] = [];
    for (const el of list.slice(0, 25)) {
      const title = evalJsonPathString(el, cfg.namePath);
      const rawSource = evalJsonPathString(el, cfg.sourcePath);
      if (!title || !rawSource) continue;

      const vodId = cfg.sourceTemplate
        ? substituteTemplate(cfg.sourceTemplate, { source: rawSource }, false)
        : rawSource;
      const cover = cfg.coverPath
        ? resolveRelativeUrl(evalJsonPathString(el, cfg.coverPath), rule.baseURL)
        : evalJsonPathString(el, '$.pic') ||
          evalJsonPathString(el, '$.vod_pic') ||
          evalJsonPathString(el, '$.images.common') ||
          '';

      items.push({
        uid: `${source.id}:${Buffer.from(vodId).toString('base64url').slice(0, 32)}`,
        sourceId: source.id,
        sourceName: source.name,
        engine: 'kazumi_rule',
        vodId,
        title,
        category,
        subCategory: '动漫规则源',
        cover: cover ? resolveRelativeUrl(cover, rule.baseURL) : '',
        remarks: '规则直搜',
      });
    }
    return items;
  }

  // Mode 2: Classic XPath HTML search
  if (!rule.searchURL || !rule.searchList) return [];

  const encodedKw = encodeURIComponent(keyword.trim());
  let reqUrl = rule.searchURL.replace(/@keyword/g, encodedKw);
  let body: string | undefined;

  if (rule.usePost) {
    const qIdx = reqUrl.indexOf('?');
    if (qIdx >= 0) {
      body = reqUrl.slice(qIdx + 1);
      reqUrl = reqUrl.slice(0, qIdx);
    } else {
      body = `wd=${encodedKw}&searchword=${encodedKw}`;
    }
  }

  const html = await fetchText(reqUrl, {
    method: rule.usePost ? 'POST' : 'GET',
    body,
    headers: {
      'User-Agent': rule.userAgent || DEFAULT_UA,
      Referer: rule.referer || rule.baseURL,
    },
    timeoutMs: 6500,
    cacheTtlMs: 3 * 60 * 1000,
  });

  const doc = htmlToXmlDocument(html);
  const listNodes = (xpath.select(rule.searchList, doc as any) as any[]) || [];

  const items: UnifiedMediaItem[] = [];
  for (const itemNode of listNodes.slice(0, 25)) {
    try {
      const nameNodes = xpath.select(
        toRelativeXpath(rule.searchName),
        itemNode
      ) as any[];
      const resultNodes = xpath.select(
        toRelativeXpath(rule.searchResult),
        itemNode
      ) as any[];

      const title = extractNodeString(nameNodes[0]);
      const rawHref = extractNodeHref(resultNodes[0]);
      if (!title || !rawHref) continue;

      const detailUrl = resolveRelativeUrl(rawHref, rule.baseURL);

      let cover = '';
      if (rule.searchCover) {
        const coverNodes = xpath.select(
          toRelativeXpath(rule.searchCover),
          itemNode
        ) as any[];
        cover = resolveRelativeUrl(
          extractNodeHref(coverNodes[0]) || extractNodeString(coverNodes[0]),
          rule.baseURL
        );
      } else {
        const imgNodes = xpath.select('.//img', itemNode) as any[];
        if (imgNodes[0]) {
          cover = resolveRelativeUrl(extractNodeHref(imgNodes[0]), rule.baseURL);
        }
      }

      items.push({
        uid: `${source.id}:${Buffer.from(detailUrl).toString('base64url')}`,
        sourceId: source.id,
        sourceName: source.name,
        engine: 'kazumi_rule',
        vodId: detailUrl,
        title,
        category,
        subCategory: '网页规则源',
        cover,
        remarks: '规则解析',
      });
    } catch {
      // Skip malformed item node
    }
  }

  return items;
}

/**
 * 获取社区规则详情页与选集线路（同时支持 API v9/v10 JSON 选集与经典 XPath 选集）
 */
export async function fetchKazumiDetail(
  source: VideoSourceRule,
  detailUrl: string
): Promise<UnifiedMediaItem | null> {
  const rule = source.kazumi;
  if (!rule) return null;

  // Mode 1: Modern API v9/v10 chapter endpoint (chapterMode === 'api')
  if (rule.chapterMode === 'api' && rule.chapterApiConfig?.request?.url) {
    const cfg = rule.chapterApiConfig;
    const req = buildRuleApiRequest(
      cfg.request,
      { source: detailUrl },
      rule.referer || rule.baseURL,
      rule.userAgent || DEFAULT_UA
    );
    const data = await fetchJson<any>(req.url, {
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
    const metaDesc =
      evalJsonPathString(data, '$.data.vod_content') ||
      evalJsonPathString(data, '$.info.vod_content') ||
      evalJsonPathString(data, '$.list[0].vod_content') ||
      '';

    return {
      uid: `${source.id}:${Buffer.from(detailUrl).toString('base64url').slice(0, 32)}`,
      sourceId: source.id,
      sourceName: source.name,
      engine: 'kazumi_rule',
      vodId: detailUrl,
      title: metaTitle,
      category: 'anime',
      cover: metaCover ? resolveRelativeUrl(metaCover, rule.baseURL) : '',
      description: metaDesc.replace(/<[^>]*>/g, ' ').trim() || undefined,
      routes,
    };
  }

  // Mode 2: Classic XPath HTML chapter extraction
  const targetUrl = /^https?:\/\//i.test(detailUrl)
    ? detailUrl
    : resolveRelativeUrl(detailUrl, rule.baseURL);

  const html = await fetchText(targetUrl, {
    headers: {
      'User-Agent': rule.userAgent || DEFAULT_UA,
      Referer: rule.referer || rule.baseURL,
    },
    timeoutMs: 6500,
    cacheTtlMs: 5 * 60 * 1000,
  });

  const $ = cheerio.load(html);
  const pageTitle =
    $('h1').first().text().trim() ||
    $('title').text().split(/[-_|]/)[0].trim() ||
    '影片详情';
  const pageCover = resolveRelativeUrl(
    $('meta[property="og:image"]').attr('content') ||
      $('.poster img, .pic img, .lazyload').first().attr('data-original') ||
      $('.poster img, .pic img').first().attr('src') ||
      '',
    rule.baseURL
  );

  const doc = htmlToXmlDocument(html);
  const routes: PlayRoute[] = [];

  if (rule.chapterRoads) {
    const roadNodes =
      (xpath.select(rule.chapterRoads, doc as any) as any[]) || [];
    roadNodes.forEach((roadNode, idx) => {
      const epNodes =
        (xpath.select(
          toRelativeXpath(rule.chapterResult),
          roadNode
        ) as any[]) || [];
      const episodes: EpisodeItem[] = [];
      epNodes.forEach((epNode, epIdx) => {
        const epTitle = extractNodeString(epNode) || `第 ${epIdx + 1} 话`;
        const href = resolveRelativeUrl(extractNodeHref(epNode), rule.baseURL);
        if (href) {
          episodes.push({
            title: epTitle,
            url: href,
            needSniff: !/\.(m3u8|mp4)(\?|$)/i.test(href),
          });
        }
      });
      if (episodes.length > 0) {
        routes.push({
          name: `解析线路 ${idx + 1}`,
          episodes,
        });
      }
    });
  } else if (rule.chapterResult) {
    const epNodes =
      (xpath.select(rule.chapterResult, doc as any) as any[]) || [];
    const episodes: EpisodeItem[] = [];
    epNodes.forEach((epNode, epIdx) => {
      const epTitle = extractNodeString(epNode) || `第 ${epIdx + 1} 话`;
      const href = resolveRelativeUrl(extractNodeHref(epNode), rule.baseURL);
      if (href) {
        episodes.push({
          title: epTitle,
          url: href,
          needSniff: !/\.(m3u8|mp4)(\?|$)/i.test(href),
        });
      }
    });
    if (episodes.length > 0) {
      routes.push({ name: '默认线路', episodes });
    }
  }

  return {
    uid: `${source.id}:${Buffer.from(targetUrl).toString('base64url')}`,
    sourceId: source.id,
    sourceName: source.name,
    engine: 'kazumi_rule',
    vodId: targetUrl,
    title: pageTitle,
    category: 'anime',
    cover: pageCover,
    routes,
  };
}

/**
 * Kazumi 启发式视频流嗅探器 (Heuristic Stream Sniffer)
 * 从播放页 HTML / 内嵌 player_aaaa / player_data 脚本中提取直链 .m3u8 或 .mp4
 */
export async function sniffStreamUrl(
  playPageUrl: string,
  referer?: string
): Promise<{ streamUrl: string; type: 'hls' | 'mp4' | 'iframe' }> {
  if (/\.(m3u8)(\?|$)/i.test(playPageUrl)) {
    return { streamUrl: playPageUrl, type: 'hls' };
  }
  if (/\.(mp4|webm)(\?|$)/i.test(playPageUrl)) {
    return { streamUrl: playPageUrl, type: 'mp4' };
  }

  const html = await fetchText(playPageUrl, {
    headers: {
      'User-Agent': DEFAULT_UA,
      Referer: referer || playPageUrl,
    },
    timeoutMs: 6500,
  });

  // 1. Check MacCMS / common player_aaaa or player_data JSON inside <script>
  const playerJsonMatch = html.match(
    /player_(?:aaaa|data)\s*=\s*(\{[\s\S]*?\})\s*(?:;|<\/script>)/i
  );
  if (playerJsonMatch) {
    try {
      const parsed = JSON.parse(playerJsonMatch[1]);
      let rawUrl = String(parsed.url || '');
      if (Number(parsed.encrypt) === 1) {
        rawUrl = decodeURIComponent(rawUrl);
      } else if (Number(parsed.encrypt) === 2) {
        rawUrl = decodeURIComponent(
          Buffer.from(rawUrl, 'base64').toString('utf-8')
        );
      }
      if (/^https?:\/\//i.test(rawUrl)) {
        return {
          streamUrl: rawUrl,
          type: /\.mp4(\?|$)/i.test(rawUrl) ? 'mp4' : 'hls',
        };
      }
    } catch {
      // continue sniffing
    }
  }

  // 2. Unescape escaped slashes and look for direct https://...m3u8 or .mp4
  const unescaped = html.replace(/\\\//g, '/');
  const m3u8Match = unescaped.match(
    /https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+\.m3u8(?:\?[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]*)?/i
  );
  if (m3u8Match) {
    return { streamUrl: m3u8Match[0], type: 'hls' };
  }

  const mp4Match = unescaped.match(
    /https?:\/\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+\.mp4(?:\?[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]*)?/i
  );
  if (mp4Match) {
    return { streamUrl: mp4Match[0], type: 'mp4' };
  }

  return { streamUrl: playPageUrl, type: 'iframe' };
}

export async function checkKazumiRuleLatency(
  source: VideoSourceRule
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const rule = source.kazumi;
  if (!rule?.baseURL) {
    return { ok: false, latencyMs: -1, message: '缺少规则站点 baseURL' };
  }
  const start = Date.now();
  try {
    await fetchText(rule.baseURL, {
      headers: { 'User-Agent': rule.userAgent || DEFAULT_UA },
      timeoutMs: 5000,
    });
    return {
      ok: true,
      latencyMs: Date.now() - start,
      message: '站点可访问 (网页解析规则就绪)',
    };
  } catch (err: any) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: err?.message || '站点不可达',
    };
  }
}

/**
 * 智能万能导入解析器：
 * 支持：
 * 1. kazumi:// Base64 编码规则链接
 * 2. Kazumi 单个或数组 JSON 规则 (KazumiRules 仓库格式)
 * 3. MoonTV / LibreTV config.json ({ api_site: { ... } })
 * 4. 纯文本多行「源名称,https://.../api.php/provide/vod」或直接粘贴 API URL
 */
export function parseUniversalSourceImport(rawInput: string): VideoSourceRule[] {
  let input = rawInput.trim();
  if (!input) return [];

  // 1. Base64 rule URI protocol (mintbox://, kaze://, or compatible rule share link)
  if (/^(?:mintbox|kaze|kazumi):\/\//i.test(input)) {
    const b64 = input.replace(/^(?:mintbox|kaze|kazumi):\/\//i, '').trim();
    try {
      input = Buffer.from(b64, 'base64').toString('utf-8');
    } catch {
      throw new Error('无效的规则分享 Base64 编码链接');
    }
  }

  // 2. Try JSON parsing
  if (input.startsWith('{') || input.startsWith('[')) {
    const parsed = JSON.parse(input);

    // Case A: MoonTV / LibreTV config.json ({ api_site: { key: { name, api, detail } } })
    if (parsed && typeof parsed === 'object' && parsed.api_site) {
      const rules: VideoSourceRule[] = [];
      for (const [key, val] of Object.entries<any>(parsed.api_site)) {
        if (val && typeof val.api === 'string') {
          rules.push({
            id: `cms-${key}-${Date.now().toString(36).slice(-3)}`,
            name: val.name || key,
            engine: 'cms_vod',
            enabled: true,
            priority: 75,
            tags: ['tv', 'short', 'anime', 'movie', 'variety'],
            apiUrl: val.api.trim(),
            detailUrl: val.detail,
            note: '通过聚合配置文件导入',
          });
        }
      }
      return rules;
    }

    // Case B: Array of Kazumi rules or KazeTV rules
    const arr = Array.isArray(parsed) ? parsed : [parsed];
    const imported: VideoSourceRule[] = [];

    for (const item of arr) {
      if (!item || typeof item !== 'object') continue;
      // Already a KazeTV VideoSourceRule
      if (item.engine === 'cms_vod' || item.engine === 'kazumi_rule') {
        imported.push({
          ...item,
          id: item.id || `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          enabled: item.enabled ?? true,
          priority: item.priority ?? 75,
          tags: item.tags || ['anime', 'tv', 'movie', 'short'],
        });
        continue;
      }
      // Standard Community JSON Rule Schema (v4/v5 XPath OR v9/v10 API)
      if (isCommunityRuleObject(item)) {
        imported.push(convertCommunityRuleToSource(item as KazumiRuleSchema));
        continue;
      }
      // Simple { name, api } object
      if (item.api && typeof item.api === 'string') {
        imported.push({
          id: `cms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          name: item.name || '自定义资源站',
          engine: 'cms_vod',
          enabled: true,
          priority: 75,
          tags: ['tv', 'short', 'anime', 'movie', 'variety'],
          apiUrl: item.api.trim(),
          note: 'JSON 导入源',
        });
      }
    }
    return imported;
  }

  // 3. Plain text lines: "名称,https://..." or "https://..."
  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rules: VideoSourceRule[] = [];
  for (const line of lines) {
    if (line.startsWith('#') || line.startsWith('//')) continue;
    let name = '';
    let url = line;
    if (line.includes(',')) {
      const [n, u] = line.split(',', 2);
      name = n.trim();
      url = u.trim();
    }
    if (/^https?:\/\//i.test(url)) {
      try {
        const host = new URL(url).hostname.replace(/^www\.|^api\.|^cj\.|^caiji\./, '');
        rules.push({
          id: `cms-${host.split('.')[0]}-${Math.random().toString(36).slice(2, 5)}`,
          name: name || `自定义源 (${host})`,
          engine: 'cms_vod',
          enabled: true,
          priority: 75,
          tags: ['tv', 'short', 'anime', 'movie', 'variety'],
          apiUrl: url,
          note: '通过链接快速添加',
        });
      } catch {
        // ignore invalid url
      }
    }
  }

  return rules;
}
