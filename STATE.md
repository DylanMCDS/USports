# STATE

Phase: execution
Updated: 1797050200
AVAILABLE: CS-016 CS-017 CS-030 CS-031 CS-034 CS-038 CS-041 CS-046 CS-047 CS-048 CS-049 CS-050 CS-051 CS-052 CS-053 CS-054 CS-055 
CLAIMED: CS-029 CS-033 CS-037 CS-056 CS-057 
BLOCKED: -
REVIEW: CS-026 CS-027 CS-036 CS-042 
INTEGRATED: CS-013 CS-022 CS-024 CS-025 CS-028 CS-032 CS-035 CS-039 CS-040 CS-043 CS-044 CS-045 
CANCELLED: -

Claims (first 24; status --task ID shows detail):
CS-026 | REVIEW | sebastian-3 | until 1797064228
CS-027 | REVIEW | cs027-fix-1 | until 1797062581
CS-029 | CLAIMED | jaavrj-3 | until 1797052323
CS-033 | CLAIMED | dylan-1 | until 1797052871
CS-036 | REVIEW | sebastian-2 | until 1797057685
CS-037 | CLAIMED | sebastian-4 | until 1797052784
CS-042 | REVIEW | dylan-martinez-1 | until 1797062677
CS-056 | CLAIMED | sebastian-1 | until 1797052571
CS-057 | CLAIMED | dylan-2 | until 1797052894

Blockers: BLOCKED tasks; use status --task ID --summary.
Current decisions (last 5):
- 1797048129 | extend CS-042 | dylan-martinez-1 | +web/src/components/summary/SummaryView.tsx | Why: La vista pública necesita montarse en la ruta para su test (ticket: «CS-038 d
- 1797049828 | CS-026 | Fuentes inyectables en window (Realtime, check-ins, Wake Lock) para pruebas | Why: Los tests no llaman a la red y CS-028 se conecta sin tocar la pantalla
- 1797049965 | plan --amend | Dylan-Martinez/Dylan-Martinez | amended: CS-033 Paths: web/src/lib/claude/recorded.ts, web/src/lib/claude/recorded.test.ts, web/src/app/api/avatar/rou
- 1797050084 | CS-037 | reglas como dataclass BadgeRule con rule en texto | Why: Badge del contrato no admite campo rule
- 1797050092 | CS-057 | follow-up of CS-044 by dylan-martinez-1: «Estás en cancha»: el acento del título no queda tapado por la escena 3D | Why: same Paths, no scope change

Global next step: available P0; else review PRs, tests, demo, rehearsal.
Why: bounded snapshot to resume without rereading history.
