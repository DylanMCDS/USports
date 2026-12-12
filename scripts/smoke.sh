#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
(cd "$ROOT/worker" && uv run pytest -q tests/test_health.py)
# La copia candidata del merge gate llega sin node_modules: sin esto Next no arranca
# ("Could not find the Next.js package") y el PR cae en la cola humana.
if [ ! -f "$ROOT/web/node_modules/next/package.json" ]; then
  (cd "$ROOT/web" && npm ci --no-audit --no-fund --loglevel=error)
fi
(cd "$ROOT/web" && npx playwright test tests/health.spec.ts)
echo "smoke ok"
