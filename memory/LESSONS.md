# Lessons (uak learn)

Append-only. Format: - N | epoch | agent | task | paths | text. `uak recall` and `uak next` show the ones for your paths.

- 1 | 1797022586 | yorch12-1 | CS-024 | web/src/components/court3d/,web/src/app/court-lab/,web/tests/court3d.spec.ts | CI gates falla en todas las ramas: scripts/smoke.sh llama a uv y el runner no lo tiene (exit 127) · .github/workflows + scripts/smoke.sh · instalar uv en el workflow (astral-sh/setup-uv) antes de Product smoke
- 2 | 1797023556 | yorch12-2 | CS-025 | web/src/components/scoreboard/,web/tests/scoreboard.spec.ts | CI gates/Product smoke falla en main y en todos los PR: el runner no tiene uv (scripts/smoke.sh:4) · .github/workflows/uak.yml · instalar uv en el job (astral-sh/setup-uv) antes del smoke; Vercel además topó 100 deploys/día
