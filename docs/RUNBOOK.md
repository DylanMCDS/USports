# Runbook · levantar USports y correr la demo

Para correr la demo de punta a punta (foto + video de ejemplo -> `/demo` -> resumen -> TV de la cancha).
El paquete de ejemplo es sintético y está en `worker/example/` (foto, video, esquinas, licencia).

## Levantar todo y correr la demo en 3 comandos

Antes, una vez: `web/.env.local` y `worker/.env` con las claves de Supabase, Claude y `WORKER_TOKEN`
(mismo valor en ambos). El modelo YOLO se descarga solo la primera vez que el worker procesa un video.

```bash
# 1. Worker (API del pipeline) en :8000
cd worker && uv run uvicorn usports.api:app --port 8000

# 2. Web en :3000 (otra terminal)
cd web && npm run dev

# 3. Chequeo previo + abrir la demo (otra terminal)
bash scripts/demo-check.sh --worker-url http://127.0.0.1:8000 && open http://localhost:3000/demo
```

En `/demo`: sube `worker/example/photo.jpg`, revela el avatar, sube `worker/example/video.mp4`, ajusta las
cuatro esquinas de la cancha (ya vienen estimadas; `worker/example/corners.json` tiene las de referencia) y pulsa
**Analizar**. Al terminar te lleva al resumen (`/s/<id>`). La TV: `http://localhost:3000/court/demo-court/tv`.

En producción la web está en Render (https://usports-m0gs.onrender.com) y el worker en la Mac: el comando 1 es
`scripts/worker-tunnel.sh` y `WORKER_URL` de Render apunta a la URL del túnel (ver `docs/DEPLOY.md`).

## `scripts/demo-check.sh`

Comprueba, sin imprimir nunca el valor de un secreto (solo «definida» o «falta»):

| Comprobación | Qué hace | Necesita |
|---|---|---|
| Variables | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ANTHROPIC_API_KEY`, `WORKER_URL`, `WORKER_TOKEN` | entorno del proceso |
| Worker vivo | `GET <worker>/health` responde 200 | `--worker-url` o `WORKER_URL` |
| Migración | las tablas y columnas de `supabase/migrations` existen (`sessions.scene_path`, `sessions.match`, `court_event_log`...) | URL de Supabase + service role |
| Buckets | `selfies`, `videos`, `avatars`, `highlights`, `share`, `worker` | URL de Supabase + service role |
| Modelo YOLO | `yolo11n-pose.pt` y `yolo11n.pt` en `worker/models/` | `--models-dir` |

Lo que necesita credenciales se marca `omitido` si no están en el entorno. Salida: exit 0 si todo lo comprobado
está bien, 1 si algo falta o falla. Banderas: `--worker-url`, `--supabase-url`, `--models-dir`, `--skip
vars|worker|migration|buckets|yolo` (repetible; con un worker remoto los pesos viven en su imagen: `--skip yolo`).
El script lee solo el entorno: carga tus secretos con tu gestor antes de correrlo (no abre archivos de secretos).

## Verificación en producción

Esto lo corre una persona con los servicios reales (web en Render, worker en la Mac con túnel, Supabase y Claude reales).
Los tests locales no la sustituyen.

1. Chequeo del entorno (variables en el entorno del proceso; el worker es remoto, así que se omite YOLO local):

   ```bash
   bash scripts/demo-check.sh --worker-url https://<dominio-del-worker> --skip yolo
   ```

2. Recorrido completo sin mocks, contra la web desplegada:

   ```bash
   cd web && E2E_BASE_URL=https://<dominio-de-la-web> npx playwright test tests/e2e.spec.ts
   ```

   Sube la foto y el video de `worker/example/`, espera a que la sesión llegue a `ready` (hasta 20 min), comprueba
   métricas no nulas, reel reproducible y tarjeta compartible (PNG 1080x1920), y abre
   `/court/demo-court/tv` para ver esa sesión en la cancha virtual con jugadores y marcador.
   El video de ejemplo es H.264: el spec usa Google Chrome (`channel: "chrome"`; cámbialo con `E2E_CHANNEL`).
   Sin `E2E_BASE_URL` el mismo spec corre en modo local simulado (sin red).

3. A mano: `/demo` -> resumen -> compartir; y la TV en pantalla completa.

## Pruebas locales (sin red)

```bash
cd worker && uv run pytest -q tests/test_e2e.py          # pipeline sobre el video de ejemplo + demo-check.sh
cd web && npx playwright test tests/e2e.spec.ts          # recorrido completo con Supabase y Realtime simulados
```
