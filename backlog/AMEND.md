# Amended tasks (uak plan --amend)

Append-only; the last section of an ID replaces its section in the backlog. Why: Paths can grow before review.


## CS-042 · Resumen público con «Descubre USports»

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4 · UTSports US-055
- **Depends on:** None (ya en main: CS-014)
- **Paths:** web/src/components/summary/public/, web/tests/summary-public.spec.ts, web/src/app/s/[id]/page.tsx
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: dashboard · Hero: el avatar celebrando con los números, Quien abre el enlace sin ser el dueño ve solo las secciones públicas: avatar, números, mapa de calor, highlights e insignias. Nunca ve la foto ni el video original., Al final hay un CTA «Descubre USports y juega» que lleva a `/`., CS-038 decide si es el dueño y lo monta.
- **Tests:** public_view_hides_private_sections, shows_discover_usports_call_to_action
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-public.spec.ts"`
- **Next step:** `public/DiscoverCta.tsx`


## CS-042 · Resumen público con «Descubre USports»

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4 · UTSports US-055
- **Depends on:** None (ya en main: CS-014)
- **Paths:** web/src/components/summary/public/, web/tests/summary-public.spec.ts, web/src/app/s/[id]/page.tsx, web/src/components/summary/SummaryView.tsx
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: dashboard · Hero: el avatar celebrando con los números, Quien abre el enlace sin ser el dueño ve solo las secciones públicas: avatar, números, mapa de calor, highlights e insignias. Nunca ve la foto ni el video original., Al final hay un CTA «Descubre USports y juega» que lleva a `/`., CS-038 decide si es el dueño y lo monta.
- **Tests:** public_view_hides_private_sections, shows_discover_usports_call_to_action
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-public.spec.ts"`
- **Next step:** `public/DiscoverCta.tsx`

## CS-033 · Puerta de IA con respuestas grabadas y DEMO_MODE

- **Type:** feature
- **Priority:** P1
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C5 · UTSports US-012
- **Depends on:** CS-032 (ya en main: CS-004, CS-012)
- **Paths:** web/src/lib/claude/recorded.ts, web/src/lib/claude/recorded.test.ts, web/src/app/api/avatar/route.ts, worker/usports/settings.py, worker/usports/example.py, worker/tests/test_demo_mode.py, worker/usports/routes.py, web/src/components/checkin/CheckinFlow.tsx
- **Freeze-Allowed:** no
- **Acceptance:** Toda salida de Claude se valida contra su esquema (zod en web, pydantic en worker) antes de usarse. Si falla, hay un reintento y después un error claro (502 `retryable` en `/api/avatar`, plantilla local en el recap)., `DEMO_MODE=1` (en `settings.py` y en el env de la web):, `/api/avatar` devuelve el `avatar_spec` grabado de CS-032 solo si el hash de la foto es el del ejemplo., `example.py` expone `stage_from_bundle(ctx)`, que entrega los tracks precalculados en lugar de la etapa `track`. El orquestador lo registra en el pipeline de CS-011., El recap usa la plantilla local de CS-012., Toda respuesta grabada lleva `demo_data: true`, y la UI la muestra como «datos de ejemplo»., Sin `DEMO_MODE`, una foto nueva siempre produce su propia salida y nunca recibe la grabación.
- **Tests:** invalid_model_output_is_rejected_by_schema, demo_mode_returns_recorded_answer_marked_demo_data, new_input_never_returns_recording_when_demo_mode_off, demo_mode_runs_pipeline_without_network
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_demo_mode.py && cd ../web && npx vitest run src/lib/claude/recorded.test.ts src/app/api/avatar/route.test.ts"`
- **Next step:** `recorded.ts` con el mapa hash → respuesta grabada

## CS-060 · Resumen y tarjeta para compartir aceptan métricas no medidas (null) y muestran «—»

- **Type:** bug
- **Priority:** P0
- **Depends on:** -
- **Paths:** web/src/components/summary/SummaryView.tsx, web/src/app/api/share/[id]/route.ts, web/src/components/summary/unmeasured.test.ts
- **Freeze-Allowed:** no
- **Acceptance:** Con top_speed_kmh, jumps o max_jump_cm en null (contrato de CS-036), el resumen muestra «—» sin unidad y la tarjeta para compartir «—», sin errores de tipos, El código compila igual antes y después de integrar CS-036, para que CS-036 entre sin romper el build
- **Verify:** `bash -c "cd web && npx vitest run src/components/summary/unmeasured.test.ts && npx next typegen && npx tsc --noEmit && npx playwright test tests/summary-public.spec.ts"`

## CS-060 · Resumen y tarjeta para compartir aceptan métricas no medidas (null) y muestran «—»

- **Type:** bug
- **Priority:** P0
- **Depends on:** -
- **Paths:** web/src/components/summary/SummaryView.tsx, web/src/app/api/share/[id]/route.ts, web/src/components/summary/unmeasured.test.ts, web/src/components/landing/Hero.tsx
- **Freeze-Allowed:** no
- **Acceptance:** Con top_speed_kmh, jumps o max_jump_cm en null (contrato de CS-036), el resumen muestra «—» sin unidad y la tarjeta para compartir «—», sin errores de tipos, El código compila igual antes y después de integrar CS-036, para que CS-036 entre sin romper el build
- **Verify:** `bash -c "cd web && npx vitest run src/components/summary/unmeasured.test.ts && npx next typegen && npx tsc --noEmit && npx playwright test tests/summary-public.spec.ts"`

## CS-060 · Resumen y tarjeta para compartir aceptan métricas no medidas (null) y muestran «—»

- **Type:** bug
- **Priority:** P0
- **Depends on:** -
- **Paths:** web/src/components/summary/SummaryView.tsx, web/src/app/api/share/[id]/route.ts, web/src/components/summary/unmeasured.test.ts, web/src/components/landing/Hero.tsx, web/src/components/landing/WowSummary.tsx
- **Freeze-Allowed:** no
- **Acceptance:** Con top_speed_kmh, jumps o max_jump_cm en null (contrato de CS-036), el resumen muestra «—» sin unidad y la tarjeta para compartir «—», sin errores de tipos, El código compila igual antes y después de integrar CS-036, para que CS-036 entre sin romper el build
- **Verify:** `bash -c "cd web && npx vitest run src/components/summary/unmeasured.test.ts && npx next typegen && npx tsc --noEmit && npx playwright test tests/summary-public.spec.ts"`
## CS-031 · README, licencias y entrega con comprobante

- **Type:** docs
- **Priority:** P1
- **Estimate:** 45 min
- **Rubric / Spec:** C5 · UTSports US-065
- **Depends on:** CS-016
- **Paths:** README.md, docs/LICENSES.md, docs/ENTREGA.md
- **Freeze-Allowed:** yes
- **Test-First:** no (docs)
- **Acceptance:** `README.md` en inglés, con capturas reales. Incluye:, setup (`make setup`, `uv sync`, `npm ci`);, las variables de los `.env.example`, sin valores;, cómo correr la demo, con un enlace a `docs/RUNBOOK.md` y al modo ejemplo de CS-033;, qué métricas son estimadas., `docs/LICENSES.md` cubre:, el modelo de visión y sus pesos (verificar la licencia en los metadatos del paquete `ultralytics` y anotarla);, las fuentes;, el modelo 3D (primitivas propias);, el video y la foto de ejemplo, con su permiso (CS-032)., `docs/ENTREGA.md`: las reglas del evento revisadas contra la fuente oficial y la entrega hecha en cada plataforma, con su comprobante (enlace o captura).
- **Verify:** `bash -c "test -s README.md && test -s docs/LICENSES.md && test -s docs/ENTREGA.md"`
- **Next step:** juntar las licencias de `worker/pyproject.toml` y `web/package.json`

## CS-053 · La tablet te toma la foto de cuerpo entero

- **Type:** feature
- **Priority:** P2
- **Estimate:** 45 min
- **Rubric / Spec:** C1 · UTSports US-070
- **Depends on:** CS-051
- **Paths:** web/src/components/kiosk-capture/, web/src/components/checkin/CameraStep.tsx, web/tests/kiosk-capture.spec.ts, web/src/app/court/[courtId]/kiosk-capture-lab/page.tsx
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: flow · Hero: la cámara de la tablet con la silueta guía, `CameraStep` (CS-006) se vuelve reutilizable con cualquier destino de subida, y el celular sigue igual (`tests/checkin.spec.ts` en verde)., Cuando llega `photo_requested`, la tablet deja el QR y entra a la sesión de fotos con la cámara frontal: «DIEGO · US-0423 · PONTE DE CUERPO ENTERO», silueta, 3-2-1 y flash. Sube la foto con el token de la tablet., Muestra la foto 2 s («¿Repetir?») y luego la borra de la pantalla. No guarda nada en el dispositivo. Sigue con el siguiente de la fila o regresa al QR., Si la tablet no tiene permiso de cámara, avisa en pantalla y el celular del jugador ofrece usar el suyo.
- **Tests:** starts_capture_when_player_turn_arrives, uploads_with_tablet_token, clears_photo_from_screen_after_upload, camera_denied_tells_player_to_use_phone
- **Verify:** `bash -c "cd web && npx playwright test tests/kiosk-capture.spec.ts tests/checkin.spec.ts"`
- **Next step:** extraer `useCaptureSession(uploadTarget)` de `CameraStep`

