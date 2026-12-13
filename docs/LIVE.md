# Modo en vivo (CS-027)

La cámara fija de la cancha alimenta un worker local que trackea a todos los jugadores y publica la escena
por Supabase Realtime. La TV (`/court/[courtId]/tv`, CS-026) la anima con un búfer de 2 s.

**Objetivo:** de la cámara a la TV en menos de 5 s en una Mac con Apple Silicon (MPS).

## Dónde corre

En la Mac o en una PC junto a la cancha, **no en el servidor web (Render)**: el tracking necesita GPU (MPS/CUDA) y un proceso que
viva todo el partido. Basta con salida a internet hacia Supabase; no abre puertos.

## Cámara recomendada

- **Fija**: trípode o montaje en pared. Si la cámara se mueve, la calibración deja de valer.
- **Alta**: 3–5 m de altura, en una esquina o al centro de la banda, mirando hacia abajo.
- **Toda la cancha en cuadro**, con las 4 esquinas visibles y un margen para los jugadores que salen.
- 1080p a 25–30 fps. Una cámara IP con RTSP es lo más estable; una webcam USB sirve para ensayar.
- Sin contraluz: que el sol o los reflectores no queden frente al lente.

## Calibración de las 4 esquinas

La escena convierte píxeles a metros con una homografía de las 4 esquinas de la cancha.

1. Con la cámara ya fija, toma una foto y marca las 4 esquinas en el paso de calibración del modo demo (CS-013).
   Eso guarda `courts.calibration` (ver `contracts/calibration.schema.json`) para esa cancha.
2. El worker la lee al arrancar. Si la cámara se mueve, vuelve a calibrar y reinicia el worker.
3. Sin calibración usa una estimación por perspectiva: funciona, pero las distancias y velocidades son menos
   precisas (la escena lo dice en `method_notes`).

## Arranque en un comando

```bash
cd worker && uv run python scripts/court_live.py --court demo-court --source rtsp://usuario:clave@192.168.1.50/stream
```

`--source` acepta:

| Fuente | Ejemplo |
|---|---|
| Cámara IP (RTSP) | `rtsp://…/stream` |
| Webcam | `0` (índice de la cámara) |
| Video en bucle, para probar | `video.mp4` (se reproduce a su fps, como si fuera una cámara) |
| Celular o laptop como cámara (CS-055) | `station:demo-court` (abre `/court/demo-court/camera` en el celular) |

Opciones: `--imgsz 640` (más bajo = más rápido) y `--dry-run` (no publica; solo imprime cada chunk).
Necesita `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` en `worker/.env`. Se detiene con Ctrl+C.

Cada chunk deja una línea en el log (CS-072): cómo leerla está en «Prueba en vivo».

## Cómo funciona

1. `live_source.frames(source)` lee cuadros. Si la cámara se cae, reconecta con backoff de 0.5 s hasta 8 s.
   Un archivo vuelve al inicio al terminar.
2. Una sola instancia de YOLO11-pose + ByteTrack (`persist=True`) para toda la corrida: los `track_id` no se
   reinician entre ventanas.
3. Cada **1 s** se arma la escena (CS-021) sobre los últimos 3 s en memoria (un track se confirma tras 2 s en
   cancha) y se publican solo los cuadros nuevos.
4. **Si el cómputo se atrasa**, el worker sube el stride (procesa 1 de cada N cuadros) en vez de acumular cola.
   Cuando sobra tiempo, lo vuelve a bajar.
5. **Roster en vivo** (CS-022): consulta los check-ins de la cancha (sesiones `checked_in`/`recording`) cada
   3 s. Un jugador nuevo con check-in se identifica por apariencia y sale con su avatar; los demás son
   «Jugador N». `players[]` viaja cuando entra o cambia alguien y, además, cada 5 chunks para que una TV que se
   conecta tarde sepa quién es quién.

## Mensaje de Realtime

- Canal: `court:{courtId}`, broadcast público, evento `chunk`.
- Se publica por REST (`POST {SUPABASE_URL}/realtime/v1/api/broadcast`), sin websocket en el worker.
- Payload:

```json
{ "chunk": { "seq": 12, "t0": 12.0, "frames": [...], "players": [...] }, "latency_ms": 1180, "stride": 2 }
```

`chunk` cumple `court_scene_chunk` (`contracts/court_scene.schema.json`); `seq` crece de 1 en 1 y el cliente
detecta huecos. `latency_ms` va **al lado** del chunk porque el contrato no admite campos extra. Mide desde que el worker
**lee** el primer cuadro de la ventana hasta la publicación; la TV le suma su búfer para el indicador
«En vivo · ~N s». No incluye el retraso propio de la cámara ni el de la red: en RTSP el worker pide un búfer
de 1 cuadro (`CAP_PROP_BUFFERSIZE`) para no acumular atraso en el decodificador.

> Sin verificar contra un Supabase real: la publicación REST se probó solo con `--dry-run`. El formato del
> tópico (`court:{courtId}`, sin el prefijo `realtime:`) y la respuesta 202 salen de la documentación.

## Privacidad

**En modo vivo no se guarda video.** Los cuadros viven solo en memoria durante los ~3 s del búfer y no se
escriben a disco ni se suben. Solo se publican posiciones en la cancha, poses aproximadas y el avatar de cada
jugador. El test `never_writes_video_to_disk` lo vigila. La TV debe mostrar este aviso mientras está en vivo
(pantalla de CS-026).

## Pruebas

```bash
cd worker && uv run pytest -q tests/test_live.py
```

Usan una cámara sintética, un tracker falso con ids estables y un publicador en memoria, sin red ni modelos.

## Prueba en vivo

Guion para probar con una persona real antes de la demo.

### Dónde correrlo

- En la Mac (MPS) se procesan más cuadros.
- En una laptop con solo CPU no subas `--imgsz`: sube el stride y el tracker ve menos cuadros.
- Si `stride` llega a 8 (`MAX_STRIDE`), prueba `--imgsz 480`.

### Cámara

- DroidCam aparece como una webcam: `--source` lleva su índice (`0`, `1`, `2`…). Prueba con `--dry-run` hasta que
  `detectados` reaccione cuando alguien entra en cuadro.
- El worker no fija la resolución: elígela en DroidCam y no la cambies después de calibrar.
- Solo un programa a la vez puede usar la cámara: cierra las apps y pestañas que la tengan abierta.

### Calibración

1. Mide el área con cinta. Nunca uses medidas supuestas.
2. Con la cuenta del organizador, abre `/court/demo-court/setup`, marca las esquinas en este orden y guarda:
   `baseline_left`, `baseline_right`, `halfline_right`, `halfline_left`.
3. La página no pide medidas y, si la cancha no tenía, guarda 15 × 14 m. Ponlas en el editor SQL de Supabase:

   ```sql
   update public.courts
   set calibration = calibration || jsonb_build_object('width_m', <ancho_medido>, 'length_m', <largo_medido>)
   where id = 'demo-court' and calibration is not null;
   select calibration from public.courts where id = 'demo-court';
   ```

4. Si vuelves a marcar esquinas, recarga antes la página: así conserva las medidas guardadas.
5. No agregues margen: `Court.inside` ya acepta 1.5 m por fuera.
6. Reinicia el worker: lee la calibración solo al arrancar.

### Antes de empezar

1. Cierra las sesiones viejas de la cancha. Las que sigan `checked_in`/`recording` compiten en el emparejamiento
   por ropa. En el editor SQL de Supabase (afecta todas las activas de esa cancha):

   ```sql
   update public.sessions set status = 'failed', ended_at = now()
   where court_id = 'demo-court' and status in ('checked_in', 'recording');
   ```

2. Haz **un solo** check-in por QR, ya con la ropa que llevarás en cancha.
3. Arranca el worker guardando el log fuera del repositorio:

   ```bash
   cd worker && uv run python scripts/court_live.py --court demo-court --source 0 2>&1 | tee ~/usports-live.log
   ```

### Cómo leer la bitácora

```
chunk seq=4 cuadros=10 jugadores=1 detectados=7:9/11 publicados=7 identidad=7:USP-0001 stride=2 latencia=1200ms
match track=7 puntajes=USP-0001:0.812 mejor=0.812 paso=si asignado=USP-0001
```

(Valores de ejemplo.)

| Campo | Qué dice |
|---|---|
| `detectados` | Por id del tracker: en cuántos cuadros trackeados de la ventana salió (`7:9/11`). |
| `publicados` | Ids que van en el chunk, es decir, los que la TV dibuja. |
| `identidad` | `player_code`, `Jugador_N` (invitado) o `sin-identidad`. |
| `match track=` | Puntajes de `usports.roster` contra cada check-in. `paso=no`: no llegó a `MIN_MATCH_SCORE`. |

- En `detectados` pero no en `publicados`: el track aún no cumple `CONFIRM_S` (2 s dentro de la cancha, sobre los
  últimos `BUFFER_S` = 3 s), o sus pies quedan fuera del área calibrada.
- Ni en `detectados`: la cámara no lo ve (encuadre, luz, distancia).
- `puntajes=-`: no se leyó ningún check-in elegible.
- Las líneas `match` salen solo cuando aparece un id nuevo o cambian los check-ins.

### Criterio de aprobado

El jugador sale en ≥ 90 % de los chunks mientras está dentro, con un solo nombre, igual en la etiqueta 3D y en el
marcador. Para contar, con su código en lugar de `USP-0001`:

```bash
grep -c ' chunk seq=' ~/usports-live.log                      # chunks
grep ' chunk seq=' ~/usports-live.log | grep -c ':USP-0001'   # chunks con el jugador
```

Para ver con qué nombres salió cada track (debe ser uno solo):

```bash
grep -o 'identidad=[^ ]*' ~/usports-live.log | sort | uniq -c
```

Cuenta solo el tramo en que estuvo dentro (desde su primera aparición hasta que sale).

### Qué revisar en la TV

La TV no escribe nada en la consola. Abre las herramientas del navegador → Red → WS → Mensajes y busca los
mensajes `chunk`: `seq` debe crecer de 1 en 1 y `players` debe traer al jugador (llega al cambiar alguien y cada
`PLAYERS_EVERY` chunks).
