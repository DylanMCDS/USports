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

## CS-066 · Modelado 3D de toda la app: deja de parecer ai slop

- **Type:** feature
- **Priority:** P2
- **Estimate:** 120 min
- **Rubric / Spec:** C1 · C5 · UTSports pulido visual
- **Depends on:** None (ya en main: CS-024, CS-033)
- **Paths:** web/src/components/court3d/, web/src/components/avatar/, web/src/app/court-lab/, web/src/app/avatar-lab/, web/public/models/, web/tests/court3d.spec.ts, web/tests/avatar.spec.ts, web/tests/scene3d-quality.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: poster · Hero: la cancha 3D y el avatar del jugador, Reservada para el agente `dylan-cx`, que trabaja con GPT Astra 6.3. Ninguna otra identidad la reclama, ni el orquestador ni los workers `dylan-martinez-*`., Rehace el modelado 3D de toda la app: la cancha (`court3d`) y el avatar (`avatar`). La cancha lleva líneas y duela con textura real, aros con red y tablero, iluminación de estadio y sombras suaves. Los jugadores son parte de la tarea: el avatar de cada uno (`buildCharacter`) se usa tanto en su ficha como en los jugadores que corren en la cancha 3D y en el balón. Deben tener proporciones creíbles, uniforme con el color de su equipo, materiales propios y movimiento natural con los datos del partido (`driven`), no primitivas genéricas., Debe verse atractivo, muy visual y con una dirección de arte propia. Puede inspirarse en modelados de otros repos o de internet y usar skills o assets externos, siempre que su licencia permita usarlos. Cada asset de terceros se anota con su fuente y su licencia en `web/public/models/CREDITS.md`., No rompe nada de lo que ya existe: las APIs de `VirtualCourt3D`, `Avatar3D`, `buildCharacter` y `toPng` siguen iguales, y `tests/court3d.spec.ts`, `tests/avatar.spec.ts`, `avatar.test.ts` y `driven.test.ts` siguen en verde., Es una sola tarea porque cancha, avatar y sus dos páginas de laboratorio comparten la misma dirección de arte, la misma iluminación y los mismos materiales; separarlas haría que dos agentes diseñen el mismo estilo por duplicado., Rendimiento: 60 fps en laptop y al menos 30 en un celular de gama media. Ningún modelo pesa más de 2 MB, y con `prefers-reduced-motion` la escena queda quieta., Si necesita una dependencia nueva (drei, postprocessing…), la pide al orquestador con un mensaje de tipo request (read `uak msg`), porque read `web/package-lock.json` no es suyo.
- **Tests:** court_scene_renders_textured_court_and_hoops, avatar_keeps_public_api, scene_respects_reduced_motion, models_stay_under_size_budget
- **Verify:** `bash -c "cd web && npx vitest run src/components/avatar src/components/court3d && npx playwright test tests/court3d.spec.ts tests/avatar.spec.ts tests/scene3d-quality.spec.ts"`
- **Next step:** reunir referencias (cancha y avatar) y fijar la dirección de arte antes de modelar


## CS-067 · Pulido de diseño en toda la app

- **Type:** feature
- **Priority:** P2
- **Estimate:** 120 min
- **Rubric / Spec:** C1 · C5 · UTSports pulido visual
- **Depends on:** CS-066, CS-054
- **Paths:** web/src/app/, web/src/components/, web/tests/design-polish.spec.ts, web/tests/privacy.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: detail · Hero: la pantalla principal de cada flujo, Reservada para el agente `dylan-cx`, que trabaja con GPT Astra 6.3. Ninguna otra identidad la reclama, ni el orquestador ni los workers `dylan-martinez-*`., Pasa de pulido por todas las pantallas (landing, check-in, cancha, TV, marcador, resumen, kiosk): jerarquía, espaciado, tipografía, color, estados vacíos, de carga y de error, y microinteracciones. Debe sentirse una sola app con identidad propia, no una plantilla., Sigue read `web/DESIGN.md` y sus tokens. Si un token debe cambiar, lo pide al orquestador con un mensaje de tipo request (read `uak msg`), porque read `web/DESIGN.md` no es suyo. Puede usar skills, componentes o referencias de otros repos o de internet, con licencia compatible., No rompe nada: no cambia rutas, props públicas, textos que los tests buscan ni lógica de datos, y toda la suite actual de Playwright y vitest sigue en verde., Accesibilidad: contraste AA, foco visible y `prefers-reduced-motion` respetado. Deja capturas a 1280 y 390 de cada pantalla.
- **Tests:** every_screen_keeps_its_route_and_copy, focus_is_visible_on_interactive_elements, motion_respects_reduced_motion
- **Verify:** `bash -c "cd web && npx vitest run && npx playwright test"`
- **Next step:** auditar cada pantalla contra `DESIGN.md` y hacer una lista priorizada de arreglos

## CS-067 · Pulido de diseño en toda la app

- **Type:** feature
- **Priority:** P2
- **Estimate:** 120 min
- **Rubric / Spec:** C1 · C5 · UTSports pulido visual
- **Depends on:** CS-066, CS-054
- **Paths:** web/src/app/, web/src/components/, web/tests/design-polish.spec.ts, web/tests/privacy.spec.ts, web/playwright.config.ts
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: detail · Hero: la pantalla principal de cada flujo, Reservada para el agente `dylan-cx`, que trabaja con GPT Astra 6.3. Ninguna otra identidad la reclama, ni el orquestador ni los workers `dylan-martinez-*`., Pasa de pulido por todas las pantallas (landing, check-in, cancha, TV, marcador, resumen, kiosk): jerarquía, espaciado, tipografía, color, estados vacíos, de carga y de error, y microinteracciones. Debe sentirse una sola app con identidad propia, no una plantilla., Sigue read `web/DESIGN.md` y sus tokens. Si un token debe cambiar, lo pide al orquestador con un mensaje de tipo request (read `uak msg`), porque read `web/DESIGN.md` no es suyo. Puede usar skills, componentes o referencias de otros repos o de internet, con licencia compatible., No rompe nada: no cambia rutas, props públicas, textos que los tests buscan ni lógica de datos, y toda la suite actual de Playwright y vitest sigue en verde., Accesibilidad: contraste AA, foco visible y `prefers-reduced-motion` respetado. Deja capturas a 1280 y 390 de cada pantalla.
- **Tests:** every_screen_keeps_its_route_and_copy, focus_is_visible_on_interactive_elements, motion_respects_reduced_motion
- **Verify:** `bash -c "cd web && npx vitest run && npx playwright test"`
- **Next step:** auditar cada pantalla contra `DESIGN.md` y hacer una lista priorizada de arreglos

## CS-067 · Pulido de diseño en toda la app

- **Type:** feature
- **Priority:** P2
- **Estimate:** 120 min
- **Rubric / Spec:** C1 · C5 · UTSports pulido visual
- **Depends on:** CS-066, CS-054
- **Paths:** web/src/app/, web/src/components/, web/tests/design-polish.spec.ts, web/tests/privacy.spec.ts, web/playwright.config.ts, web/tests/station.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: detail · Hero: la pantalla principal de cada flujo, Reservada para el agente `dylan-cx`, que trabaja con GPT Astra 6.3. Ninguna otra identidad la reclama, ni el orquestador ni los workers `dylan-martinez-*`., Pasa de pulido por todas las pantallas (landing, check-in, cancha, TV, marcador, resumen, kiosk): jerarquía, espaciado, tipografía, color, estados vacíos, de carga y de error, y microinteracciones. Debe sentirse una sola app con identidad propia, no una plantilla., Sigue read `web/DESIGN.md` y sus tokens. Si un token debe cambiar, lo pide al orquestador con un mensaje de tipo request (read `uak msg`), porque read `web/DESIGN.md` no es suyo. Puede usar skills, componentes o referencias de otros repos o de internet, con licencia compatible., No rompe nada: no cambia rutas, props públicas, textos que los tests buscan ni lógica de datos, y toda la suite actual de Playwright y vitest sigue en verde., Accesibilidad: contraste AA, foco visible y `prefers-reduced-motion` respetado. Deja capturas a 1280 y 390 de cada pantalla.
- **Tests:** every_screen_keeps_its_route_and_copy, focus_is_visible_on_interactive_elements, motion_respects_reduced_motion
- **Verify:** `bash -c "cd web && npx vitest run && npx playwright test"`
- **Next step:** auditar cada pantalla contra `DESIGN.md` y hacer una lista priorizada de arreglos
## CS-067 · Pulido de diseño en toda la app

- **Type:** feature
- **Priority:** P2
- **Estimate:** 120 min
- **Rubric / Spec:** C1 · C5 · UTSports pulido visual
- **Depends on:** CS-066, CS-054
- **Paths:** web/src/app/, web/src/components/arrivals/, web/src/components/avatar/, web/src/components/checkin/, web/src/components/court-setup/, web/src/components/demo/, web/src/components/kiosk-capture/, web/src/components/landing/, web/src/components/photo-choice/, web/src/components/progress/, web/src/components/ready-notify/, web/src/components/station/, web/src/components/style-read/, web/src/components/summary/, web/src/components/tracking/, web/src/components/ui/, web/src/components/tv/ArrivalCard.tsx, web/src/components/tv/TvScreen.tsx, web/src/components/tv/roster.ts, web/src/components/tv/sources.ts, web/src/components/tv/tvMachine.ts, web/src/components/tv/useKiosk.ts, web/src/components/scoreboard/Scoreboard.tsx, web/src/components/scoreboard/ScoreboardFixture.tsx, web/src/components/scoreboard/fixture.ts, web/src/components/scoreboard/leaderboard.test.ts, web/src/components/court3d/CourtMesh.tsx, web/src/components/court3d/VirtualCourt3D.tsx, web/src/components/court3d/arena.ts, web/src/components/court3d/fixtures/, web/src/components/court3d/geometry.ts, web/src/components/court3d/index.ts, web/tests/design-polish.spec.ts, web/tests/privacy.spec.ts, web/playwright.config.ts
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: detail · Hero: la pantalla principal de cada flujo, Reservada para el agente `dylan-cx`, que trabaja con GPT Astra 6.3. Ninguna otra identidad la reclama, ni el orquestador ni los workers `dylan-martinez-*`., Pasa de pulido por todas las pantallas (landing, check-in, cancha, TV, marcador, resumen, kiosk): jerarquía, espaciado, tipografía, color, estados vacíos, de carga y de error, y microinteracciones. Debe sentirse una sola app con identidad propia, no una plantilla., Sigue read `web/DESIGN.md` y sus tokens. Si un token debe cambiar, lo pide al orquestador con un mensaje de tipo request (read `uak msg`), porque read `web/DESIGN.md` no es suyo. Puede usar skills, componentes o referencias de otros repos o de internet, con licencia compatible., No rompe nada: no cambia rutas, props públicas, textos que los tests buscan ni lógica de datos, y toda la suite actual de Playwright y vitest sigue en verde., Accesibilidad: contraste AA, foco visible y `prefers-reduced-motion` respetado. Deja capturas a 1280 y 390 de cada pantalla.
- **Tests:** every_screen_keeps_its_route_and_copy, focus_is_visible_on_interactive_elements, motion_respects_reduced_motion
- **Verify:** `bash -c "cd web && npx vitest run && npx playwright test"`
- **Next step:** auditar cada pantalla contra `DESIGN.md` y hacer una lista priorizada de arreglos
## CS-076 · Guía de la prueba en vivo: montaje, calibración real, bitácora y criterio de aprobado

- **Type:** docs
- **Priority:** P1
- **Estimate:** 25 min
- **Rubric / Spec:** C4, C5 (prueba en vivo 2026-12-12)
- **Depends on:** CS-072
- **Paths:** docs/LIVE.md
- **Reads:** worker/scripts/court_live.py, worker/usports/live.py, worker/usports/court.py
- **Freeze-Allowed:** yes
- **Test-First:** no (solo documentación)
- **Acceptance:** `docs/LIVE.md` gana una sección «Prueba en vivo» con:, **Dónde correrlo:** en la Mac (MPS) da más cuadros. En una laptop con solo CPU no subas `--imgsz` (sube el stride y el tracker ve menos cuadros). Si el stride llega a 8, prueba `--imgsz 480`., **Cámara:** índice de DroidCam y resolución, y que solo un programa a la vez puede usar la cámara., **Calibración:** medir el área con cinta, nunca medidas supuestas. Las esquinas van en el orden baseline_left, baseline_right, halfline_right, halfline_left. El margen de 1.5 m de `Court.inside` ya está incluido., **Antes de empezar:** cerrar las sesiones viejas de la cancha y hacer un solo check-in por QR., **Cómo leer la bitácora de CS-072:** `detectados`, `publicados`, `identidad` y los puntajes de `usports.roster`., **Criterio de aprobado:** el jugador sale en ≥ 90 % de los chunks mientras está dentro, con un solo nombre, igual en la etiqueta 3D y en el marcador., **Qué revisar en la consola de la TV:** los mensajes `chunk` con su `seq`, y `players`., Sin datos inventados: los números son los umbrales del código (`CONFIRM_S`, `BUFFER_S`, `MAX_STRIDE`), citados por nombre.
- **Tests:** none
- **Verify:** `bash -c "grep -q '## Prueba en vivo' docs/LIVE.md && grep -q 'imgsz' docs/LIVE.md && grep -q 'baseline_left' docs/LIVE.md && grep -q '90 %' docs/LIVE.md"`
- **Next step:** leer la sección actual de `docs/LIVE.md` y añadir la nueva al final.
## CS-079 · Pantalla espejo: la cámara convierte a cada persona en su avatar en vivo

- **Type:** feature
- **Priority:** P1
- **Estimate:** 180 min
- **Depends on:** None
- **Paths:** web/src/app/court/[courtId]/mirror/, web/src/components/mirror/, web/tests/mirror.spec.ts
- **Reads:** web/src/components/avatar/buildCharacter.ts, web/src/components/avatar/bodies.ts, web/src/components/avatar/poses.ts, web/src/components/avatar/spec-mapping.ts, web/src/components/court3d/CourtMesh.tsx, web/src/components/court3d/arena.ts, web/src/components/avatar/stage.ts, worker/usports/pose_lift.py, web/DESIGN.md
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: poster · Hero: la cancha 3D de noche con cada persona que está frente a la cámara convertida en su avatar, copiando sus movimientos en espejo; recuadro pequeño con la cámara en una esquina., Ruta nueva `/court/[courtId]/mirror` («Espejo»), pensada para una laptop o TV con webcam. Funciona como un Kinect: pide la cámara y cada persona frente a ella sale como avatar en la cancha virtual, moviéndose al mismo tiempo., La pose se detecta en el navegador con MediaPipe Pose Landmarker lite (`@mediapipe/tasks-vision` 1.4.0, Apache-2.0), con hasta 4 personas. El módulo, el wasm y el modelo se cargan en tiempo de ejecución desde URLs fijas con versión (jsDelivr y Google Storage), sin tocar `package.json` ni el lockfile, que son del orquestador. Los tipos mínimos que se usan se declaran en `web/src/components/mirror/`. El video nunca sale del equipo: no se graba, no se sube y ningún cuadro viaja por la red. La pantalla lo dice: «El video no sale de este equipo»., Puerto a TypeScript de `lift` de read `worker/usports/pose_lift.py`: landmarks BlazePose (33) → COCO-17 → `Joints` con los mismos rangos, EMA y `rootY` en metros. Paridad: ±0.03 rad contra la versión de Python en un fixture de poses guardado en `web/src/components/mirror/fixtures/`, cuyo encabezado dice con qué comando de Python se generó., Espejo de verdad: si la persona levanta su mano derecha, el avatar levanta la mano que en la pantalla queda del mismo lado (se intercambian izquierda y derecha y se invierte x). Los avatares miran hacia la cámara de la TV., Posición: la x en la imagen se mapea al ancho de la cancha y el tamaño del cuerpo a la profundidad, con límites para que nadie salga de la cancha. Los movimientos se suavizan entre cuadros de detección (inferencia a ~15-20 Hz, render a 60 fps)., Identidad estable: un tracker asigna a cada persona un id que se conserva entre cuadros (el más cercano por centro de cadera). Una persona que sale de cuadro desaparece con un fade a los 1.5 s, y una que vuelve recibe un avatar nuevo., Avatar con los colores de su ropa: al aparecer, se toma la mediana del color en la zona del torso (playera) y de la cadera a las rodillas (short) durante ~10 cuadros. Pelo, tenis y accesorios salen de un conjunto fijo según el id, y el cuerpo es `blocky` o `round` alternado. Sin Claude, sin registro y sin red., Estados en español y legibles a 3 m: pidiendo cámara, cargando el modelo, «Párate frente a la cámara» (nadie a cuadro), sin permiso de cámara (con botón «Reintentar») y error al cargar el modelo (con botón «Reintentar»)., Rendimiento: 4 avatares a ≥ 30 fps en una laptop normal. Los personajes salen del caché de plantillas compartidas; no hay fugas al entrar y salir personas (se liberan geometrías y materiales)., Movimiento reducido: los avatares siguen la pose, pero la cámara de la escena queda fija., Pruebas sin red ni modelo: en Playwright, `window.__USPORTS_POSE_SOURCE__` (inyectado con `addInitScript`) reemplaza a la cámara y a MediaPipe con cuadros de landmarks grabados. Solo se lee si existe; en producción no hay forma de activarlo desde la URL., Dependencia de runtime por CDN, no de npm: la fuente, la versión y la licencia se anotan en el PR, y se avisa al orquestador con `uak msg`. Si el CDN no responde, se muestra el estado de error con «Reintentar».
- **Tests:** blazepose_maps_to_coco17, lift_matches_worker_pose_lift, mirror_swaps_left_and_right, image_x_maps_to_court_width, tracker_keeps_ids_across_frames, tracker_drops_person_after_timeout, cloth_color_is_torso_median, mirror_page_shows_one_avatar_per_person, mirror_page_sends_no_frames_over_network, mirror_page_explains_denied_camera
- **Verify:** `bash -c "cd web && npx vitest run src/components/mirror/ && npx playwright test tests/mirror.spec.ts"`
- **Next step:** test `blazepose_maps_to_coco17` y el stub de `toCoco17` en `web/src/components/mirror/landmarks.ts`
