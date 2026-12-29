import fs from 'fs';
import os from 'os';
import path from 'path';
import { Router, Request, Response, NextFunction } from 'express';
import { DownloadManager } from '../downloadManager';
import {
  aggregateSearch,
  fetchAggregatedCatalog,
  fetchDomesticAnimeCalendar,
  fetchDoubanTrending,
  fetchMediaDetailWithAlternatives,
  testSourceHealth,
} from '../engines/aggregator';
import {
  parseUniversalSourceImport,
  sniffStreamUrl,
} from '../engines/kazumiEngine';
import {
  fetchRemoteRuleUrl,
  fetchRuleRepositoryIndex,
  fetchSingleRepoRule,
} from '../engines/ruleRepo';
import { probeStreamCandidates } from '../engines/streamProbe';
import {
  peerBidirectionalSync,
  pullSnapshotFromWebDav,
  pushSnapshotToWebDav,
  testWebDavConnection,
} from '../engines/syncEngine';
import { LocalStore } from '../store/db';
import { WatchTogetherHub } from '../wsRooms';
import { MediaCategory, VideoSourceRule, WebDavSyncConfig } from '../../shared/types';

function collectLanUrls(port: number): string[] {
  const out: string[] = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        out.push(`http://${net.address}:${port}`);
      }
    }
  }
  return out;
}

export function createApiRouter(
  store: LocalStore,
  roomsHub: WatchTogetherHub,
  downloads: DownloadManager,
  getPort: () => number = () => 3090
): Router {
  const router = Router();
  let autoWebDavTimer: NodeJS.Timeout | null = null;

  const triggerAutoWebDavPush = () => {
    const wd = store.getSettings().webdav;
    if (!wd?.enabled || !wd.autoSync || !wd.serverUrl || !wd.username) return;
    if (autoWebDavTimer) clearTimeout(autoWebDavTimer);
    autoWebDavTimer = setTimeout(async () => {
      autoWebDavTimer = null;
      try {
        const remote = await pullSnapshotFromWebDav(wd);
        const merged = remote
          ? store.mergeWithSyncSnapshot(remote).merged
          : store.exportSyncSnapshot();
        await pushSnapshotToWebDav(wd, merged);
        store.updateSettings({
          webdav: { ...wd, lastSyncAt: new Date().toISOString() },
        });
      } catch {
        // silent background auto-sync failure
      }
    }, 3500);
  };

  // Optional friend access code guard
  const requireAuthIfConfigured = (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    const settings = store.getSettings();
    if (!settings.accessCode) {
      next();
      return;
    }
    const openPaths = [
      '/bootstrap',
      '/auth/verify',
      '/health',
      '/ios/install.mobileconfig',
    ];
    if (openPaths.includes(req.path)) {
      next();
      return;
    }
    const token =
      String(req.headers['x-access-code'] || req.query.code || '').trim();
    if (token !== settings.accessCode) {
      res.status(401).json({ error: '需要输入正确的平台访问口令' });
      return;
    }
    next();
  };

  router.use(requireAuthIfConfigured);

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'MintBox', version: '1.0.0' });
  });

  // Dynamic Apple iOS WebClip (.mobileconfig) Full-Screen App Installer Profile
  router.get('/ios/install.mobileconfig', (req, res) => {
    const settings = store.getSettings();
    const siteName = (settings.siteName || 'MintBox').replace(/[<>&'"]/g, '');
    const proto =
      String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0];
    const host = req.get('host') || `127.0.0.1:${getPort()}`;
    const targetUrl = String(req.query.url || `${proto}://${host}/`).trim();

    let iconBase64 = '';
    const iconCandidates = [
      path.join(process.cwd(), 'public/icons/apple-touch-icon.png'),
      path.join(__dirname, 'public/icons/apple-touch-icon.png'),
      path.join(__dirname, '../public/icons/apple-touch-icon.png'),
    ];
    for (const p of iconCandidates) {
      if (fs.existsSync(p)) {
        iconBase64 = fs.readFileSync(p).toString('base64');
        break;
      }
    }
    if (!iconBase64 && (globalThis as any).__KAZETV_EMBEDDED_ASSETS__?.['/icons/apple-touch-icon.png']) {
      iconBase64 = (globalThis as any).__KAZETV_EMBEDDED_ASSETS__['/icons/apple-touch-icon.png'].base64;
    }

    const iconXml = iconBase64
      ? `      <key>Icon</key>\n      <data>${iconBase64}</data>\n`
      : '';

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>FullScreen</key>
      <true/>
      <key>IgnoreManifestScope</key>
      <true/>
      <key>IsRemovable</key>
      <true/>
      <key>Label</key>
      <string>${siteName}</string>
      <key>PayloadDescription</key>
      <string>在 iPhone / iPad 主屏幕添加全屏无边框版 ${siteName}</string>
      <key>PayloadDisplayName</key>
      <string>${siteName} 主屏幕应用</string>
      <key>PayloadIdentifier</key>
      <string>app.kazetv.ios.webclip.content</string>
      <key>PayloadType</key>
      <string>com.apple.webClip.managed</string>
      <key>PayloadUUID</key>
      <string>6A91D42E-5C8B-4B77-92D1-202612280001</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>Precomposed</key>
      <true/>
${iconXml}      <key>URL</key>
      <string>${targetUrl.replace(/&/g, '&amp;')}</string>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>安装 ${siteName} 全屏追剧追番追影桌面应用（支持 AirPlay 投屏、多端同步与离线缓存）</string>
  <key>PayloadDisplayName</key>
  <string>${siteName} (iOS全屏版)</string>
  <key>PayloadIdentifier</key>
  <string>app.kazetv.ios.webclip.profile</string>
  <key>PayloadOrganization</key>
  <string>MintBox</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>6A91D42E-5C8B-4B77-92D1-202612280002</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>`;

    res.setHeader('Content-Type', 'application/x-apple-aspen-config; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="MintBox-iOS-Install.mobileconfig"'
    );
    res.send(xml);
  });

  router.get('/bootstrap', (_req, res) => {
    const settings = store.getSettings();
    const sources = store.getSources();
    const dlList = downloads.listTasks();
    const wd = settings.webdav;
    res.json({
      settings: {
        siteName: settings.siteName,
        announcement: settings.announcement,
        safeFilter: settings.safeFilter,
        blockedKeywords: settings.blockedKeywords,
        defaultProxyStream: settings.defaultProxyStream,
        requireAccessCode: Boolean(settings.accessCode),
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
      profiles: store.getProfiles(),
      sourcesCount: {
        total: sources.length,
        enabled: sources.filter((s) => s.enabled).length,
      },
      downloadsCount: {
        total: dlList.length,
        active: dlList.filter(
          (d) => d.status === 'downloading' || d.status === 'queued'
        ).length,
      },
      lanUrls: collectLanUrls(getPort()),
      downloadsDir: downloads.getDownloadsDir(),
      activeRoomsCount: roomsHub.listPublicRooms().length,
    });
  });

  router.post('/auth/verify', (req, res) => {
    const code = String(req.body?.code || '').trim();
    const expected = store.getSettings().accessCode;
    if (!expected || code === expected) {
      res.json({ ok: true });
    } else {
      res.status(403).json({ ok: false, message: '口令不正确，请联系站长朋友获取' });
    }
  });

  // Homepage Discover Aggregation
  router.get('/discover', async (_req, res) => {
    try {
      const sources = store.getSources();
      const settings = store.getSettings();

      const [hotTv, hotMovies, hotAnime, shortCatalog] = await Promise.all([
        fetchDoubanTrending('tv'),
        fetchDoubanTrending('movie'),
        fetchDoubanTrending('anime'),
        fetchAggregatedCatalog(sources, 'short', 1, settings),
      ]);

      res.json({
        doubanTv: hotTv,
        doubanMovie: hotMovies,
        doubanAnime: hotAnime,
        shortDramas: shortCatalog.groups.slice(0, 16),
        recommendations: store.getRecommendations().slice(0, 6),
        activeRooms: roomsHub.listPublicRooms(),
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || '获取发现页数据失败' });
    }
  });

  // 追番放送日历 (Bilibili 番剧 + 国创实时时间表)
  router.get('/calendar', async (_req, res) => {
    try {
      const days = await fetchDomesticAnimeCalendar();
      res.json({ days });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || '获取追番日历失败' });
    }
  });

  // 分类片库浏览 (支持 全部/电视剧/短剧/动漫/电影/综艺 + 题材/地区/年份/排序多维筛选)
  router.get('/catalog', async (req, res) => {
    try {
      const category = (req.query.category as MediaCategory) || 'all';
      const page = Math.max(1, Number(req.query.page) || 1);
      const sourceId = req.query.sourceId
        ? String(req.query.sourceId)
        : undefined;
      const genre = req.query.genre ? String(req.query.genre) : undefined;
      const area = req.query.area ? String(req.query.area) : undefined;
      const year = req.query.year ? String(req.query.year) : undefined;
      const sort = req.query.sort ? (String(req.query.sort) as any) : 'default';

      const data = await fetchAggregatedCatalog(
        store.getSources(),
        category,
        page,
        store.getSettings(),
        sourceId,
        { genre, area, year, sort }
      );
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || '加载片库失败' });
    }
  });

  // 多源聚合搜索
  router.get('/search', async (req, res) => {
    const wd = String(req.query.wd || '').trim();
    const category = (req.query.category as MediaCategory) || 'all';
    if (!wd) {
      res.json({ groups: [], rawCount: 0, queriedSources: 0, elapsedMs: 0 });
      return;
    }
    try {
      const result = await aggregateSearch(
        store.getSources(),
        wd,
        store.getSettings(),
        category
      );
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || '搜索失败' });
    }
  });

  // 影片详情 + 跨站同名自动备选换源列表
  router.get('/detail', async (req, res) => {
    const sourceId = String(req.query.sourceId || '').trim();
    const vodId = String(req.query.vodId || '').trim();
    if (!sourceId || !vodId) {
      res.status(400).json({ error: '缺少 sourceId 或 vodId' });
      return;
    }
    try {
      const result = await fetchMediaDetailWithAlternatives(
        store.getSources(),
        sourceId,
        vodId,
        store.getSettings()
      );
      if (!result.detail) {
        res.status(404).json({ error: '未找到该资源详情' });
        return;
      }
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || '获取详情失败' });
    }
  });

  // 启发式视频直链嗅探 (用于网页规则或非直链播放页)
  router.get('/sniff', async (req, res) => {
    const url = String(req.query.url || '').trim();
    const referer = String(req.query.referer || '').trim() || undefined;
    if (!url) {
      res.status(400).json({ error: '缺少 url' });
      return;
    }
    try {
      const sniffed = await sniffStreamUrl(url, referer);
      res.json(sniffed);
    } catch (err: any) {
      res.status(500).json({ error: err?.message || '视频流嗅探失败' });
    }
  });

  // 播放/下载前多线路实时测速优选 (并发检测延迟 + 首分片真实下载带宽)
  router.post('/streams/probe', async (req, res) => {
    const candidates = Array.isArray(req.body?.candidates)
      ? req.body.candidates
      : [];
    const timeoutMs = Math.min(
      5000,
      Math.max(1200, Number(req.body?.timeoutMs) || 2800)
    );
    if (candidates.length === 0) {
      res.json({ results: [], fastest: null });
      return;
    }
    try {
      const results = await probeStreamCandidates(candidates, timeoutMs);
      const fastest = results.find((r) => r.ok) || null;
      res.json({ results, fastest });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || '线路测速失败' });
    }
  });

  // ==================== 源与 Kazumi 规则管理 ====================
  router.get('/sources', (_req, res) => {
    res.json({ sources: store.getSources() });
  });

  router.post('/sources', (req, res) => {
    const body = req.body as Partial<VideoSourceRule>;
    if (!body.name || !body.engine) {
      res.status(400).json({ error: '缺少源名称或引擎类型' });
      return;
    }
    const rule: VideoSourceRule = {
      id:
        body.id ||
        `src-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: body.name.trim(),
      engine: body.engine,
      enabled: body.enabled ?? true,
      priority: Number(body.priority ?? 80),
      tags: body.tags && body.tags.length > 0 ? body.tags : ['tv', 'short', 'anime', 'movie'],
      note: body.note,
      apiUrl: body.apiUrl?.trim(),
      detailUrl: body.detailUrl?.trim(),
      categoryMap: body.categoryMap,
      kazumi: body.kazumi,
    };
    store.upsertSource(rule);
    res.json({ source: rule, sources: store.getSources() });
  });

  router.put('/sources/:id', (req, res) => {
    const existing = store.getSourceById(req.params.id);
    if (!existing) {
      res.status(404).json({ error: '源不存在' });
      return;
    }
    const updated: VideoSourceRule = {
      ...existing,
      ...req.body,
      id: existing.id,
    };
    store.upsertSource(updated);
    res.json({ source: updated, sources: store.getSources() });
  });

  router.delete('/sources/:id', (req, res) => {
    store.deleteSource(req.params.id);
    res.json({ sources: store.getSources() });
  });

  router.post('/sources/import', async (req, res) => {
    const raw = String(req.body?.content || '').trim();
    if (!raw) {
      res.status(400).json({ error: '导入内容不能为空' });
      return;
    }
    try {
      let parsed: VideoSourceRule[] = [];
      // Support pasting a single remote .json rule URL directly
      if (/^https?:\/\/\S+\.json(\?\S*)?$/i.test(raw)) {
        parsed = await fetchRemoteRuleUrl(raw);
      } else {
        parsed = parseUniversalSourceImport(raw);
      }
      if (parsed.length === 0) {
        res.status(400).json({
          error: '未能识别出有效的资源接口或解析规则，请检查格式',
        });
        return;
      }
      for (const rule of parsed) {
        store.upsertSource(rule);
      }
      res.json({
        importedCount: parsed.length,
        sources: store.getSources(),
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || '解析导入配置失败' });
    }
  });

  // ==================== 在线社区规则仓库（一键拉取 / 安装 / 批量更新） ====================
  router.get('/rules/repo', async (req, res) => {
    const repoUrl = String(req.query.repoUrl || '').trim() || undefined;
    try {
      const data = await fetchRuleRepositoryIndex(store.getSources(), repoUrl);
      res.json(data);
    } catch (err: any) {
      res.status(502).json({ error: err?.message || '拉取在线规则仓库失败' });
    }
  });

  router.post('/rules/repo/install', async (req, res) => {
    const names: string[] = Array.isArray(req.body?.names)
      ? req.body.names.map((n: any) => String(n || '').trim()).filter(Boolean)
      : req.body?.name
      ? [String(req.body.name).trim()]
      : [];
    const repoUrl = String(req.body?.repoUrl || '').trim() || undefined;
    if (names.length === 0) {
      res.status(400).json({ error: '请选择要安装的规则名称' });
      return;
    }

    const existing = store.getSources();
    const installedNames: string[] = [];
    const failedNames: string[] = [];

    const settled = await Promise.allSettled(
      names.map(async (rName) => {
        const fetched = await fetchSingleRepoRule(rName, repoUrl);
        // Preserve existing id & enabled state if updating an already installed rule
        const match = existing.find(
          (s) =>
            s.engine === 'kazumi_rule' &&
            (s.repoRuleName?.toLowerCase() === rName.toLowerCase() ||
              s.kazumi?.name?.toLowerCase() === rName.toLowerCase())
        );
        const toSave: VideoSourceRule = match
          ? { ...fetched, id: match.id, enabled: match.enabled }
          : fetched;
        store.upsertSource(toSave);
        return rName;
      })
    );

    settled.forEach((st, idx) => {
      if (st.status === 'fulfilled') installedNames.push(st.value);
      else failedNames.push(names[idx]);
    });

    res.json({
      installedCount: installedNames.length,
      installedNames,
      failedNames,
      sources: store.getSources(),
    });
  });

  router.post('/rules/repo/update-all', async (req, res) => {
    const repoUrl = String(req.body?.repoUrl || '').trim() || undefined;
    try {
      const idx = await fetchRuleRepositoryIndex(store.getSources(), repoUrl);
      const toUpdate = idx.items.filter((it) => it.installed && it.hasUpdate);
      let updatedCount = 0;
      const existing = store.getSources();

      await Promise.allSettled(
        toUpdate.map(async (it) => {
          const fetched = await fetchSingleRepoRule(it.name, repoUrl);
          const match = existing.find(
            (s) =>
              s.engine === 'kazumi_rule' &&
              (s.repoRuleName?.toLowerCase() === it.name.toLowerCase() ||
                s.kazumi?.name?.toLowerCase() === it.name.toLowerCase())
          );
          store.upsertSource(
            match ? { ...fetched, id: match.id, enabled: match.enabled } : fetched
          );
          updatedCount++;
        })
      );

      res.json({
        updatedCount,
        totalChecked: idx.items.length,
        sources: store.getSources(),
      });
    } catch (err: any) {
      res.status(502).json({ error: err?.message || '检查规则更新失败' });
    }
  });

  router.post('/sources/reset', (_req, res) => {
    const sources = store.resetDefaultSources();
    res.json({ sources });
  });

  router.post('/sources/:id/test', async (req, res) => {
    const src = store.getSourceById(req.params.id);
    if (!src) {
      res.status(404).json({ error: '源不存在' });
      return;
    }
    const health = await testSourceHealth(src);
    store.upsertSource({
      ...src,
      latencyMs: health.ok ? health.latencyMs : -1,
      lastCheckedAt: new Date().toISOString(),
    });
    res.json({ id: src.id, ...health });
  });

  router.post('/sources/test-all', async (_req, res) => {
    const all = store.getSources();
    const results = await Promise.all(
      all.map(async (src) => {
        const health = await testSourceHealth(src);
        store.upsertSource({
          ...src,
          latencyMs: health.ok ? health.latencyMs : -1,
          lastCheckedAt: new Date().toISOString(),
        });
        return { id: src.id, ...health };
      })
    );
    res.json({ results, sources: store.getSources() });
  });

  // ==================== 成员身份档案 (我和朋友们) ====================
  router.get('/profiles', (_req, res) => {
    res.json({ profiles: store.getProfiles() });
  });

  router.post('/profiles', (req, res) => {
    const { name, emoji, avatarColor } = req.body || {};
    if (!name || !String(name).trim()) {
      res.status(400).json({ error: '请输入成员昵称' });
      return;
    }
    const profile = store.addProfile(String(name), emoji, avatarColor);
    res.json({ profile, profiles: store.getProfiles() });
  });

  router.delete('/profiles/:id', (req, res) => {
    store.deleteProfile(req.params.id);
    res.json({ profiles: store.getProfiles() });
  });

  // ==================== 追剧收藏夹 & 观看历史 ====================
  router.get('/favorites', (req, res) => {
    const profileId = String(req.query.profileId || 'owner');
    res.json({ favorites: store.getFavorites(profileId) });
  });

  router.post('/favorites/toggle', (req, res) => {
    const body = req.body;
    if (!body?.profileId || !body?.title) {
      res.status(400).json({ error: '参数不完整' });
      return;
    }
    const out = store.toggleFavorite(body);
    triggerAutoWebDavPush();
    res.json(out);
  });

  router.get('/history', (req, res) => {
    const profileId = String(req.query.profileId || 'owner');
    res.json({ history: store.getHistory(profileId) });
  });

  router.post('/history', (req, res) => {
    const body = req.body;
    if (!body?.profileId || !body?.title) {
      res.status(400).json({ error: '参数不完整' });
      return;
    }
    const item = store.upsertHistory(body);
    triggerAutoWebDavPush();
    res.json({ item });
  });

  router.delete('/history', (req, res) => {
    const profileId = String(req.query.profileId || 'owner');
    store.clearHistory(profileId);
    res.json({ ok: true });
  });

  // ==================== 弹幕系统 ====================
  router.get('/danmaku', (req, res) => {
    const mediaKey = String(req.query.mediaKey || '');
    const episodeIndex = Number(req.query.episodeIndex || 0);
    res.json({ danmaku: store.getDanmaku(mediaKey, episodeIndex) });
  });

  router.post('/danmaku', (req, res) => {
    const { mediaKey, episodeIndex, timeSec, text, color, mode, authorName } =
      req.body || {};
    if (!mediaKey || !text || !String(text).trim()) {
      res.status(400).json({ error: '弹幕内容不能为空' });
      return;
    }
    const item = store.addDanmaku({
      mediaKey: String(mediaKey),
      episodeIndex: Number(episodeIndex || 0),
      timeSec: Number(timeSec || 0),
      text: String(text).trim().slice(0, 100),
      color: String(color || '#ffffff'),
      mode: mode === 'top' || mode === 'bottom' ? mode : 'scroll',
      authorName: String(authorName || '友邻'),
    });
    res.json({ item });
  });

  // ==================== 好友安利墙 (片单广场) ====================
  router.get('/recommendations', (_req, res) => {
    res.json({ recommendations: store.getRecommendations() });
  });

  router.post('/recommendations', (req, res) => {
    const body = req.body || {};
    if (!body.title || !body.comment) {
      res.status(400).json({ error: '请填写推荐影片与安利评语' });
      return;
    }
    const post = store.addRecommendation({
      profileId: body.profileId || 'owner',
      authorName: body.authorName || '站长',
      authorEmoji: body.authorEmoji || '🎬',
      authorColor: body.authorColor || '#0c8ee6',
      title: body.title,
      cover: body.cover || '',
      category: body.category || 'tv',
      sourceId: body.sourceId || '',
      sourceName: body.sourceName || '',
      vodId: body.vodId || '',
      rating: Math.min(5, Math.max(1, Number(body.rating) || 5)),
      comment: String(body.comment).trim().slice(0, 280),
    });
    res.json({ post, recommendations: store.getRecommendations() });
  });

  router.post('/recommendations/:id/like', (req, res) => {
    const profileId = String(req.body?.profileId || 'owner');
    const post = store.toggleLikeRecommendation(req.params.id, profileId);
    res.json({ post, recommendations: store.getRecommendations() });
  });

  router.delete('/recommendations/:id', (req, res) => {
    store.deleteRecommendation(req.params.id);
    res.json({ recommendations: store.getRecommendations() });
  });

  // ==================== 好友放映室 (一起看) ====================
  router.get('/rooms', (_req, res) => {
    res.json({ rooms: roomsHub.listPublicRooms() });
  });

  router.post('/rooms', (req, res) => {
    const body = req.body || {};
    if (!body.mediaTitle || !body.playUrl) {
      res.status(400).json({ error: '缺少播放影片信息' });
      return;
    }
    const room = roomsHub.createOrUpdateRoom({
      roomId: body.roomId,
      roomName: body.roomName,
      hostName: body.hostName || '站长',
      mediaTitle: body.mediaTitle,
      cover: body.cover || '',
      sourceId: body.sourceId || '',
      sourceName: body.sourceName || '',
      vodId: body.vodId || '',
      routeIndex: Number(body.routeIndex || 0),
      episodeIndex: Number(body.episodeIndex || 0),
      episodeTitle: body.episodeTitle || '第1集',
      playUrl: body.playUrl,
    });
    res.json({ room });
  });

  // ==================== 多端双向同步 (Windows <-> Android / WebDAV / 局域网直连) ====================
  router.get('/sync/export', (_req, res) => {
    res.json({ snapshot: store.exportSyncSnapshot('MintBox-Desktop-Server') });
  });

  router.post('/sync/import', (req, res) => {
    const snapshot = req.body?.snapshot;
    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
    if (!snapshot || typeof snapshot !== 'object') {
      res.status(400).json({ error: '无效的同步快照内容' });
      return;
    }
    const stats =
      mode === 'replace'
        ? store.replaceWithSyncSnapshot(snapshot)
        : store.mergeWithSyncSnapshot(snapshot).stats;
    triggerAutoWebDavPush();
    res.json({
      ok: true,
      stats,
      snapshot: store.exportSyncSnapshot(),
    });
  });

  // 局域网对等双向合并端点（安卓手机输入电脑局域网 IP 一键双向同步，两端同时更新到最新！）
  router.post('/sync/peer-merge', (req, res) => {
    const remoteSnapshot = req.body?.snapshot;
    if (!remoteSnapshot || typeof remoteSnapshot !== 'object') {
      res.status(400).json({ error: '缺少对端同步数据' });
      return;
    }
    const { merged, stats } = store.mergeWithSyncSnapshot(remoteSnapshot);
    triggerAutoWebDavPush();
    res.json({ ok: true, merged, stats });
  });

  // 由当前电脑主动向另一台局域网电脑/服务端发起双向合并
  router.post('/sync/peer-pull-push', async (req, res) => {
    const peerUrl = String(req.body?.peerUrl || '').trim();
    const accessCode = String(req.body?.accessCode || '').trim();
    if (!peerUrl) {
      res.status(400).json({ error: '请输入对端设备的局域网同步地址' });
      return;
    }
    try {
      const localSnap = store.exportSyncSnapshot('MintBox-PC');
      const remoteMerged = await peerBidirectionalSync(
        peerUrl,
        localSnap,
        accessCode
      );
      const { merged, stats } = store.mergeWithSyncSnapshot(remoteMerged);
      res.json({ ok: true, merged, stats });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || '局域网设备同步失败' });
    }
  });

  router.post('/sync/webdav/config', (req, res) => {
    const current = store.getSettings().webdav;
    const body = req.body || {};
    const nextCfg: WebDavSyncConfig = {
      enabled: Boolean(body.enabled ?? current?.enabled),
      serverUrl: String(body.serverUrl ?? current?.serverUrl ?? '').trim(),
      username: String(body.username ?? current?.username ?? '').trim(),
      password:
        body.password !== undefined && body.password !== ''
          ? String(body.password)
          : current?.password || '',
      remotePath:
        String(body.remotePath ?? current?.remotePath ?? 'kazetv-sync.json').trim() ||
        'kazetv-sync.json',
      autoSync: Boolean(body.autoSync ?? current?.autoSync),
      lastSyncAt: current?.lastSyncAt,
    };
    store.updateSettings({ webdav: nextCfg });
    res.json({
      ok: true,
      webdav: {
        ...nextCfg,
        password: '',
        hasPassword: Boolean(nextCfg.password),
      },
    });
  });

  router.post('/sync/webdav/test', async (req, res) => {
    const saved = store.getSettings().webdav;
    const body = req.body || {};
    const cfg: WebDavSyncConfig = {
      enabled: true,
      serverUrl: String(body.serverUrl || saved?.serverUrl || '').trim(),
      username: String(body.username || saved?.username || '').trim(),
      password:
        body.password !== undefined && body.password !== ''
          ? String(body.password)
          : saved?.password || '',
      remotePath: String(
        body.remotePath || saved?.remotePath || 'kazetv-sync.json'
      ).trim(),
      autoSync: false,
    };
    const result = await testWebDavConnection(cfg);
    res.json(result);
  });

  router.post('/sync/webdav/sync', async (req, res) => {
    const saved = store.getSettings().webdav;
    const body = req.body || {};
    const action: 'merge' | 'push' | 'pull' =
      body.action === 'push' || body.action === 'pull' ? body.action : 'merge';

    const cfg: WebDavSyncConfig = {
      enabled: Boolean(body.enabled ?? saved?.enabled ?? true),
      serverUrl: String(body.serverUrl || saved?.serverUrl || '').trim(),
      username: String(body.username || saved?.username || '').trim(),
      password:
        body.password !== undefined && body.password !== ''
          ? String(body.password)
          : saved?.password || '',
      remotePath: String(
        body.remotePath || saved?.remotePath || 'kazetv-sync.json'
      ).trim(),
      autoSync: Boolean(body.autoSync ?? saved?.autoSync ?? false),
    };

    if (!cfg.serverUrl || !cfg.username) {
      res.status(400).json({ error: '请先填写 WebDAV 服务器地址和账号' });
      return;
    }

    try {
      let stats;
      if (action === 'push') {
        const snap = store.exportSyncSnapshot('MintBox-Desktop');
        await pushSnapshotToWebDav(cfg, snap);
        stats = {
          favoritesTotal: snap.favorites.length,
          historyTotal: snap.history.length,
          sourcesTotal: snap.sources.length,
          profilesTotal: snap.profiles.length,
          syncedAt: new Date().toISOString(),
        };
      } else if (action === 'pull') {
        const remote = await pullSnapshotFromWebDav(cfg);
        if (!remote) {
          res.status(404).json({ error: '云端尚无同步备份，请先执行双向同步或上传' });
          return;
        }
        stats = store.replaceWithSyncSnapshot(remote);
      } else {
        // Default: Smart bidirectional merge (pull -> merge -> save -> push)
        const remote = await pullSnapshotFromWebDav(cfg);
        if (remote) {
          const mergedRes = store.mergeWithSyncSnapshot(remote);
          await pushSnapshotToWebDav(cfg, mergedRes.merged);
          stats = mergedRes.stats;
        } else {
          const snap = store.exportSyncSnapshot('MintBox-Desktop');
          await pushSnapshotToWebDav(cfg, snap);
          stats = {
            favoritesTotal: snap.favorites.length,
            historyTotal: snap.history.length,
            sourcesTotal: snap.sources.length,
            profilesTotal: snap.profiles.length,
            syncedAt: new Date().toISOString(),
          };
        }
      }

      const nextCfg: WebDavSyncConfig = {
        ...cfg,
        lastSyncAt: stats.syncedAt,
      };
      store.updateSettings({ webdav: nextCfg });

      res.json({
        ok: true,
        stats,
        webdav: {
          ...nextCfg,
          password: '',
          hasPassword: Boolean(nextCfg.password),
        },
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'WebDAV 同步失败' });
    }
  });

  // ==================== 离线缓存与视频下载管理 ====================
  router.get('/downloads', (_req, res) => {
    res.json({
      downloads: downloads.listTasks(),
      downloadsDir: downloads.getDownloadsDir(),
    });
  });

  router.post('/downloads', (req, res) => {
    const body = req.body || {};
    const items = Array.isArray(body.items) ? body.items : [body];
    const created = [];
    for (const it of items) {
      if (!it?.title || !it?.sourceUrl) continue;
      created.push(
        downloads.enqueueDownload({
          title: String(it.title),
          episodeTitle: String(it.episodeTitle || '第1集'),
          cover: String(it.cover || ''),
          category: (it.category as MediaCategory) || 'tv',
          sourceId: String(it.sourceId || ''),
          sourceName: String(it.sourceName || ''),
          vodId: String(it.vodId || ''),
          routeIndex: Number(it.routeIndex || 0),
          episodeIndex: Number(it.episodeIndex || 0),
          sourceUrl: String(it.sourceUrl),
          referer: it.referer ? String(it.referer) : undefined,
        })
      );
    }
    if (created.length === 0) {
      res.status(400).json({ error: '缺少有效的视频下载地址' });
      return;
    }
    res.json({ created, downloads: downloads.listTasks() });
  });

  router.post('/downloads/open-folder', (_req, res) => {
    res.json(downloads.openFolderInExplorer());
  });

  router.put('/downloads/dir', (req, res) => {
    try {
      const dir = String(req.body?.dir ?? '');
      const result = downloads.setDownloadsDir(dir);
      res.json(result);
    } catch (err: any) {
      res
        .status(400)
        .json({ error: err?.message || '无法使用该下载目录，请检查路径权限' });
    }
  });

  router.post('/downloads/:id/retry', (req, res) => {
    const task = downloads.retryTask(req.params.id);
    if (!task) {
      res.status(404).json({ error: '下载任务不存在' });
      return;
    }
    res.json({ task, downloads: downloads.listTasks() });
  });

  router.delete('/downloads/:id', (req, res) => {
    downloads.deleteTask(req.params.id);
    res.json({ downloads: downloads.listTasks() });
  });

  // Serve local offline HLS byte-range playlist
  router.get('/downloads/:id/index.m3u8', (req, res) => {
    const m3u8Path = downloads.getTaskM3u8Path(req.params.id);
    if (!fs.existsSync(m3u8Path)) {
      res.status(404).send('Offline playlist not found');
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader(
      'Content-Type',
      'application/vnd.apple.mpegurl; charset=utf-8'
    );
    res.sendFile(m3u8Path);
  });

  // Serve downloaded video file with full HTTP Range byte-serving (for hls.js BYTERANGE & <video>)
  router.get('/downloads/:id/media', (req, res) => {
    const task = downloads.getTask(req.params.id);
    if (!task?.filePath || !fs.existsSync(task.filePath)) {
      res.status(404).send('Downloaded media file not found');
      return;
    }

    const stat = fs.statSync(task.filePath);
    const total = stat.size;
    const mime =
      task.streamType === 'mp4' ? 'video/mp4' : 'video/mp2t';

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', mime);

    const range = req.headers.range;
    if (range) {
      const match = range.match(/bytes=(\d+)-(\d*)/);
      if (match) {
        const start = parseInt(match[1], 10);
        const end = match[2] ? parseInt(match[2], 10) : total - 1;
        if (start >= total || end >= total || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', String(end - start + 1));
        fs.createReadStream(task.filePath, { start, end }).pipe(res);
        return;
      }
    }

    res.status(200);
    res.setHeader('Content-Length', String(total));
    fs.createReadStream(task.filePath).pipe(res);
  });

  // Save/export video file attachment
  router.get('/downloads/:id/save', (req, res) => {
    const task = downloads.getTask(req.params.id);
    if (!task?.filePath || !fs.existsSync(task.filePath)) {
      res.status(404).send('File not found');
      return;
    }
    const downloadName =
      task.fileName ||
      `${task.title}_${task.episodeTitle}.${
        task.streamType === 'mp4' ? 'mp4' : 'ts'
      }`;
    res.download(task.filePath, downloadName);
  });

  // ==================== 平台设置 ====================
  router.put('/settings', (req, res) => {
    const patch = req.body || {};
    const updated = store.updateSettings({
      ...(patch.siteName !== undefined ? { siteName: String(patch.siteName) } : {}),
      ...(patch.announcement !== undefined
        ? { announcement: String(patch.announcement) }
        : {}),
      ...(patch.accessCode !== undefined
        ? { accessCode: String(patch.accessCode).trim() }
        : {}),
      ...(patch.safeFilter !== undefined
        ? { safeFilter: Boolean(patch.safeFilter) }
        : {}),
      ...(Array.isArray(patch.blockedKeywords)
        ? { blockedKeywords: patch.blockedKeywords.map(String) }
        : {}),
      ...(patch.defaultProxyStream !== undefined
        ? { defaultProxyStream: Boolean(patch.defaultProxyStream) }
        : {}),
    });
    res.json({
      settings: {
        siteName: updated.siteName,
        announcement: updated.announcement,
        safeFilter: updated.safeFilter,
        blockedKeywords: updated.blockedKeywords,
        defaultProxyStream: updated.defaultProxyStream,
        requireAccessCode: Boolean(updated.accessCode),
      },
    });
  });

  return router;
}
