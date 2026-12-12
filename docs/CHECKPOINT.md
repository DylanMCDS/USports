# Checkpoint de orquestación · USports

> **Despliegue actual (2026-12-12):** web en Render (https://usports-m0gs.onrender.com), worker en la Mac con túnel. Las menciones a Vercel de este archivo son históricas.

Lee esto primero si retomas el proyecto en una sesión nueva. Después lee `CLAUDE.md`, `docs/PLAN.md` y `docs/CLAUDE_API.md`.
Fecha: 2026-12-11. Repo: https://github.com/DylanMCDS/USports (rama `main`).

## Cómo se trabaja (el harness)

- **Orquestador (Opus):** planea, lanza los builders, integra y empuja.
- **Builders (Sonnet):** subagentes en worktrees aislados, uno por ticket, rama `feat/cs-0NN`. Tests primero, commit sin push.
- **Revisor (Sonnet):** un agente independiente de solo lectura. Corre Verify, mira capturas y devuelve APPROVE o REJECT con file:line.
- **Integración:**
  - Merge con `git merge --no-ff feat/cs-0NN`.
  - Después corre la suite completa (`cd web && npx vitest run && npx tsc --noEmit && npm run lint && PW_PORT=3190 npx playwright test`; `cd worker && uv run pytest -q`).
  - Al final, `git push origin main`.
- **Dependencias:** solo las agrega el orquestador en `main`. Los builders no tocan los lockfiles.
- **Usuario:** se le habla en español. Nunca se leen ni imprimen secretos.
- **UAK (desde 2026-12-11):** kit en modo sprint, stack nextjs. Backlog en `.uak/TASKS.md` (CS-013 a CS-056, los pendientes); estado en la rama `claims`. Cada agente: `bash .uak/bin/uak start` y `bash .uak/bin/wt new ID`. Los tickets CS-028 a CS-056 salen del cruce con el repo equivocado de UTSports.
- **Decisiones del 2026-12-11:** backlog aprobado. La TV muestra en público el código, nombre y avatar de quien hace check-in (CS-028 y CS-029 en P0). El stand lleva la cámara en vivo (CS-027, CS-048 y CS-049 en P0) y la demo por subida más la TV en repetición quedan como respaldo.

## Estado de los tickets

| Ticket | Estado | Rama / SHA | Siguiente paso |
|---|---|---|---|
| CS-001 a 012, 014, 015, 018, 019 | ✅ main | — | — |
| CS-020 contrato court_scene | ✅ main | merge eeffca6 | `rootY` en metros (-1..1); la fixture no trae sprints (máx 14 km/h) |
| CS-006 check-in QR | ✅ main | merge 842cbaa | Sin `/api/checkin` (todo con RLS). Nits: toPng sin PNG sigue en silencio; el indicador de Next dev sale en las capturas |
| CS-021 escena worker | ✅ main | merge 5979951 + 85a4f70 | Etapa `scene` registrada (opcional, peso 3; track bajó a 47). **Correr `supabase/migrations/0003_session_scene.sql`**. Ejes: (X, Z) three = (x, y), `rotation.y = -heading`. Escena de 10 jugadores × 90 s ≈ 3 MB (considerar gzip). `CAMERA_H_M = 6` es un supuesto |
| CS-023 avatar guiado | ✅ main | merge a7da894 | En la cancha usar `buildCharacter(spec, { shared: true })`, sin reveal ni rim por jugador. `sampleScene` da null en huecos > 0.5 s: ocultar el avatar. En live, acotar t a `frames.at(-1).t`. Nits: JSDoc duplicado de `heading` en driven.ts:15 |

**Siguiente:** CS-022 y CS-025 (resto de la ola 4.2), luego CS-024 y 027, CS-026 y CS-013 (hay un `/demo` provisional en main).
**Ola 5:** CS-016, e2e en la producción de Vercel. **Ola 6:** CS-017, video demo.

**Máquina Windows:** `uv` va instalado con pip de Python 3.13 en `%APPDATA%\Python\Python313\Scripts` (hay que agregarlo al PATH). Antes de `tsc` hay que correr `npx next typegen`. `avatar_lab_renders_canvas_without_console_errors` falla a veces en la primera corrida en frío (pasa al repetir). Los worktrees están en `.claude/worktrees/`.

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

- ✅ Todas las variables de `web/.env.local` y `worker/.env` tienen valor, y `WORKER_TOKEN` coincide en ambos (verificado sin leerlo).
- Confirmar que se ejecutaron en el SQL editor de Supabase `supabase/migrations/0001_init.sql` y `0002_worker_bucket.sql`, y que están activados los anonymous sign-ins.
- Dar el OK para subir las env a Vercel (`bash scripts/vercel-env.sh`; prueba antes con `--dry-run`).
- Assets de la demo: una foto propia de cuerpo entero y un video de 30–90 s con cámara fija en una cancha, en `~/Downloads/usports-assets/`.

## Notas técnicas que importan

- **Structured outputs:** se quitan minLength, maxLength, pattern, format, minimum, maximum, exclusive*, multipleOf, uniqueItems, maxItems, minItems > 1, $schema e $id; `const` pasa a `enum`. Ver `docs/CLAUDE_API.md`.
- **Vercel Hobby:** 300 s por invocación y body de 4.5 MB. Las subidas van del navegador a una signed URL de Supabase. El worker corre como contenedor (CS-019) y tiene plan B con un túnel desde la Mac.
- **Buckets:** `videos` solo acepta video, `worker` es privado y solo acepta JSON, y `highlights` y `share` son públicos y escritos solo por el service role.
- **Preview redirect de Supabase:** `https://usports-*-martinezcastillodylan06-9713.vercel.app/**`.
