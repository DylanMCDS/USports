"""CS-048: estado de la cámara fija de una cancha.

`CameraMonitor` mira pasar los cuadros de `live_source.frames` y escribe cada 5 s un latido en
`courts.camera_status` y cada 30 s una miniatura en el bucket privado `worker`.

`courts` es de lectura pública: el estado solo lleva mensajes fijos para humanos, nunca texto de una excepción ni
la fuente. La URL de la cámara (con su usuario y contraseña) vive en `worker/.env`.
"""

from __future__ import annotations

from collections import deque
from collections.abc import Callable, Iterable, Iterator
from datetime import datetime, timezone
import logging
from pathlib import Path
import re
import threading
import time

import cv2
import numpy as np
from pydantic_settings import BaseSettings, SettingsConfigDict

log = logging.getLogger(__name__)

STATUS_EVERY_S = 5.0
THUMB_EVERY_S = 30.0
STALE_S = 3.0  # sin cuadros por más de esto = desconectada
THUMB_WIDTH = 480
NEVER_CONNECTED = "No se pudo conectar con la cámara. Revisa que esté encendida y en la misma red."
LOST = "Se perdió la señal de la cámara. Reconectando…"
_URL = re.compile(r"\b[a-zA-Z][\w+.-]*://\S+")


class CameraSettings(BaseSettings):
    """`CAMERA_SOURCE` o, con varias canchas, `COURT_CAMERAS={"demo-court": "rtsp://…"}`."""

    model_config = SettingsConfigDict(env_file=Path(__file__).resolve().parent.parent / ".env", extra="ignore")

    camera_source: str = ""
    court_cameras: dict[str, str] = {}


def camera_source(court_id: str, settings: CameraSettings | None = None) -> str:
    """Fuente configurada (RTSP/HTTP o índice USB) de la cancha; '' si no hay."""
    s = settings or CameraSettings()
    return s.court_cameras.get(court_id) or s.camera_source


def redact_source(text: str) -> str:
    """Quita usuario, contraseña y parámetros de cualquier URL dentro de `text`."""

    def clean(match: re.Match) -> str:
        url = match.group(0)
        tail = url[len(url.rstrip(";,.)")) :]  # puntuación de la frase, no de la URL
        scheme, rest = url[: len(url) - len(tail)].split("://", 1)
        rest = re.split(r"[?#]", rest.rsplit("@", 1)[-1], maxsplit=1)[0]
        return f"{scheme}://{rest}{tail}"

    return _URL.sub(clean, text)


class _Redact(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        record.msg, record.args = redact_source(record.getMessage()), ()
        return True


def install_log_redaction(name: str = "usports.live_source") -> None:
    """`live_source` anota la fuente al reconectar; el filtro va en ese logger (no se hereda del padre)."""
    logger = logging.getLogger(name)
    if not any(isinstance(f, _Redact) for f in logger.filters):
        logger.addFilter(_Redact())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CameraMonitor:
    def __init__(
        self,
        court_id: str,
        client,
        *,
        clock: Callable[[], float] = time.monotonic,  # el mismo reloj que `live_source.frames`
        now: Callable[[], datetime] = _utcnow,
    ) -> None:
        install_log_redaction()
        self.court_id, self.client, self.clock, self.now = court_id, client, clock, now
        self._lock = threading.Lock()
        self._times: deque[float] = deque()
        self._frame: np.ndarray | None = None
        self._last_t: float | None = None
        self._last_frame_at: str | None = None
        self._latency_ms: int | None = None
        self._status_at: float | None = None
        self._thumb_at: float | None = None
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def watch(self, frames: Iterable[tuple[float, np.ndarray]]) -> Iterator[tuple[float, np.ndarray]]:
        """Deja pasar los cuadros y anota su ritmo; `latency_ms` es lo que tarda en consumirse cada uno."""
        try:
            for t, frame in frames:
                with self._lock:
                    self._times.append(t)
                    while self._times[0] < t - STATUS_EVERY_S:
                        self._times.popleft()
                    self._frame, self._last_t = frame, t
                    self._last_frame_at = self.now().isoformat()
                yield t, frame
                self._latency_ms = max(0, int(round((self.clock() - t) * 1000)))
        except ConnectionError as e:  # el mensaje original trae la URL completa
            raise ConnectionError(redact_source(str(e))) from None

    def snapshot(self) -> dict:
        now = self.clock()
        with self._lock:
            connected = self._last_t is not None and now - self._last_t < STALE_S
            times = [t for t in self._times if t >= now - STATUS_EVERY_S]
            fps = 0.0
            if connected and len(times) > 1 and times[-1] > times[0]:
                fps = round((len(times) - 1) / (times[-1] - times[0]), 1)
            error = None if connected else (NEVER_CONNECTED if self._last_t is None else LOST)
            return {
                "connected": connected,
                "fps": fps,
                "latency_ms": self._latency_ms if connected else None,
                "last_frame_at": self._last_frame_at,
                "error": error,
            }

    def tick(self) -> None:
        """Escribe lo que toque. Llamarlo seguido: él lleva los intervalos."""
        now = self.clock()
        status = self.snapshot()
        if self._status_at is None or now - self._status_at >= STATUS_EVERY_S:
            self._status_at = now
            self._safely(
                "guardar el estado",
                lambda: self.client.table("courts")
                .update({"camera_status": status})
                .eq("id", self.court_id)
                .execute(),
            )
        if status["connected"] and (self._thumb_at is None or now - self._thumb_at >= THUMB_EVERY_S):
            self._thumb_at = now
            self._safely("subir la miniatura", self._upload_thumb)

    def start(self) -> None:
        """Latido en su propio hilo: sigue reportando aunque la cámara esté reconectando o colgada."""

        def beat() -> None:
            while not self._stop.is_set():
                self.tick()
                self._stop.wait(1.0)

        self._thread = threading.Thread(target=beat, name="camera-status", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=5)

    def _upload_thumb(self) -> None:
        with self._lock:
            frame = self._frame
        h, w = frame.shape[:2]
        if w > THUMB_WIDTH:
            frame = cv2.resize(frame, (THUMB_WIDTH, round(h * THUMB_WIDTH / w)))
        ok, jpeg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
        if ok:
            self.client.storage.from_("worker").upload(
                f"courts/{self.court_id}/thumb.jpg", jpeg.tobytes(), {"content-type": "image/jpeg", "upsert": "true"}
            )

    def _safely(self, what: str, call: Callable[[], object]) -> None:
        try:
            call()
        except Exception as e:  # noqa: BLE001 - una caída de red no tumba el worker
            log.warning("no se pudo %s de la cámara: %s", what, type(e).__name__)
