"""CS-074: `court_scene_chunk` lleva `half_court` (opcional) junto con `players[]`, con el valor de `scene.half_court`."""

from __future__ import annotations

import json
from pathlib import Path

from test_live import FakeClock, FakeTracker, camera, chunks, worker
from test_scene import CAL
from usports.contracts import CourtCalibration, CourtSceneChunk
from usports.live import MemoryPublisher

SCHEMA = json.loads((Path(__file__).resolve().parents[2] / "contracts" / "court_scene.schema.json").read_text())

FULL = CourtCalibration.model_validate({"corners": [c.model_dump() for c in CAL.corners], "width_m": 15, "length_m": 28})


def _announced(cal) -> list[dict]:
    clock, pub = FakeClock(), MemoryPublisher()
    w = worker(clock, FakeTracker(clock), pub)
    w.calibration = cal
    w.run(camera(clock, 6.0))
    return [p["chunk"] for p in chunks(pub) if "players" in p["chunk"]]


def test_chunk_carries_half_court_from_scene():
    half = _announced(CAL)  # CAL es media cancha (14 m)
    assert half and all(c["half_court"] is True for c in half)
    full = _announced(FULL)
    assert full and all(c["half_court"] is False for c in full)


def test_chunk_without_half_court_still_validates():
    announced = _announced(CAL)[0]
    old = {k: v for k, v in announced.items() if k != "half_court"}
    assert "half_court" in SCHEMA["$defs"]["court_scene_chunk"]["properties"]
    assert "half_court" not in SCHEMA["$defs"]["court_scene_chunk"]["required"]
    assert CourtSceneChunk.model_validate(old).half_court is None
    assert CourtSceneChunk.model_validate({**old, "half_court": True}).half_court is True
