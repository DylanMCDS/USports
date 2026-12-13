"""CS-072: diagnóstico del worker en vivo. Una línea `clave=valor` por chunk y los puntajes del roster. Sin red."""

import importlib.util
import logging
from pathlib import Path

import numpy as np

from test_roster import DARK, RED, hexc, registered, scene
from usports import roster
from usports.contracts import TrackFrame, TrackPlayer
from usports.live import LiveWorker, MemoryPublisher, _Sample

_spec = importlib.util.spec_from_file_location("court_live", Path(__file__).resolve().parent.parent / "scripts" / "court_live.py")
court_live = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(court_live)


def sample(t, tids):
    players = [TrackPlayer(track_id=tid, bbox=[0.1, 0.1, 0.1, 0.1], conf=0.9) for tid in tids]
    return _Sample(t, TrackFrame(t=t, players=players), np.zeros((2, 2, 3), np.uint8))


def log_line(caplog, frame_tids, buffer, identities=None, t0=1.0):
    """Publica un chunk escrito a mano y devuelve la única línea que deja."""
    worker = LiveWorker("demo-court", None, MemoryPublisher())
    worker._buffer.extend(sample(t, tids) for t, tids in buffer)
    worker._identities = identities or {}
    publisher = court_live.LoggingPublisher(MemoryPublisher())
    publisher.worker = worker
    frames = [{"t": t0 + i / 10, "players": [{"track_id": tid} for tid in tids]} for i, tids in enumerate(frame_tids)]
    payload = {"chunk": {"seq": 4, "t0": t0, "frames": frames}, "latency_ms": 120, "stride": 2}
    caplog.set_level(logging.INFO, logger="court_live")
    publisher.publish("court:demo-court", "chunk", payload)
    [line] = [r.getMessage() for r in caplog.records if r.name == "court_live"]
    return line


def test_log_line_counts_players_across_all_frames(caplog):
    line = log_line(caplog, [[7], [7, 8], [9]], [(1.0, [7])])
    assert " cuadros=3 " in line
    assert " jugadores=3 " in line
    assert " publicados=7,8,9 " in line
    assert line.endswith(" stride=2 latencia=120ms")


def test_log_line_lists_raw_detections_and_identities(caplog):
    identities = {
        7: {"is_registered": True, "player_code": "USP-0001", "display_name": "Ana"},
        8: {"is_registered": False, "player_code": None, "display_name": "Jugador 2"},
    }
    # 0.9 es de la ventana anterior: sigue en el búfer pero no cuenta. El 11 se detectó y no salió en el chunk.
    buffer = [(0.9, [7, 8]), (1.0, [7, 8]), (1.2, [7, 11]), (1.4, [7])]
    line = log_line(caplog, [[7, 8]], buffer, identities)
    assert " detectados=7:3/3,8:1/3,11:1/3 " in line
    assert " identidad=7:USP-0001,8:Jugador_2 " in line


def test_log_line_marks_track_without_identity(caplog):
    line = log_line(caplog, [[5]], [(1.0, [5])])
    assert " identidad=5:sin-identidad " in line


def test_roster_logs_match_scores_per_track(caplog):
    tracks, frames = scene({1: (RED, DARK, 40), 2: (RED, DARK, 300)})
    ana = registered(hexc(RED), hexc(DARK))
    caplog.set_level(logging.INFO, logger="usports.roster")
    players = roster.build(tracks, [ana], frames)
    lines = [r.getMessage() for r in caplog.records if r.name == "usports.roster"]
    assert len(lines) == 2
    assigned = next(p["track_id"] for p in players if p["is_registered"])
    for tid, line in zip((1, 2), lines):
        assert line.startswith(f"match track={tid} puntajes=USP-0001:")
        assert " paso=si " in line
        assert line.endswith(f"asignado={'USP-0001' if tid == assigned else '-'}")

    caplog.clear()
    roster.build(tracks, [], frames)
    lines = [r.getMessage() for r in caplog.records if r.name == "usports.roster"]
    assert lines == [f"match track={tid} puntajes=- mejor=- paso=no asignado=-" for tid in (1, 2)]
