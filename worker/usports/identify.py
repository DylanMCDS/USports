"""CS-008: identifica al jugador del QR entre todos los tracks y lo re-liga tras oclusiones."""

from __future__ import annotations

import base64
import colorsys
import json
import logging
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import anthropic
import cv2
import numpy as np
from pydantic import ValidationError

from . import appearance
from .contracts import AvatarSpec, Tracks
from .recap import BETA, MODEL, claude_schema
from .settings import get_settings
from .video_io import read_meta

log = logging.getLogger(__name__)

MARGIN_THRESHOLD = 0.08  # si score#1 - score#2 < esto se consulta a Claude
REID_THRESHOLD = 0.85  # similitud de histograma mínima para re-ligar un track nuevo al objetivo
REID_TORSO_DELTA_E = 15.0  # ΔE (Lab) máximo entre el color dominante del torso de ambos tracks
REID_SPEC_TOLERANCE = 0.12  # diferencia máxima de spec_score respecto al ganador
MAX_SPEED_MS = 8.0  # velocidad física máxima plausible para saltar entre tracks
PLAYER_HEIGHT_M = 1.8  # altura real aproximada para pasar bbox -> metros
POSITION_SLACK_M = 1.0  # holgura por jitter del tracker
MAX_IMAGE_SIDE = 1568
JPEG_QUALITY = 85
CLAUDE_MIN_CONFIDENCE = 0.5
TOP_CANDIDATES = 4
MIN_CROP_PX = 8
# Confianza mínima (0..1) para asignar frames al jugador. Es el `score_track` del ganador (0.5·histograma
# + 0.5·spec: playera 0.5, short 0.35, tenis 0.15) o, si Claude desempató, su `confidence`. Debajo de
# esto NO se asigna ningún frame: la sesión queda `confirmed: false` y no se calculan métricas.
MATCH_MIN = 0.5
NOT_CONFIRMED_ES = "No pudimos confirmar que eras tú"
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
class Span:
    start: float
    end: float
    first_bbox: list[float]
    last_bbox: list[float]


@dataclass
class IdentifyResult:
    target_track_ids: list[int]
    ranking: list[RankEntry]
    used_claude: bool
    reason_es: str
    extra: dict = field(default_factory=dict)
    confirmed: bool = False
    confidence: float = 0.0
    player_track_id: int | None = None  # ganador del ranking (o elección de Claude), no el 1º track ligado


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


def _read_frames(video_path, wanted: set[int]):
    """Genera (idx, frame) solo de los índices pedidos; el resto se salta con grab() sin decodificar a BGR."""
    cap = cv2.VideoCapture(str(video_path))
    try:
        if not cap.isOpened():
            raise ValueError(f"No se pudo abrir el video: {video_path}")
        last, idx = max(wanted), 0
        while idx <= last:
            if idx in wanted:
                ok, frame = cap.read()
                if not ok:
                    break
                yield idx, frame
            elif not cap.grab():
                break
            idx += 1
    finally:
        cap.release()


def _collect(video_path, tracks: Tracks, per_track: int):
    """Devuelve ({tid: Signature}, {tid: mejor crop}, {tid: Span}).

    Los `t` de tracks son segundos reales, así que el índice de frame usa el fps del VIDEO
    (`tracks.fps` ya viene dividido por el stride de tracking).
    """
    vfps = read_meta(video_path).fps
    seen: dict[int, list[tuple[int, Any]]] = {}
    spans: dict[int, Span] = {}
    for fr in tracks.frames:
        idx = int(round(fr.t * vfps))
        for p in fr.players:
            seen.setdefault(p.track_id, []).append((idx, p))
            sp = spans.get(p.track_id)
            if sp is None:
                spans[p.track_id] = Span(fr.t, fr.t, p.bbox, p.bbox)
            else:
                sp.end, sp.last_bbox = max(sp.end, fr.t), p.bbox
    plan: dict[int, dict[int, Any]] = {}
    for tid, items in seen.items():
        pick = np.unique(np.linspace(0, len(items) - 1, min(per_track, len(items))).round().astype(int))
        for i in pick:
            idx, p = items[int(i)]
            plan.setdefault(idx, {})[tid] = p
    sigs: dict[int, list[appearance.Signature]] = {}
    crops: dict[int, tuple[float, np.ndarray]] = {}
    if plan:
        for idx, frame in _read_frames(video_path, set(plan)):
            for tid, p in plan[idx].items():
                c = _crop(frame, p.bbox, p.keypoints)
                if c is None:
                    continue
                sigs.setdefault(tid, []).append(appearance.signature(*c))
                if tid not in crops or p.conf > crops[tid][0]:
                    crops[tid] = (p.conf, c[0].copy())
    return {tid: appearance.merge(s) for tid, s in sigs.items()}, {tid: c for tid, (_, c) in crops.items()}, spans


# --- puntuación --------------------------------------------------------------------------
def spec_score(sig: appearance.Signature, spec: AvatarSpec) -> float:
    top = max(
        appearance.color_match(sig.dominant_torso, appearance.hex_to_lab(spec.top.primary)),
        0.9 * appearance.color_match(sig.dominant_torso, appearance.hex_to_lab(spec.top.secondary)),
    )
    bottom = appearance.color_match(sig.dominant_legs, appearance.hex_to_lab(spec.bottom.color))
    shoes = appearance.color_match(sig.dominant_feet, appearance.hex_to_lab(spec.shoes.primary))
    return W_TOP * top + W_BOTTOM * bottom + W_SHOES * shoes


def score_track(sig, selfie_sig, spec: AvatarSpec | None) -> float:
    """Sin selfie puntúa solo por spec (W_SPEC=1); sin spec, solo por histograma (W_HIST=1)."""
    if selfie_sig is None and spec is None:
        return 0.0
    if selfie_sig is None:
        return float(spec_score(sig, spec))
    if spec is None:
        return float(appearance.hist_similarity(sig, selfie_sig))
    return float(W_HIST * appearance.hist_similarity(sig, selfie_sig) + W_SPEC * spec_score(sig, spec))


# --- Claude ------------------------------------------------------------------------------
def _jpeg_b64(img: np.ndarray) -> str:
    """JPEG q85 con el lado mayor <= 1568 px (límite de la API: 5 MB por imagen)."""
    side = max(img.shape[:2])
    if side > MAX_IMAGE_SIDE:
        f = MAX_IMAGE_SIDE / side
        img = cv2.resize(img, (max(int(img.shape[1] * f), 1), max(int(img.shape[0] * f), 1)), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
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


def _ask_claude(client, selfie: np.ndarray | None, grid: np.ndarray, candidate_ids: list[int], spec: AvatarSpec | None) -> dict | None:
    """Devuelve {track_id, confidence, reason} o None si hay rechazo / respuesta inválida."""
    ids = ", ".join(f"#{i}" for i in candidate_ids)
    described = f" ({spec.signature}; camiseta {spec.top.primary}, short {spec.bottom.color})" if spec else ""
    content: list[dict] = []
    if selfie is not None:
        content += [
            {"type": "text", "text": f"Foto de check-in del jugador{described}. Candidatos: {ids}"},
            {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _jpeg_b64(selfie)}},
        ]
    else:
        content.append({"type": "text", "text": f"No hay foto de check-in; descripción del jugador{described}. Candidatos: {ids}"})
    content += [
        {"type": "text", "text": "Cuadrícula de candidatos:"},
        {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": _jpeg_b64(grid)}},
    ]
    try:
        response = client.beta.messages.create(
            model=MODEL,
            max_tokens=1000,
            betas=[BETA],
            fallbacks="default",
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": claude_schema(CLAUDE_SCHEMA)}},
            system=SYSTEM_PROMPT,
            messages=[{"role": "user", "content": content}],
        )
        if response.stop_reason == "refusal":
            return None
        text = next(b.text for b in response.content if b.type == "text")
        data = json.loads(text)
        if int(data["track_id"]) not in candidate_ids or float(data["confidence"]) < CLAUDE_MIN_CONFIDENCE:
            return None
        return {"track_id": int(data["track_id"]), "confidence": float(data["confidence"]), "reason": str(data["reason"])}
    except (anthropic.APIError, ValueError, KeyError, TypeError, StopIteration) as e:  # se queda el ganador determinista
        log.warning("verificación con Claude falló: %s: %s", type(e).__name__, e)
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


def reason_for(spec: AvatarSpec | None) -> str:
    if spec is None:
        return "Te encontramos por tu foto de check-in"
    noun = _TOP_NOUN.get(spec.top.type, "playera")
    color = color_name_es(spec.top.primary)
    text = f"Te encontramos por la {noun} {color}"
    return text + (f" #{spec.top.number}" if spec.top.number else "")


# --- principal -----------------------------------------------------------------------------
def _overlaps(a: Span, b: Span) -> bool:
    return a.start <= b.end and b.start <= a.end


def _plausible(frm: Span, to: Span, tracks: Tracks) -> bool:
    """¿Se puede ir de la última posición de `frm` a la primera de `to` en el hueco temporal que hay?"""
    dt = max(to.start - frm.end, 0.0)
    a, b = frm.last_bbox, to.first_bbox
    ax, ay = (a[0] + a[2] / 2) * tracks.width, (a[1] + a[3]) * tracks.height  # pies (centro-abajo)
    bx, by = (b[0] + b[2] / 2) * tracks.width, (b[1] + b[3]) * tracks.height
    height_px = max((a[3] + b[3]) / 2 * tracks.height, 1.0)
    metres = float(np.hypot(bx - ax, by - ay)) / height_px * PLAYER_HEIGHT_M
    return metres <= MAX_SPEED_MS * dt + POSITION_SLACK_M


def relink(target: int, sigs, spans, tracks: Tracks, spec: AvatarSpec | None) -> list[int]:
    """Liga tracks que son el mismo jugador: sin solape temporal con los ya ligados, trayectoria físicamente
    plausible, misma camiseta (histograma + ΔE del torso) y un `spec_score` parecido al del ganador.

    Cubre los que reaparecen tras una oclusión y, por simetría, los anteriores si ganó un track tardío.
    """
    linked = [target]
    base = sigs[target]
    base_spec = spec_score(base, spec) if spec else 0.0
    for tid in sorted((t for t in spans if t != target and t in sigs), key=lambda t: spans[t].start):
        c, sp = sigs[tid], spans[tid]
        if any(_overlaps(sp, spans[l]) for l in linked):
            continue
        before = [spans[l] for l in linked if spans[l].end < sp.start]
        after = [spans[l] for l in linked if spans[l].start > sp.end]
        nearest = ([max(before, key=lambda s: s.end)] if before else []) + ([min(after, key=lambda s: s.start)] if after else [])
        if not all(_plausible(a, sp, tracks) if a.end < sp.start else _plausible(sp, a, tracks) for a in nearest):
            continue
        if appearance.hist_similarity(c, base) < REID_THRESHOLD:
            continue
        if c.dominant_torso and base.dominant_torso and \
                appearance.delta_e(c.dominant_torso[0][0], base.dominant_torso[0][0]) > REID_TORSO_DELTA_E:
            continue
        if spec and abs(spec_score(c, spec) - base_spec) > REID_SPEC_TOLERANCE:
            continue
        linked.append(tid)
    return sorted(linked, key=lambda t: spans[t].start)


def identify_player(
    video_path,
    tracks: Tracks,
    selfie_bgr: np.ndarray | None,
    avatar_spec: AvatarSpec | None,
    client: Any = None,
    samples_per_track: int = 8,
    selfie_keypoints: np.ndarray | None = None,
) -> IdentifyResult:
    """`selfie_keypoints` (17,3 normalizados a la selfie) es opcional: cargar un modelo de pose solo para
    la selfie no vale el coste, así que sin él se usan proporciones del bbox (foto de cuerpo completo)."""
    if selfie_bgr is None and avatar_spec is None:
        return IdentifyResult([], [], False, NOT_CONFIRMED_ES)
    reason = reason_for(avatar_spec)
    sigs, crops, spans = _collect(video_path, tracks, samples_per_track)
    if not sigs:
        return IdentifyResult([], [], False, NOT_CONFIRMED_ES)
    selfie_sig = appearance.signature(selfie_bgr, selfie_keypoints) if selfie_bgr is not None else None
    ranking = sorted((RankEntry(t, score_track(s, selfie_sig, avatar_spec)) for t, s in sigs.items()),
                     key=lambda r: (-r.score, r.track_id))
    winner, used_claude, extra = ranking[0].track_id, False, {}

    # el 2º "real" es el mejor track que no es la misma persona reaparecida
    same = set(relink(winner, sigs, spans, tracks, avatar_spec))
    rivals = [r for r in ranking if r.track_id not in same]
    if rivals and ranking[0].score - rivals[0].score < MARGIN_THRESHOLD:
        if client is None and get_settings().anthropic_api_key:
            client = _default_client()
        if client is not None:
            top = [ranking[0].track_id] + [r.track_id for r in rivals[: TOP_CANDIDATES - 1]]
            answer = _ask_claude(client, selfie_bgr, build_grid([(t, crops[t]) for t in top]), top, avatar_spec)
            if answer:
                winner, used_claude = answer["track_id"], True
                extra = {"claude_reason": answer["reason"], "claude_confidence": answer["confidence"]}

    confidence = extra["claude_confidence"] if used_claude else next(r.score for r in ranking if r.track_id == winner)
    confidence = float(min(max(confidence, 0.0), 1.0))
    if confidence < MATCH_MIN:  # no adivinar: ningún frame se asigna a nadie
        return IdentifyResult([], ranking, used_claude, NOT_CONFIRMED_ES, extra, False, confidence, None)
    return IdentifyResult(
        target_track_ids=relink(winner, sigs, spans, tracks, avatar_spec),
        ranking=ranking,
        used_claude=used_claude,
        reason_es=reason,
        extra=extra,
        confirmed=True,
        confidence=confidence,
        player_track_id=winner,
    )


def stage(ctx) -> None:
    """Etapa `identify` del pipeline (CS-011): ver contrato en `usports/pipeline.py`."""
    tracks = Tracks.model_validate(ctx.artifacts["tracks"])
    selfie_path = ctx.paths.get("selfie")
    selfie = cv2.imread(str(selfie_path)) if selfie_path else None
    raw_spec = (ctx.player or {}).get("avatar_spec")
    try:
        spec = AvatarSpec.model_validate(raw_spec) if raw_spec else None
    except ValidationError as e:
        log.warning("avatar_spec inválido, se ignora: %s", e)
        spec = None
    if selfie is None and spec is None:
        tracks.target_track_ids = []
        ctx.artifacts.update(
            tracks=tracks.to_json(), player_track_id=None, target_track_ids=[], identify_reason=NOT_CONFIRMED_ES,
            match={"confirmed": False, "confidence": 0.0, "reason": NOT_CONFIRMED_ES},
        )
        return
    ctx.report(0.1)
    res = identify_player(ctx.paths["video"], tracks, selfie, spec)
    tracks.target_track_ids = res.target_track_ids
    ctx.artifacts["tracks"] = tracks.to_json()
    ctx.artifacts["player_track_id"] = res.player_track_id
    ctx.artifacts["target_track_ids"] = res.target_track_ids
    ctx.artifacts["identify_reason"] = res.reason_es
    ctx.artifacts["match"] = {"confirmed": res.confirmed, "confidence": round(res.confidence, 3), "reason": res.reason_es}
    ctx.report(1.0)
