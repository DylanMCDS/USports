# Backlog published on claims (uak plan)

Append-only; added to .uak/TASKS.md from main. Why: adding tasks never waits for a PR.

## CS-057 · «Estás en cancha»: el acento del título no queda tapado por la escena 3D (follow-up of CS-044)

- **Type:** follow-up
- **Priority:** P1
- **Depends on:** CS-044
- **Follow-up of:** CS-044
- **Paths:** web/src/components/checkin/OnCourt.tsx, web/src/components/ready-notify/, web/tests/oncourt.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - «Estás en cancha»: el acento del título no queda tapado por la escena 3D
- **Verify:** `bash -c "cd web && npx playwright test tests/oncourt.spec.ts tests/checkin.spec.ts"`

## CS-058 · Hero del marcador: «Líder de velocidad» en lugar de «Más rápido ahora» (la inercia del líder no promete el instante) (follow-up of CS-025)

- **Type:** follow-up
- **Priority:** P1
- **Depends on:** CS-025
- **Follow-up of:** CS-025
- **Paths:** web/src/components/scoreboard/, web/tests/scoreboard.spec.ts, web/src/app/kit/scoreboard/page.tsx
- **Freeze-Allowed:** no
- **Acceptance:**
  - Hero del marcador: «Líder de velocidad» en lugar de «Más rápido ahora» (la inercia del líder no promete el instante)
- **Verify:** `bash -c "cd web && npx vitest run src/components/scoreboard && npx playwright test tests/scoreboard.spec.ts"`

## CS-059 · Bundle de ejemplo demasiado lento: regenerar tracks/video con picos 8-35 km/h, 1-8 m/s y 3 highlights (CS-034) (follow-up of CS-032)

- **Type:** follow-up
- **Priority:** P1
- **Depends on:** CS-032
- **Follow-up of:** CS-032
- **Paths:** worker/example/, worker/tests/test_example_bundle.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - Bundle de ejemplo demasiado lento: regenerar tracks/video con picos 8-35 km/h, 1-8 m/s y 3 highlights (CS-034)
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_example_bundle.py"`
## CS-060 · Resumen y tarjeta para compartir aceptan métricas no medidas (null) y muestran «—»

- **Type:** bug
- **Priority:** P0
- **Depends on:** -
- **Paths:** web/src/components/summary/SummaryView.tsx, web/src/app/api/share/[id]/route.ts
- **Freeze-Allowed:** no
- **Acceptance:** Con top_speed_kmh, jumps o max_jump_cm en null (contrato de CS-036), el resumen muestra «—» sin unidad y la tarjeta para compartir «—», sin errores de tipos, El código compila igual antes y después de integrar CS-036, para que CS-036 entre sin romper el build
- **Verify:** `bash -c "cd web && npx next typegen && npx tsc --noEmit && npx playwright test tests/summary-public.spec.ts"`

## CS-061 · a11y: el aria-label de cada jugada de la curva incluye el número visible (label-content-name-mismatch) (follow-up of CS-040)

- **Type:** follow-up
- **Priority:** P1
- **Depends on:** CS-040
- **Follow-up of:** CS-040
- **Paths:** web/src/components/summary/IntensityChart.tsx, web/src/components/summary/ReelPlayer.tsx, web/tests/summary-intensity.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - a11y: el aria-label de cada jugada de la curva incluye el número visible (label-content-name-mismatch)
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-intensity.spec.ts"`

## CS-062 · Montar summary/badges en SummaryView: BadgeList, CoachTip y SecondaryMetrics reemplazan insignias y tip; conserva bullets y la vista publica sin tip (follow-up of CS-038)

- **Type:** follow-up
- **Priority:** P1
- **Depends on:** CS-038
- **Follow-up of:** CS-038
- **Paths:** web/src/components/summary/SummaryView.tsx, web/src/components/summary/AvatarHero.tsx, web/src/components/summary/data.ts, web/src/app/s/, web/tests/summary-honesty.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Montar summary/badges en SummaryView: BadgeList, CoachTip y SecondaryMetrics reemplazan insignias y tip; conserva bullets y la vista publica sin tip
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-honesty.spec.ts tests/summary.spec.ts"`
