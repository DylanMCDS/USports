"""CS-019: seguridad del worker, presupuesto de tiempo y etapas track/metrics reanudables."""

import json
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from test_pipeline import PLAYER, SESSION, FakeClient
from usports import metrics as metrics_mod
from usports import tracking
from usports.api import app
from usports.budget import plan_tracking
from usports.contracts import SessionMetrics, Tracks
from usports.pipeline import Deps, StageContext, StageYield
from usports.routes import get_deps
from usports.settings import Settings
from usports.storage import Storage

TOKEN = "tok-123"
W, H, FPS, N = 320, 240, 20, 60


# --- seguridad -----------------------------------------------------------------
@pytest.fixture
def secured():
    deps = Deps(storage=Storage(FakeClient()), settings=Settings(worker_token=TOKEN))
    app.dependency_overrides[get_deps] = lambda: deps
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_protected_routes_require_worker_token(secured):
    for method, url in (("post", f"/sessions/{SESSION}/process"), ("get", f"/sessions/{SESSION}/status")):
        assert getattr(secured, method)(url).status_code == 401
        assert getattr(secured, method)(url, headers={"Authorization": "Bearer nope"}).status_code == 401
        assert getattr(secured, method)(url, headers={"Authorization": f"Basic {TOKEN}"}).status_code == 401
    ok = secured.get(f"/sessions/{SESSION}/status", headers={"Authorization": f"Bearer {TOKEN}"})
    assert ok.status_code == 200 and ok.json()["session_id"] == SESSION
    # la documentación automática tampoco queda expuesta sin token
    for url in ("/docs", "/redoc", "/openapi.json"):
        assert secured.get(url).status_code == 404


def test_health_is_public(secured):
    r = secured.get("/health")
    assert r.status_code == 200 and r.json() == {"ok": True, "service": "worker"}


def test_cors_is_closed(secured):
    r = secured.options(
        "/health", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "GET"}
    )
    assert "access-control-allow-origin" not in r.headers
    assert "access-control-allow-origin" not in secured.get("/health", headers={"Origin": "https://evil.example"}).headers


# --- budget --------------------------------------------------------------------
def test_budget_raises_stride_when_time_is_short():
    full = plan_tracking(frame_count=2700, fps=30, time_left_s=270, device="cpu")  # video de 90 s
    assert not full.chunked and full.est_seconds < 240 and full.stride == 4 and full.imgsz == 640
    short = plan_tracking(2700, 30, time_left_s=240, device="cpu")
    assert short.stride > full.stride and short.est_seconds <= 220
    tight = plan_tracking(2700, 30, time_left_s=100, device="cpu")
    assert tight.imgsz < 640 and not tight.chunked
    tiny = plan_tracking(2700, 30, time_left_s=40, device="cpu")
    assert tiny.chunked
    fast = plan_tracking(2700, 30, time_left_s=270, device="mps")
    assert fast.stride < full.stride and not fast.chunked


# --- etapa track reanudable ------------------------------------------------------
@pytest.fixture(scope="module")
def clip(tmp_path_factory) -> Path:
    path = tmp_path_factory.mktemp("clip") / "video.mp4"
    vw = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    for i in range(N):
        f = np.full((H, W, 3), 40, np.uint8)
        cv2.rectangle(f, (10 + 3 * i, 60), (50 + 3 * i, 140), (0, 0, 255), -1)
        vw.write(f)
    vw.release()
    return path


class FakeTracker:
    """Ve el rectángulo rojo; cada instancia reinicia los ids en 1 (como un ByteTrack nuevo)."""

    def __init__(self, counter):
        self.counter = counter

    def persons(self, frame):
        self.counter.append(1)
        ys, xs = np.where((frame[:, :, 2] > 200) & (frame[:, :, 0] < 50))
        if len(xs) == 0:
            return []
        box = [float(xs.min()), float(ys.min()), float(xs.max()), float(ys.max())]
        return [tracking.RawPerson(track_id=1, xyxy=box, conf=0.9, keypoints=None)]

    def balls(self, frame):
        return []


def _ctx(clip, tmp_path, artifacts, left):
    return StageContext(
        session_id=SESSION, session={}, player_id=PLAYER, player={}, workdir=tmp_path,
        storage=Storage(FakeClient()), settings=Settings(), artifacts=artifacts,
        paths={"video": clip}, time_left=left,
    )


def test_resumes_processing_from_saved_progress(clip, tmp_path, monkeypatch):
    calls: list[int] = []
    monkeypatch.setattr(tracking, "pick_device", lambda: "cpu")
    monkeypatch.setattr(tracking, "_load_models", lambda imgsz, device: (FakeTracker(calls), None))
    reported: list[float] = []
    artifacts: dict = {}

    # 1a invocación: solo hay tiempo para ~10 frames
    ctx = _ctx(clip, tmp_path, artifacts, lambda: 100.0 if len(calls) < 10 else 0.0)
    ctx.report = reported.append
    with pytest.raises(StageYield):
        tracking.stage(ctx)
    assert "tracks" not in artifacts
    first = json.loads(json.dumps(artifacts))["track_progress"]  # JSON-serializable (state.json)
    assert 0 < first["next_frame"] < N and 0 < len(first["samples"]) < N // 2
    done_first = len(calls)

    # 2a invocación (otra instancia, tracker nuevo): continúa desde el frame guardado
    artifacts2 = json.loads(json.dumps(artifacts))
    ctx2 = _ctx(clip, tmp_path, artifacts2, lambda: 100.0)
    ctx2.report = reported.append
    tracking.stage(ctx2)
    assert "track_progress" not in artifacts2
    tracks = Tracks.model_validate(artifacts2["tracks"])
    stride = first["stride"]
    assert len(calls) - done_first == len(range(first["next_frame"], N, stride))  # no repite frames
    assert len(tracks.frames) == len(range(0, N, stride))
    ids = {p.track_id for f in tracks.frames for p in f.players}
    assert len(ids) == 1  # el id se reconecta a través del límite entre tramos
    ts = [f.t for f in tracks.frames]
    assert ts == sorted(ts) and tracks.fps == pytest.approx(FPS / stride)
    assert reported == sorted(reported) and reported[-1] <= 1.0


def test_track_stage_single_pass_when_time_allows(clip, tmp_path, monkeypatch):
    monkeypatch.setattr(tracking, "pick_device", lambda: "cpu")
    monkeypatch.setattr(tracking, "_load_models", lambda imgsz, device: (FakeTracker([]), None))
    arts: dict = {}
    tracking.stage(_ctx(clip, tmp_path, arts, lambda: 270.0))
    assert "tracks" in arts and "track_progress" not in arts


# --- etapa metrics ---------------------------------------------------------------
def _tracks_json(target=3, n=60, fps=10.0):
    frames = []
    for i in range(n):
        x = 0.2 + 0.01 * i
        frames.append({"t": i / fps, "players": [{"track_id": target, "bbox": [x, 0.4, 0.05, 0.3], "conf": 0.9, "keypoints": None}]})
    return {"fps": fps, "width": 1280, "height": 720, "frames": frames, "ball": [], "target_track_ids": []}


class _Rows:
    def __init__(self, rows):
        self.rows = rows

    def get_row(self, table, row_id):
        return self.rows.get((table, row_id))


def _mctx(artifacts, session=None, rows=None):
    return StageContext(
        session_id=SESSION, session=session or {}, player_id=PLAYER, player={}, workdir=Path("."),
        storage=_Rows(rows or {}), settings=Settings(), artifacts=artifacts,
    )


def test_metrics_stage_writes_metrics_and_end_time():
    arts = {"tracks": _tracks_json(), "player_track_id": 3}
    metrics_mod.stage(_mctx(arts))
    m = SessionMetrics.model_validate(arts["metrics"])
    assert m.estimated and m.duration_s > 0
    assert "ended_at_s" in arts  # None si no salió de la cancha


def test_metrics_stage_uses_court_calibration_and_target_list():
    calib = {"corners": [{"x": 0.05, "y": 0.9}, {"x": 0.95, "y": 0.9}, {"x": 0.8, "y": 0.3}, {"x": 0.2, "y": 0.3}],
             "width_m": 15, "length_m": 14}
    arts = {"tracks": _tracks_json(target=5), "target_track_ids": [5]}
    metrics_mod.stage(_mctx(arts, {"court_id": "c1"}, {("courts", "c1"): {"id": "c1", "calibration": calib}}))
    m = SessionMetrics.model_validate(arts["metrics"])
    assert "4 esquinas" in m.method_notes


def test_metrics_stage_requires_a_target():
    with pytest.raises(ValueError, match="jugador"):
        metrics_mod.stage(_mctx({"tracks": _tracks_json(), "player_track_id": None}))
