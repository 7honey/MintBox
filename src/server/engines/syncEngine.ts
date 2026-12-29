import http from 'http';
import https from 'https';
import { URL } from 'url';
import { SyncSnapshot, WebDavSyncConfig } from '../../shared/types';
import { DEFAULT_UA } from './httpClient';

const insecureHttpsAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
});

const httpAgent = new http.Agent({
  keepAlive: true,
});

export function buildWebDavFileUrl(
  serverUrl: string,
  remotePath: string
): { fileUrl: string; dirUrl?: string } {
  const base = serverUrl.trim().replace(/\/+$/, '') + '/';
  const cleanRel = (remotePath || 'kazetv-sync.json')
    .trim()
    .replace(/^\/+/, '');
  const fileUrl = new URL(cleanRel, base).toString();
  const slashIdx = cleanRel.lastIndexOf('/');
  const dirUrl =
    slashIdx > 0
      ? new URL(cleanRel.slice(0, slashIdx) + '/', base).toString()
      : undefined;
  return { fileUrl, dirUrl };
}

function webdavRawRequest(
  targetUrl: string,
  method: string,
  authHeader: string,
  body?: string,
  extraHeaders: Record<string, string> = {}
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return reject(new Error(`无效的 WebDAV 地址: ${targetUrl}`));
    }

    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const payloadBuf = body !== undefined ? Buffer.from(body, 'utf-8') : null;

    const headers: Record<string, string> = {
      'User-Agent': DEFAULT_UA,
      Authorization: authHeader,
      ...extraHeaders,
    };
    if (payloadBuf) {
      headers['Content-Length'] = String(payloadBuf.length);
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json; charset=utf-8';
      }
    }

    const req = lib.request(
      parsed,
      {
        method,
        headers,
        agent: isHttps ? insecureHttpsAgent : httpAgent,
        timeout: 10000,
      },
      (res) => {
        const status = res.statusCode || 0;
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status,
            body: Buffer.concat(chunks).toString('utf-8'),
          });
        });
        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('WebDAV 连接超时'));
    });
    req.on('error', reject);

    if (payloadBuf) req.write(payloadBuf);
    req.end();
  });
}

function makeBasicAuth(username: string, password = ''): string {
  const token = Buffer.from(`${username}:${password}`, 'utf-8').toString(
    'base64'
  );
  return `Basic ${token}`;
}

export async function testWebDavConnection(
  cfg: WebDavSyncConfig
): Promise<{ ok: boolean; message: string }> {
  if (!cfg.serverUrl || !cfg.username) {
    return { ok: false, message: '请填写 WebDAV 服务器地址和账号' };
  }
  const auth = makeBasicAuth(cfg.username, cfg.password || '');
  const base = cfg.serverUrl.trim().replace(/\/+$/, '') + '/';

  try {
    const res = await webdavRawRequest(base, 'PROPFIND', auth, undefined, {
      Depth: '0',
    });
    if (res.status >= 200 && res.status < 300) {
      return { ok: true, message: 'WebDAV 连接与认证成功 ✓' };
    }
    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        message: `WebDAV 账号或应用密码认证失败 (HTTP ${res.status})`,
      };
    }
    return {
      ok: res.status < 500,
      message: `WebDAV 响应状态 HTTP ${res.status}`,
    };
  } catch (err: any) {
    return { ok: false, message: err?.message || '无法连接至 WebDAV 服务器' };
  }
}

export async function pullSnapshotFromWebDav(
  cfg: WebDavSyncConfig
): Promise<SyncSnapshot | null> {
  const auth = makeBasicAuth(cfg.username, cfg.password || '');
  const { fileUrl } = buildWebDavFileUrl(cfg.serverUrl, cfg.remotePath);
  const res = await webdavRawRequest(fileUrl, 'GET', auth);
  if (res.status === 404) {
    return null;
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error(`WebDAV 认证失败 (HTTP ${res.status})，请检查用户名和应用密码`);
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`WebDAV 读取失败 (HTTP ${res.status})`);
  }
  return JSON.parse(res.body.trim().replace(/^\uFEFF/, '')) as SyncSnapshot;
}

export async function pushSnapshotToWebDav(
  cfg: WebDavSyncConfig,
  snapshot: SyncSnapshot
): Promise<void> {
  const auth = makeBasicAuth(cfg.username, cfg.password || '');
  const { fileUrl, dirUrl } = buildWebDavFileUrl(cfg.serverUrl, cfg.remotePath);

  if (dirUrl) {
    // Best-effort MKCOL in case user specified a subfolder like KazeTV/kazetv-sync.json
    await webdavRawRequest(dirUrl, 'MKCOL', auth).catch(() => {});
  }

  const res = await webdavRawRequest(
    fileUrl,
    'PUT',
    auth,
    JSON.stringify(snapshot, null, 2)
  );
  if (res.status === 401 || res.status === 403) {
    throw new Error(`WebDAV 写入认证失败 (HTTP ${res.status})`);
  }
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`WebDAV 上传同步文件失败 (HTTP ${res.status})`);
  }
}

export async function peerBidirectionalSync(
  peerBaseUrl: string,
  localSnapshot: SyncSnapshot,
  accessCode = ''
): Promise<SyncSnapshot> {
  const cleanUrl =
    peerBaseUrl.trim().replace(/\/+$/, '') + '/api/sync/peer-merge';
  const authHeaders: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
  };
  if (accessCode) {
    authHeaders['x-access-code'] = accessCode;
  }

  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(cleanUrl);
    } catch {
      return reject(new Error(`无效的设备同步地址: ${peerBaseUrl}`));
    }
    const isHttps = parsed.protocol === 'https:';
    const lib = isHttps ? https : http;
    const payload = Buffer.from(JSON.stringify({ snapshot: localSnapshot }), 'utf-8');
    authHeaders['Content-Length'] = String(payload.length);

    const req = lib.request(
      parsed,
      {
        method: 'POST',
        headers: authHeaders,
        agent: isHttps ? insecureHttpsAgent : httpAgent,
        timeout: 10000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          const txt = Buffer.concat(chunks).toString('utf-8');
          if ((res.statusCode || 500) >= 400) {
            return reject(
              new Error(`对端设备拒绝或不可达 (HTTP ${res.statusCode})`)
            );
          }
          try {
            const data = JSON.parse(txt);
            resolve(data.merged as SyncSnapshot);
          } catch {
            reject(new Error('对端返回的同步数据格式异常'));
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('连接对端设备超时，请确认在同一局域网')));
    req.on('error', (err) => reject(new Error(`无法连接至对端设备: ${err.message}`)));
    req.write(payload);
    req.end();
  });
}
