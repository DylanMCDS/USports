"""CS-027: worker en vivo con fuente sintética, tracker falso y publicador en memoria (sin red ni modelos)."""

from __future__ import annotations

import json
import os

import cv2
import numpy as np
import pytest

from test_scene import CAL, HOM, H, W, standing_kp
from usports import guest_avatar, live_source
from usports.contracts import CourtSceneChunk
from usports.live import LiveWorker, MemoryPublisher
from usports.tracking import RawPerson

SRC_FPS = 10.0
T_BASE = 100.0  # reloj monotónico arbitrario


class FakeClock:
    def __init__(self, now: float = T_BASE) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


def camera(clock: FakeClock, seconds: float, fps: float = SRC_FPS):
    """Cámara sintética: un cuadro negro cada 1/fps; el reloj avanza al menos hasta su captura."""
    for i in range(int(seconds * fps)):
        t = T_BASE + i / fps
        clock.now = max(clock.now, t)
        yield t, np.zeros((H, W, 3), np.uint8)


def person(tid: int, x_m: float, y_m: float) -> RawPerson:
    u, v = HOM.to_image([(x_m, y_m)])[0]
    kp = np.array([[a * W, b * H, c] for a, b, c in standing_kp(float(u), float(v))])
    x1, y1 = kp[:, 0].min() - 10, kp[:, 1].min() - 10
    x2, y2 = kp[:, 0].max() + 10, kp[:, 1].max() + 5
    return RawPerson(tid, [x1, y1, x2, y2], 0.9, kp)


class FakeTracker:
    """Ids estables (como ByteTrack con persist=True); cada llamada cuesta `cost` s del reloj falso."""

    def __init__(self, clock: FakeClock, ids=(7, 9), cost: float = 0.0) -> None:
        self.clock, self.ids, self.cost, self.calls = clock, ids, cost, 0

    def persons(self, frame):
        self.calls += 1
        self.clock.now += self.cost
        k = self.calls * 0.02
        return [person(tid, 4.0 + 3 * n + k, 5.0 + n) for n, tid in enumerate(self.ids)]


def chunks(pub: MemoryPublisher) -> list[dict]:
    return [payload for _, _, payload in pub.messages]


def worker(clock, tracker, pub, **kw) -> LiveWorker:
    return LiveWorker("demo-court", tracker, pub, calibration=CAL, clock=clock, **kw)


def test_publishes_monotonic_chunks_per_window():
    clock, pub = FakeClock(), MemoryPublisher()
    n = worker(clock, FakeTracker(clock), pub).run(camera(clock, 5.0))
    assert n == len(pub.messages) >= 4
    assert {(topic, event) for topic, event, _ in pub.messages} == {("court:demo-court", "chunk")}
    seqs, t0s = [], []
    for payload in chunks(pub):
        chunk = CourtSceneChunk.model_validate(payload["chunk"])
        seqs.append(chunk.seq)
        t0s.append(chunk.t0)
        assert all(chunk.t0 <= f.t < chunk.t0 + 1.0 for f in chunk.frames)  # una ventana de 1 s
        assert isinstance(payload["latency_ms"], int) and payload["latency_ms"] >= 0
    assert seqs == list(range(len(seqs)))
    assert t0s == sorted(t0s) and len(set(t0s)) == len(t0s)


def test_keeps_track_ids_across_windows():
    clock, pub = FakeClock(), MemoryPublisher()
    worker(clock, FakeTracker(clock, ids=(7, 9)), pub).run(camera(clock, 6.0))
    late = [CourtSceneChunk.model_validate(p["chunk"]) for p in chunks(pub)][3:]
    assert late, "esperaba chunks después de confirmar los tracks (2 s)"
    for chunk in late:
        assert {p.track_id for f in chunk.frames for p in f.players} == {7, 9}
    announced = [p for p in chunks(pub) if "players" in p["chunk"]]
    assert announced and {p["track_id"] for p in announced[-1]["chunk"]["players"]} == {7, 9}


def test_resends_players_for_late_tvs():
    clock, pub = FakeClock(), MemoryPublisher()
    worker(clock, FakeTracker(clock, ids=(7, 9)), pub).run(camera(clock, 14.0))
    seqs = [p["chunk"]["seq"] for p in chunks(pub) if "players" in p["chunk"]]
    assert len(seqs) >= 2, "una TV que se conecta tarde debe recibir players[] sin esperar un check-in"
    assert all(b - a <= 5 for a, b in zip(seqs, seqs[1:]))
    assert len(seqs) < len(chunks(pub))


def test_raises_stride_when_falling_behind():
    clock, pub = FakeClock(), MemoryPublisher()
    tracker = FakeTracker(clock, cost=0.25)  # 2.5 s de cómputo por cada segundo de cámara a stride 1
    w = worker(clock, tracker, pub)
    assert w.stride == 1
    w.run(camera(clock, 12.0))
    assert w.stride > 1
    assert tracker.calls < 12 * SRC_FPS  # se saltan cuadros en vez de encolarlos
    assert chunks(pub)[-1]["latency_ms"] < 5000  # la latencia se recupera por debajo del objetivo


def _roster(tracks, checkins, frames):
    spec = guest_avatar.default_spec().to_json()
    codes = {c["player_code"]: c for c in checkins if c.get("checked_in")}
    out = []
    for tid in sorted({p.track_id for f in tracks.frames for p in f.players}):
        if tid == 7 and "US-ABCD" in codes:
            out.append({"track_id": 7, "player_code": "US-ABCD", "display_name": "Ana",
                        "is_registered": True, "avatar_spec": codes["US-ABCD"]["avatar_spec"], "color_confidence": 1.0})
        else:
            out.append({"track_id": tid, "player_code": None, "display_name": "Jugador 1",
                        "is_registered": False, "avatar_spec": spec, "color_confidence": 0.5})
    return out


def test_new_checkin_updates_roster():
    clock, pub = FakeClock(), MemoryPublisher()
    ana = {"player_code": "US-ABCD", "display_name": "Ana", "checked_in": True, "session_active": True,
           "avatar_spec": guest_avatar.default_spec().to_json()}
    checkins = lambda: [ana] if clock.now >= T_BASE + 4.0 else []  # noqa: E731
    worker(clock, FakeTracker(clock), pub, checkins=checkins, roster_fn=_roster).run(camera(clock, 7.0))
    announced = [p["chunk"] for p in chunks(pub) if "players" in p["chunk"]]
    assert len(announced) >= 2, "players[] debe salir al aparecer los tracks y otra vez con el check-in"
    first = {p["track_id"]: p for p in announced[0]["players"]}
    last = {p["track_id"]: p for p in announced[-1]["players"]}
    assert first[7]["is_registered"] is False
    assert last[7]["is_registered"] is True and last[7]["player_code"] == "US-ABCD"
    assert last[9]["is_registered"] is False and last[9]["display_name"] == first[9]["display_name"]
    assert len(announced) < len(chunks(pub))  # players[] solo cuando cambia


def test_never_writes_video_to_disk(tmp_path, monkeypatch):
    def boom(*a, **k):
        raise AssertionError("el modo vivo no debe escribir video ni imágenes")

    monkeypatch.setattr(cv2, "VideoWriter", boom)
    monkeypatch.setattr(cv2, "imwrite", boom)
    monkeypatch.chdir(tmp_path)
    clock, pub = FakeClock(), MemoryPublisher()
    worker(clock, FakeTracker(clock), pub).run(camera(clock, 3.0))
    assert pub.messages
    assert os.listdir(tmp_path) == []
    for payload in chunks(pub):  # solo posiciones y poses: nada de píxeles en el mensaje
        assert len(json.dumps(payload)) < 200_000


class FakeCap:
    def __init__(self, n_ok: int, is_file: bool = False) -> None:
        self.n_ok, self.reads, self.rewinds, self.released = n_ok, 0, 0, False

    def isOpened(self):
        return True

    def read(self):
        self.reads += 1
        if self.reads > self.n_ok:
            return False, None
        return True, np.zeros((4, 4, 3), np.uint8)

    def set(self, prop, value):
        if prop == cv2.CAP_PROP_POS_FRAMES and value == 0:
            self.rewinds += 1
            self.reads = 0
        return True

    def get(self, prop):
        return 10.0

    def release(self):
        self.released = True


def test_live_source_reconnects_stream_and_loops_file():
    opened = []

    def opener(src):
        cap = FakeCap(n_ok=2)
        opened.append((src, cap))
        return cap

    got = []
    for t, frame in live_source.frames("rtsp://cam/stream", opener=opener, sleep=lambda s: None):
        got.append(frame)
        if len(got) == 5:
            break
    assert len(got) == 5 and len(opened) >= 3  # se cayó dos veces y reconectó
    assert all(cap.released for _, cap in opened[:-1])

    caps = []
    gen = live_source.frames("clip.mp4", opener=lambda s: caps.append(FakeCap(n_ok=3)) or caps[-1],
                             sleep=lambda s: None, pace=False)
    files = [next(gen) for _ in range(7)]
    assert len(files) == 7 and len(caps) == 1 and caps[0].rewinds >= 2  # en bucle, sin reabrir
    ts = [t for t, _ in files]
    assert ts == sorted(ts)

    webcam = []
    next(live_source.frames("0", opener=lambda s: webcam.append(s) or FakeCap(1), sleep=lambda s: None))
    assert webcam == [0]
