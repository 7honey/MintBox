import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

console.log('[package-electron] Packaging MintBox Desktop Native App (AppImage & DEB)...');

execSync('npx electron-builder --linux AppImage deb', {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
    ELECTRON_BUILDER_BINARIES_MIRROR:
      'https://npmmirror.com/mirrors/electron-builder-binaries/',
  },
});

console.log('[package-electron] Desktop applications packaged into release/ !');
