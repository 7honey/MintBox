#!/usr/bin/env bash
set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export PORT="${PORT:-3090}"
export KAZETV_DATA_DIR="${KAZETV_DATA_DIR:-$DIR/data}"

if [ -x "$DIR/release/KazeTV-Server-Portable-linux-x64/kazetv" ]; then
  exec "$DIR/release/KazeTV-Server-Portable-linux-x64/kazetv"
elif [ -f "$DIR/dist/server-sea.cjs" ]; then
  exec node "$DIR/dist/server-sea.cjs"
else
  cd "$DIR"
  npm run build
  exec node "$DIR/dist/server-sea.cjs"
fi
