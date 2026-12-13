"""CS-075: prueba real de 2026-12-12 reproducida sin red ni modelos.

Una persona registrada, quieta y caminando en la cancha; 3.75 cuadros trackeados/s durante 120 s; el detector la ve
el 65 % de los cuadros (semilla fija) y ByteTrack le cambia el id a los 40 s y a los 80 s.
"""

from __future__ import annotations

import math

import numpy as np

from test_live import FakeClock, T_BASE, camera, chunks, person
from test_scene import CAL
from usports import guest_avatar
from usports.contracts import CourtSceneChunk
from usports.live import LiveWorker, MemoryPublisher

FPS = 3.75
SECONDS = 120
DETECT = 0.65
SWITCHES = {40.0: 11, 80.0: 12}  # t (s) desde el inicio -> id nuevo de ByteTrack
CODE = "US-ABCD"


class DroppyTracker:
    """Persona única; pierde cuadros con p=0.35 y cambia de id crudo en `SWITCHES`. Quieta 10 s, camina 10 s…"""

    def __init__(self, clock: FakeClock) -> None:
        self.clock, self.calls = clock, 0
        self.rng = np.random.default_rng(7)

    def persons(self, frame):
        t = self.calls / FPS
        self.calls += 1
        seen = self.rng.random() < DETECT
        if not seen:
            return []
        tid = 5
        for ts, new in sorted(SWITCHES.items()):
            if t >= ts:
                tid = new
        cycle = t % 20.0
        walk = 0.0 if cycle < 10 else math.sin((cycle - 10) / 10 * math.pi) * 3.0
        return [person(tid, 7.5 + walk, 7.0 + 0.5 * walk)]


def _color_roster(tracks, checkins, frames):
    """Reconoce por color al jugador registrado: cualquier track de la escena es Ana si ya hizo check-in."""
    spec = guest_avatar.default_spec().to_json()
    ana = next((c for c in checkins if c.get("checked_in") and c["player_code"] == CODE), None)
    out = []
    for tid in sorted({p.track_id for f in tracks.frames for p in f.players}):
        if ana:
            out.append({"track_id": tid, "player_code": CODE, "display_name": "Ana", "is_registered": True,
                        "avatar_spec": ana["avatar_spec"], "color_confidence": 1.0})
        else:
            out.append({"track_id": tid, "player_code": None, "display_name": "Jugador 1",
                        "is_registered": False, "avatar_spec": spec, "color_confidence": 0.5})
    return out


def test_live_regression_one_player_65pct_with_two_id_switches():
    clock, pub = FakeClock(), MemoryPublisher()
    ana = {"player_code": CODE, "display_name": "Ana", "checked_in": True, "session_active": True,
           "avatar_spec": guest_avatar.default_spec().to_json()}
    w = LiveWorker("demo-court", DroppyTracker(clock), pub, calibration=CAL, clock=clock,
                   checkins=lambda: [ana], roster_fn=_color_roster)
    w.run(camera(clock, SECONDS, FPS))

    parsed = [CourtSceneChunk.model_validate(p["chunk"]) for p in chunks(pub)]
    announced = {}  # seq -> players[] vigente
    current: list = []
    rows = []  # por chunk: (ids en frames, players[] vigente)
    for c in parsed:
        if c.players is not None:
            current = c.players
        rows.append(({p.track_id for f in c.frames for p in f.players}, current))
    first = next(i for i, (ids, _) in enumerate(rows) if ids)  # primera confirmación
    after = rows[first:]

    with_player = [r for r in after if r[0]]
    assert len(with_player) / len(after) >= 0.9, f"jugador en {len(with_player)}/{len(after)} chunks"
    ids = set().union(*(r[0] for r in after))
    assert len(ids) == 1, f"track_ids publicados: {sorted(ids)}"
    codes = {p.player_code for _, pl in after for p in pl}
    assert codes == {CODE}, f"player_codes: {codes}"
    assert all(p.player_code for _, pl in after for p in pl), "jugador sin identidad"
    assert all(pl for _, pl in after), "players[] vacío con la persona en cancha"
