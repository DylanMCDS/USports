# Shared-file owners

One writer per shared file. Others ask the owner with `uak msg ID --kind request`. Patterns are relative, with no spaces; directories end in `/`.
An owner is not a prerequisite for everyone: consumers work on published contracts and mocks. To transfer ownership, open a PR to main.

USports: los archivos compartidos (lockfiles `web/package-lock.json` y `worker/uv.lock`, `contracts/`, `web/DESIGN.md`, `supabase/migrations/`) los crearon tickets ya integrados (CS-001 a CS-003). No tienen tarea dueña en este backlog: solo el orquestador los cambia en `main`. Quien necesite una dependencia o un cambio de contrato lo pide con `uak msg --kind request` y lo anota en su reporte.

| Pattern | Owner task |
|---|---|
| supabase/migrations/0004_court_events.sql | CS-028 |
| supabase/migrations/0005_session_match.sql | CS-035 |
| supabase/migrations/0006_court_camera.sql | CS-048 |
| supabase/migrations/0007_photo_turns.sql | CS-051 |
| contracts/session_metrics.schema.json | CS-036 |
| web/src/lib/contracts/ | CS-036 |
| contracts/avatar_spec.schema.json | CS-077 |
| contracts/court_scene.schema.json | CS-074 |
