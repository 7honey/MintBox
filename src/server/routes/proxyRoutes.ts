import { Router, Request, Response } from 'express';
import http from 'http';
import https from 'https';
import { URL } from 'url';
import { DEFAULT_UA, fetchText } from '../engines/httpClient';

const insecureHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
});

const httpAgent = new http.Agent({
  keepAlive: true,
});

function inferReferer(targetUrl: URL): string {
  const host = targetUrl.hostname.toLowerCase();
  if (host.includes('doubanio.com') || host.includes('douban.com')) {
    return 'https://movie.douban.com/';
  }
  if (host.includes('hdslb.com') || host.includes('bilibili.com')) {
    return 'https://www.bilibili.com/';
  }
  return `${targetUrl.protocol}//${targetUrl.host}/`;
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.startsWith('169.254.')
  );
}

export function createProxyRouter(): Router {
  const router = Router();

  /**
   * 防盗链海报图片代理 (支持豆瓣、B站及各类影视源海报无缝加载)
   */
  router.get('/image', (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      res.status(400).send('Invalid image url');
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).send('Malformed url');
      return;
    }

    if (isPrivateOrBlockedHost(parsed.hostname)) {
      res.status(403).send('Forbidden target');
      return;
    }

    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;

    const upstreamReq = lib.request(
      parsed,
      {
        method: 'GET',
        agent: isHttps ? insecureHttpsAgent : httpAgent,
        timeout: 7000,
        headers: {
          'User-Agent': DEFAULT_UA,
          Referer: inferReferer(parsed),
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
      },
      (upstreamRes) => {
        const status = upstreamRes.statusCode || 502;
        if (
          status >= 300 &&
          status < 400 &&
          upstreamRes.headers.location
        ) {
          upstreamRes.resume();
          const redirected = new URL(
            upstreamRes.headers.location,
            parsed
          ).toString();
          res.redirect(
            `/api/proxy/image?url=${encodeURIComponent(redirected)}`
          );
          return;
        }

        res.status(status);
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        if (upstreamRes.headers['content-type']) {
          res.setHeader('Content-Type', upstreamRes.headers['content-type']);
        }
        upstreamRes.pipe(res);
      }
    );

    upstreamReq.on('timeout', () => {
      upstreamReq.destroy();
      if (!res.headersSent) res.status(504).end();
    });

    upstreamReq.on('error', () => {
      if (!res.headersSent) res.status(502).end();
    });

    req.on('close', () => {
      if (!res.writableEnded) upstreamReq.destroy();
    });

    upstreamReq.end();
  });

  /**
   * 智能 HLS (.m3u8) 播放列表重写与媒体分片 (.ts / .m4s / .mp4) 流式代理
   */
  router.get('/stream', async (req: Request, res: Response) => {
    const rawUrl = String(req.query.url || '').trim();
    const customReferer = String(req.query.referer || '').trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      res.status(400).send('Invalid stream url');
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).send('Malformed stream url');
      return;
    }

    if (isPrivateOrBlockedHost(parsed.hostname)) {
      res.status(403).send('Forbidden target');
      return;
    }

    const looksLikeM3u8 = /\.m3u8(\?|$)/i.test(rawUrl);

    if (looksLikeM3u8) {
      try {
        const playlistText = await fetchText(rawUrl, {
          headers: {
            Referer: customReferer || inferReferer(parsed),
          },
          timeoutMs: 8000,
        });

        if (playlistText.trimStart().startsWith('#EXTM3U')) {
          const rewritten = rewriteM3u8Playlist(
            playlistText,
            parsed,
            customReferer
          );
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.send(rewritten);
          return;
        }
      } catch (err: any) {
        res.status(502).send(err?.message || 'Failed to proxy m3u8');
        return;
      }
    }

    // Binary stream passthrough (.ts, .mp4, .key, .m4s, etc.) with Range header support
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;

    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_UA,
      Referer: customReferer || inferReferer(parsed),
    };
    if (req.headers.range) {
      headers['Range'] = req.headers.range;
    }

    const upstreamReq = lib.request(
      parsed,
      {
        method: 'GET',
        agent: isHttps ? insecureHttpsAgent : httpAgent,
        timeout: 12000,
        headers,
      },
      (upstreamRes) => {
        const status = upstreamRes.statusCode || 502;
        if (
          status >= 300 &&
          status < 400 &&
          upstreamRes.headers.location
        ) {
          upstreamRes.resume();
          const redirected = new URL(
            upstreamRes.headers.location,
            parsed
          ).toString();
          res.redirect(
            `/api/proxy/stream?url=${encodeURIComponent(redirected)}${
              customReferer ? `&referer=${encodeURIComponent(customReferer)}` : ''
            }`
          );
          return;
        }

        res.status(status);
        res.setHeader('Access-Control-Allow-Origin', '*');
        const forwardHeaders = [
          'content-type',
          'content-length',
          'content-range',
          'accept-ranges',
        ];
        for (const h of forwardHeaders) {
          const val = upstreamRes.headers[h];
          if (val) res.setHeader(h, val);
        }
        upstreamRes.pipe(res);
      }
    );

    upstreamReq.on('timeout', () => {
      upstreamReq.destroy();
      if (!res.headersSent) res.status(504).end();
    });

    upstreamReq.on('error', () => {
      if (!res.headersSent) res.status(502).end();
    });

    req.on('close', () => {
      if (!res.writableEnded) upstreamReq.destroy();
    });

    upstreamReq.end();
  });

  return router;
}

function rewriteM3u8Playlist(
  content: string,
  baseUrl: URL,
  referer: string
): string {
  const refParam = referer ? `&referer=${encodeURIComponent(referer)}` : '';
  const wrapUrl = (rawRef: string) => {
    try {
      const abs = new URL(rawRef.trim(), baseUrl).toString();
      return `/api/proxy/stream?url=${encodeURIComponent(abs)}${refParam}`;
    } catch {
      return rawRef;
    }
  };

  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        // Rewrite URI="..." inside #EXT-X-KEY or #EXT-X-MAP
        return trimmed.replace(/URI="([^"]+)"/g, (_m, uri) => {
          return `URI="${wrapUrl(uri)}"`;
        });
      }
      return wrapUrl(trimmed);
    })
    .join('\n');
}
