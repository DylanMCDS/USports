"""CS-008: firma de apariencia (torso, piernas, pies) con histogramas HSV + colores dominantes en Lab."""

from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np

# Índices COCO de pose
L_SH, R_SH, L_HIP, R_HIP, L_KNEE, R_KNEE, L_ANK, R_ANK = 5, 6, 11, 12, 13, 14, 15, 16
KP_CONF = 0.3
HIST_BINS = (8, 4, 4)
K_COLORS = 3
MIN_COLOR_WEIGHT = 0.12
MERGE_DELTA_E = 12.0
MIN_REGION_PX = 4

# Proporciones del bbox (x0, y0, x1, y1) cuando no hay keypoints fiables
FALLBACK = {
    "torso": (0.25, 0.20, 0.75, 0.48),
    "legs": (0.28, 0.52, 0.72, 0.88),
    "feet": (0.25, 0.91, 0.75, 1.0),
}

# (color Lab real, peso)
Palette = list[tuple[np.ndarray, float]]


@dataclass
class Signature:
    torso_hist: np.ndarray
    legs_hist: np.ndarray
    dominant_torso: Palette
    dominant_legs: Palette
    dominant_feet: Palette = field(default_factory=list)


def hex_to_lab(hex_color: str) -> np.ndarray:
    h = hex_color.lstrip("#")
    bgr = np.array([[[int(h[4:6], 16), int(h[2:4], 16), int(h[0:2], 16)]]], np.uint8)
    return _to_real_lab(cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).reshape(-1, 3))[0]


def _to_real_lab(lab8: np.ndarray) -> np.ndarray:
    lab = lab8.astype(np.float32)
    return np.stack([lab[:, 0] * 100.0 / 255.0, lab[:, 1] - 128.0, lab[:, 2] - 128.0], axis=1)


def delta_e(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.linalg.norm(np.asarray(a, np.float32) - np.asarray(b, np.float32)))


def _region(img_shape, box: tuple[float, float, float, float]) -> tuple[int, int, int, int] | None:
    h, w = img_shape[:2]
    x0, y0 = int(round(max(box[0], 0) * w)), int(round(max(box[1], 0) * h))
    x1, y1 = int(round(min(box[2], 1) * w)), int(round(min(box[3], 1) * h))
    if x1 - x0 < MIN_REGION_PX or y1 - y0 < MIN_REGION_PX:
        return None
    return x0, y0, x1, y1


def _regions(shape, keypoints: np.ndarray | None) -> dict[str, tuple[int, int, int, int]]:
    """Cajas de torso/piernas/pies en píxeles; keypoints (17,3) normalizados al `image`."""
    boxes: dict[str, tuple[float, float, float, float]] = dict(FALLBACK)
    if keypoints is not None:
        kp = np.asarray(keypoints, np.float32).reshape(17, 3)

        def ok(*idx):
            return all(kp[i, 2] >= KP_CONF for i in idx)

        if ok(L_SH, R_SH, L_HIP, R_HIP):
            xs = [kp[i, 0] for i in (L_SH, R_SH, L_HIP, R_HIP)]
            inset = 0.15 * (max(xs) - min(xs))
            y0, y1 = (kp[L_SH, 1] + kp[R_SH, 1]) / 2, (kp[L_HIP, 1] + kp[R_HIP, 1]) / 2
            if y1 > y0:
                boxes["torso"] = (min(xs) + inset, y0 + 0.1 * (y1 - y0), max(xs) - inset, y1)
        if ok(L_HIP, R_HIP) and (ok(L_ANK, R_ANK) or ok(L_KNEE, R_KNEE)):
            low = (L_ANK, R_ANK) if ok(L_ANK, R_ANK) else (L_KNEE, R_KNEE)
            xs = [kp[i, 0] for i in (L_HIP, R_HIP, *low)]
            hy = (kp[L_HIP, 1] + kp[R_HIP, 1]) / 2
            ly = (kp[low[0], 1] + kp[low[1], 1]) / 2
            if ly > hy:
                boxes["legs"] = (min(xs), hy + 0.05 * (ly - hy), max(xs), hy + 0.8 * (ly - hy))
        if ok(L_ANK, R_ANK):
            xs = [kp[L_ANK, 0], kp[R_ANK, 0]]
            ay = (kp[L_ANK, 1] + kp[R_ANK, 1]) / 2
            boxes["feet"] = (min(xs) - 0.05, ay - 0.03, max(xs) + 0.05, min(ay + 0.05, 1.0))
    out = {}
    for name, box in boxes.items():
        r = _region(shape, box) or _region(shape, FALLBACK[name])
        if r is not None:
            out[name] = r
    return out


def _hist(patch: np.ndarray) -> np.ndarray:
    hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1, 2], None, list(HIST_BINS), [0, 180, 0, 256, 0, 256]).flatten()
    total = hist.sum()
    return (hist / total if total > 0 else hist).astype(np.float32)


def _dominant(patch: np.ndarray, k: int = K_COLORS, max_pixels: int = 2000) -> Palette:
    lab = _to_real_lab(cv2.cvtColor(patch, cv2.COLOR_BGR2LAB).reshape(-1, 3))
    if len(lab) > max_pixels:
        lab = lab[np.linspace(0, len(lab) - 1, max_pixels).astype(int)]
    k = min(k, len(lab))
    if k < 1:
        return []
    cv2.setRNGSeed(0)
    crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 0.5)
    _, labels, centers = cv2.kmeans(np.ascontiguousarray(lab), k, None, crit, 3, cv2.KMEANS_PP_CENTERS)
    counts = np.bincount(labels.ravel(), minlength=k) / len(lab)
    pal = [(centers[i].astype(np.float32), float(counts[i])) for i in range(k) if counts[i] >= MIN_COLOR_WEIGHT]
    return sorted(pal, key=lambda p: -p[1])


def signature(image_bgr: np.ndarray, keypoints: np.ndarray | list | None = None) -> Signature:
    """Firma de una persona (imagen recortada o foto de cuerpo completo).

    `keypoints`: (17,3) [x,y,conf] normalizados a `image_bgr`; si es None o no son fiables se
    usan proporciones del bbox (torso ~20-48 % de la altura, piernas ~52-88 %).
    """
    kp = None if keypoints is None else np.asarray(keypoints, np.float32)
    regions = _regions(image_bgr.shape, kp)
    patches = {n: image_bgr[y0:y1, x0:x1] for n, (x0, y0, x1, y1) in regions.items()}
    empty = np.zeros(int(np.prod(HIST_BINS)), np.float32)
    return Signature(
        torso_hist=_hist(patches["torso"]) if "torso" in patches else empty,
        legs_hist=_hist(patches["legs"]) if "legs" in patches else empty,
        dominant_torso=_dominant(patches["torso"]) if "torso" in patches else [],
        dominant_legs=_dominant(patches["legs"]) if "legs" in patches else [],
        dominant_feet=_dominant(patches["feet"], k=2) if "feet" in patches else [],
    )


def _merge_palettes(palettes: list[Palette]) -> Palette:
    merged: list[list] = []  # [lab, weight]
    items = sorted((p for pal in palettes for p in pal), key=lambda p: -p[1])
    for lab, w in items:
        for m in merged:
            if delta_e(m[0], lab) < MERGE_DELTA_E:
                tot = m[1] + w
                m[0] = (m[0] * m[1] + lab * w) / tot
                m[1] = tot
                break
        else:
            merged.append([lab.copy(), w])
    total = sum(m[1] for m in merged) or 1.0
    out = [(m[0], m[1] / total) for m in merged]
    return sorted(out, key=lambda p: -p[1])[:K_COLORS]


def merge(sigs: list[Signature]) -> Signature:
    """Promedia varias firmas del mismo track (histogramas medios, colores fusionados por ΔE)."""
    if not sigs:
        raise ValueError("merge necesita al menos una firma")
    return Signature(
        torso_hist=np.mean([s.torso_hist for s in sigs], axis=0),
        legs_hist=np.mean([s.legs_hist for s in sigs], axis=0),
        dominant_torso=_merge_palettes([s.dominant_torso for s in sigs]),
        dominant_legs=_merge_palettes([s.dominant_legs for s in sigs]),
        dominant_feet=_merge_palettes([s.dominant_feet for s in sigs]),
    )


def hist_similarity(a: Signature, b: Signature) -> float:
    """Coeficiente de Bhattacharyya (0..1) medio de torso (peso .6) y piernas (peso .4)."""
    def bc(p, q):
        return float(np.sum(np.sqrt(p * q)))

    return 0.6 * bc(a.torso_hist, b.torso_hist) + 0.4 * bc(a.legs_hist, b.legs_hist)


def color_match(palette: Palette, target_lab: np.ndarray, scale: float = 30.0) -> float:
    """exp(-ΔE/scale) del color dominante más cercano al objetivo (0 si no hay paleta)."""
    if not palette:
        return 0.0
    return float(np.exp(-min(delta_e(lab, target_lab) for lab, _ in palette) / scale))
