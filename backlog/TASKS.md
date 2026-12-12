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
