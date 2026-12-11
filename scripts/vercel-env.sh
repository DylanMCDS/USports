#!/usr/bin/env bash
# Sube las variables de web/.env.local a Vercel (Production y Preview) sin imprimir valores.
# Uso: scripts/vercel-env.sh [--dry-run] [production|preview ...]
# NEXT_PUBLIC_SITE_URL y WORKER_URL se omiten: en .env.local son valores locales.
# Defínelos a mano con su valor de producción (ver docs/DEPLOY.md).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/web/.env.local}"
VERCEL=(npx -y vercel@69.0.0)
SKIP=(NEXT_PUBLIC_SITE_URL WORKER_URL)
NAMES=(NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY ANTHROPIC_API_KEY WORKER_TOKEN)

DRY=0
TARGETS=()
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    production|preview) TARGETS+=("$arg") ;;
    *) echo "Argumento desconocido: $arg" >&2; exit 2 ;;
  esac
done
[ ${#TARGETS[@]} -eq 0 ] && TARGETS=(production preview)

[ -f "$ENV_FILE" ] || { echo "No existe $ENV_FILE" >&2; exit 1; }

# Lee el valor de una variable sin imprimirlo.
get_value() {
  local line
  line="$(grep -E "^$1=" "$ENV_FILE" | tail -n1 || true)"
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  printf '%s' "$line"
}

for name in "${NAMES[@]}"; do
  value="$(get_value "$name")"
  if [ -z "$value" ]; then
    echo "SKIP $name (vacía)"
    continue
  fi
  for target in "${TARGETS[@]}"; do
    if [ "$DRY" -eq 1 ]; then
      echo "DRY-RUN $name -> $target"
    else
      # Preview sin rama indicada = todas las ramas (--yes evita preguntas).
      printf '%s' "$value" | "${VERCEL[@]}" env add "$name" "$target" --yes >/dev/null
      echo "OK $name -> $target"
    fi
  done
done

for name in "${SKIP[@]}"; do
  echo "SKIP $name (valor local; configurar a mano con el valor de producción)"
done
