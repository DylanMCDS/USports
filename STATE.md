# STATE

Phase: execution
Updated: 1797105057
AVAILABLE: CS-030 CS-051 CS-052 CS-053 CS-054 
CLAIMED: CS-058 
BLOCKED: CS-017 CS-046 
REVIEW: -
INTEGRATED: (36; last 12) ... CS-047 CS-048 CS-049 CS-050 CS-055 CS-056 CS-057 CS-059 CS-060 CS-061 CS-062 CS-063 
CANCELLED: -

Claims (first 24; status --task ID shows detail):
CS-017 | BLOCKED | dylan-1 | until 1797107757
CS-046 | BLOCKED | jaavrj-2 | until 1797105045 (EXPIRED: release --expired --read-summary TOKEN)
CS-058 | CLAIMED | jaavrj-3 | until 1797106200

Blockers: BLOCKED tasks; use status --task ID --summary.
Current decisions (last 5):
- 1797103101 | CS-017 | dejar BLOCKED | Why: NEXT_PUBLIC_SUPABASE_URL de Render lleva sufijo /rest/v1
- 1797103500 | CS-058 | No se toca la aserción; se pide allow humano | Why: done rechaza cambiar pruebas existentes
- 1797103600 | deadline decision/CS-017-1797102577/1797103477 | REVERSIBLE_AND_LOG | Option: Grabar contra Render (https://usports-m0gs.onrender.com) en vez de Vercel; worker por t
- 1797103724 | CS-017 | dejar BLOCKED | Why: falla servidor al guardar calibracion
- 1797105057 | deadline lease/CS-046/1797105045 | REQUIRES_RECOVERY | Claim kept; read the summary and use release --expired --read-summary. No work is deleted.

Global next step: available P0; else review PRs, tests, demo, rehearsal.
Why: bounded snapshot to resume without rereading history.
