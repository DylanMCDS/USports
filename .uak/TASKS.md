# TASKS · USports · backlog v1 (Utopia)

State lives on the `claims` branch (`uak status`); this file holds only tasks. Check the graph with `uak graph`.
Fuente: `docs/PLAN.md` (reglas comunes y tickets CS-001 a CS-056). Ya integrados en `main` y fuera de este backlog: CS-001 a 012, 014, 015, 018 a 021 y 023 (y CS-006). Las dependencias hacia ellos van entre paréntesis.
Los CS-028 a CS-056 salen del cruce con el backlog de UTSports (US-001 a US-072): toda US no cubierta tiene ticket.
Stack real: Next.js en `web/`, worker FastAPI en `worker/` (uv), Supabase, Vercel. Antes de `tsc`: `npx next typegen`. Playwright con `PW_PORT` propio (3190-3199).

## CS-013 · Modo demo: subir foto + video, calibrar cancha y ver el proceso en vivo

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C5, C2
- **Depends on:** None (ya en main: CS-003, CS-004, CS-005)
- **Uses contract:** None (ya en main: CS-011)
- **Paths:** web/src/app/demo/, web/src/app/api/demo/, web/src/components/demo/, web/tests/demo.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: flow · Hero: el primer frame del video con las 4 esquinas de la cancha
  - `/demo` en 3 pasos: (1) subir foto del jugador → avatar revelado (reusa CS-004/CS-005), (2) subir video del partido (mp4/mov ≤ 500 MB, subida resumible a Supabase con barra), (3) calibrar: primer frame con 4 esquinas arrastrables de la cancha (prellenadas con una estimación) → "Analizar".
  - `/api/demo/process` crea la sesión y llama al worker; la pantalla de proceso muestra etapas con nombre humano ("Buscándote en la cancha…", "Midiendo tu velocidad…"), progreso por Realtime y, cuando existe, la vista previa del tracking; al terminar navega a `/s/[id]`.
  - Botón "Usar ejemplo" con assets de `web/public/demo/` si existen.
  - Playwright con worker y Supabase mockeados recorre los 3 pasos.
- **Tests:** demo_uploads_photo_and_reveals_avatar, demo_calibration_has_four_draggable_corners, demo_progress_navigates_to_summary_when_ready
- **Verify:** `bash -c "cd web && npx playwright test tests/demo.spec.ts"`
- **Next step:** `web/src/app/demo/page.tsx` con el stepper

## CS-016 · Integración de punta a punta con un video real

- **Type:** integration
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C1, C2, C3, C4, C5
- **Depends on:** CS-013, CS-026 (ya en main: CS-006, CS-008, CS-010, CS-011, CS-012, CS-014, CS-015, CS-018, CS-019)
- **Paths:** web/tests/e2e.spec.ts, worker/tests/test_e2e.py, scripts/, web/public/demo/, docs/RUNBOOK.md
- **Freeze-Allowed:** no
- **Acceptance:**
  - En producción (web en Vercel + worker desplegado), con Supabase y la API de Claude reales: foto de ejemplo + video de ejemplo → `/demo` → sesión `ready` con métricas no nulas, reel reproducible, tarjeta compartible, y `/court/demo-court/tv` reproduce esa sesión en la cancha virtual con todos los jugadores y el marcador.
  - `scripts/demo-check.sh` verifica variables, migración aplicada, buckets, worker vivo y el modelo YOLO descargado.
  - `docs/RUNBOOK.md`: cómo levantar todo y correr la demo en 3 comandos.
- **Tests:** demo_end_to_end_reaches_ready_summary, pipeline_on_sample_video_finds_target
- **Verify:** `bash -c "cd web && npx playwright test tests/e2e.spec.ts"`
- **Next step:** `scripts/demo-check.sh`

## CS-017 · Video demo del recorrido

- **Type:** demo
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C2, C3, C4, C5
- **Depends on:** CS-016
- **Paths:** docs/demo/, scripts/record-demo/
- **Freeze-Allowed:** yes
- **Test-First:** no (es un video grabado del producto)
- **Acceptance:**
  - Playwright graba el recorrido real sobre la URL de producción de Vercel (QR → check-in → avatar → demo con video → proceso en vivo → cancha virtual en la TV → resumen → compartir) a 1080p; ffmpeg lo edita con títulos en español, transiciones y el reel al final. 60-120 s, `docs/demo/usports-demo.mp4`.
- **Verify:** `bash -c "ffprobe -v error -show_entries format=duration -of csv=p=0 docs/demo/usports-demo.mp4"`
- **Next step:** `scripts/record-demo/record.spec.ts`

## CS-022 · Avatares para todos: registrados por QR e invitados por color de ropa

- **Type:** feature
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C2
- **Depends on:** None (ya en main: CS-020, CS-008)
- **Paths:** worker/usports/guest_avatar.py, worker/usports/roster.py, worker/tests/test_roster.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - `roster.build(tracks, checked_in_players, frames) -> players[]`. Todo jugador con sesión activa en esa cancha y `checked_in` se empareja con su track usando `identify.py` (CS-008). Así sale con su `avatar_spec`, su `player_code` y su nombre.
  - El resto son invitados. `guest_avatar.py` muestrea N recortes por track y saca los colores dominantes de la playera, el short y los tenis con `appearance.py`. Con eso arma un `avatar_spec` válido: el pelo es `short` en un color neutro, la complexión es `athletic` y no hay número. La firma es «Invitado», y `color_confidence` sale de la consistencia entre recortes. Es determinista y no llama a Claude.
  - Nunca se infieren rasgos sensibles ni identidad. A un invitado se le ve como «Jugador 3», nunca con un ID crudo.
  - Si dos invitados tienen colores casi iguales (ΔE < 8), uno cambia de tono un poco para que en la TV se distingan.
- **Tests:** registered_player_gets_their_avatar_spec, guest_spec_uses_dominant_shirt_color, guest_spec_validates_against_schema, similar_guests_get_distinguishable_colors
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_roster.py"`
- **Next step:** `guest_avatar.spec_from_crops(crops)`

## CS-024 · `<VirtualCourt3D>`: la cancha virtual en R3F

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C1, C2, C4
- **Depends on:** None (ya en main: CS-023, CS-003)
- **Uses contract:** None (ya en main: CS-020)
- **Paths:** web/src/components/court3d/, web/src/app/court-lab/, web/tests/court3d.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: detail · Hero: la cancha 3D de noche con los avatares jugando
  - Cancha FIBA 28 × 15 m (o media cancha según `half_court`) en estilo Night Court: asfalto oscuro, líneas que brillan con `--glow`, aros con tablero y un spotlight suave por jugador. Solo colores de los tokens.
  - Un `Avatar3D` guiado (CS-023) por jugador, en su posición, con su heading y su pose. El balón se ve con su altura y una sombra en el piso.
  - Sobre cada cabeza, una etiqueta billboard con el player code o «Jugador N» y la velocidad en km/h (display face, tabular). El más rápido del momento lleva un anillo `--accent` bajo los pies, y es el único elemento en ese color dentro de la escena.
  - Cámara de transmisión: vista lateral elevada que sigue el centro de masa del juego. Puede alternar con vistas de detalle del poseedor cada 8-12 s (crossfade, sin cortes bruscos). Con reduced motion, la cámara queda fija.
  - Props: `scene`, `t` (controlado por quien lo usa) o `playing`, `cameraMode`. Reutilizable en la TV y en el resumen.
  - 60 fps con 10 avatares en una GPU integrada a 1080p (medido en `/court-lab` con un contador). Sin warnings en consola.
  - `/court-lab` carga la fixture de CS-020 con controles de tiempo y cámara. Capturas a 1920×1080 en `docs/shots/CS-024/`.
- **Tests:** court_lab_renders_all_players_from_fixture, fastest_player_gets_accent_ring, labels_never_show_raw_track_ids, reduced_motion_locks_camera
- **Verify:** `bash -c "cd web && npx playwright test tests/court3d.spec.ts"`
- **Next step:** `web/src/components/court3d/CourtMesh.tsx` (líneas FIBA en metros)

## CS-025 · Marcador de datos tipo transmisión: velocidad, el más rápido y ranking

- **Type:** feature
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C3, C4
- **Depends on:** None (ya en main: CS-020, CS-003)
- **Paths:** web/src/components/scoreboard/, web/tests/scoreboard.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: map + panel · Hero: el «más rápido ahora» con su velocidad en grande
  - `leaderboard.ts` (puro, testeado):
    - `fastestNow(scene, t)` usa la velocidad suavizada en 1 s, con histéresis para no parpadear: el líder solo cambia si lo superan por más de 1 km/h durante 0.5 s o más.
    - `rankAt(scene, t, metric)` ordena por velocidad máxima, distancia o sprints.
    - `eventsAt(scene, t)` detecta sprints de 18 km/h o más, nuevo récord de velocidad de la sesión, saltos y robos (cambio de poseedor entre jugadores lejanos).
  - `<Scoreboard>` estilo bug de transmisión (TNT/ESPN), sin card dentro de card:
    - Arriba: «Más rápido ahora», con el mini avatar PNG, el nombre o code y los km/h contando.
    - Lista de 3 a 5 filas con velocidad actual, vel. máx. y distancia, y el poseedor marcado con el icono del balón.
    - Cintillo inferior con el último evento («¡Sprint de US-7F3K a 27.4 km/h!»), que dura 4 s.
  - Legible a 3 m de una TV de 50": números de 67-96 px y 2 o 3 datos por fila como máximo. Lleva «estimado por visión» discreto. 1 decimal como máximo.
  - Estados: sin jugadores (muestra el QR para entrar), escena cargando y conexión perdida.
- **Tests:** fastest_now_has_hysteresis, rank_by_top_speed_matches_totals, sprint_event_emitted_once, scoreboard_renders_fixture_at_1080p, empty_state_shows_qr_prompt
- **Verify:** `bash -c "cd web && npx vitest run src/components/scoreboard && npx playwright test tests/scoreboard.spec.ts"`
- **Next step:** `web/src/components/scoreboard/leaderboard.ts`

## CS-026 · Pantalla TV junto a la cancha: `/court/[courtId]/tv`

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C1, C2, C3, C4
- **Depends on:** CS-024, CS-025, CS-022 (ya en main: CS-021)
- **Uses contract:** CS-027 (ya en main: CS-011)
- **Paths:** web/src/app/court/[courtId]/tv/, web/src/app/api/court/[courtId]/scene/, web/src/components/tv/, web/tests/tv.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: poster · Hero: la cancha virtual a pantalla completa con el marcador encima
  - Kiosco a 1920×1080: botón de pantalla completa (un solo toque al montarla), Wake Lock para que no se apague, cursor oculto y sin scroll.
  - Composición: `<VirtualCourt3D>` ocupa el ~70 %, `<Scoreboard>` va en el panel lateral de 400 px y abajo hay un QR chico con «Escanea y entra a la cancha».
  - Modos, con una máquina de estados testeada:
    - **En espera**: sin escena. Es la pantalla QR de CS-006 con la cancha vacía girando lento.
    - **Repetición**: carga el `scene.json` de la última sesión `ready` de esa cancha con `GET /api/court/[courtId]/scene` (URL firmada y timeout) y la reproduce en bucle con «Repetición» visible.
    - **En vivo**: se suscribe al canal Realtime `court:{courtId}` (chunks de CS-027) con un buffer de 2 s para que la animación sea fluida. Muestra un indicador «En vivo · ~3 s» honesto con la latencia medida.
  - Sin datos del vivo durante 10 s: vuelve a repetición sin pantallazo negro, reintenta con backoff y avisa discretamente.
  - Si alguien hace check-in con el QR, su avatar entra a la escena con un mini revelado de 1.5 s y su nombre, en lugar del de invitado.
  - Playwright con Realtime y Storage mockeados recorre espera → repetición → en vivo → caída → repetición. Capturas a 1920×1080 en `docs/shots/CS-026/`.
- **Tests:** tv_idle_shows_qr_when_no_scene, tv_replays_last_ready_session, tv_switches_to_live_on_chunks, tv_falls_back_to_replay_when_live_stalls, checked_in_player_replaces_guest_avatar
- **Verify:** `bash -c "cd web && npx playwright test tests/tv.spec.ts"`
- **Next step:** `web/src/components/tv/tvMachine.ts`

## CS-027 · Worker casi en vivo: cámara de la cancha → escena por Realtime

- **Type:** feature
- **Priority:** P1
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C5
- **Depends on:** CS-022 (ya en main: CS-021)
- **Paths:** worker/usports/live.py, worker/usports/live_source.py, worker/scripts/court_live.py, worker/tests/test_live.py, docs/LIVE.md
- **Freeze-Allowed:** no
- **Acceptance:**
  - `court_live.py --court demo-court --source rtsp://…|0|video.mp4`. Lee la cámara fija (RTSP, webcam o un archivo en bucle para probar) y procesa ventanas de 1 s con tracking persistente (ByteTrack sin reiniciar entre ventanas). Para cada ventana arma un `court_scene_chunk` con CS-021 y CS-022 y lo publica en Supabase Realtime broadcast `court:{courtId}`. `seq` es monotónico.
  - Objetivo de latencia: de la cámara a la TV en menos de 5 s en la Mac con MPS. Si el procesamiento se atrasa, sube el stride en lugar de acumular cola. La latencia se mide y va en el chunk.
  - Roster en vivo: escucha los check-ins de esa cancha. Cuando aparece un jugador nuevo, lo identifica y publica un chunk con `players[]` actualizado.
  - Corre en la Mac o en una PC junto a la cancha, **no** en Vercel. `docs/LIVE.md` explica la cámara recomendada (fija, alta y con toda la cancha en cuadro), la calibración de las 4 esquinas y el arranque en un comando.
  - Privacidad: no se guarda video en modo vivo; solo se publican las posiciones y poses. Lo dice `docs/LIVE.md` y lo dice la TV.
  - Tests con una fuente falsa (frames sintéticos), un tracker falso y un publicador en memoria.
- **Tests:** publishes_monotonic_chunks_per_window, keeps_track_ids_across_windows, raises_stride_when_falling_behind, new_checkin_updates_roster, never_writes_video_to_disk
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_live.py"`
- **Next step:** `live_source.frames(source)` con reconexión

## CS-028 · Eventos de la cancha: llegada, avatar listo y en cancha, solo con datos públicos

- **Type:** feature
- **Priority:** P0 (condicionado a la decisión 1; si no se aprueba, P1)
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C2 · UTSports US-067
- **Depends on:** None (ya en main: CS-006, CS-002)
- **Paths:** supabase/migrations/0004_court_events.sql, web/src/lib/court-events/, web/src/lib/court-events.test.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - `0004_court_events.sql`: función `court_events(court_id text, after_seq bigint)` con `security definer`, que se puede ejecutar con la anon key. Devuelve eventos ordenados con `seq` monotónico, tomados de `sessions` y `players`:
    - `player_joined`: código y alias.
    - `avatar_ready`: código, alias, `avatar_spec` y `avatar_png_path` público.
    - `player_on_court`.
  - CS-051 la reemplaza con `create or replace` para sumar `photo_requested` y `photo_taken`.
  - Nunca devuelve `selfie_path`, `video_path`, ids de auth ni tokens. Solo trae eventos de esa cancha.
  - `web/src/lib/court-events/`: `subscribeCourtEvents(courtId, onEvent, {lastSeq})` consulta cada 2 s con timeout y backoff. Después de una reconexión retoma desde el último `seq` visto (el equivalente a `Last-Event-ID`) sin duplicar eventos. El payload se valida con zod.
- **Tests:** emits_avatar_ready_with_public_avatar_only, resumes_from_last_seq_without_duplicates, events_are_scoped_to_their_court, payload_has_no_private_fields
- **Verify:** `bash -c "cd web && npx vitest run src/lib/court-events.test.ts"`
- **Next step:** esquema zod `CourtEvent` y la fixture de eventos

## CS-029 · Tu avatar aparece en la pantalla de la cancha al hacer check-in

- **Type:** feature
- **Priority:** P0 (condicionado a la decisión 1; si no se aprueba, P1)
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C4 · UTSports US-068
- **Depends on:** CS-028 (ya en main: CS-005, CS-003)
- **Paths:** web/src/components/arrivals/, web/src/app/court/[courtId]/qr/, web/tests/arrivals.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: poster · Hero: el avatar recién revelado bajo el reflector junto al QR
  - `<ArrivalsQueue courtId>` escucha `avatar_ready` (CS-028). Muestra un revelado corto (`<AvatarReveal>` de CS-005) a escala de TV: celebración, nombre y player code durante ~6 s, y luego regresa al QR.
  - Si llegan varios, hace fila y no repite a nadie. El QR sigue visible en una esquina, o regresa enseguida, para que el siguiente pueda escanear.
  - Con reduced motion muestra la imagen final.
  - Se monta desde este ticket en `/court/[courtId]/qr`, así funciona aunque CS-026 se atrase. CS-026 lo monta sobre la TV en todos los modos (ver la enmienda en (c)).
  - Estados: sin llegadas (QR normal) y error de red (el QR sigue con un aviso discreto).
- **Tests:** shows_avatar_preview_on_avatar_ready, queues_several_players, returns_to_qr_after_preview, reduced_motion_shows_final_image
- **Verify:** `bash -c "cd web && npx playwright test tests/arrivals.spec.ts"`
- **Next step:** `web/src/components/arrivals/queue.ts` (fila pura sin duplicados por `player_code`)

## CS-030 · Pitch y ensayo limpio

- **Type:** demo
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C2, C3, C4, C5 · UTSports US-066
- **Depends on:** CS-016, CS-017
- **Paths:** docs/pitch/
- **Freeze-Allowed:** yes
- **Test-First:** no (guion y ensayo)
- **Acceptance:**
  - `docs/pitch/script.md`: guion dentro del límite del evento. Cubre:
    - el problema;
    - los 3 wows en vivo: el revelado del avatar, la cancha virtual en la TV y el resumen con su reel;
    - lo que siente el usuario;
    - la honestidad de las métricas («estimado por visión»);
    - la privacidad.
  - `docs/pitch/montaje.md`: el montaje real del stand en Utopia:
    - la TV en `/court/demo-court/tv`;
    - el QR impreso;
    - la Mac con el worker y el túnel de CS-019;
    - la red o un hotspot;
    - la cámara fija, si se usa el modo en vivo.
  - El plan B, en orden: la demo por subida, luego el modo repetición, luego el video de CS-017.
  - `docs/pitch/ensayo.md`: un ensayo limpio desde un clon limpio y en la URL de producción, con un celular real. Anota los tiempos por paso y los fallos. Se hace después del freeze y antes de las 23:59.
- **Verify:** `bash -c "test -s docs/pitch/script.md && test -s docs/pitch/montaje.md && test -s docs/pitch/ensayo.md"`
- **Next step:** `docs/pitch/script.md` con el recorrido QR → TV → resumen

## CS-031 · README, licencias y entrega con comprobante

- **Type:** docs
- **Priority:** P1 (sube a P0 si Utopia exige una entrega en plataforma; ver la decisión 7)
- **Estimate:** 45 min
- **Rubric / Spec:** C5 · UTSports US-065
- **Depends on:** CS-016
- **Paths:** README.md, docs/LICENSES.md, docs/ENTREGA.md
- **Freeze-Allowed:** yes
- **Test-First:** no (docs)
- **Acceptance:**
  - `README.md` en inglés, con capturas reales. Incluye:
    - setup (`make setup`, `uv sync`, `npm ci`);
    - las variables de los `.env.example`, sin valores;
    - cómo correr la demo, con un enlace a `docs/RUNBOOK.md` y al modo ejemplo de CS-033;
    - qué métricas son estimadas.
  - `docs/LICENSES.md` cubre:
    - el modelo de visión y sus pesos (verificar la licencia en los metadatos del paquete `ultralytics` y anotarla);
    - las fuentes;
    - el modelo 3D (primitivas propias);
    - el video y la foto de ejemplo, con su permiso (CS-032).
  - `docs/ENTREGA.md`: las reglas del evento revisadas contra la fuente oficial y la entrega hecha en cada plataforma, con su comprobante (enlace o captura).
- **Verify:** `bash -c "test -s README.md && test -s docs/LICENSES.md && test -s docs/ENTREGA.md"`
- **Next step:** juntar las licencias de `worker/pyproject.toml` y `web/package.json`

## CS-032 · Paquete de ejemplo con licencia: foto, video, esquinas y tracks precalculados

- **Type:** feature
- **Priority:** P1
- **Estimate:** 45 min
- **Rubric / Spec:** C2, C5 · UTSports US-008, US-033
- **Depends on:** None (ya en main: CS-002, CS-007)
- **Paths:** worker/example/, worker/tests/test_example_bundle.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - `worker/example/` contiene:
    - `photo.jpg`: foto de cuerpo entero de un jugador que aparece en el video;
    - `video.mp4`: cámara fija, 2-5 min, comprimido a ≤ 50 MB, con las 4 esquinas de la cancha visibles;
    - `corners.json`: las esquinas anotadas a mano;
    - `avatar_spec.json` grabado;
    - `tracks.json` precalculado con CS-007;
    - `LICENSE.md` con el permiso de quien aparece, o la licencia del video.
  - Todo lleva `demo_data: true` y valida contra los contratos.
  - Si no hay un video publicable, un humano del equipo lo graba (tarea de humano). CS-016 copia la foto y el video a `web/public/demo/`.
  - El paquete permite que el modo ejemplo (CS-033) corra completo sin internet.
- **Tests:** example_bundle_is_complete_and_valid, example_assets_declare_license, corners_are_inside_first_frame
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_example_bundle.py"`
- **Next step:** decidir entre grabar en una cancha o usar un video con licencia

## CS-033 · Puerta de IA con respuestas grabadas y DEMO_MODE

- **Type:** feature
- **Priority:** P1
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C5 · UTSports US-012
- **Depends on:** CS-032 (ya en main: CS-004, CS-012)
- **Paths:** web/src/lib/claude/recorded.ts, web/src/lib/claude/recorded.test.ts, web/src/app/api/avatar/route.ts, worker/usports/settings.py, worker/usports/example.py, worker/tests/test_demo_mode.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - Toda salida de Claude se valida contra su esquema (zod en web, pydantic en worker) antes de usarse. Si falla, hay un reintento y después un error claro (502 `retryable` en `/api/avatar`, plantilla local en el recap).
  - `DEMO_MODE=1` (en `settings.py` y en el env de la web):
    - `/api/avatar` devuelve el `avatar_spec` grabado de CS-032 solo si el hash de la foto es el del ejemplo.
    - `example.py` expone `stage_from_bundle(ctx)`, que entrega los tracks precalculados en lugar de la etapa `track`. El orquestador lo registra en el pipeline de CS-011.
    - El recap usa la plantilla local de CS-012.
  - Toda respuesta grabada lleva `demo_data: true`, y la UI la muestra como «datos de ejemplo».
  - Sin `DEMO_MODE`, una foto nueva siempre produce su propia salida y nunca recibe la grabación.
- **Tests:** invalid_model_output_is_rejected_by_schema, demo_mode_returns_recorded_answer_marked_demo_data, new_input_never_returns_recording_when_demo_mode_off, demo_mode_runs_pipeline_without_network
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_demo_mode.py && cd ../web && npx vitest run src/lib/claude/recorded.test.ts src/app/api/avatar/route.test.ts"`
- **Next step:** `recorded.ts` con el mapa hash → respuesta grabada

## CS-034 · Integración: el ejemplo real da números plausibles y al jugador correcto

- **Type:** integration
- **Priority:** P1
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C3 · UTSports US-034
- **Depends on:** CS-032, CS-033 (ya en main: CS-011)
- **Paths:** worker/usports/tuning.py, worker/tests/test_example_pipeline.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - El video de ejemplo corre por todo el pipeline: track → identify → metrics → highlights → recap. Resultados esperados:
    - Velocidades humanas: máxima entre 8 y 35 km/h.
    - Distancia acorde a la duración: de 1 a 8 m/s de promedio en cancha.
    - El jugador de `photo.jpg` queda identificado (su track coincide con el anotado en `worker/example/`).
    - Hay 3 highlights.
  - El tiempo de procesamiento queda medido y anotado. Debe caber en el presupuesto de CS-019.
  - Los umbrales afinados (sprint, salto, `MATCH_MIN`, suavizado) viven en `tuning.py`, y los módulos los leen de ahí (el orquestador hace el cableado).
- **Tests:** example_video_produces_plausible_summary, example_identifies_the_right_player, processing_time_is_within_budget
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_example_pipeline.py"`
- **Next step:** correr el pipeline completo sobre `worker/example/` con tracks precalculados

## CS-035 · No adivinar: umbral de identificación y sesión «sin confirmar»

- **Type:** feature
- **Priority:** P1
- **Estimate:** 60 min
- **Rubric / Spec:** C2 · UTSports US-016
- **Depends on:** None (ya en main: CS-008, CS-011)
- **Paths:** worker/usports/identify.py, worker/usports/pipeline.py, worker/tests/test_identify.py, worker/tests/test_pipeline.py, supabase/migrations/0005_session_match.sql
- **Freeze-Allowed:** no
- **Acceptance:**
  - Firma de apariencia de la foto y del `avatar_spec`: los colores de la playera, el short y los tenis, más el número si es legible. El número se lee en la verificación con Claude de CS-008 y se compara. Se unen los tracklets cuando el jugador sale un momento o alguien lo tapa.
  - Debajo de `MATCH_MIN` (constante documentada) no se asigna ningún frame. Si toda la sesión queda debajo, el resultado es `confirmed: false` y jamás se calculan métricas de otra persona.
  - `0005_session_match.sql`: columna `sessions.match jsonb` con `{confirmed, confidence, reason}`. El pipeline la escribe. Con `confirmed: false`, la sesión queda `ready` sin `metrics` ni highlights, con `reason` = «No pudimos confirmar que eras tú».
  - La razón va en lenguaje humano: «Te encontramos por la playera roja #23».
- **Tests:** picks_target_player_among_several, reacquires_player_after_occlusion, refuses_to_guess_when_confidence_is_low, explains_recognition_in_human_words, unconfirmed_session_has_no_metrics
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_identify.py tests/test_pipeline.py"`
- **Next step:** `identify.MATCH_MIN` y el caso `confirmed: false`

## CS-036 · «No medido» es null, nunca 0

- **Type:** contract
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C3 · UTSports US-002
- **Depends on:** None (ya en main: CS-002, CS-009)
- **Paths:** contracts/session_metrics.schema.json, worker/usports/contracts.py, web/src/lib/contracts/, worker/tests/fixtures/session_metrics.json, worker/tests/test_contracts.py, web/src/lib/contracts.test.ts, worker/usports/metrics.py, worker/tests/test_metrics.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - Es una excepción explícita a la regla de contratos, como la de CS-020. En `session_metrics`, solo `jumps`, `max_jump_cm`, `shots_estimated` y `top_speed_kmh` pasan a aceptar `null` («no medido»). No cambia nada más.
  - Zod, pydantic y las fixtures siguen validando. Hay una fixture extra con valores `null`.
  - `metrics.py` devuelve `null` cuando no puede medir, por ejemplo sin keypoints de cadera o tobillos, o sin balón. Devuelve 0 solo si midió y salió cero.
  - El resto de US-002 ya está en CS-002 y CS-011: el player code, los estados, los buckets privados y públicos, y el registro de etapas.
- **Tests:** unmeasured_metric_is_null_not_zero, null_fixture_validates_in_zod_and_pydantic, measured_zero_stays_zero
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_contracts.py tests/test_metrics.py && cd ../web && npx vitest run src/lib/contracts.test.ts"`
- **Next step:** fixture `session_metrics_unmeasured.json`

## CS-037 · Insignias completas con umbrales exactos

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4 · UTSports US-022
- **Depends on:** CS-036 (ya en main: CS-012)
- **Paths:** worker/usports/recap.py, worker/tests/test_recap.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - `compute_badges` es una tabla de reglas declarativa:
    - Turbo: > 25 km/h.
    - Resortes: salto > 50 cm.
    - Motor: > 3 km.
    - Gatillo: ≥ 10 tiros.
    - Incansable: > 30 min en cancha.
    - Rayo: ≥ 15 sprints.
    - Volador: ≥ 30 saltos.
  - Los umbrales son exactos en los bordes. Una métrica `null` no da insignia.
  - Cada insignia lleva su `rule` en texto («Más de 25 km/h») para que CS-041 la muestre. Claude solo redacta, no decide.
- **Tests:** awards_each_badge_at_its_threshold, does_not_award_just_below_threshold, null_metric_awards_nothing
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_recap.py"`
- **Next step:** `BADGE_RULES` en `recap.py`

## CS-038 · Resumen honesto: números que cuentan, su fuente, «Te encontramos por…» y vista sin confirmar

- **Type:** feature
- **Priority:** P1
- **Estimate:** 60 min
- **Rubric / Spec:** C3, C4 · UTSports US-049, US-025
- **Depends on:** CS-035, CS-036 (ya en main: CS-014)
- **Uses contract:** CS-039, CS-040, CS-041, CS-042
- **Paths:** web/src/components/summary/SummaryView.tsx, web/src/components/summary/AvatarHero.tsx, web/src/components/summary/data.ts, web/src/app/s/, web/tests/summary-honesty.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: dashboard · Hero: el avatar celebrando bajo el reflector con los números grandes
  - Arriba: el avatar celebrando y el título. Los números grandes cuentan hacia arriba al aparecer (estáticos con reduced motion): distancia, velocidad máxima, saltos, sprints y tiempo en cancha. Cada número tiene su fuente en un tooltip («posición proyectada en la cancha, 10 fps»).
  - Una métrica `null` se ve como «—» con «no medido».
  - Debajo del título aparece «Te encontramos por…» (`sessions.match.reason`).
  - Con `match.confirmed: false`, el vacío es honesto: «No pudimos confirmar que eras tú», sin números, con un CTA para volver a jugar. Estados de carga, error y vacío.
  - Datos: `data.ts` arma el resumen completo para el dueño y uno público para el enlace. El público nunca trae `selfie_path`, `video_path` ni URLs firmadas de los buckets privados.
  - Monta las secciones de CS-039, CS-040, CS-041 y CS-042 en ese orden. «Métricas estimadas por visión» va abajo y discreto.
  - `tests/summary.spec.ts` de CS-014 sigue en verde.
- **Tests:** numbers_count_up_to_real_values, null_metric_shows_not_measured, shows_recognition_reason, unconfirmed_player_shows_empty_state_without_numbers, public_summary_never_exposes_photo_or_original_video
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-honesty.spec.ts tests/summary.spec.ts"`
- **Next step:** fixture `?fixture=unconfirmed` en `data.ts`

## CS-039 · Sección de mapa de calor con manchas de luz y reparto por zonas

- **Type:** feature
- **Priority:** P1
- **Estimate:** 45 min
- **Rubric / Spec:** C3, C4 · UTSports US-050
- **Depends on:** None (ya en main: CS-014, CS-003)
- **Paths:** web/src/components/summary/zones/
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: dashboard · Hero: el mapa de calor sobre la cancha
  - `<HeatGlow heatmap>`: la cancha (CourtSvg) con el heatmap 14×8 como manchas de luz suaves de brillo cálido (gradientes radiales por celda, colores de los tokens), no como una tabla.
  - `<ZoneSplit zones>`: el % del tiempo en pintura, media distancia y triple. Suma 100 con el redondeo corregido.
  - CS-038 los monta. Tests unitarios sin backend.
- **Tests:** renders_glow_blobs_from_heatmap_grid, shows_zone_percentages, zone_percentages_sum_to_100
- **Verify:** `bash -c "cd web && npx vitest run src/components/summary/zones"`
- **Next step:** `zones/percent.ts` con el redondeo que suma 100

## CS-040 · Sección de intensidad: tocar una jugada salta al reel

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4 · UTSports US-051
- **Depends on:** None (ya en main: CS-014)
- **Paths:** web/src/components/summary/IntensityChart.tsx, web/src/components/summary/ReelPlayer.tsx, web/tests/summary-intensity.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: dashboard · Hero: la curva de intensidad
  - La curva de toda la sesión lleva las 3 jugadas marcadas. Tocar una marca, o activarla con el teclado, emite `seek(t)`. `ReelPlayer` salta a ese momento del reel y lo reproduce.
  - Si no hay reel, la marca muestra el dato («31.4 km/h») sin error.
- **Tests:** marks_each_highlight_on_timeline, selecting_marker_seeks_reel, marker_without_reel_shows_value
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-intensity.spec.ts"`
- **Next step:** mapa highlight → tiempo dentro del reel

## CS-041 · Sección de insignias con su regla, tip del coach y métricas secundarias

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C3, C4 · UTSports US-052
- **Depends on:** CS-037 (ya en main: CS-014)
- **Paths:** web/src/components/summary/badgeIcons.tsx, web/src/components/summary/badges/
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: dashboard · Hero: las insignias ganadas
  - Solo aparecen las insignias ganadas, cada una con su regla explicada (`rule` de CS-037).
  - Lleva el tip del coach.
  - Métricas secundarias: la velocidad media y los tiros, estos marcados como estimados («sabemos que tiraste, no si entró»).
  - CS-038 la monta.
- **Tests:** shows_only_earned_badges_with_rule, shots_are_labeled_as_estimated, shows_avg_speed_and_coach_tip
- **Verify:** `bash -c "cd web && npx vitest run src/components/summary/badges"`
- **Next step:** `badges/BadgeList.tsx`

## CS-042 · Resumen público con «Descubre USports»

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4 · UTSports US-055
- **Depends on:** None (ya en main: CS-014)
- **Paths:** web/src/components/summary/public/, web/tests/summary-public.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: dashboard · Hero: el avatar celebrando con los números
  - Quien abre el enlace sin ser el dueño ve solo las secciones públicas: avatar, números, mapa de calor, highlights e insignias. Nunca ve la foto ni el video original.
  - Al final hay un CTA «Descubre USports y juega» que lleva a `/`.
  - CS-038 decide si es el dueño y lo monta.
- **Tests:** public_view_hides_private_sections, shows_discover_usports_call_to_action
- **Verify:** `bash -c "cd web && npx playwright test tests/summary-public.spec.ts"`
- **Next step:** `public/DiscoverCta.tsx`

## CS-043 · «Leemos tu estilo»: piezas detectadas y frase antes del revelado

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C1 · UTSports US-043
- **Depends on:** None (ya en main: CS-006, CS-004)
- **Paths:** web/src/components/checkin/CheckinFlow.tsx, web/src/components/style-read/, web/tests/style-read.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: flow · Hero: la frase de estilo
  - Mientras `/api/avatar` responde, se muestra un skeleton con la forma del contenido.
  - Después se muestran las piezas detectadas (playera con tipo y número, short y franja, tenis, pelo, accesorios) y la `signature` durante ~1.5 s antes de `<AvatarReveal>`.
  - Foto no válida (422): «Aléjate un poco, queremos verte de cuerpo entero» y un botón para volver a tomarla.
  - `tests/checkin.spec.ts` sigue en verde.
- **Tests:** shows_detected_pieces_and_style_phrase, half_body_photo_offers_retake
- **Verify:** `bash -c "cd web && npx playwright test tests/style-read.spec.ts tests/checkin.spec.ts"`
- **Next step:** `style-read/StyleRead.tsx` con la fixture de `avatar_spec`

## CS-044 · «Estás en cancha» y aviso de resumen listo

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C1 · UTSports US-047
- **Depends on:** None (ya en main: CS-006)
- **Uses contract:** CS-045
- **Paths:** web/src/components/checkin/OnCourt.tsx, web/src/components/ready-notify/, web/tests/oncourt.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: detail · Hero: el avatar con el estado
  - «Estás en cancha» con el avatar y el código: «Guarda el teléfono y juega normal».
  - El estado cambia solo, por Realtime con polling de respaldo y backoff: en cancha → procesando (con `StoryProgress` de CS-045) → listo.
  - Cuando está listo:
    - una notificación si hay permiso (se pide con un toque, nunca al cargar);
    - vibración;
    - el título de la pestaña cambia a «Tu resumen está listo»;
    - lleva al resumen.
- **Tests:** status_changes_without_user_action, notifies_when_summary_is_ready, never_asks_notification_permission_on_load
- **Verify:** `bash -c "cd web && npx playwright test tests/oncourt.spec.ts tests/checkin.spec.ts"`
- **Next step:** `ready-notify/notifyReady.ts`

## CS-045 · Mientras procesamos: anillo con etapas contadas como historia

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C2, C4 · UTSports US-048
- **Depends on:** None (ya en main: CS-003, CS-011)
- **Paths:** web/src/components/progress/
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: flow · Hero: el anillo de progreso
  - `<StoryProgress stage progress status error>`: el anillo muestra la etapa en texto de historia («Buscándote en la cancha…», «Midiendo tu velocidad…», «Armando tus mejores jugadas…», «Escribiendo tu resumen…»). Nunca retrocede aunque llegue un valor menor.
  - Si hay un error, dice qué pasó y ofrece «Reintentar» (vuelve a llamar a `POST /sessions/{id}/process`). Si falló una etapa secundaria, dice «Tus números están listos; el video no se pudo armar» y enlaza al resumen.
  - Lo usan CS-044 y CS-013.
- **Tests:** ring_never_goes_backwards, error_shows_retry, secondary_failure_still_links_summary
- **Verify:** `bash -c "cd web && npx vitest run src/components/progress"`
- **Next step:** `progress/useMonotonicProgress.ts`

## CS-046 · Recorrido de un minuto y accesibilidad

- **Type:** integration
- **Priority:** P1
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C5 · UTSports US-061
- **Depends on:** CS-013, CS-029 (ya en main: CS-006, CS-014)
- **Paths:** web/tests/journey.spec.ts, web/tests/a11y.spec.ts
- **Freeze-Allowed:** yes
- **Acceptance:**
  - `journey.spec.ts` a 390×844 y 1280×720, con cámara falsa y `/api/avatar` mockeado:
    - QR → código → foto (de galería) → estilo → revelado → «Estás en cancha» en < 60 s;
    - la demo con «Usar ejemplo» hasta el resumen;
    - a 1024×768, después del revelado la pantalla de la cancha muestra la vista previa del avatar (CS-029) y regresa al QR.
  - El camino de la foto en la tablet lo prueba CS-054, porque depende de CS-051 a CS-053.
  - `a11y.spec.ts` con `@axe-core/playwright` (la dependencia la agrega el orquestador):
    - ninguna violación `serious|critical` en `/c/demo-court`, `/demo`, `/s/[id]?fixture=1` y `/court/demo-court/qr`;
    - se puede navegar con el teclado, con foco visible;
    - con reduced motion no hay animaciones;
    - cada pantalla del camino tiene sus estados de carga, error con reintento y vacío.
- **Tests:** qr_to_on_court_under_one_minute, example_demo_reaches_summary, tablet_shows_avatar_preview_after_reveal, demo_path_has_no_serious_axe_violations, reduced_motion_disables_animations
- **Verify:** `bash -c "cd web && npx playwright test tests/journey.spec.ts tests/a11y.spec.ts"`
- **Next step:** fixture de Playwright con cámara falsa y Supabase mockeado

## CS-047 · Pruebas de privacidad: tu imagen es tuya

- **Type:** integration
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C5 · UTSports US-062
- **Depends on:** CS-028, CS-038
- **Paths:** web/tests/privacy.spec.ts, worker/tests/test_privacy.py, supabase/tests/privacy.sql
- **Freeze-Allowed:** yes
- **Acceptance:**
  - Se recorren todas las rutas de `web/src/app/api/` y todas las páginas públicas:
    - la foto y el video original nunca son accesibles sin ser el dueño;
    - lo público solo trae el resumen, el avatar, los highlights y la tarjeta;
    - ningún resumen trae datos de otro jugador.
  - `supabase/tests/privacy.sql` contiene asserts SQL sobre RLS y buckets: `selfies` y `videos` son privados, y `court_events` no expone columnas privadas.
  - Las garantías de la tablet (solo sube para el jugador en turno y no lee fotos) las prueba CS-051.
  - `test_privacy.py`: el worker sube a buckets públicos solo lo compartible, y el modo vivo no escribe video.
- **Tests:** private_media_is_never_public, public_endpoints_expose_only_shareable_assets, a_summary_never_contains_another_players_data
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_privacy.py && cd ../web && npx playwright test tests/privacy.spec.ts"`
- **Next step:** listar las rutas de `web/src/app/api/` y clasificarlas en públicas y privadas

## CS-048 · Conexión a la cámara fija: estado, miniatura, grabación por tramos e ingreso común

- **Type:** feature
- **Priority:** P1
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C5 · UTSports US-035
- **Depends on:** CS-027
- **Paths:** worker/usports/camera_status.py, worker/usports/segments.py, worker/tests/test_camera.py, supabase/migrations/0006_court_camera.sql
- **Freeze-Allowed:** no
- **Acceptance:**
  - Cada cancha tiene configurada su fuente: RTSP/HTTP o índice USB, que va en `worker/.env` y nunca en el repo. La reconexión ya la hace `live_source` (CS-027).
  - `camera_status.py`:
    - escribe un latido cada 5 s en `courts.camera_status` (`{connected, fps, latency_ms, last_frame_at, error}` con un mensaje humano; migración 0006);
    - cada 30 s sube una miniatura JPEG al bucket privado `worker`;
    - las credenciales de la cámara nunca salen en el estado ni en los logs.
  - `segments.py`: un ingreso único de tramos ordenados por tiempo (`add_segment(court_id, t0, frames|bytes)`). Lo usan la cámara fija y la estación de respaldo (CS-055).
  - Grabación continua por tramos: solo con `--record-segments` (apagada por defecto, ver la decisión 3). Los tramos van al bucket privado `videos` y se borran después de procesarse.
  - El orquestador lo registra en `court_live.py` (CS-027).
- **Tests:** records_ordered_segments_from_camera_source, camera_status_reports_human_error, camera_credentials_never_leave_config, segments_off_by_default_never_write_video
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_camera.py"`
- **Next step:** fuente falsa que lee un MP4 como si fuera un stream

## CS-049 · Cancha en uso real: «En cancha» → «Procesando» → «Listo» sin tocar nada

- **Type:** feature
- **Priority:** P1 (P0 solo si se decide el circuito completo en vivo en el stand; ver la decisión 2)
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C3 · UTSports US-036
- **Depends on:** CS-027, CS-022, CS-048 (ya en main: CS-011)
- **Paths:** worker/usports/presence.py, worker/tests/test_presence.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - `presence.py` consume las ventanas del worker en vivo (CS-027) y el roster (CS-022). Ubica a los jugadores con sesión abierta en esa cancha por su foto y su ropa.
  - Cuando un jugador sale del polígono más de 8 s (la regla de CS-009), cierra su tramo y corre el pipeline de CS-011 solo con ese tramo. Usa los tramos de CS-048 si están activos; si no, solo los tracks, y el resumen llega sin reel y degrada como en CS-011.
  - `sessions.status` cambia solo: `checked_in → recording → processing → ready`.
  - Con varios jugadores a la vez, ningún tramo mezcla datos de otro. Si se pierde a alguien menos de 8 s, la sesión sigue abierta.
  - El orquestador lo registra en `court_live.py`.
- **Tests:** player_leaving_court_triggers_processing, other_players_sessions_are_not_mixed, brief_absence_keeps_session_open
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_presence.py"`
- **Next step:** `presence.PresenceTracker.on_window(chunk, roster)`

## CS-050 · Ajustes de la cancha: encuadre, esquinas y tablet

- **Type:** feature
- **Priority:** P1
- **Estimate:** 45 min
- **Rubric / Spec:** C2, C5 · UTSports US-069
- **Depends on:** CS-048 (ya en main: CS-003)
- **Uses contract:** CS-013, CS-051
- **Paths:** web/src/app/court/[courtId]/setup/, web/src/components/court-setup/, web/src/app/api/court/[courtId]/calibration/, web/tests/court-setup.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: map + panel · Hero: la miniatura de la cámara con el polígono
  - `/court/[courtId]/setup` es para el organizador (rol admin o `WORKER_TOKEN` del lado del servidor). Muestra:
    - el estado de la cámara fija: conectada, fps, y un error humano con qué hacer;
    - la miniatura con URL firmada;
    - el editor de 4 esquinas sobre ella.
  - `PUT /api/court/[courtId]/calibration` guarda `courts.calibration`, y el polígono queda visible.
  - Emparejar la tablet: genera el código de un solo uso (CS-051) y muestra si la tablet está en línea. Tiene enlaces a la tablet (`/court/[courtId]/tablet`) y a la estación de respaldo (`/court/[courtId]/camera`).
  - Estados de carga, sin cámara y error.
- **Tests:** shows_camera_status_with_human_error, saves_corners_from_editor, shows_pairing_code_and_tablet_status, setup_requires_organizer
- **Verify:** `bash -c "cd web && npx playwright test tests/court-setup.spec.ts"`
- **Next step:** leer el mock de `courts.camera_status`

## CS-051 · Turnos de foto en la tablet y emparejamiento de la tablet con su cancha

- **Type:** feature
- **Priority:** P2
- **Estimate:** 60 min
- **Rubric / Spec:** C1, C5 · UTSports US-071
- **Depends on:** CS-028 (ya en main: CS-006)
- **Paths:** web/src/app/api/kiosk/, web/src/lib/kiosk/, supabase/migrations/0007_photo_turns.sql
- **Freeze-Allowed:** no
- **Acceptance:**
  - Emparejamiento: el organizador genera un código de un solo uso desde ajustes. La tablet lo canjea (`POST /api/kiosk/pair`) y recibe un token de dispositivo atado a esa cancha. `GET /api/kiosk/[courtId]/status` dice si hay una tablet en línea, según su latido.
  - `0007_photo_turns.sql` crea la tabla `photo_turns`, una fila por cancha. Cada turno vence a los 2 min y se puede cancelar. También hace `create or replace` de `court_events` (CS-028) para emitir `photo_requested` y `photo_taken` con código y alias.
  - `POST /api/kiosk/turn` (el jugador pide turno) y `POST /api/kiosk/[courtId]/photo` (con el token de la tablet). La segunda solo acepta la foto del jugador en turno, la sube a `selfies` (privado) como el celular y avanza su estado.
  - La tablet nunca puede leer fotos guardadas ni subir para un jugador sin turno.
- **Tests:** tablet_pairs_once_with_single_use_code, tablet_uploads_only_for_player_in_turn, expired_turn_is_rejected, tablet_cannot_read_stored_photos
- **Verify:** `bash -c "cd web && npx vitest run src/lib/kiosk src/app/api/kiosk"`
- **Next step:** `web/src/lib/kiosk/turns.ts` con un reloj falso

## CS-052 · Módulo tablet de la cancha: app instalable con el QR

- **Type:** feature
- **Priority:** P2
- **Estimate:** 45 min
- **Rubric / Spec:** C1 · UTSports US-040
- **Depends on:** CS-051, CS-029
- **Paths:** web/src/app/court/[courtId]/tablet/, web/public/tablet.webmanifest, web/tests/tablet.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: detail · Hero: el QR bajo el reflector
  - `/court/[courtId]/tablet` es instalable: manifest propio en modo standalone. Va a pantalla completa, usa Wake Lock y se reconecta sola si se cae la red.
  - Se empareja con el código de un solo uso (CS-051) y manda latido.
  - En reposo muestra un QR grande hacia `/c/[courtId]`, legible de lejos, con una animación sutil (ninguna con reduced motion). Monta `<ArrivalsQueue>` (CS-029) y la captura de CS-053.
- **Tests:** qr_points_to_join_url_of_court, keeps_screen_awake_and_reconnects, no_animation_with_reduced_motion
- **Verify:** `bash -c "cd web && npx playwright test tests/tablet.spec.ts"`
- **Next step:** página con el QR y `navigator.wakeLock`

## CS-053 · La tablet te toma la foto de cuerpo entero

- **Type:** feature
- **Priority:** P2
- **Estimate:** 45 min
- **Rubric / Spec:** C1 · UTSports US-070
- **Depends on:** CS-051 (ya en main: CS-006)
- **Paths:** web/src/components/kiosk-capture/, web/src/components/checkin/CameraStep.tsx, web/tests/kiosk-capture.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: flow · Hero: la cámara de la tablet con la silueta guía
  - `CameraStep` (CS-006) se vuelve reutilizable con cualquier destino de subida, y el celular sigue igual (`tests/checkin.spec.ts` en verde).
  - Cuando llega `photo_requested`, la tablet deja el QR y entra a la sesión de fotos con la cámara frontal: «DIEGO · US-0423 · PONTE DE CUERPO ENTERO», silueta, 3-2-1 y flash. Sube la foto con el token de la tablet.
  - Muestra la foto 2 s («¿Repetir?») y luego la borra de la pantalla. No guarda nada en el dispositivo. Sigue con el siguiente de la fila o regresa al QR.
  - Si la tablet no tiene permiso de cámara, avisa en pantalla y el celular del jugador ofrece usar el suyo.
- **Tests:** starts_capture_when_player_turn_arrives, uploads_with_tablet_token, clears_photo_from_screen_after_upload, camera_denied_tells_player_to_use_phone
- **Verify:** `bash -c "cd web && npx playwright test tests/kiosk-capture.spec.ts tests/checkin.spec.ts"`
- **Next step:** extraer `useCaptureSession(uploadTarget)` de `CameraStep`

## CS-054 · ¿Dónde te tomas la foto? Tablet de la cancha o tu celular

- **Type:** feature
- **Priority:** P2
- **Estimate:** 45 min
- **Rubric / Spec:** C1 · UTSports US-072
- **Depends on:** CS-051, CS-053
- **Paths:** web/src/components/photo-choice/, web/tests/photo-choice.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: flow · Hero: las dos opciones de foto
  - `<PhotoChoice>`: después del código pregunta «¿Dónde te tomas la foto?» con dos opciones grandes, «En la tablet de la cancha» y «Con mi celular». La de la tablet aparece primero solo si hay una tablet emparejada y en línea; si no, se va directo al celular.
  - Opción tablet: pide el turno y muestra «Ponte frente a la tablet · eres el siguiente» o «Hay 1 persona antes que tú». Avanza solo a «Leemos tu estilo» cuando la tablet sube la foto.
  - Siempre se puede cambiar a «Mejor con mi celular». Si el turno vence, ofrece pedirlo otra vez o usar el celular. Nunca deja al jugador atorado.
  - El orquestador lo monta en `CheckinFlow` (CS-043).
- **Tests:** offers_tablet_and_phone_options, hides_tablet_option_when_no_tablet_online, advances_when_tablet_uploads_photo, can_switch_to_phone_while_waiting, photo_taken_on_tablet_advances_phone
- **Verify:** `bash -c "cd web && npx playwright test tests/photo-choice.spec.ts"`
- **Next step:** máquina de estados del turno con un mock

## CS-055 · Estación de respaldo: un celular o laptop como cámara fija

- **Type:** feature
- **Priority:** P2
- **Estimate:** 45 min
- **Rubric / Spec:** C2, C5 · UTSports US-037
- **Depends on:** CS-048 (ya en main: CS-003)
- **Paths:** web/src/app/court/[courtId]/camera/, web/src/components/station/, web/tests/station.spec.ts, worker/usports/station_source.py, worker/tests/test_station_source.py
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: flow · Hero: la vista de cámara con el polígono de la cancha
  - `/court/[courtId]/camera`: getUserMedia + MediaRecorder en tramos de 2 s que se suben directo a Supabase Storage (URL firmada, bucket privado). Después de perder la red, reanuda sin perder el orden.
  - Si la cancha no existe, la subida se rechaza.
  - `station_source.py` mete esos tramos al mismo ingreso que la cámara fija (`segments.add_segment`, CS-048) y los expone como fuente de frames compatible con `live_source` (`--source station:<courtId>`). Borra cada tramo después de leerlo.
  - La pantalla muestra el estado de subida y de latencia, y avisa que el video no se guarda.
- **Tests:** stores_uploaded_segments_in_order, rejects_segment_for_unknown_court, station_resumes_upload_after_network_error, station_source_deletes_read_segments
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_station_source.py && cd ../web && npx playwright test tests/station.spec.ts"`
- **Next step:** `station_source.frames(court_id, storage)` con tramos falsos

## CS-056 · Landing: USports en 5 segundos

- **Type:** feature
- **Priority:** P2
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C4 · UTSports US-060
- **Depends on:** CS-024 (ya en main: CS-014, CS-005)
- **Paths:** web/src/app/page.tsx, web/src/components/landing/, web/tests/landing.spec.ts
- **Freeze-Allowed:** no
- **Acceptance:**
  - Recipe: landing-story · Hero: el avatar bajo el reflector con números
  - Contenido:
    - la idea en una frase;
    - los 3 wows como pantallas reales del producto: el revelado, la cancha virtual y el resumen;
    - los 3 pasos: escanea, juega, comparte;
    - «Juegas como siempre».
  - Botones «Probar la demo» (`/demo`) y «Usar ejemplo».
  - Usa solo colores de los tokens y no deja errores de consola. Capturas a 1280×720 y 390×844 en `docs/shots/CS-056/`. `tests/kit.spec.ts` y `tests/deploy.spec.ts` siguen en verde.
- **Tests:** landing_shows_three_wows_and_three_steps, landing_ctas_point_to_demo, landing_loads_without_console_errors
- **Verify:** `bash -c "cd web && npx playwright test tests/landing.spec.ts tests/kit.spec.ts"`
- **Next step:** `web/src/components/landing/WowStrip.tsx`
