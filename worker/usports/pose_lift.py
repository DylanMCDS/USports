"""Pose 3D aproximada a partir de COCO-17 en 2D (CS-021).

`lift(keypoints) -> Joints`: ángulos en radianes con las claves de `Joints` de `web/src/components/avatar/poses.ts`
(menos `breath` y `hop`; `rootY` es un desplazamiento en metros). Es una estimación, no una captura de movimiento.

Método:
- Longitudes de hueso fijas, las de `DIM`/`ARM` del avatar. La escala (px por metro) sale del promedio de los 3 huesos
  menos escorzados (los de mayor longitud proyectada / longitud real).
- Profundidad por escorzo: de un hueso de longitud L cuya proyección mide p, la componente en profundidad es
  sqrt(L² - p²). El signo no se puede saber con una cámara: se asume que brazos, muslos y tronco se inclinan HACIA
  ADELANTE (valor positivo) y que la rodilla se dobla en el sentido anatómico.
- `pitch_cos`: coseno de la elevación de la cámara. Con cámara alta, los huesos verticales se ven acortados por ese
  factor; se deshace antes de medir el escorzo para no inventar inclinaciones (se saca de la homografía de la cancha).
- Hombro: `shFwd = atan2(profundidad, abajo)` y `shAbd = atan2(lateral hacia afuera, hypot(profundidad, abajo))`.
  Un brazo horizontal hacia el costado da shAbd = 90°; colgando da 0.
- Los ángulos se acotan a rangos anatómicos (`RANGES`), se suavizan con un EMA contra la pose previa y un keypoint con
  confianza baja deja el ángulo anterior (o el de reposo si no hay).
- `airborne_m` sale de la subida de la cadera con los mismos criterios de saltos que `metrics.py` (CS-009).
"""

from __future__ import annotations

import math
from typing import Sequence

import numpy as np
from scipy.ndimage import gaussian_filter1d, median_filter

from . import metrics
from .contracts import CourtPose

POSE_KEYS = tuple(CourtPose.model_fields)

# Longitudes de hueso (m) de web/src/components/avatar/poses.ts: DIM y ARM.
THIGH, SHIN, ANKLE, TORSO = 0.45, 0.43, 0.085, 0.5
UPPER, FORE = 0.3, 0.27
MIN_CONF = 0.3
SMOOTH_ALPHA = 0.6  # peso de la medida nueva en el EMA

# Pose de reposo (la `base()` de poses.ts) para lo que nunca se vio.
REST = {k: 0.0 for k in POSE_KEYS}
REST.update(shLAbd=0.1, shRAbd=0.1, elL=0.2, elR=0.2, hipLAbd=0.04, hipRAbd=0.04)

RANGES = {
    "yaw": (-0.8, 0.8),
    "spineFwd": (-0.3, 1.2),
    "spineTwist": (-0.8, 0.8),
    "headFwd": (-0.6, 0.7),
    "headYaw": (-1.2, 1.2),
    "headTilt": (-0.5, 0.5),
    "shLFwd": (-1.0, math.pi),
    "shRFwd": (-1.0, math.pi),
    "shLAbd": (-0.3, math.pi),
    "shRAbd": (-0.3, math.pi),
    "elL": (0.0, 2.6),
    "elR": (0.0, 2.6),
    "hipLFwd": (-0.5, 1.9),
    "hipRFwd": (-0.5, 1.9),
    "hipLAbd": (-0.35, 0.9),
    "hipRAbd": (-0.35, 0.9),
    "kneeL": (0.0, 2.4),
    "kneeR": (0.0, 2.4),
    "rootY": (-1.0, 1.0),
}
STAND_HIP_M = THIGH + SHIN + ANKLE  # cadera con las piernas rectas


def hip_height(hip_fwd: float, knee: float) -> float:
    """Igual que `hipHeight` de poses.ts."""
    return THIGH * math.cos(hip_fwd) + SHIN * math.cos(hip_fwd - knee) + ANKLE


def _clip(key: str, v: float) -> float:
    lo, hi = RANGES[key]
    return float(min(max(v, lo), hi))


class _Frame:
    """Keypoints en unidades de alto de imagen (x * aspect, y) con la confianza."""

    def __init__(self, kp, aspect: float, pitch_cos: float):
        self.p = [None] * 17
        c = min(max(float(pitch_cos), 0.5), 1.0)
        for i, k in enumerate(kp):
            if k is not None and len(k) >= 3 and k[2] >= MIN_CONF:
                self.p[i] = (float(k[0]) * aspect, float(k[1]) / c)  # vertical corregida por la cámara alta

    def ok(self, *idx) -> bool:
        return all(self.p[i] is not None for i in idx)

    def pt(self, i):
        return np.array(self.p[i])

    def mid(self, a, b):
        return (self.pt(a) + self.pt(b)) / 2


def _bone(a, b, length: float, s: float):
    """Vector (lateral, abajo, profundidad) en metros de un hueso de longitud real `length`. profundidad >= 0."""
    lat, down = (b[0] - a[0]) / s, (b[1] - a[1]) / s
    p = math.hypot(lat, down)
    if p > length:  # medida más larga que el hueso (ruido): se normaliza
        lat, down, p = lat * length / p, down * length / p, length
    return np.array([lat, down, math.sqrt(max(length * length - p * p, 0.0))])


def _angle(u: np.ndarray, v: np.ndarray) -> float:
    n = float(np.linalg.norm(u) * np.linalg.norm(v))
    if n < 1e-9:
        return 0.0
    return math.acos(min(max(float(u @ v) / n, -1.0), 1.0))


def _limb(vec: np.ndarray, out_sign: float):
    """(fwd, abd) del primer hueso de una extremidad: lateral positivo = hacia afuera del cuerpo."""
    lat, down, depth = out_sign * vec[0], vec[1], vec[2]
    sag = math.hypot(depth, down)
    # Con el hueso casi horizontal hacia el costado, el plano sagital no está definido: fwd se desvanece a 0.
    w = min(1.0, sag / (0.3 * float(np.linalg.norm(vec)) + 1e-9)) if sag > 0 else 0.0
    return math.atan2(depth, down) * w, math.atan2(lat, sag)


def _scale(fr: _Frame) -> float | None:
    bones = [(5, 7, UPPER), (7, 9, FORE), (6, 8, UPPER), (8, 10, FORE), (11, 13, THIGH), (13, 15, SHIN),
             (12, 14, THIGH), (14, 16, SHIN)]
    ratios = [float(np.linalg.norm(fr.pt(b) - fr.pt(a))) / ln for a, b, ln in bones if fr.ok(a, b)]
    if fr.ok(5, 6, 11, 12):
        ratios.append(float(np.linalg.norm(fr.mid(5, 6) - fr.mid(11, 12))) / TORSO)
    ratios = sorted(r for r in ratios if r > 1e-6)
    if not ratios:
        return None
    return float(np.mean(ratios[-3:]))


def lift(keypoints, prev: dict | None = None, *, aspect: float = 16 / 9, pitch_cos: float = 1.0) -> dict[str, float]:
    """COCO-17 normalizado ([x, y, conf] x 17, o None) -> ángulos de `Joints` (claves de `CourtPose`).

    `aspect` = ancho/alto del video (para medir en unidades isótropas); `prev` = pose anterior del mismo track
    (suaviza y la conserva donde el keypoint no es confiable).
    """
    base = dict(REST)
    if prev:
        base.update({k: prev[k] for k in POSE_KEYS if k in prev})
    out = dict(base)
    if not keypoints:
        return out
    fr = _Frame(keypoints, aspect, pitch_cos)
    s = _scale(fr)
    if s is None:
        return out

    def put(key: str, value: float):
        v = _clip(key, value)
        out[key] = v if not prev else base[key] + SMOOTH_ALPHA * (v - base[key])
        out[key] = _clip(key, out[key])

    out_sign = {}
    if fr.ok(5, 6):
        mid_x = (fr.pt(5)[0] + fr.pt(6)[0]) / 2
        out_sign["L"] = 1.0 if fr.pt(5)[0] >= mid_x else -1.0
        out_sign["R"] = 1.0 if fr.pt(6)[0] >= mid_x else -1.0
    for side, (sh, el, wr) in {"L": (5, 7, 9), "R": (6, 8, 10)}.items():
        if side in out_sign and fr.ok(sh, el, wr):
            up = _bone(fr.pt(sh), fr.pt(el), UPPER, s)
            fore = _bone(fr.pt(el), fr.pt(wr), FORE, s)
            fwd, abd = _limb(up, out_sign[side])
            put(f"sh{side}Fwd", fwd)
            put(f"sh{side}Abd", abd)
            put(f"el{side}", _angle(up, fore))

    legs_ok = 0
    hip_sign = {}
    if fr.ok(11, 12):
        mid_x = (fr.pt(11)[0] + fr.pt(12)[0]) / 2
        hip_sign["L"] = 1.0 if fr.pt(11)[0] >= mid_x else -1.0
        hip_sign["R"] = 1.0 if fr.pt(12)[0] >= mid_x else -1.0
    for side, (hp, kn, an) in {"L": (11, 13, 15), "R": (12, 14, 16)}.items():
        if side in hip_sign and fr.ok(hp, kn, an):
            th = _bone(fr.pt(hp), fr.pt(kn), THIGH, s)
            sh = _bone(fr.pt(kn), fr.pt(an), SHIN, s)
            fwd, abd = _limb(th, hip_sign[side])
            put(f"hip{side}Fwd", fwd)
            put(f"hip{side}Abd", abd)
            put(f"knee{side}", _angle(th, sh))
            legs_ok += 1
    if legs_ok == 2:
        put("rootY", (hip_height(out["hipLFwd"], out["kneeL"]) + hip_height(out["hipRFwd"], out["kneeR"])) / 2
            - STAND_HIP_M)

    if fr.ok(5, 6, 11, 12):
        tv = _bone(fr.mid(11, 12), fr.mid(5, 6), TORSO, s)  # de la cadera al hombro: "abajo" es negativo
        put("spineFwd", math.atan2(tv[2], -tv[1]))
        sh_v, hp_v = fr.pt(6) - fr.pt(5), fr.pt(12) - fr.pt(11)
        a_sh = math.atan2(sh_v[1], sh_v[0]) if sh_v[0] >= 0 else math.atan2(-sh_v[1], -sh_v[0])
        a_hp = math.atan2(hp_v[1], hp_v[0]) if hp_v[0] >= 0 else math.atan2(-hp_v[1], -hp_v[0])
        put("spineTwist", a_sh - a_hp)  # torsión aproximada: giro relativo hombros-caderas visto en imagen

    if fr.ok(0, 1, 2, 3, 4):
        ears, eyes, nose = fr.mid(3, 4), fr.mid(1, 2), fr.pt(0)
        ear_d = max(abs(fr.pt(4)[0] - fr.pt(3)[0]), 1e-6)
        put("headFwd", math.atan2(eyes[1] - ears[1] + 0.25 * ear_d, ear_d))
        put("headYaw", math.asin(min(max((nose[0] - ears[0]) / (ear_d / 2), -1.0), 1.0)))
        e = fr.pt(4) - fr.pt(3) if fr.pt(4)[0] >= fr.pt(3)[0] else fr.pt(3) - fr.pt(4)
        put("headTilt", math.atan2(e[1], e[0]))
    return out


def lift_sequence(seq: Sequence, *, aspect: float = 16 / 9, pitch_cos: float = 1.0) -> list[dict[str, float]]:
    """`lift` encadenado sobre una serie (None = sin keypoints: se conserva la pose previa)."""
    out, prev = [], None
    for kp in seq:
        prev = lift(kp, prev, aspect=aspect, pitch_cos=pitch_cos)
        out.append(prev)
    return out


def airborne_m(hip_y, ankle_y, height_px, fps: float, height_m: float = metrics.DEFAULT_HEIGHT_M) -> np.ndarray:
    """Altura (m) sobre el suelo por la subida de la cadera. Mismo criterio que `metrics.target_timeline`:
    cadera y tobillos suben juntos, 12 cm mínimo durante 0.1 s como mínimo y 1.5 s como máximo, tope de 1.2 m.
    `hip_y`/`ankle_y`: serie uniforme a `fps` (nan donde no hay pose); `height_px`: alto del bbox normalizado."""
    hip, ank = np.asarray(hip_y, dtype=float), np.asarray(ankle_y, dtype=float)
    n = len(hip)
    out = np.zeros(n)
    if n < 3 or np.isnan(hip).all() or np.isnan(ank).all() or not height_px or height_px <= 0:
        return out
    hs = np.nan_to_num(hip, nan=float(np.nanmedian(hip)))
    as_ = np.nan_to_num(ank, nan=float(np.nanmedian(ank)))
    sig = metrics.JUMP_SMOOTH_S * fps
    hs, as_ = gaussian_filter1d(hs, sig, mode="nearest"), gaussian_filter1d(as_, sig, mode="nearest")
    size = metrics._odd(round(2.0 * fps), 3)
    hb, ab = median_filter(hs, size=size, mode="nearest"), median_filter(as_, size=size, mode="nearest")
    lift_h, lift_a = (hb - hs) / height_px, (ab - as_) / height_px
    valid = (lift_h > 0) & (lift_a >= 0.4 * lift_h)
    cm = np.where(valid, np.minimum(lift_h * height_m * 100.0, metrics.JUMP_MAX_CM), 0.0)
    res = np.zeros(n)
    for a, b in metrics._runs(cm > metrics.JUMP_MIN_CM):
        if metrics.JUMP_MIN_S - 1e-6 <= (b - a) / fps <= 1.5:
            res[a:b] = cm[a:b] / 100.0
    return res
