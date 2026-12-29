import { StreamProbeCandidate, StreamProbeResult } from '../../shared/types';

const PROBE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

const MAX_SAMPLE_BYTES = 200 * 1024; // Read up to 200 KB of first video segment to measure real throughput
const MAX_SEGMENT_READ_MS = 1350;

function resolveRelativeUrl(uri: string, baseUrl: string): string {
  try {
    return new URL(uri, baseUrl).toString();
  } catch {
    return uri;
  }
}

function classifyGrade(
  ok: boolean,
  speedBps: number,
  latencyMs: number
): StreamProbeResult['grade'] {
  if (!ok) return 'dead';
  if (speedBps >= 2.2 * 1024 * 1024 && latencyMs <= 900) return 'ultra';
  if (speedBps >= 800 * 1024 && latencyMs <= 1600) return 'fast';
  if (speedBps >= 280 * 1024) return 'normal';
  return 'slow';
}

function computeFluencyScore(
  ok: boolean,
  speedBps: number,
  latencyMs: number
): number {
  if (!ok) return -1;
  // Prioritize real segment bandwidth (KB/s) while penalizing high startup latency
  const kbps = speedBps / 1024;
  return Math.max(1, Math.round(kbps - latencyMs * 0.45));
}

async function measureChunkThroughput(
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  rangeHeader?: string
): Promise<{ bytes: number; elapsedMs: number; ttfbMs: number }> {
  const start = Date.now();
  const reqHeaders: Record<string, string> = { ...headers };
  if (rangeHeader) reqHeaders.Range = rangeHeader;

  const res = await fetch(url, {
    headers: reqHeaders,
    redirect: 'follow',
    signal,
  });
  const ttfbMs = Math.max(1, Date.now() - start);
  if (!res.ok && res.status !== 206) {
    throw new Error(`HTTP ${res.status}`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    const buf = await res.arrayBuffer();
    return {
      bytes: buf.byteLength,
      elapsedMs: Math.max(1, Date.now() - start),
      ttfbMs,
    };
  }

  let bytes = 0;
  const readStart = Date.now();
  try {
    while (bytes < MAX_SAMPLE_BYTES) {
      if (Date.now() - readStart >= MAX_SEGMENT_READ_MS) break;
      const { done, value } = await reader.read();
      if (done) break;
      if (value) bytes += value.byteLength;
    }
  } catch (err) {
    // If we already collected meaningful bytes before abort/timeout, still count them
    if (bytes < 16 * 1024) throw err;
  } finally {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
  }

  const elapsedMs = Math.max(1, Date.now() - readStart);
  return { bytes, elapsedMs, ttfbMs };
}

function extractFirstM3u8Target(
  playlistText: string,
  baseUrl: string
): { isMaster: boolean; targetUrl: string } | null {
  const lines = playlistText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let expectVariant = false;
  for (const line of lines) {
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      expectVariant = true;
      continue;
    }
    if (line.startsWith('#')) continue;
    const resolved = resolveRelativeUrl(line, baseUrl);
    if (expectVariant || /\.m3u8(\?|$)/i.test(resolved)) {
      return { isMaster: true, targetUrl: resolved };
    }
    return { isMaster: false, targetUrl: resolved };
  }
  return null;
}

async function probeSingleStream(
  cand: StreamProbeCandidate,
  timeoutMs: number
): Promise<StreamProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();

  try {
    const parsedUrl = new URL(cand.url);
    const headers: Record<string, string> = {
      'User-Agent': PROBE_UA,
      Referer: `${parsedUrl.origin}/`,
      Accept: '*/*',
    };

    const isMp4 = /\.mp4(\?|$)/i.test(cand.url);
    if (isMp4) {
      const sample = await measureChunkThroughput(
        cand.url,
        headers,
        controller.signal,
        `bytes=0-${MAX_SAMPLE_BYTES - 1}`
      );
      if (sample.bytes <= 0) throw new Error('空视频流');
      const speedBps = Math.round((sample.bytes * 1000) / sample.elapsedMs);
      const latencyMs = sample.ttfbMs;
      return {
        ...cand,
        ok: true,
        latencyMs,
        speedBps,
        score: computeFluencyScore(true, speedBps, latencyMs),
        grade: classifyGrade(true, speedBps, latencyMs),
      };
    }

    // Fetch HLS manifest (or verify content-type)
    const res = await fetch(cand.url, {
      headers,
      redirect: 'follow',
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - start);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const finalUrl = res.url || cand.url;

    // If upstream redirected directly to video/mp4 binary
    if (contentType.includes('video/')) {
      const reader = res.body?.getReader();
      let bytes = 0;
      const readStart = Date.now();
      if (reader) {
        while (bytes < MAX_SAMPLE_BYTES && Date.now() - readStart < MAX_SEGMENT_READ_MS) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) bytes += value.byteLength;
        }
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
      }
      const speedBps =
        bytes > 0
          ? Math.round((bytes * 1000) / Math.max(1, Date.now() - readStart))
          : 512 * 1024;
      return {
        ...cand,
        ok: true,
        latencyMs,
        speedBps,
        score: computeFluencyScore(true, speedBps, latencyMs),
        grade: classifyGrade(true, speedBps, latencyMs),
      };
    }

    let manifestText = await res.text();
    let manifestBase = finalUrl;

    if (!manifestText.includes('#EXTM3U')) {
      throw new Error('非有效 M3U8 视频流');
    }

    let target = extractFirstM3u8Target(manifestText, manifestBase);
    // Follow 1-level master playlist -> media playlist
    if (target?.isMaster) {
      const subRes = await fetch(target.targetUrl, {
        headers,
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!subRes.ok) throw new Error(`子播放列表 HTTP ${subRes.status}`);
      manifestText = await subRes.text();
      manifestBase = subRes.url || target.targetUrl;
      if (!manifestText.includes('#EXTM3U')) {
        throw new Error('子播放列表格式异常');
      }
      target = extractFirstM3u8Target(manifestText, manifestBase);
    }

    if (!target?.targetUrl) {
      throw new Error('播放列表无可用分片');
    }

    // Measure actual download speed of the first video segment!
    const sample = await measureChunkThroughput(
      target.targetUrl,
      headers,
      controller.signal
    );
    if (sample.bytes <= 0) {
      throw new Error('视频分片为空');
    }

    const totalLatency = Math.min(timeoutMs, latencyMs + Math.round(sample.ttfbMs * 0.5));
    const speedBps = Math.round((sample.bytes * 1000) / sample.elapsedMs);
    return {
      ...cand,
      ok: true,
      latencyMs: totalLatency,
      speedBps,
      score: computeFluencyScore(true, speedBps, totalLatency),
      grade: classifyGrade(true, speedBps, totalLatency),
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
        err?.name === 'AbortError'
          ? '测速超时'
          : err?.message || '线路不可用',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeStreamCandidates(
  candidates: StreamProbeCandidate[],
  timeoutMs = 2800
): Promise<StreamProbeResult[]> {
  const safeList = candidates
    .filter((c) => c && typeof c.url === 'string' && /^https?:\/\//i.test(c.url))
    .slice(0, 12);

  if (safeList.length === 0) return [];

  const results = await Promise.all(
    safeList.map((cand) => probeSingleStream(cand, timeoutMs))
  );

  // Sort fastest & most fluent playable routes first
  return results.sort((a, b) => {
    if (a.ok !== b.ok) return a.ok ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return a.latencyMs - b.latencyMs;
  });
}
