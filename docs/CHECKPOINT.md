# Checkpoint de orquestación · USports

Lee esto primero si retomas el proyecto en una sesión nueva. Después lee `CLAUDE.md`, `docs/PLAN.md` y `docs/CLAUDE_API.md`.
Fecha: 2026-12-10. Repo: https://github.com/DylanMCDS/USports (rama `main`).

## Cómo se trabaja (el harness)

- **Orquestador (Opus):** planea, lanza los builders, integra y empuja.
- **Builders (Sonnet):** subagentes en worktrees aislados, uno por ticket, rama `feat/cs-0NN`. Tests primero, commit sin push.
- **Revisor (Opus):** un agente independiente de solo lectura. Corre Verify, mira capturas y devuelve APPROVE o REJECT con file:line.
- **Integración:**
  - Merge con `git merge --no-ff feat/cs-0NN`.
  - Después corre la suite completa (`cd web && npx vitest run && npx tsc --noEmit && npm run lint && PW_PORT=3190 npx playwright test`; `cd worker && uv run pytest -q`).
  - Al final, `git push origin main`.
- **Dependencias:** solo las agrega el orquestador en `main`. Los builders no tocan los lockfiles.
- **Usuario:** se le habla en español y sin uak kit. Nunca se leen ni imprimen secretos.

## Estado de los tickets

| Ticket | Estado | Rama / SHA | Siguiente paso |
|---|---|---|---|
| CS-001 base | ✅ main | — | — |
| CS-002 contratos + Supabase | ✅ main | — | — |
| CS-004 foto → AvatarSpec | ✅ main | — | — |
| CS-007 tracking | ✅ main | — | Nits del revisor para CS-019: cpu fps sin medir (~3 fps en 1 vCPU, usar stride 4), track_buffer por fps |
| CS-012 recap Claude | ✅ main | — | Falta `stage(ctx)` cuando CS-011 esté en main |
| CS-018 Vercel web | ✅ main | — | Subir env con `scripts/vercel-env.sh` (con OK del usuario) |
| CS-003 design system | 🔁 ronda 3 | feat/cs-003 @9f70b08 (+ posibles commits sin terminar) | Arreglar StatTile (reduced motion muestra 0) y heatmap en bloques → re-revisar → merge |
| CS-005 avatar 3D | 🔨 construyendo | feat/cs-005 (worktree agent-a0bda911…, quizá sin commits) | Revisar el estado del worktree; si está a medias, relanzar builder con el mismo prompt |
| CS-009 métricas | 🔁 cambios pedidos | feat/cs-009 @42b0c85 | Ver "Correcciones CS-009" abajo → re-revisar → merge |
| CS-011 pipeline worker | 🔁 corrigiendo | feat/cs-011 @ae0bd14 (puede tener más) | Mover state/tracks al bucket privado `worker` (migración 0002 ya en main), validar con contratos, nits → re-revisar |

**Ola 3 pendiente de lanzar** (dependen de CS-003): CS-014 y CS-015.
**Ola 4:** CS-006, 008, 010, 013 y 019.
**Ola 5:** CS-016, e2e en la producción de Vercel.
**Ola 6:** CS-017, video demo.

Los `Paths`, `Tests` y `Verify` de cada ticket están en `docs/PLAN.md`.

## Al retomar

1. `git worktree list` y `git -C <worktree> status` en cada rama sin merge. Si un builder murió a medias, el worktree puede tener cambios sin commit: revísalos y relanza un builder en ese mismo worktree (o en uno nuevo) con el prompt del ticket.
2. Termina la ola 3 (CS-003, 005, 009, 011) y lanza CS-014 y CS-015 en cuanto CS-003 esté en main.
3. Limpia los worktrees ya integrados (cs-001, 002, 004, 007, 012, 018) con `git worktree remove`.

## Correcciones CS-009 (pedidas por el revisor; sus scripts de prueba están en /private/tmp/cs009/)

1. **Bloqueante, `metrics.py:330`.** La distancia fantasma por jitter es un problema: un jugador quieto con 2–3 px de jitter suma de 4 a 16 m en 90 s, y una caminata sale +20 %. Hay que poner a cero las velocidades menores a ~1 km/h con histéresis, o medir el path a ~2 Hz sobre posiciones suavizadas. Añadir un test: jugador quieto con jitter ⇒ distancia ≈ 0.
2. **Bloqueante, `metrics.py:159` y `:350`.** `intensity_series` tiene un punto de más (90 s ⇒ 91 puntos). Usar `duration = round(n/fps, 3)` y comprobar `len == round(duration)`.
3. **`metrics.py:131`.** El reset tras 5 frames rechazados debe basarse en tiempo (~1 s), y el salto debe cortar el segmento en vez de sumar distancia.
4. **`metrics.py:211` y `:340`.** Hay saltos falsos por jitter en jugadores lejanos: suavizar cadera y tobillo, o exigir ≥ 0.1 s por encima de 12 cm.
5. **Nits:**
   - Perder al jugador más de 8 s no debe terminar la sesión; solo debe hacerlo salir del polígono.
   - Falta el corner three a 0.9 m.
   - **Convención de ejes:** CourtSvg (CS-003) usa x a lo largo, mientras que court.py usa x a lo ancho. Hay que unificar, documentarlo y transponer en la UI.

## Pendientes del usuario

- `WORKER_TOKEN` está **vacío** en `web/.env.local` y `worker/.env`; el resto de las variables ya tienen valor. Generarlo con el mismo valor en ambos archivos: `! cd ~/Downloads/courtside && T=$(openssl rand -hex 32) && sed -i '' "s/^WORKER_TOKEN=$/WORKER_TOKEN=$T/" web/.env.local worker/.env && echo listo`.
- Confirmar que se ejecutaron en el SQL editor de Supabase `supabase/migrations/0001_init.sql` y `0002_worker_bucket.sql`, y que están activados los anonymous sign-ins.
- Dar el OK para subir las env a Vercel (`bash scripts/vercel-env.sh`; prueba antes con `--dry-run`).
- Assets de la demo: una foto propia de cuerpo entero y un video de 30–90 s con cámara fija en una cancha, en `~/Downloads/usports-assets/`.

## Notas técnicas que importan

- **Structured outputs:** se quitan minLength, maxLength, pattern, format, minimum, maximum, exclusive*, multipleOf, uniqueItems, maxItems, minItems > 1, $schema e $id; `const` pasa a `enum`. Ver `docs/CLAUDE_API.md`.
- **Vercel Hobby:** 300 s por invocación y body de 4.5 MB. Las subidas van del navegador a una signed URL de Supabase. El worker corre como contenedor (CS-019) y tiene plan B con un túnel desde la Mac.
- **Buckets:** `videos` solo acepta video, `worker` es privado y solo acepta JSON, y `highlights` y `share` son públicos y escritos solo por el service role.
- **Preview redirect de Supabase:** `https://usports-*-martinezcastillodylan06-9713.vercel.app/**`.
