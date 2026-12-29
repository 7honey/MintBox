#!/usr/bin/env bash
set -euo pipefail

# Build unsigned iOS ARM64 .ipa on macOS (for TrollStore / AltStore / SideStore / Sideloadly / Xcode)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v xcodegen >/dev/null 2>&1; then
  echo "Installing xcodegen via Homebrew..."
  brew install xcodegen
fi

echo "[iOS] Generating MintBox.xcodeproj ..."
xcodegen generate

echo "[iOS] Building Release ARM64 .app ..."
rm -rf build Payload MintBox-1.0.0-ios-arm64.ipa
xcodebuild \
  -project MintBox.xcodeproj \
  -scheme MintBox \
  -configuration Release \
  -sdk iphoneos \
  -arch arm64 \
  -derivedDataPath build \
  CODE_SIGN_IDENTITY="" \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGNING_ALLOWED=NO \
  build

APP_PATH="build/Build/Products/Release-iphoneos/MintBox.app"
mkdir -p Payload
cp -R "$APP_PATH" Payload/
zip -qry MintBox-1.0.0-ios-arm64.ipa Payload
rm -rf Payload

echo "[iOS] Ready: $SCRIPT_DIR/MintBox-1.0.0-ios-arm64.ipa"
