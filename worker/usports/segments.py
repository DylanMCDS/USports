"""CS-048: ingreso único de tramos de cámara, ordenados por tiempo.

Lo usan la cámara fija (`record_from`) y la estación de respaldo de CS-055 (`add_segment`). Quien procesa toma el
más antiguo con `take` y lo cierra con `done`, que lo borra del bucket privado `videos`.

La grabación está apagada por defecto (`--record-segments`): sin ella no se escribe video a disco ni se sube nada,
el ingreso solo ordena en memoria lo que le entreguen.
"""

from __future__ import annotations

import argparse
from bisect import insort
from collections.abc import Callable, Iterable, Iterator
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
import logging
import os
from pathlib import Path
import tempfile
import threading
import time

import cv2
import numpy as np

log = logging.getLogger(__name__)

VIDEO_BUCKET = "videos"  # privado; la RLS solo deja a un jugador leer su carpeta `{uid}/`, nunca `courts/`
SEGMENT_S = 10.0
FPS_SAMPLE = 15
MAX_PENDING = 30  # tramos sin procesar por cancha; al pasarse, se borra el más viejo
_EXT = {"video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm"}


@dataclass(order=True)
class Segment:
    t0: float  # segundos epoch del primer cuadro
    court_id: str = field(compare=False)
    data: bytes | list[np.ndarray] = field(compare=False, repr=False)
    path: str | None = field(default=None, compare=False)  # ruta en `videos`; None si no se grabó


class _Writer:
    """MP4 temporal: se escribe cuadro por cuadro (no se juntan cuadros crudos en memoria) y se borra al leerlo."""

    def __init__(self, frame: np.ndarray, fps: float, tmp_dir) -> None:
        fd, name = tempfile.mkstemp(suffix=".mp4", dir=tmp_dir)
        os.close(fd)
        self.path = Path(name)
        h, w = frame.shape[:2]
        self._video = cv2.VideoWriter(name, cv2.VideoWriter_fourcc(*"mp4v"), fps, (w, h))

    def write(self, frame: np.ndarray) -> None:
        self._video.write(frame)

    def read(self) -> bytes:
        self._video.release()
        data = self.path.read_bytes()
        self.path.unlink()
        return data

    def discard(self) -> None:
        self._video.release()
        self.path.unlink(missing_ok=True)


class SegmentStore:
    def __init__(
        self,
        client=None,
        *,
        record: bool = False,
        segment_s: float = SEGMENT_S,
        max_pending: int = MAX_PENDING,
        submit: Callable[[Callable[[], None]], object] | None = None,
        wall: Callable[[], float] = time.time,
        tmp_dir=None,
    ) -> None:
        self.record = record and client is not None
        self.segment_s, self.max_pending, self.wall, self.tmp_dir = segment_s, max_pending, wall, tmp_dir
        self._bucket = client.storage.from_(VIDEO_BUCKET) if self.record else None
        self._pending: dict[str, list[Segment]] = {}
        self._lock = threading.Lock()
        self._pool = None
        if self.record and submit is None:
            # un solo hilo: la subida no frena a la cámara y el borrado de un tramo nunca le gana a su subida
            self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="segments")
            submit = self._pool.submit
        self._submit = submit

    def add_segment(
        self,
        court_id: str,
        t0: float,
        data: bytes | list[np.ndarray],
        *,
        content_type: str = "video/mp4",
        fps: float = 30.0,
    ) -> Segment:
        """`data`: el archivo ya codificado (bytes) o sus cuadros BGR."""
        segment = Segment(t0=float(t0), court_id=court_id, data=data)
        if self.record:
            if not isinstance(data, bytes):
                writer = _Writer(data[0], fps, self.tmp_dir)
                for frame in data:
                    writer.write(frame)
                segment.data, content_type = writer.read(), "video/mp4"
            ext = _EXT.get(content_type.split(";")[0].strip(), "mp4")
            segment.path = f"courts/{court_id}/segments/{int(round(t0 * 1000))}.{ext}"
            self._upload(segment.path, segment.data, content_type)
        with self._lock:
            queue = self._pending.setdefault(court_id, [])
            insort(queue, segment)
            dropped = queue[: -self.max_pending]
            del queue[: -self.max_pending]
        for old in dropped:
            log.warning("tramo sin procesar descartado (cancha %s, t0=%.0f)", court_id, old.t0)
            self.done(old)
        return segment

    def record_from(
        self, court_id: str, frames: Iterable[tuple[float, np.ndarray]]
    ) -> Iterator[tuple[float, np.ndarray]]:
        """Deja pasar `(t, cuadro)` de la cámara y, solo al grabar, los corta en tramos de `segment_s`."""
        if not self.record:
            yield from frames
            return
        writer: _Writer | None = None
        head: list[tuple[float, np.ndarray]] = []  # primeros cuadros del tramo: dan el fps real
        t0: float | None = None
        fps = 30.0

        def open_writer() -> _Writer:
            nonlocal fps
            if len(head) > 1 and head[-1][0] > head[0][0]:
                fps = (len(head) - 1) / (head[-1][0] - head[0][0])
            out = _Writer(head[0][1], fps, self.tmp_dir)
            for _, image in head:
                out.write(image)
            head.clear()
            return out

        try:
            for t, frame in frames:
                now = self.wall()
                if t0 is not None and now - t0 >= self.segment_s - 1e-6:
                    self._flush(court_id, t0, writer or open_writer())
                    writer, t0 = None, None
                if t0 is None:
                    t0 = now
                if writer is None:
                    head.append((t, frame))
                    if len(head) >= FPS_SAMPLE:
                        writer = open_writer()
                else:
                    writer.write(frame)
                yield t, frame
            if t0 is not None:
                self._flush(court_id, t0, writer or open_writer())
                writer = None
        finally:
            if writer is not None:  # corte a la mitad: no queda video en disco
                writer.discard()

    def pending(self, court_id: str) -> list[Segment]:
        with self._lock:
            return list(self._pending.get(court_id, []))

    def take(self, court_id: str) -> Segment | None:
        """Saca el tramo más antiguo; llama `done` cuando termines de procesarlo."""
        with self._lock:
            queue = self._pending.get(court_id)
            return queue.pop(0) if queue else None

    def done(self, segment: Segment) -> None:
        if segment.path and self._bucket is not None:
            self._safely("borrar", lambda path=segment.path: self._bucket.remove([path]))

    def close(self) -> None:
        """Al apagar: borra lo que quedó sin procesar, para que no se acumule video de la cancha."""
        for court_id in list(self._pending):
            while (segment := self.take(court_id)) is not None:
                self.done(segment)
        if self._pool is not None:
            self._pool.shutdown(wait=True)

    def _flush(self, court_id: str, t0: float, writer: _Writer) -> None:
        self.add_segment(court_id, t0, writer.read())

    def _upload(self, path: str, data: bytes, content_type: str) -> None:
        options = {"content-type": content_type, "upsert": "true"}
        self._safely("subir", lambda: self._bucket.upload(path, data, options))

    def _safely(self, what: str, call: Callable[[], object]) -> None:
        def job() -> None:
            try:
                call()
            except Exception as e:  # noqa: BLE001 - una caída de red no tumba la cámara
                log.warning("no se pudo %s un tramo: %s", what, type(e).__name__)

        self._submit(job)


def add_arguments(parser: argparse.ArgumentParser) -> None:
    """Para `court_live.py`: la grabación continua solo existe si se pide."""
    parser.add_argument(
        "--record-segments",
        action="store_true",
        help="graba la cámara por tramos en el bucket privado `videos` (apagado por defecto)",
    )
