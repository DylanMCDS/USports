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
## CS-068 · En vivo: el jugador confirmado no parpadea y su código se libera al perder el track

- **Type:** fix
- **Priority:** P0
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C4 (prueba en vivo 2026-12-12)
- **Depends on:** CS-027 (en main)
- **Paths:** worker/usports/live.py, worker/usports/scene.py, worker/tests/test_live_stability.py
- **Freeze-Allowed:** yes
- **Reviewer:** Opus (pipeline en vivo)
- **Acceptance:** Causa 1 (comprobada con tracker falso): `build_scene` vuelve a exigir `CONFIRM_S` = 2 s dentro de la cancha en cada ventana, sobre el búfer de 3 s y sin memoria. Con stride 8 hay ~3.75 muestras/s, así que un track confirmado se cae en cuanto la detección baja de ~70 %. Simulación: 60 % de detección → jugador en el 48 % de los chunks; 70 % → 61 %. La prueba dio 54 %., La entrada no cambia: un track nuevo solo sale después de ≥ 2 s dentro. `CONFIRM_S` y `test_scene.py:107` («1 s no se confirma») quedan intactos., Memoria: `build_scene` acepta un kwarg `keep_tids` (por defecto vacío, así el replay queda idéntico). A esos tids no se les exige `CONFIRM_S`, pero sí al menos una muestra en el búfer. `LiveWorker` guarda los tids ya confirmados y los pasa en cada ventana. Un tid se suelta cuando pasa más de `BUFFER_S` sin detecciones., Con 60 % de detección constante, después de confirmarse el jugador aparece en ≥ 95 % de los chunks., Causa 3 (comprobada): `_identities` nunca suelta un track muerto, así que después de un cambio de id el `continue` de `live.py:248-249` deja sin identidad al track nuevo del mismo `player_code`. La escena lo manda como `default_guest` sin `display_name`, y el marcador muestra «Jugador {track_id}». Ahora un track sin detecciones por más de `BUFFER_S` sale de `_identities` y su código queda libre. Un track nuevo que el roster empareja con ese código lo recibe., Invitados: cada 5 chunks, si hay check-ins elegibles sin track asignado, el roster se vuelve a correr sobre los tracks invitados, aunque no haya tids nuevos. Un invitado puede subir a registrado, nunca al revés. No se baja `MIN_MATCH_SCORE` (CS-035)., Sin red y sin video a disco. `test_live.py`, `test_scene.py` y `test_presence.py` siguen en verde.
- **Tests:** confirmed_track_survives_60pct_detection, new_track_still_needs_two_seconds, latched_track_released_after_buffer_without_detections, lost_track_releases_player_code, guest_track_rematched_periodically
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_live_stability.py tests/test_live.py tests/test_scene.py tests/test_presence.py"`
- **Next step:** escribir los tests con `FakeTracker`, `FakeClock`, `camera` y `person` de `tests/test_live.py`, usando un tracker que devuelve [] con probabilidad fija y `random.Random(semilla)`. Luego `uak red CS-068`.
## CS-069 · En vivo: si ByteTrack cambia el id, el track nuevo hereda al jugador perdido

- **Type:** fix
- **Priority:** P1
- **Estimate:** 60 min
- **Rubric / Spec:** C2, C4 (prueba en vivo 2026-12-12)
- **Depends on:** CS-068 (mismo archivo `live.py`: va después, nunca en paralelo)
- **Paths:** worker/usports/live.py, worker/tests/test_live_reid.py
- **Freeze-Allowed:** yes
- **Reviewer:** Opus (pipeline en vivo)
- **Acceptance:** Hoy, cuando ByteTrack cambia el id, el avatar desaparece, el jugador espera otros 2 s para confirmarse y vuelve con otro nombre. `live.py` dice «sin stitch_ids» a propósito. Esta tarea cambia esa regla de forma explícita y la deja escrita en el docstring., Alias: el tid crudo nuevo se publica con el `track_id` del track perdido, y hereda su identidad y su confirmación sin esperar 2 s, si se cumple todo esto:, aparece a lo más `REID_S` = 2.0 s después de la última detección de un track confirmado que ya no se ve;, su punto de pies (centro inferior del bbox, normalizado) queda a ≤ `REID_DIST` = 0.10 del último punto de ese track;, es el único candidato., Si dos tracks perdidos quedan dentro del umbral (dos personas que se cruzan), no se une nada: sale un track nuevo., Un track nuevo lejos, o que aparece después de `REID_S`, es otra persona. Recibe su propio «Jugador N» o pasa por el roster., El alias se aplica en `_track`, antes de guardar en el búfer, así la escena, el roster y la presencia (CS-049) ven un solo id., `test_keeps_track_ids_across_windows` y el resto de `test_live.py` siguen en verde.
- **Tests:** id_switch_keeps_same_scene_track_id, id_switch_keeps_registered_identity, id_switch_skips_confirmation_wait, far_or_late_new_track_is_new_player, ambiguous_crossing_does_not_stitch
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_live_reid.py tests/test_live_stability.py tests/test_live.py tests/test_presence.py"`
- **Next step:** tracker falso que cambia el tid de 7 a 8 en la llamada N, en la misma posición, y escribir los tests.
## CS-070 · TV en vivo: el roster se fusiona, no se reemplaza

- **Type:** fix
- **Priority:** P0
- **Estimate:** 40 min
- **Rubric / Spec:** C2 (prueba en vivo 2026-12-12)
- **Depends on:** CS-026 (en main)
- **Paths:** web/src/components/tv/liveBuffer.ts, web/src/components/tv/liveBuffer.test.ts
- **Freeze-Allowed:** yes
- **Acceptance:** Hoy, cuando un track deja de estar confirmado, el worker manda `players: []` (o una lista sin ese track). `addChunk` reemplaza el roster, y `liveScene` filtra TODOS los frames del búfer contra el roster actual. Como el cabezal va 2 s atrás, el avatar desaparece unos 2 s antes de que se acaben sus datos., `addChunk` fusiona `players` por `track_id`: lo nuevo gana y los que faltan se conservan., Un jugador sale del roster solo cuando no aparece en ningún frame de los últimos `ROSTER_KEEP_S` = 3 s, contados desde `newestT`., `liveScene` muestra en el cabezal los frames de un jugador que ya no viene en el último `players[]`, siempre que esos frames lo traigan., Un chunk sin `players` sigue sin borrar el roster (`live_buffer_merges_chunks_drops_duplicates_and_keeps_roster`)., Los frames con tracks que nunca estuvieron en el roster siguen filtrados, igual que hoy., `tests/tv.spec.ts` sigue en verde.
- **Tests:** live_roster_keeps_player_dropped_from_latest_players, live_roster_drops_player_absent_for_three_seconds, live_roster_updates_identity_of_same_track
- **Verify:** `bash -c "cd web && npx vitest run src/components/tv/liveBuffer.test.ts && npx playwright test tests/tv.spec.ts"`
- **Next step:** test con dos chunks, el segundo con `players: []`, y comprobar que `liveScene` todavía trae al jugador en los frames del primero.
## CS-071 · Mismo nombre en la etiqueta 3D y en el marcador

- **Type:** fix
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C2, DESIGN (nunca el id crudo del track)
- **Depends on:** —
- **Paths:** web/src/components/scoreboard/leaderboard.ts, web/src/components/court3d/labels.ts, web/src/components/scoreboard/labels.test.ts
- **Freeze-Allowed:** yes
- **Acceptance:** Hoy cada vista nombra distinto al mismo jugador:, `court3d/labels.ts` usa `player_code` o «Jugador N», numerando solo a los invitados., `scoreboard/leaderboard.ts:73` usa `player_code ?? display_name ?? «Jugador {trackId}»`., Un track sin identidad aparece en el marcador como «Jugador 23» (el id crudo) mientras la etiqueta 3D dice «Jugador 1»., Ahora una sola función decide el nombre visible y la usan las dos vistas. Para todo jugador de la escena, `playerLabel(scene, tid)` es igual a `playerLabels(scene.players).get(tid)`., Un invitado nunca se muestra con su `track_id` crudo. `tests/court3d.spec.ts:74-78` sigue en verde., Un registrado se muestra con su `player_code`, como hoy.
- **Tests:** scoreboard_and_3d_label_agree, guest_without_display_name_never_shows_raw_track_id
- **Verify:** `bash -c "cd web && npx vitest run src/components/scoreboard/labels.test.ts src/components/scoreboard/leaderboard.test.ts && npx playwright test tests/court3d.spec.ts"`
- **Next step:** que `playerLabel` de `leaderboard.ts` delegue en `playerLabels`.
## CS-072 · Bitácora del vivo: qué detectó, qué publicó y quién es cada track

- **Type:** chore
- **Priority:** P0
- **Estimate:** 30 min
- **Rubric / Spec:** C4 (diagnóstico de la prueba en vivo 2026-12-12)
- **Depends on:** —
- **Paths:** worker/scripts/court_live.py, worker/usports/roster.py, worker/tests/test_court_live_log.py
- **Freeze-Allowed:** yes
- **Acceptance:** Hoy la línea por chunk solo cuenta `len(frames[0].players)` y no dice qué vio el tracker ni qué identidad se asignó. Los logs de Render no muestran identidades., Cada chunk deja una línea con:, `jugadores` = tids distintos en TODOS los cuadros del chunk;, `detectados` = por tid crudo, cuántas veces salió en los cuadros trackeados de la ventana sobre cuántos se trackearon (p. ej. `7:9/11`);, `publicados` = tids del chunk;, `identidad` por tid publicado: `player_code`, «Jugador N» o `sin-identidad`;, `stride` y `latencia`., `roster._match` registra en `log.info` (logger `usports.roster`), para cada track, el mejor puntaje contra cada check-in elegible y si pasó `MIN_MATCH_SCORE`. Así se ve si el registrado quedó como invitado por puntaje bajo, por no tener check-in leído o por el código atado a otro track. Su resultado no cambia y `test_roster.py` sigue en verde., Lo demás solo lee el estado del `LiveWorker` (búfer e identidades) y no cambia read `live.py`. No guarda imágenes ni nada en disco, y funciona igual con `--dry-run`., El formato es estable y fácil de buscar con `grep` (una línea, `clave=valor`).
- **Tests:** log_line_counts_players_across_all_frames, log_line_lists_raw_detections_and_identities, log_line_marks_track_without_identity, roster_logs_match_scores_per_track
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_court_live_log.py tests/test_court_live_source.py tests/test_roster.py"`
- **Next step:** dar a `LoggingPublisher` una referencia al `LiveWorker` (se asigna después de crearlo en `main`) y escribir los tests con `MemoryPublisher`.
## CS-073 · En vivo: solo check-ins recientes y calibración revisada al arrancar

- **Type:** fix
- **Priority:** P1
- **Estimate:** 40 min
- **Rubric / Spec:** C2, C4 (prueba en vivo 2026-12-12)
- **Depends on:** CS-072 (mismo archivo `court_live.py`: va después)
- **Paths:** worker/scripts/court_live.py, worker/usports/court.py, worker/tests/test_court_live_checks.py
- **Reads:** web/src/components/checkin/api.ts
- **Freeze-Allowed:** yes
- **Acceptance:** Hoy `checkin_reader` lee TODAS las sesiones `checked_in`/`recording` de la cancha, sin límite de tiempo, así que las sesiones abandonadas de pruebas anteriores compiten en el emparejamiento por ropa. Ahora solo lee las de las últimas 3 h (`started_at >= ahora - 3 h`), la misma ventana que `findActiveSession` en la web (`RESUME_WINDOW_MS`)., Ya no se repite un jugador: si un `player_code` trae varias sesiones activas, sale una vez., Nueva función `court.check_calibration(cal) -> list[str]`, que devuelve avisos en español y nunca lanza. Avisa si:, las 4 esquinas no forman un cuadrilátero convexo;, el orden no es baseline_left, baseline_right, halfline_right, halfline_left (en la imagen, la línea de fondo queda abajo y la izquierda a la izquierda);, algún lado mide menos de 3 % de la imagen;, la calibración es `placeholder`., `court_live.py` escribe esos avisos al arrancar con `log.warning`, junto con el ancho y el largo en metros que va a usar. Sigue corriendo: es un aviso, no un bloqueo., Sin red en los tests: un cliente falso de Supabase que registra los filtros que recibe.
- **Tests:** checkin_reader_filters_last_three_hours, checkin_reader_dedupes_player_code, check_calibration_flags_wrong_corner_order, check_calibration_flags_non_convex_or_tiny, court_live_logs_calibration_warnings_at_start
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_court_live_checks.py tests/test_court_live_log.py tests/test_court_live_source.py tests/test_scene.py"`
- **Next step:** cliente falso con `.table().select().eq().in_().gte().execute()` y luego los tests.
## CS-074 · La TV en vivo dibuja media cancha cuando la calibración es de media cancha

- **Type:** fix
- **Priority:** P2
- **Estimate:** 45 min
- **Rubric / Spec:** C2 (prueba en vivo 2026-12-12) · cambio de contrato `court_scene_chunk`
- **Depends on:** CS-069, CS-070 (tocan `live.py` y `liveBuffer.ts`: va después de ambas)
- **Paths:** contracts/court_scene.schema.json, worker/usports/contracts.py, worker/usports/live.py, web/src/lib/contracts/court_scene.ts, web/src/components/tv/liveBuffer.ts, worker/tests/test_live_half_court.py, web/src/components/tv/liveBuffer.test.ts
- **Freeze-Allowed:** no
- **Reviewer:** Opus (contrato)
- **Acceptance:** Hoy `liveScene` fija `half_court: false`, así que una calibración de media cancha (o la zona chica de la demo) se dibuja en una cancha completa de 28×15., `court_scene_chunk` gana un campo opcional `half_court: boolean`, sincronizado en el esquema JSON, `contracts.py` y `court_scene.ts` (`schema-sync.test.ts` en verde)., El worker lo manda junto con `players[]`, con el valor de `scene.half_court`., La TV lo guarda en el búfer y `liveScene` lo usa. Sin el campo, se queda en `false`, como hoy, así que las TVs y los workers viejos siguen funcionando., Antes de publicar se avisa con read `uak msg impact:CS-074 --kind contract`. Es una sola tarea a propósito: un campo de contrato tiene que cambiar a la vez en el esquema, el worker y la web, o `schema-sync` falla., Cómo ubicar la zona de demo dentro de la cancha (esquina o desplazada bajo el aro) es una decisión humana pendiente y queda FUERA de esta tarea.
- **Tests:** chunk_carries_half_court_from_scene, chunk_without_half_court_still_validates, live_scene_uses_half_court_from_chunk
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_live_half_court.py tests/test_live.py tests/test_contracts.py && cd ../web && npx vitest run src/components/tv/liveBuffer.test.ts src/lib/contracts/schema-sync.test.ts"`
- **Next step:** agregar el campo al esquema JSON y correr `schema-sync`.
## CS-075 · Regresión del vivo: una persona, detección imperfecta y cambio de id, de punta a punta

- **Type:** chore
- **Priority:** P1
- **Estimate:** 30 min
- **Rubric / Spec:** C4 (prueba en vivo 2026-12-12)
- **Depends on:** CS-068, CS-069
- **Paths:** worker/tests/test_live_regression.py
- **Reads:** worker/usports/live.py, worker/usports/scene.py, worker/tests/test_live.py
- **Freeze-Allowed:** yes
- **Acceptance:** Es un test que reproduce la prueba real, sin red ni modelos. Corre el `LiveWorker` con `build_scene` y un roster falso que reconoce al jugador registrado por color, y usa:, una persona registrada, quieta y caminando dentro de la cancha;, 3.75 cuadros trackeados por segundo durante 120 s;, detección del 65 % con semilla fija;, un cambio de id de ByteTrack a los 40 s y otro a los 80 s., Pasa si:, tras la primera confirmación, el jugador sale en ≥ 90 % de los chunks;, todos los chunks lo publican con un solo `track_id` y el mismo `player_code`;, ningún jugador queda sin identidad;, `players[]` nunca llega vacío mientras la persona está dentro., Hoy (main en 8ca84c7) este test falla, con ~54 % de chunks y la identidad perdida tras el primer cambio. Se registra como evidencia con read `uak red`.
- **Tests:** live_regression_one_player_65pct_with_two_id_switches
- **Verify:** `bash -c "cd worker && uv run pytest -q tests/test_live_regression.py"`
- **Next step:** reusar `FakeClock`, `camera` y `person` de `tests/test_live.py`, con un tracker que pierde cuadros y cambia el tid.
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
- **Tests:** —
- **Verify:** `bash -c "grep -q '## Prueba en vivo' docs/LIVE.md && grep -q 'imgsz' docs/LIVE.md && grep -q 'baseline_left' docs/LIVE.md && grep -q '90 %' docs/LIVE.md"`
- **Next step:** leer la sección actual de `docs/LIVE.md` y añadir la nueva al final.
## CS-077 · Contrato: AvatarSpec con `body` opcional (bloques o redondo)

- **Type:** contract
- **Priority:** P1
- **Estimate:** 30 min
- **Depends on:** None
- **Paths:** contracts/avatar_spec.schema.json, web/src/lib/contracts/avatar_spec.schema.json, web/src/lib/contracts/index.ts, web/src/lib/claude/avatar.ts#avatarRequestSchema, worker/usports/contracts.py#AvatarSpec, web/src/lib/contracts.test.ts, web/src/lib/claude.test.ts, worker/tests/test_contracts.py
- **Freeze-Allowed:** no
- **Acceptance:** `body` opcional en AvatarSpec: `{"enum": ["blocky", "round"]}` en el JSON Schema (raíz y copia de web), en zod y en pydantic (`Literal["blocky", "round"] | None = None`). No entra en `required`: los `avatar_spec` guardados sin `body` siguen válidos y el renderer los lee como `blocky`. Los invitados de la TV tampoco lo traen y salen como `blocky`., Claude nunca lo elige: `avatarRequestSchema()` quita `body` del spec que se le pide. Lo elige el jugador en el revelado (CS-078)., Un `avatar_spec` con `body` pasa por `court_scene` (zod y pydantic) sin perderse., Es una sola tarea a propósito: el mismo contrato vive en cuatro copias (JSON raíz, JSON web, zod, pydantic) más el schema que se manda a Claude, y deben cambiar juntas para que nunca se desincronicen., Despliegue: el worker de la Mac se actualiza con esta versión antes de que la web guarde specs con `body`. Con `extra="forbid"`, un worker viejo descartaría el spec del jugador: read `worker/usports/identify.py`, que lo ignora en silencio.
- **Tests:** avatar_spec_accepts_optional_body, avatar_spec_without_body_still_valid, avatar_spec_rejects_unknown_body, claude_request_schema_omits_body, court_scene_keeps_avatar_body
- **Verify:** `bash -c "cd web && npx vitest run src/lib/contracts.test.ts src/lib/contracts/schema-sync.test.ts src/lib/claude.test.ts && cd ../worker && uv run pytest -q tests/test_contracts.py"`
- **Next step:** test `avatar_spec_accepts_optional_body` en zod y pydantic

## CS-078 · Avatar de peluche: cuerpo de bloques o redondo, elegido en el revelado

- **Type:** feature
- **Priority:** P1
- **Estimate:** 120 min
- **Depends on:** CS-077, CS-067
- **Uses contract:** CS-077
- **Paths:** web/src/components/avatar/, web/src/components/checkin/CheckinFlow.tsx, web/src/components/demo/DemoFlow.tsx, web/src/app/avatar-lab/, web/tests/avatar.spec.ts, web/tests/body-choice.spec.ts
- **Reads:** web/src/components/court3d/VirtualCourt3D.tsx, web/src/components/court3d/labels.ts, worker/usports/pose_lift.py, web/DESIGN.md
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: detail · Hero: el avatar en el spotlight con el selector de cuerpo, Se quita el cuerpo atlético. `buildCharacter` arma uno de dos cuerpos según `spec.body` (sin `body` = `blocky`). Los dos son geometría propia y procedural, sin modelos de terceros, y miden ~1.85 m para que la cancha, el balón y las etiquetas no cambien de escala:, Bloques: cabeza de cubo redondeado (~37 % de la altura); torso, brazos y piernas de caja redondeada; ojos de punto y boca corta., Redondo: cabeza de malvavisco (caja de radio grande, ~40 %); torso y extremidades de cápsula; ojos ovalados verticales y boca de línea., Cada campo del spec se sigue viendo en los dos cuerpos: piel, los 7 peinados ajustados a cada cabeza, la playera (mangas según el tipo, capucha, número y texto en el pecho), short, pants o joggers con franja y puño, tenis con suela y acento, los 7 accesorios y la complexión (solo ancho, sin romper proporciones). Se conservan los nombres de malla y los grupos de material que leen los tests (`hair-*`, `top-*`, `bottom-*`, `acc-*`)., Rig por cuerpo sin romper el contrato de pose: `DIM`, `hipHeight` y `driven.ts` no cambian (el worker calcula `rootY` con las mismas medidas). El personaje convierte en su `apply`: altura de pelvis = cadera del rig con esos ángulos + (`rootY` − cadera humana con esos ángulos) × razón de largo de pierna. `poseTarget` y `solveArm` aceptan un rig opcional que por defecto da los valores de hoy., Los pies quedan en el piso (±1 cm) en idle, dribble y celebrate en los dos cuerpos., Festejo en V por cuerpo: con la cabeza grande, los brazos arriba de hoy la atraviesan. Ningún punto de codo, muñeca o punta de mano entra en la caja de la cabeza en ninguna pose., Dribble con el IK del rig: la punta de la mano queda a ≤ 5 cm del tope del balón al recibirlo, medido en espacio mundo después de `apply`., Convención de la columna: hoy `apply` hace `spine.rotation.x = -spineFwd`, que inclina el torso hacia atrás, mientras `poses.ts` dice que positivo es hacia la cara y el IK del dribble pone el hombro adelante. Se unifica: positivo = hacia la cara, y la compensación del brazo usa el mismo signo. Antes de cambiarlo, read `worker/usports/pose_lift.py` para que la pose de la TV siga el mismo sentido., Revelado del check-in y del demo: debajo del avatar, un selector de dos opciones, «Bloques» y «Redondo» (segmented control de 44 px, con teclado y `aria-pressed`). Cambiar de cuerpo reconstruye el avatar sin repetir el revelado. «Entrar a la cancha» guarda `avatar_spec.body` y el PNG con el cuerpo elegido. Cambiar de cuerpo borra el PNG y el perfil guardados en `done.current`, para que un «Reintentar» después del cambio no suba el cuerpo anterior., `/avatar-lab` tiene el mismo selector para ver los 5 specs de ejemplo en los dos cuerpos., La caché de plantillas compartidas incluye `body`. La cancha sigue a 60 fps con 10 avatares., La UI no usa nombres de productos de terceros.
- **Tests:** builds_blocky_body_by_default, builds_round_body_when_spec_says_round, maps_every_spec_field_on_both_bodies, feet_touch_floor_in_every_pose_for_both_bodies, arms_never_enter_head_box_for_both_bodies, hand_reaches_ball_in_dribble_for_both_bodies, positive_spine_fwd_leans_toward_face, driven_root_offset_scales_with_leg_length, shared_template_cache_keys_on_body, reveal_offers_body_choice_and_saves_it, png_uses_chosen_body, body_change_after_failed_save_uploads_new_body
- **Verify:** `bash -c "cd web && npx vitest run src/components/avatar/ && npx playwright test tests/avatar.spec.ts tests/body-choice.spec.ts"`
- **Next step:** portar el prototipo aprobado (`bodies.ts` con el rig de cada cuerpo y `poseTarget(pose, t, rig)`)
## CS-079 · Pantalla espejo: la cámara convierte a cada persona en su avatar en vivo

- **Type:** feature
- **Priority:** P1
- **Estimate:** 180 min
- **Depends on:** None
- **Paths:** web/src/app/court/[courtId]/mirror/, web/src/components/mirror/, web/tests/mirror.spec.ts, web/package.json, web/package-lock.json
- **Reads:** web/src/components/avatar/buildCharacter.ts, web/src/components/avatar/bodies.ts, web/src/components/avatar/poses.ts, web/src/components/avatar/spec-mapping.ts, web/src/components/court3d/CourtMesh.tsx, web/src/components/court3d/arena.ts, web/src/components/avatar/stage.ts, worker/usports/pose_lift.py, web/DESIGN.md
- **Freeze-Allowed:** no
- **Acceptance:** Recipe: poster · Hero: la cancha 3D de noche con cada persona que está frente a la cámara convertida en su avatar, copiando sus movimientos en espejo; recuadro pequeño con la cámara en una esquina., Ruta nueva `/court/[courtId]/mirror` («Espejo»), pensada para una laptop o TV con webcam. Funciona como un Kinect: pide la cámara y cada persona frente a ella sale como avatar en la cancha virtual, moviéndose al mismo tiempo., La pose se detecta en el navegador con `@mediapipe/tasks-vision` (Apache-2.0, versión fija), con el modelo Pose Landmarker lite y hasta 4 personas. El wasm y el modelo se cargan de URLs fijas con versión. El video nunca sale del equipo: no se graba, no se sube y ningún cuadro viaja por la red. La pantalla lo dice: «El video no sale de este equipo»., Puerto a TypeScript de `lift` de read `worker/usports/pose_lift.py`: landmarks BlazePose (33) → COCO-17 → `Joints` con los mismos rangos, EMA y `rootY` en metros. Paridad: ±0.03 rad contra la versión de Python en un fixture de poses guardado en `web/src/components/mirror/fixtures/`, cuyo encabezado dice con qué comando de Python se generó., Espejo de verdad: si la persona levanta su mano derecha, el avatar levanta la mano que en la pantalla queda del mismo lado (se intercambian izquierda y derecha y se invierte x). Los avatares miran hacia la cámara de la TV., Posición: la x en la imagen se mapea al ancho de la cancha y el tamaño del cuerpo a la profundidad, con límites para que nadie salga de la cancha. Los movimientos se suavizan entre cuadros de detección (inferencia a ~15-20 Hz, render a 60 fps)., Identidad estable: un tracker asigna a cada persona un id que se conserva entre cuadros (el más cercano por centro de cadera). Una persona que sale de cuadro desaparece con un fade a los 1.5 s, y una que vuelve recibe un avatar nuevo., Avatar con los colores de su ropa: al aparecer, se toma la mediana del color en la zona del torso (playera) y de la cadera a las rodillas (short) durante ~10 cuadros. Pelo, tenis y accesorios salen de un conjunto fijo según el id, y el cuerpo es `blocky` o `round` alternado. Sin Claude, sin registro y sin red., Estados en español y legibles a 3 m: pidiendo cámara, cargando el modelo, «Párate frente a la cámara» (nadie a cuadro), sin permiso de cámara (con botón «Reintentar») y error al cargar el modelo (con botón «Reintentar»)., Rendimiento: 4 avatares a ≥ 30 fps en una laptop normal. Los personajes salen del caché de plantillas compartidas; no hay fugas al entrar y salir personas (se liberan geometrías y materiales)., Movimiento reducido: los avatares siguen la pose, pero la cámara de la escena queda fija., Pruebas sin red ni modelo: en Playwright, `window.__USPORTS_POSE_SOURCE__` (inyectado con `addInitScript`) reemplaza a la cámara y a MediaPipe con cuadros de landmarks grabados. Solo se lee si existe; en producción no hay forma de activarlo desde la URL., Dependencia nueva: `@mediapipe/tasks-vision` (Apache-2.0, npm). La fuente y la licencia se anotan en el PR.
- **Tests:** blazepose_maps_to_coco17, lift_matches_worker_pose_lift, mirror_swaps_left_and_right, image_x_maps_to_court_width, tracker_keeps_ids_across_frames, tracker_drops_person_after_timeout, cloth_color_is_torso_median, mirror_page_shows_one_avatar_per_person, mirror_page_sends_no_frames_over_network, mirror_page_explains_denied_camera
- **Verify:** `bash -c "cd web && npx vitest run src/components/mirror/ && npx playwright test tests/mirror.spec.ts"`
- **Next step:** test `blazepose_maps_to_coco17` y el stub de `toCoco17` en `web/src/components/mirror/landmarks.ts`
