#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
(cd "$ROOT/worker" && uv run pytest -q tests/test_health.py)
(cd "$ROOT/web" && npx playwright test tests/health.spec.ts)
echo "smoke ok"
