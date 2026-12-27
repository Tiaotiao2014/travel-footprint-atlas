#!/usr/bin/env bash
# macOS double-click launcher: opens Terminal and runs start.sh in this folder.
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
exec /bin/bash "$SCRIPT_DIR/start.sh" "$@"
