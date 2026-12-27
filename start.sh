#!/usr/bin/env bash
# Xingji - Travel Footprint Atlas launcher (macOS / Linux)
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR" || exit 1

pause_if_tty() {
  if [ -t 0 ]; then
    printf 'Press Enter to close...'
    read -r _ || true
  fi
}

if ! command -v node >/dev/null 2>&1; then
  echo "[Xingji] Node.js was not found."
  echo "Please install Node.js 20 or newer from https://nodejs.org/ and try again."
  pause_if_tty
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "[Xingji] npm was not found. Please reinstall Node.js with npm included."
  pause_if_tty
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "${NODE_MAJOR:-0}" -lt 20 ]; then
  echo "[Xingji] Node.js 20 or newer is required (current: $(node -v 2>/dev/null))."
  echo "Please upgrade from https://nodejs.org/ and try again."
  pause_if_tty
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "[Xingji] Installing dependencies for the first time..."
  if ! npm install; then
    echo "[Xingji] npm install failed. Check your network connection and try again."
    pause_if_tty
    exit 1
  fi
fi

OPEN_ARG="--open"
if [ "${1:-}" = "--no-open" ]; then
  OPEN_ARG=""
fi

echo "[Xingji] Starting local server at http://127.0.0.1:5173 ..."
echo "[Xingji] Keep this window open while using the app. Press Ctrl+C to stop."
if [ -n "$OPEN_ARG" ]; then
  npm run dev -- --open
else
  npm run dev
fi
STATUS=$?
if [ "$STATUS" -ne 0 ]; then
  echo "[Xingji] The server exited with an error (code $STATUS)."
  pause_if_tty
fi
exit "$STATUS"
