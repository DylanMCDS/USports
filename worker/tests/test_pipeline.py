"""Tests del pipeline de sesión (CS-011): etapas falsas inyectadas y storage en memoria."""

import json
import time
from pathlib import Path
from dataclasses import replace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from usports.jobs import JobManager
from usports.pipeline import STAGES, Deps, StageYield, run_session
from usports.routes import get_deps, get_manager, router
from usports.settings import Settings
from usports.storage import Storage

FIX = Path(__file__).parent / "fixtures"
METRICS = json.loads((FIX / "session_metrics.json").read_text())
RECAP = json.loads((FIX / "recap.json").read_text())

# Espejo de los allowed_mime_types de supabase/migrations (0001 y 0002)
ALLOWED_MIME = {
    "selfies": {"image/jpeg", "image/png", "image/webp"},
    "videos": {"video/mp4", "video/quicktime", "video/webm"},
    "avatars": {"image/png", "image/webp"},
    "highlights": {"video/mp4", "image/jpeg", "image/png"},
    "share": {"video/mp4", "image/png", "image/jpeg"},
    "worker": {"application/json"},
}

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

    def limit(self, _n):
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
        return type("R", (), {"data": list(match) if self.op == "select" else None})()


class _Bucket:
    def __init__(self, name, files):
        self.name, self.files = name, files

    def upload(self, path, data, opts=None):
        mime = (opts or {}).get("content-type", "application/octet-stream")
        if self.name in ALLOWED_MIME and mime not in ALLOWED_MIME[self.name]:
            raise ValueError(f"mime type {mime} is not supported by bucket {self.name}")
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
        return _Bucket(name, self.buckets.setdefault(name, {}))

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


FAKED = ("track", "identify", "metrics", "scene", "highlights", "recap")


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
                ctx.artifacts["metrics"] = dict(METRICS)
            if name == "scene":
                ctx.artifacts["scene_path"] = f"worker/{ctx.player_id}/{ctx.session_id}/scene.json"
            if name == "highlights":
                (ctx.workdir / "clip0.mp4").write_bytes(b"clip")
                ctx.local_files.append("clip0.mp4")
                ctx.artifacts["highlights"] = [
                    {"kind": "sprint", "start_s": 1.0, "end_s": 3.0, "caption": "Sprint", "score": 0.9,
                     "clip_file": "clip0.mp4"}
                ]
            if name == "recap":
                ctx.artifacts["recap"] = dict(RECAP)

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
    assert [s.name for s in STAGES] == ["download", "track", "identify", "metrics", "scene", "highlights", "recap", "upload"]
    assert client.session["status"] == "ready" and client.session["progress"] == 100
    assert client.session["tracks_path"] == f"worker/{PLAYER}/{SESSION}/tracks.json"
    assert json.loads(client.buckets["worker"][f"{PLAYER}/{SESSION}/tracks.json"]) == {"fps": 30}
    assert client.session["metrics"] == METRICS and client.session["recap"] == RECAP
    clip = f"{PLAYER}/{SESSION}/clips/clip0.mp4"
    assert client.buckets["highlights"][clip] == b"clip"
    assert client.tables["highlights"][0]["clip_path"] == clip


def test_stage_weights_sum_to_100():
    assert sum(s.weight for s in STAGES) == 100


def test_scene_failure_degrades_without_failing_session(env):
    client, storage, tmp = env
    calls = []
    out = run_session(SESSION, deps_for(storage, tmp, make_stages(calls, fail={"scene"})))
    assert out == "ready" and client.session["status"] == "ready"
    assert calls == list(FAKED)  # highlights y recap siguen corriendo tras el fallo de scene
    assert client.session["metrics"] == METRICS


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
    assert not client.tables.get("highlights")


def test_required_stage_failure_marks_failed_with_stage(env):
    client, storage, tmp = env
    out = run_session(SESSION, deps_for(storage, tmp, make_stages([], fail={"metrics"})))
    assert out == "failed"
    assert client.session["status"] == "failed" and client.session["stage"] == "metrics"
    assert "metrics" in client.session["error"] and "boom" in client.session["error"]


def test_missing_stage_module_fails_clearly(env):
    client, storage, tmp = env
    # `track` ya existe (CS-019): se apunta a un módulo que nunca existirá para probar el mensaje
    stages = [replace(s, ref="usports.no_existe:stage") if s.name == "track" else s for s in STAGES]
    out = run_session(SESSION, deps_for(storage, tmp, stages))
    assert out == "failed" and "usports.no_existe" in client.session["error"]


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
    state = json.loads(client.buckets["worker"][f"{PLAYER}/{SESSION}/state.json"])
    assert state["completed"] == ["download", "track", "identify"] and state["running_since"] is None

    calls.clear()
    assert run_session(SESSION, deps_for(storage, tmp, make_stages(calls))) == "ready"
    assert calls == ["metrics", "scene", "highlights", "recap"]  # sin repetir track/identify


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
    client.buckets.setdefault("worker", {})[key] = json.dumps(fresh).encode()
    assert run_session(SESSION, deps_for(storage, tmp, make_stages([]))) == "busy"
    stale = {"completed": [], "artifacts": {}, "running_since": time.time() - 9999}
    client.buckets.setdefault("worker", {})[key] = json.dumps(stale).encode()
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


# --- seguridad y robustez (revisión de CS-011) ----------------------------------
def test_pipeline_never_uploads_json_to_videos_bucket(env):
    client, storage, tmp = env
    assert run_session(SESSION, deps_for(storage, tmp, make_stages([]))) == "ready"
    assert set(client.buckets["videos"]) == {f"{PLAYER}/video.mp4"}  # nada nuevo en videos
    assert f"{PLAYER}/{SESSION}/state.json" in client.buckets["worker"]
    with pytest.raises(ValueError):  # el fake imita el allowlist de mime de la migración
        storage.upload_json("videos", f"{PLAYER}/x.json", {})


def test_state_cannot_be_forged_from_videos_bucket(env):
    client, storage, tmp = env
    forged = {"completed": ["download", "track", "identify", "metrics", "highlights", "recap"],
              "artifacts": {"metrics": {"distance_m": 99999}, "recap": {"title": "falso"}},
              "running_since": time.time() + 10**9}
    client.buckets["videos"][f"{PLAYER}/{SESSION}/state.json"] = json.dumps(forged).encode()
    calls = []
    assert run_session(SESSION, deps_for(storage, tmp, make_stages(calls))) == "ready"
    assert calls == list(FAKED)
    assert client.session["metrics"] == METRICS


def test_future_running_since_in_worker_state_is_ignored(env):
    client, storage, tmp = env
    client.buckets["worker"] = {f"{PLAYER}/{SESSION}/state.json": json.dumps(
        {"completed": [], "artifacts": {}, "running_since": time.time() + 10**9}).encode()}
    assert run_session(SESSION, deps_for(storage, tmp, make_stages([]))) == "ready"


def test_invalid_metrics_fail_upload_and_are_not_written(env):
    client, storage, tmp = env
    stages = make_stages([])
    bad = lambda ctx: ctx.artifacts.update(metrics={"distance_m": -5})  # noqa: E731
    stages = [replace(s, fn=bad) if s.name == "metrics" else s for s in stages]
    assert run_session(SESSION, deps_for(storage, tmp, stages)) == "failed"
    assert client.session["stage"] == "upload" and "metrics" not in client.session


def test_invalid_recap_degrades_without_failing(env):
    client, storage, tmp = env
    stages = make_stages([])
    bad = lambda ctx: ctx.artifacts.update(recap={"title": "solo titulo"})  # noqa: E731
    stages = [replace(s, fn=bad) if s.name == "recap" else s for s in stages]
    assert run_session(SESSION, deps_for(storage, tmp, stages)) == "ready"
    assert client.session.get("recap") is None and client.session["metrics"] == METRICS


def test_tracks_are_stored_as_own_file_with_reference_only(env):
    client, storage, tmp = env
    run_session(SESSION, deps_for(storage, tmp, make_stages([])))
    state = json.loads(client.buckets["worker"][f"{PLAYER}/{SESSION}/state.json"])
    assert "tracks" not in state["artifacts"]
    assert state["artifacts"]["tracks_ref"] == f"{PLAYER}/{SESSION}/tracks.json"


def test_old_highlight_rows_are_deleted_even_with_no_new_ones(env):
    client, storage, tmp = env
    client.tables["highlights"] = [{"session_id": SESSION, "clip_path": "viejo"}, {"session_id": "otra"}]
    out = run_session(SESSION, deps_for(storage, tmp, make_stages([], fail={"highlights"})))
    assert out == "ready"
    assert client.tables["highlights"] == [{"session_id": "otra"}]


def test_workdir_removed_on_ready(env):
    client, storage, tmp = env
    assert run_session(SESSION, deps_for(storage, tmp, make_stages([]))) == "ready"
    assert not (tmp / SESSION).exists()


def test_workdir_removed_on_failed(env):
    _, storage, tmp = env
    out = run_session(SESSION, deps_for(storage, tmp, make_stages([], fail={"metrics"})))
    assert out == "failed" and not (tmp / SESSION).exists()


def test_get_row_none_only_when_no_rows_and_errors_propagate(env):
    client, storage, _ = env
    assert storage.get_row("sessions", "nope") is None

    class Boom:
        def table(self, _n):
            raise ConnectionError("caído")

    with pytest.raises(ConnectionError):
        Storage(Boom()).get_row("sessions", SESSION)


def test_empty_worker_token_gives_503_before_building_supabase_client(monkeypatch):
    from usports import routes

    def explode():
        raise AssertionError("no debe construir el cliente de Supabase")

    monkeypatch.setattr(routes, "get_storage", explode)
    monkeypatch.setattr(routes, "get_settings", lambda: Settings(worker_token=""))
    routes.get_deps.cache_clear()
    app = FastAPI()
    app.include_router(router)
    r = TestClient(app).post(f"/sessions/{SESSION}/process", headers={"Authorization": "Bearer x"})
    assert r.status_code == 503 and "WORKER_TOKEN" in r.json()["detail"]


def test_vercel_env_defaults_to_sync(env, monkeypatch):
    _, storage, tmp = env
    monkeypatch.setenv("VERCEL", "1")
    c, _ = make_app(storage, tmp, make_stages([]))
    r = c.post(f"/sessions/{SESSION}/process", headers={"Authorization": "Bearer tok"})
    assert r.status_code == 200 and r.json()["outcome"] == "ready"


def test_sync_when_job_is_busy_returns_202_running(env):
    _, storage, tmp = env
    c, manager = make_app(storage, tmp, make_stages([]))
    assert manager.try_acquire(SESSION)
    r = c.post(f"/sessions/{SESSION}/process?sync=1", headers={"Authorization": "Bearer tok"})
    assert r.status_code == 202 and r.json()["outcome"] == "running"


def test_recap_stage_adapter_builds_recap_from_artifacts(env, monkeypatch):
    from usports import recap as recap_mod
    from usports.contracts import Recap

    client, storage, tmp = env
    seen = {}

    def fake_make_recap(metrics, avatar_spec, highlights):
        seen.update(metrics=metrics, avatar=avatar_spec, highlights=highlights)
        return Recap.model_validate(RECAP)

    monkeypatch.setattr(recap_mod, "make_recap", fake_make_recap)
    avatar = json.loads((FIX / "avatar_spec.json").read_text())
    client.tables["players"][0]["avatar_spec"] = avatar
    ctx = _ctx(storage, tmp, {"metrics": dict(METRICS), "highlights": [
        {"kind": "sprint", "start_s": 1.0, "end_s": 3.0, "caption": "Sprint", "score": 0.9, "clip_file": "c.mp4"}]})
    ctx.player = client.tables["players"][0]
    recap_mod.stage(ctx)
    assert ctx.artifacts["recap"] == RECAP and len(seen["highlights"]) == 1


def _ctx(storage, tmp, artifacts):
    from usports.pipeline import StageContext

    return StageContext(session_id=SESSION, session={}, player_id=PLAYER, player={}, workdir=tmp,
                        storage=storage, settings=Settings(), artifacts=artifacts)


def test_download_stage_fetches_avatar_and_tolerates_failure(tmp_path):
    from usports.pipeline import StageContext, download_stage

    class S:
        def __init__(self, fail_avatar):
            self.fail_avatar = fail_avatar

        def download_owned(self, bucket, path, owner):
            if bucket == "avatars" and self.fail_avatar:
                raise RuntimeError("boom")
            return b"x"

    for fail in (False, True):
        wd = tmp_path / f"w{fail}"
        ctx = StageContext(
            session_id="s", session={"video_path": "p1/v.mp4"}, player_id="p1",
            player={"avatar_png_path": "p1/a.png"}, workdir=wd, storage=S(fail),
            settings=None, report=lambda f: None, time_left=lambda: 100.0,
        )
        download_stage(ctx)
        assert (wd / "avatar.png").exists() is (not fail)
        assert (wd / "video.mp4").exists()


def test_unconfirmed_session_has_no_metrics(env):
    client, storage, tmp = env
    calls = []
    stages = make_stages(calls)
    unconfirmed = {"confirmed": False, "confidence": 0.1, "reason": "No pudimos confirmar que eras tú"}

    def identify(ctx):
        calls.append("identify")
        ctx.artifacts["match"] = dict(unconfirmed)

    stages = [replace(s, fn=identify) if s.name == "identify" else s for s in stages]
    out = run_session(SESSION, deps_for(storage, tmp, stages))
    assert out == "ready"
    assert calls == ["track", "identify"]  # sin metrics, scene, highlights ni recap
    assert client.session["status"] == "ready" and client.session["progress"] == 100
    assert client.session["match"] == unconfirmed
    assert client.session.get("metrics") is None and client.session.get("recap") is None
    assert client.tables.get("highlights", []) == []


def test_confirmed_session_writes_match_and_metrics(env):
    client, storage, tmp = env
    calls = []
    confirmed = {"confirmed": True, "confidence": 0.9, "reason": "Te encontramos por la playera roja #23"}

    def identify(ctx):
        ctx.artifacts["match"] = dict(confirmed)

    stages = [replace(s, fn=identify) if s.name == "identify" else s for s in make_stages(calls)]
    assert run_session(SESSION, deps_for(storage, tmp, stages)) == "ready"
    assert "metrics" in calls and client.session["match"] == confirmed
    assert client.session["metrics"] == METRICS
