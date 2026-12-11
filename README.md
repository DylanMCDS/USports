# USports

Escanea el QR, conviértete en avatar, juega y recibe tu resumen tipo Strava.

Plan: docs/PLAN.md · Diseño: web/DESIGN.md

## Arranque

```
make setup   # uv sync + npm install + playwright chromium
cp web/.env.example web/.env.local && cp worker/.env.example worker/.env
make dev     # web :3000 + worker :8000
make test
bash scripts/smoke.sh
```
