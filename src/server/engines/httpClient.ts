import http from 'http';
import https from 'https';
import zlib from 'zlib';
import { URL } from 'url';

export interface HttpFetchOptions {
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  cacheTtlMs?: number;
  maxRedirects?: number;
}

interface CacheEntry {
  expiresAt: number;
  value: string;
}

const memoryCache = new Map<string, CacheEntry>();

const insecureHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
});

const httpAgent = new http.Agent({
  keepAlive: true,
});

export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export async function fetchText(
  targetUrl: string,
  options: HttpFetchOptions = {}
): Promise<string> {
  const {
    method = 'GET',
    headers = {},
    body,
    timeoutMs = 6500,
    cacheTtlMs = 0,
    maxRedirects = 4,
  } = options;

  const cacheKey = `${method}:${targetUrl}:${body || ''}`;
  if (cacheTtlMs > 0 && method === 'GET') {
    const cached = memoryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  const text = await rawRequestText(targetUrl, {
    method,
    headers,
    body,
    timeoutMs,
    maxRedirects,
  });

  if (cacheTtlMs > 0 && method === 'GET' && text) {
    if (memoryCache.size > 600) {
      const firstKey = memoryCache.keys().next().value;
      if (firstKey) memoryCache.delete(firstKey);
    }
    memoryCache.set(cacheKey, {
      expiresAt: Date.now() + cacheTtlMs,
      value: text,
    });
  }

  return text;
}

export async function fetchJson<T = unknown>(
  targetUrl: string,
  options: HttpFetchOptions = {}
): Promise<T> {
  const text = await fetchText(targetUrl, options);
  const trimmed = text.trim().replace(/^\uFEFF/, '');
  return JSON.parse(trimmed) as T;
}

function rawRequestText(
  targetUrl: string,
  opts: Required<Omit<HttpFetchOptions, 'cacheTtlMs' | 'body'>> & { body?: string }
): Promise<string> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch (err) {
      return reject(new Error(`Invalid URL: ${targetUrl}`));
    }

    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;

    const reqHeaders: Record<string, string> = {
      'User-Agent': DEFAULT_UA,
      Accept: 'application/json, text/plain, text/html, */*',
      'Accept-Encoding': 'gzip, deflate',
      ...opts.headers,
    };

    if (opts.body && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
    }

    const req = lib.request(
      parsed,
      {
        method: opts.method,
        headers: reqHeaders,
        agent: isHttps ? insecureHttpsAgent : httpAgent,
        timeout: opts.timeoutMs,
      },
      (res) => {
        const status = res.statusCode || 0;
        if (
          status >= 300 &&
          status < 400 &&
          res.headers.location &&
          opts.maxRedirects > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          rawRequestText(nextUrl, {
            ...opts,
            maxRedirects: opts.maxRedirects - 1,
          })
            .then(resolve)
            .catch(reject);
          return;
        }

        if (status < 200 || status >= 400) {
          res.resume();
          return reject(new Error(`HTTP ${status} for ${targetUrl}`));
        }

        const encoding = (res.headers['content-encoding'] || '').toLowerCase();
        let stream: NodeJS.ReadableStream = res;
        if (encoding === 'gzip') {
          stream = res.pipe(zlib.createGunzip());
        } else if (encoding === 'deflate') {
          stream = res.pipe(zlib.createInflate());
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        const maxBytes = 8 * 1024 * 1024; // 8MB safety cap for JSON/HTML

        stream.on('data', (chunk: Buffer) => {
          totalBytes += chunk.length;
          if (totalBytes <= maxBytes) {
            chunks.push(chunk);
          } else {
            req.destroy(new Error('Response exceeded maximum size limit'));
          }
        });

        stream.on('end', () => {
          resolve(Buffer.concat(chunks).toString('utf-8'));
        });

        stream.on('error', (err) => {
          reject(err);
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timeout (${opts.timeoutMs}ms): ${targetUrl}`));
    });

    req.on('error', (err) => {
      reject(err);
    });

    if (opts.body) {
      req.write(opts.body);
    }
    req.end();
  });
}
