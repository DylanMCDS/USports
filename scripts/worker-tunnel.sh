#!/usr/bin/env bash
# Plan B de la demo: worker en la Mac (MPS) expuesto con un túnel de Cloudflare. CS-019.
# Uso: scripts/worker-tunnel.sh   (Ctrl-C detiene ambos). Luego: cambiar WORKER_URL en Render por la URL impresa.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${PORT:-8000}"

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "Falta cloudflared. Instálalo con: brew install cloudflared" >&2
  exit 1
fi
if ! command -v uv >/dev/null 2>&1; then
  echo "Falta uv. Instálalo con: brew install uv" >&2
  exit 1
fi
if [ ! -f "$ROOT/worker/.env" ]; then
  echo "Falta worker/.env (copia worker/.env.example y completa SUPABASE_*, ANTHROPIC_API_KEY, WORKER_TOKEN)." >&2
  exit 1
fi

cd "$ROOT/worker"
LOG="$(mktemp -t usports-tunnel)"
uv run uvicorn usports.api:app --port "$PORT" &
WORKER_PID=$!
cloudflared tunnel --url "http://localhost:$PORT" >"$LOG" 2>&1 &
TUNNEL_PID=$!
trap 'kill "$WORKER_PID" "$TUNNEL_PID" 2>/dev/null || true; rm -f "$LOG"' EXIT INT TERM

URL=""
for _ in $(seq 1 60); do
  URL="$(grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$LOG" | head -1 || true)"
  [ -n "$URL" ] && break
  kill -0 "$TUNNEL_PID" 2>/dev/null || { echo "cloudflared terminó; log:" >&2; cat "$LOG" >&2; exit 1; }
  sleep 1
done
[ -n "$URL" ] || { echo "No apareció la URL del túnel en 60 s." >&2; exit 1; }

echo
echo "Worker público: $URL"
echo "En Render (courtside-web > Environment): WORKER_URL=$URL  y Manual Deploy (mismo WORKER_TOKEN que el worker)"
echo "Comprobar: curl $URL/health"
wait "$WORKER_PID"
