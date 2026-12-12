"""CS-047: privacidad en el worker. Solo lo compartible llega a buckets públicos; el modo vivo no escribe video."""

import ast
import re
from pathlib import Path

from test_pipeline import (  # noqa: F401  (fixtures y fakes compartidos con el pipeline)
    PLAYER, SESSION, FakeClient, Settings, Storage, deps_for, env, make_stages, run_session,
)

USPORTS = Path(__file__).resolve().parent.parent / "usports"
PUBLIC_BUCKETS = {"avatars", "highlights", "share"}  # supabase/migrations/0001_init.sql
PRIVATE_BUCKETS = {"selfies", "videos", "worker"}
SHAREABLE = re.compile(r"\.(mp4|png|jpg|jpeg)$")


def test_worker_uploads_only_shareable_files_to_public_buckets(env):
    client, storage, tmp = env
    assert run_session(SESSION, deps_for(storage, tmp, make_stages([]))) == "ready"
    written = {b: objs for b, objs in client.buckets.items() if b in PUBLIC_BUCKETS}
    assert written, "el worker debe publicar al menos los highlights"
    for bucket, objs in written.items():
        assert bucket == "highlights"  # el worker nunca escribe avatars ni share
        for key, data in objs.items():
            assert SHAREABLE.search(key), key
            assert "selfie" not in key and "video.mp4" not in key, key
            assert data not in (b"video", b"selfie"), key  # ni la foto ni el video original, ni copiados


def test_worker_never_writes_private_media_buckets(env):
    client, storage, tmp = env
    before = {b: dict(client.buckets[b]) for b in ("videos", "selfies")}
    run_session(SESSION, deps_for(storage, tmp, make_stages([])))
    for b, objs in before.items():
        assert client.buckets[b] == objs, f"el worker no debe escribir en {b}"
    # estado y tracks (datos del jugador) solo en el bucket privado `worker`
    assert f"{PLAYER}/{SESSION}/tracks.json" in client.buckets["worker"]
    for b in PUBLIC_BUCKETS & set(client.buckets):
        assert not any(k.endswith(".json") for k in client.buckets[b])


def test_live_mode_does_not_write_video():
    """El modo vivo guarda los cuadros solo en memoria: ni archivos, ni VideoWriter, ni Storage."""
    forbidden_calls = {"VideoWriter", "imwrite", "write_bytes", "write_text", "upload", "NamedTemporaryFile", "mkstemp"}
    for name in ("live.py", "live_source.py"):
        tree = ast.parse((USPORTS / name).read_text())
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                fn = node.func
                called = fn.attr if isinstance(fn, ast.Attribute) else getattr(fn, "id", "")
                assert called not in forbidden_calls, f"{name}:{node.lineno} llama {called}"
                if called == "open":
                    modes = [a.value for a in node.args[1:2] if isinstance(a, ast.Constant)]
                    modes += [k.value.value for k in node.keywords if k.arg == "mode" and isinstance(k.value, ast.Constant)]
                    assert not any(set("wax+") & set(str(m)) for m in modes), f"{name}:{node.lineno} abre un archivo para escribir"
