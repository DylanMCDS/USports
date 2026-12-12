# Video demo (CS-017)

1. `PLAYER_PHOTO=/ruta/foto-cuerpo-entero.jpg MATCH_VIDEO=/ruta/partido.mp4 scripts/record-demo/record.sh [URL_PRODUCCION]` (por defecto `E2E_BASE_URL`, la URL de producción) graba cada escena sobre producción (sin mocks) en `/tmp/usports-record`.
2. (Opcional) deja el reel del resumen como `/tmp/usports-record/reel.mp4`: se añade al final.
3. `scripts/record-demo/build.sh` edita todo (1080p, títulos, fundidos, proceso en vivo acelerado) y escribe `docs/demo/usports-demo.mp4`.

La foto debe ser de una persona de cuerpo entero que dio su permiso: `/api/avatar` rechaza figuras sintéticas.

`MATCH_VIDEO` (opcional) es el video del partido que se sube en la demo; por defecto `worker/example/video.mp4`.

4. `scripts/record-demo/fit.sh` deja el video en 60-120 s sin regrabar: acelera la espera de subida y el análisis, quita el fotograma blanco de la carga de la TV y recorta el final. Se corre una sola vez sobre el mp4 recién editado por `build.sh`.
