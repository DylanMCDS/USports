# DECISIONS

Coordination decisions on the claims branch.
Why: a reversible option after 15 min keeps work moving.
- 1797011889 | CS-022 | frames={t: BGR}; umbral match 0.5 | Why: sin video en tests
- 1797012376 | CS-013 | calibración en courts demo-<uuid> vía service role | Why: el worker lee courts.calibration
- 1797021708 | CS-024 | etiquetas DOM proyectadas (sin drei Html); balón --heat-1 | Why: Html perdía la etiqueta del 1er jugador; el anillo es el único accent
- 1797021720 | CS-025 | Scoreboard por props (scene, t, status, joinUrl, avatarUrls); robo = cambio de poseedor a >4 m | Why: CS-026 lo consume; el spec define robo entre jugadores lejanos
- 1797021854 | CS-024 | etiquetas DOM proyectadas (sin drei Html); balón --heat-1 | Why: Html perdía la etiqueta del 1er jugador; el anillo es el único accent
- 1797022235 | CS-024 | etiquetas DOM proyectadas; balón --heat-1; shots fuera de Paths por aceptación | Why: drei Html perdía una etiqueta; anillo único accent
- 1797022620 | CS-025 | ruta extra web/src/app/kit/scoreboard/page.tsx aprobada por el humano; récord una vez por sprint | Why: Playwright necesita ruta; CS-026 aún no existe
- 1797022771 | CS-024 | etiquetas DOM proyectadas; balón --heat-1; no tomé review de CS-022 | Why: drei Html perdía una etiqueta; el anillo es el único accent
- 1797023027 | deadline decision/CS-025-1797022116/1797023016 | BLOCKED_OTHER_TASK | Option: Ampliar Paths con web/src/app/kit/scoreboard/page.tsx (solo monta el fixture del marcador); Why: Playwright necesita una ruta; /court/[id]/tv es de CS-026 y no existe aún. Aprobado por YORCH12 en la sesión; no money, accounts, publishing or scope expansion.
- 1797023072 | plan --amend | Jorge/yorch12-2 | amended: CS-025 Paths: web/src/components/scoreboard/, web/tests/scoreboard.spec.ts → web/src/components/scoreboard/, web/tests/scoreboard.spec.ts, web/src/app/kit/scoreboard/page.tsx; | Why: scope or criteria fixed before review
- 1797023256 | CS-025 | ruta kit/scoreboard aprobada y enmendada por el humano | Why: Playwright necesita ruta host
- 1797023563 | CS-027 | latencia va en payload junto al chunk (evento chunk) | Why: court_scene_chunk es additionalProperties:false
- 1797023796 | CS-027 | latency_ms en payload junto al chunk, evento chunk | Why: court_scene_chunk es estricto
- 1797023818 | CS-039 | manchas = un radialGradient por celda sobre CourtSvg, ordenadas de tenue a intensa; reparto por mayor resto | Why: spec pide manchas de luz, no tabla, y que sumen 100
- 1797023953 | deadline decision/CS-025-1797022804/1797023704 | BLOCKED_OTHER_TASK | Option: Ampliar Paths con web/src/app/kit/scoreboard/page.tsx; Why: Playwright necesita una ruta; la de CS-026 aún no existe; no money, accounts, publishing or scope expansion.
- 1797024049 | CS-039 | radialGradient por celda; mayor resto | Why: spec
- 1797024109 | CS-027 | latency_ms en payload junto al chunk | Why: court_scene_chunk es estricto
- 1797024303 | CS-040 | liberada por decisión del humano | Why: selecting_marker_seeks_reel necesita reel reproducible en /s/fixture: src llega null (sin NEXT_PUBLIC_SUPABASE_URL) y conectar chart↔reel exige SummaryView.tsx, fuera de Paths
- 1797024746 | CS-043 | 422 se reconoce por el mensaje del servidor (cuerpo entero): StepError no trae status y api.ts está fuera de Paths | Why: spec pide copy propio para foto de medio cuerpo
- 1797024950 | CS-043 | 422 por mensaje del servidor | Why: StepError sin status; api.ts fuera de Paths
- 1797025082 | CS-044 | Progreso con ProgressRing existente (StoryProgress de CS-045 no existe); navegación al resumen con 1.5 s de espera | Why: No tocar progress/ ni props de OnCourt
- 1797025241 | CS-044 | props de OnCourt sin cambios; ProgressRing hasta que exista StoryProgress | Why: CS-045 aún no aterriza; CheckinFlow de CS-043 importa OnCourt
- 1797028268 | plan --amend | JaavRJ/JaavRJ | amended: CS-040 Paths: web/src/components/summary/IntensityChart.tsx, web/src/components/summary/ReelPlayer.tsx, web/tests/summary-intensity.spec.ts → web/src/components/summary/IntensityChart.tsx, web/src/components/summary/ReelPlayer.tsx, web/tests/summary-intensity.spec.ts, web/src/components/summary/SummaryView.tsx; CS-042 Paths: web/src/components/summary/public/, web/tests/summary-public.spec.ts → web/src/components/summary/public/, web/tests/summary-public.spec.ts, web/src/components/summary/SummaryView.tsx, web/src/app/s/[id]/page.tsx; | Why: scope or criteria fixed before review
- 1797029543 | CS-032 | material sintético, humano aporta real | Why: no hay video con permiso
- 1797031904 | deadline queue-lock/hack.iuZcfy-dylan-1-CS-032/1797031903 | HUMAN | Lock lease expired; revalidate before merging
- 1797033834 | deadline queue-lock/hack.gkofx0-dylan-3-CS-044/1797033784 | HUMAN | Lock lease expired; revalidate before merging
- 1797035634 | deadline queue-lock/hack.OTNbfm-dylan-4-CS-043/1797035634 | HUMAN | Lock lease expired; revalidate before merging
- 1797037444 | deadline queue-lock/hack.94ZlZU-dylan-1-CS-032/1797037444 | HUMAN | Lock lease expired; revalidate before merging
- 1797039271 | deadline queue-lock/hack.028sZ1-dylan-2-CS-045/1797039270 | HUMAN | Lock lease expired; revalidate before merging
- 1797041173 | deadline queue-lock/hack.4YhhIK-dylan-3-CS-044/1797041168 | HUMAN | Lock lease expired; revalidate before merging
- 1797043524 | CS-028 | RPC devuelve un solo jsonb como get_shared_session | Why: formato ya probado con supabase-js en data.ts
- 1797048014 | CS-033 | Gate en route.ts (handler fuera de Paths); recording embebida con test contra el bundle | Why: Paths limitados
- 1797048032 | extend CS-042 | dylan-martinez-1 | +web/src/app/s/[id]/page.tsx | Why: La vista pública necesita montarse en la ruta para su test (ticket: «CS-038 decide si es el dueño y lo monta»): solo un ?public=1 provisional; CS-038 está libre y lo reemplaza por la decisión real de dueño
- 1797048129 | extend CS-042 | dylan-martinez-1 | +web/src/components/summary/SummaryView.tsx | Why: La vista pública necesita montarse en la ruta para su test (ticket: «CS-038 decide si es el dueño y lo monta»): solo un ?public=1 provisional; CS-038 está libre y lo reemplaza por la decisión real de dueño
- 1797049828 | CS-026 | Fuentes inyectables en window (Realtime, check-ins, Wake Lock) para pruebas | Why: Los tests no llaman a la red y CS-028 se conecta sin tocar la pantalla
- 1797049965 | plan --amend | Dylan-Martinez/Dylan-Martinez | amended: CS-033 Paths: web/src/lib/claude/recorded.ts, web/src/lib/claude/recorded.test.ts, web/src/app/api/avatar/route.ts, worker/usports/settings.py, worker/usports/example.py, worker/tests/test_demo_mode.py → web/src/lib/claude/recorded.ts, web/src/lib/claude/recorded.test.ts, web/src/app/api/avatar/route.ts, worker/usports/settings.py, worker/usports/example.py, worker/tests/test_demo_mode.py, worker/usports/routes.py, web/src/components/checkin/CheckinFlow.tsx; | Why: scope or criteria fixed before review
