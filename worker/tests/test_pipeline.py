"""Tests del pipeline de sesión (CS-011): etapas falsas inyectadas y storage en memoria."""

import json
import time
from dataclasses import replace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from usports.jobs import JobManager
from usports.pipeline import STAGES, Deps, StageYield, run_session
from usports.routes import get_deps, get_manager, router
from usports.settings import Settings
from usports.storage import Storage

PLAYER = "11111111-1111-1111-1111-111111111111"
SESSION = "22222222-2222-2222-2222-222222222222"


class _Query:
    def __init__(self, db, table):
        self.db, self.table, self.op, self.payload, self.filters = db, table, "select", None, []

    def select(self, *_a, **_k):
        return self

    def update(self, fields):
        self.op, self.payload = "update", fields
        return self

    def insert(self, rows):
        self.op, self.payload = "insert", rows
        return self

    def delete(self):
        self.op = "delete"
        return self

    def eq(self, col, val):
        self.filters.append((col, val))
        return self

    def single(self):
        return self

    def execute(self):
        rows = self.db.tables.setdefault(self.table, [])
        match = [r for r in rows if all(r.get(c) == v for c, v in self.filters)]
        if self.op == "update":
            for r in match:
                r.update(self.payload)
            self.db.history.append((self.table, dict(self.payload)))
        elif self.op == "delete":
            rows[:] = [r for r in rows if r not in match]
        elif self.op == "insert":
            rows.extend(self.payload if isinstance(self.payload, list) else [self.payload])
        return type("R", (), {"data": match[0] if match else None})()


class _Bucket:
    def __init__(self, files):
        self.files = files

    def upload(self, path, data, _opts=None):
        self.files[path] = data

    def download(self, path):
        if path not in self.files:
            raise FileNotFoundError(path)
        return self.files[path]

    def get_public_url(self, path):
        return f"mem://{path}"


class FakeClient:
    def __init__(self):
        self.tables = {
            "sessions": [
                {"id": SESSION, "player_id": PLAYER, "status": "processing", "progress": 0,
                 "video_path": f"{PLAYER}/video.mp4"}
            ],
            "players": [{"id": PLAYER, "selfie_path": f"{PLAYER}/selfie.jpg", "avatar_spec": None}],
        }
        self.buckets: dict[str, dict] = {}
        self.history: list = []
        self.storage = self

    def from_(self, name):
        return _Bucket(self.buckets.setdefault(name, {}))

    def table(self, name):
        return _Query(self, name)

    @property
    def session(self):
        return self.tables["sessions"][0]


@pytest.fixture
def env(tmp_path):
    client = FakeClient()
    client.buckets["videos"] = {f"{PLAYER}/video.mp4": b"video"}
    client.buckets["selfies"] = {f"{PLAYER}/selfie.jpg": b"selfie"}
    return client, Storage(client), tmp_path


FAKED = ("track", "identify", "metrics", "highlights", "recap")


def make_stages(calls, fail=()):
    """Reemplaza track..recap por etapas falsas que anotan su ejecución."""

    def fake(name):
        def fn(ctx):
            calls.append(name)
            if name in fail:
                raise RuntimeError(f"boom {name}")
            ctx.report(0.5)
            if name == "track":
                ctx.artifacts["tracks"] = {"fps": 30}
            if name == "metrics":
                ctx.artifacts["metrics"] = {"distance_m": 10}
            if name == "highlights":
                (ctx.workdir / "clip0.mp4").write_bytes(b"clip")
                ctx.local_files.append("clip0.mp4")
                ctx.artifacts["highlights"] = [
                    {"kind": "sprint", "start_s": 1.0, "end_s": 3.0, "caption": "Sprint", "score": 0.9,
                     "clip_file": "clip0.mp4"}
                ]
            if name == "recap":
                ctx.artifacts["recap"] = {"title": "Hola"}

        return fn

    return [replace(s, fn=fake(s.name)) if s.name in FAKED else s for s in STAGES]


def deps_for(storage, tmp_path, stages, **kw):
    return Deps(storage=storage, settings=Settings(worker_token="tok"), stages=stages, workdir_root=tmp_path, **kw)


def test_runs_stages_in_order_and_marks_ready(env):
    client, storage, tmp = env
    calls = []
    out = run_session(SESSION, deps_for(storage, tmp, make_stages(calls)))
    assert out == "ready"
    assert calls == list(FAKED)
    assert [s.name for s in STAGES] == ["download", "track", "identify", "metrics", "highlights", "recap", "upload"]
    assert client.session["status"] == "ready" and client.session["progress"] == 100
    assert client.session["tracks_path"] == f"{PLAYER}/{SESSION}/tracks.json"
    assert json.loads(client.buckets["videos"][client.session["tracks_path"]]) == {"fps": 30}
    assert client.session["metrics"] == {"distance_m": 10} and client.session["recap"] == {"title": "Hola"}
    clip = f"{PLAYER}/{SESSION}/clips/clip0.mp4"
    assert client.buckets["highlights"][clip] == b"clip"
    assert client.tables["highlights"][0]["clip_path"] == clip


def test_progress_is_monotonic(env):
    client, storage, tmp = env
    run_session(SESSION, deps_for(storage, tmp, make_stages([], fail={"highlights"})))
    values = [h[1]["progress"] for h in client.history if "progress" in h[1]]
    assert values == sorted(values) and values[-1] == 100 and len(set(values)) > 5


def test_highlight_failure_degrades_without_failing_session(env):
    client, storage, tmp = env
    out = run_session(SESSION, deps_for(storage, tmp, make_stages([], fail={"highlights", "recap"})))
    assert out == "ready" and client.session["status"] == "ready"
    assert client.session.get("recap") is None
    assert "highlights" not in client.tables


def test_required_stage_failure_marks_failed_with_stage(env):
    client, storage, tmp = env
    out = run_session(SESSION, deps_for(storage, tmp, make_stages([], fail={"metrics"})))
    assert out == "failed"
    assert client.session["status"] == "failed" and client.session["stage"] == "metrics"
    assert "metrics" in client.session["error"] and "boom" in client.session["error"]


def test_missing_stage_module_fails_clearly(env):
    client, storage, tmp = env
    out = run_session(SESSION, deps_for(storage, tmp, STAGES))
    assert out == "failed" and "usports.tracking" in client.session["error"]


def test_rejects_foreign_video_path(env):
    client, storage, tmp = env
    client.session["video_path"] = "99999999-9999-9999-9999-999999999999/video.mp4"
    out = run_session(SESSION, deps_for(storage, tmp, make_stages([])))
    assert out == "failed" and client.session["stage"] == "download"


def test_resume_skips_completed_stages(env):
    client, storage, tmp = env
    calls = []

    def sleepy(ctx):
        calls.append("metrics")
        raise StageYield("sin tiempo")

    stages = [replace(s, fn=sleepy) if s.name == "metrics" else s for s in make_stages(calls)]
    assert run_session(SESSION, deps_for(storage, tmp, stages)) == "yielded"
    assert client.session["status"] == "processing" and client.session["stage"] == "metrics"
    assert calls == ["track", "identify", "metrics"]
    state = json.loads(client.buckets["videos"][f"{PLAYER}/{SESSION}/state.json"])
    assert state["completed"] == ["download", "track", "identify"] and state["running_since"] is None

    calls.clear()
    assert run_session(SESSION, deps_for(storage, tmp, make_stages(calls))) == "ready"
    assert calls == ["metrics", "highlights", "recap"]  # sin repetir track/identify


def test_resume_reruns_stage_whose_local_files_vanished(env):
    client, storage, tmp = env
    calls = []

    def sleepy(ctx):
        raise StageYield("x")

    stages = [replace(s, fn=sleepy) if s.name == "recap" else s for s in make_stages(calls)]
    assert run_session(SESSION, deps_for(storage, tmp, stages)) == "yielded"
    (tmp / SESSION / "clip0.mp4").unlink()  # otra instancia: disco perdido
    calls.clear()
    assert run_session(SESSION, deps_for(storage, tmp, make_stages(calls))) == "ready"
    assert "highlights" in calls and "track" not in calls


def test_fresh_running_since_blocks_other_instance_but_stale_does_not(env):
    client, storage, tmp = env
    key = f"{PLAYER}/{SESSION}/state.json"
    fresh = {"completed": [], "artifacts": {}, "running_since": time.time()}
    client.buckets["videos"][key] = json.dumps(fresh).encode()
    assert run_session(SESSION, deps_for(storage, tmp, make_stages([]))) == "busy"
    stale = {"completed": [], "artifacts": {}, "running_since": time.time() - 9999}
    client.buckets["videos"][key] = json.dumps(stale).encode()
    assert run_session(SESSION, deps_for(storage, tmp, make_stages([]))) == "ready"


def test_time_budget_exhausted_yields_between_stages(env):
    client, storage, tmp = env
    now = [0.0]

    def clock():
        now[0] += 100.0
        return now[0]

    out = run_session(SESSION, deps_for(storage, tmp, make_stages([]), time_budget_s=250, clock=clock))
    assert out == "yielded" and client.session["status"] == "processing"


# --- API ---------------------------------------------------------------------
def make_app(storage, tmp, stages):
    app = FastAPI()
    app.include_router(router)
    deps = deps_for(storage, tmp, stages)
    manager = JobManager()
    app.dependency_overrides[get_deps] = lambda: deps
    app.dependency_overrides[get_manager] = lambda: manager
    return TestClient(app), manager


def test_rejects_requests_without_worker_token(env):
    _, storage, tmp = env
    c, _ = make_app(storage, tmp, make_stages([]))
    assert c.post(f"/sessions/{SESSION}/process").status_code == 401
    assert c.post(f"/sessions/{SESSION}/process", headers={"Authorization": "Bearer nope"}).status_code == 401
    assert c.get(f"/sessions/{SESSION}/status").status_code == 401


def test_process_sync_and_status(env):
    _, storage, tmp = env
    c, _ = make_app(storage, tmp, make_stages([]))
    h = {"Authorization": "Bearer tok"}
    r = c.post(f"/sessions/{SESSION}/process?sync=1", headers=h)
    assert r.status_code == 200 and r.json()["outcome"] == "ready"
    s = c.get(f"/sessions/{SESSION}/status", headers=h).json()
    assert s["status"] == "ready" and s["progress"] == 100 and s["running"] is False


def test_process_async_returns_202(env):
    client, storage, tmp = env
    c, manager = make_app(storage, tmp, make_stages([]))
    r = c.post(f"/sessions/{SESSION}/process", headers={"Authorization": "Bearer tok"})
    assert r.status_code == 202
    manager.join(SESSION, timeout=10)
    assert client.session["status"] == "ready"


def test_unknown_session_is_404(env):
    _, storage, tmp = env
    c, _ = make_app(storage, tmp, make_stages([]))
    r = c.post("/sessions/nope/process", headers={"Authorization": "Bearer tok"})
    assert r.status_code == 404


def test_in_process_lock_one_job_per_session():
    m = JobManager()
    assert m.try_acquire("s") is True
    assert m.try_acquire("s") is False
    m.release("s")
    assert m.try_acquire("s") is True
