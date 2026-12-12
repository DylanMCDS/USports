# PROJECT · Utopia · USports (sprint mode)

> Filled in by `/uak-setup` with the human at minute 0. uak reads the flat fields of the last block from
> the remote `main`, so a stale worktree can never change permissions.

## Event
| Field | Value |
|---|---|
| Event / challenge | Utopia · se presenta en persona (sin URL ni plataforma de entrega) |
| Start | 2026-12-11 10:50 America/Mexico_City |
| Official deadline | 2026-12-12 23:59 America/Mexico_City · entrega: demo en persona (repo DylanMCDS/USports, web en Render https://usports-m0gs.onrender.com, worker en la Mac con túnel; Vercel ya no se usa) |
| Freeze | sáb 2026-12-12 24:00 CDMX (`Freeze-Epoch: 1797141600`) · esqueleto andando: vie 12:50 · video plan B v1: sáb 05:24 |
| Clean rehearsal / plan B | sáb 21:59 |
| Internal submission | sáb 22:59 |
| Humans | Dylan, Javier (JaavRJ), Sebastián, Jorge · sin roles fijos · presentan en persona todo el equipo |
| Agents | máx. 2 por humano (`wt new ID` les asigna identidad) · orquestador Opus en la Mac/PC de Javier |
| Machines | laptops Windows y Mac · puertos ocupados: 3000 (web), 8000 (worker), 3190-3199 (Playwright por agente, `PW_PORT`) |

## Official rubric (weights sum to 100)
| ID | Criterion | Weight | Evidence in the demo |
|---|---|---:|---|
| C1 | Sin rúbrica oficial: se juzga la demo en persona. Prioridad: experiencia y efecto wow (`web/DESIGN.md`) | 100 | demo de punta a punta: QR → avatar → cancha → resumen + TV |

## Event rules
| Topic | Confirmed rule | Source |
|---|---|---|
| AI use / prior code | Permitido; el código previo del repo es nuestro | equipo |
| Data and licenses | Fotos y video propios; nunca rasgos sensibles ni identidad de invitados | `docs/PLAN.md` |
| Format and video limits | Presentación en persona; video plan B sin límite oficial | equipo |

## Plan B
- A video of the whole flow at `docs/demo/` (v1 at T−50%, final at T−2 h). Use it if la red, la cámara, Supabase o la Claude API fallan.

## Executable config
A human sets `yes`. A missing field means `no`.

```text
Mode: sprint
Backlog-Proposed-Epoch: 1797010247
Backlog-Approved: yes
Autonomy: yes
Auto-Merge: yes
Review-Mode: claims
Plan-Channel: claims
Freeze-Epoch: 1797141600
Lease-Seconds: 2700
Review-Lease-Seconds: 14400
Events-Per-Session: 100
Checkpoint-Percent: 60
Merge-Lease-Seconds: 1800
Merge-Wait-Seconds: 180
Max-Parallel-Subagents: 4
Opus-Subagents-Per-Session: 3
Pace: auto
Subagent-Hard-Cap: 6
Strong-Hard-Cap: 3
Subagents-Per-Session: 40
Subagents-Per-Machine: 8
Subagent-Burst-Per-Minute: 6
Max-Worktree-Agents: 6
Blackbox: on
Additive-Paths: docs/shots/, .uak-shots/
Merge-Engine-Checks: gates
```
