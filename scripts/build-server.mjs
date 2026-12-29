import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'dist/public');

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function collectPublicAssets(dir, prefix = '') {
  const assets = {};
  if (!fs.existsSync(dir)) return assets;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    const webPath = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      Object.assign(assets, collectPublicAssets(fullPath, webPath));
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      const mime = MIME_MAP[ext] || 'application/octet-stream';
      const base64 = fs.readFileSync(fullPath).toString('base64');
      assets[webPath] = { mime, base64 };
    }
  }
  return assets;
}

async function main() {
  console.log('[build-server] Bundling dist/server.cjs ...');
  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src/server/index.ts')],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['bufferutil', 'utf-8-validate'],
    outfile: path.join(rootDir, 'dist/server.cjs'),
    minify: true,
    logLevel: 'info',
  });

  console.log('[build-server] Bundling self-contained dist/server-sea.cjs with embedded frontend assets...');
  const embeddedAssets = collectPublicAssets(publicDir);
  console.log(
    `[build-server] Embedded ${Object.keys(embeddedAssets).length} frontend static files.`
  );

  await esbuild.build({
    entryPoints: [path.join(rootDir, 'src/server/index.ts')],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['bufferutil', 'utf-8-validate'],
    outfile: path.join(rootDir, 'dist/server-sea.cjs'),
    minify: true,
    banner: {
      js: `globalThis.__KAZETV_EMBEDDED_ASSETS__ = ${JSON.stringify(embeddedAssets)};`,
    },
    logLevel: 'info',
  });

  console.log('[build-server] Server build complete!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
