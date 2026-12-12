"""CS-008: identificar al jugador del QR entre los tracks (imágenes sintéticas, cliente Claude falso)."""

import json
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy as np
import pytest

from usports import appearance
from usports.contracts import AvatarSpec, Tracks
from usports.identify import identify_player

W, H, FPS, N = 640, 480, 20, 40
RED, BLUE, DARK, WHITE = (30, 30, 200), (200, 60, 30), (40, 30, 30), (240, 240, 240)  # BGR
FIXTURES = Path(__file__).parent / "fixtures"


def draw_person(img, x, y, w, h, top, bottom, shoes=WHITE, rng=None):
    """Persona de bloques: cabeza, torso, piernas y zapatos dentro del bbox (x,y,w,h) en px."""
    rng = rng or np.random.default_rng(0)

    def fill(x0, y0, x1, y1, c):
        c = np.clip(np.array(c, int) + rng.integers(-6, 7, 3), 0, 255)
        cv2.rectangle(img, (int(x0), int(y0)), (int(x1), int(y1)), tuple(int(v) for v in c), -1)

    cv2.circle(img, (int(x + w / 2), int(y + h * 0.08)), max(int(h * 0.07), 2), (120, 150, 190), -1)
    fill(x + w * 0.1, y + h * 0.17, x + w * 0.9, y + h * 0.50, top)
    fill(x + w * 0.2, y + h * 0.52, x + w * 0.8, y + h * 0.90, bottom)
    fill(x + w * 0.2, y + h * 0.91, x + w * 0.8, y + h, shoes)


def person_image(top, bottom, shoes=WHITE):
    img = np.full((300, 120, 3), 90, np.uint8)
    draw_person(img, 10, 5, 100, 290, top, bottom, shoes)
    return img


def spec(top="#d42020", bottom="#2a1e1e", number="23") -> AvatarSpec:
    data = json.loads((FIXTURES / "avatar_spec.json").read_text())
    data["top"].update(primary=top, secondary=top, number=number)
    data["bottom"]["color"] = bottom
    data["shoes"].update(primary="#f0f0f0", accent="#f0f0f0")
    return AvatarSpec.model_validate(data)


def make_video(path, people, stride=1, speed=2):
    """people: {track_id: dict(top, bottom, x, y, frames=(a, b))}; devuelve Tracks sintético."""
    vw = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    frames = []
    bw, bh = 90, 250
    for i in range(N):
        img = np.full((H, W, 3), 60, np.uint8)
        players = []
        for tid, p in people.items():
            a, b = p["frames"]
            if not a <= i < b:
                continue
            x, y = p["x"] + speed * (i - a), p["y"]
            draw_person(img, x, y, bw, bh, p["top"], p["bottom"], rng=np.random.default_rng(i))
            players.append({"track_id": tid, "bbox": [x / W, y / H, bw / W, bh / H], "conf": 0.9})
        if i % stride == 0:
            frames.append({"t": i / FPS, "players": players})
        vw.write(img)
    vw.release()
    return Tracks.model_validate(
        {"fps": FPS / stride, "width": W, "height": H, "frames": frames, "ball": [], "target_track_ids": []}
    )


class FakeClaude:
    def __init__(self, payload=None, stop_reason="end_turn"):
        self.calls = []
        self.payload = payload
        self.stop_reason = stop_reason
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        self.calls.append(kwargs)
        content = [SimpleNamespace(type="text", text=json.dumps(self.payload))] if self.payload else []
        return SimpleNamespace(stop_reason=self.stop_reason, content=content)


def test_picks_track_with_matching_jersey_colors(tmp_path):
    tracks = make_video(
        tmp_path / "a.mp4",
        {
            1: dict(top=BLUE, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
            3: dict(top=(60, 200, 60), bottom=WHITE, x=480, y=100, frames=(0, N)),
        },
    )
    sig = appearance.signature(person_image(RED, DARK), None)
    assert sig.torso_hist.shape == sig.legs_hist.shape and sig.dominant_torso
    res = identify_player(tmp_path / "a.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.target_track_ids == [2]
    assert res.ranking[0].track_id == 2 and res.ranking[0].score > res.ranking[1].score
    assert {r.track_id for r in res.ranking} == {1, 2, 3}
    assert res.used_claude is False


def test_asks_claude_only_when_margin_is_small(tmp_path):
    # margen grande: dos jugadores muy distintos -> Claude no se llama
    clear = make_video(
        tmp_path / "clear.mp4",
        {
            1: dict(top=BLUE, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
    )
    fake = FakeClaude({"track_id": 1, "confidence": 0.9, "reason": "x"})
    identify_player(tmp_path / "clear.mp4", clear, person_image(RED, DARK), spec(), client=fake)
    assert fake.calls == []

    # margen chico: dos jugadores idénticos -> pregunta a Claude y respeta su elección
    twins = make_video(
        tmp_path / "twins.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
    )
    fake = FakeClaude({"track_id": 2, "confidence": 0.8, "reason": "El 23 se lee en la espalda"})
    res = identify_player(tmp_path / "twins.mp4", twins, person_image(RED, DARK), spec(), client=fake)
    assert len(fake.calls) == 1
    call = fake.calls[0]
    assert call["model"] == "claude-opus-5-5"
    assert call["fallbacks"] == "default"
    assert call["betas"] == ["server-side-fallback-2026-07-01"]
    assert call["output_config"]["format"]["type"] == "json_schema"
    assert "temperature" not in call
    blocks = call["messages"][0]["content"]
    assert sum(b["type"] == "image" for b in blocks) == 2  # selfie + cuadrícula
    assert res.used_claude is True and res.target_track_ids[0] == 2

    # rechazo: se conserva el ganador determinista
    refusal = FakeClaude(stop_reason="refusal")
    res = identify_player(tmp_path / "twins.mp4", twins, person_image(RED, DARK), spec(), client=refusal)
    assert len(refusal.calls) == 1 and res.used_claude is False
    assert res.target_track_ids[0] == res.ranking[0].track_id


def test_relinks_target_after_occlusion(tmp_path):
    tracks = make_video(
        tmp_path / "occ.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=50, y=100, frames=(0, 12)),
            9: dict(top=BLUE, bottom=DARK, x=300, y=100, frames=(0, N)),  # solapa en el tiempo, otro color
            7: dict(top=RED, bottom=DARK, x=120, y=100, frames=(20, N)),  # reaparece tras la oclusión
            8: dict(top=BLUE, bottom=WHITE, x=450, y=100, frames=(20, N)),
        },
    )
    res = identify_player(tmp_path / "occ.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.target_track_ids == [1, 7]


def test_returns_human_readable_match_reason(tmp_path):
    tracks = make_video(
        tmp_path / "r.mp4",
        {
            1: dict(top=BLUE, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
    )
    res = identify_player(tmp_path / "r.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.reason_es == "Te encontramos por la playera roja #23"
    res2 = identify_player(
        tmp_path / "r.mp4", tracks, person_image(RED, DARK), spec(top="#1f3a8a", number=None).model_copy(), client=FakeClaude()
    )
    assert res2.reason_es.startswith("Te encontramos por la playera azul")
    assert "#" not in res2.reason_es


def test_uses_video_fps_not_tracks_fps_when_tracking_stride_gt_1(tmp_path):
    tracks = make_video(
        tmp_path / "s2.mp4",
        {
            1: dict(top=BLUE, bottom=DARK, x=20, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
        stride=2,
        speed=6,
    )
    assert tracks.fps == FPS / 2
    res = identify_player(tmp_path / "s2.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.target_track_ids == [2]
    assert res.ranking[0].score - res.ranking[1].score > 0.3


def test_does_not_link_far_away_similar_player(tmp_path):
    # el 6 aparece 0.15 s después en el otro extremo con la misma camiseta: físicamente imposible
    tracks = make_video(
        tmp_path / "far.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=50, y=100, frames=(0, 12)),
            6: dict(top=RED, bottom=DARK, x=500, y=100, frames=(15, N)),
            9: dict(top=BLUE, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
        speed=0,
    )
    res = identify_player(tmp_path / "far.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    ids = {r.track_id for r in res.ranking[:2]}
    assert ids == {1, 6}  # los dos rojos quedan arriba...
    assert len(res.target_track_ids) == 1  # ...pero no se fusionan


def test_does_not_link_overlapping_same_jersey_teammate_but_links_near_reappearance(tmp_path):
    tracks = make_video(
        tmp_path / "mate.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=200, y=100, frames=(0, 12)),
            2: dict(top=RED, bottom=DARK, x=450, y=100, frames=(5, N)),  # compañero solapado en el tiempo
            7: dict(top=RED, bottom=DARK, x=215, y=100, frames=(20, N)),  # reaparece junto al punto de salida
            9: dict(top=BLUE, bottom=DARK, x=40, y=100, frames=(0, N)),
        },
        speed=0,
    )
    # 1, 2 y 7 son indistinguibles por color: Claude (falso) decide que el jugador es el 1
    fake = FakeClaude({"track_id": 1, "confidence": 0.9, "reason": "es el 1"})
    res = identify_player(tmp_path / "mate.mp4", tracks, person_image(RED, DARK), spec(), client=fake)
    assert 2 not in res.target_track_ids
    assert res.target_track_ids == [1, 7]


def test_images_sent_to_claude_are_downscaled(tmp_path):
    import base64

    twins = make_video(
        tmp_path / "t.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
    )
    big = cv2.resize(person_image(RED, DARK), (2400, 6000), interpolation=cv2.INTER_NEAREST)
    fake = FakeClaude({"track_id": 2, "confidence": 0.8, "reason": "ok"})
    res = identify_player(tmp_path / "t.mp4", twins, big, spec(), client=fake)
    images = [b for b in fake.calls[0]["messages"][0]["content"] if b["type"] == "image"]
    assert images
    for b in images:
        assert b["source"]["media_type"] == "image/jpeg"
        img = cv2.imdecode(np.frombuffer(base64.b64decode(b["source"]["data"]), np.uint8), cv2.IMREAD_COLOR)
        assert max(img.shape[:2]) <= 1568
    assert res.extra["claude_reason"] == "ok"


def test_stage_writes_artifacts(tmp_path):
    from usports import identify

    tracks = make_video(
        tmp_path / "st.mp4",
        {
            1: dict(top=BLUE, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
    )
    cv2.imwrite(str(tmp_path / "selfie.jpg"), person_image(RED, DARK))
    ctx = SimpleNamespace(
        paths={"video": tmp_path / "st.mp4", "selfie": tmp_path / "selfie.jpg"},
        player={"avatar_spec": spec().to_json()},
        artifacts={"tracks": tracks.to_json()},
        report=lambda f: None,
    )
    identify.stage(ctx)
    assert ctx.artifacts["player_track_id"] == 2
    assert ctx.artifacts["target_track_ids"] == [2]
    assert ctx.artifacts["tracks"]["target_track_ids"] == [2]
    assert "roja" in ctx.artifacts["identify_reason"]
    Tracks.model_validate(ctx.artifacts["tracks"])
    ctx.paths.pop("selfie")
    identify.stage(ctx)
    assert ctx.artifacts["player_track_id"] == 2  # sin selfie, identifica solo por spec


def _two_players(tmp_path, name):
    return make_video(
        tmp_path / name,
        {
            1: dict(top=BLUE, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
    )


def test_identifies_by_spec_only_when_selfie_is_missing(tmp_path):
    tracks = _two_players(tmp_path, "ns.mp4")
    res = identify_player(tmp_path / "ns.mp4", tracks, None, spec(), client=FakeClaude())
    assert res.target_track_ids == [2]
    assert res.player_track_id == 2
    assert res.ranking[0].track_id == 2


def test_claude_tiebreak_without_selfie_sends_only_grid(tmp_path):
    twins = make_video(
        tmp_path / "tw.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
    )
    fake = FakeClaude({"track_id": 2, "confidence": 0.8, "reason": "ok"})
    res = identify_player(tmp_path / "tw.mp4", twins, None, spec(), client=fake)
    blocks = fake.calls[0]["messages"][0]["content"]
    assert sum(b["type"] == "image" for b in blocks) == 1
    assert res.used_claude is True and res.player_track_id == 2


def test_no_selfie_and_no_spec_finds_nobody(tmp_path):
    tracks = _two_players(tmp_path, "nn.mp4")
    res = identify_player(tmp_path / "nn.mp4", tracks, None, None, client=FakeClaude())
    assert res.target_track_ids == [] and res.player_track_id is None


@pytest.mark.parametrize("player", [{}, {"avatar_spec": None}])
def test_stage_without_avatar_spec_degrades_to_selfie_only(tmp_path, player):
    from usports import identify

    tracks = _two_players(tmp_path, "sp.mp4")
    cv2.imwrite(str(tmp_path / "selfie.jpg"), person_image(RED, DARK))
    ctx = SimpleNamespace(
        paths={"video": tmp_path / "sp.mp4", "selfie": tmp_path / "selfie.jpg"},
        player=player,
        artifacts={"tracks": tracks.to_json()},
        report=lambda f: None,
    )
    identify.stage(ctx)
    assert ctx.artifacts["player_track_id"] == 2
    assert ctx.artifacts["target_track_ids"] == [2]
    assert ctx.artifacts["identify_reason"]


def test_stage_without_selfie_uses_spec(tmp_path):
    from usports import identify

    tracks = _two_players(tmp_path, "sp2.mp4")
    ctx = SimpleNamespace(
        paths={"video": tmp_path / "sp2.mp4"},
        player={"avatar_spec": spec().to_json()},
        artifacts={"tracks": tracks.to_json()},
        report=lambda f: None,
    )
    identify.stage(ctx)
    assert ctx.artifacts["player_track_id"] == 2


def test_stage_with_neither_selfie_nor_spec(tmp_path):
    from usports import identify

    tracks = _two_players(tmp_path, "sp3.mp4")
    ctx = SimpleNamespace(paths={"video": tmp_path / "sp3.mp4"}, player={}, artifacts={"tracks": tracks.to_json()}, report=lambda f: None)
    identify.stage(ctx)
    assert ctx.artifacts["player_track_id"] is None and ctx.artifacts["target_track_ids"] == []


def test_player_track_id_is_ranking_winner_not_first_linked_track(tmp_path):
    tracks = make_video(
        tmp_path / "w.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=50, y=100, frames=(0, 12)),
            9: dict(top=BLUE, bottom=DARK, x=300, y=100, frames=(0, N)),
            7: dict(top=RED, bottom=DARK, x=120, y=100, frames=(20, N)),
        },
    )
    res = identify_player(tmp_path / "w.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.target_track_ids == [1, 7]
    assert res.player_track_id == res.ranking[0].track_id
    assert res.player_track_id in res.target_track_ids


def test_player_track_id_follows_claude_choice_over_first_linked(tmp_path, monkeypatch):
    from usports import identify

    tracks = _two_players(tmp_path, "w2.mp4")
    monkeypatch.setattr(identify, "relink", lambda w, *a, **k: sorted({1, 2, w}) if w == 2 else [w])
    cv2.imwrite(str(tmp_path / "selfie.jpg"), person_image(RED, DARK))
    ctx = SimpleNamespace(
        paths={"video": tmp_path / "w2.mp4", "selfie": tmp_path / "selfie.jpg"},
        player={"avatar_spec": spec().to_json()},
        artifacts={"tracks": tracks.to_json()},
        report=lambda f: None,
    )
    identify.stage(ctx)
    assert ctx.artifacts["target_track_ids"] == [1, 2]
    assert ctx.artifacts["player_track_id"] == 2


def test_claude_failure_logs_exception_type(tmp_path, caplog):
    twins = make_video(
        tmp_path / "lg.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=50, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=300, y=100, frames=(0, N)),
        },
    )
    fake = FakeClaude(stop_reason="end_turn")  # sin contenido -> StopIteration
    with caplog.at_level("WARNING"):
        identify_player(tmp_path / "lg.mp4", twins, person_image(RED, DARK), spec(), client=fake)
    assert "StopIteration" in caplog.text


# --- CS-035: no adivinar ----------------------------------------------------------------
def test_picks_target_player_among_several(tmp_path):
    from usports.identify import MATCH_MIN

    tracks = make_video(
        tmp_path / "sev.mp4",
        {
            1: dict(top=BLUE, bottom=DARK, x=30, y=100, frames=(0, N)),
            2: dict(top=RED, bottom=DARK, x=250, y=100, frames=(0, N)),
            3: dict(top=(60, 200, 60), bottom=WHITE, x=450, y=100, frames=(0, N)),
        },
    )
    res = identify_player(tmp_path / "sev.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.confirmed is True
    assert res.player_track_id == 2 and res.target_track_ids == [2]
    assert res.confidence >= MATCH_MIN


def test_reacquires_player_after_occlusion(tmp_path):
    tracks = make_video(
        tmp_path / "occ2.mp4",
        {
            1: dict(top=RED, bottom=DARK, x=50, y=100, frames=(0, 12)),
            9: dict(top=BLUE, bottom=DARK, x=300, y=100, frames=(0, N)),
            7: dict(top=RED, bottom=DARK, x=120, y=100, frames=(20, N)),
        },
    )
    res = identify_player(tmp_path / "occ2.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.confirmed is True and res.target_track_ids == [1, 7]


def test_refuses_to_guess_when_confidence_is_low(tmp_path):
    from usports.identify import MATCH_MIN

    tracks = make_video(
        tmp_path / "low.mp4",
        {
            1: dict(top=(60, 200, 60), bottom=WHITE, x=50, y=100, frames=(0, N)),
            2: dict(top=(200, 200, 40), bottom=(40, 120, 220), x=300, y=100, frames=(0, N)),
        },
    )
    res = identify_player(tmp_path / "low.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.confirmed is False
    assert res.confidence < MATCH_MIN
    assert res.target_track_ids == [] and res.player_track_id is None
    assert res.reason_es == "No pudimos confirmar que eras tú"


def test_explains_recognition_in_human_words(tmp_path):
    tracks = _two_players(tmp_path, "hw.mp4")
    res = identify_player(tmp_path / "hw.mp4", tracks, person_image(RED, DARK), spec(), client=FakeClaude())
    assert res.confirmed is True
    assert res.reason_es == "Te encontramos por la playera roja #23"
    ctx = SimpleNamespace(
        paths={"video": tmp_path / "hw.mp4"},
        player={"avatar_spec": spec().to_json()},
        artifacts={"tracks": tracks.to_json()},
        report=lambda f: None,
    )
    from usports import identify

    identify.stage(ctx)
    assert ctx.artifacts["match"]["confirmed"] is True
    assert ctx.artifacts["match"]["reason"] == "Te encontramos por la playera roja #23"
    assert 0.0 <= ctx.artifacts["match"]["confidence"] <= 1.0


def test_unconfirmed_stage_clears_targets(tmp_path):
    from usports import identify

    tracks = make_video(
        tmp_path / "un.mp4",
        {1: dict(top=(60, 200, 60), bottom=WHITE, x=50, y=100, frames=(0, N))},
    )
    ctx = SimpleNamespace(
        paths={"video": tmp_path / "un.mp4"},
        player={"avatar_spec": spec().to_json()},
        artifacts={"tracks": tracks.to_json()},
        report=lambda f: None,
    )
    identify.stage(ctx)
    assert ctx.artifacts["match"] == {
        "confirmed": False, "confidence": ctx.artifacts["match"]["confidence"],
        "reason": "No pudimos confirmar que eras tú",
    }
    assert ctx.artifacts["target_track_ids"] == [] and ctx.artifacts["player_track_id"] is None
