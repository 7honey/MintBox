import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const iosDir = path.join(rootDir, 'ios');
const iosAppDir = path.join(iosDir, 'KazeTV');
const releaseDir = path.join(rootDir, 'release');

fs.mkdirSync(releaseDir, { recursive: true });

// 1. Copy opaque 1024x1024 iOS AppIcon
const srcIcon = path.join(rootDir, 'public/icons/ios-appicon-1024.png');
const dstIcon = path.join(
  iosAppDir,
  'Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png'
);
fs.mkdirSync(path.dirname(dstIcon), { recursive: true });
fs.copyFileSync(srcIcon, dstIcon);

// 2. Sync fresh Vite frontend dist/public into ios/KazeTV/public
const iosPublicDir = path.join(iosAppDir, 'public');
fs.rmSync(iosPublicDir, { recursive: true, force: true });
fs.cpSync(path.join(rootDir, 'dist/public'), iosPublicDir, {
  recursive: true,
});

// 3. Ensure build-ipa.sh is executable
const buildSh = path.join(iosDir, 'build-ipa.sh');
if (fs.existsSync(buildSh)) {
  fs.chmodSync(buildSh, 0o755);
}

// 4. Package ready-to-compile iOS Xcode/Swift project ZIP into release/
const outZip = path.join(releaseDir, 'MintBox-1.0.0-ios-xcode-project.zip');
if (fs.existsSync(outZip)) fs.unlinkSync(outZip);
execSync(`cd "${rootDir}" && zip -qry "${outZip}" ios -x "ios/build/*" "ios/*.xcodeproj/*"`, {
  stdio: 'inherit',
});

console.log(`[package-ios] Synced iOS assets & packaged ready-to-build Xcode project: ${outZip}`);
