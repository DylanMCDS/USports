"""CS-021: escena de cancha (todos los jugadores, pose 3D aproximada y balón) con trayectorias sintéticas."""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

from usports import ball3d, court as court_mod, pose_lift
from usports.contracts import CourtCalibration, CourtPose, CourtScene, Tracks
from usports.scene import build_scene

FIXTURES = Path(__file__).parent / "fixtures"
FPS = 10.0
W, H = 1280, 720
ASPECT = W / H
PLAYER_H = 0.2  # alto del bbox normalizado = 1.8 m
K = PLAYER_H / 1.8  # alto normalizado por metro vertical

# Media cancha 15 x 14 m al centro de la imagen. Coordenadas del motor: x a lo ancho, y desde la línea de fondo.
CAL = CourtCalibration.model_validate(
    {
        "corners": [{"x": 0.3, "y": 0.7}, {"x": 0.7, "y": 0.7}, {"x": 0.7, "y": 0.3}, {"x": 0.3, "y": 0.3}],
        "width_m": 15,
        "length_m": 14,
    }
)
HOM = court_mod.homography(CAL)


def _img(x_m: float, y_m: float) -> tuple[float, float]:
    return tuple(HOM.to_image([(x_m, y_m)])[0])


def standing_kp(u: float, v: float, *, left_arm_out: bool = False, conf: float = 0.9) -> list[list[float]]:
    """COCO-17 de una persona de 1.8 m de pie con los pies en (u, v) de la imagen. Medidas reales en metros."""
    kp = [[u, v, conf] for _ in range(17)]

    def put(i, dx_m, h_m):
        kp[i] = [u + dx_m * K / ASPECT, v - h_m * K, conf]

    put(0, 0.0, 1.65)  # nariz
    put(1, -0.03, 1.69)
    put(2, 0.03, 1.69)
    put(3, -0.08, 1.67)
    put(4, 0.08, 1.67)
    put(5, -0.2, 1.465)  # hombros
    put(6, 0.2, 1.465)
    put(11, -0.1, 0.965)  # caderas
    put(12, 0.1, 0.965)
    put(13, -0.1, 0.515)  # rodillas
    put(14, 0.1, 0.515)
    put(15, -0.1, 0.085)  # tobillos
    put(16, 0.1, 0.085)
    put(7, -0.2, 1.165)  # codo izq (cuelga)
    put(9, -0.2, 0.895)  # muñeca izq
    put(8, 0.2, 1.165)  # codo der
    put(10, 0.2, 0.895)  # muñeca der
    if left_arm_out:  # brazo izquierdo horizontal hacia afuera, a la altura del hombro
        put(7, -0.5, 1.465)
        put(9, -0.77, 1.465)
    return kp


def build(players, ball=None, fps=FPS) -> Tracks:
    """players: {track_id: [(t, x_m, y_m)]}. Cada jugador con keypoints."""
    by_t: dict[float, list[dict]] = {}
    for tid, path in players.items():
        for t, x, y in path:
            u, v = _img(x, y)
            by_t.setdefault(round(t, 4), []).append(
                {
                    "track_id": tid,
                    "bbox": [u - 0.04, v - PLAYER_H, 0.08, PLAYER_H],
                    "conf": 0.9,
                    "keypoints": standing_kp(u, v),
                }
            )
    frames = [{"t": t, "players": by_t[t]} for t in sorted(by_t)]
    return Tracks.model_validate(
        {"fps": fps, "width": W, "height": H, "frames": frames, "ball": ball or [], "target_track_ids": []}
    )


def line(x0, y0, vx, vy, secs, fps=FPS):
    n = int(round(secs * fps))
    return [(i / fps, x0 + vx * i / fps, y0 + vy * i / fps) for i in range(n)]


def registered_identity(track_id: int) -> dict:
    d = json.loads((FIXTURES / "court_scene_small.json").read_text(encoding="utf-8"))["players"][0]
    return {**d, "track_id": track_id}


def scene_xy(x_m, y_m):
    """Coordenadas del motor (x ancho, y largo) -> contrato de la escena (x largo, y ancho)."""
    return y_m, x_m


def test_projects_all_tracks_to_court_meters():
    tracks = build(
        {
            1: line(3.0, 1.0, 0.0, 2.0, 5.0),
            2: line(2.0, 6.0, 2.2, 0.0, 5.0),
            3: line(10.0, 5.0, 0.0, 0.0, 1.0),  # solo 1 s en cancha: no se confirma
        }
    )
    scene = build_scene(tracks, CAL, {1: registered_identity(1)})
    assert isinstance(scene, CourtScene)
    CourtScene.model_validate(scene.to_json())  # la salida valida contra el contrato
    assert scene.fps == 10 and scene.half_court is True and scene.estimated is True
    assert sorted(p.track_id for p in scene.players) == [1, 2]
    reg = {p.track_id: p for p in scene.players}
    assert reg[1].is_registered is True and reg[1].player_code == "K7QM4P"
    assert reg[2].is_registered is False and reg[2].player_code is None
    assert len(scene.frames) == 50
    assert [round(f.t, 3) for f in scene.frames[:3]] == [0.0, 0.1, 0.2]
    for f in scene.frames[5:45]:  # lejos de los bordes del suavizado
        got = {p.track_id: p for p in f.players}
        assert set(got) == {1, 2}
        ex, ey = scene_xy(3.0, 1.0 + 2.0 * f.t)
        assert abs(got[1].x - ex) < 0.3 and abs(got[1].y - ey) < 0.3
        ex, ey = scene_xy(2.0 + 2.2 * f.t, 6.0)
        assert abs(got[2].x - ex) < 0.3 and abs(got[2].y - ey) < 0.3
    assert all(3 not in {p.track_id for p in f.players} for f in scene.frames)


def test_speeds_per_player_match_synthetic_paths():
    tracks = build({1: line(3.0, 1.0, 0.0, 2.0, 5.0), 2: line(2.0, 6.0, 2.2, 0.0, 5.0)})
    scene = build_scene(tracks, CAL, {})
    for f in scene.frames[8:42]:
        sp = {p.track_id: p.speed_kmh for p in f.players}
        assert abs(sp[1] - 2.0 * 3.6) <= 0.05 * 2.0 * 3.6
        assert abs(sp[2] - 2.2 * 3.6) <= 0.05 * 2.2 * 3.6
    tot = {t.track_id: t for t in scene.totals}
    assert abs(tot[1].distance_m - 2.0 * 4.9) <= 0.05 * 9.8
    assert abs(tot[2].distance_m - 2.2 * 4.9) <= 0.05 * 10.78
    assert abs(tot[1].top_speed_kmh - 7.2) <= 0.05 * 7.2
    assert abs(tot[2].avg_speed_kmh - 7.92) <= 0.05 * 7.92
    # heading sale de la velocidad: 1 avanza por +x de la escena (largo); 2 por +y (ancho)
    mid = scene.frames[25]
    hd = {p.track_id: p.heading_rad for p in mid.players}
    assert abs(hd[1] - 0.0) < 0.2
    assert abs(hd[2] - math.pi / 2) < 0.2


def test_still_player_reports_zero_speed():
    rng = np.random.default_rng(7)
    path = [(i / FPS, 5.0 + rng.normal(0, 0.03), 6.0 + rng.normal(0, 0.03)) for i in range(40)]
    scene = build_scene(build({1: path}), CAL, {})
    assert all(p.speed_kmh == 0.0 for f in scene.frames for p in f.players)
    tot = scene.totals[0]
    assert tot.top_speed_kmh == 0.0 and tot.avg_speed_kmh == 0.0
    assert tot.distance_m < 0.1 and tot.sprints == 0


def test_lifts_raised_arm_to_shoulder_angle():
    u, v = 0.5, 0.8
    down = pose_lift.lift(standing_kp(u, v), aspect=ASPECT)
    up = pose_lift.lift(standing_kp(u, v, left_arm_out=True), aspect=ASPECT)
    assert set(up) == set(CourtPose.model_fields)
    ang = lambda p: math.acos(max(-1, min(1, math.cos(p["shLFwd"]) * math.cos(p["shLAbd"]))))  # noqa: E731
    assert abs(math.degrees(ang(up)) - 90) <= 15
    assert abs(math.degrees(up["shLAbd"]) - 90) <= 15
    assert math.degrees(ang(down)) < 25  # el brazo colgando sigue abajo
    assert math.degrees(abs(up["elL"])) < 25  # brazo estirado
    # el brazo derecho no se mueve y todo está acotado
    assert abs(up["shRAbd"] - down["shRAbd"]) < 0.1
    for p in (up, down):
        assert all(-math.pi <= val <= math.pi for k, val in p.items() if k != "rootY")
        assert -1 <= p["rootY"] <= 1


def test_low_confidence_keypoint_keeps_previous_angle():
    u, v = 0.5, 0.8
    prev = pose_lift.lift(standing_kp(u, v, left_arm_out=True), aspect=ASPECT)
    kp = standing_kp(u, v)
    for i in (7, 9):
        kp[i][2] = 0.05  # el brazo izquierdo ya no se ve
    assert prev["shLAbd"] > 1.0  # el brazo estaba levantado
    got = pose_lift.lift(kp, prev, aspect=ASPECT)
    assert got["shLAbd"] == prev["shLAbd"] and got["elL"] == prev["elL"]


def _ball_world():
    """A en (3, 4) y B en (3, 10), quietos. Posee A hasta 1 s, pase parabólico de 1 s, posee B desde 2 s."""
    a, b = (3.0, 4.0), (3.0, 10.0)
    players = {1: line(*a, 0, 0, 3.4), 2: line(*b, 0, 0, 3.4)}
    kv = K  # alto normalizado por metro (todos los jugadores miden lo mismo)
    z_hand = 0.895
    dets = []
    for i in range(0, 34):
        t = i / FPS
        if t <= 1.0:
            gx, gy, z, own = a[0] + 0.2, a[1], z_hand, True
        elif t >= 2.0:
            gx, gy, z, own = b[0] + 0.2, b[1], z_hand, True
        else:
            s = t - 1.0
            gx = a[0] + 0.2 + (b[0] - a[0]) * s
            gy = a[1] + (b[1] - a[1]) * s
            z = z_hand + 4.905 * s * (1.0 - s)
            own = False
        u, vg = _img(gx, gy)
        d = ball3d.expected_diameter(HOM, gx, gy, ASPECT) / (1.0 - z / ball3d.CAMERA_H_M)
        dets.append({"t": round(t, 4), "bbox": [u - d / ASPECT / 2, vg - z * kv - d / 2, d / ASPECT, d]})
    return build(players, ball=dets)


def test_ball_holder_switches_on_pass():
    scene = build_scene(_ball_world(), CAL, {})
    by_t = {round(f.t, 1): f for f in scene.frames}
    assert by_t[0.5].ball is not None and by_t[0.5].ball.holder_track_id == 1
    assert by_t[2.5].ball is not None and by_t[2.5].ball.holder_track_id == 2
    mid = by_t[1.5].ball
    assert mid is not None and mid.holder_track_id is None
    assert 1.6 <= mid.z <= 2.8  # el arco de un pase de 1 s sube ~1.2 m sobre la mano
    assert 6.0 <= mid.x <= 8.0  # a medio camino entre A (x=4) y B (x=10), en el largo
    assert abs(mid.y - 3.0) < 1.5
    assert 0.5 <= by_t[0.5].ball.z <= 1.5  # en la mano
    tot = {t.track_id: t for t in scene.totals}
    assert tot[1].touches == 1 and tot[2].touches == 1
    assert by_t[3.3].ball is not None


def test_ball_is_null_after_one_second_without_detections():
    tracks = _ball_world()
    tracks.ball = [b for b in tracks.ball if b.t <= 0.8 or b.t >= 2.6]
    scene = build_scene(tracks, CAL, {})
    by_t = {round(f.t, 1): f for f in scene.frames}
    assert by_t[0.5].ball is not None
    assert by_t[1.6].ball is None  # hueco de 1.8 s
    assert by_t[2.8].ball is not None


def test_airborne_follows_hip_rise_like_cs009():
    n = 60
    hip = np.full(n, 0.7)
    ank = np.full(n, 0.8)
    hip[25:33] -= 0.04  # la cadera sube 0.04 de alto de imagen (~36 cm con un bbox de 0.2)
    ank[25:33] -= 0.04
    air = pose_lift.airborne_m(hip, ank, PLAYER_H, FPS)
    assert air[:20].max() == 0.0 and air[40:].max() == 0.0
    assert 0.15 < air[28] <= 1.2


class _FakeStorage:
    def __init__(self):
        self.uploads, self.updates = {}, []

    def get_row(self, table, row_id):
        return {"calibration": CAL.to_json()} if table == "courts" else None

    def upload_json(self, bucket, path, obj):
        self.uploads[(bucket, path)] = obj
        return path

    def update_session(self, session_id, **fields):
        self.updates.append((session_id, fields))


def test_stage_uploads_scene_json_to_worker_bucket():
    from types import SimpleNamespace

    from usports import scene as scene_mod

    storage = _FakeStorage()
    tracks = build({1: line(3.0, 1.0, 0.0, 2.0, 5.0), 2: line(2.0, 6.0, 2.2, 0.0, 5.0)})
    ctx = SimpleNamespace(
        session_id="s1",
        session={"court_id": "c1"},
        player_id="p1",
        player={"avatar_spec": registered_identity(1)["avatar_spec"], "player_code": "K7QM4P", "display_name": "Mateo"},
        storage=storage,
        artifacts={"tracks": tracks.to_json(), "target_track_ids": [1]},
        report=lambda frac: None,
    )
    scene_mod.stage(ctx)
    assert ("worker", "p1/s1/scene.json") in storage.uploads
    scene = CourtScene.model_validate(storage.uploads[("worker", "p1/s1/scene.json")])
    assert scene.court_id == "c1" and scene.session_id == "s1"
    by = {p.track_id: p for p in scene.players}
    assert by[1].is_registered and by[1].player_code == "K7QM4P" and not by[2].is_registered
    assert ctx.artifacts["scene_path"] == "worker/p1/s1/scene.json"
    assert storage.updates == [("s1", {"scene_path": "worker/p1/s1/scene.json"})]


# --- CS-021 revisión: lateralidad, rebotes y bordes del poseedor ---------------------------------------------
A_POS, B_POS = (3.0, 4.0), (3.0, 10.0)
# Piso bajo la muñeca derecha de A (cuelga a 0.2 m de su cuerpo, a la escala del jugador, no la del piso).
_au, _av = _img(*A_POS)
WRIST = tuple(float(c) for c in HOM.to_court([(_au + 0.2 * K / ASPECT, _av)])[0])
Z_HAND = 0.895


def _world(ball_fn, secs: float = 3.4) -> Tracks:
    """A y B quietos; `ball_fn(t) -> (x_m, y_m, z)` da el balón en coordenadas del motor."""
    players = {1: line(*A_POS, 0, 0, secs), 2: line(*B_POS, 0, 0, secs)}
    dets = []
    for i in range(int(round(secs * FPS))):
        t = i / FPS
        gx, gy, z = ball_fn(t)
        u, vg = _img(gx, gy)
        d = ball3d.expected_diameter(HOM, gx, gy, ASPECT) / (1.0 - z / ball3d.CAMERA_H_M)
        dets.append({"t": round(t, 4), "bbox": [u - d / ASPECT / 2, vg - z * K - d / 2, d / ASPECT, d]})
    return build(players, ball=dets)


def _holders(scene):
    return {round(f.t, 1): (f.ball.holder_track_id if f.ball else "null") for f in scene.frames}


def test_still_torso_heading_uses_coco_left_right():
    path = line(5.0, 6.0, 0.0, 0.0, 3.0)
    back = build_scene(build({1: path}), CAL, {})  # kp 5 (izq.) a la izquierda de la imagen: de espaldas
    tr = build({1: path})
    for fr in tr.frames:  # hombros invertidos: kp 5 a la derecha de kp 6 = mira a la cámara
        for p in fr.players:
            p.keypoints[5], p.keypoints[6] = p.keypoints[6], p.keypoints[5]
    front = build_scene(tr, CAL, {})
    h_back = back.frames[15].players[0].heading_rad
    h_front = front.frames[15].players[0].heading_rad
    assert abs(h_back) < 0.2  # de espaldas a la cámara: mira hacia +x de la escena (lejos de la línea de fondo)
    assert abs(abs(h_front) - math.pi) < 0.2  # de frente a la cámara: mira hacia -x


def test_bounce_of_same_holder_is_one_touch():
    def ball(t):
        if 1.0 <= t < 1.3:  # el balón se separa de la mano 0.3 s y vuelve al mismo jugador
            return WRIST[0], WRIST[1] + 3.0, Z_HAND
        return WRIST[0], WRIST[1], Z_HAND

    scene = build_scene(_world(ball), CAL, {})
    hs = _holders(scene)
    assert hs[0.5] == 1 and hs[2.0] == 1
    assert any(hs[round(t / 10, 1)] is None for t in range(10, 13))  # hubo cuadros sin poseedor
    assert {t.track_id: t.touches for t in scene.totals}[1] == 1


def test_holder_radius_edges_055_and_065():
    def at(d):
        return lambda t: (WRIST[0], WRIST[1] + d, Z_HAND)

    near = _holders(build_scene(_world(at(0.55), 2.0), CAL, {}))
    far = _holders(build_scene(_world(at(0.65), 2.0), CAL, {}))
    assert near[1.0] == 1
    assert far[1.0] is None


def test_possession_dwell_edges_02s_and_04s():
    def ball(span):
        def fn(t):
            if 1.0 <= t < 1.0 + span - 1e-6:
                return WRIST[0], WRIST[1], Z_HAND
            return WRIST[0], WRIST[1] + 4.0, Z_HAND  # lejos de ambos

        return fn

    short = build_scene(_world(ball(0.2), 2.5), CAL, {})
    long_ = build_scene(_world(ball(0.4), 2.5), CAL, {})
    assert all(v != 1 for v in _holders(short).values())
    assert sum(v == 1 for v in _holders(long_).values()) == 4
    assert {t.track_id: t.touches for t in short.totals}[1] == 0
    assert {t.track_id: t.touches for t in long_.totals}[1] == 1
