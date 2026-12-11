"""CS-022: avatares para registrados (por apariencia) e invitados (por color de ropa). Imágenes sintéticas, sin red."""

import json
from pathlib import Path

import cv2
import numpy as np

from usports import appearance, guest_avatar, roster
from usports.contracts import AvatarSpec, Tracks

W, H = 640, 480
RED, BLUE, GREEN, DARK, WHITE = (30, 30, 200), (200, 60, 30), (40, 160, 40), (40, 30, 30), (240, 240, 240)  # BGR
FIXTURES = Path(__file__).parent / "fixtures"


def hexc(bgr) -> str:
    return "#{:02x}{:02x}{:02x}".format(bgr[2], bgr[1], bgr[0])


def draw_person(img, x, y, w, h, top, bottom, shoes=WHITE, seed=0):
    rng = np.random.default_rng(seed)

    def fill(x0, y0, x1, y1, c):
        c = np.clip(np.array(c, int) + rng.integers(-5, 6, 3), 0, 255)
        cv2.rectangle(img, (int(x0), int(y0)), (int(x1), int(y1)), tuple(int(v) for v in c), -1)

    cv2.circle(img, (int(x + w / 2), int(y + h * 0.08)), max(int(h * 0.07), 2), (120, 150, 190), -1)
    fill(x + w * 0.1, y + h * 0.17, x + w * 0.9, y + h * 0.50, top)
    fill(x + w * 0.2, y + h * 0.52, x + w * 0.8, y + h * 0.90, bottom)
    fill(x + w * 0.2, y + h * 0.91, x + w * 0.8, y + h, shoes)


def person_crop(top, bottom, shoes=WHITE, seed=0):
    img = np.full((300, 120, 3), 90, np.uint8)
    draw_person(img, 10, 5, 100, 290, top, bottom, shoes, seed)
    return img


def scene(people, n=6):
    """people: {tid: (top, bottom, x)} -> (Tracks, {t: frame})."""
    frames_img, track_frames = {}, []
    bw, bh = 90, 250
    for i in range(n):
        t = i / 10
        img = np.full((H, W, 3), 60, np.uint8)
        players = []
        for tid, (top, bottom, x) in people.items():
            draw_person(img, x, 100, bw, bh, top, bottom, seed=i)
            players.append({"track_id": tid, "bbox": [x / W, 100 / H, bw / W, bh / H], "conf": 0.9})
        track_frames.append({"t": t, "players": players})
        frames_img[t] = img
    tracks = Tracks.model_validate(
        {"fps": 10, "width": W, "height": H, "frames": track_frames, "ball": [], "target_track_ids": []}
    )
    return tracks, frames_img


def registered(top, bottom, code="USP-0001", name="Ana"):
    data = json.loads((FIXTURES / "avatar_spec.json").read_text())
    data["top"].update(primary=top, secondary=top)
    data["bottom"]["color"] = bottom
    data["shoes"].update(primary="#f0f0f0", accent="#f0f0f0")
    return {
        "id": f"player-{code}",
        "player_code": code,
        "display_name": name,
        "avatar_spec": data,
        "checked_in": True,
        "session_active": True,
    }


def test_registered_player_gets_their_avatar_spec():
    tracks, frames = scene({1: (RED, DARK, 40), 2: (BLUE, DARK, 300), 3: (GREEN, DARK, 480)})
    ana = registered(hexc(RED), hexc(DARK))
    players = roster.build(tracks, [ana], frames)
    by_tid = {p["track_id"]: p for p in players}
    assert by_tid[1]["is_registered"] is True
    assert by_tid[1]["player_code"] == "USP-0001"
    assert by_tid[1]["display_name"] == "Ana"
    assert by_tid[1]["avatar_spec"]["top"]["primary"] == hexc(RED)
    assert by_tid[1]["avatar_spec"]["top"]["number"] == ana["avatar_spec"]["top"]["number"]
    assert not by_tid[2]["is_registered"] and not by_tid[3]["is_registered"]
    assert by_tid[2]["player_code"] is None


def test_unchecked_or_inactive_players_are_not_matched():
    tracks, frames = scene({1: (RED, DARK, 40), 2: (BLUE, DARK, 300)})
    ana = registered(hexc(RED), hexc(DARK))
    ana["checked_in"] = False
    assert not any(p["is_registered"] for p in roster.build(tracks, [ana], frames))
    ana.update(checked_in=True, session_active=False)
    assert not any(p["is_registered"] for p in roster.build(tracks, [ana], frames))


def test_guest_spec_uses_dominant_shirt_color():
    crops = [person_crop(RED, DARK, seed=s) for s in range(5)]
    spec, conf = guest_avatar.spec_from_crops(crops)
    lab = appearance.hex_to_lab
    assert appearance.delta_e(lab(spec.top.primary), lab(hexc(RED))) < 12
    assert appearance.delta_e(lab(spec.bottom.color), lab(hexc(DARK))) < 12
    assert appearance.delta_e(lab(spec.shoes.primary), lab(hexc(WHITE))) < 12
    assert spec.hair.style == "short" and spec.build == "athletic"
    assert spec.top.number is None and spec.signature == "Invitado"
    assert 0.0 <= conf <= 1.0 and conf > 0.6


def test_guest_confidence_drops_when_crops_disagree():
    same = [person_crop(RED, DARK, seed=s) for s in range(4)]
    mixed = [person_crop(RED, DARK), person_crop(BLUE, DARK), person_crop(GREEN, WHITE), person_crop(WHITE, RED)]
    assert guest_avatar.spec_from_crops(same)[1] > guest_avatar.spec_from_crops(mixed)[1] + 0.2


def test_guest_spec_validates_against_schema():
    from test_contracts import validate

    schema = json.loads((FIXTURES.parent.parent.parent / "contracts" / "avatar_spec.schema.json").read_text())
    spec, _ = guest_avatar.spec_from_crops([person_crop(BLUE, WHITE)])
    assert validate(spec.to_json(), schema) == []
    assert AvatarSpec.model_validate(spec.to_json()) == spec


def test_guests_are_labeled_jugador_n_never_raw_ids():
    tracks, frames = scene({17: (RED, DARK, 40), 42: (BLUE, DARK, 300)})
    players = roster.build(tracks, [], frames)
    names = sorted(p["display_name"] for p in players)
    assert names == ["Jugador 1", "Jugador 2"]
    assert all(not p["is_registered"] and p["player_code"] is None for p in players)
    assert all(p["avatar_spec"]["signature"] == "Invitado" for p in players)


def test_similar_guests_get_distinguishable_colors():
    tracks, frames = scene({1: (RED, DARK, 40), 2: ((30, 30, 192), DARK, 300), 3: (BLUE, DARK, 480)})
    players = roster.build(tracks, [], frames)
    tops = {p["track_id"]: appearance.hex_to_lab(p["avatar_spec"]["top"]["primary"]) for p in players}
    ids = sorted(tops)
    for i, a in enumerate(ids):
        for b in ids[i + 1 :]:
            assert appearance.delta_e(tops[a], tops[b]) >= 8, (a, b)
