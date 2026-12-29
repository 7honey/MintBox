import cors from 'cors';
import express from 'express';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { DownloadManager } from './downloadManager';
import { createApiRouter } from './routes/apiRoutes';
import { createProxyRouter } from './routes/proxyRoutes';
import { LocalStore } from './store/db';
import { WatchTogetherHub } from './wsRooms';

// Optional embedded static assets injected at build time for Node SEA single-binary executable!
declare global {
  // eslint-disable-next-line no-var
  var __KAZETV_EMBEDDED_ASSETS__:
    | Record<string, { mime: string; base64: string }>
    | undefined;
}

export interface StartServerOptions {
  port?: number;
  host?: string;
  dataDir?: string;
}

export function startKazeServer(
  options: StartServerOptions = {}
): Promise<{ server: http.Server; port: number; store: LocalStore }> {
  const port = Number(options.port ?? process.env.PORT ?? 3090);
  const host = options.host || process.env.HOST || '0.0.0.0';

  // Determine default dataDir next to binary when running as packaged executable
  const defaultDataDir =
    options.dataDir ||
    process.env.KAZETV_DATA_DIR ||
    path.join(process.cwd(), 'data');

  const store = new LocalStore(defaultDataDir);
  const roomsHub = new WatchTogetherHub();
  const downloads = new DownloadManager(store);
  let boundPort = port;

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '16mb' }));

  app.use('/api/proxy', createProxyRouter());
  app.use(
    '/api',
    createApiRouter(store, roomsHub, downloads, () => boundPort)
  );

  // Serve frontend: 1) Embedded SEA assets if present, or 2) dist/public on disk
  const embedded = globalThis.__KAZETV_EMBEDDED_ASSETS__;
  const distPublicCandidates = [
    path.join(__dirname, 'public'),
    path.join(__dirname, '../public'),
    path.join(__dirname, '../../dist/public'),
    path.join(process.cwd(), 'dist/public'),
  ];
  const diskPublicDir = distPublicCandidates.find((d) =>
    fs.existsSync(path.join(d, 'index.html'))
  );

  if (embedded && Object.keys(embedded).length > 0) {
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const cleanPath = req.path === '/' ? '/index.html' : req.path;
      const asset = embedded[cleanPath] || embedded['/index.html'];
      if (!asset) {
        res.status(404).send('Frontend asset missing');
        return;
      }
      res.setHeader('Content-Type', asset.mime);
      if (cleanPath.startsWith('/assets/')) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      }
      res.send(Buffer.from(asset.base64, 'base64'));
    });
  } else if (diskPublicDir) {
    app.use(express.static(diskPublicDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(diskPublicDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.send('MintBox Backend API is running. Build frontend with npm run build.');
    });
  }

  const server = http.createServer(app);
  roomsHub.attach(server);

  const shutdown = () => {
    store.flush();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addr = server.address();
      const actualPort =
        typeof addr === 'object' && addr ? addr.port : port;
      boundPort = actualPort;

      const lanIps: string[] = [];
      const nets = os.networkInterfaces();
      for (const list of Object.values(nets)) {
        for (const net of list || []) {
          if (net.family === 'IPv4' && !net.internal) {
            lanIps.push(net.address);
          }
        }
      }

      console.log('====================================================');
      console.log('  🎬 MintBox 薄荷剧场 · 全品类多源追剧追番追影平台已启动');
      console.log(`  ▶ 本机访问:   http://127.0.0.1:${actualPort}`);
      for (const ip of lanIps) {
        console.log(`  ▶ 好友局域网: http://${ip}:${actualPort}`);
      }
      console.log(`  ▶ 数据目录:   ${defaultDataDir}`);
      console.log('====================================================');

      resolve({ server, port: actualPort, store });
    });
  });
}

// Auto-start if executed directly (not imported by Electron main)
if (process.env.KAZETV_EMBEDDED_IN_ELECTRON !== '1') {
  startKazeServer().catch((err) => {
    console.error('[MintBox] Server failed to start:', err);
    process.exit(1);
  });
}
