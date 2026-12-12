"""CS-027: fuente de cuadros en vivo (RTSP, webcam o archivo en bucle) con reconexión.

Solo lee: nunca escribe video ni imágenes a disco. Genera `(t_captura, frame_bgr)` con `t` del reloj monotónico.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
import logging
import time

import cv2
import numpy as np

log = logging.getLogger(__name__)

BACKOFF_START_S = 0.5
BACKOFF_MAX_S = 8.0


def parse_source(source) -> int | str:
    """'0' → índice de webcam 0; cualquier otra cosa (rtsp://…, ruta) se queda como texto."""
    if isinstance(source, int):
        return source
    s = str(source).strip()
    return int(s) if s.isdigit() else s


def is_file(source) -> bool:
    s = parse_source(source)
    return isinstance(s, str) and "://" not in s


def frames(
    source,
    *,
    opener: Callable = cv2.VideoCapture,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
    loop: bool | None = None,
    pace: bool = True,
    max_failures: int | None = None,
) -> Iterator[tuple[float, np.ndarray]]:
    """Cuadros de la cámara para siempre.

    - Cámara (RTSP o webcam): si la lectura falla, libera, espera con backoff exponencial y reconecta.
    - Archivo (para probar): vuelve al cuadro 0 al terminar (`loop`) y, con `pace`, respeta su fps como si
      fuera una cámara.
    `max_failures` corta tras N reconexiones fallidas seguidas (None = nunca).
    """
    src = parse_source(source)
    file_src = is_file(src)
    loop = file_src if loop is None else loop
    backoff, failures = BACKOFF_START_S, 0
    while True:
        cap = opener(src)
        try:
            if not cap.isOpened():
                raise ConnectionError(f"no se pudo abrir la fuente: {source}")
            if not file_src:
                cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)  # cuadro más reciente: no acumular cola en el decodificador
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 0) or 30.0
            next_t = clock()
            empty_rewinds = 0
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    if file_src and loop and empty_rewinds < 2:
                        empty_rewinds += 1
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                        continue
                    raise ConnectionError(f"se perdió la fuente: {source}")
                empty_rewinds = 0
                backoff, failures = BACKOFF_START_S, 0
                if file_src and pace:
                    wait = next_t - clock()
                    if wait > 0:
                        sleep(wait)
                    next_t = max(next_t, clock() - 1.0) + 1.0 / fps
                yield clock(), frame
        except ConnectionError as e:
            if file_src and not loop:
                return
            failures += 1
            if max_failures is not None and failures > max_failures:
                raise
            log.warning("%s; reintento en %.1f s", e, backoff)
        finally:
            cap.release()
        sleep(backoff)
        backoff = min(backoff * 2, BACKOFF_MAX_S)
