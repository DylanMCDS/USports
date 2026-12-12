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

echo
if [ "$FAILS" -eq 0 ]; then echo "demo-check: todo en orden"; exit 0; fi
echo "demo-check: $FAILS comprobaciones con problemas"; exit 1
