"""Tests de contratos: fixtures vs JSON Schemas, modelos pydantic y adaptador de storage."""

import json
import re
from pathlib import Path

import pytest
from pydantic import ValidationError

ROOT = Path(__file__).resolve().parents[2]
SCHEMAS = ROOT / "contracts"
FIXTURES = Path(__file__).resolve().parent / "fixtures"


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def _resolve(schema: dict, root: dict) -> tuple[dict, dict]:
    """Resuelve `$ref` locales (`#/...`) y a archivos hermanos (`avatar_spec.schema.json#/...`).

    Devuelve (esquema, raíz): al saltar a otro archivo la raíz cambia, porque sus `$defs` son suyos.
    """
    ref = schema.get("$ref")
    if ref is None:
        return schema, root
    file_part, _, pointer = ref.partition("#")
    if file_part:
        root = json.loads((SCHEMAS / file_part).read_text(encoding="utf-8"))
    node = root
    for part in pointer.removeprefix("/").split("/"):
        if part:
            node = node[part]
    return _resolve(node, root)


def validate(value, schema: dict, root: dict | None = None, path: str = "$") -> list[str]:
    """Validador mínimo del subconjunto de JSON Schema que usan los contratos."""
    root = root or schema
    schema, root = _resolve(schema, root)
    errs: list[str] = []
    if "const" in schema and value != schema["const"]:
        errs.append(f"{path}: debe ser {schema['const']!r}")
    if "enum" in schema and value not in schema["enum"]:
        errs.append(f"{path}: {value!r} no está en {schema['enum']}")
    t = schema.get("type")
    if t is not None:
        types = t if isinstance(t, list) else [t]
        ok = False
        for tt in types:
            if tt == "object" and isinstance(value, dict):
                ok = True
            elif tt == "array" and isinstance(value, list):
                ok = True
            elif tt == "string" and isinstance(value, str):
                ok = True
            elif tt == "null" and value is None:
                ok = True
            elif tt == "boolean" and isinstance(value, bool):
                ok = True
            elif tt == "integer" and isinstance(value, int) and not isinstance(value, bool):
                ok = True
            elif tt == "number" and isinstance(value, (int, float)) and not isinstance(value, bool):
                ok = True
        if not ok:
            return errs + [f"{path}: tipo inválido {type(value).__name__}, esperaba {t}"]
    if isinstance(value, str):
        if "pattern" in schema and not re.search(schema["pattern"], value):
            errs.append(f"{path}: no cumple {schema['pattern']}")
        if len(value) < schema.get("minLength", 0):
            errs.append(f"{path}: demasiado corto")
        if len(value) > schema.get("maxLength", 10**9):
            errs.append(f"{path}: demasiado largo")
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        if "minimum" in schema and value < schema["minimum"]:
            errs.append(f"{path}: {value} < mínimo")
        if "maximum" in schema and value > schema["maximum"]:
            errs.append(f"{path}: {value} > máximo")
        if "exclusiveMinimum" in schema and value <= schema["exclusiveMinimum"]:
            errs.append(f"{path}: {value} <= exclusiveMinimum")
    if isinstance(value, dict):
        props = schema.get("properties", {})
        for req in schema.get("required", []):
            if req not in value:
                errs.append(f"{path}: falta {req}")
        if schema.get("additionalProperties") is False:
            for k in value:
                if k not in props:
                    errs.append(f"{path}: propiedad extra {k}")
        for k, v in value.items():
            if k in props:
                errs += validate(v, props[k], root, f"{path}.{k}")
    if isinstance(value, list):
        if len(value) < schema.get("minItems", 0):
            errs.append(f"{path}: muy pocos items")
        if len(value) > schema.get("maxItems", 10**9):
            errs.append(f"{path}: demasiados items")
        if schema.get("uniqueItems") and len({json.dumps(v, sort_keys=True) for v in value}) != len(value):
            errs.append(f"{path}: items repetidos")
        if "items" in schema:
            for i, v in enumerate(value):
                errs += validate(v, schema["items"], root, f"{path}[{i}]")
    return errs


SINGLE = {
    "avatar_spec": "avatar_spec.schema.json",
    "tracks_small": "tracks.schema.json",
    "session_metrics": "session_metrics.schema.json",
    "recap": "recap.schema.json",
}


def test_validator_rejects_bad_data():
    schema = load(SCHEMAS / "avatar_spec.schema.json")
    bad = load(FIXTURES / "avatar_spec.json")
    bad["skin_tone"] = "marrón"
    bad["extra"] = 1
    errs = validate(bad, schema)
    assert any("skin_tone" in e for e in errs)
    assert any("extra" in e for e in errs)


@pytest.mark.parametrize("fixture,schema_name", list(SINGLE.items()))
def test_fixtures_validate_against_json_schemas(fixture, schema_name):
    schema = load(SCHEMAS / schema_name)
    assert validate(load(FIXTURES / f"{fixture}.json"), schema) == []


def test_all_avatar_spec_variants_validate():
    schema = load(SCHEMAS / "avatar_spec.schema.json")
    files = sorted((FIXTURES / "avatar_specs").glob("*.json"))
    assert len(files) >= 4
    for f in files:
        assert validate(load(f), schema) == [], f.name


def test_highlights_fixture_validates():
    schema = load(SCHEMAS / "highlight.schema.json")
    items = load(FIXTURES / "highlights.json")
    assert len(items) >= 3
    for h in items:
        assert validate(h, schema) == []
        assert h["end_s"] > h["start_s"]
        assert re.match(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/", h["clip_path"])


def test_tracks_fixture_is_three_seconds_at_ten_fps():
    t = load(FIXTURES / "tracks_small.json")
    assert t["fps"] == 10 and len(t["frames"]) == 30
    assert len({p["track_id"] for f in t["frames"] for p in f["players"]}) == 3
    assert t["ball"] and t["target_track_ids"]


def test_calibration_schema_accepts_placeholder():
    schema = load(SCHEMAS / "calibration.schema.json")
    cal = load(FIXTURES / "calibration.json")
    assert validate(cal, schema) == []


def _props(schema: dict) -> set[str]:
    return set(schema["properties"])


def test_pydantic_models_match_schemas():
    from usports import contracts as c

    pairs = [
        (c.AvatarSpec, "avatar_spec.schema.json"),
        (c.Tracks, "tracks.schema.json"),
        (c.SessionMetrics, "session_metrics.schema.json"),
        (c.Highlight, "highlight.schema.json"),
        (c.Recap, "recap.schema.json"),
        (c.CourtCalibration, "calibration.schema.json"),
    ]
    for model, name in pairs:
        schema = load(SCHEMAS / name)
        js = model.model_json_schema()
        assert set(js["properties"]) == _props(schema), name
        assert set(js.get("required", [])) == set(schema["required"]), name
        assert js.get("additionalProperties") is False, name

    # enums de AvatarSpec idénticos
    schema = load(SCHEMAS / "avatar_spec.schema.json")
    defs = c.AvatarSpec.model_json_schema()["$defs"]
    assert set(defs["Hair"]["properties"]["style"]["enum"]) == set(schema["properties"]["hair"]["properties"]["style"]["enum"])
    assert set(defs["Top"]["properties"]["type"]["enum"]) == set(schema["properties"]["top"]["properties"]["type"]["enum"])
    assert set(defs["Bottom"]["properties"]["type"]["enum"]) == set(schema["properties"]["bottom"]["properties"]["type"]["enum"])
    acc = c.AvatarSpec.model_json_schema()["properties"]["accessories"]["items"]["enum"]
    assert set(acc) == set(schema["properties"]["accessories"]["items"]["enum"])
    assert set(c.Highlight.model_json_schema()["properties"]["kind"]["enum"]) == {"sprint", "jump", "shot", "hustle"}


def test_pydantic_parses_fixtures_and_rejects_bad():
    from usports import contracts as c

    c.AvatarSpec.model_validate(load(FIXTURES / "avatar_spec.json"))
    for f in (FIXTURES / "avatar_specs").glob("*.json"):
        c.AvatarSpec.model_validate(load(f))
    c.Tracks.model_validate(load(FIXTURES / "tracks_small.json"))
    c.SessionMetrics.model_validate(load(FIXTURES / "session_metrics.json"))
    c.Recap.model_validate(load(FIXTURES / "recap.json"))
    for h in load(FIXTURES / "highlights.json"):
        c.Highlight.model_validate(h)
    c.CourtCalibration.model_validate(load(FIXTURES / "calibration.json"))

    bad = load(FIXTURES / "avatar_spec.json")
    bad["hair"]["style"] = "mohawk"
    with pytest.raises(ValidationError):
        c.AvatarSpec.model_validate(bad)
    bad = load(FIXTURES / "recap.json")
    bad["bullets"] = bad["bullets"][:2]
    with pytest.raises(ValidationError):
        c.Recap.model_validate(bad)


class FakeQuery:
    def __init__(self, log, table, op, payload):
        self.log, self.table, self.op, self.payload, self.filters = log, table, op, payload, []

    def eq(self, col, val):
        self.filters.append((col, val))
        return self

    def execute(self):
        self.log.append((self.table, self.op, self.payload, self.filters))
        return type("R", (), {"data": []})()


class FakeBucket:
    def __init__(self, log, name, files):
        self.log, self.name, self.files = log, name, files

    def upload(self, path, file, file_options=None):
        self.files[(self.name, path)] = file
        self.log.append(("storage", "upload", self.name, path, file_options))

    def download(self, path):
        return self.files[(self.name, path)]

    def get_public_url(self, path):
        return f"https://x.supabase.co/storage/v1/object/public/{self.name}/{path}"


class FakeClient:
    def __init__(self):
        self.log: list = []
        self.files: dict = {}
        self.storage = self

    def table(self, name):
        client = self

        class T:
            def update(self, payload):
                return FakeQuery(client.log, name, "update", payload)

            def insert(self, payload):
                return FakeQuery(client.log, name, "insert", payload)

        return T()

    def from_(self, bucket):
        return FakeBucket(self.log, bucket, self.files)


def test_storage_progress_update_calls_sessions_table():
    from usports.storage import Storage

    client = FakeClient()
    store = Storage(client)
    store.update_progress("sess-1", stage="tracking", progress=42)
    table, op, payload, filters = client.log[-1]
    assert (table, op) == ("sessions", "update")
    assert payload == {"stage": "tracking", "progress": 42}
    assert filters == [("id", "sess-1")]

    store.update_progress("sess-1", status="failed", error="sin video")
    assert client.log[-1][2] == {"status": "failed", "error": "sin video"}

    with pytest.raises(ValueError):
        store.update_progress("sess-1", progress=101)


def test_storage_upload_download_roundtrip():
    from usports.storage import Storage

    client = FakeClient()
    store = Storage(client)
    store.upload("avatars", "u1/a.png", b"png", content_type="image/png")
    assert client.log[-1][:4] == ("storage", "upload", "avatars", "u1/a.png")
    assert store.download("avatars", "u1/a.png") == b"png"
    assert store.public_url("share", "u1/r.mp4").endswith("/public/share/u1/r.mp4")


def _has_null(v) -> bool:
    if v is None:
        return True
    if isinstance(v, dict):
        return any(_has_null(x) for x in v.values())
    if isinstance(v, list):
        return any(_has_null(x) for x in v)
    return False


def test_pydantic_dump_round_trips_against_json_schemas():
    """to_json() omite opcionales vacíos: el resultado valida contra el JSON Schema (y por tanto zod)."""
    from usports import contracts as c

    cases = [
        (c.AvatarSpec, FIXTURES / "avatar_spec.json", "avatar_spec.schema.json"),
        (c.AvatarSpec, FIXTURES / "avatar_specs" / "bald_tshirt.json", "avatar_spec.schema.json"),
        (c.AvatarSpec, FIXTURES / "avatar_specs" / "curly_tank.json", "avatar_spec.schema.json"),
        (c.Tracks, FIXTURES / "tracks_small.json", "tracks.schema.json"),
        (c.SessionMetrics, FIXTURES / "session_metrics.json", "session_metrics.schema.json"),
        (c.Recap, FIXTURES / "recap.json", "recap.schema.json"),
        (c.CourtCalibration, FIXTURES / "calibration.json", "calibration.schema.json"),
    ]
    for model, fx, schema_name in cases:
        dumped = model.model_validate(load(fx)).to_json()
        assert not _has_null(dumped), fx.name
        assert validate(dumped, load(SCHEMAS / schema_name)) == [], fx.name
        assert dumped == load(fx), fx.name

    # Sin keypoints ni opcionales: no deben aparecer como null
    t = load(FIXTURES / "tracks_small.json")
    for f in t["frames"]:
        for p in f["players"]:
            p.pop("keypoints", None)
    dumped = c.Tracks.model_validate(t).to_json()
    assert "keypoints" not in dumped["frames"][0]["players"][0]
    assert validate(dumped, load(SCHEMAS / "tracks.schema.json")) == []

    # reel_path es nullable y requerido: se conserva como null
    schema = load(SCHEMAS / "highlight.schema.json")
    for h in load(FIXTURES / "highlights.json"):
        dumped = c.Highlight.model_validate(h).to_json()
        assert "reel_path" in dumped
        assert validate(dumped, schema) == []


def test_migration_locks_down_client_writes():
    sql = (ROOT / "supabase" / "migrations" / "0001_init.sql").read_text(encoding="utf-8")
    low = re.sub(r"--.*", "", sql).lower()
    # El cliente no escribe datos del worker
    assert "revoke all on public.players, public.courts, public.sessions, public.highlights from anon, authenticated" in low
    assert "grant insert (court_id) on public.sessions to authenticated" in low
    assert "grant update (status, video_path, ended_at) on public.sessions to authenticated" in low
    assert "grant update (display_name, avatar_spec, selfie_path, avatar_png_path) on public.players" in low
    assert "grant insert (id, display_name" in low and "player_code" not in low.split("grant insert (id")[1].split(")")[0]
    assert "create policy highlights_write_own" not in low
    # Nada de lectura anónima directa de tablas privadas
    for tbl in ("sessions", "players", "highlights"):
        for m in re.finditer(r"create policy \w+ on public\." + tbl + r" for select to ([^\n]*)", low):
            assert "anon" not in m.group(1), tbl
    assert "get_shared_session(p_id uuid)" in low
    assert "grant execute on function public.get_shared_session(uuid) to anon, authenticated" in low
    shared = low.split("create or replace function public.get_shared_session")[1].split("$$;")[0]
    assert "selfie_path" not in shared and "video_path" not in shared and "player_id'" not in shared
    assert "set search_path = ''" in shared
    gen = low.split("function public.generate_player_code")[1].split("end $$")[0]
    assert "security definer" in gen and "set search_path = ''" in gen
    # Storage: highlights y share no se escriben desde el cliente
    for op in ("insert", "update", "delete"):
        body = low.split(f"create policy usports_objects_{op}_own")[1].split(";")[0]
        assert "'highlights'" not in body and "'share'" not in body, op
        assert "'selfies'" in body and "'videos'" in body and "'avatars'" in body
    assert "usports_objects_select_public" not in low.replace("drop policy if exists usports_objects_select_public", "")
    assert "storage.buckets" in low and "on conflict (id) do update" in low


def test_assert_owned_path_blocks_foreign_paths():
    from usports.storage import Storage, assert_owned_path

    owner = "3f8a1c52-9d4e-4b7a-8c21-6e5d0a9b7f14"
    other = "aaaaaaaa-9d4e-4b7a-8c21-6e5d0a9b7f14"
    assert_owned_path(f"{owner}/clip.mp4", owner)
    for bad in (f"{other}/clip.mp4", "clip.mp4", f"{owner}x/a.mp4", f"/{owner}/a.mp4", f"{other}/../{owner}/a.mp4", ""):
        with pytest.raises(ValueError):
            assert_owned_path(bad, owner)

    client = FakeClient()
    store = Storage(client)
    store.upload("videos", f"{owner}/v.mp4", b"vid")
    assert store.download_owned("videos", f"{owner}/v.mp4", owner) == b"vid"
    client.files[("videos", f"{other}/v.mp4")] = b"secret"
    with pytest.raises(ValueError):
        store.download_owned("videos", f"{other}/v.mp4", owner)


def test_migration_binds_paths_to_owner_and_limits_buckets():
    low = re.sub(r"--.*", "", (ROOT / "supabase" / "migrations" / "0001_init.sql").read_text(encoding="utf-8")).lower()
    for col in ("video_path", "selfie_path", "avatar_png_path"):
        assert f"{col} is null or split_part({col}, '/', 1) = auth.uid()::text" in low, col
    for pol in ("sessions_insert_own", "sessions_update_own", "players_insert_own", "players_update_own"):
        body = low.split(f"create policy {pol}")[1].split(";")[0]
        assert "split_part(" in body, pol
    assert "revoke execute on function public.generate_player_code() from anon, public" in low
    assert "grant execute on function public.generate_player_code() to authenticated" in low
    for mime in ("image/jpeg", "image/png", "video/mp4", "video/quicktime", "video/webm"):
        assert mime in low
    assert "file_size_limit" in low and "allowed_mime_types" in low


# --- court_scene (CS-020) ------------------------------------------------------
def _joints_from_poses_ts() -> set[str]:
    src = (ROOT / "web" / "src" / "components" / "avatar" / "poses.ts").read_text(encoding="utf-8")
    body = src.split("export interface Joints {")[1].split("}")[0]
    return set(re.findall(r"^\s*(\w+)\s*:\s*number;", body, re.M))


def _scene_schema() -> dict:
    path = SCHEMAS / "court_scene.schema.json"
    assert path.exists(), "falta contracts/court_scene.schema.json"
    return load(path)


def _scene_fixture() -> dict:
    path = FIXTURES / "court_scene_small.json"
    assert path.exists(), "falta la fixture court_scene_small.json"
    return load(path)


def test_court_scene_fixture_validates_against_schema():
    schema = _scene_schema()
    scene = _scene_fixture()
    assert validate(scene, schema) == []
    # forma pedida por el ticket
    assert scene["fps"] == 10 and scene["duration_s"] == 10 and len(scene["frames"]) == 100
    assert scene["estimated"] is True and scene["mode"] in ("replay", "live")
    assert len(scene["players"]) == 4
    assert [p["is_registered"] for p in scene["players"]].count(True) == 1
    for p in scene["players"]:
        assert (p["player_code"] is not None) == p["is_registered"]
    # el pase: el balón cambia de dueño entre dos jugadores
    holders = [f["ball"]["holder_track_id"] for f in scene["frames"] if f["ball"] and f["ball"]["holder_track_id"] is not None]
    assert len(set(holders)) == 2
    # los ejes están documentados en el esquema y en method_notes
    assert "28" in schema["description"] and "15" in schema["description"]
    assert "28" in scene["method_notes"] and "15" in scene["method_notes"]
    # rechaza datos fuera de la cancha y claves de más
    bad = _scene_fixture()
    bad["frames"][0]["players"][0]["x"] = 40.0
    bad["frames"][0]["players"][0]["extra"] = 1
    errs = validate(bad, schema)
    assert any("x" in e for e in errs) and any("extra" in e for e in errs)
    bad = _scene_fixture()
    bad["estimated"] = False
    bad["players"][0]["avatar_spec"]["skin_tone"] = "marrón"
    errs = validate(bad, schema)
    assert any("estimated" in e for e in errs) and any("skin_tone" in e for e in errs)


def test_pose_keys_match_avatar_joints():
    from usports import contracts as c

    expected = _joints_from_poses_ts() - {"breath", "hop"}
    assert len(expected) == 19 and "yaw" in expected and "rootY" in expected
    schema = _scene_schema()
    pose = schema["$defs"]["pose"]
    assert set(pose["properties"]) == expected
    assert set(pose["required"]) == expected
    assert pose["additionalProperties"] is False
    assert set(c.CourtPose.model_fields) == expected
    for f in _scene_fixture()["frames"]:
        for p in f["players"]:
            assert set(p["pose"]) == expected


def test_zod_and_pydantic_parse_court_scene():
    from usports import contracts as c

    fx = _scene_fixture()
    model = c.CourtScene.model_validate(fx)
    dumped = model.to_json()
    assert dumped == fx
    assert validate(dumped, _scene_schema()) == []
    assert model.players[0].avatar_spec.top.type
    for bad_edit in (
        lambda d: d["frames"][0]["players"][0].__setitem__("x", 28.5),
        lambda d: d.__setitem__("fps", 25),
        lambda d: d.__setitem__("estimated", False),
        lambda d: d["frames"][0]["players"][0]["pose"].pop("kneeL"),
    ):
        bad = _scene_fixture()
        bad_edit(bad)
        with pytest.raises(ValidationError):
            c.CourtScene.model_validate(bad)
    # nulos requeridos se conservan: ball, player_code, holder_track_id, session_id
    assert "ball" in dumped["frames"][0] and "player_code" in dumped["players"][1]


def test_chunk_schema_rejects_frames_without_seq():
    from usports import contracts as c

    scene = _scene_fixture()
    schema = _scene_schema()
    ref = {"$ref": "#/$defs/court_scene_chunk"}
    chunk = {"seq": 3, "t0": 0.0, "frames": scene["frames"][:5]}
    assert validate(chunk, ref, schema) == []
    c.CourtSceneChunk.model_validate(chunk)
    # con jugador nuevo
    withp = {**chunk, "players": scene["players"][:1]}
    assert validate(withp, ref, schema) == []
    c.CourtSceneChunk.model_validate(withp)
    # sin seq
    noseq = {"t0": 0.0, "frames": scene["frames"][:5]}
    assert any("seq" in e for e in validate(noseq, ref, schema))
    with pytest.raises(ValidationError):
        c.CourtSceneChunk.model_validate(noseq)
    # seq negativo, sin frames y claves extra
    assert validate({**chunk, "seq": -1}, ref, schema) != []
    assert validate({**chunk, "frames": []}, ref, schema) != []
    assert validate({**chunk, "otra": 1}, ref, schema) != []
    with pytest.raises(ValidationError):
        c.CourtSceneChunk.model_validate({**chunk, "frames": []})


def test_root_y_is_meters_and_chunk_optionals_reject_null():
    from usports import contracts as c

    schema = _scene_schema()
    assert schema["$defs"]["pose"]["properties"]["rootY"] == {"$ref": "#/$defs/root_offset_m"}
    assert schema["$defs"]["frame_player"]["properties"]["heading_rad"]["$ref"] == "#/$defs/angle"
    scene = _scene_fixture()
    scene["frames"][0]["players"][0]["pose"]["rootY"] = 3.0
    assert any("rootY" in e for e in validate(scene, schema))
    with pytest.raises(ValidationError):
        c.CourtScene.model_validate(scene)
    chunk = {"seq": 0, "t0": 0.0, "frames": _scene_fixture()["frames"][:2]}
    ref = {"$ref": "#/$defs/court_scene_chunk"}
    for key in ("players", "totals"):
        assert validate({**chunk, key: None}, ref, schema) != []
        with pytest.raises(ValidationError):
            c.CourtSceneChunk.model_validate({**chunk, key: None})
    assert "players" not in c.CourtSceneChunk.model_validate(chunk).to_json()


def test_null_fixture_validates_in_zod_and_pydantic():
    """CS-036: solo jumps, max_jump_cm, shots_estimated y top_speed_kmh aceptan null («no medido»)."""
    from pydantic import ValidationError

    from usports import contracts as c

    nullable = ("jumps", "max_jump_cm", "shots_estimated", "top_speed_kmh")
    raw = load(FIXTURES / "session_metrics_unmeasured.json")
    assert all(raw[k] is None for k in nullable)
    schema = load(SCHEMAS / "session_metrics.schema.json")
    assert validate(raw, schema) == []
    m = c.SessionMetrics.model_validate(raw)
    assert all(getattr(m, k) is None for k in nullable)
    # el null se conserva al serializar (no se omite): sigue siendo «no medido»
    assert m.to_json() == raw
    # nada más acepta null
    for k in schema["required"]:
        if k in nullable:
            continue
        bad = {**raw, k: None}
        assert validate(bad, schema) != [], k
        with pytest.raises(ValidationError):
            c.SessionMetrics.model_validate(bad)


# --- body del avatar (CS-077) --------------------------------------------------
def _avatar_schema() -> dict:
    return load(SCHEMAS / "avatar_spec.schema.json")


def test_avatar_spec_accepts_optional_body():
    from usports import contracts as c

    base = load(FIXTURES / "avatar_spec.json")
    for body in ("blocky", "round"):
        spec = {**base, "body": body}
        assert validate(spec, _avatar_schema()) == [], body
        model = c.AvatarSpec.model_validate(spec)
        assert model.body == body
        assert model.to_json() == spec


def test_avatar_spec_without_body_still_valid():
    from usports import contracts as c

    base = load(FIXTURES / "avatar_spec.json")
    assert "body" not in base
    schema = _avatar_schema()
    assert "body" in schema["properties"]
    assert "body" not in schema["required"]
    model = c.AvatarSpec.model_validate(base)
    assert model.body is None
    assert model.to_json() == base


def test_avatar_spec_rejects_unknown_body():
    from usports import contracts as c

    schema = _avatar_schema()
    assert schema["properties"]["body"]["enum"] == ["blocky", "round"]
    base = load(FIXTURES / "avatar_spec.json")
    for body in ("athletic", "", 1):
        assert validate({**base, "body": body}, schema) != [], body
        with pytest.raises(ValidationError):
            c.AvatarSpec.model_validate({**base, "body": body})


def test_court_scene_keeps_avatar_body():
    from usports import contracts as c

    fx = _scene_fixture()
    fx["players"][0]["avatar_spec"]["body"] = "round"
    dumped = c.CourtScene.model_validate(fx).to_json()
    assert dumped["players"][0]["avatar_spec"]["body"] == "round"
    assert "body" not in dumped["players"][1]["avatar_spec"]
    assert dumped == fx
    assert validate(dumped, _scene_schema()) == []
