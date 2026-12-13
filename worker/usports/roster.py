"""CS-022: roster de una cancha. Registrados con check-in se emparejan por apariencia (CS-008); el resto, invitados."""

from __future__ import annotations

import logging

import numpy as np
from scipy.optimize import linear_sum_assignment

from . import appearance, guest_avatar
from .contracts import AvatarSpec, Tracks
from .identify import _crop, score_track

log = logging.getLogger(__name__)

SAMPLES_PER_TRACK = 8
MIN_MATCH_SCORE = 0.5
T_TOLERANCE = 1e-3


def _frame_for(frames, t: float):
    img = frames.get(t)
    if img is not None:
        return img
    key = min(frames, key=lambda k: abs(k - t), default=None)
    return frames[key] if key is not None and abs(key - t) <= T_TOLERANCE else None


def _track_crops(tracks: Tracks, frames, per_track: int = SAMPLES_PER_TRACK):
    """({tid: [(recorte, keypoints)]}, {tid: primer t}) muestreando `per_track` apariciones repartidas."""
    seen: dict[int, list] = {}
    first: dict[int, float] = {}
    for fr in tracks.frames:
        for p in fr.players:
            seen.setdefault(p.track_id, []).append((fr.t, p))
            first.setdefault(p.track_id, fr.t)
    crops: dict[int, list] = {}
    for tid, items in seen.items():
        pick = np.unique(np.linspace(0, len(items) - 1, min(per_track, len(items))).round().astype(int))
        for i in pick:
            t, p = items[int(i)]
            frame = _frame_for(frames, t)
            c = _crop(frame, p.bbox, p.keypoints) if frame is not None else None
            if c is not None:
                crops.setdefault(tid, []).append(c)
    return crops, first


def _eligible(player: dict) -> bool:
    return bool(player.get("checked_in")) and bool(player.get("session_active", True)) and bool(player.get("avatar_spec"))


def _match(sigs: dict[int, appearance.Signature], players: list[dict]) -> dict[int, dict]:
    """Asignación óptima jugador↔track (cada uno a lo más una vez) con umbral mínimo de puntaje."""
    tids = sorted(sigs)
    if not tids or not players:
        for tid in tids:  # sin check-ins elegibles leídos
            log.info("match track=%s puntajes=- mejor=- paso=no asignado=-", tid)
        return {}
    score = np.zeros((len(players), len(tids)))
    for i, pl in enumerate(players):
        spec = AvatarSpec.model_validate(pl["avatar_spec"])
        selfie = pl.get("selfie")
        selfie_sig = appearance.signature(selfie) if selfie is not None else None
        for j, tid in enumerate(tids):
            score[i, j] = score_track(sigs[tid], selfie_sig, spec)
    rows, cols = linear_sum_assignment(-score)
    matched = {tids[j]: players[i] for i, j in zip(rows, cols) if score[i, j] >= MIN_MATCH_SCORE}
    for j, tid in enumerate(tids):
        scores = ",".join(f"{pl.get('player_code')}:{score[i, j]:.3f}" for i, pl in enumerate(players))
        best = float(score[:, j].max())
        log.info(
            "match track=%s puntajes=%s mejor=%.3f paso=%s asignado=%s",
            tid, scores, best, "si" if best >= MIN_MATCH_SCORE else "no", matched.get(tid, {}).get("player_code") or "-",
        )
    return matched


def build(tracks: Tracks, checked_in_players: list[dict], frames) -> list[dict]:
    """-> players[] con la forma de `ScenePlayer` (uno por track), ordenados por track_id.

    `frames`: {t: imagen BGR} con los mismos `t` de `tracks.frames`. Los invitados salen como «Jugador N»
    (N por orden de aparición), nunca con el id crudo del track.
    """
    crops, first = _track_crops(tracks, frames)
    sigs = {tid: appearance.merge([appearance.signature(*c) for c in cs]) for tid, cs in crops.items()}
    matched = _match(sigs, [p for p in checked_in_players if _eligible(p)])
    out: list[dict] = []
    guests: list[tuple[int, AvatarSpec, float]] = []
    for tid in sorted(first, key=lambda t: (first[t], t)):
        if tid in matched:
            pl = matched[tid]
            spec = AvatarSpec.model_validate(pl["avatar_spec"])
            out.append(
                {
                    "track_id": tid,
                    "player_code": pl.get("player_code"),
                    "display_name": pl.get("display_name") or pl.get("name"),
                    "is_registered": True,
                    "avatar_spec": spec.to_json(),
                    "color_confidence": 1.0,
                }
            )
        elif crops.get(tid):
            spec, conf = guest_avatar.spec_from_crops(crops[tid])
            guests.append((tid, spec, conf))
        else:
            spec = guest_avatar.default_spec()
            guests.append((tid, spec, 0.0))
    specs = guest_avatar.separate_colors([g[1] for g in guests])
    for n, ((tid, _, conf), spec) in enumerate(zip(guests, specs), start=1):
        out.append(
            {
                "track_id": tid,
                "player_code": None,
                "display_name": f"Jugador {n}",
                "is_registered": False,
                "avatar_spec": spec.to_json(),
                "color_confidence": conf,
            }
        )
    return sorted(out, key=lambda p: p["track_id"])
