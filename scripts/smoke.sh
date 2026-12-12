#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

# Puerto propio: el kit da UAK_PORT a cada worktree y a cada merge (API = UAK_PORT, web = UAK_PORT+1).
# Un puerto fijo (3199) chocaba entre worktrees y merges simultáneos (EADDRINUSE).
if [ -n "${UAK_PORT:-}" ]; then
  export PW_PORT=$((UAK_PORT + 1))
fi

# El merge del kit prueba en una copia temporal y enlaza ahí web/node_modules con un symlink al checkout principal.
# Next.js (Turbopack) no resuelve paquetes fuera de la carpeta del proyecto ("Could not find the Next.js package",
# "ENOENT build-manifest"), así que el enlace se cambia por una copia real: en macOS `cp -c` clona sin ocupar disco;
# si no se puede, `npm ci`. Sin node_modules (CI o un clon nuevo) también se instala.
NM="$ROOT/web/node_modules"
if [ -L "$NM" ]; then
  SRC="$(cd "$NM" && pwd -P)"
  rm "$NM"
  cp -cR "$SRC" "$NM" 2>/dev/null || { rm -rf "$NM"; (cd "$ROOT/web" && npm ci --no-audit --no-fund --loglevel=error); }
elif [ ! -d "$NM" ]; then
  (cd "$ROOT/web" && npm ci --no-audit --no-fund --loglevel=error)
fi
(cd "$ROOT/worker" && uv run pytest -q tests/test_health.py)
(cd "$ROOT/web" && npx playwright test tests/health.spec.ts)
echo "smoke ok"
