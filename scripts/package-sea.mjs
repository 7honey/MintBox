import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const releaseDir = path.join(rootDir, 'release/MintBox-Server-Portable-linux-x64');

fs.mkdirSync(releaseDir, { recursive: true });

const seaConfigPath = path.join(rootDir, 'dist/sea-config.json');
const seaBlobPath = path.join(rootDir, 'dist/sea-prep.blob');
const outputBinary = path.join(releaseDir, 'mintbox');

fs.writeFileSync(
  seaConfigPath,
  JSON.stringify(
    {
      main: path.join(rootDir, 'dist/server-sea.cjs'),
      output: seaBlobPath,
      disableExperimentalSEAWarning: true,
      useCodeCache: true,
    },
    null,
    2
  )
);

console.log('[package-sea] Generating Node 20 SEA blob...');
execSync(`node --experimental-sea-config "${seaConfigPath}"`, {
  cwd: rootDir,
  stdio: 'inherit',
});

console.log('[package-sea] Copying Node runtime binary...');
fs.copyFileSync(process.execPath, outputBinary);
fs.chmodSync(outputBinary, 0o755);

console.log('[package-sea] Injecting SEA application payload via postject...');
execSync(
  `npx postject "${outputBinary}" NODE_SEA_BLOB "${seaBlobPath}" --sentinel-fuse NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2`,
  {
    cwd: rootDir,
    stdio: 'inherit',
  }
);

// Create convenient launcher scripts for user and friends
const startScript = `#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
export PORT="\${PORT:-3090}"
export KAZETV_DATA_DIR="\${KAZETV_DATA_DIR:-\$DIR/data}"
echo "正在启动 MintBox 薄荷剧场独立服务 (端口: \$PORT)..."
exec "\$DIR/mintbox"
`;
const startShPath = path.join(releaseDir, 'start.sh');
fs.writeFileSync(startShPath, startScript, 'utf-8');
fs.chmodSync(startShPath, 0o755);

// Create tar.gz archive in release/
execSync(
  `tar -czf "${path.join(
    rootDir,
    'release/MintBox-Server-Portable-linux-x64.tar.gz'
  )}" -C "${path.join(rootDir, 'release')}" MintBox-Server-Portable-linux-x64`,
  { stdio: 'inherit' }
);

console.log(`[package-sea] Single-binary standalone executable ready: ${outputBinary}`);
