#!/usr/bin/env bash
# CS-016 · Comprueba que la demo de punta a punta tiene todo lo que necesita. Nunca imprime valores de secretos.
#
#   scripts/demo-check.sh [--worker-url URL] [--supabase-url URL] [--models-dir DIR] [--skip NOMBRE]...
#   NOMBRE = vars | worker | migration | buckets | yolo
#
# Lee SOLO el entorno del proceso (no abre archivos de secretos): expórtalo antes con tu gestor de secretos.
# Lo que necesita credenciales se comprueba solo si están en el entorno; si no, sale «omitido».
# Exit 0 = todo lo comprobado está bien; 1 = algo falta o falla.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

WORKER_URL_ARG="" SUPABASE_URL_ARG="" MODELS_DIR="$ROOT/worker/models" SKIP=" "
while [ $# -gt 0 ]; do
  case "$1" in
    --worker-url) WORKER_URL_ARG="${2:?falta la URL}"; shift 2 ;;
    --supabase-url) SUPABASE_URL_ARG="${2:?falta la URL}"; shift 2 ;;
    --models-dir) MODELS_DIR="${2:?falta la carpeta}"; shift 2 ;;
    --skip) SKIP="$SKIP${2:?falta el nombre} "; shift 2 ;;
    -h|--help) sed -n 2,9p "$0"; exit 0 ;;
    *) echo "bandera desconocida: $1" >&2; exit 2 ;;
  esac
done

FAILS=0
ok()   { printf 'OK      %s\n' "$*"; }
fail() { printf 'FALLA   %s\n' "$*"; FAILS=$((FAILS + 1)); }
skip() { printf 'omitido %s\n' "$*"; }
skipped() { case "$SKIP" in *" $1 "*) return 0 ;; *) return 1 ;; esac; }
is_set() { [ -n "${!1:-}" ]; }

# --- 1. variables -----------------------------------------------------------------------------
echo "== Variables de entorno (solo definida/falta)"
if skipped vars; then skip "variables (--skip vars)"; else
  for v in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY ANTHROPIC_API_KEY WORKER_URL WORKER_TOKEN; do
    if is_set "$v"; then ok "$v definida"; else fail "$v falta"; fi
  done
fi

# curl sin imprimir nada: devuelve solo el código HTTP (000 = sin conexión). Las cabeceras con credenciales
# van por un archivo de configuración temporal para que no aparezcan en `ps`.
http_code() { # http_code URL [archivo-de-cabeceras]
  local url="$1" hdr="${2:-}"
  if [ -n "$hdr" ]; then curl -s -o /dev/null -w '%{http_code}' --max-time 15 -K "$hdr" "$url" 2>/dev/null || true
  else curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$url" 2>/dev/null || true; fi
}

# --- 2. worker vivo -----------------------------------------------------------------------------
echo
echo "== Worker"
WORKER="${WORKER_URL_ARG:-${WORKER_URL:-}}"
if skipped worker; then skip "worker (--skip worker)"
elif [ -z "$WORKER" ]; then fail "worker: sin URL (usa --worker-url o define WORKER_URL)"
else
  code="$(http_code "${WORKER%/}/health")"
  if [ "$code" = "200" ]; then ok "worker vivo: GET /health responde 200"
  else fail "worker no responde: GET /health devolvió ${code:-000}"; fi
fi

# --- 3. Supabase: migración y buckets (necesitan la service role) -------------------------------------
SUPA="${SUPABASE_URL_ARG:-${NEXT_PUBLIC_SUPABASE_URL:-}}"
HDR=""
cleanup() { [ -n "$HDR" ] && rm -f "$HDR"; }
trap cleanup EXIT
supabase_ready() { # 0 si hay URL y service role; si no, imprime «omitido» con el motivo
  local what="$1"
  if [ -z "$SUPA" ]; then skip "$what: sin URL de Supabase"; return 1; fi
  if ! is_set SUPABASE_SERVICE_ROLE_KEY; then skip "$what: sin SUPABASE_SERVICE_ROLE_KEY en el entorno"; return 1; fi
  if [ -z "$HDR" ]; then
    HDR="$(mktemp)"; chmod 600 "$HDR"
    printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$SUPABASE_SERVICE_ROLE_KEY" "$SUPABASE_SERVICE_ROLE_KEY" >"$HDR"
  fi
  return 0
}

echo
echo "== Migración aplicada (supabase/migrations)"
if skipped migration; then skip "migración (--skip migration)"
elif supabase_ready "migración"; then
  # tabla o columna que introduce cada migración; si responde 200, existe
  for probe in "players:id" "courts:id" "sessions:id" "highlights:id" \
               "sessions:scene_path" "court_event_log:seq" "sessions:match"; do
    t="${probe%%:*}" c="${probe#*:}"
    code="$(http_code "${SUPA%/}/rest/v1/$t?select=$c&limit=1" "$HDR")"
    if [ "$code" = "200" ]; then ok "migración: $t.$c existe"
    else fail "migración sin aplicar: $t.$c no existe (HTTP ${code:-000}); aplica supabase/migrations/*.sql"; fi
  done
fi

echo
echo "== Buckets de Storage"
if skipped buckets; then skip "buckets (--skip buckets)"
elif supabase_ready "buckets"; then
  list="$(curl -s --max-time 15 -K "$HDR" "${SUPA%/}/storage/v1/bucket" 2>/dev/null || true)"
  for b in selfies videos avatars highlights share worker; do
    if printf '%s' "$list" | grep -q "\"id\" *: *\"$b\""; then ok "bucket $b existe"
    else fail "bucket $b no existe"; fi
  done
fi

# --- 4. modelo YOLO descargado ----------------------------------------------------------------------
echo
echo "== Modelo YOLO (pesos en $MODELS_DIR)"
if skipped yolo; then skip "yolo (--skip yolo; el worker remoto trae los pesos en su imagen)"
else
  for w in yolo11n-pose.pt yolo11n.pt; do
    if [ -s "$MODELS_DIR/$w" ]; then ok "$w descargado"
    else fail "$w no está en $MODELS_DIR (corre el worker una vez para descargarlo o usa --skip yolo si el worker es remoto)"; fi
  done
fi

echo
if [ "$FAILS" -eq 0 ]; then echo "demo-check: todo en orden"; exit 0; fi
echo "demo-check: $FAILS comprobaciones con problemas"; exit 1
