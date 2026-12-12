"""CS-055: estación de respaldo. Un celular o laptop (`/court/[courtId]/camera`) hace de cámara fija.

El navegador sube tramos de ~2 s al bucket privado `videos`, en `courts/{courtId}/station/{t0_ms}.{ext}`. Aquí se
leen en orden, se meten al mismo ingreso que la cámara fija (`SegmentStore.add_segment`, CS-048) y se exponen como
`(t_captura, frame_bgr)`, igual que `live_source.frames` (`--source station:<courtId>`).

Cada tramo se borra del bucket en cuanto se lee: el video no se guarda. Un tramo roto se descarta sin tumbar la fuente.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
import logging
import os
from pathlib import Path
import re
import tempfile
import time

import cv2
import numpy as np

from .segments import SegmentStore

log = logging.getLogger(__name__)

PREFIX = "station:"
POLL_S = 0.5
DEFAULT_FPS = 30.0
_COURT_ID = re.compile(r"^[a-z0-9][a-z0-9_-]{0,39}$", re.IGNORECASE)
_NAME = re.compile(r"^(\d+)\.(webm|mp4|mov|avi)$")
_CONTENT_TYPE = {"webm": "video/webm", "mp4": "video/mp4", "mov": "video/quicktime", "avi": "video/x-msvideo"}


def parse_station(source) -> str | None:
    """'station:demo-court' → 'demo-court'; cualquier otra fuente (o una cancha inválida) → None."""
    s = str(source).strip()
    if not s.startswith(PREFIX):
        return None
    court_id = s[len(PREFIX) :]
    return court_id if _COURT_ID.match(court_id) else None


def folder(court_id: str) -> str:
    return f"courts/{court_id}/station"


def _pending(bucket, court_id: str) -> list[tuple[float, str, str]]:
    """`(t0_s, ruta, extensión)` de lo subido, del más antiguo al más nuevo."""
    found = []
    for item in bucket.list(folder(court_id)) or []:
        m = _NAME.match(str(item.get("name", "")))
        if m:
            found.append((int(m.group(1)) / 1000.0, f"{folder(court_id)}/{m.group(0)}", m.group(2)))
    return sorted(found)


def _decode(data: bytes, ext: str, tmp_dir) -> tuple[float, list[np.ndarray]]:
    """OpenCV solo lee archivos: va a un temporal que se borra de inmediato."""
    fd, name = tempfile.mkstemp(suffix=f".{ext}", dir=tmp_dir)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
        cap = cv2.VideoCapture(name)
        try:
            fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
            if not 1.0 <= fps <= 120.0:  # MediaRecorder/WebM no siempre declara el ritmo
                fps = DEFAULT_FPS
            out = []
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                out.append(frame)
            return fps, out
        finally:
            cap.release()
    finally:
        Path(name).unlink(missing_ok=True)


def frames(
    court_id: str,
    storage,
    *,
    store: SegmentStore | None = None,
    clock: Callable[[], float] = time.monotonic,
    sleep: Callable[[float], None] = time.sleep,
    pace: bool = True,
    poll_s: float = POLL_S,
    idle_polls: int | None = None,
    tmp_dir=None,
) -> Iterator[tuple[float, np.ndarray]]:
    """Cuadros de la estación, en orden de tramo. `storage`: el bucket `videos` (`list`, `download`, `remove`).

    Sin tramos nuevos espera `poll_s`; `idle_polls` corta tras N sondeos vacíos seguidos (None = nunca).
    """
    store = store or SegmentStore()
    last_t, idle = clock() - 1.0 / DEFAULT_FPS, 0
    while True:
        try:
            queued = _pending(storage, court_id)
        except Exception as e:  # noqa: BLE001 - una caída de red no tumba la fuente
            log.warning("no se pudo listar la estación (%s); reintento", type(e).__name__)
            queued = []
        if not queued:
            idle += 1
            if idle_polls is not None and idle >= idle_polls:
                return
            sleep(poll_s)
            continue
        idle = 0
        for t0, path, ext in queued:
            try:
                data = storage.download(path)
            except Exception as e:  # noqa: BLE001 - se reintenta en el siguiente sondeo
                log.warning("no se pudo leer un tramo de la estación (%s)", type(e).__name__)
                break  # sin saltarse el orden: el siguiente sondeo empieza otra vez por éste
            try:
                storage.remove([path])  # el video no se guarda: se borra en cuanto se leyó
            except Exception as e:  # noqa: BLE001
                log.warning("no se pudo borrar un tramo de la estación (%s)", type(e).__name__)
            store.add_segment(court_id, t0, data, content_type=_CONTENT_TYPE[ext])
            segment = store.take(court_id)
            try:
                fps, images = _decode(segment.data, ext, tmp_dir) if segment else (DEFAULT_FPS, [])
            finally:
                if segment:
                    store.done(segment)
            if not images:
                log.warning("tramo de la estación ilegible (t0=%.0f); descartado", t0)
                continue
            dt = 1.0 / fps
            start = max(clock(), last_t + dt)
            for i, image in enumerate(images):
                t = start + i * dt
                if pace and (wait := t - clock()) > 0:
                    sleep(wait)
                last_t = t
                yield t, image
