# Desplegar el worker (CS-019)

> **Hoy el worker corre en la Mac** con `scripts/worker-tunnel.sh` (sección 2) y la web en **Render**. El contenedor de Vercel de la sección 1 es histórico: ya no se usa.

El worker corre como contenedor en un proyecto de Vercel separado (`usports-worker`, Root Directory `worker`).
Plan B de la demo: el worker en la Mac (MPS) detrás de un túnel de Cloudflare.

## 1. Vercel (contenedor, histórico: ya no se usa)

Ejecutar desde la raíz del repo, en este orden:

```bash
npx -y vercel@69.0.0 project add usports-worker --scope martinezcastillodylan06-9713
cd worker
npx -y vercel@69.0.0 link --yes --project usports-worker --scope martinezcastillodylan06-9713
# Root Directory = worker: ya es el directorio enlazado; si el proyecto se enlazó desde la raíz, fijarlo en
# Settings > General > Root Directory = worker
for k in SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY ANTHROPIC_API_KEY WORKER_TOKEN; do
  npx -y vercel@69.0.0 env add $k production --scope martinezcastillodylan06-9713   # pega el valor cuando lo pida
done
npx -y vercel@69.0.0 deploy --prod --scope martinezcastillodylan06-9713
```

- `WORKER_TOKEN` debe ser el mismo valor en la web (la web llama al worker desde su servidor con `Authorization: Bearer`).
- Build: `worker/Dockerfile.vercel` (python:3.12-slim + ffmpeg + uv, usuario no root `worker`, escucha en `$PORT`, por defecto 80).
- Luego en el proyecto web: `WORKER_URL=https://<dominio-del-worker>`.
- Plan Hobby: 300 s por invocación y 1 vCPU; con Pro, `maxDuration` 800 y se puede subir `Deps.time_budget_s`.
- En Vercel (`VERCEL` definida) `POST /sessions/{id}/process` corre en modo sync y responde `outcome`; la web reintenta
  el POST mientras `outcome == "yielded"` hasta `ready`.
- Verificación: `curl https://<dominio>/health` -> `{"ok":true,"service":"worker"}`; cualquier otra ruta sin token -> 401.

### Imagen y torch

`uv.lock` resuelve `torch` desde PyPI; en Linux eso arrastra ruedas CUDA (`nvidia-*`, `cuda-*`, `triton`: varios GB).
Para no cambiar dependencias del desarrollo local, el Dockerfile exporta el lock (`uv export`), descarta
`nvidia-*`/`cuda-*`/`triton`/`torch`/`torchvision` e instala `torch==2.15.0` y `torchvision` CPU desde
`https://download.pytorch.org/whl/cpu` (comprobado que existen las ruedas cp312 manylinux x86_64). Los pesos
(`yolo11n-pose.pt`, `yolo11n.pt`) se descargan durante el build a `/app/models`. Docker no está instalado en la Mac
de desarrollo, así que la imagen no se construyó localmente: el primer build real es el de Vercel (revisar el log).
Estimación del tamaño: ~1.5 GB (torch CPU ~200 MB + opencv/scipy/ultralytics + base slim + ffmpeg).

## 2. Worker en la Mac con túnel (lo que se usa hoy)

```bash
brew install cloudflared      # una vez
scripts/worker-tunnel.sh      # levanta uvicorn :8000 + cloudflared y imprime https://xxxx.trycloudflare.com
```

Después, en Render (`courtside-web` > Environment) cambiar `WORKER_URL` por la URL impresa y hacer Manual Deploy. El
`WORKER_TOKEN` de `worker/.env` debe coincidir con el de la web. Con MPS el video no necesita tramos.

## 3. Presupuesto de tiempo y tramos

`usports/budget.py::plan_tracking(frame_count, fps, time_left_s, device)` elige `stride` e `imgsz`:

- objetivo = min(240 s, time_left - 20 s); se prueba imgsz 640 con stride de `ceil(fps/10)` a `ceil(fps/5)`, luego imgsz 512 y 416;
- video de 90 s a 30 fps en CPU (3 fps a 640): stride 4, imgsz 640, 675 frames, ~225 s estimados;
- con 240 s restantes: stride 5 (180 s); con 160 s: imgsz 512; con 100 s: imgsz 416; si no cabe: por tramos (stride 5, imgsz 640);
- MPS (20 fps): stride 3, 45 s.

`usports.tracking.stage` es reanudable: guarda `track_progress` (stride, imgsz, `next_frame`, muestras) en los artifacts
(`state.json` en el bucket privado `worker`), cede con `StageYield` cuando `ctx.time_left()` baja de 8 s y, al continuar,
usa un tracker nuevo (ids desplazados) y el stitching de ids sobre todo el resultado reconecta a los jugadores en el límite.

## 4. Tiempos medidos (esta Mac, M-series)

Clip sintético 30 s, 1280x720, 30 fps (900 frames), `track_video` con pose + balón, imgsz 640, stride 3 (300 frames):

| Dispositivo | Frames/s | s por minuto de video (stride 3) |
|---|---|---|
| CPU, 1 hilo (`torch.set_num_threads(1)`) | 8.4 | 71 s |
| MPS | 17.1 | 35 s |

El clip sintético (rectángulos) casi no produce detecciones, así que el coste de postproceso es menor que con gente
real (medición previa con video real: CPU 1 hilo ~10.8 fps). El vCPU de Vercel es bastante más lento que un núcleo
M-series: el presupuesto usa 3 fps a 640 como supuesto conservador (no medido). Con ese supuesto: 90 s de video ->
~225 s (stride 4), es decir ~150 s por minuto de video. Re-medir en Vercel tras el primer deploy y pasar
`measured_fps` a `plan_tracking` si difiere.

## 5. Etapas del pipeline (para el orquestador)

`track` (`usports.tracking:stage`) y `metrics` (`usports.metrics:stage`) quedan implementadas en CS-019.
La etapa `identify` (`usports.identify:stage`, CS-008) debe, cuando se integre `feat/cs-008`:

1. leer `ctx.artifacts["tracks"]`, `ctx.paths["video"]`, `ctx.paths.get("selfie")` (decodificar con cv2) y `ctx.player["avatar_spec"]`;
2. llamar `identify_player(video_path, tracks, selfie_bgr, avatar_spec)` (cliente de Claude por defecto);
3. escribir `ctx.artifacts["player_track_id"]` (primer id de `target_track_ids`, o `None`) y, si procede,
   `ctx.artifacts["target_track_ids"]` (lista completa) y actualizar `ctx.artifacts["tracks"]["target_track_ids"]`;
4. si no hay selfie ni avatar_spec, no fallar: usar el ranking por heurística (jugador más presente) y dejar `used_claude=False`.

`metrics.stage` acepta `player_track_id` o `target_track_ids` (o `tracks.target_track_ids`) y falla con un mensaje claro si no hay jugador.
