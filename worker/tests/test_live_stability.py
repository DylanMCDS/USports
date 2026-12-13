"""CS-068: estabilidad del modo vivo con detecciones intermitentes (tracker falso, sin red ni modelos)."""

from __future__ import annotations

import random

from test_live import T_BASE, FakeClock, MemoryPublisher, camera, chunks, person, worker
from usports import guest_avatar


class FlakyTracker:
    """Cada `tid` está presente en la ventana `spans[tid]` (segundos de cámara) y se detecta con probabilidad `p`."""

    def __init__(self, clock: FakeClock, spans: dict, p: float = 1.0, seed: int = 1) -> None:
        self.clock, self.spans, self.p, self.rng = clock, spans, p, random.Random(seed)

    def persons(self, frame):
        t = self.clock.now - T_BASE
        out = []
        for n, (tid, (a, b)) in enumerate(self.spans.items()):
            if a <= t < b and self.rng.random() < self.p:
                out.append(person(tid, 4.0 + 3 * n + 0.2 * t, 5.0 + n))
        return out


def frames_of(pub: MemoryPublisher, tid: int) -> list[float]:
    return [f["t"] for c in chunks(pub) for f in c["chunk"]["frames"] if any(p["track_id"] == tid for p in f["players"])]


def chunk_has(c: dict, tid: int) -> bool:
    return any(p["track_id"] == tid for f in c["chunk"]["frames"] for p in f["players"])


def test_confirmed_track_survives_60pct_detection():
    clock, pub = FakeClock(), MemoryPublisher()
    worker(clock, FlakyTracker(clock, {7: (0, 99)}, p=0.6, seed=3), pub).run(camera(clock, 40.0))
    cs = chunks(pub)
    first = next(i for i, c in enumerate(cs) if chunk_has(c, 7))
    after = cs[first:]
    shown = sum(chunk_has(c, 7) for c in after)
    assert len(after) >= 30
    assert shown / len(after) >= 0.95, f"el jugador solo aparece en {shown}/{len(after)} chunks"


def test_new_track_still_needs_two_seconds():
    clock, pub = FakeClock(), MemoryPublisher()
    tracker = FlakyTracker(clock, {7: (0, 99), 9: (5.0, 99)})
    worker(clock, tracker, pub).run(camera(clock, 10.0))
    assert frames_of(pub, 7)
    nine = frames_of(pub, 9)
    assert nine and min(nine) >= 6.0, f"el track nuevo salió a los {min(nine):.1f} s sin 2 s dentro"  # [6,7) cierra con 2 s
    clock2, pub2 = FakeClock(), MemoryPublisher()
    worker(clock2, FlakyTracker(clock2, {7: (0, 1.5)}), pub2).run(camera(clock2, 5.0))
    assert frames_of(pub2, 7) == []  # 1.5 s no confirma


def test_latched_track_released_after_buffer_without_detections():
    clock, pub = FakeClock(), MemoryPublisher()
    tracker = FlakyTracker(clock, {7: (0, 5.0)})
    w = worker(clock, tracker, pub)

    def two_spans():
        for t, img in camera(clock, 12.0):
            tracker.spans = {7: (0, 5.0)} if t - T_BASE < 9.0 else {7: (9.0, 99)}
            yield t, img

    w.run(two_spans())
    assert frames_of(pub, 7)
    back = [t for t in frames_of(pub, 7) if t >= 9.0]
    assert back and min(back) >= 10.0, "tras >3 s sin detecciones el track vuelve a exigir 2 s dentro"
    assert 7 in w._latched  # reconfirmado


def _roster_codes(*tids):
    """Roster falso: el check-in de Ana se empareja con el track más bajo de `tids` que esté en el búfer."""

    def roster_fn(tracks, checkins, frames):
        spec = guest_avatar.default_spec().to_json()
        codes = {c["player_code"]: c for c in checkins if c.get("checked_in")}
        present = sorted({p.track_id for f in tracks.frames for p in f.players})
        mine = [t for t in present if t in tids]
        out = []
        for tid in present:
            if tid == (mine[0] if mine else None) and "US-ABCD" in codes:
                out.append({"track_id": tid, "player_code": "US-ABCD", "display_name": "Ana", "is_registered": True,
                            "avatar_spec": codes["US-ABCD"]["avatar_spec"], "color_confidence": 1.0})
            else:
                out.append({"track_id": tid, "player_code": None, "display_name": "Jugador 1", "is_registered": False,
                            "avatar_spec": spec, "color_confidence": 0.5})
        return out

    return roster_fn


ANA = {"player_code": "US-ABCD", "display_name": "Ana", "checked_in": True, "session_active": True,
       "avatar_spec": guest_avatar.default_spec().to_json()}


def test_lost_track_releases_player_code():
    clock, pub = FakeClock(), MemoryPublisher()
    tracker = FlakyTracker(clock, {7: (0, 5.0), 12: (8.5, 99)})
    w = worker(clock, tracker, pub, checkins=lambda: [ANA], roster_fn=_roster_codes(7, 12))
    w.run(camera(clock, 15.0))
    announced = [c["chunk"] for c in chunks(pub) if "players" in c["chunk"]]
    last = {p["track_id"]: p for p in announced[-1]["players"]}
    assert last[12]["is_registered"] is True and last[12]["player_code"] == "US-ABCD"
    assert last[12]["display_name"] == "Ana"
    assert 7 not in w._identities


def test_guest_track_rematched_periodically():
    clock, pub = FakeClock(), MemoryPublisher()
    seen = []

    def roster_fn(tracks, checkins, frames):
        seen.append(clock.now)
        late = clock.now >= T_BASE + 6.0  # al principio el emparejador no alcanza el puntaje; luego sí
        return _roster_codes(7)(tracks, checkins if late else [], frames)

    w = worker(clock, FlakyTracker(clock, {7: (0, 99)}), pub, checkins=lambda: [ANA], roster_fn=roster_fn)
    w.run(camera(clock, 16.0))
    announced = [c["chunk"] for c in chunks(pub) if "players" in c["chunk"]]
    regs = [next(p for p in a["players"] if p["track_id"] == 7)["is_registered"] for a in announced]
    assert regs[0] is False and regs[-1] is True
    assert regs == sorted(regs), "un invitado puede subir a registrado, nunca al revés"
