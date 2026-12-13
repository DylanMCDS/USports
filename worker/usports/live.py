"""CS-027: worker casi en vivo. Cuadros → tracking persistente → `court_scene_chunk` por Realtime.

- Un solo tracker para toda la corrida (ByteTrack con `persist=True`): los `track_id` no se reinician entre ventanas.
- No se usa `stitch_ids` por ventana, pero sí un alias (CS-069): si ByteTrack cambia el id, el id crudo nuevo se
  publica como el track confirmado que se perdió hace a lo más `REID_S` y a `REID_DIST` de ahí, y hereda su identidad
  y confirmación. Solo si es el único candidato: ante dos personas que se cruzan sale un track nuevo.
- Cada ventana de `window_s` arma la escena (CS-021) sobre un búfer en memoria de los últimos `buffer_s` segundos
  (la escena solo confirma tracks con 2 s en cancha) y publica solo los cuadros de la ventana nueva.
- Si el cómputo de una ventana tarda más que la ventana, sube el stride (se saltan cuadros) en vez de encolar.
- Roster (CS-022) en caché por `track_id`; `players[]` va en el chunk cuando cambia y cada 5 chunks.
- Mensaje Realtime: evento `chunk`, payload `{"chunk": court_scene_chunk, "latency_ms": int, "stride": int}`.
  El chunk es estricto (sin campos extra), por eso la latencia medida va al lado.
- Nada de video a disco: los cuadros viven solo en memoria mientras están en el búfer.
"""

from __future__ import annotations

from collections import deque
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
import logging
import math
import time
from typing import Protocol

import numpy as np

from . import roster
from .contracts import CourtCalibration, CourtSceneChunk, TrackFrame, TrackPlayer, Tracks
from .scene import build_scene
from .tracking import PoseModel, _norm_box, _norm_kps

log = logging.getLogger(__name__)

EVENT = "chunk"
WINDOW_S = 1.0
BUFFER_S = 3.0  # > 2 s para que la escena confirme los tracks
MAX_STRIDE = 8
TARGET_LOAD = 0.8  # fracción de la ventana que puede usar el cómputo
LOW_LOAD = 0.35  # por debajo, se baja el stride
PLAYERS_EVERY = 5  # re-envía players[] cada N chunks para TVs que se conectan tarde
REID_S = 2.0  # segundos máximos sin ver un track para que un id nuevo lo herede
REID_DIST = 0.10  # distancia máxima entre puntos de pies (imagen normalizada)


def topic(court_id: str) -> str:
    return f"court:{court_id}"


class Publisher(Protocol):
    def publish(self, topic: str, event: str, payload: dict) -> None: ...


class MemoryPublisher:
    """Publicador para tests y ensayos: guarda los mensajes en una lista."""

    def __init__(self) -> None:
        self.messages: list[tuple[str, str, dict]] = []

    def publish(self, topic: str, event: str, payload: dict) -> None:
        self.messages.append((topic, event, payload))


class RealtimePublisher:
    """Supabase Realtime broadcast por REST (`POST /realtime/v1/api/broadcast`). Sin cliente websocket."""

    def __init__(self, url: str, key: str, client=None, timeout: float = 3.0) -> None:
        import httpx

        self.endpoint = url.rstrip("/") + "/realtime/v1/api/broadcast"
        self.headers = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
        self.client = client or httpx.Client(timeout=timeout)

    def publish(self, topic: str, event: str, payload: dict) -> None:
        body = {"messages": [{"topic": topic, "event": event, "payload": payload, "private": False}]}
        r = self.client.post(self.endpoint, json=body, headers=self.headers)
        r.raise_for_status()


@dataclass
class _Sample:
    t: float  # segundos de escena (0 = primer cuadro de la corrida)
    frame: TrackFrame
    image: np.ndarray = field(repr=False)


class LiveWorker:
    def __init__(
        self,
        court_id: str,
        tracker: PoseModel,
        publisher: Publisher,
        *,
        calibration: CourtCalibration | None = None,
        checkins: Callable[[], list[dict]] = lambda: [],
        clock: Callable[[], float] = time.monotonic,
        scene_fn: Callable = build_scene,
        roster_fn: Callable = roster.build,
        window_s: float = WINDOW_S,
        buffer_s: float = BUFFER_S,
        max_stride: int = MAX_STRIDE,
    ) -> None:
        self.court_id, self.tracker, self.publisher = court_id, tracker, publisher
        self.calibration, self.checkins, self.clock = calibration, checkins, clock
        self.scene_fn, self.roster_fn = scene_fn, roster_fn
        self.window_s, self.buffer_s, self.max_stride = window_s, buffer_s, max_stride
        self.stride = 1
        self.seq = 0
        self.last_latency_ms: int | None = None
        self._buffer: deque[_Sample] = deque()
        self._identities: dict[int, dict] = {}
        self._latched: set[int] = set()  # tids ya confirmados por la escena (CS-068)
        self._chunks_n = 0
        self._alias: dict[int, int] = {}  # id crudo de ByteTrack -> track_id publicado (CS-069)
        self._feet: dict[int, tuple[float, float, float]] = {}  # track_id publicado -> (t, u, v)
        self._guest_n = 0
        self._checkin_key: frozenset = frozenset()
        self._announced: list[dict] | None = None
        self._announced_seq = -(10**9)

    # --- bucle principal ---------------------------------------------------------
    def run(self, frames: Iterable[tuple[float, np.ndarray]], max_windows: int | None = None) -> int:
        """Consume `(t_captura, frame)` hasta que se acabe la fuente o se publiquen `max_windows` chunks."""
        t_start: float | None = None
        win = -1
        win_first_capture = 0.0
        busy = 0.0  # segundos de cómputo gastados en la ventana actual
        idx = 0
        published = 0
        for t_cap, image in frames:
            if t_start is None:
                t_start = t_cap
            t = t_cap - t_start
            w = int(math.floor(t / self.window_s + 1e-9))
            if w != win:
                if win >= 0:
                    published += self._close(win, win_first_capture, busy)
                    if max_windows is not None and published >= max_windows:
                        return published
                win, win_first_capture, busy, idx = w, t_cap, 0.0, 0
            if idx % self.stride == 0:
                c0 = self.clock()
                self._track(t, image)
                busy += self.clock() - c0
            idx += 1
        if win >= 0:
            published += self._close(win, win_first_capture, busy)
        return published

    def _track(self, t: float, image: np.ndarray) -> None:
        h, w = image.shape[:2]
        players, seen = [], set()
        for p in self.tracker.persons(image):
            if p.track_id in seen or p.track_id < 0:
                continue
            seen.add(p.track_id)
            has_kp = p.keypoints is not None and len(p.keypoints) >= 17
            players.append(
                TrackPlayer(
                    track_id=p.track_id,
                    bbox=_norm_box(p.xyxy, w, h),
                    conf=float(np.clip(p.conf, 0, 1)),
                    keypoints=_norm_kps(p.keypoints, w, h) if has_kp else None,
                )
            )
        players = self._reid(t, players)
        self._buffer.append(_Sample(t, TrackFrame(t=round(t, 4), players=players), image))
        while self._buffer and self._buffer[0].t < t - self.buffer_s:
            self._buffer.popleft()

    def _reid(self, t: float, players: list[TrackPlayer]) -> list[TrackPlayer]:
        """Aplica el alias de ids crudos antes de guardar: escena, roster y presencia ven un solo `track_id`."""
        feet = {p.track_id: (p.bbox[0] + p.bbox[2] / 2, p.bbox[1] + p.bbox[3]) for p in players}
        visible: set[int] = set()
        new: list[int] = []
        for raw in sorted(feet, key=lambda r: (self._alias.get(r, r) != r, r)):  # los ids sin alias mandan
            if raw not in self._alias:
                new.append(raw)
                continue
            if self._alias[raw] in visible:  # su track sigue en cuadro: eran dos personas
                self._alias[raw] = raw
            visible.add(self._alias[raw])
        lost = [
            tid
            for tid, (seen_t, _, _) in self._feet.items()
            if tid in self._latched and tid not in visible and t - seen_t <= REID_S + 1e-9
        ]
        near = {
            raw: [tid for tid in lost if math.dist(feet[raw], self._feet[tid][1:]) <= REID_DIST] for raw in new
        }
        for raw, candidates in near.items():
            unique = len(candidates) == 1 and sum(candidates[0] in c for c in near.values()) == 1
            self._alias[raw] = candidates[0] if unique else raw
            if unique:
                log.info("reid crudo=%s track=%s", raw, candidates[0])
        out = []
        for p in players:
            tid = self._alias[p.track_id]
            self._feet[tid] = (t, *feet[p.track_id])
            out.append(p if tid == p.track_id else p.model_copy(update={"track_id": tid}))
        return out

    # --- cierre de ventana -------------------------------------------------------
    def _close(self, win: int, first_capture: float, busy: float) -> int:
        c0 = self.clock()
        chunk = self._chunk(win)
        if chunk is not None:
            latency_ms = max(0, int(round((self.clock() - first_capture) * 1000)))
            payload = {"chunk": chunk.to_json(), "latency_ms": latency_ms, "stride": self.stride}
            try:
                self.publisher.publish(topic(self.court_id), EVENT, payload)
            except Exception as e:  # una caída de red no tumba el worker; el cliente detecta el hueco por seq
                log.warning("no se pudo publicar el chunk %s: %s", chunk.seq, e)
            self.seq += 1
            self.last_latency_ms = latency_ms
        self._adapt(busy + self.clock() - c0)
        return 1 if chunk is not None else 0

    def _adapt(self, busy: float) -> None:
        load = busy / self.window_s
        if load > TARGET_LOAD:
            self.stride = min(self.max_stride, max(self.stride + 1, math.ceil(self.stride * load / TARGET_LOAD)))
        elif load < LOW_LOAD and self.stride > 1:
            self.stride -= 1

    def _tracks(self) -> tuple[Tracks, float]:
        """Búfer → `Tracks` con `t` rebasado a 0 (la escena indexa cuadros desde 0)."""
        samples = list(self._buffer)
        b0 = samples[0].t
        h, w = samples[0].image.shape[:2]
        dts = np.diff([s.t for s in samples])
        fps = 1.0 / float(np.median(dts)) if len(dts) and np.median(dts) > 0 else 10.0
        frames = [TrackFrame(t=round(s.t - b0, 4), players=s.frame.players) for s in samples]
        return Tracks(fps=fps, width=w, height=h, frames=frames, ball=[], target_track_ids=[]), b0

    def _chunk(self, win: int) -> CourtSceneChunk | None:
        if not self._buffer:
            return None
        tracks, b0 = self._tracks()
        self._update_roster(tracks, b0)
        in_buffer = {p.track_id for f in tracks.frames for p in f.players}
        self._latched &= in_buffer  # sin detecciones por más de buffer_s: vuelve a exigir CONFIRM_S
        kw = {"keep_tids": frozenset(self._latched)} if self._latched else {}
        scene = self.scene_fn(
            tracks, self.calibration, self._identities, court_id=self.court_id, session_id=None, mode="live", **kw
        )
        self._latched |= {p.track_id for p in scene.players}
        lo, hi = win * self.window_s, (win + 1) * self.window_s
        frames = []
        for f in scene.frames:
            t_abs = round(f.t + b0, 3)
            if lo - 1e-6 <= t_abs < hi - 1e-6:
                frames.append(f.model_copy(update={"t": t_abs}))
        if not frames:
            return None
        players = [p.model_dump(mode="json") for p in scene.players]
        data: dict = {"seq": self.seq, "t0": frames[0].t, "frames": frames}
        changed = players != (self._announced or [])
        stale = bool(players) and self.seq - self._announced_seq >= PLAYERS_EVERY
        if changed or stale:  # al entrar o cambiar alguien, y cada PLAYERS_EVERY chunks para TVs tardías
            data["players"] = players
            data["half_court"] = scene.half_court
            self._announced, self._announced_seq = players, self.seq
        return CourtSceneChunk.model_validate(data)

    # --- roster en vivo ----------------------------------------------------------
    def _rematch_due(self, checkins: list[dict] | None) -> bool:
        """Cada PLAYERS_EVERY chunks: ¿hay invitados y check-ins elegibles sin track asignado?"""
        if self._chunks_n % PLAYERS_EVERY or not checkins:
            return False
        if all(v.get("is_registered") for v in self._identities.values()):
            return False
        used = {v.get("player_code") for v in self._identities.values() if v.get("is_registered")}
        return any(roster._eligible(c) and c.get("player_code") not in used for c in checkins)

    def _update_roster(self, tracks: Tracks, b0: float) -> bool:
        """Identifica tracks nuevos y re-empareja cuando cambian los check-ins. True si cambió alguna identidad."""
        try:
            checkins = list(self.checkins() or [])
        except Exception as e:  # sin red seguimos con los últimos check-ins conocidos
            log.warning("no se pudieron leer los check-ins: %s", e)
            checkins = None
        key = self._checkin_key
        if checkins is not None:
            key = frozenset(
                (c.get("player_code"), bool(c.get("checked_in")), bool(c.get("session_active", True))) for c in checkins
            )
        tids = {p.track_id for f in tracks.frames for p in f.players}
        for dead in set(self._identities) - tids:  # track muerto: suelta su identidad y su player_code
            del self._identities[dead]
        new = tids - set(self._identities)
        self._chunks_n += 1
        if not new and key == self._checkin_key and not self._rematch_due(checkins):
            return False
        if checkins is None:
            checkins = []
        self._checkin_key = key
        images = {round(s.t - b0, 4): s.image for s in self._buffer}
        changed = False
        registered_codes = {v["player_code"] for v in self._identities.values() if v.get("is_registered")}
        for p in self.roster_fn(tracks, checkins, images):
            tid = p["track_id"]
            old = self._identities.get(tid)
            if p.get("is_registered"):
                if old is None or not old.get("is_registered"):
                    if p.get("player_code") in registered_codes:
                        continue  # ese jugador ya está en otro track
                    self._identities[tid] = dict(p)
                    registered_codes.add(p.get("player_code"))
                    changed = True
            elif old is None:
                self._guest_n += 1
                self._identities[tid] = {**p, "display_name": f"Jugador {self._guest_n}"}
                changed = True
        return changed
