"""CS-033: DEMO_MODE en el worker. Sin red: el ejemplo corre con tracks precalculados y recap de plantilla."""

import json
import socket
from dataclasses import replace
from pathlib import Path

import pytest

from test_pipeline import (  # noqa: F401  (fixtures y fakes compartidos con el pipeline)
    FAKED, METRICS, PLAYER, SESSION, STAGES, FakeClient, Settings, Storage, deps_for, env, make_stages, run_session,
)
from usports.contracts import Recap, Tracks
from usports.example import demo_stages, stage_from_bundle
from usports.settings import Settings as RealSettings

EX = Path(__file__).resolve().parent.parent / "example"
SPEC = json.loads((EX / "avatar_spec.json").read_text())


def test_demo_mode_setting_reads_env(monkeypatch):
    monkeypatch.setenv("DEMO_MODE", "1")
    assert RealSettings(_env_file=None).demo_mode is True
    monkeypatch.delenv("DEMO_MODE")
    assert RealSettings(_env_file=None).demo_mode is False


def test_demo_mode_runs_pipeline_without_network(env, monkeypatch):
    client, storage, tmp = env
    client.tables["players"][0]["avatar_spec"] = SPEC

    def no_net(*a, **k):
        raise AssertionError("DEMO_MODE no debe abrir sockets")

    monkeypatch.setattr(socket.socket, "connect", no_net)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test-no-usar")  # aunque haya llave, el recap es plantilla

    calls: list[str] = []
    base = make_stages(calls)
    # identify/metrics/scene/highlights falsos; track y recap los pone demo_stages
    base = [replace(s, fn=None) if s.name in ("track", "recap") else s for s in base]
    stages = demo_stages(base, RealSettings(demo_mode=True))
    deps = deps_for(storage, tmp, stages)
    deps.settings = RealSettings(demo_mode=True, worker_token="tok")
    assert run_session(SESSION, deps) == "ready"

    assert "track" not in calls and "recap" not in calls  # ni la etapa real ni la grabada de otro modo
    saved = json.loads(client.buckets["worker"][f"{PLAYER}/{SESSION}/tracks.json"])
    expected = Tracks.model_validate(json.loads((EX / "tracks.json").read_text())).to_json()
    assert saved == expected
    Recap.model_validate(client.session["recap"])  # plantilla local válida
    assert client.session["recap"] != {}


def test_stage_from_bundle_delivers_precomputed_tracks(tmp_path):
    ctx = type("C", (), {"artifacts": {}, "report": lambda self, f: None})()
    stage_from_bundle(ctx)
    assert ctx.artifacts["tracks"]["frames"]
    assert ctx.artifacts["demo_data"] is True


def test_demo_stages_untouched_when_demo_mode_off():
    stages = demo_stages(list(STAGES), RealSettings(demo_mode=False))
    assert [(s.name, s.ref, s.fn) for s in stages] == [(s.name, s.ref, s.fn) for s in STAGES]


def test_demo_stages_swaps_track_and_recap_when_on():
    stages = demo_stages(list(STAGES), RealSettings(demo_mode=True))
    by = {s.name: s for s in stages}
    assert by["track"].fn is stage_from_bundle
    assert by["recap"].fn is not None and by["recap"].fn is not STAGES[6].fn
    assert [s.name for s in stages] == [s.name for s in STAGES]


def test_get_deps_registers_demo_stages_only_with_demo_mode(monkeypatch):
    from usports import routes

    def names(demo):
        monkeypatch.setenv("DEMO_MODE", "1" if demo else "0")
        from usports import settings as st
        st.get_settings.cache_clear()
        routes.get_deps.cache_clear()
        monkeypatch.setattr(routes, "get_storage", lambda: object())
        return {s.name: s.fn for s in routes.get_deps().stages}

    try:
        off, on = names(False), names(True)
    finally:
        from usports import settings as st
        st.get_settings.cache_clear()
        routes.get_deps.cache_clear()
    assert off["track"] is None and on["track"] is stage_from_bundle
