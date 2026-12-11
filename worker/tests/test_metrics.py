"""CS-009: motor de métricas con trayectorias sintéticas de resultado conocido."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from usports import court as court_mod
from usports.contracts import CourtCalibration, SessionMetrics, Tracks
from usports.metrics import compute_metrics, detect_session_end, target_timeline

FIXTURES = Path(__file__).parent / "fixtures"
FPS = 10.0
PLAYER_H = 0.2  # alto del bbox normalizado

# Media cancha 15 x 14 m ocupando el centro de la imagen (afín: facilita verificar números).
# Coordenadas de cancha: x a lo ancho (0..15), y desde la línea de fondo (0..14).
CAL = CourtCalibration.model_validate(
    {
        "corners": [
            {"x": 0.3, "y": 0.7},  # baseline_left
            {"x": 0.7, "y": 0.7},  # baseline_right
            {"x": 0.7, "y": 0.3},  # halfline_right
            {"x": 0.3, "y": 0.3},  # halfline_left
        ],
        "width_m": 15,
        "length_m": 14,
    }
)


def _img(x_m: float, y_m: float) -> tuple[float, float]:
    return court_mod.homography(CAL).to_image([(x_m, y_m)])[0]


def _kp(foot_u: float, foot_v: float, lift: float = 0.0) -> list[list[float]]:
    """COCO-17 sintético; caderas y tobillos suben `lift` (y normalizado)."""
    kp = [[foot_u, foot_v - PLAYER_H * 0.9, 0.9] for _ in range(17)]
    kp[11] = [foot_u - 0.01, foot_v - PLAYER_H * 0.5 - lift, 0.9]
    kp[12] = [foot_u + 0.01, foot_v - PLAYER_H * 0.5 - lift, 0.9]
    kp[15] = [foot_u - 0.01, foot_v - lift, 0.9]
    kp[16] = [foot_u + 0.01, foot_v - lift, 0.9]
    return kp


def build_tracks(path_m, *, with_kp=False, lifts=None, ball=None) -> Tracks:
    """path_m: lista de (t, x_m, y_m). Un solo jugador, track_id 7, con los pies en (x, y)."""
    frames = []
    for i, (t, x, y) in enumerate(path_m):
        u, v = _img(x, y)
        player = {"track_id": 7, "bbox": [u - 0.04, v - PLAYER_H, 0.08, PLAYER_H], "conf": 0.9}
        if with_kp:
            player["keypoints"] = _kp(u, v, lifts[i] if lifts is not None else 0.0)
        frames.append({"t": round(t, 4), "players": [player]})
    return Tracks.model_validate(
        {"fps": FPS, "width": 1280, "height": 720, "frames": frames, "ball": ball or [], "target_track_ids": [7]}
    )


def line(t0, t1, p0, p1):
    ts = np.arange(t0, t1 - 1e-9, 1 / FPS)
    return [
        (t, p0[0] + (p1[0] - p0[0]) * (t - t0) / (t1 - t0), p0[1] + (p1[1] - p0[1]) * (t - t0) / (t1 - t0))
        for t in ts
    ]


def test_homography_maps_corners_to_court_meters():
    h = court_mod.homography(CAL)
    corners = [(c.x, c.y) for c in CAL.corners]
    pts = h.to_court(corners)
    expected = [(0, 0), (15, 0), (15, 14), (0, 14)]
    for got, exp in zip(pts, expected):
        assert got == pytest.approx(exp, abs=1e-6)
    assert h.to_court([(0.5, 0.5)])[0] == pytest.approx((7.5, 7.0), abs=1e-6)
    assert h.to_image(h.to_court([(0.4, 0.6)]))[0] == pytest.approx((0.4, 0.6), abs=1e-6)
    assert h.estimated is False
    assert court_mod.homography(None).estimated is True
    # calibración de cancha completa: el heatmap/zonas se pliegan a media cancha
    full = CAL.model_copy(update={"length_m": 28})
    c = court_mod.Court.from_calibration(full)
    assert c.is_full and c.fold_y(20.0) == pytest.approx(8.0)
    assert not court_mod.Court.from_calibration(CAL).is_full


def test_distance_and_speed_match_synthetic_walk():
    # 10 m en 10 s a lo ancho de la cancha (y = 7): 3.6 km/h
    tracks = build_tracks(line(0, 10, (2.5, 7.0), (12.5, 7.0)))
    m = compute_metrics(tracks, [7], CAL)
    SessionMetrics.model_validate(m.to_json())
    assert m.distance_m == pytest.approx(10.0, rel=0.05)
    assert m.avg_speed_kmh == pytest.approx(3.6, rel=0.05)
    assert m.top_speed_kmh == pytest.approx(3.6, rel=0.10)
    assert m.on_court_s == pytest.approx(10.0, abs=0.3)
    assert m.sprints == 0 and m.estimated is True
    assert len(m.heatmap.values) == 112 and max(m.heatmap.values) == pytest.approx(1.0)
    assert m.zones.paint + m.zones.midrange + m.zones.three == pytest.approx(1.0, abs=1e-6)


def test_counts_sprints_above_threshold():
    # camina 2 s, sprint de 1.5 s a 6.5 m/s (23 km/h), camina 4 s, ráfaga de 0.5 s (no cuenta), camina
    path = []
    t = 0.0
    x, y = 1.0, 0.5
    plan = [(2.0, 1.2, (0, 1)), (1.5, 6.5, (0, 1)), (4.0, 1.2, (1, 0)), (0.5, 9.0, (0, -1)), (3.0, 1.2, (1, 0))]
    for dur, v, (dx, dy) in plan:
        for _ in range(int(round(dur * FPS))):
            path.append((t, x, y))
            t += 1 / FPS
            x += dx * v / FPS
            y += dy * v / FPS
    assert max(p[2] for p in path) < 13.8
    m = compute_metrics(build_tracks(path), [7], CAL)
    assert m.sprints == 1
    assert m.top_speed_kmh > 18


def test_detects_jump_from_hip_rise():
    n = 60
    lifts = [0.0] * n
    # salto de ~0.5 s: caderas y tobillos suben (bbox 0.2 ~ 1.8 m => 0.056 ~ 50 cm)
    for i, v in zip(range(25, 30), [0.02, 0.045, 0.056, 0.045, 0.02]):
        lifts[i] = v
    path = [(i / FPS, 7.5, 7.0) for i in range(n)]
    m = compute_metrics(build_tracks(path, with_kp=True, lifts=lifts), [7], CAL)
    assert m.jumps == 1
    assert 35 <= m.max_jump_cm <= 70
    # cadera sube con tobillos clavados (pararse de una sentadilla) no es salto
    tracks = build_tracks(path, with_kp=True, lifts=[0.0] * n)
    for i in range(25, 30):
        kp = tracks.frames[i].players[0].keypoints
        kp[11][1] -= 0.056
        kp[12][1] -= 0.056
    assert compute_metrics(tracks, [7], CAL).jumps == 0
    # con estatura declarada (2.0 m) el cálculo escala
    m2 = compute_metrics(build_tracks(path, with_kp=True, lifts=lifts), [7], CAL, player_height_hint=2.0)
    assert m2.max_jump_cm > m.max_jump_cm


def test_heatmap_sums_to_time_on_court():
    path = line(0, 6, (2.0, 2.0), (13.0, 2.0)) + line(6, 12, (13.0, 2.0), (3.0, 11.0))
    tracks = build_tracks(path)
    tl = target_timeline(tracks, [7], CAL)
    inside = tl.in_court
    grid = court_mod.heatmap_seconds(tl.x_m[inside], tl.y_m[inside], tl.court, dt=1 / FPS)
    m = compute_metrics(tracks, [7], CAL)
    assert grid.shape == (8, 14)
    assert grid.sum() == pytest.approx(m.on_court_s, abs=1e-6)
    v = np.array(m.heatmap.values).reshape(8, 14)
    assert v.max() == pytest.approx(1.0)
    assert np.allclose(v, grid / grid.max(), atol=1e-3)
    # fila 0 = línea de fondo (y < 1.75 m); el primer tramo (y = 2 m) cae en la fila 1
    assert v[1].sum() > 0 and v[0].sum() == 0


def test_session_ends_when_target_leaves_court():
    # 20 s dentro, luego sale por el costado (x hasta 22 m, fuera del polígono) y se queda 14 s
    inside = line(0, 20, (3.0, 3.0), (12.0, 3.0))
    outside = line(20, 22, (12.0, 3.0), (22.0, 3.0)) + [(t, 22.0, 3.0) for t in np.arange(22, 36, 1 / FPS)]
    tracks = build_tracks(inside + outside)
    ended = detect_session_end(target_timeline(tracks, [7], CAL))
    assert ended is not None and 19.0 <= ended <= 23.0
    m = compute_metrics(tracks, [7], CAL)
    assert m.on_court_s <= ended + 0.2
    # salida breve (5 s) y regreso: no termina la sesión
    brief = (
        line(0, 10, (3.0, 3.0), (12.0, 3.0))
        + [(t, 22.0, 3.0) for t in np.arange(10, 15, 1 / FPS)]
        + line(15, 25, (12.0, 3.0), (3.0, 3.0))
    )
    assert detect_session_end(target_timeline(build_tracks(brief), [7], CAL)) is None
    # fixtures del contrato validan; sin calibración la estimación es explícita
    tr = Tracks.model_validate(json.loads((FIXTURES / "tracks_small.json").read_text()))
    cal = CourtCalibration.model_validate(json.loads((FIXTURES / "calibration.json").read_text()))
    SessionMetrics.model_validate(compute_metrics(tr, tr.target_track_ids, cal).to_json())
    est = compute_metrics(tr, tr.target_track_ids, None)
    assert "estimad" in est.method_notes.lower() and est.estimated is True
