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
## CS-063 · Desplegar la web en Render (plan gratis) por el límite de deploys de Vercel

- **Type:** chore
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C1
- **Depends on:** None
- **Uses contract:** None
- **Paths:** render.yaml, docs/DEPLOY.md
- **Freeze-Allowed:** yes
- **Test-First:** no (configuración de despliegue, sin código de la app)
- **Acceptance:** Vercel Hobby llegó a 100 deploys en 24 h ("api-deployments-free-per-day") y no deja redeployar antes del freeze; la web pasa a Render free como servicio web Node. El worker sigue en Vercel (`usports-worker`)., `render.yaml` (Blueprint) en la raíz: un `type: web`, `runtime: node`, `plan: free`, `rootDir: web`, `buildCommand: npm ci && npm run build`, `startCommand: npm run start`, `healthCheckPath: /api/health`, `autoDeploy` solo desde `main`, y `envVars` con `sync: false` para `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `WORKER_URL`, `WORKER_TOKEN`, `NEXT_PUBLIC_SITE_URL` (sin valores: los pone el humano en el panel). Node fijado con `NODE_VERSION` compatible con Next 16., `docs/DEPLOY.md`: sección "Render (plan gratis)" con los pasos del humano: crear la cuenta y conectar GitHub, New → Blueprint con este repo, pegar las 7 variables (la clave secreta de Supabase en `SUPABASE_SERVICE_ROLE_KEY`, no la anon; `WORKER_URL` = URL pública del worker), poner `NEXT_PUBLIC_SITE_URL` = URL `onrender.com` y redeployar, añadir esa URL en Supabase → Authentication → URL Configuration, y comprobar `/api/health`. Avisa que el plan free se duerme tras 15 min: abrir la URL unos minutos antes del pitch., Sin secretos en el repo; no se toca la configuración de Vercel (Vercel sigue como respaldo).
- **Verify:** `bash -c "grep -q 'rootDir: web' render.yaml && grep -q 'plan: free' render.yaml && grep -q 'healthCheckPath: /api/health' render.yaml && grep -q 'Render' docs/DEPLOY.md && cd web && npm ci && npm run build"`
- **Next step:** escribir `render.yaml` en la raíz con el servicio web

## CS-064 · Montaje: WORKER_URL en Render y duración del video (follow-up of CS-030)

- **Type:** follow-up
- **Priority:** P1
- **Depends on:** CS-030
- **Follow-up of:** CS-030
- **Paths:** docs/pitch/
- **Freeze-Allowed:** no
- **Acceptance:**
  - Montaje: WORKER_URL en Render y duración del video
- **Verify:** `bash -c "test -s docs/pitch/script.md && test -s docs/pitch/montaje.md && test -s docs/pitch/ensayo.md"`

## CS-065 · ENTREGA: producción en Render y estado del health (follow-up of CS-031)

- **Type:** follow-up
- **Priority:** P1
- **Depends on:** CS-031
- **Follow-up of:** CS-031
- **Paths:** README.md, docs/LICENSES.md, docs/ENTREGA.md
- **Freeze-Allowed:** no
- **Acceptance:**
  - ENTREGA: producción en Render y estado del health
- **Verify:** `bash -c "test -s README.md && test -s docs/LICENSES.md && test -s docs/ENTREGA.md"`
## CS-066 · Modelado 3D de toda la app: deja de parecer ai slop

- **Type:** feature
- **Priority:** P2
- **Estimate:** 120 min
- **Rubric / Spec:** C1 · C5 · UTSports pulido visual
- **Depends on:** None (ya en main: CS-024, CS-033)
- **Paths:** web/src/components/court3d/, web/src/components/avatar/, web/src/app/court-lab/, web/src/app/avatar-lab/, web/public/models/, web/tests/court3d.spec.ts, web/tests/avatar.spec.ts, web/tests/scene3d-quality.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: poster · Hero: la cancha 3D y el avatar del jugador, Reservada para el agente `dylan-cx`, que trabaja con GPT Astra 6.3. Ninguna otra identidad la reclama, ni el orquestador ni los workers `dylan-martinez-*`., Rehace el modelado 3D de toda la app: la cancha (`court3d`) y el avatar (`avatar`). La cancha lleva líneas y duela con textura real, aros con red y tablero, iluminación de estadio y sombras suaves. El avatar debe tener proporciones creíbles, materiales propios y una pose con intención, no primitivas genéricas., Debe verse atractivo, muy visual y con una dirección de arte propia. Puede inspirarse en modelados de otros repos o de internet y usar skills o assets externos, siempre que su licencia permita usarlos. Cada asset de terceros se anota con su fuente y su licencia en `web/public/models/CREDITS.md`., No rompe nada de lo que ya existe: las APIs de `VirtualCourt3D`, `Avatar3D`, `buildCharacter` y `toPng` siguen iguales, y `tests/court3d.spec.ts`, `tests/avatar.spec.ts`, `avatar.test.ts` y `driven.test.ts` siguen en verde., Es una sola tarea porque cancha, avatar y sus dos páginas de laboratorio comparten la misma dirección de arte, la misma iluminación y los mismos materiales; separarlas haría que dos agentes diseñen el mismo estilo por duplicado., Rendimiento: 60 fps en laptop y al menos 30 en un celular de gama media. Ningún modelo pesa más de 2 MB, y con `prefers-reduced-motion` la escena queda quieta., Si necesita una dependencia nueva (drei, postprocessing…), la pide al orquestador con un mensaje de tipo request (read `uak msg`), porque read `web/package-lock.json` no es suyo.
- **Tests:** court_scene_renders_textured_court_and_hoops, avatar_keeps_public_api, scene_respects_reduced_motion, models_stay_under_size_budget
- **Verify:** `bash -c "cd web && npx vitest run src/components/avatar src/components/court3d && npx playwright test tests/court3d.spec.ts tests/avatar.spec.ts tests/scene3d-quality.spec.ts"`
- **Next step:** reunir referencias (cancha y avatar) y fijar la dirección de arte antes de modelar

## CS-067 · Pulido de diseño en toda la app

- **Type:** feature
- **Priority:** P2
- **Estimate:** 120 min
- **Rubric / Spec:** C1 · C5 · UTSports pulido visual
- **Depends on:** CS-066, CS-054
- **Paths:** web/src/app/, web/src/components/, web/tests/design-polish.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: detail · Hero: la pantalla principal de cada flujo, Reservada para el agente `dylan-cx`, que trabaja con GPT Astra 6.3. Ninguna otra identidad la reclama, ni el orquestador ni los workers `dylan-martinez-*`., Pasa de pulido por todas las pantallas (landing, check-in, cancha, TV, marcador, resumen, kiosk): jerarquía, espaciado, tipografía, color, estados vacíos, de carga y de error, y microinteracciones. Debe sentirse una sola app con identidad propia, no una plantilla., Sigue read `web/DESIGN.md` y sus tokens. Si un token debe cambiar, lo pide al orquestador con un mensaje de tipo request (read `uak msg`), porque read `web/DESIGN.md` no es suyo. Puede usar skills, componentes o referencias de otros repos o de internet, con licencia compatible., No rompe nada: no cambia rutas, props públicas, textos que los tests buscan ni lógica de datos, y toda la suite actual de Playwright y vitest sigue en verde., Accesibilidad: contraste AA, foco visible y `prefers-reduced-motion` respetado. Deja capturas a 1280 y 390 de cada pantalla.
- **Tests:** every_screen_keeps_its_route_and_copy, focus_is_visible_on_interactive_elements, motion_respects_reduced_motion
- **Verify:** `bash -c "cd web && npx vitest run && npx playwright test"`
- **Next step:** auditar cada pantalla contra `DESIGN.md` y hacer una lista priorizada de arreglos
