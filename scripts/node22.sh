#!/usr/bin/env bash
# Runs a command on Node 22+: vitest 5 and the relay tests (global WebSocket) need it, and a shell restarted
# without nvm on its PATH falls back to the system Node 20.
set -euo pipefail
major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$major" -lt 22 ]; then
  best=$(ls -d "$HOME"/.nvm/versions/node/v2[2-9]*/bin 2>/dev/null | sort -V | tail -1 || true)
  [ -n "$best" ] || { echo "node22.sh: Node 22+ is required (found $(node -v 2>/dev/null || echo none))" >&2; exit 1; }
  PATH="$best:$PATH"
fi
exec "$@"
