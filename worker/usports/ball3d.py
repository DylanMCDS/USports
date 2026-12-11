"""Balón en la cancha: posición (x, y), altura z y poseedor (CS-021).

Convención: aquí todo va en las coordenadas del motor de `court.py` (x a lo ancho, y a lo largo desde la línea de
fondo); `scene.py` las convierte a las del contrato de la escena. Las posiciones en imagen van en unidades de alto
de imagen (u * aspect, v) para que las distancias sean isótropas.

Método (estimado, no medido):
- Cada detección da el centro y el diámetro aparente del balón. Se interpolan a 10 fps; un hueco sin detecciones
  mayor a 1 s deja el balón en `None`.
- Altura aparente por tamaño: una pelota de 0.24 m a altura z se ve más grande que sobre el piso en ese punto.
  Con una cámara a `CAMERA_H_M` de altura (supuesto) el cociente de diámetros es 1 / (1 - z / H), de donde
  z = H * (1 - d_piso / d_obs). Es ruidoso: por eso se ajusta una parábola.
- Parábola: en cada tramo de vuelo (sin poseedor) se ajusta z(t) = z0 + v t - g t²/2 con g fija por mínimos cuadrados
  a las alturas por tamaño, más dos anclas fuertes: al soltarse y al recibirse el balón está a la altura de la mano.
- (x, y) en vuelo: el centro del balón está `z` metros por encima del piso, así que se baja en imagen z metros de
  vertical (`kv` = alto normalizado por metro, de la estatura de los jugadores) antes de proyectar con la homografía.
- Poseedor: el jugador con una mano a menos de 0.6 m del balón durante 0.3 s o más. La distancia se mide en el
  plano de la cancha entre el balón (corregido por su altura) y el punto del piso bajo la muñeca, y además la altura
  del balón debe estar a menos de `HOLD_DZ_M` de la de la muñeca (la altura por tamaño es ruidosa). Con poseedor, el balón queda en la posición del jugador a `HELD_Z_M` de altura (el bote no se resuelve).
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable

import numpy as np

from .court import Homography

BALL_DIAM_M = 0.24
CAMERA_H_M = 6.0  # supuesto: altura de la cámara sobre la cancha
Z_MAX_M = 6.0
G = 9.81
HOLD_RADIUS_M = 0.6
HOLD_MIN_S = 0.3
HOLD_DZ_M = 0.9
HOLD_GAP_FRAMES = 2  # huecos de hasta 2 cuadros dentro de una posesión no la cortan
MAX_GAP_S = 1.0
HELD_Z_M = 1.0
W_SIZE = 1.0
W_ANCHOR = 8.0


@dataclass
class BallPoint:
    x: float  # coordenadas del motor (x ancho, y largo)
    y: float
    z: float
    holder: int | None


def expected_diameter(hom: Homography, x_m: float, y_m: float, aspect: float) -> float:
    """Diámetro (unidades de alto de imagen) que tendría un balón de 0.24 m apoyado en (x, y) de la cancha."""
    pts = hom.to_image([(x_m, y_m), (x_m + BALL_DIAM_M, y_m), (x_m, y_m + BALL_DIAM_M)])
    base = pts[0]
    lens = [math.hypot((p[0] - base[0]) * aspect, p[1] - base[1]) for p in pts[1:]]
    return max(max(lens), 1e-9)


def _height_from_size(hom: Homography, u: float, v: float, d_obs: float, aspect: float, kv: float) -> float:
    z = 0.0
    for _ in range(2):
        x, y = hom.to_court([(u, v + z * kv)])[0]
        d0 = expected_diameter(hom, float(x), float(y), aspect)
        z = CAMERA_H_M * (1.0 - d0 / max(d_obs, 1e-9))
        z = min(max(z, -1.0), Z_MAX_M)
    return z


def _runs_of_detections(dets) -> list[list]:
    runs: list[list] = []
    for d in sorted(dets, key=lambda d: d.t):
        if runs and d.t - runs[-1][-1].t <= MAX_GAP_S:
            runs[-1].append(d)
        else:
            runs.append([d])
    return runs


def _hold_runs(cand: list[int], dt: float) -> list[int]:
    """Candidatos por cuadro (-1 = nadie) -> poseedor por cuadro con tolerancia a huecos y dwell mínimo."""
    n = len(cand)
    filled = list(cand)
    i = 0
    while i < n:  # une dos tramos del mismo jugador separados por <= HOLD_GAP_FRAMES cuadros sin otro jugador
        if filled[i] >= 0:
            j = i
            while j + 1 < n and filled[j + 1] == filled[i]:
                j += 1
            k = j + 1
            while k < n and filled[k] < 0 and k - j <= HOLD_GAP_FRAMES:
                k += 1
            if k < n and filled[k] == filled[i] and k - j - 1 <= HOLD_GAP_FRAMES and k > j + 1:
                for m in range(j + 1, k):
                    filled[m] = filled[i]
                continue  # reintenta desde i: el tramo ahora es más largo
            i = j + 1
        else:
            i += 1
    out = [-1] * n
    i = 0
    while i < n:
        if filled[i] >= 0:
            j = i
            while j + 1 < n and filled[j + 1] == filled[i]:
                j += 1
            if (j - i + 1) * dt >= HOLD_MIN_S - 1e-6:
                out[i : j + 1] = [filled[i]] * (j - i + 1)
            i = j + 1
        else:
            i += 1
    return out


def estimate(
    detections,
    hom: Homography,
    *,
    aspect: float,
    n_frames: int,
    hands: list[dict],
    foot_xy: Callable[[int, int], tuple[float, float] | None],
    kv: float,
    dt: float = 0.1,
) -> list[BallPoint | None]:
    """Balón por cuadro de 10 fps.

    `hands[k]` = {track_id: [(x_piso, y_piso, altura_m), ...]} de las muñecas visibles en el cuadro k (punto del piso
    bajo la muñeca en coordenadas del motor y su altura estimada);
    `foot_xy(track_id, k)` = posición (motor) del jugador en el cuadro k; `kv` = alto normalizado por metro vertical.
    """
    res: list[BallPoint | None] = [None] * n_frames
    present = np.zeros(n_frames, dtype=bool)
    bu = np.zeros(n_frames)
    bv = np.zeros(n_frames)
    zs = np.zeros(n_frames)  # altura por tamaño en cada cuadro
    for run in _runs_of_detections(detections):
        t = np.array([d.t for d in run])
        u = np.array([d.bbox[0] + d.bbox[2] / 2 for d in run])
        v = np.array([d.bbox[1] + d.bbox[3] / 2 for d in run])
        diam = np.array([math.sqrt(d.bbox[2] * aspect * d.bbox[3]) for d in run])
        k0, k1 = math.ceil(t[0] / dt - 1e-6), math.floor(t[-1] / dt + 1e-6)
        for k in range(max(k0, 0), min(k1, n_frames - 1) + 1):
            present[k] = True
            bu[k] = float(np.interp(k * dt, t, u))
            bv[k] = float(np.interp(k * dt, t, v))
            zs[k] = _height_from_size(hom, bu[k], bv[k], float(np.interp(k * dt, t, diam)), aspect, kv)

    cand = [-1] * n_frames
    for k in range(n_frames):
        if not present[k]:
            continue
        gx, gy = hom.to_court([(bu[k], bv[k] + max(zs[k], 0.0) * kv)])[0]
        best, best_d = -1, HOLD_RADIUS_M
        for tid, hs in hands[k].items():
            for wx, wy, hw in hs:
                if abs(zs[k] - hw) > HOLD_DZ_M:
                    continue
                d = math.hypot(gx - wx, gy - wy)
                if d <= best_d:
                    best, best_d = tid, d
        cand[k] = best
    holder = _hold_runs(cand, dt)
    for k in range(n_frames):  # un cuadro con poseedor siempre cuenta como presente (huecos rellenados)
        if holder[k] >= 0 and not present[k]:
            holder[k] = -1

    z = np.zeros(n_frames)
    k = 0
    while k < n_frames:
        if not present[k]:
            k += 1
            continue
        if holder[k] >= 0:
            z[k] = HELD_Z_M
            k += 1
            continue
        j = k
        while j + 1 < n_frames and present[j + 1] and holder[j + 1] < 0:
            j += 1
        t0 = (k - 1) * dt  # origen del tramo: un cuadro antes
        obs = [((m - (k - 1)) * dt, float(zs[m]), W_SIZE) for m in range(k, j + 1)]
        if k - 1 >= 0 and present[k - 1] and holder[k - 1] >= 0:
            obs.append((0.0, HELD_Z_M, W_ANCHOR))
        if j + 1 < n_frames and present[j + 1] and holder[j + 1] >= 0:
            obs.append(((j + 1) * dt - t0, HELD_Z_M, W_ANCHOR))
        ts = np.array([o[0] for o in obs])
        if len(obs) == 0:
            z[k : j + 1] = 0.0
        elif len(set(np.round(ts, 6))) < 2:
            z[k : j + 1] = float(np.average([o[1] for o in obs], weights=[o[2] for o in obs]))
        else:
            sw = np.sqrt([o[2] for o in obs])
            a = np.stack([np.ones(len(obs)), ts], axis=1) * sw[:, None]
            y = (np.array([o[1] for o in obs]) + G / 2 * ts**2) * sw
            z0, v0 = np.linalg.lstsq(a, y, rcond=None)[0]
            tt = (np.arange(k, j + 1) * dt) - t0
            z[k : j + 1] = z0 + v0 * tt - G / 2 * tt**2
        k = j + 1
    z = np.clip(z, 0.0, Z_MAX_M)

    for k in range(n_frames):
        if not present[k]:
            continue
        h = holder[k]
        xy = foot_xy(h, k) if h >= 0 else None
        if xy is None:
            gx, gy = hom.to_court([(bu[k], bv[k] + z[k] * kv)])[0]
            xy = (float(gx), float(gy))
        res[k] = BallPoint(float(xy[0]), float(xy[1]), float(z[k]), int(h) if h >= 0 else None)
    return res
