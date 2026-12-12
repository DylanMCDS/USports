# Montaje del stand en Utopia

## Piezas

| Pieza | Detalle |
|---|---|
| TV | Navegador a pantalla completa en `https://<URL_PRODUCCION>/court/demo-court/tv` (modo kiosco, sin suspensión de pantalla). |
| QR impreso | Imprimir el QR de `/court/demo-court/qr` en tamaño A4 como mínimo, con la URL escrita debajo por si no escanea. Pegado a la altura de los ojos, sin brillo. |
| Mac del worker | Con `worker/.env` y `web/.env.local` ya puestos (nunca en el repo). Corre el worker con `scripts/worker-tunnel.sh` (CS-019): MPS, mucho más rápido que Vercel, y túnel `cloudflared`. Copiar la URL impresa a `WORKER_URL` en Vercel y redeplegar. Enchufada a la corriente. |
| Red | Hotspot del celular de un compañero como principal si el wifi de Utopia es inestable; el wifi del lugar como respaldo. Probar subida de un video antes de abrir el stand. |
| Celular de demo | Real, con cámara; sesión del navegador limpia. |
| Cámara fija (opcional) | Solo si se usa el modo en vivo: trípode alto, 4 esquinas en cuadro, sin contraluz, calibrada (`docs/LIVE.md`). Arranque: `cd worker && uv run python scripts/court_live.py --court demo-court --source <fuente>`. |

## Checklist antes de abrir

1. `bash scripts/demo-check.sh --worker-url <URL_WORKER>` en verde (variables, worker, migración, buckets, modelo).
2. `WORKER_URL` apunta al túnel; `GET <worker>/health` responde 200.
3. La TV muestra «Repetición» o «En vivo · ~3 s» sin pantallazo negro.
4. El QR abre el check-in en el celular de demo.
5. Pasar la demo completa una vez (ver `ensayo.md`).

## Plan B (en este orden)

1. **Demo por subida** (`/demo`): subir `worker/example/photo.jpg` y `worker/example/video.mp4`, ajustar las 4 esquinas y pulsar **Analizar**. No necesita la cámara fija. Si Vercel no alcanza a procesar, el worker de la Mac por túnel.
2. **Modo repetición**: la TV reproduce en bucle la última sesión `ready` de la cancha. Mostrar el resumen de esa sesión (`/s/<id>`).
3. **Video grabado** de CS-017: `docs/demo/usports-demo.mp4`, abierto de antemano en un reproductor local (no depende de red). Nota: la versión actual dura más de lo que pedía CS-017 (60-120 s); si sigue así, cortar al presentar.

Pasar al siguiente nivel en cuanto el actual falle una vez: no insistir frente al jurado.
