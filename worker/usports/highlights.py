"""CS-010: mejores momentos de la sesión y etapa `stage(ctx)` que genera clips + reel 9:16.

`select_moments` elige hasta 3 momentos sin solaparse (sprint más rápido, salto más alto, un tiro o "hustle" por
intensidad sostenida), de 4 a 7 s cada uno con margen previo, recortados al video. Devuelve los momentos en orden
cronológico. Solo lee atributos de `metrics` y `timeline` (ver `usports.metrics`), por lo que es fácil de probar.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np

log = logging.getLogger(__name__)

MIN_LEN_S = 4.0
MAX_LEN_S = 7.0
PRE_ROLL_S = 2.5
POST_ROLL_S = 2.0
HUSTLE_WIN_S = 6.0
MIN_SPRINT_KMH = 12.0  # por debajo de esto el "pico" no merece el nombre de sprint
MIN_JUMP_CM = 12.0
MAX_MOMENTS = 3

LABELS = {
    "sprint": "SPRINT MÁS RÁPIDO",
    "jump": "SALTO MÁS ALTO",
    "shot": "TIRO AL ARO",
    "hustle": "MODO HUSTLE",
}


@dataclass(frozen=True)
class Moment:
    kind: str  # sprint | jump | shot | hustle
    start_s: float
    end_s: float
    peak_s: float
    score: float  # 0..1
    caption: str  # español, <= 90 caracteres
    stat_value: str = ""  # "31.4"
    stat_unit: str = ""  # "km/h"
    stat_label: str = ""  # "SPRINT MÁS RÁPIDO"

    @property
    def duration_s(self) -> float:
        return self.end_s - self.start_s


def _window(peak: float, duration: float, pre: float = PRE_ROLL_S, post: float = POST_ROLL_S) -> tuple[float, float]:
    """Ventana [start, end] alrededor del pico, de 4 a 7 s, dentro de [0, duration]."""
    length = min(max(pre + post, MIN_LEN_S), MAX_LEN_S, duration)
    start, end = peak - pre, peak + post
    if end - start < length:
        end = start + length
    if start < 0:
        start, end = 0.0, min(duration, max(end - start, length))
    if end > duration:
        end = duration
        start = max(0.0, end - max(end - start, length))
    return round(float(start), 3), round(float(end), 3)


def _overlaps(a: tuple[float, float], b: tuple[float, float]) -> bool:
    return a[0] < b[1] - 1e-9 and b[0] < a[1] - 1e-9


def _intensity(metrics: Any, timeline: Any) -> tuple[np.ndarray, np.ndarray]:
    """(t, speed) a 1 Hz: `intensity_series` si existe, si no la velocidad del timeline."""
    series = getattr(metrics, "intensity_series", None)
    if series:
        return (
            np.array([float(p.t) for p in series]) + 0.5,
            np.array([float(p.speed_kmh) for p in series]),
        )
    t = np.asarray(timeline.t, dtype=float)
    return t, np.asarray(timeline.speed_kmh, dtype=float)


def _peaks(values: np.ndarray, t: np.ndarray, min_val: float, k: int, sep: float = 3.0) -> list[tuple[float, float]]:
    """Hasta k picos (tiempo, valor) por encima de min_val separados al menos `sep` s."""
    order = np.argsort(-values)
    out: list[tuple[float, float]] = []
    for i in order:
        if not np.isfinite(values[i]) or values[i] < min_val:
            break
        if all(abs(t[i] - p[0]) >= sep for p in out):
            out.append((float(t[i]), float(values[i])))
            if len(out) >= k:
                break
    return out


def _candidates(metrics: Any, timeline: Any, shots, duration: float) -> list[Moment]:
    t = np.asarray(timeline.t, dtype=float)
    ok = np.asarray(timeline.in_court, dtype=bool) if getattr(timeline, "in_court", None) is not None else np.ones_like(t, bool)
    cands: list[Moment] = []

    speed = np.where(ok, np.asarray(timeline.speed_kmh, dtype=float), 0.0)
    for peak_t, peak_v in _peaks(speed, t, MIN_SPRINT_KMH, 3):
        s, e = _window(peak_t, duration)
        cands.append(Moment("sprint", s, e, peak_t, float(np.clip(peak_v / 30.0, 0, 1)),
                            f"Sprint a {peak_v:.1f} km/h", f"{peak_v:.1f}", "km/h", LABELS["sprint"]))

    jump = np.where(ok, np.nan_to_num(np.asarray(timeline.jump_cm, dtype=float)), 0.0)
    for peak_t, peak_v in _peaks(jump, t, MIN_JUMP_CM, 3):
        s, e = _window(peak_t, duration)
        cands.append(Moment("jump", s, e, peak_t, float(np.clip(peak_v / 80.0, 0, 1)),
                            f"Salto de {peak_v:.0f} cm", f"{peak_v:.0f}", "cm", LABELS["jump"]))

    for st in shots or []:
        s, e = _window(float(st), duration, pre=3.0, post=2.0)
        cands.append(Moment("shot", s, e, float(st), 0.7, "Tiro al aro", "TIRO", "", LABELS["shot"]))

    # hustle: ventana de HUSTLE_WIN_S con mayor velocidad media sostenida (a 1 Hz)
    it, iv = _intensity(metrics, timeline)
    n = int(HUSTLE_WIN_S)
    if len(iv) >= n:
        csum = np.convolve(iv, np.ones(n) / n, mode="valid")
        order = np.argsort(-csum)
        taken: list[float] = []
        for i in order:
            c = float(it[i] - 0.5 + n / 2)
            if csum[i] < 5.0 or any(abs(c - x) < HUSTLE_WIN_S for x in taken):
                continue
            taken.append(c)
            s, e = _window(c, duration, pre=HUSTLE_WIN_S / 2, post=HUSTLE_WIN_S / 2)
            cands.append(Moment("hustle", s, e, c, float(np.clip(csum[i] / 15.0, 0, 1)) * 0.8,
                                f"Intensidad máxima: {csum[i]:.1f} km/h sostenidos", f"{csum[i]:.1f}", "km/h",
                                LABELS["hustle"]))
            if len(taken) >= 2:
                break
    return cands


def select_moments(
    metrics: Any,
    timeline: Any,
    shots: list[float] | None = None,
    *,
    video_duration: float | None = None,
    max_moments: int = MAX_MOMENTS,
) -> list[Moment]:
    """Top `max_moments` momentos sin solaparse, en orden cronológico. Un momento por tipo primero (variedad),
    luego se rellena con los siguientes mejores. Videos < 4 s devuelven un solo momento con todo el video."""
    duration = float(video_duration if video_duration is not None else timeline.duration_s)
    if duration <= 0:
        return []
    if duration < MIN_LEN_S:
        t = np.asarray(timeline.t, dtype=float)
        sp = np.asarray(timeline.speed_kmh, dtype=float)
        peak = float(t[int(np.argmax(sp))]) if len(t) else duration / 2
        return [Moment("hustle", 0.0, duration, peak, 0.3, "Tus mejores segundos en la cancha", "", "", LABELS["hustle"])]

    cands = sorted(_candidates(metrics, timeline, shots, duration), key=lambda m: -m.score)
    chosen: list[Moment] = []

    def try_add(m: Moment) -> None:
        if len(chosen) < max_moments and not any(_overlaps((m.start_s, m.end_s), (c.start_s, c.end_s)) for c in chosen):
            chosen.append(m)

    seen: set[str] = set()
    for m in cands:  # una por tipo
        if m.kind not in seen:
            before = len(chosen)
            try_add(m)
            if len(chosen) > before:
                seen.add(m.kind)
    for m in cands:  # relleno
        if m not in chosen:
            try_add(m)

    if not chosen:  # sin picos claros: la mejor ventana de hustle o el centro
        s, e = _window(duration / 2, duration, pre=3.0, post=3.0)
        chosen.append(Moment("hustle", s, e, duration / 2, 0.3, "Tus mejores segundos en la cancha", "", "", LABELS["hustle"]))
    return sorted(chosen, key=lambda m: m.start_s)


# --- Etapa del pipeline (CS-011) ------------------------------------------------------------------------------
class StageCtx(Protocol):
    artifacts: dict
    paths: dict
    local_files: list
    player: dict


def _rel(path: Path, workdir: Path) -> str:
    try:
        return str(path.relative_to(workdir))
    except ValueError:
        return str(path)


def stage(ctx: StageCtx, *, quality: str = "high") -> None:
    """Lee `tracks`, `metrics`, `player_track_id`, `paths["video"]`; escribe `ctx.artifacts["highlights"]`
    ([{kind, start_s, end_s, caption, score, clip_file}]) y `reel_file`. Rutas relativas al workdir."""
    from . import metrics as metrics_mod
    from . import reel as reel_mod
    from .contracts import SessionMetrics, Tracks

    art = ctx.artifacts
    tracks = art["tracks"]
    if not isinstance(tracks, Tracks):
        tracks = Tracks.model_validate(tracks)
    metrics = art["metrics"]
    if isinstance(metrics, dict):
        metrics = SessionMetrics.model_validate(metrics)
    pid = art.get("player_track_id")
    ids = [pid] if pid is not None else list(tracks.target_track_ids)

    timeline = art.get("timeline") or metrics_mod.target_timeline(tracks, ids, art.get("calibration"))
    shots = art.get("shots")
    if shots is None:
        shots = metrics_mod.detect_shots(tracks, ids)

    video = Path(ctx.paths["video"])
    workdir = Path(getattr(ctx, "workdir", None) or video.parent)
    from .video_io import read_meta

    vdur = min(read_meta(video).duration_s, float(timeline.duration_s)) if timeline.duration_s else read_meta(video).duration_s
    moments = select_moments(metrics, timeline, shots, video_duration=vdur)

    player = getattr(ctx, "player", None) or {}
    avatar = None
    for key in ("avatar_png_local", "avatar_png_path"):
        cand = player.get(key) or ctx.paths.get("avatar")
        if cand and Path(cand).is_file():
            avatar = Path(cand)
            break

    out_dir = workdir / "highlights"
    out_dir.mkdir(parents=True, exist_ok=True)
    result = reel_mod.render_reel(
        video, tracks, moments, out_dir / "reel.mp4",
        avatar_png=avatar, name=player.get("display_name") or "Jugador",
        player_code=player.get("player_code") or "", metrics=metrics, target_ids=ids,
        quality=quality, export_clips=True,
    )
    items = []
    for m, clip in zip(moments, result.clip_files):
        rel = _rel(Path(clip), workdir)
        items.append({"kind": m.kind, "start_s": m.start_s, "end_s": m.end_s, "caption": m.caption,
                      "score": round(m.score, 3), "clip_file": rel})
        ctx.local_files.append(rel)
    art["highlights"] = items
    art["reel_file"] = _rel(Path(result.reel_file), workdir)
    ctx.local_files.append(art["reel_file"])
