# Lessons (uak learn)

Append-only. Format: - N | epoch | agent | task | paths | text. `uak recall` and `uak next` show the ones for your paths.

- 1 | 1797022586 | yorch12-1 | CS-024 | web/src/components/court3d/,web/src/app/court-lab/,web/tests/court3d.spec.ts | CI gates falla en todas las ramas: scripts/smoke.sh llama a uv y el runner no lo tiene (exit 127) · .github/workflows + scripts/smoke.sh · instalar uv en el workflow (astral-sh/setup-uv) antes de Product smoke
- 2 | 1797023556 | yorch12-2 | CS-025 | web/src/components/scoreboard/,web/tests/scoreboard.spec.ts | CI gates/Product smoke falla en main y en todos los PR: el runner no tiene uv (scripts/smoke.sh:4) · .github/workflows/uak.yml · instalar uv en el job (astral-sh/setup-uv) antes del smoke; Vercel además topó 100 deploys/día
- 3 | 1797050560 | dylan-3 | CS-026 | web/src/app/court/[courtId]/tv/,web/src/app/api/court/[courtId]/scene/,web/src/components/tv/,web/tests/tv.spec.ts | Playwright dev server in a worktree: a leftover next dev holds .next lock; set PW_PORT and kill by cwd before rerunning · web/playwright.config.ts · avoid reuse
- 4 | 1797050956 | dylan-4 | CS-033 | web/src/lib/claude/recorded.ts,web/src/lib/claude/recorded.test.ts,web/src/app/api/avatar/route.ts,worker/usports/settings.py,worker/usports/example.py,worker/tests/test_demo_mode.py,worker/usports/routes.py,web/src/components/checkin/CheckinFlow.tsx | UI badge added in a non-UI-labeled task still needs .uak-shots + design-critic SHIP; touching a helper file (api.ts) outside Paths needs a Paths/Holds update first
