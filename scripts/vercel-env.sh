#!/usr/bin/env bash
# HISTÓRICO: la web ya no está en Vercel sino en Render (docs/DEPLOY.md). No lo uses salvo que un humano lo pida.
# Sube las variables de web/.env.local a Vercel (Production y Preview) sin imprimir valores.
# Uso: scripts/vercel-env.sh [--dry-run] [production|preview ...]
# NEXT_PUBLIC_SITE_URL y WORKER_URL se omiten: en .env.local son valores locales.
# Defínelos a mano con su valor de producción (ver docs/DEPLOY.md).
# El proyecto se pasa explícito (--project/--scope); además el repo ya está enlazado
# en .vercel/project.json (raíz) y web/.vercel si se hizo `vercel link` allí.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/web/.env.local}"
PROJECT="usports"
SCOPE="martinezcastillodylan06-9713"
VERCEL=(npx -y vercel@69.0.0)
SKIP=(NEXT_PUBLIC_SITE_URL WORKER_URL)
NAMES=(NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY ANTHROPIC_API_KEY WORKER_TOKEN)

cd "$ROOT/web" || exit 1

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

# Lee el valor de una variable sin imprimirlo: admite `export `, comillas simples/dobles y CR final.
get_value() {
  local line
  line="$(tr -d '\r' < "$ENV_FILE" | sed -E 's/^[[:space:]]*export[[:space:]]+//' | grep -E "^$1=" | tail -n1 || true)"
  line="${line#*=}"
  line="${line%\"}"; line="${line#\"}"
  line="${line%\'}"; line="${line#\'}"
  printf '%s' "$line"
}

FAILED=0
for name in "${NAMES[@]}"; do
  value="$(get_value "$name")"
  if [ -z "$value" ]; then
    echo "SKIP $name (vacía)"
    continue
  fi
  for target in "${TARGETS[@]}"; do
    if [ "$DRY" -eq 1 ]; then
      echo "DRY-RUN $name -> $target"
    elif printf '%s' "$value" | "${VERCEL[@]}" env add "$name" --environment "$target" \
        --project "$PROJECT" --scope "$SCOPE" --force --yes >/dev/null 2>&1; then
      echo "OK $name -> $target"
    else
      echo "FAILED $name -> $target"
      FAILED=1
    fi
  done
done

for name in "${SKIP[@]}"; do
  echo "SKIP $name (valor local; configurar a mano con el valor de producción)"
done

exit "$FAILED"
