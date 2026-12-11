"""CS-008: identifica al jugador del QR entre todos los tracks y lo re-liga tras oclusiones."""

from __future__ import annotations

import base64
import colorsys
import json
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy as np

from . import appearance
from .contracts import AvatarSpec, Tracks
from .recap import BETA, MODEL, claude_schema
from .settings import get_settings
from .video_io import iter_frames

log = logging.getLogger(__name__)

MARGIN_THRESHOLD = 0.08  # si score#1 - score#2 < esto se consulta a Claude
REID_THRESHOLD = 0.80  # similitud de histograma mínima para re-ligar un track nuevo al objetivo
CLAUDE_MIN_CONFIDENCE = 0.5
TOP_CANDIDATES = 4
MIN_CROP_PX = 8
W_HIST, W_SPEC = 0.5, 0.5
W_TOP, W_BOTTOM, W_SHOES = 0.5, 0.35, 0.15

CLAUDE_SCHEMA = {
    "type": "object",
    "properties": {
        "track_id": {"type": "integer"},
        "confidence": {"type": "number"},
        "reason": {"type": "string"},
    },
    "required": ["track_id", "confidence", "reason"],
    "additionalProperties": False,
}
SYSTEM_PROMPT = (
    "Eres un verificador visual para una app de baloncesto. Recibes la foto de check-in de un jugador "
    "y una cuadrícula con recortes candidatos del video, cada uno etiquetado con '#<track_id>'. "
    "Elige qué track es el mismo jugador de la foto (ropa, colores, número, complexión). "
    "Responde track_id (uno de los etiquetados), confidence entre 0 y 1 y reason en español, una frase corta."
)


@dataclass
class RankEntry:
    track_id: int
    score: float


@dataclass
class IdentifyResult:
    target_track_ids: list[int]
    ranking: list[RankEntry]
    used_claude: bool
    reason_es: str
    extra: dict = field(default_factory=dict)


# --- muestreo de crops por track -------------------------------------------------------
def _crop(frame: np.ndarray, bbox: list[float], keypoints) -> tuple[np.ndarray, np.ndarray | None] | None:
    fh, fw = frame.shape[:2]
    x0, y0 = max(int(bbox[0] * fw), 0), max(int(bbox[1] * fh), 0)
    x1, y1 = min(int((bbox[0] + bbox[2]) * fw), fw), min(int((bbox[1] + bbox[3]) * fh), fh)
    if x1 - x0 < MIN_CROP_PX or y1 - y0 < MIN_CROP_PX:
        return None
    kp = None
    if keypoints is not None:
        kp = np.asarray(keypoints, np.float32).copy()
        kp[:, 0] = (kp[:, 0] * fw - x0) / (x1 - x0)
        kp[:, 1] = (kp[:, 1] * fh - y0) / (y1 - y0)
    return frame[y0:y1, x0:x1], kp


def _sample_plan(tracks: Tracks, per_track: int) -> dict[int, dict[int, Any]]:
    """frame_idx -> {track_id: TrackPlayer}, con hasta `per_track` muestras repartidas por track."""
    seen: dict[int, list[tuple[int, Any]]] = {}
    for fr in tracks.frames:
        idx = int(round(fr.t * tracks.fps))
        for p in fr.players:
            seen.setdefault(p.track_id, []).append((idx, p))
    plan: dict[int, dict[int, Any]] = {}
    for tid, items in seen.items():
        pick = np.unique(np.linspace(0, len(items) - 1, min(per_track, len(items))).round().astype(int))
        for i in pick:
            idx, p = items[int(i)]
            plan.setdefault(idx, {})[tid] = p
    return plan


def _collect(video_path, tracks: Tracks, per_track: int):
    """Devuelve ({tid: Signature}, {tid: mejor crop}, {tid: (t_ini, t_fin)})."""
    plan = _sample_plan(tracks, per_track)
    sigs: dict[int, list[appearance.Signature]] = {}
    crops: dict[int, tuple[float, np.ndarray]] = {}
    if plan:
        last = max(plan)
        for idx, _t, frame in iter_frames(video_path):
            for tid, p in plan.get(idx, {}).items():
                c = _crop(frame, p.bbox, p.keypoints)
                if c is None:
                    continue
                sigs.setdefault(tid, []).append(appearance.signature(*c))
                if tid not in crops or p.conf > crops[tid][0]:
                    crops[tid] = (p.conf, c[0].copy())
            if idx >= last:
                break
    spans: dict[int, list[float]] = {}
    for fr in tracks.frames:
        for p in fr.players:
            s = spans.setdefault(p.track_id, [fr.t, fr.t])
            s[0], s[1] = min(s[0], fr.t), max(s[1], fr.t)
    return (
        {tid: appearance.merge(s) for tid, s in sigs.items()},
        {tid: c for tid, (_, c) in crops.items()},
        {tid: (a, b) for tid, (a, b) in spans.items()},
    )


# --- puntuación --------------------------------------------------------------------------
def spec_score(sig: appearance.Signature, spec: AvatarSpec) -> float:
    top = max(
        appearance.color_match(sig.dominant_torso, appearance.hex_to_lab(spec.top.primary)),
        0.9 * appearance.color_match(sig.dominant_torso, appearance.hex_to_lab(spec.top.secondary)),
    )
    bottom = appearance.color_match(sig.dominant_legs, appearance.hex_to_lab(spec.bottom.color))
    shoes = appearance.color_match(sig.dominant_feet, appearance.hex_to_lab(spec.shoes.primary))
    return W_TOP * top + W_BOTTOM * bottom + W_SHOES * shoes


def score_track(sig, selfie_sig, spec: AvatarSpec) -> float:
    return float(W_HIST * appearance.hist_similarity(sig, selfie_sig) + W_SPEC * spec_score(sig, spec))


# --- Claude ------------------------------------------------------------------------------
def _png_b64(img: np.ndarray, ext: str = ".jpg") -> str:
    ok, buf = cv2.imencode(ext, img)
    if not ok:
        raise ValueError("no se pudo codificar la imagen")
    return base64.standard_b64encode(buf.tobytes()).decode()


def build_grid(crops: list[tuple[int, np.ndarray]], cell: tuple[int, int] = (160, 320)) -> np.ndarray:
    cw, ch = cell
    tiles = []
    for tid, crop in crops:
        scale = min(cw / crop.shape[1], (ch - 28) / crop.shape[0])
        r = cv2.resize(crop, (max(int(crop.shape[1] * scale), 1), max(int(crop.shape[0] * scale), 1)))
        tile = np.full((ch, cw, 3), 32, np.uint8)
        tile[28 : 28 + r.shape[0], (cw - r.shape[1]) // 2 : (cw - r.shape[1]) // 2 + r.shape[1]] = r
        cv2.putText(tile, f"#{tid}", (6, 21), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2, cv2.LINE_AA)
        tiles.append(tile)
    return np.hstack(tiles)


def _default_client():
    import anthropic

    return anthropic.Anthropic(timeout=45.0, max_retries=2)


def _ask_claude(client, selfie: np.ndarray, grid: np.ndarray, candidate_ids: list[int], spec: AvatarSpec) -> dict | None:
    """Devuelve {track_id, confidence, reason} o None si hay rechazo / respuesta inválida."""
    try:
        response = client.beta.messages.create(
            model=MODEL,
            max_tokens=1000,
            betas=[BETA],
            fallbacks="default",
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": claude_schema(CLAUDE_SCHEMA)}},
            system=SYSTEM_PROMPT,
            messages=[{"role": "user", "content": [
                {"type": "text", "text": f"Foto de check-in del jugador ({spec.signature}). Candidatos: "
                                         + ", ".join(f"#{i}" for i in candidate_ids)},
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _png_b64(selfie)}},
                {"type": "text", "text": "Cuadrícula de candidatos:"},
                {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _png_b64(grid)}},
            ]}],
        )
        if response.stop_reason == "refusal":
            return None
        text = next(b.text for b in response.content if b.type == "text")
        data = json.loads(text)
        if int(data["track_id"]) not in candidate_ids or float(data["confidence"]) < CLAUDE_MIN_CONFIDENCE:
            return None
        return {"track_id": int(data["track_id"]), "confidence": float(data["confidence"]), "reason": str(data["reason"])}
    except Exception as e:  # red, timeout, JSON inválido: se queda el ganador determinista
        log.warning("verificación con Claude falló: %s", e)
        return None


# --- explicación en español ---------------------------------------------------------------
_COLOR_NAMES = [(15, "roja"), (40, "naranja"), (70, "amarilla"), (165, "verde"), (200, "turquesa"),
                (255, "azul"), (290, "morada"), (345, "rosa"), (361, "roja")]
_TOP_NOUN = {"jersey": "playera", "tshirt": "playera", "tank": "playera", "hoodie": "sudadera",
             "longsleeve": "playera de manga larga"}


def color_name_es(hex_color: str) -> str:
    h = hex_color.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))
    hue, s, v = colorsys.rgb_to_hsv(r, g, b)
    if v < 0.2:
        return "negra"
    if s < 0.15:
        return "blanca" if v > 0.8 else "gris"
    deg = hue * 360
    return next(n for lim, n in _COLOR_NAMES if deg < lim)


def reason_for(spec: AvatarSpec) -> str:
    noun = _TOP_NOUN.get(spec.top.type, "playera")
    color = color_name_es(spec.top.primary)
    text = f"Te encontramos por la {noun} {color}"
    return text + (f" #{spec.top.number}" if spec.top.number else "")


# --- principal -----------------------------------------------------------------------------
def _overlaps(a: tuple[float, float], b: tuple[float, float]) -> bool:
    return a[0] <= b[1] and b[0] <= a[1]


def relink(target: int, sigs, spans, threshold: float = REID_THRESHOLD) -> list[int]:
    """Liga tracks con firma parecida al objetivo y sin solape temporal con los ya ligados.

    Cubre los que reaparecen tras una oclusión (posteriores al objetivo) y, por simetría, los
    anteriores si el ganador fue un track tardío. Devuelve ids ordenados por inicio.
    """
    linked = [target]
    for tid in sorted((t for t in spans if t != target and t in sigs), key=lambda t: spans[t][0]):
        if any(_overlaps(spans[tid], spans[l]) for l in linked):
            continue
        if appearance.hist_similarity(sigs[tid], sigs[target]) >= threshold:
            linked.append(tid)
    return sorted(linked, key=lambda t: spans[t][0])


def identify_player(
    video_path,
    tracks: Tracks,
    selfie_bgr: np.ndarray,
    avatar_spec: AvatarSpec,
    client: Any = None,
    samples_per_track: int = 8,
) -> IdentifyResult:
    reason = reason_for(avatar_spec)
    sigs, crops, spans = _collect(video_path, tracks, samples_per_track)
    if not sigs:
        return IdentifyResult([], [], False, "No pudimos encontrarte en el video.")
    selfie_sig = appearance.signature(selfie_bgr, None)
    ranking = sorted((RankEntry(t, score_track(s, selfie_sig, avatar_spec)) for t, s in sigs.items()),
                     key=lambda r: (-r.score, r.track_id))
    winner, used_claude = ranking[0].track_id, False

    # el 2º "real" es el mejor track que no es la misma persona reaparecida
    same = set(relink(winner, sigs, spans))
    rivals = [r for r in ranking if r.track_id not in same]
    if rivals and ranking[0].score - rivals[0].score < MARGIN_THRESHOLD:
        if client is None and get_settings().anthropic_api_key:
            client = _default_client()
        if client is not None:
            top = [ranking[0].track_id] + [r.track_id for r in rivals[: TOP_CANDIDATES - 1]]
            answer = _ask_claude(client, selfie_bgr, build_grid([(t, crops[t]) for t in top]), top, avatar_spec)
            if answer:
                winner, used_claude = answer["track_id"], True

    return IdentifyResult(
        target_track_ids=relink(winner, sigs, spans),
        ranking=ranking,
        used_claude=used_claude,
        reason_es=reason,
    )
