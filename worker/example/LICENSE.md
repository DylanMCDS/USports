# Licencia del paquete de ejemplo

**Datos de ejemplo (`demo_data: true`).** Todo el contenido de esta carpeta es **sintético**: lo genera
`make_synthetic.py` con figuras dibujadas. No aparece ninguna persona real, así que no hace falta permiso de imagen.
Se publica bajo la misma licencia que el repositorio.

- `tracks.json` sale de las posiciones conocidas del generador, no de un detector (no es salida real de CS-007).
- `avatar_spec.json` es el de `worker/tests/fixtures/avatar_spec.json`, no una grabación de Claude.

**Pendiente (tarea de humano):** reemplazar `photo.jpg` y `video.mp4` por material real de una cancha, con el permiso
escrito de quien aparece o con un video de licencia libre, y regenerar `corners.json`, `tracks.json` y `avatar_spec.json`.
Hasta entonces las cifras del ejemplo no son resultados medidos.
