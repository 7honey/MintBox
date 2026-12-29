import { execSync } from 'child_process';
import fs from 'fs';
import { homedir } from 'node:os';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const androidDir = path.join(rootDir, 'android');
const mainDir = path.join(androidDir, 'app/src/main');
const buildDir = path.join(androidDir, 'build-apk');
const releaseDir = path.join(rootDir, 'release');

// Ensure valid JAVA_HOME if environment points to a non-existent directory
let javaHome = process.env.JAVA_HOME || '';
if (!javaHome || !fs.existsSync(path.join(javaHome, 'bin/java'))) {
  try {
    const resolvedJava = execSync('readlink -f $(which java)').toString().trim();
    javaHome = path.dirname(path.dirname(resolvedJava));
  } catch {
    javaHome = '/usr/lib/jvm/java-17-openjdk-amd64';
  }
}
process.env.JAVA_HOME = javaHome;

const sdkRoot =
  process.env.ANDROID_SDK_ROOT ||
  process.env.ANDROID_HOME ||
  path.join(homedir(), 'Android', 'Sdk');

const androidJar = path.join(sdkRoot, 'platforms/android-34/android.jar');
const buildToolsDir = path.join(sdkRoot, 'build-tools/34.0.0');
const aapt2 = path.join(buildToolsDir, 'aapt2');
const d8 = path.join(buildToolsDir, 'd8');
const zipalign = path.join(buildToolsDir, 'zipalign');
const apksigner = path.join(buildToolsDir, 'apksigner');

if (!fs.existsSync(androidJar) || !fs.existsSync(aapt2)) {
  console.error(`[package-android] Missing Android SDK at ${sdkRoot}`);
  process.exit(1);
}

// Never store signing credentials in the repository or pass them as command-line values.
if (!process.env.KAZETV_KEYSTORE_PASSWORD) {
  console.error('[package-android] Set KAZETV_KEYSTORE_PASSWORD in the environment before signing.');
  process.exit(1);
}

// 1. Generate mipmap launcher icons from public/icons/icon.png via Python Pillow
console.log('[package-android] Generating Android mipmap launcher icons...');
execSync(
  `python3 -c '
from PIL import Image
src = Image.open("${path.join(rootDir, 'public/icons/icon.png')}")
sizes = {
  "mipmap-hdpi": 72,
  "mipmap-xhdpi": 96,
  "mipmap-xxhdpi": 144,
  "mipmap-xxxhdpi": 192,
}
for folder, px in sizes.items():
  out = "${path.join(mainDir, 'res')}/" + folder + "/ic_launcher.png"
  src.resize((px, px), Image.Resampling.LANCZOS).save(out, "PNG")
'`,
  { stdio: 'inherit' }
);

// 2. Copy fresh dist/public frontend assets into android/app/src/main/assets/public
console.log('[package-android] Syncing Vite frontend assets into Android APK assets...');
const targetAssetsPublic = path.join(mainDir, 'assets/public');
fs.rmSync(targetAssetsPublic, { recursive: true, force: true });
fs.cpSync(path.join(rootDir, 'dist/public'), targetAssetsPublic, {
  recursive: true,
});

// 3. Clean & prepare build workspace
fs.rmSync(buildDir, { recursive: true, force: true });
const compiledResZip = path.join(buildDir, 'resources.zip');
const genJavaDir = path.join(buildDir, 'gen');
const classesDir = path.join(buildDir, 'classes');
const dexDir = path.join(buildDir, 'dex');
const unsignedApk = path.join(buildDir, 'unsigned.apk');
const alignedApk = path.join(buildDir, 'aligned.apk');
const finalApk = path.join(releaseDir, 'MintBox-1.0.0-android-universal.apk');

for (const d of [buildDir, genJavaDir, classesDir, dexDir, releaseDir]) {
  fs.mkdirSync(d, { recursive: true });
}

// 4. Compile & Link resources with aapt2
console.log('[package-android] Compiling Android resources with aapt2...');
execSync(
  `"${aapt2}" compile --dir "${path.join(mainDir, 'res')}" -o "${compiledResZip}"`,
  { stdio: 'inherit' }
);

execSync(
  `"${aapt2}" link -o "${unsignedApk}" -I "${androidJar}" --manifest "${path.join(
    mainDir,
    'AndroidManifest.xml'
  )}" -A "${path.join(mainDir, 'assets')}" --java "${genJavaDir}" "${compiledResZip}" --auto-add-overlay`,
  { stdio: 'inherit' }
);

// 5. Compile Java sources (MainActivity.java + generated R.java) with Java 17 targeting Java 11 bytecode
console.log('[package-android] Compiling Java sources with javac...');
const rJava = path.join(genJavaDir, 'app/kazetv/player/R.java');
const mainActivityJava = path.join(
  mainDir,
  'java/app/kazetv/player/MainActivity.java'
);

execSync(
  `javac --release 11 -encoding UTF-8 -cp "${androidJar}" -d "${classesDir}" "${rJava}" "${mainActivityJava}"`,
  { stdio: 'inherit' }
);

// 6. Convert .class files into classes.dex using official Android d8 compiler
console.log('[package-android] Dexing bytecode with d8...');
const classesJar = path.join(buildDir, 'classes.jar');
execSync(`jar cf "${classesJar}" -C "${classesDir}" .`, { stdio: 'inherit' });

execSync(
  `"${d8}" --release --min-api 24 --lib "${androidJar}" --output "${dexDir}" "${classesJar}"`,
  { stdio: 'inherit' }
);

// 7. Package classes.dex into root of unsigned APK
console.log('[package-android] Packaging classes.dex into APK...');
execSync(`zip -j "${unsignedApk}" "${path.join(dexDir, 'classes.dex')}"`, {
  stdio: 'inherit',
});

// 8. Align APK on 4-byte boundaries with zipalign
console.log('[package-android] Running zipalign...');
execSync(`"${zipalign}" -f -p 4 "${unsignedApk}" "${alignedApk}"`, {
  stdio: 'inherit',
});

// 9. Generate signing keystore (if not exists) and sign APK with V1 + V2 + V3 signatures!
const keystorePath = path.join(androidDir, 'kazetv-release.jks');
if (!fs.existsSync(keystorePath)) {
  console.log('[package-android] Generating release signing keystore...');
  execSync(
    `keytool -genkeypair -v -keystore "${keystorePath}" -alias kazetv -keyalg RSA -keysize 2048 -validity 10000 -storepass:env KAZETV_KEYSTORE_PASSWORD -keypass:env KAZETV_KEYSTORE_PASSWORD -dname "CN=KazeTV, OU=Media, O=KazeTV, L=Hangzhou, S=Zhejiang, C=CN"`,
    { stdio: 'inherit' }
  );
}

console.log('[package-android] Signing APK (V1 + V2 + V3 schemes) with apksigner...');
execSync(
  `"${apksigner}" sign --ks "${keystorePath}" --ks-key-alias kazetv --ks-pass env:KAZETV_KEYSTORE_PASSWORD --key-pass env:KAZETV_KEYSTORE_PASSWORD --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true --out "${finalApk}" "${alignedApk}"`,
  { stdio: 'inherit' }
);

execSync(`"${apksigner}" verify --verbose "${finalApk}"`, {
  stdio: 'inherit',
});

console.log(`[package-android] Signed Android APK ready: ${finalApk}`);
