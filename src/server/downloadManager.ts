import { exec } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import https from 'https';
import path from 'path';
import { URL } from 'url';
import { DownloadTaskItem, MediaCategory } from '../shared/types';
import { DEFAULT_UA, fetchText } from './engines/httpClient';
import { sniffStreamUrl } from './engines/kazumiEngine';
import { LocalStore } from './store/db';

const insecureHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
});

const httpAgent = new http.Agent({
  keepAlive: true,
});

interface SegmentSpec {
  index: number;
  seq: number;
  duration: number;
  url: string;
  keyMethod: 'NONE' | 'AES-128';
  keyUrl?: string;
  ivHex?: string;
}

function sanitizeFileName(raw: string): string {
  return raw
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80);
}

function fetchBinaryBuffer(
  targetUrl: string,
  referer?: string,
  timeoutMs = 15000
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return reject(new Error(`Invalid URL: ${targetUrl}`));
    }
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;

    const req = lib.request(
      parsed,
      {
        method: 'GET',
        agent: isHttps ? insecureHttpsAgent : httpAgent,
        timeout: timeoutMs,
        headers: {
          'User-Agent': DEFAULT_UA,
          Referer: referer || `${parsed.protocol}//${parsed.host}/`,
        },
      },
      (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          const next = new URL(res.headers.location, parsed).toString();
          fetchBinaryBuffer(next, referer, timeoutMs).then(resolve).catch(reject);
          return;
        }
        if (status < 200 || status >= 400) {
          res.resume();
          return reject(new Error(`HTTP ${status}`));
        }
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }
    );
    req.on('timeout', () => req.destroy(new Error('Segment download timeout')));
    req.on('error', reject);
    req.end();
  });
}

async function fetchBinaryWithRetry(
  url: string,
  referer?: string,
  retries = 2
): Promise<Buffer> {
  let lastErr: any;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fetchBinaryBuffer(url, referer, 15000);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

function decryptAes128Segment(
  encrypted: Buffer,
  keyBuf: Buffer,
  seq: number,
  ivHex?: string
): Buffer {
  let iv: Buffer;
  if (ivHex) {
    const cleanHex = ivHex.replace(/^0x/i, '').padStart(32, '0').slice(0, 32);
    iv = Buffer.from(cleanHex, 'hex');
  } else {
    iv = Buffer.alloc(16, 0);
    iv.writeUInt32BE(Math.floor(seq / 0x100000000), 8);
    iv.writeUInt32BE(seq >>> 0, 12);
  }
  const decipher = crypto.createDecipheriv('aes-128-cbc', keyBuf, iv);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

export class DownloadManager {
  private store: LocalStore;
  private defaultDownloadsDir: string;
  private cancelledIds = new Set<string>();
  private activeQueue: string[] = [];
  private runningCount = 0;
  private readonly maxConcurrentTasks = 2;

  constructor(store: LocalStore) {
    this.store = store;
    this.defaultDownloadsDir = path.join(store.getDataDir(), 'downloads');
    this.ensureDir(this.getDownloadsDir());
  }

  private ensureDir(dir: string): void {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  public getDownloadsDir(): string {
    const custom = this.store.getSettings().downloadsDir?.trim();
    const target = custom || this.defaultDownloadsDir;
    try {
      this.ensureDir(target);
      return target;
    } catch {
      this.ensureDir(this.defaultDownloadsDir);
      return this.defaultDownloadsDir;
    }
  }

  public setDownloadsDir(rawDir: string): { ok: boolean; downloadsDir: string } {
    const trimmed = rawDir.trim();
    if (!trimmed) {
      this.ensureDir(this.defaultDownloadsDir);
      this.store.updateSettings({ downloadsDir: '' });
      return { ok: true, downloadsDir: this.defaultDownloadsDir };
    }
    const resolved = path.resolve(trimmed);
    fs.mkdirSync(resolved, { recursive: true });
    fs.accessSync(resolved, fs.constants.W_OK);
    this.store.updateSettings({ downloadsDir: resolved });
    return { ok: true, downloadsDir: resolved };
  }

  public getTaskM3u8Path(id: string): string {
    const task = this.store.getDownloadById(id);
    if (task?.filePath) {
      const sibling = path.join(path.dirname(task.filePath), `${id}.m3u8`);
      if (fs.existsSync(sibling)) return sibling;
    }
    return path.join(this.getDownloadsDir(), `${id}.m3u8`);
  }

  public listTasks(): DownloadTaskItem[] {
    return this.store.getDownloads();
  }

  public getTask(id: string): DownloadTaskItem | undefined {
    return this.store.getDownloadById(id);
  }

  public enqueueDownload(params: {
    title: string;
    episodeTitle: string;
    cover?: string;
    category?: MediaCategory;
    sourceId: string;
    sourceName: string;
    vodId: string;
    routeIndex?: number;
    episodeIndex?: number;
    sourceUrl: string;
    referer?: string;
  }): DownloadTaskItem {
    // Prevent duplicate task for the exact same show + episode if already completed or running
    const existing = this.store
      .getDownloads()
      .find(
        (d) =>
          d.title === params.title &&
          d.episodeTitle === params.episodeTitle &&
          (d.status === 'completed' ||
            d.status === 'downloading' ||
            d.status === 'queued')
      );
    if (existing) {
      return existing;
    }

    const id = `dl-${Date.now().toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const isMp4 = /\.mp4(\?|$)/i.test(params.sourceUrl);

    const task: DownloadTaskItem = {
      id,
      title: params.title.trim(),
      episodeTitle: params.episodeTitle.trim(),
      cover: params.cover || '',
      category: params.category || 'tv',
      sourceId: params.sourceId,
      sourceName: params.sourceName,
      vodId: params.vodId,
      routeIndex: Number(params.routeIndex || 0),
      episodeIndex: Number(params.episodeIndex || 0),
      sourceUrl: params.sourceUrl.trim(),
      referer: params.referer,
      streamType: isMp4 ? 'mp4' : 'hls',
      status: 'queued',
      progress: 0,
      downloadedBytes: 0,
      createdAt: new Date().toISOString(),
    };

    this.store.upsertDownload(task);
    this.activeQueue.push(id);
    this.pumpQueue();
    return task;
  }

  public retryTask(id: string): DownloadTaskItem | null {
    const task = this.store.getDownloadById(id);
    if (!task) return null;
    this.cancelledIds.delete(id);
    task.status = 'queued';
    task.progress = 0;
    task.downloadedBytes = 0;
    task.doneSegments = 0;
    task.error = undefined;
    this.store.upsertDownload(task);
    if (!this.activeQueue.includes(id)) {
      this.activeQueue.push(id);
    }
    this.pumpQueue();
    return task;
  }

  public deleteTask(id: string): boolean {
    this.cancelledIds.add(id);
    this.activeQueue = this.activeQueue.filter((q) => q !== id);
    const task = this.store.getDownloadById(id);
    if (task) {
      if (task.filePath && fs.existsSync(task.filePath)) {
        try {
          fs.unlinkSync(task.filePath);
        } catch {}
      }
      const m3u8Meta = this.getTaskM3u8Path(id);
      if (fs.existsSync(m3u8Meta)) {
        try {
          fs.unlinkSync(m3u8Meta);
        } catch {}
      }
    }
    return this.store.removeDownload(id);
  }

  public openFolderInExplorer(): { ok: boolean; path: string } {
    const dir = this.getDownloadsDir();
    const platform = process.platform;
    const cmd =
      platform === 'win32'
        ? `explorer "${dir}"`
        : platform === 'darwin'
        ? `open "${dir}"`
        : `xdg-open "${dir}"`;
    exec(cmd, () => {});
    return { ok: true, path: dir };
  }

  private pumpQueue(): void {
    while (
      this.runningCount < this.maxConcurrentTasks &&
      this.activeQueue.length > 0
    ) {
      const nextId = this.activeQueue.shift()!;
      const task = this.store.getDownloadById(nextId);
      if (!task || this.cancelledIds.has(nextId)) continue;
      this.runningCount++;
      this.executeTask(task)
        .catch(() => {})
        .finally(() => {
          this.runningCount--;
          this.pumpQueue();
        });
    }
  }

  private async executeTask(task: DownloadTaskItem): Promise<void> {
    task.status = 'downloading';
    task.error = undefined;
    this.store.upsertDownload(task);

    try {
      // 1. Sniff stream URL if not direct m3u8/mp4
      let streamUrl = task.sourceUrl;
      if (!/\.(m3u8|mp4)(\?|$)/i.test(streamUrl)) {
        const sniffed = await sniffStreamUrl(streamUrl, task.referer);
        if (sniffed.type === 'iframe') {
          throw new Error('该线路为网页嵌套源，请切换至直链/M3U8源后下载');
        }
        streamUrl = sniffed.streamUrl;
        task.streamType = sniffed.type === 'mp4' ? 'mp4' : 'hls';
      } else {
        task.streamType = /\.mp4(\?|$)/i.test(streamUrl) ? 'mp4' : 'hls';
      }

      if (task.streamType === 'mp4') {
        await this.downloadMp4(task, streamUrl);
      } else {
        await this.downloadHlsM3u8(task, streamUrl);
      }
    } catch (err: any) {
      if (this.cancelledIds.has(task.id)) {
        return;
      }
      task.status = 'failed';
      task.speedBps = 0;
      task.error = err?.message || '下载过程中发生网络错误';
      this.store.upsertDownload(task);
    }
  }

  private async downloadMp4(
    task: DownloadTaskItem,
    mp4Url: string
  ): Promise<void> {
    const safeName = `${sanitizeFileName(task.title)}_${sanitizeFileName(
      task.episodeTitle
    )}_${task.id.slice(-4)}.mp4`;
    const outPath = path.join(this.getDownloadsDir(), safeName);
    task.fileName = safeName;
    task.filePath = outPath;

    await new Promise<void>((resolve, reject) => {
      const parsed = new URL(mp4Url);
      const isHttps = parsed.protocol === 'https:';
      const lib = isHttps ? https : http;

      const req = lib.request(
        parsed,
        {
          method: 'GET',
          agent: isHttps ? insecureHttpsAgent : httpAgent,
          timeout: 20000,
          headers: {
            'User-Agent': DEFAULT_UA,
            Referer: task.referer || `${parsed.protocol}//${parsed.host}/`,
          },
        },
        (res) => {
          const status = res.statusCode || 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            const next = new URL(res.headers.location, parsed).toString();
            this.downloadMp4(task, next).then(resolve).catch(reject);
            return;
          }
          if (status < 200 || status >= 400) {
            res.resume();
            return reject(new Error(`HTTP ${status}`));
          }

          const totalLen = Number(res.headers['content-length'] || 0);
          const fileStream = fs.createWriteStream(outPath);
          let downloaded = 0;
          let lastTick = Date.now();
          let lastBytes = 0;

          res.on('data', (chunk: Buffer) => {
            if (this.cancelledIds.has(task.id)) {
              req.destroy();
              fileStream.close();
              return;
            }
            downloaded += chunk.length;
            fileStream.write(chunk);

            const now = Date.now();
            if (now - lastTick >= 600) {
              task.downloadedBytes = downloaded;
              task.speedBps = Math.round(
                ((downloaded - lastBytes) * 1000) / (now - lastTick)
              );
              if (totalLen > 0) {
                task.progress = Math.min(
                  99,
                  Math.round((downloaded / totalLen) * 100)
                );
              }
              lastTick = now;
              lastBytes = downloaded;
              this.store.upsertDownload(task);
            }
          });

          res.on('end', () => {
            fileStream.end(() => {
              task.downloadedBytes = downloaded;
              task.progress = 100;
              task.speedBps = 0;
              task.status = 'completed';
              task.completedAt = new Date().toISOString();
              task.offlinePlayUrl = `/api/downloads/${task.id}/media`;
              task.saveFileUrl = `/api/downloads/${task.id}/save`;
              this.store.upsertDownload(task);
              resolve();
            });
          });

          res.on('error', (err) => {
            fileStream.close();
            reject(err);
          });
        }
      );
      req.on('timeout', () => req.destroy(new Error('MP4 stream timeout')));
      req.on('error', reject);
      req.end();
    });
  }

  private async downloadHlsM3u8(
    task: DownloadTaskItem,
    initialM3u8Url: string
  ): Promise<void> {
    let currentUrl = initialM3u8Url;
    let playlistText = await fetchText(currentUrl, {
      headers: task.referer ? { Referer: task.referer } : {},
      timeoutMs: 10000,
    });

    if (!playlistText.includes('#EXTM3U')) {
      throw new Error('目标地址返回的不是有效的 M3U8 播放列表');
    }

    // 1. Resolve Master Playlist -> Best quality Media Playlist
    if (playlistText.includes('#EXT-X-STREAM-INF')) {
      const lines = playlistText.split(/\r?\n/).map((l) => l.trim());
      let bestBw = -1;
      let bestSubUrl = '';
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
          const bwMatch = lines[i].match(/BANDWIDTH=(\d+)/i);
          const bw = bwMatch ? Number(bwMatch[1]) : 0;
          for (let j = i + 1; j < lines.length; j++) {
            if (lines[j] && !lines[j].startsWith('#')) {
              if (bw >= bestBw) {
                bestBw = bw;
                bestSubUrl = new URL(lines[j], currentUrl).toString();
              }
              break;
            }
          }
        }
      }
      if (bestSubUrl) {
        currentUrl = bestSubUrl;
        playlistText = await fetchText(currentUrl, {
          headers: task.referer ? { Referer: task.referer } : {},
          timeoutMs: 10000,
        });
      }
    }

    // 2. Parse Media Playlist segments & AES-128 keys
    const lines = playlistText.split(/\r?\n/).map((l) => l.trim());
    let mediaSeq = 0;
    let currentKeyMethod: 'NONE' | 'AES-128' = 'NONE';
    let currentKeyUrl: string | undefined;
    let currentIvHex: string | undefined;
    let pendingDuration = 5.0;
    let targetDuration = 10;

    const segments: SegmentSpec[] = [];

    for (const line of lines) {
      if (!line) continue;
      if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
        mediaSeq = Number(line.split(':')[1]) || 0;
      } else if (line.startsWith('#EXT-X-TARGETDURATION:')) {
        targetDuration = Math.max(
          targetDuration,
          Math.ceil(Number(line.split(':')[1]) || 10)
        );
      } else if (line.startsWith('#EXT-X-KEY:')) {
        const methodMatch = line.match(/METHOD=([A-Z0-9-]+)/i);
        const method = (methodMatch?.[1] || 'NONE').toUpperCase();
        if (method === 'AES-128') {
          const uriMatch = line.match(/URI="([^"]+)"/i);
          const ivMatch = line.match(/IV=(0x[0-9a-fA-F]+)/i);
          currentKeyMethod = 'AES-128';
          currentKeyUrl = uriMatch
            ? new URL(uriMatch[1], currentUrl).toString()
            : undefined;
          currentIvHex = ivMatch?.[1];
        } else {
          currentKeyMethod = 'NONE';
          currentKeyUrl = undefined;
          currentIvHex = undefined;
        }
      } else if (line.startsWith('#EXTINF:')) {
        const dur = parseFloat(line.slice(8).split(',')[0]);
        if (!Number.isNaN(dur) && dur > 0) pendingDuration = dur;
      } else if (!line.startsWith('#')) {
        const segUrl = new URL(line, currentUrl).toString();
        const idx = segments.length;
        segments.push({
          index: idx,
          seq: mediaSeq + idx,
          duration: pendingDuration,
          url: segUrl,
          keyMethod: currentKeyMethod,
          keyUrl: currentKeyUrl,
          ivHex: currentIvHex,
        });
        pendingDuration = 5.0;
      }
    }

    if (segments.length === 0) {
      throw new Error('未在 M3U8 列表中解析到可下载的视频分片');
    }

    const safeName = `${sanitizeFileName(task.title)}_${sanitizeFileName(
      task.episodeTitle
    )}_${task.id.slice(-4)}.ts`;
    const targetDir = this.getDownloadsDir();
    const outPath = path.join(targetDir, safeName);
    const localM3u8Path = path.join(targetDir, `${task.id}.m3u8`);

    task.fileName = safeName;
    task.filePath = outPath;
    task.totalSegments = segments.length;
    task.doneSegments = 0;
    this.store.upsertDownload(task);

    const keyCache = new Map<string, Buffer>();
    const fd = fs.openSync(outPath, 'w');
    const byteRanges: Array<{ duration: number; offset: number; length: number }> =
      [];
    let byteOffset = 0;
    const batchSize = 6;
    let lastSpeedTick = Date.now();
    let bytesSinceTick = 0;

    try {
      for (let start = 0; start < segments.length; start += batchSize) {
        if (this.cancelledIds.has(task.id)) {
          throw new Error('DOWNLOAD_CANCELLED');
        }
        const batch = segments.slice(start, start + batchSize);

        // Pre-fetch any needed AES keys in this batch
        for (const seg of batch) {
          if (
            seg.keyMethod === 'AES-128' &&
            seg.keyUrl &&
            !keyCache.has(seg.keyUrl)
          ) {
            const kBuf = await fetchBinaryWithRetry(seg.keyUrl, task.referer);
            keyCache.set(seg.keyUrl, kBuf);
          }
        }

        // Download all segments in batch concurrently
        const buffers = await Promise.all(
          batch.map(async (seg) => {
            const raw = await fetchBinaryWithRetry(seg.url, task.referer);
            if (
              seg.keyMethod === 'AES-128' &&
              seg.keyUrl &&
              keyCache.has(seg.keyUrl)
            ) {
              return decryptAes128Segment(
                raw,
                keyCache.get(seg.keyUrl)!,
                seg.seq,
                seg.ivHex
              );
            }
            return raw;
          })
        );

        // Write buffers sequentially to preserve exact MPEG-TS order & record byte ranges
        for (let i = 0; i < buffers.length; i++) {
          const buf = buffers[i];
          fs.writeSync(fd, buf, 0, buf.length, byteOffset);
          byteRanges.push({
            duration: batch[i].duration,
            offset: byteOffset,
            length: buf.length,
          });
          byteOffset += buf.length;
          bytesSinceTick += buf.length;
        }

        task.doneSegments = Math.min(segments.length, start + batch.length);
        task.downloadedBytes = byteOffset;
        task.progress = Math.min(
          99,
          Math.round((task.doneSegments / segments.length) * 100)
        );

        const now = Date.now();
        if (now - lastSpeedTick >= 500) {
          task.speedBps = Math.round(
            (bytesSinceTick * 1000) / Math.max(1, now - lastSpeedTick)
          );
          lastSpeedTick = now;
          bytesSinceTick = 0;
        }
        this.store.upsertDownload(task);
      }
    } finally {
      fs.closeSync(fd);
    }

    // 3. Generate local HLS v4 Byte-Range VOD playlist so hls.js plays offline with seeking!
    const m3u8Lines = [
      '#EXTM3U',
      '#EXT-X-VERSION:4',
      `#EXT-X-TARGETDURATION:${targetDuration}`,
      '#EXT-X-PLAYLIST-TYPE:VOD',
      '#EXT-X-MEDIA-SEQUENCE:0',
    ];
    for (const br of byteRanges) {
      m3u8Lines.push(`#EXTINF:${br.duration.toFixed(3)},`);
      m3u8Lines.push(`#EXT-X-BYTERANGE:${br.length}@${br.offset}`);
      m3u8Lines.push(`/api/downloads/${task.id}/media`);
    }
    m3u8Lines.push('#EXT-X-ENDLIST');
    fs.writeFileSync(localM3u8Path, m3u8Lines.join('\n'), 'utf-8');

    task.progress = 100;
    task.speedBps = 0;
    task.status = 'completed';
    task.completedAt = new Date().toISOString();
    task.offlinePlayUrl = `/api/downloads/${task.id}/index.m3u8`;
    task.saveFileUrl = `/api/downloads/${task.id}/save`;
    this.store.upsertDownload(task);
  }
}
