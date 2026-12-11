"""Motor de métricas del jugador objetivo a partir de tracks (CS-009).

Pipeline: muestras del target -> homografía a metros -> rechazo de saltos imposibles (> 10 m/s)
-> remuestreo uniforme por segmento -> Savitzky-Golay (posición y velocidad) -> métricas.
Coordenadas de cancha: ver `court.py` (x a lo ancho, y desde la línea de fondo).
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from scipy.ndimage import median_filter
from scipy.signal import savgol_filter

from . import court as court_mod
from .contracts import CourtCalibration, SessionMetrics, Tracks

MAX_SPEED_MS = 10.0
SPRINT_KMH = 18.0
SPRINT_MIN_S = 1.0
MAX_GAP_S = 1.0  # huecos mayores parten el track en segmentos
LEAVE_COURT_S = 8.0
DEFAULT_HEIGHT_M = 1.80
JUMP_MIN_CM = 12.0
JUMP_MAX_CM = 120.0
ANKLE_CONF = 0.5
HIP_CONF = 0.3

METHOD_NOTES = (
    "Estimado por visión a {fps:g} fps con {calib}; la distancia y la velocidad tienen un error aproximado de 10 %. "
    "Posición = punto medio de los tobillos (o base del bbox), suavizada con Savitzky-Golay; se descartan saltos > 10 m/s. "
    "Sprint = más de 18 km/h durante al menos 1 s. El salto se mide por el ascenso de la cadera junto con los tobillos, "
    "escalado con la estatura en píxeles ({height:.2f} m {height_src}); es solo orientativo. "
    "Los tiros son una heurística: balón junto a las muñecas que luego sube por encima de la cabeza y se separa de las manos; "
    "no verifica el aro ni si entró. Heatmap: {heat_note}"
)


@dataclass
class _Sample:
    t: float
    u: float  # posición en imagen (normalizada), ankle-mid o base del bbox
    v: float
    bbox: list
    hip_y: float | None
    ankle_y: float | None
    wrists: list  # [(u, v)] muñecas confiables
    x: float = 0.0
    y: float = 0.0


@dataclass
class Timeline:
    """Serie del target a resolución del video (uniforme por segmento). Consumida por highlights/overlay."""

    t: np.ndarray
    x_m: np.ndarray
    y_m: np.ndarray
    speed_kmh: np.ndarray
    hip_y: np.ndarray  # y normalizada de la cadera (nan si no hay pose)
    jump_cm: np.ndarray  # ascenso de cadera sobre su línea base (0 si no hay salto)
    height_px: np.ndarray  # alto del bbox normalizado (estatura en píxeles)
    in_court: np.ndarray
    court: court_mod.Court
    fps: float
    duration_s: float
    estimated_calibration: bool
    player_height_m: float = DEFAULT_HEIGHT_M
    samples: list = field(default_factory=list, repr=False)

    @property
    def dt(self) -> float:
        return 1.0 / self.fps

    def per_second(self) -> dict[str, np.ndarray]:
        """Resumen a 1 Hz: t entero, x_m/y_m/speed_kmh promedio, jump_cm máximo (nan donde no hay muestras)."""
        n = int(np.ceil(self.duration_s))
        out = {k: np.full(n, np.nan) for k in ("x_m", "y_m", "speed_kmh", "jump_cm")}
        sec = np.floor(self.t).astype(int)
        for s in range(n):
            m = sec == s
            if m.any():
                out["x_m"][s] = self.x_m[m].mean()
                out["y_m"][s] = self.y_m[m].mean()
                out["speed_kmh"][s] = self.speed_kmh[m].mean()
                out["jump_cm"][s] = self.jump_cm[m].max()
        out["t"] = np.arange(n, dtype=float)
        return out


def _odd(n: int, lo: int = 5) -> int:
    n = max(int(n), lo)
    return n if n % 2 else n + 1


def _extract(tracks: Tracks, target_ids) -> list[_Sample]:
    ids = set(target_ids)
    out: list[_Sample] = []
    for fr in tracks.frames:
        cands = [p for p in fr.players if p.track_id in ids]
        if not cands:
            continue
        p = max(cands, key=lambda q: q.conf)
        bx, by, bw, bh = p.bbox
        u, v, hip_y, ankle_y, wrists = bx + bw / 2, by + bh, None, None, []
        kp = p.keypoints
        if kp:
            a = [kp[15], kp[16]]
            if all(k[2] >= ANKLE_CONF for k in a):
                u, v = (a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2
                ankle_y = v
            h = [kp[11], kp[12]]
            if all(k[2] >= HIP_CONF for k in h):
                hip_y = (h[0][1] + h[1][1]) / 2
            wrists = [(k[0], k[1]) for k in (kp[9], kp[10]) if k[2] >= HIP_CONF]
        out.append(_Sample(fr.t, u, v, list(p.bbox), hip_y, ankle_y, wrists))
    return out


def _reject_outliers(samples: list[_Sample], max_ms: float = MAX_SPEED_MS) -> list[_Sample]:
    kept: list[_Sample] = []
    rejected = 0
    for s in samples:
        if not kept:
            kept.append(s)
            continue
        last = kept[-1]
        dt = max(s.t - last.t, 1e-6)
        d = float(np.hypot(s.x - last.x, s.y - last.y))
        if d / dt > max_ms and rejected < 5:
            rejected += 1
            continue
        rejected = 0  # tras 5 rechazos seguidos se re-ancla (el outlier era el ancla)
        kept.append(s)
    return kept


def _interp(t_new, t, vals):
    vals = np.asarray(vals, dtype=float)
    ok = ~np.isnan(vals)
    if ok.sum() == 0:
        return np.full(len(t_new), np.nan)
    return np.interp(t_new, t[ok], vals[ok])


def target_timeline(
    tracks: Tracks,
    target_ids,
    calibration: CourtCalibration | None,
    player_height_hint: float | None = None,
) -> Timeline:
    """Serie suavizada del target: t, x_m, y_m, speed_kmh, hip_y, jump_cm (+ per_second())."""
    fps = float(tracks.fps)
    dt = 1.0 / fps
    hom = court_mod.homography(calibration)
    ct = hom.court
    height_m = float(player_height_hint) if player_height_hint else DEFAULT_HEIGHT_M
    duration = (max((f.t for f in tracks.frames), default=0.0) + dt) if tracks.frames else 0.0

    samples = _extract(tracks, target_ids)
    if samples:
        xy = hom.to_court([(s.u, s.v) for s in samples])
        for s, (x, y) in zip(samples, xy):
            s.x, s.y = float(x), float(y)
    samples = _reject_outliers(samples)

    segs: list[list[_Sample]] = []
    for s in samples:
        if segs and s.t - segs[-1][-1].t <= MAX_GAP_S:
            segs[-1].append(s)
        else:
            segs.append([s])

    cols = {k: [] for k in ("t", "x", "y", "spd", "hip", "jump", "h")}
    for seg in segs:
        t0, t1 = seg[0].t, seg[-1].t
        n = int(round((t1 - t0) / dt)) + 1
        tg = t0 + np.arange(n) * dt
        ts = np.array([s.t for s in seg])
        x = _interp(tg, ts, [s.x for s in seg])
        y = _interp(tg, ts, [s.y for s in seg])
        hip = _interp(tg, ts, [np.nan if s.hip_y is None else s.hip_y for s in seg])
        ank = _interp(tg, ts, [np.nan if s.ankle_y is None else s.ankle_y for s in seg])
        hgt = float(np.median([s.bbox[3] for s in seg]))
        if n >= 5:
            win = min(_odd(round(0.7 * fps)), n if n % 2 else n - 1)
            if win >= 5:
                xs = savgol_filter(x, win, 2, mode="interp")
                ys = savgol_filter(y, win, 2, mode="interp")
                vx = savgol_filter(x, win, 2, deriv=1, delta=dt, mode="interp")
                vy = savgol_filter(y, win, 2, deriv=1, delta=dt, mode="interp")
            else:
                xs, ys = x, y
                vx, vy = np.gradient(x, dt), np.gradient(y, dt)
        elif n >= 2:
            xs, ys = x, y
            vx, vy = np.gradient(x, dt), np.gradient(y, dt)
        else:
            xs, ys, vx, vy = x, y, np.zeros(1), np.zeros(1)
        spd = np.minimum(np.hypot(vx, vy), MAX_SPEED_MS) * 3.6

        jump = np.zeros(n)
        if not np.isnan(hip).all() and not np.isnan(ank).all() and hgt > 0:
            size = _odd(round(2.0 * fps), 3)
            hb = median_filter(np.nan_to_num(hip, nan=np.nanmedian(hip)), size=size, mode="nearest")
            ab = median_filter(np.nan_to_num(ank, nan=np.nanmedian(ank)), size=size, mode="nearest")
            lift_h = (hb - np.nan_to_num(hip, nan=np.nanmedian(hip))) / hgt
            lift_a = (ab - np.nan_to_num(ank, nan=np.nanmedian(ank))) / hgt
            # cadera sube Y los tobillos también (descarta pararse de una sentadilla)
            valid = (lift_h > 0) & (lift_a >= 0.4 * lift_h)
            jump = np.where(valid, np.minimum(lift_h * height_m * 100.0, JUMP_MAX_CM), 0.0)

        cols["t"].append(tg)
        cols["x"].append(xs)
        cols["y"].append(ys)
        cols["spd"].append(spd)
        cols["hip"].append(hip)
        cols["jump"].append(jump)
        cols["h"].append(np.full(n, hgt))

    def cat(k):
        return np.concatenate(cols[k]) if cols[k] else np.zeros(0)

    x_m, y_m = cat("x"), cat("y")
    return Timeline(
        t=cat("t"),
        x_m=x_m,
        y_m=y_m,
        speed_kmh=cat("spd"),
        hip_y=cat("hip"),
        jump_cm=cat("jump"),
        height_px=cat("h"),
        in_court=np.asarray(ct.inside(x_m, y_m), dtype=bool) if len(x_m) else np.zeros(0, dtype=bool),
        court=ct,
        fps=fps,
        duration_s=duration,
        estimated_calibration=hom.estimated,
        player_height_m=height_m,
        samples=samples,
    )


def detect_session_end(timeline: Timeline, leave_s: float = LEAVE_COURT_S) -> float | None:
    """Instante (`ended_at`, s) del último momento en cancha si el target sale del polígono > leave_s
    (o deja de detectarse > leave_s); None si la sesión dura hasta el fin del video."""
    t, ins = timeline.t, timeline.in_court
    if len(t) == 0:
        return 0.0
    last_in = None  # último instante dentro
    out_since = None
    prev_t = None
    for ti, ok in zip(t, ins):
        if prev_t is not None and ti - prev_t > leave_s and last_in is not None:
            return float(last_in)  # hueco de detección largo
        if ok:
            last_in, out_since = ti, None
        else:
            if out_since is None:
                out_since = ti
            if last_in is not None and ti - out_since > leave_s:
                return float(last_in)
        prev_t = ti
    if timeline.duration_s - t[-1] > leave_s:
        return float(last_in if last_in is not None else t[-1])
    return None


def _runs(mask: np.ndarray):
    """(inicio, fin_exclusivo) de rachas True consecutivas."""
    out, start = [], None
    for i, m in enumerate(mask):
        if m and start is None:
            start = i
        elif not m and start is not None:
            out.append((start, i))
            start = None
    if start is not None:
        out.append((start, len(mask)))
    return out


def detect_shots(tracks: Tracks, target_ids, min_gap_s: float = 2.0) -> list[float]:
    """Heurística de tiros: balón a < 0.35 alturas de una muñeca (posesión) y, en los siguientes 1.5 s,
    sube por encima de la cabeza (y < tope del bbox) y se aleja de las manos. Devuelve los instantes de suelta."""
    samples = _extract(tracks, target_ids)
    if not samples or not tracks.ball:
        return []
    st = np.array([s.t for s in samples])
    ball = [(b.t, b.bbox[0] + b.bbox[2] / 2, b.bbox[1] + b.bbox[3] / 2) for b in tracks.ball]
    shots: list[float] = []
    for i, (bt, bu, bv) in enumerate(ball):
        j = int(np.argmin(np.abs(st - bt)))
        s = samples[j]
        if abs(st[j] - bt) > 0.25 or not s.wrists:
            continue
        h = s.bbox[3]
        if min(np.hypot(bu - w[0], bv - w[1]) for w in s.wrists) > 0.35 * h:
            continue
        top = s.bbox[1]
        for bt2, bu2, bv2 in ball[i + 1 :]:
            if bt2 - bt > 1.5:
                break
            k = int(np.argmin(np.abs(st - bt2)))
            s2 = samples[k]
            above_head = bv2 < s2.bbox[1] - 0.2 * h and bv2 < bv - 0.5 * h
            away = np.hypot(bu2 - s2.u, bv2 - s2.v) > 1.0 * h
            if above_head and away:
                if not shots or bt - shots[-1] >= min_gap_s:
                    shots.append(float(bt))
                break
    return shots


def compute_metrics(
    tracks: Tracks,
    target_ids,
    calibration: CourtCalibration | None,
    player_height_hint: float | None = None,
) -> SessionMetrics:
    tl = target_timeline(tracks, target_ids, calibration, player_height_hint)
    dt = tl.dt
    ended = detect_session_end(tl)
    mask = tl.in_court.copy()
    if ended is not None:
        mask &= tl.t <= ended + 1e-9
    on_court_s = float(mask.sum() * dt)

    speed_ms = tl.speed_kmh / 3.6
    distance = float((speed_ms[mask]).sum() * dt)
    top = float(tl.speed_kmh[mask].max()) if mask.any() else 0.0
    avg = distance / on_court_s * 3.6 if on_court_s > 0 else 0.0

    sprints = 0
    for a, b in _runs(mask & (tl.speed_kmh > SPRINT_KMH)):
        if (b - a) * dt >= SPRINT_MIN_S - 1e-6:
            sprints += 1

    jumps, max_jump = 0, 0.0
    for a, b in _runs(mask & (tl.jump_cm > JUMP_MIN_CM)):
        if (b - a) * dt <= 1.5:
            jumps += 1
            max_jump = max(max_jump, float(tl.jump_cm[a:b].max()))

    shots = detect_shots(tracks, target_ids)
    if ended is not None:
        shots = [s for s in shots if s <= ended]

    # Intensidad a 1 Hz (velocidad media de cada segundo; 0 sin muestras)
    n_sec = int(np.ceil(tl.duration_s))
    sec = np.floor(tl.t).astype(int)
    intensity = []
    for s in range(n_sec):
        m = (sec == s) & mask
        intensity.append({"t": s, "speed_kmh": round(float(tl.speed_kmh[m].mean()), 2) if m.any() else 0.0})

    grid = court_mod.heatmap_seconds(tl.x_m[mask], tl.y_m[mask], tl.court, dt)
    heat = grid / grid.max() if grid.max() > 0 else grid
    zone_idx = tl.court.zone(tl.x_m[mask], tl.y_m[mask])
    counts = np.array([(zone_idx == k).sum() for k in range(3)], dtype=float)
    if counts.sum() > 0:
        zf = np.round(counts / counts.sum(), 4)
        zf[int(np.argmax(zf))] += 1.0 - zf.sum()
        zf = np.clip(zf, 0, 1)
    else:
        zf = np.zeros(3)

    heat_note = (
        "rejilla 14 x 8 (columnas a lo ancho de 15 m, filas desde la línea de fondo sobre media cancha de 14 m"
        + ("; cancha completa plegada al aro más cercano" if tl.court.is_full else "")
        + "); máximo = 1."
    )
    if on_court_s == 0:
        heat_note += " Sin tiempo en cancha: zonas en cero."
    notes = METHOD_NOTES.format(
        fps=tracks.fps,
        calib=(
            "calibración estimada por perspectiva (sin calibrar la cancha)"
            if tl.estimated_calibration
            else "calibración de 4 esquinas"
        ),
        height=tl.player_height_m,
        height_src="declarada" if player_height_hint else "supuesta",
        heat_note=heat_note,
    )
    return SessionMetrics.model_validate(
        {
            "duration_s": round(tl.duration_s, 2),
            "on_court_s": round(on_court_s, 2),
            "distance_m": round(distance, 2),
            "top_speed_kmh": round(top, 2),
            "avg_speed_kmh": round(avg, 2),
            "sprints": sprints,
            "jumps": jumps,
            "max_jump_cm": round(max_jump, 1),
            "shots_estimated": len(shots),
            "intensity_series": intensity,
            "heatmap": {"cols": 14, "rows": 8, "values": [round(float(v), 4) for v in heat.ravel()]},
            "zones": {"paint": float(zf[0]), "midrange": float(zf[1]), "three": float(zf[2])},
            "estimated": True,
            "method_notes": notes,
        }
    )
