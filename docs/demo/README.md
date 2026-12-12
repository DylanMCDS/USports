# Video demo (CS-017)

1. `PLAYER_PHOTO=/ruta/foto-cuerpo-entero.jpg scripts/record-demo/record.sh [URL_PRODUCCION]` graba cada escena sobre producción (sin mocks) en `/tmp/usports-record`.
2. (Opcional) deja el reel del resumen como `/tmp/usports-record/reel.mp4`: se añade al final.
3. `scripts/record-demo/build.sh` edita todo (1080p, títulos, fundidos, proceso en vivo acelerado) y escribe `docs/demo/usports-demo.mp4`.

La foto debe ser de una persona de cuerpo entero que dio su permiso: `/api/avatar` rechaza figuras sintéticas.
