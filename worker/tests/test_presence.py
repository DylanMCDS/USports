"""CS-049: presencia en cancha. Cada jugador con sesión abierta pasa de «En cancha» a «Procesando» a «Listo» solo.

Sin red: el almacenamiento, las sesiones y el pipeline son dobles en memoria.
"""

from __future__ import annotations

import json
from pathlib import Path

from usports.contracts import CourtSceneChunk, TrackFrame, TrackPlayer, Tracks
from usports.presence import LEAVE_S, PresenceTracker

POSE = json.loads((Path(__file__).parent / "fixtures" / "court_scene_small.json").read_text())["frames"][0]["players"][0]["pose"]
DT = 0.1


class FakeStorage:
    def __init__(self, sessions: list[dict]):
        self.sessions = {s["id"]: dict(s) for s in sessions}
        self.files: dict[tuple[str, str], bytes] = {}
        self.history: dict[str, list[str]] = {s["id"]: [s["status"]] for s in sessions}

    def update_session(self, session_id, **fields):
        row = self.sessions[session_id]
        row.update(fields)
        if "status" in fields and self.history[session_id][-1] != fields["status"]:  # run_session repite "processing"
            self.history[session_id].append(fields["status"])

    def upload(self, bucket, path, data, content_type="application/octet-stream"):
        self.files[(bucket, path)] = data
        return path

    def upload_json(self, bucket, path, obj):
        return self.upload(bucket, path, json.dumps(obj).encode(), "application/json")

    def download(self, bucket, path):
        return self.files[(bucket, path)]

    def open_sessions(self):
        return [r for r in self.sessions.values() if r["status"] in ("checked_in", "recording")]

    def state_of(self, player_id, session_id):
        state = json.loads(self.download("worker", f"{player_id}/{session_id}/state.json"))
        tracks = json.loads(self.download("worker", state["artifacts"]["tracks_ref"]))
        return state, Tracks.model_validate(tracks)


class FakePipeline:
    """Hace lo que `run_session` hace con el estado: marca `processing` y al terminar `ready`."""

    def __init__(self, storage: FakeStorage):
        self.storage, self.calls = storage, []

    def __call__(self, session_id, deps):
        self.calls.append(session_id)
        self.storage.update_session(session_id, status="processing")
        self.storage.update_session(session_id, status="ready")
        return "ready"


class FakeSegments:
    segment_s = 10.0

    def __init__(self, items):
        self.items, self.done_calls = list(items), []

    def pending(self, court_id):
        return list(self.items)

    def take(self, court_id):
        return self.items.pop(0) if self.items else None

    def done(self, segment):
        self.done_calls.append(segment)


class Seg:
    def __init__(self, t0, data=b"video"):
        self.t0, self.data, self.court_id, self.path = t0, data, "c1", None


def session(sid, pid, code, status="checked_in"):
    return {"id": sid, "player_id": pid, "player_code": code, "status": status}


def make(sessions, segments=None, wall=lambda: 1000.9):
    storage = FakeStorage(sessions)
    run = FakePipeline(storage)
    tracker = PresenceTracker(
        "c1", storage, deps=object(), sessions=storage.open_sessions, run=run, submit=lambda fn: fn(),
        segments=segments, wall=wall,
    )
    return tracker, storage, run


def window(start: float, present: dict[int, tuple[float, float]], n: int = 10):
    """-> (chunk, tracks) de una ventana de 1 s con los track_id de `present` en sus posiciones."""
    frames, raw = [], []
    for i in range(n):
        t = round(start + i * DT, 4)
        frames.append(
            {
                "t": t,
                "players": [
                    {"track_id": tid, "x": x, "y": y, "heading_rad": 0.0, "speed_kmh": 5.0, "airborne_m": 0.0, "pose": POSE}
                    for tid, (x, y) in present.items()
                ],
                "ball": None,
            }
        )
        raw.append(
            TrackFrame(
                t=t,
                players=[
                    TrackPlayer(track_id=tid, bbox=[0.1 * tid, 0.1, 0.1 * tid + 0.1, 0.5], conf=0.9) for tid in present
                ],
            )
        )
    chunk = CourtSceneChunk.model_validate({"seq": int(start), "t0": frames[0]["t"], "frames": frames})
    tracks = Tracks(fps=10, width=1280, height=720, frames=raw, ball=[], target_track_ids=[])
    return chunk, tracks


def roster(*pairs):
    return [{"track_id": tid, "player_code": code, "is_registered": code is not None} for tid, code in pairs]


def feed(tracker, seconds, present, rows, start=0):
    for s in range(start, start + seconds):
        chunk, tracks = window(float(s), present)
        tracker.on_window(chunk, rows, tracks)
    return start + seconds


def test_player_leaving_court_triggers_processing():
    tracker, storage, run = make([session("s1", "p1", "AAA")])
    rows = roster((1, "AAA"))
    t = feed(tracker, 5, {1: (5.0, 5.0)}, rows)
    assert storage.sessions["s1"]["status"] == "recording"
    assert run.calls == []
    # sale de la cancha (solo queda un invitado en escena); a los 8 s justos todavía no se cierra
    t = feed(tracker, 8, {2: (9.0, 9.0)}, rows, start=t)
    assert run.calls == []
    feed(tracker, 1, {2: (9.0, 9.0)}, rows, start=t)
    assert run.calls == ["s1"]
    assert storage.history["s1"] == ["checked_in", "recording", "processing", "ready"]
    state, tracks = storage.state_of("p1", "s1")
    assert {"download", "track", "identify"} <= set(state["completed"])
    assert tracks.target_track_ids == [1]
    assert state["artifacts"]["match"]["confirmed"] is True


def test_other_players_sessions_are_not_mixed():
    tracker, storage, run = make([session("s1", "p1", "AAA"), session("s2", "p2", "BBB")])
    rows = roster((1, "AAA"), (2, "BBB"))
    t = feed(tracker, 4, {1: (4.0, 4.0), 2: (10.0, 10.0)}, rows)
    assert storage.sessions["s1"]["status"] == storage.sessions["s2"]["status"] == "recording"
    # el 1 sale y el 2 sigue jugando
    t = feed(tracker, 10, {2: (11.0, 9.0)}, rows, start=t)
    assert run.calls == ["s1"]
    assert storage.sessions["s2"]["status"] == "recording"
    _, t1 = storage.state_of("p1", "s1")
    ids1 = {p.track_id for f in t1.frames for p in f.players}
    assert ids1 == {1} and t1.target_track_ids == [1]
    assert all(f.t <= 4.0 for f in t1.frames)  # nada de lo que pasó después de que salió
    # el 2 sale después: su tramo tampoco trae al 1
    feed(tracker, 10, {}, rows, start=t)
    assert run.calls == ["s1", "s2"]
    _, t2 = storage.state_of("p2", "s2")
    assert {p.track_id for f in t2.frames for p in f.players} == {2}
    assert t2.target_track_ids == [2]
    assert min(f.t for f in t2.frames) == 0.0  # el tramo se rebasa a 0


def test_brief_absence_keeps_session_open():
    tracker, storage, run = make([session("s1", "p1", "AAA")])
    rows = roster((1, "AAA"))
    t = feed(tracker, 3, {1: (5.0, 5.0)}, rows)
    t = feed(tracker, 6, {}, rows, start=t)  # 6 s fuera < 8 s
    assert storage.sessions["s1"]["status"] == "recording" and run.calls == []
    t = feed(tracker, 3, {1: (6.0, 5.0)}, rows, start=t)  # vuelve
    assert storage.sessions["s1"]["status"] == "recording" and run.calls == []
    feed(tracker, int(LEAVE_S) + 2, {}, rows, start=t)  # ahora sí se va
    assert run.calls == ["s1"]
    _, tracks = storage.state_of("p1", "s1")
    assert any(f.t > 9.0 for f in tracks.frames)  # el tramo conserva lo de después de la ausencia breve


def test_guest_and_unregistered_tracks_never_open_a_session():
    tracker, storage, run = make([session("s1", "p1", "AAA")])
    feed(tracker, 12, {7: (5.0, 5.0)}, roster((7, None)))
    assert storage.sessions["s1"]["status"] == "checked_in" and run.calls == []


def test_clip_from_segments_is_attached_when_recording():
    seg = Seg(t0=1000.0, data=b"mp4-bytes")
    segments = FakeSegments([seg])
    tracker, storage, run = make([session("s1", "p1", "AAA")], segments=segments, wall=lambda: 1000.9)
    rows = roster((1, "AAA"))
    t = feed(tracker, 3, {1: (5.0, 5.0)}, rows)
    feed(tracker, 10, {}, rows, start=t)
    assert run.calls == ["s1"]
    assert storage.files[("videos", "p1/s1/live.mp4")] == b"mp4-bytes"
    assert storage.sessions["s1"]["video_path"] == "p1/s1/live.mp4"
    state, _ = storage.state_of("p1", "s1")
    assert "download" not in state["completed"]  # el pipeline baja el clip como cualquier video
    assert segments.done_calls  # el tramo se libera cuando nadie más lo necesita
