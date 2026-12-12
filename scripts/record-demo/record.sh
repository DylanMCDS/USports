#!/usr/bin/env bash
# CS-017 · Graba el recorrido sobre producción. Uso: scripts/record-demo/record.sh [URL_PRODUCCION]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export E2E_BASE_URL="${1:-${E2E_BASE_URL:-https://usports-martinezcastillodylan06-9713.vercel.app}}"
export RECORD_OUT="${RECORD_OUT:-/tmp/usports-record}"
mkdir -p "$RECORD_OUT"
cd "$ROOT/web"
NODE_PATH="$PWD/node_modules" npx playwright test -c ../scripts/record-demo/playwright.config.ts
