# worklog/WL-1797053610-sebastian-2-CS-046-hack.qcGVpK.md · CS-046

## Live summary
- Done: main integrado; tests de Sebastian 9/9 (frio y caliente); quitado WebGL forzado por software; dependencia axe en rama chore/dep-axe-cs046 con PR a main
- Decision: dependencia en PR aparte
- Why: lockfile compartido, solo cambia en main
- Failing: con --use-angle=swiftshader fallaban 2-4 tests por timeout en Windows
- Commands: cd web && NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_ANON_KEY=x PW_PORT=8561 npx playwright test tests/journey.spec.ts tests/a11y.spec.ts
- Next: cuando el PR de axe este en main: merge origin/main, Verify, uak done CS-046 --no-ui

## History
- 1797053610 | CLAIMED | sebastian-2 | claim; next: fixture de Playwright con cámara falsa y Supabase mockeado; ahead on CS-029's handed-in commit 128b650 | Harness: unknown | Model: unknown
- 1797054159 | BLOCKED | sebastian-2 | falta @axe-core/playwright en web/package.json (pedida al orquestador); además demo_path_has_no_serious_axe_violations falla por bug real en IntensityChart.tsx:77 (pedido a CS-040); Verify necesita NEXT_PUBLIC_SUPABASE_URL/ANON_KEY (como arrivals.spec) | Harness: claude-code | Model: claude-sonnet-5-5
- 1797099691 | AVAILABLE | jaavrj-2 | release; claim released by jaavrj-2; reason: -; summary kept | Harness: claude-code | Model: unknown
- 1797099871 | CLAIMED | jaavrj-2 | claim; next: fixture de Playwright con cámara falsa y Supabase mockeado | Harness: unknown | Model: unknown
- 1797101676 | CLAIMED | jaavrj-2 | checkpoint; next: cuando el PR de axe este en main: merge origin/main, Verify, uak done CS-046 --no-ui | Harness: unknown | Model: unknown
