"""CS-069: si ByteTrack cambia el id, el track nuevo hereda al jugador perdido. Tracker falso, sin red ni modelos."""

from __future__ import annotations

import math

from test_live import FakeClock, camera, chunks, person, worker
from test_scene import HOM
from usports import guest_avatar
from usports.live import MemoryPublisher

HERE, FAR = (4.0, 5.0), (12.0, 11.0)


class ScriptTracker:
    """`script(t)` -> [(tid, (x_m, y_m))] según el segundo de cámara (10 cuadros por segundo)."""

    def __init__(self, script) -> None:
        self.script, self.calls = script, 0

    def persons(self, frame):
        t = self.calls / 10
        self.calls += 1
        return [person(tid, x, y) for tid, (x, y) in self.script(t)]


def switch(at=4.0, back_at=None, where=HERE):
    """El jugador sale como 7 hasta `at` y como 8 desde `back_at` (por defecto, sin hueco)."""
    back_at = at if back_at is None else back_at
    return lambda t: [(7, HERE)] if t < at else ([] if t < back_at else [(8, where)])


def run(script, seconds=9.0, **kw):
    clock, pub = FakeClock(), MemoryPublisher()
    w = worker(clock, ScriptTracker(script), pub, **kw)
    w.run(camera(clock, seconds))
    return w, [p["chunk"] for p in chunks(pub)]


def scene_ids(published, since=0.0):
    return {p["track_id"] for c in published for f in c["frames"] if f["t"] >= since for p in f["players"]}


def fake_roster(tracks, checkins, images):
    """Solo reconoce al track 7; cualquier otro id saldría invitado."""
    spec = guest_avatar.default_spec().to_json()
    return [
        {
            "track_id": tid,
            "player_code": "USP-0001" if tid == 7 else None,
            "display_name": "Ana" if tid == 7 else "Jugador",
            "is_registered": tid == 7,
            "avatar_spec": spec,
            "color_confidence": 1.0,
        }
        for tid in sorted({p.track_id for f in tracks.frames for p in f.players})
    ]


def test_id_switch_keeps_same_scene_track_id():
    _, published = run(switch())
    assert scene_ids(published) == {7}


def test_id_switch_keeps_registered_identity():
    checkins = [{"player_code": "USP-0001", "checked_in": True, "session_active": True}]
    _, published = run(switch(), checkins=lambda: checkins, roster_fn=fake_roster)
    last = [c["players"] for c in published if c.get("players") is not None][-1]
    assert [(p["track_id"], p["player_code"]) for p in last] == [(7, "USP-0001")]


def test_id_switch_skips_confirmation_wait():
    _, published = run(switch(at=4.0, back_at=4.5), seconds=6.0)
    [window] = [c for c in published if 4.0 <= c["t0"] < 5.0]
    assert any(p["track_id"] == 7 for f in window["frames"] if f["t"] >= 4.5 for p in f["players"])


def test_far_or_late_new_track_is_new_player():
    for script in (switch(where=FAR), switch(at=4.0, back_at=6.5)):
        w, _ = run(script, seconds=10.0)
        assert [p.track_id for p in w._buffer[-1].frame.players] == [8]


def test_ambiguous_crossing_does_not_stitch():
    a, b, mid = (6.0, 5.0), (6.6, 5.0), (6.3, 5.0)
    (ua, va), (um, vm) = HOM.to_image([a, mid])
    assert math.hypot(ua - um, va - vm) < 0.05  # los dos perdidos quedan dentro de REID_DIST
    w, _ = run(lambda t: [(7, a), (9, b)] if t < 4.0 else [(8, mid)], seconds=6.0)
    assert [p.track_id for p in w._buffer[-1].frame.players] == [8]
