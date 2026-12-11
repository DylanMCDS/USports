# PLAN · USports · tickets por olas

Orquestador: Claude Opus 5.5 (planea, reparte olas, hace merge). Builders: Sonnet 5.5, uno por ticket en su propio worktree.
Revisor: un agente separado que nunca es el autor; corre `Verify` sobre el commit exacto y aprueba o rechaza con notas `archivo:línea`.

Producto: el jugador escanea un QR en la cancha, recibe un ID, se toma una foto y obtiene un avatar 3D con su ropa.
Una cámara (o un video subido en modo demo) lo trackea, se sacan sus métricas, y al salir recibe un resumen tipo
Strava con un highlight protagonizado por su avatar. Stack: `web/` Next.js 15 (App Router, TS, Tailwind, R3F),
`worker/` Python 3.12 (uv, FastAPI, ultralytics YOLO + ByteTrack + pose, ffmpeg), Supabase (Postgres, Auth anónima,
Storage, Realtime), Claude API `claude-opus-5-5` (visión + structured outputs, fallbacks `"default"`).
Prioridad absoluta: experiencia de usuario y efecto wow (`web/DESIGN.md`). Textos de la UI en español.

**Cancha virtual en la TV (CS-020 a CS-027).** Junto a la cancha hay una TV con una réplica 3D de la cancha. Cada
jugador real aparece como un avatar que se mueve como él: misma posición en la cancha, misma dirección y una pose
aproximada a partir de sus keypoints. El balón también aparece. Encima, un marcador tipo transmisión muestra datos en
vivo: la velocidad de cada jugador, quién va más rápido, la distancia recorrida y quién tiene el balón. Los jugadores que
hicieron check-in con el QR salen con su avatar y su player code. Los demás aparecen como «invitados», con un avatar
generado a partir de los colores de su ropa. Hay dos modos. La **repetición** reproduce la última sesión procesada en
bucle, funciona desde el primer día y sirve para la demo. El modo **casi en vivo** usa una cámara fija de la cancha y un
worker local con latencia menor a 5 s; corre en la Mac o en una PC junto a la cancha, porque Vercel no sostiene
procesos de streaming. Todo dato de la TV es una estimación por visión, y la pantalla lo dice.

Reglas comunes a todas las tareas:
- Claude: SDK oficial (`@anthropic-ai/sdk` en web, `anthropic` en worker), modelo `claude-opus-5-5`, sin `temperature`,
  sin `budget_tokens`, sin prefill; `output_config.format` con JSON Schema para salidas estructuradas; beta
  `server-side-fallback-2026-07-01` con `fallbacks: "default"`; revisar `stop_reason == "refusal"`. Los tests
  nunca llaman a la red: inyectan un cliente falso.
- Supabase: claves solo en `web/.env.local` y `worker/.env` (ignorados). La service role key solo en el servidor.
- Toda vista de datos tiene estados de carga, vacío y error. Toda llamada externa tiene timeout.
- La web se despliega en Vercel: las fotos y videos se suben del navegador directo a Supabase Storage (URL firmada), nunca a través de una ruta de Next (límite de 4.5 MB por request). Las rutas que llaman a Claude declaran `export const maxDuration = 60`. Nada depende del disco local en la web.
- Contratos en `contracts/*.schema.json` son la fuente de verdad (CS-002); nadie más los edita.

## Olas

| Ola | Tickets (en paralelo) | Desbloquea |
|---|---|---|
| 1 | CS-001 | todo |
| 2 | CS-002 · CS-003 | contratos y UI kit |
| 3 | CS-004 · CS-005 · CS-007 · CS-009 · CS-011 · CS-012 · CS-014 · CS-015 · CS-018 | núcleo + web en Vercel |
| 4 | CS-006 · CS-008 · CS-010 · CS-013 · CS-019 | flujos completos + worker en Vercel |
| 4.1 | CS-020 | contrato de la escena de cancha (TV) |
| 4.2 | CS-021 · CS-022 · CS-023 · CS-025 | escena en el worker, avatares invitados, avatar guiado por pose, marcador |
| 4.3 | CS-024 · CS-027 | cancha virtual 3D + worker casi en vivo |
| 4.4 | CS-026 | pantalla TV junto a la cancha |
| 5 | CS-016 | demo real (incluye la TV en modo repetición) |
| 6 | CS-017 | video |

Cada ticket: tests primero (fallan por aserción) → implementación → `Verify` en verde → commit en su rama → revisión → merge a `main` por el orquestador. Nadie edita archivos fuera de sus `Paths`; los lockfiles solo los toca CS-001 (si un ticket necesita otra dependencia, lo dice en su reporte y el orquestador la agrega).

## CS-001 · Monorepo arrancable: web Next.js + worker FastAPI + smoke

- **Type:** setup
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C5
- **Depends on:** None
- **Paths:** web/package.json, web/package-lock.json, web/tsconfig.json, web/next.config.ts, web/postcss.config.mjs, web/eslint.config.mjs, web/vitest.config.ts, web/playwright.config.ts, web/.env.example, web/src/app/layout.tsx, web/src/app/page.tsx, web/src/app/globals.css, web/src/app/api/health/, web/tests/health.spec.ts, web/src/lib/env.ts, worker/pyproject.toml, worker/uv.lock, worker/.env.example, worker/usports/__init__.py, worker/usports/api.py, worker/usports/settings.py, worker/tests/test_health.py, worker/tests/conftest.py, scripts/smoke.sh, Makefile, README.md
- **Acceptance:**
  - Recipe: detail · Hero: placeholder de la landing (la reemplaza CS-003)
  - `web/`: Next.js 15 App Router + TypeScript estricto + Tailwind 4 + Vitest + Playwright. Dependencias ya instaladas para todo el plan (una sola vez, nadie más toca el lockfile): `@supabase/supabase-js`, `@supabase/ssr`, `@anthropic-ai/sdk`, `three`, `@react-three/fiber`, `@react-three/drei`, `framer-motion`, `qrcode`, `zod`, `satori`, `@resvg/resvg-js`, `clsx`.
  - `GET /api/health` responde `{"ok":true,"service":"web"}`.
  - `worker/`: paquete `usports` con uv; deps: `fastapi`, `uvicorn[standard]`, `pydantic>=2`, `pydantic-settings`, `anthropic`, `supabase`, `ultralytics`, `opencv-python-headless`, `numpy`, `scipy`, `httpx`; dev: `pytest`, `pytest-asyncio`. `GET /health` responde `{"ok":true,"service":"worker"}`.
  - `web/src/lib/env.ts` y `worker/usports/settings.py` leen las variables documentadas en los `.env.example` (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, WORKER_URL) y fallan con un mensaje claro si falta una requerida en el momento de usarla, no al importar.
  - `Makefile`: `make dev` (web :3000 + worker :8000), `make test`, `make setup`.
  - `scripts/smoke.sh` corre el health de ambos lados y sale 0.
- **Tests:** health_route_returns_ok, worker_health_returns_ok
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_health.py && cd ../web && npx vitest run --passWithNoTests && npx playwright test tests/health.spec.ts"`
- **Next step:** `npx create-next-app@latest web --ts --tailwind --app --src-dir --eslint --use-npm --no-turbopack --yes`

## CS-002 · Contratos de datos + esquema Supabase (tablas, RLS, storage, realtime)

- **Type:** contract
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C3, C4
- **Depends on:** CS-001
- **Paths:** contracts/, supabase/, web/src/lib/contracts/, web/src/lib/supabase/, worker/usports/contracts.py, worker/usports/storage.py, worker/tests/test_contracts.py, worker/tests/fixtures/, web/src/lib/contracts.test.ts
- **Acceptance:**
  - `contracts/avatar_spec.schema.json`: skin_tone (hex), hair {style: short|buzz|curly|long|braids|bald|ponytail, color hex}, top {type: jersey|tshirt|tank|hoodie|longsleeve, primary hex, secondary hex, number?, text?}, bottom {type: shorts|pants|joggers, color hex, stripe? hex}, shoes {primary hex, accent hex}, accessories[] (headband|wristband|arm_sleeve|knee_sleeve|cap|glasses|chain), build (slim|athletic|broad), signature (frase corta en español), confidence 0-1. `additionalProperties:false`, todos `required`.
  - `contracts/tracks.schema.json`: fps, width, height, frames[] {t, players[] {track_id, bbox [x,y,w,h] normalizado 0-1, conf, keypoints? [[x,y,c]...] COCO-17}}, ball[] {t, bbox}, target_track_ids[].
  - `contracts/session_metrics.schema.json`: duration_s, on_court_s, distance_m, top_speed_kmh, avg_speed_kmh, sprints, jumps, max_jump_cm, shots_estimated, intensity_series [{t, speed_kmh}] (1 Hz), heatmap {cols:14, rows:8, values[] 0-1}, zones {paint, midrange, three}, estimated: true, method_notes.
  - `contracts/highlight.schema.json` y `contracts/recap.schema.json` (title, headline, bullets[3], badges[{id,label,emoji_free_icon}], coach_tip).
  - Tipos generados: `web/src/lib/contracts/*.ts` (zod) y `worker/usports/contracts.py` (pydantic) con fixtures válidas en `worker/tests/fixtures/` (avatar_spec.json, tracks_small.json, session_metrics.json, recap.json) que ambos lados validan.
  - `supabase/migrations/0001_init.sql`: players (id = auth.uid, player_code único tipo `US-7F3K`, display_name, avatar_spec jsonb, selfie_path, avatar_png_path), courts (id text, name, calibration jsonb con 4 esquinas), sessions (id, player_id, court_id, status enum checked_in|recording|processing|ready|failed, stage, progress 0-100, video_path, tracks_path, metrics jsonb, recap jsonb, error, started_at, ended_at), highlights (id, session_id, kind sprint|jump|shot|hustle, start_s, end_s, clip_path, reel_path, caption, score). RLS: cada jugador lee/escribe lo suyo; lectura pública de una sesión `ready` por id (para compartir). Realtime habilitado en sessions. Buckets: selfies y videos privados; avatars, highlights y share públicos. Seed: cancha `demo-court`.
  - `supabase/README.md` explica aplicar la migración con el SQL editor o `supabase db push`, y activar Anonymous sign-ins.
  - `web/src/lib/supabase/{client,server,admin}.ts` y `worker/usports/storage.py` (subir/bajar archivos, actualizar progreso de sesión) con una interfaz inyectable para tests.
- **Tests:** fixtures_validate_against_json_schemas, pydantic_models_match_schemas, zod_parses_shared_fixtures, storage_progress_update_calls_sessions_table
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_contracts.py && cd ../web && npx vitest run src/lib/contracts.test.ts"`
- **Next step:** escribir `contracts/avatar_spec.schema.json`

## CS-003 · Design lock: tokens, tipografía, motion y UI kit

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C1, C4 · `web/DESIGN.md`
- **Depends on:** CS-001
- **Paths:** web/DESIGN.md, web/src/components/ui/, web/src/app/globals.css, web/src/app/layout.tsx, web/src/app/page.tsx, web/src/app/kit/, web/tests/kit.spec.ts, web/public/fonts/, web/public/brand/
- **Acceptance:**
  - Recipe: landing-story · Hero: el revelado del avatar (placeholder hasta CS-005)
  - Implementa `web/DESIGN.md` al pie de la letra: tokens CSS, fuentes locales, escala, radios, motion (respeta `prefers-reduced-motion`).
  - UI kit en `web/src/components/ui/`: Button (primary/ghost, loading), StatTile (número tabular grande + unidad + delta), Sheet (mobile bottom sheet), ProgressRing, StepHeader, Toast, Badge, Skeleton, AppShell mobile-first, CourtSvg (media cancha FIBA dibujada en SVG, reutilizable para heatmap y zonas).
  - `/kit` muestra cada componente en sus estados; `/` es una landing corta con el hero (avatar placeholder + CTA "Probar demo" → `/demo`).
  - Capturas a 390 px y 1440 px en `docs/shots/CS-003/`; solo colores de los tokens.
- **Tests:** kit_page_renders_every_component, reduced_motion_disables_animations
- **Verify:** `bash -c "cd web && npx playwright test tests/kit.spec.ts"`
- **Next step:** leer `web/DESIGN.md` y crear los tokens en `globals.css`

## CS-004 · Claude visión: foto del jugador → AvatarSpec

- **Type:** feature
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C1
- **Depends on:** CS-002
- **Paths:** web/src/app/api/avatar/, web/src/lib/claude/, web/src/lib/claude.test.ts, web/src/app/api/avatar/route.test.ts
- **Acceptance:**
  - Recipe: detail · Hero: sin UI propia (API); los errores se muestran en CS-006/CS-013
  - `POST /api/avatar` (multipart `photo` o `{selfie_path}`) → llama a Claude `claude-opus-5-5` con la imagen y `output_config.format` = `contracts/avatar_spec.schema.json`, `effort: "medium"`, fallbacks `"default"`; valida con zod y responde `{avatar_spec}`.
  - Prompt de sistema afinado para describir SOLO ropa, colores reales (hex muestreados con criterio), pelo, complexión aproximada y accesorios; nunca rasgos sensibles ni identidad. Signature: frase de estilo divertida en español ("Rojo de pies a cabeza, modo Bulls").
  - Si la foto no tiene una persona de cuerpo entero: 422 con mensaje amable para volver a tomarla. Refusal o error de API: 502 con `retryable`.
  - Timeout 45 s. Imagen redimensionada a ≤1568 px en el servidor antes de enviarla.
  - `web/src/lib/claude/` exporta un cliente inyectable reutilizable (lo usa CS-012 como referencia de estilo).
- **Tests:** returns_avatar_spec_for_full_body_photo, rejects_photo_without_person_with_422, handles_refusal_as_retryable_502, sends_json_schema_output_config
- **Verify:** `bash -c "cd web && npx vitest run src/lib/claude.test.ts src/app/api/avatar/route.test.ts"`
- **Next step:** `web/src/lib/claude/client.ts` con la fábrica de cliente inyectable

## CS-005 · Avatar 3D: render R3F desde AvatarSpec + revelado + snapshot PNG

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C1, C4
- **Depends on:** CS-002
- **Uses contract:** CS-003
- **Paths:** web/src/components/avatar/, web/src/app/avatar-lab/, web/tests/avatar.spec.ts, web/src/components/avatar/avatar.test.ts
- **Acceptance:**
  - Recipe: detail · Hero: el avatar 3D en el spotlight
  - `<Avatar3D spec pose="idle|dribble|celebrate" />`: personaje estilizado (low-poly/toon, proporciones de jugador) construido con primitivas de three; aplica todos los campos del spec: color de piel, pelo (estilos), playera con número/texto como textura canvas, short/pants con franja, tenis con acento, accesorios, complexión.
  - Animaciones: idle con respiración, dribble con balón, celebrate; transición suave entre poses.
  - `<AvatarReveal spec />`: secuencia wow de ~3 s (silueta → escaneo de luz → color por prendas → pose final + nombre + player code), salteable, versión estática con reduced motion.
  - `toPng(spec, {size, pose, transparent})` genera un PNG para compartir y para el worker (CS-010).
  - `/avatar-lab` permite probar los 5 specs de ejemplo de `worker/tests/fixtures/` y uno aleatorio.
  - 60 fps en M-series; sin warnings en consola. Capturas en `docs/shots/CS-005/`.
- **Tests:** maps_every_spec_field_to_material_or_mesh, avatar_lab_renders_canvas_without_console_errors, png_export_returns_non_empty_image
- **Verify:** `bash -c "cd web && npx vitest run src/components/avatar/avatar.test.ts && npx playwright test tests/avatar.spec.ts"`
- **Next step:** `web/src/components/avatar/buildCharacter.ts` (spec → árbol de meshes)

## CS-006 · Check-in por QR: ID de jugador, cámara, foto y revelado del avatar

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C1
- **Depends on:** CS-003, CS-004, CS-005
- **Paths:** web/src/app/c/, web/src/app/court/[courtId]/qr/, web/src/app/api/checkin/, web/src/components/checkin/, web/tests/checkin.spec.ts
- **Acceptance:**
  - Recipe: flow · Hero: el marco de cámara con la silueta y luego el revelado del avatar
  - `/court/[courtId]/qr`: pantalla para tablet/TV con QR grande hacia `/c/[courtId]` y animación sutil.
  - `/c/[courtId]`: sesión anónima de Supabase → crea o reusa `players` con `player_code` → paso cámara (getUserMedia trasera/frontal, guía de silueta de cuerpo entero, cuenta 3-2-1, flash) con fallback a subir archivo → sube a `selfies` → `/api/avatar` → `<AvatarReveal>` → guarda `avatar_spec` y PNG en `avatars` → crea `sessions` status `checked_in` → pantalla "Estás en cancha" con estado en vivo (Realtime) que cambia a "Procesando" y lleva al resumen cuando está `ready`.
  - Cada paso tiene carga, error y reintento; permisos de cámara denegados explican cómo seguir.
  - Playwright con cámara falsa (`--use-fake-device-for-media-stream`) y `/api/avatar` mockeado recorre el flujo completo. Capturas 390 px.
- **Tests:** checkin_creates_player_code, camera_denied_falls_back_to_upload, full_checkin_flow_reaches_on_court_screen
- **Verify:** `bash -c "cd web && npx playwright test tests/checkin.spec.ts"`
- **Next step:** `web/src/app/c/[courtId]/page.tsx` con la máquina de pasos

## CS-007 · Worker: detección + tracking + pose de jugadores y balón

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C2
- **Depends on:** CS-002
- **Paths:** worker/usports/tracking.py, worker/usports/video_io.py, worker/tests/test_tracking.py, worker/tests/assets/, worker/scripts/track_video.py
- **Acceptance:**
  - `track_video(path, stride, on_progress) -> Tracks` con ultralytics: modelo pose (`yolo11n-pose.pt`, se descarga una vez a `worker/models/`, ignorado en git) + tracker ByteTrack (`persist=True`) para personas; detección de `sports ball` (COCO 32) con el modelo de detección; device `mps` si existe, si no `cpu`.
  - Normaliza bbox y keypoints a 0-1; procesa a 10-15 fps efectivos (stride) para que un video de 60 s tarde < 90 s en M4; reporta progreso.
  - Suaviza y une tracklets cortados (misma persona, hueco < 1 s, IoU/posición/apariencia cercana) para reducir cambios de ID.
  - `worker/scripts/track_video.py VIDEO --out tracks.json --preview preview.mp4` dibuja cajas/IDs para depurar.
  - Tests con un clip sintético generado en el test (rectángulos de color moviéndose) y un modelo falso inyectado para la lógica; un test marcado `slow` corre el modelo real si existe `worker/tests/assets/sample.mp4`.
- **Tests:** normalizes_boxes_to_unit_range, stitches_tracklets_across_short_gaps, reports_progress_monotonically, ball_detections_are_separate_from_players
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_tracking.py -m 'not slow'"`
- **Next step:** `worker/usports/video_io.py` (lectura por frames con stride y metadatos)

## CS-008 · Identificar al jugador del QR entre todos los tracks

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C2
- **Depends on:** CS-007
- **Paths:** worker/usports/identify.py, worker/usports/appearance.py, worker/tests/test_identify.py
- **Acceptance:**
  - Firma de apariencia de la foto del check-in: con keypoints de pose, recorta torso y piernas, histogramas HSV + colores dominantes (k-means), y la compara con la firma por track (muestreando N frames por track) → ranking con score.
  - Fusión con el `avatar_spec` (colores de top/bottom/shoes en Lab, ΔE) como segunda señal.
  - Verificación con Claude (`claude-opus-5-5`, visión): si el margen entre el 1º y el 2º es < umbral, envía la foto + una cuadrícula etiquetada de recortes candidatos y pide `{track_id, confidence, reason}` con structured output; tests con cliente falso.
  - Re-ID a lo largo del video: re-asigna tracks nuevos que coincidan con la firma después de oclusiones → `target_track_ids[]`.
  - Devuelve también una explicación corta para la UI ("Te encontramos por la playera roja #23").
- **Tests:** picks_track_with_matching_jersey_colors, asks_claude_only_when_margin_is_small, relinks_target_after_occlusion, returns_human_readable_match_reason
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_identify.py"`
- **Next step:** `appearance.signature(image, keypoints)`

## CS-009 · Motor de métricas: distancia, velocidad, sprints, saltos, tiros y heatmap

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C3
- **Depends on:** CS-002
- **Paths:** worker/usports/metrics.py, worker/usports/court.py, worker/tests/test_metrics.py
- **Acceptance:**
  - `court.py`: homografía imagen → cancha (28 × 15 m FIBA) a partir de 4 esquinas calibradas (las de `courts.calibration` o las que marca el demo); sin calibración, estimación por perspectiva con `estimated` explícito.
  - Posición del jugador = punto medio de los tobillos (o base del bbox) proyectado; filtro de Kalman/Savitzky-Golay contra jitter; descarta saltos imposibles (> 10 m/s).
  - Métricas del contrato `session_metrics`: distancia, velocidad media/máx (km/h), sprints (> 18 km/h ≥ 1 s), saltos por la cadera vs. tobillos con altura estimada en cm usando la estatura en píxeles, tiros estimados (balón cerca de las manos → trayectoria ascendente hacia el aro), tiempo en cancha, heatmap 14×8 y zonas.
  - Fin de sesión: el target sale del polígono de la cancha > 8 s o termina el video → `ended_at`.
  - Tests con trayectorias sintéticas de resultado conocido (caminar 10 m en 10 s = 3.6 km/h ± 5 %).
- **Tests:** homography_maps_corners_to_court_meters, distance_and_speed_match_synthetic_walk, counts_sprints_above_threshold, detects_jump_from_hip_rise, heatmap_sums_to_time_on_court, session_ends_when_target_leaves_court
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_metrics.py"`
- **Next step:** `court.homography(corners_px)`

## CS-010 · Highlights: mejores momentos + reel 9:16 con el avatar

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C4
- **Depends on:** CS-009
- **Paths:** worker/usports/highlights.py, worker/usports/reel.py, worker/usports/assets/, worker/tests/test_highlights.py
- **Acceptance:**
  - Elige los 3 mejores momentos (sprint más rápido, salto más alto, tiro, o "hustle" por intensidad) sin solaparse, 4-7 s cada uno con margen previo.
  - `reel.py` con ffmpeg: recorte 9:16 que sigue al jugador (crop centrado en su bbox, suavizado), anillo/halo bajo sus pies, etiqueta con su player code, intro de 1.5 s con el PNG del avatar y nombre, tarjeta de stat por clip ("31.4 km/h"), outro con stats clave y marca. 1080×1920, H.264, < 15 MB, `+faststart`.
  - Funciona sin el PNG del avatar (placeholder) para no bloquear.
  - Tests: selección de momentos con métricas sintéticas y un reel real generado desde un video sintético de 6 s (ffprobe verifica dimensiones y duración).
- **Tests:** picks_top_three_non_overlapping_moments, reel_is_vertical_1080x1920, reel_includes_avatar_intro_when_png_present
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_highlights.py"`
- **Next step:** `highlights.select_moments(metrics, tracks)`

## CS-011 · Worker API y pipeline: job de sesión con progreso en vivo

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C3, C5
- **Depends on:** CS-002
- **Uses contract:** CS-007, CS-008, CS-009, CS-010, CS-012
- **Paths:** worker/usports/pipeline.py, worker/usports/jobs.py, worker/usports/routes.py, worker/tests/test_pipeline.py
- **Acceptance:**
  - `POST /sessions/{id}/process` (token compartido `WORKER_TOKEN`) encola el job y responde 202; un job por sesión a la vez; `GET /sessions/{id}/status`.
  - Pipeline con registro de etapas explícito: download → track (CS-007) → identify (CS-008) → metrics (CS-009) → highlights (CS-010) → recap (CS-012) → upload → `ready`. Cada etapa actualiza `sessions.stage` y `progress` (Realtime) con pesos realistas; los artefactos (`tracks.json`, reel, clips) se suben a Storage.
  - Fallo en una etapa → `failed` con un error legible y la etapa; highlights o recap pueden fallar sin tumbar la sesión (degradan).
  - Tests con etapas falsas inyectadas y storage en memoria: orden, progreso monotónico, degradación.
- **Tests:** runs_stages_in_order_and_marks_ready, progress_is_monotonic, highlight_failure_degrades_without_failing_session, rejects_requests_without_worker_token
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_pipeline.py"`
- **Next step:** `pipeline.STAGES` y `run_session(session_id, deps)`

## CS-012 · Claude recap: resumen, badges y tip del coach

- **Type:** feature
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4
- **Depends on:** CS-002
- **Paths:** worker/usports/recap.py, worker/tests/test_recap.py
- **Acceptance:**
  - `make_recap(metrics, avatar_spec, highlights) -> Recap` con `claude-opus-5-5`, structured output (`contracts/recap.schema.json`), `effort: "low"`, fallbacks `"default"`, en español, tono de app deportiva (Strava/Nike Run), solo con números del contrato (nunca inventa).
  - Badges deterministas calculados en código (p. ej. "Turbo" > 25 km/h, "Resortes" salto > 50 cm) y Claude solo los redacta.
  - Fallback local sin red: recap por plantilla si la API falla.
- **Tests:** recap_uses_only_given_numbers, badges_computed_deterministically, falls_back_to_template_on_api_error
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_recap.py"`
- **Next step:** `recap.compute_badges(metrics)`

## CS-013 · Modo demo: subir foto + video, calibrar cancha y ver el proceso en vivo

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C5, C2
- **Depends on:** CS-003, CS-004, CS-005
- **Uses contract:** CS-011
- **Paths:** web/src/app/demo/, web/src/app/api/demo/, web/src/components/demo/, web/tests/demo.spec.ts
- **Acceptance:**
  - Recipe: flow · Hero: el primer frame del video con las 4 esquinas de la cancha
  - `/demo` en 3 pasos: (1) subir foto del jugador → avatar revelado (reusa CS-004/CS-005), (2) subir video del partido (mp4/mov ≤ 500 MB, subida resumible a Supabase con barra), (3) calibrar: primer frame con 4 esquinas arrastrables de la cancha (prellenadas con una estimación) → "Analizar".
  - `/api/demo/process` crea la sesión y llama al worker; la pantalla de proceso muestra etapas con nombre humano ("Buscándote en la cancha…", "Midiendo tu velocidad…"), progreso por Realtime y, cuando existe, la vista previa del tracking; al terminar navega a `/s/[id]`.
  - Botón "Usar ejemplo" con assets de `web/public/demo/` si existen.
  - Playwright con worker y Supabase mockeados recorre los 3 pasos.
- **Tests:** demo_uploads_photo_and_reveals_avatar, demo_calibration_has_four_draggable_corners, demo_progress_navigates_to_summary_when_ready
- **Verify:** `bash -c "cd web && npx playwright test tests/demo.spec.ts"`
- **Next step:** `web/src/app/demo/page.tsx` con el stepper

## CS-014 · Resumen tipo Strava + tarjeta para compartir

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C4, C3
- **Depends on:** CS-003
- **Uses contract:** CS-002, CS-005
- **Paths:** web/src/app/s/, web/src/app/api/share/, web/src/components/summary/, web/tests/summary.spec.ts
- **Acceptance:**
  - Recipe: dashboard · Hero: el avatar celebrando + el título de la sesión
  - `/s/[id]` (público si `ready`): hero con el avatar 3D en pose celebrate + título del recap; fila de StatTiles (distancia, vel. máx, saltos, sprints, tiempo); heatmap sobre CourtSvg; gráfica de intensidad (velocidad vs. tiempo) con los highlights marcados; reel 9:16 reproducible; badges; tip del coach; aviso discreto "métricas estimadas por visión".
  - `GET /api/share/[id]?format=story|square` genera PNG (satori + resvg) 1080×1920 / 1080×1080 con avatar, stats y heatmap.
  - Compartir: Web Share API (archivo PNG + reel) con fallback a descargar y copiar enlace; metadatos OG para que el enlace se vea bien en redes.
  - Funciona con las fixtures de CS-002 en modo `?fixture=1` para desarrollar sin backend.
- **Tests:** summary_renders_stats_from_fixture, share_story_png_is_1080x1920, summary_shows_error_state_for_unknown_session
- **Verify:** `bash -c "cd web && npx playwright test tests/summary.spec.ts"`
- **Next step:** `web/src/app/s/[id]/page.tsx` con la fixture

## CS-015 · Consola de cancha en vivo: video con el jugador trackeado

- **Type:** feature
- **Priority:** P1
- **Estimate:** 45 min
- **Rubric / Spec:** C2
- **Depends on:** CS-003
- **Uses contract:** CS-002
- **Paths:** web/src/app/court/[courtId]/live/, web/src/components/tracking/, web/tests/live.spec.ts
- **Acceptance:**
  - Recipe: map + panel · Hero: el video con el halo del jugador trackeado
  - `<TrackingOverlay video tracks targetIds avatarPng />`: canvas sincronizado al `<video>` (requestVideoFrameCallback) que atenúa al resto y resalta al jugador con halo, mini avatar y velocidad en vivo; rastro de los últimos 2 s sobre un minimapa de la cancha.
  - `/court/[courtId]/live?session=ID` lo reproduce con datos reales; lo reutilizan el demo (vista previa) y el resumen.
  - Interpola entre frames de tracks a 10-15 fps para que se vea fluido a 60 fps.
- **Tests:** overlay_highlights_only_target_tracks, overlay_interpolates_between_track_frames
- **Verify:** `bash -c "cd web && npx playwright test tests/live.spec.ts"`
- **Next step:** `web/src/components/tracking/interpolate.ts`

## CS-016 · Integración de punta a punta con un video real

- **Type:** integration
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C1, C2, C3, C4, C5
- **Depends on:** CS-006, CS-008, CS-010, CS-011, CS-012, CS-013, CS-014, CS-015, CS-018, CS-019, CS-026
- **Paths:** web/tests/e2e.spec.ts, worker/tests/test_e2e.py, scripts/, web/public/demo/, docs/RUNBOOK.md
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
- **Test-First:** no (es un video grabado del producto)
- **Acceptance:**
  - Playwright graba el recorrido real sobre la URL de producción de Vercel (QR → check-in → avatar → demo con video → proceso en vivo → cancha virtual en la TV → resumen → compartir) a 1080p; ffmpeg lo edita con títulos en español, transiciones y el reel al final. 60-120 s, `docs/demo/usports-demo.mp4`.
- **Verify:** `bash -c "ffprobe -v error -show_entries format=duration -of csv=p=0 docs/demo/usports-demo.mp4"`
- **Next step:** `scripts/record-demo/record.spec.ts`

## CS-018 · Web desplegada en Vercel (preview por rama, producción en main)

- **Type:** setup
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C5
- **Depends on:** CS-002
- **Paths:** web/vercel.json, web/src/app/api/health/, web/tests/deploy.spec.ts, docs/DEPLOY.md, scripts/vercel-env.sh
- **Acceptance:**
  - Recipe: detail · Hero: sin UI propia
  - Proyecto de Vercel `usports` YA creado y conectado al repo de GitHub `DylanMCDS/USports` (Root Directory `web`, framework Next.js; hecho por el orquestador). Región `iad1` (cerca de Supabase si el proyecto está en us-east; si no, la región del proyecto de Supabase). Cada push a una rama genera un preview; `main` es producción.
  - Variables de entorno en Vercel (Production y Preview): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `WORKER_URL`, `WORKER_TOKEN`, `NEXT_PUBLIC_SITE_URL`. `scripts/vercel-env.sh` las sube desde `web/.env.local` con la CLI de Vercel sin imprimir valores.
  - `GET /api/health` incluye `commit` (`VERCEL_GIT_COMMIT_SHA` corto) y `env` (`production|preview|development`), y `checks` que dicen si cada variable requerida está presente (booleanos, nunca valores).
  - Supabase Auth: la URL de producción y `https://usports-*-martinezcastillodylan06-9713.vercel.app/**` en Redirect URLs (documentado en `docs/DEPLOY.md`).
  - `web/tests/deploy.spec.ts` corre contra `DEPLOY_URL` (si no existe, contra local): health ok, la landing carga sin errores de consola, headers de seguridad básicos (`x-content-type-options`, `referrer-policy`) puestos en `vercel.json`.
  - `docs/DEPLOY.md`: pasos exactos para el humano (conectar repo, variables, dominio) y para el agente (CLI `vercel` con `npx vercel`, `vercel pull`, `vercel deploy --prebuilt`).
- **Tests:** health_reports_commit_and_env_checks, landing_loads_without_console_errors, security_headers_present
- **Verify:** `bash -c "cd web && PW_PORT=3118 npx playwright test tests/deploy.spec.ts"`
- **Next step:** `web/vercel.json` con headers y región

## CS-019 · Worker desplegado en Vercel (contenedor) + plan B en la Mac

- **Type:** setup
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C3, C5
- **Depends on:** CS-011
- **Paths:** worker/Dockerfile.vercel, worker/.dockerignore, worker/vercel.json, worker/usports/budget.py, worker/tests/test_deploy.py, docs/DEPLOY-WORKER.md, scripts/worker-tunnel.sh
- **Acceptance:**
  - Proyecto de Vercel separado `usports-worker` (Root Directory `worker`) que corre el worker como contenedor: `worker/Dockerfile.vercel` (python:3.12-slim + ffmpeg + uv, pesos YOLO horneados en la imagen, usuario no root, escucha en `$PORT`, arranque < 10 s). Sin estado en el contenedor: todo entra y sale por Supabase Storage.
  - Plan Hobby: cada invocación dura máximo 300 s con 1 vCPU. `budget.py` mide el tiempo restante y adapta el `stride` del tracking para terminar a tiempo (objetivo: video de 90 s procesado en < 240 s en CPU); si no alcanza, procesa por tramos y guarda el avance en la sesión para continuar en la siguiente invocación (la web reintenta `POST /sessions/{id}/process` hasta `ready`). Con Pro, `maxDuration` 800.
  - Plan B para la demo: `scripts/worker-tunnel.sh` levanta el worker en la Mac (MPS, mucho más rápido) y lo expone con `cloudflared tunnel --url`; basta cambiar `WORKER_URL` en Vercel.
  - Seguridad: todas las rutas excepto `/health` exigen `Authorization: Bearer $WORKER_TOKEN`; CORS cerrado (la web llama al worker desde el servidor).
  - `docs/DEPLOY-WORKER.md`: comandos exactos (vercel project, env, deploy) y tiempos medidos por minuto de video en Vercel y en la Mac.
- **Tests:** protected_routes_require_worker_token, health_is_public, budget_raises_stride_when_time_is_short, resumes_processing_from_saved_progress
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_deploy.py"`
- **Next step:** `worker/Dockerfile.vercel`

## CS-020 · Contrato `court_scene`: la cancha virtual cuadro a cuadro

- **Type:** contract
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C2, C3
- **Depends on:** CS-002
- **Paths:** contracts/court_scene.schema.json, web/src/lib/contracts/court_scene.ts, web/src/lib/contracts/index.ts, worker/usports/contracts.py, worker/tests/fixtures/court_scene_small.json, worker/tests/test_contracts.py, web/src/lib/contracts.test.ts
- **Acceptance:**
  - Excepción explícita a la regla de contratos: este ticket solo **agrega** `court_scene` y no toca los esquemas existentes.
  - Ejes unificados (cierra el nit de CS-009): `x` a lo largo de la cancha 0-28 m y `y` a lo ancho 0-15 m, con el origen en la esquina de la línea de fondo local. Queda escrito en el esquema y en `method_notes`. `half_court: bool`, para cuando la cámara solo ve media cancha.
  - Raíz: `court_id`, `session_id | null`, `mode` (`replay|live`), `fps` (10), `duration_s`, `estimated: true`, `method_notes`.
  - `players[]`: `track_id`, `player_code | null`, `display_name | null`, `is_registered`, `avatar_spec` (el mismo esquema de CS-002, por `$ref`) y `color_confidence` 0-1.
  - `frames[]`: `t`, `players[]` {`track_id`, `x`, `y`, `heading_rad`, `speed_kmh`, `airborne_m`, `pose`} y `ball` {`x`, `y`, `z`, `holder_track_id | null`} o `null`.
  - `pose`: ángulos en radianes con las mismas claves que `Joints` de `web/src/components/avatar/poses.ts`, menos `breath` y `hop`. Así el avatar de CS-005 se puede manejar sin traducir.
  - `totals[]` por track: `distance_m`, `top_speed_kmh`, `avg_speed_kmh`, `sprints`, `touches`.
  - Live por tramos: un `court_scene_chunk` con `seq`, `t0` y `frames[]` (sin `players[]`, salvo cuando entra un jugador nuevo) para publicar por Realtime.
  - Fixture `court_scene_small.json`: 4 jugadores (1 registrado y 3 invitados), 10 s y un pase del balón entre dos de ellos. Zod y pydantic la validan.
- **Tests:** court_scene_fixture_validates_against_schema, pose_keys_match_avatar_joints, zod_and_pydantic_parse_court_scene, chunk_schema_rejects_frames_without_seq
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_contracts.py && cd ../web && npx vitest run src/lib/contracts.test.ts"`
- **Next step:** `contracts/court_scene.schema.json` con `$ref` a `avatar_spec`

## CS-021 · Worker: escena de cancha con todos los jugadores, pose 3D aproximada y balón

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C3
- **Depends on:** CS-020, CS-007, CS-009
- **Paths:** worker/usports/scene.py, worker/usports/pose_lift.py, worker/usports/ball3d.py, worker/tests/test_scene.py
- **Acceptance:**
  - `build_scene(tracks, calibration, identities) -> CourtScene`. A diferencia de las métricas, que solo miden al target, aquí entran **todos** los tracks confirmados (≥ 2 s en cancha). La posición se proyecta con `court.py` (CS-009), se suaviza y descarta los saltos imposibles. `heading_rad` sale de la velocidad, o del torso si el jugador está quieto. Se remuestrea a 10 fps.
  - `pose_lift.py`: de COCO-17 en 2D a los ángulos de `Joints`. Usa longitudes de hueso fijas (las de `DIM`/`ARM`) y estima la profundidad por el escorzo de cada hueso. Los ángulos se acotan a rangos anatómicos y se suavizan, y un keypoint con baja confianza conserva el ángulo anterior. `airborne_m` sale de la subida de la cadera, con el mismo criterio de saltos que CS-009.
  - `ball3d.py`: posición del balón en la cancha. La altura `z` se estima con un ajuste parabólico entre detecciones y con el tamaño aparente. El poseedor es el jugador cuya mano está a menos de 0.6 m durante 0.3 s o más. Si no hay detecciones durante más de 1 s, el balón es `null`.
  - `totals` con el mismo motor de CS-009 aplicado a cada track. La velocidad lleva la histéresis de las correcciones de CS-009, para que un jugador quieto marque 0 km/h.
  - Expone `stage(ctx)` para que el orquestador lo registre en el pipeline de CS-011 después de `metrics`. Sube `scene.json` al bucket `worker` y su ruta queda en `sessions`.
  - Tests con trayectorias sintéticas: 2 jugadores en líneas rectas con velocidad conocida (±5 %), un brazo levantado a 90° ±15° y un pase parabólico.
- **Tests:** projects_all_tracks_to_court_meters, speeds_per_player_match_synthetic_paths, lifts_raised_arm_to_shoulder_angle, ball_holder_switches_on_pass, still_player_reports_zero_speed
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_scene.py"`
- **Next step:** `pose_lift.lift(keypoints) -> Joints`

## CS-022 · Avatares para todos: registrados por QR e invitados por color de ropa

- **Type:** feature
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C2
- **Depends on:** CS-020, CS-008
- **Paths:** worker/usports/guest_avatar.py, worker/usports/roster.py, worker/tests/test_roster.py
- **Acceptance:**
  - `roster.build(tracks, checked_in_players, frames) -> players[]`. Todo jugador con sesión activa en esa cancha y `checked_in` se empareja con su track usando `identify.py` (CS-008). Así sale con su `avatar_spec`, su `player_code` y su nombre.
  - El resto son invitados. `guest_avatar.py` muestrea N recortes por track y saca los colores dominantes de la playera, el short y los tenis con `appearance.py`. Con eso arma un `avatar_spec` válido: el pelo es `short` en un color neutro, la complexión es `athletic` y no hay número. La firma es «Invitado», y `color_confidence` sale de la consistencia entre recortes. Es determinista y no llama a Claude.
  - Nunca se infieren rasgos sensibles ni identidad. A un invitado se le ve como «Jugador 3», nunca con un ID crudo.
  - Si dos invitados tienen colores casi iguales (ΔE < 8), uno cambia de tono un poco para que en la TV se distingan.
- **Tests:** registered_player_gets_their_avatar_spec, guest_spec_uses_dominant_shirt_color, guest_spec_validates_against_schema, similar_guests_get_distinguishable_colors
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_roster.py"`
- **Next step:** `guest_avatar.spec_from_crops(crops)`

## CS-023 · Avatar guiado por datos: pose externa en lugar de animación fija

- **Type:** feature
- **Priority:** P0
- **Estimate:** 45 min
- **Rubric / Spec:** C1, C4
- **Depends on:** CS-005, CS-020
- **Paths:** web/src/components/avatar/poses.ts, web/src/components/avatar/buildCharacter.ts, web/src/components/avatar/driven.ts, web/src/components/avatar/driven.test.ts, web/src/components/avatar/index.ts
- **Acceptance:**
  - Recipe: detail · Hero: sin pantalla propia (la usa CS-024)
  - El personaje acepta un modo `driven`: `setJoints(joints, ball?)` cada frame y mezcla con `blendJoints` para que no haya tirones. Las poses `idle|dribble|celebrate` siguen igual; las capturas de CS-005 no cambian.
  - `driven.ts`: `sampleScene(scene, trackId, t)` interpola entre frames de 10 fps (lineal en posición y slerp de ángulo en heading y joints). Cuando la pose de la escena es pobre (jugador lejos), mezcla con una marcha procedural según `speed_kmh`: caminar, trotar o correr. Si el jugador es el poseedor, superpone el dribble de `poses.ts`.
  - Rendimiento: construir 10 personajes comparte geometrías y materiales por spec. Los tests miden que no se creen más de 1 + N materiales de piel/ropa.
  - Tests unitarios puros, sin WebGL.
- **Tests:** driven_interpolates_joints_between_frames, low_confidence_pose_blends_to_gait_by_speed, holder_overlays_dribble, existing_poses_unchanged
- **Verify:** `bash -c "cd web && npx vitest run src/components/avatar/driven.test.ts src/components/avatar/avatar.test.ts"`
- **Next step:** `driven.sampleScene(scene, trackId, t)`

## CS-024 · `<VirtualCourt3D>`: la cancha virtual en R3F

- **Type:** feature
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C1, C2, C4
- **Depends on:** CS-023, CS-003
- **Uses contract:** CS-020
- **Paths:** web/src/components/court3d/, web/src/app/court-lab/, web/tests/court3d.spec.ts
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
- **Depends on:** CS-020, CS-003
- **Paths:** web/src/components/scoreboard/, web/tests/scoreboard.spec.ts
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
- **Depends on:** CS-024, CS-025, CS-021, CS-022
- **Uses contract:** CS-011, CS-027
- **Paths:** web/src/app/court/[courtId]/tv/, web/src/app/api/court/[courtId]/scene/, web/src/components/tv/, web/tests/tv.spec.ts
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
- **Depends on:** CS-021, CS-022
- **Paths:** worker/usports/live.py, worker/usports/live_source.py, worker/scripts/court_live.py, worker/tests/test_live.py, docs/LIVE.md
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
- **Depends on:** CS-006, CS-002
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
- **Depends on:** CS-028, CS-005, CS-003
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
- **Depends on:** CS-002, CS-007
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
- **Depends on:** CS-004, CS-012, CS-032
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
- **Depends on:** CS-032, CS-033, CS-011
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
- **Depends on:** CS-008, CS-011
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
- **Depends on:** CS-002, CS-009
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
- **Depends on:** CS-012, CS-036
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
- **Depends on:** CS-014, CS-035, CS-036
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
- **Depends on:** CS-014, CS-003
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
- **Depends on:** CS-014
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
- **Depends on:** CS-014, CS-037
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
- **Depends on:** CS-014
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
- **Depends on:** CS-006, CS-004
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
- **Depends on:** CS-006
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
- **Depends on:** CS-003, CS-011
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
- **Depends on:** CS-006, CS-013, CS-014, CS-029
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
- **Depends on:** CS-027, CS-022, CS-011, CS-048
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
- **Depends on:** CS-048, CS-003
- **Uses contract:** CS-013 (editor de esquinas), CS-051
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
- **Depends on:** CS-006, CS-028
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
- **Depends on:** CS-051, CS-006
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
- **Depends on:** CS-048, CS-003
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
- **Depends on:** CS-024, CS-014, CS-005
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
