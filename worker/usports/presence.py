"""CS-049: cancha en uso real. «En cancha» → «Procesando» → «Listo» sin que nadie toque nada.

`PresenceTracker.on_window(chunk, roster, tracks)` se llama por cada ventana del worker en vivo (CS-027):

- `chunk`: el `court_scene_chunk` publicado; quién está dentro del polígono de la cancha (la escena solo
  confirma a quien lleva 2 s dentro).
- `roster`: `players[]` de CS-022 (`track_id`, `player_code`, `is_registered`), que ubica a cada jugador con sesión
  abierta por su foto y su ropa.
- `tracks`: los `TrackFrame` crudos de la misma ventana (bbox y keypoints), con el mismo reloj `t` del chunk. Sin
  ellos el chunk solo da presencia: el tramo de ese jugador no tendría datos y su sesión falla con un mensaje claro.

Estados de `sessions.status`, solo hacia delante: `checked_in → recording` (primera vez en cancha) `→ processing`
(salió más de `LEAVE_S` s, la regla de CS-009) `→ ready` (lo marca `run_session`). Una ausencia menor no cierra nada.

Cada sesión guarda solo los tracks de su jugador: el tramo que se le entrega a CS-011 no trae a nadie más. Si hay
tramos de video de CS-048 que cubren el intervalo, se sube el clip al bucket `videos` del jugador y el pipeline lo
baja como cualquier video; si no, el pipeline corre solo con los tracks y degrada igual que en CS-011 (sin reel).
"""

from __future__ import annotations

from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
import logging
import os
from pathlib import Path
import statistics
import tempfile
import time
from typing import Any

import cv2

from . import pipeline
from .contracts import CourtSceneChunk, TrackFrame, Tracks
from .metrics import LEAVE_COURT_S

log = logging.getLogger(__name__)

LEAVE_S = LEAVE_COURT_S  # 8 s fuera del polígono cierran el tramo (CS-009)
LIVE_STATUSES = ("checked_in", "recording")
CLIP_NAME = "live.mp4"
EPS = 1e-6
MATCH_REASON = "Identificado en vivo por su foto y su ropa."
NO_TRACKS_ES = "No llegaron datos de seguimiento de este jugador en la cancha."


@dataclass
class _Open:
    """Lo acumulado de un jugador mientras está en cancha."""

    session_id: str
    player_id: str
    first_t: float
    last_t: float
    ids: set[int] = field(default_factory=set)
    frames: dict[float, TrackFrame] = field(default_factory=dict)  # por t, para no repetir cuadros
    size: tuple[int, int] = (1, 1)
    fps: float = 10.0


def sessions_reader(client, court_id: str) -> Callable[[], list[dict]]:
    """-> sesiones abiertas de la cancha con `player_code`, en la forma que espera `PresenceTracker`."""

    def read() -> list[dict]:
        rows = (
            client.table("sessions")
            .select("id, player_id, status, players(player_code)")
            .eq("court_id", court_id)
            .in_("status", list(LIVE_STATUSES))
            .execute()
            .data
        )
        return [
            {"id": r["id"], "player_id": r["player_id"], "status": r["status"], "player_code": (r.get("players") or {}).get("player_code")}
            for r in rows or []
            if (r.get("players") or {}).get("player_code")
        ]

    return read


class PresenceTracker:
    def __init__(
        self,
        court_id: str,
        storage,
        deps,
        *,
        sessions: Callable[[], list[dict]],
        run: Callable[[str, Any], str] = pipeline.run_session,
        submit: Callable[[Callable[[], None]], object] | None = None,
        segments=None,
        wall: Callable[[], float] = time.time,
        leave_s: float = LEAVE_S,
    ) -> None:
        self.court_id, self.storage, self.deps = court_id, storage, deps
        self.sessions, self.run, self.segments, self.wall, self.leave_s = sessions, run, segments, wall, leave_s
        self._pool = None
        if submit is None:  # el pipeline tarda minutos: no frena a la cámara
            self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="presence")
            submit = self._pool.submit
        self._submit = submit
        self._open: dict[str, _Open] = {}
        self._closed: set[str] = set()
        self._ids_of: dict[str, set[int]] = {}  # player_code → track_ids que el roster le dio
        self._epoch0: float | None = None  # segundos epoch de t=0 de la escena

    # --- ventanas ----------------------------------------------------------------
    def on_window(self, chunk: CourtSceneChunk, roster: list[dict], tracks: Tracks | None = None) -> list[str]:
        """-> ids de las sesiones que esta ventana cerró."""
        now = chunk.frames[-1].t
        if self._epoch0 is None:
            self._epoch0 = self.wall() - now
        self._learn(roster)
        seen = {}  # track_id → último t en que está en cancha
        for f in chunk.frames:
            for p in f.players:
                seen[p.track_id] = f.t
        raw = {f.t: f for f in (tracks.frames if tracks else [])}

        for row in self._rows():
            sid, code = row["id"], row["player_code"]
            if sid in self._closed:
                continue
            ids = self._ids_of.get(code, set())
            here = ids & seen.keys()
            if not here:
                continue
            cur = self._open.get(sid)
            if cur is None:
                cur = self._open[sid] = _Open(sid, str(row["player_id"]), first_t=chunk.frames[0].t, last_t=now)
                if row.get("status") == "checked_in":
                    self.storage.update_session(sid, status="recording", error=None)
            cur.last_t = max(seen[i] for i in here)
            cur.ids |= here
            if tracks is not None:
                cur.size, cur.fps = (tracks.width, tracks.height), tracks.fps
            for t, frame in raw.items():
                mine = [p for p in frame.players if p.track_id in ids]  # nunca los de otro jugador
                if mine:
                    cur.frames[t] = TrackFrame(t=t, players=mine)

        closed = [sid for sid, o in self._open.items() if now - o.last_t > self.leave_s + EPS]
        for sid in closed:
            self._finish(self._open.pop(sid))
        self._prune(now)
        return closed

    def close_all(self) -> list[str]:
        """La fuente terminó: todos los que seguían en cancha cierran su tramo."""
        done = list(self._open)
        for sid in done:
            self._finish(self._open.pop(sid))
        self._prune(float("inf"))
        return done

    def shutdown(self) -> None:
        if self._pool is not None:
            self._pool.shutdown(wait=True)

    # --- internos ----------------------------------------------------------------
    def _rows(self) -> list[dict]:
        try:
            return [r for r in self.sessions() or [] if r.get("player_code")]
        except Exception as e:  # noqa: BLE001 - sin red seguimos con lo abierto
            log.warning("no se pudieron leer las sesiones de %s: %s", self.court_id, e)
            return []

    def _learn(self, roster: list[dict]) -> None:
        """Un track pertenece a un solo jugador: si dos códigos lo reclaman, no se le da a ninguno."""
        owners: dict[int, set[str]] = {}
        for p in roster:
            if p.get("is_registered") and p.get("player_code"):
                owners.setdefault(int(p["track_id"]), set()).add(p["player_code"])
        for tid, codes in owners.items():
            if len(codes) == 1:
                self._ids_of.setdefault(next(iter(codes)), set()).add(tid)

    def _finish(self, o: _Open) -> None:
        self._closed.add(o.session_id)
        try:
            self.storage.update_session(o.session_id, status="processing", error=None)
            plan = self._plan(o)
        except Exception as e:  # noqa: BLE001 - un jugador con problemas no tumba a la cancha
            self._fail(o, e)
            return

        def job() -> None:
            try:
                self.run(o.session_id, self.deps)
            except Exception as e:  # noqa: BLE001
                self._fail(o, e)

        if plan:
            self._submit(job)

    def _fail(self, o: _Open, exc: Exception) -> None:
        log.warning("sesión %s: no se pudo procesar el tramo: %s", o.session_id, exc)
        try:
            self.storage.update_session(o.session_id, status="failed", error=f"No se pudo procesar el tramo: {exc}"[:500])
        except Exception:  # noqa: BLE001
            pass

    def _plan(self, o: _Open) -> bool:
        """Deja listo el estado del pipeline con los tracks del jugador (y su clip). False si no hay nada que procesar."""
        clip, start = self._clip(o)
        frames = [f for t, f in sorted(o.frames.items()) if t - start >= -EPS]
        if not frames:
            self._fail(o, ValueError(NO_TRACKS_ES))
            return False
        frames = [TrackFrame(t=round(max(f.t - start, 0.0), 4), players=f.players) for f in frames]
        counts: dict[int, int] = {}
        for f in frames:
            for p in f.players:
                counts[p.track_id] = counts.get(p.track_id, 0) + 1
        ids = sorted(counts)
        fps = 1.0 / statistics.median([b.t - a.t for a, b in zip(frames, frames[1:]) if b.t > a.t] or [1.0 / o.fps])
        tracks = Tracks(fps=fps, width=o.size[0], height=o.size[1], frames=frames, ball=[], target_track_ids=ids)

        state = pipeline.load_state(self.storage, o.player_id, o.session_id)
        done = ["track", "identify"] + ([] if clip else ["download"])  # con clip, el pipeline lo baja
        state["completed"] = list(dict.fromkeys([*state["completed"], *done]))
        for name in done:
            state["files"].setdefault(name, [])
        state["artifacts"].update(
            tracks=tracks.to_json(),
            player_track_id=max(ids, key=lambda i: (counts[i], -i)),
            target_track_ids=ids,
            identify_reason=MATCH_REASON,
            match={"confirmed": True, "confidence": 1.0, "reason": MATCH_REASON},
        )
        if clip:
            path = f"{o.player_id}/{o.session_id}/{CLIP_NAME}"
            self.storage.upload("videos", path, clip, "video/mp4")
            self.storage.update_session(o.session_id, video_path=path)
        pipeline._sync_tracks(self.storage, o.player_id, o.session_id, state)
        pipeline.save_state(self.storage, o.player_id, o.session_id, state)
        return True

    # --- clip de video (CS-048) ------------------------------------------------------
    def _clip(self, o: _Open) -> tuple[bytes | None, float]:
        """-> (video, t de escena donde empieza). Sin tramos que cubran al jugador: (None, su primer cuadro)."""
        first = min(o.frames) if o.frames else o.first_t
        if self.segments is None or self._epoch0 is None:
            return None, first
        span = float(getattr(self.segments, "segment_s", 10.0))
        lo, hi = o.first_t, o.last_t
        picked = []
        try:
            for s in self.segments.pending(self.court_id):
                s0 = s.t0 - self._epoch0
                if s0 < hi + EPS and s0 + span > lo - EPS:
                    picked.append((s0, s))
            if not picked:
                return None, first
            data = _stitch([s for _, s in picked])
        except Exception as e:  # noqa: BLE001 - sin clip el pipeline degrada, no falla
            log.warning("sin clip para %s: %s", o.session_id, e)
            return None, first
        return (data, picked[0][0]) if data else (None, first)

    def _prune(self, now: float) -> None:
        """Libera los tramos que ya nadie necesita: anteriores al primer cuadro del jugador abierto más antiguo."""
        if self.segments is None or self._epoch0 is None:
            return
        span = float(getattr(self.segments, "segment_s", 10.0))
        cutoff = min((o.first_t for o in self._open.values()), default=now)
        while True:
            pending = self.segments.pending(self.court_id)
            if not pending or pending[0].t0 - self._epoch0 + span > cutoff - EPS:
                return
            seg = self.segments.take(self.court_id)
            if seg is None:
                return
            self.segments.done(seg)


def _stitch(segments: list) -> bytes | None:
    """Un solo mp4 con los tramos en orden. Uno solo con bytes ya codificados pasa tal cual."""
    if len(segments) == 1 and isinstance(segments[0].data, bytes):
        return segments[0].data
    writer, path = None, None
    try:
        fd, name = tempfile.mkstemp(suffix=".mp4")
        os.close(fd)
        path = Path(name)
        for seg in segments:
            for frame in _frames_of(seg):
                if writer is None:
                    h, w = frame.shape[:2]
                    writer = cv2.VideoWriter(name, cv2.VideoWriter_fourcc(*"mp4v"), 30.0, (w, h))
                writer.write(frame)
        if writer is None:
            return None
        writer.release()
        writer = None
        return path.read_bytes()
    finally:
        if writer is not None:
            writer.release()
        if path is not None:
            path.unlink(missing_ok=True)


def _frames_of(seg):
    if not isinstance(seg.data, bytes):
        yield from seg.data
        return
    fd, name = tempfile.mkstemp(suffix=".mp4")
    os.close(fd)
    try:
        Path(name).write_bytes(seg.data)
        cap = cv2.VideoCapture(name)
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            yield frame
        cap.release()
    finally:
        Path(name).unlink(missing_ok=True)
