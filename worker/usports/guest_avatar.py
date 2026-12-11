"""CS-022: avatar de invitado a partir de los colores de ropa (determinista, sin Claude, sin rasgos sensibles)."""

from __future__ import annotations

import cv2
import numpy as np

from . import appearance
from .contracts import AvatarSpec

NEUTRAL_SKIN = "#b98b6b"
NEUTRAL_HAIR = "#3a2e28"
FALLBACK_TOP, FALLBACK_BOTTOM, FALLBACK_SHOES = "#6b7280", "#374151", "#e5e7eb"
MIN_DELTA_E = 8.0
CONSISTENCY_SCALE = 25.0  # ΔE a partir del cual una playera deja de parecer "la misma" entre recortes


def lab_to_hex(lab) -> str:
    lab = np.asarray(lab, np.float32)
    lab8 = np.array([[[lab[0] * 255.0 / 100.0, lab[1] + 128.0, lab[2] + 128.0]]], np.float32)
    b, g, r = cv2.cvtColor(np.clip(lab8, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)[0, 0]
    return f"#{int(r):02x}{int(g):02x}{int(b):02x}"


def _pick(palette, fallback: str) -> tuple[str, str]:
    """(primario, secundario) de una paleta dominante; el secundario repite el primario si no hay otro color."""
    if not palette:
        return fallback, fallback
    first = lab_to_hex(palette[0][0])
    return first, lab_to_hex(palette[1][0]) if len(palette) > 1 else first


def _consistency(sigs: list[appearance.Signature], merged: appearance.Signature) -> float:
    """1 si todos los recortes ven el mismo color dominante que la fusión; baja con el desacuerdo."""
    scores = []
    for s in sigs:
        for attr in ("dominant_torso", "dominant_legs"):
            pal, ref = getattr(s, attr), getattr(merged, attr)
            if pal and ref:
                scores.append(float(np.exp(-appearance.delta_e(pal[0][0], ref[0][0]) / CONSISTENCY_SCALE)))
            else:
                scores.append(0.0)
    return float(np.mean(scores)) if scores else 0.0


def spec_from_crops(crops) -> tuple[AvatarSpec, float]:
    """`crops`: recortes BGR de un mismo track, o tuplas (recorte, keypoints normalizados). -> (spec, color_confidence)."""
    sigs = []
    for c in crops:
        img, kp = (c if isinstance(c, tuple) else (c, None))
        if img is not None and img.size:
            sigs.append(appearance.signature(img, kp))
    if not sigs:
        raise ValueError("spec_from_crops necesita al menos un recorte")
    merged = appearance.merge(sigs)
    top1, top2 = _pick(merged.dominant_torso, FALLBACK_TOP)
    bottom, _ = _pick(merged.dominant_legs, FALLBACK_BOTTOM)
    shoe1, shoe2 = _pick(merged.dominant_feet, FALLBACK_SHOES)
    conf = round(min(max(_consistency(sigs, merged), 0.0), 1.0), 3)
    spec = AvatarSpec.model_validate(
        {
            "skin_tone": NEUTRAL_SKIN,
            "hair": {"style": "short", "color": NEUTRAL_HAIR},
            "top": {"type": "tshirt", "primary": top1, "secondary": top2},
            "bottom": {"type": "shorts", "color": bottom},
            "shoes": {"primary": shoe1, "accent": shoe2},
            "accessories": [],
            "build": "athletic",
            "signature": "Invitado",
            "confidence": conf,
        }
    )
    return spec, conf


def _shifted(lab: np.ndarray, step: int) -> str:
    """Mueve el color en luminosidad (alterna claro/oscuro) y un poco de a*: cambia de tono sin cambiar de familia."""
    k = (step + 1) // 2
    sign = 1 if step % 2 else -1
    return lab_to_hex(lab + np.array([sign * 6.0 * k, sign * 2.0 * k, 0.0], np.float32))


def separate_colors(specs: list[AvatarSpec]) -> list[AvatarSpec]:
    """Si la playera de un invitado queda a ΔE < 8 de otra ya fijada, cambia de tono un poco para distinguirse en la TV."""
    out: list[AvatarSpec] = []
    fixed: list[np.ndarray] = []
    for spec in specs:
        lab = appearance.hex_to_lab(spec.top.primary)
        if any(appearance.delta_e(lab, f) < MIN_DELTA_E for f in fixed):
            for step in range(1, 13):
                cand = _shifted(lab, step)
                clab = appearance.hex_to_lab(cand)
                if all(appearance.delta_e(clab, f) >= MIN_DELTA_E for f in fixed):
                    top = spec.top.model_copy(update={"primary": cand})
                    spec, lab = spec.model_copy(update={"top": top}), clab
                    break
        fixed.append(lab)
        out.append(spec)
    return out


def default_spec() -> AvatarSpec:
    """Avatar neutro para un track sin recortes utilizables."""
    return AvatarSpec.model_validate(
        {
            "skin_tone": NEUTRAL_SKIN,
            "hair": {"style": "short", "color": NEUTRAL_HAIR},
            "top": {"type": "tshirt", "primary": FALLBACK_TOP, "secondary": "#374151"},
            "bottom": {"type": "shorts", "color": FALLBACK_BOTTOM},
            "shoes": {"primary": FALLBACK_SHOES, "accent": FALLBACK_TOP},
            "accessories": [],
            "build": "athletic",
            "signature": "Invitado",
            "confidence": 0.2,
        }
    )
