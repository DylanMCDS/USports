"""CS-016 · Integración de punta a punta, parte local: pipeline sobre el video de ejemplo y `scripts/demo-check.sh`.

Sin red: Storage en memoria (FakeClient de test_pipeline), el modelo de pose se sustituye por uno que reproduce
las detecciones del paquete de ejemplo (CS-032) y los servidores de `demo-check.sh` son falsos y locales.
"""

import json
import os
import subprocess
import threading
from dataclasses import replace
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import numpy as np
import pytest

from usports import tracking
from usports.contracts import SessionMetrics, Tracks
from usports.pipeline import STAGES, run_session
from usports.tracking import RawPerson

from test_pipeline import PLAYER, SESSION, RECAP, FakeClient, deps_for
from usports.storage import Storage

EX = Path(__file__).resolve().parent.parent / "example"
SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "demo-check.sh"
EXAMPLE_TRACKS = json.loads((EX / "tracks.json").read_text())


# --- pipeline sobre el video de ejemplo --------------------------------------------------------------
class ReplayPose:
    """«YOLO» de prueba: devuelve las cajas del paquete de ejemplo para el frame que el pipeline está leyendo."""

    def __init__(self, current):
        self.current = current

    def persons(self, frame):
        h, w = frame.shape[:2]
        out = []
        for p in EXAMPLE_TRACKS["frames"][self.current["idx"]]["players"]:
            x, y, bw, bh = p["bbox"]
            xyxy = [x * w, y * h, (x + bw) * w, (y + bh) * h]
            kp = np.tile(np.array([[(xyxy[0] + xyxy[2]) / 2, (xyxy[1] + xyxy[3]) / 2, 0.9]]), (17, 1))
            out.append(RawPerson(track_id=p["track_id"] + 1, xyxy=xyxy, conf=p["conf"], keypoints=kp))
        return out


def test_pipeline_on_sample_video_finds_target(monkeypatch, tmp_path):
    current = {"idx": 0}
    real_iter = tracking.iter_frames

    def spy(path, stride, start=0):
        for idx, t, frame in real_iter(path, stride, start=start):
            current["idx"] = idx
            yield idx, t, frame

    monkeypatch.setattr(tracking, "iter_frames", spy)
    monkeypatch.setattr(tracking, "_load_models", lambda imgsz, device: (ReplayPose(current), None))

    client = FakeClient()
    client.buckets["videos"] = {f"{PLAYER}/video.mp4": (EX / "video.mp4").read_bytes()}
    client.buckets["selfies"] = {}
    client.tables["players"][0].update(
        selfie_path=None, avatar_spec=json.loads((EX / "avatar_spec.json").read_text())
    )
    # track, identify y metrics son las etapas reales; scene/highlights/recap quedan como falsas (recap = Claude grabado)
    def fake(name):
        def fn(ctx):
            if name == "recap":
                ctx.artifacts["recap"] = dict(RECAP)
            if name == "highlights":
                ctx.artifacts["highlights"] = []
        return fn

    stages = [replace(s, fn=fake(s.name)) if s.name in ("scene", "highlights", "recap") else s for s in STAGES]
    out = run_session(SESSION, deps_for(Storage(client), tmp_path, stages))

    assert out == "ready", client.session.get("error")
    assert client.session["status"] == "ready"
    tracks = Tracks.model_validate(json.loads(client.buckets["worker"][f"{PLAYER}/{SESSION}/tracks.json"]))
    assert tracks.target_track_ids, "el pipeline no encontró al jugador objetivo"
    assert client.session["match"]["confirmed"] is True
    metrics = SessionMetrics.model_validate(client.session["metrics"])
    assert metrics.estimated is True
    assert metrics.distance_m > 0 and metrics.top_speed_kmh > 0 and metrics.on_court_s > 0


# --- scripts/demo-check.sh con servidores falsos -----------------------------------------------------
BUCKETS = ["selfies", "videos", "avatars", "highlights", "share", "worker"]


class _Fake(BaseHTTPRequestHandler):
    buckets = list(BUCKETS)
    health_ok = True
    missing_columns: set = set()

    def log_message(self, *a):
        pass

    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/health":
            return self._send(200 if self.health_ok else 503, {"ok": self.health_ok})
        if self.headers.get("apikey") != "service-secret-123":
            return self._send(401, {"message": "sin credenciales"})
        if path == "/storage/v1/bucket":
            return self._send(200, [{"id": b, "name": b} for b in self.buckets])
        if path.startswith("/rest/v1/"):
            cols = set(query.split("select=")[-1].split("&")[0].split(","))
            if cols & self.missing_columns:
                return self._send(400, {"code": "42703", "message": "column does not exist"})
            return self._send(200, [])
        self._send(404, {})


@pytest.fixture
def fake_server():
    _Fake.buckets, _Fake.health_ok, _Fake.missing_columns = list(BUCKETS), True, set()
    srv = HTTPServer(("127.0.0.1", 0), _Fake)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_port}"
    srv.shutdown()


@pytest.fixture
def models(tmp_path):
    d = tmp_path / "models"
    d.mkdir()
    for n in ("yolo11n-pose.pt", "yolo11n.pt"):
        (d / n).write_bytes(b"pesos")
    return d


def run_check(url, models_dir, *args, env_extra=None, drop=()):
    env = {k: v for k, v in os.environ.items() if not k.startswith(("NEXT_PUBLIC_", "SUPABASE_", "ANTHROPIC_", "WORKER_"))}
    env.update(
        NEXT_PUBLIC_SUPABASE_URL=url,
        NEXT_PUBLIC_SUPABASE_ANON_KEY="anon-secret-456",
        SUPABASE_SERVICE_ROLE_KEY="service-secret-123",
        ANTHROPIC_API_KEY="sk-ant-secret-789",
        WORKER_URL=url,
        WORKER_TOKEN="worker-secret-000",
    )
    env.update(env_extra or {})
    for d in drop:
        env.pop(d, None)
    p = subprocess.run(
        ["bash", str(SCRIPT), "--models-dir", str(models_dir), *args],
        capture_output=True, text=True, env=env, timeout=60,
    )
    return p.returncode, p.stdout + p.stderr


def test_demo_check_passes_when_everything_is_ready(fake_server, models):
    code, out = run_check(fake_server, models)
    assert code == 0, out
    assert "definida" in out and "OK" in out


def test_demo_check_never_prints_secret_values(fake_server, models):
    _, out = run_check(fake_server, models)
    for secret in ("service-secret-123", "anon-secret-456", "sk-ant-secret-789", "worker-secret-000"):
        assert secret not in out


def test_demo_check_fails_when_a_variable_is_missing(fake_server, models):
    code, out = run_check(fake_server, models, drop=("ANTHROPIC_API_KEY",))
    assert code != 0
    assert "ANTHROPIC_API_KEY" in out and "falta" in out


def test_demo_check_skips_credentialed_checks_without_service_key(fake_server, models):
    code, out = run_check(fake_server, models, drop=("SUPABASE_SERVICE_ROLE_KEY",))
    assert code != 0  # la variable falta
    assert "omitido" in out  # y lo que la necesitaba no se intenta


def test_demo_check_fails_when_migration_is_not_applied(fake_server, models):
    _Fake.missing_columns = {"scene_path"}
    code, out = run_check(fake_server, models)
    assert code != 0 and "migración" in out.lower()


def test_demo_check_fails_when_a_bucket_is_missing(fake_server, models):
    _Fake.buckets = [b for b in BUCKETS if b != "highlights"]
    code, out = run_check(fake_server, models)
    assert code != 0 and "highlights" in out


def test_demo_check_fails_when_worker_is_down(fake_server, models):
    _Fake.health_ok = False
    code, out = run_check(fake_server, models)
    assert code != 0 and "worker" in out.lower()


def test_demo_check_fails_without_yolo_weights_unless_skipped(fake_server, models):
    (models / "yolo11n.pt").unlink()
    code, out = run_check(fake_server, models)
    assert code != 0 and "yolo11n.pt" in out
    code, out = run_check(fake_server, models, "--skip", "yolo")
    assert code == 0, out
    assert "omitido" in out
