import { execSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

console.log('[package-windows] Packaging MintBox Windows Desktop Applications (Setup EXE, Portable EXE, Green ZIP)...');

execSync('npx electron-builder --win nsis portable zip --x64', {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
    ELECTRON_BUILDER_BINARIES_MIRROR:
      'https://npmmirror.com/mirrors/electron-builder-binaries/',
  },
});

console.log('[package-windows] Windows packages created inside release/ !');
