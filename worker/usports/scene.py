"""Escena de cancha con TODOS los jugadores confirmados, pose 3D aproximada y balón (CS-021).

A diferencia de `metrics.py` (solo el target), aquí entra todo track con >= 2 s dentro de la cancha. Usa el mismo
motor de CS-009 (homografía de `court.py`, rechazo de saltos > 10 m/s, suavizado gaussiano de 0.3 s, histéresis de
velocidad de 2 km/h, distancia por cuerdas de 1.5 s) y remuestrea a 10 fps.

Ejes: `court.py` usa x a lo ancho (0..15) e y a lo largo (0..14 o 0..28). El contrato `court_scene` usa x a lo
LARGO (0..28) e y a lo ANCHO (0..15): `build_scene` transpone al salir (`x_escena = y_motor`, `y_escena = x_motor`).
`heading_rad` = atan2(dy, dx) en los ejes de la escena (0 = hacia +x, el largo de la cancha).

Lateralidad: el origen (0, 0) es la esquina de la línea de fondo local que queda a la IZQUIERDA de quien mira desde
esa línea de fondo hacia el medio campo (el mismo "izquierda vista desde el aro" de `court.py`). `x` crece alejándose
de la línea de fondo, hacia el otro aro, e `y` crece hacia la DERECHA de ese observador. En three.js (Y arriba, mano
derecha) eso es (X, Z) = (x, y): +Z queda a la derecha de quien mira hacia +X. Un personaje que mira hacia +X se gira
con `rotation.y = -heading_rad` (un ángulo positivo de rotation.y lleva +X hacia -Z, y heading positivo va hacia +y).
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass

import numpy as np
from scipy.ndimage import gaussian_filter1d

from . import ball3d, court as court_mod, metrics, pose_lift
from .contracts import AvatarSpec, CourtCalibration, CourtScene, ScenePlayer, Tracks

log = logging.getLogger("usports.scene")

SCENE_FPS = 10
DT = 1.0 / SCENE_FPS
CONFIRM_S = 2.0  # segundos dentro de la cancha para confirmar un track
KP_MAX_DT_S = 0.1  # un keypoint más viejo que esto no se usa
HEAD_SIGMA = 2.0  # suavizado del rumbo, en cuadros
PLAYER_H_M = metrics.DEFAULT_HEIGHT_M
PI_LIM = 3.141  # los ángulos redondeados a 3 decimales no deben pasar de pi
ANGLE_ND = 3  # decimales de pose y rumbo al serializar (peso de scene.json)
POS_ND = 3
REHOLD_GAP_FRAMES = 5  # un bote: <= 0.5 s sin poseedor entre dos posesiones del mismo track no es otro toque

METHOD_NOTES = (
    "Estimación por visión a 10 fps con {calib}. Ejes en metros: x a lo largo de la cancha (0 a 28) e y a lo ancho "
    "(0 a 15), con el origen en la esquina de la línea de fondo local; z es la altura. La posición sale de los pies "
    "proyectados con la calibración (suavizada, sin saltos mayores a 10 m/s); las velocidades menores a 2 km/h se "
    "toman como quietud. La pose es una aproximación 3D a partir de los keypoints 2D (la profundidad sale del "
    "escorzo de cada hueso). La altura del balón sale de un ajuste parabólico y de su tamaño aparente, y el poseedor "
    "es quien tiene una mano a menos de 0.6 m durante al menos 0.3 s. Los invitados usan colores de ropa inferidos."
)


def default_guest(track_id: int) -> ScenePlayer:
    """Avatar neutro para un track sin identidad (CS-022 lo reemplaza por colores de ropa reales)."""
    return ScenePlayer.model_validate(
        {
            "track_id": track_id,
            "player_code": None,
            "display_name": None,
            "is_registered": False,
            "avatar_spec": {
                "skin_tone": "#b98b6b",
                "hair": {"style": "short", "color": "#3a2e28"},
                "top": {"type": "tshirt", "primary": "#6b7280", "secondary": "#374151"},
                "bottom": {"type": "shorts", "color": "#374151"},
                "shoes": {"primary": "#e5e7eb", "accent": "#6b7280"},
                "accessories": [],
                "build": "athletic",
                "signature": "Invitado",
                "confidence": 0.2,
            },
            "color_confidence": 0.0,
        }
    )


def _as_player(track_id: int, ident) -> ScenePlayer:
    if ident is None:
        return default_guest(track_id)
    if isinstance(ident, ScenePlayer):
        return ident.model_copy(update={"track_id": track_id})
    data = dict(ident)
    data["track_id"] = track_id
    data.setdefault("player_code", None)
    data.setdefault("display_name", None)
    data.setdefault("is_registered", data.get("player_code") is not None)
    data.setdefault("color_confidence", 0.0)
    return ScenePlayer.model_validate(data)


def _r(v: float, nd: int = 4, lim: float | None = None) -> float:
    v = round(float(v), nd)
    if lim is not None:
        v = max(-lim, min(lim, v))
    return v + 0.0  # evita -0.0


def _pitch_cos(hom: court_mod.Homography, x: float, y: float, aspect: float) -> float:
    """Coseno de la elevación de la cámara en (x, y): el círculo de 1 m del piso se ve como una elipse de razón sin(elev)."""
    p = hom.to_image([(x, y), (x + 1.0, y), (x, y + 1.0)])
    jac = np.array([[(p[1][0] - p[0][0]) * aspect, (p[2][0] - p[0][0]) * aspect], [p[1][1] - p[0][1], p[2][1] - p[0][1]]])
    sv = np.linalg.svd(jac, compute_uv=False)
    ratio = float(sv[1] / sv[0]) if sv[0] > 1e-9 else 1.0
    return float(min(max(math.sqrt(max(1.0 - min(ratio, 0.87) ** 2, 0.0)), 0.5), 1.0))


@dataclass
class _Track:
    tid: int
    frames: dict  # k -> índice en los arreglos
    k: np.ndarray  # índices de cuadro (10 fps)
    x: np.ndarray  # coordenadas del motor, suavizadas
    y: np.ndarray
    speed: np.ndarray
    dist: np.ndarray
    heading: np.ndarray
    airborne: np.ndarray
    pose: list
    in_court: np.ndarray
    seg_id: np.ndarray
    bbox_h: float
    hands: dict  # k -> [(u*aspect, v, px_por_m)]


def _kp_lookup(tracks: Tracks, tid: int):
    """t -> (keypoints, bbox) del track, quedándose con la detección de mayor confianza por cuadro."""
    ts, items = [], []
    for fr in tracks.frames:
        c = [p for p in fr.players if p.track_id == tid]
        if c:
            p = max(c, key=lambda q: q.conf)
            ts.append(fr.t)
            items.append((p.keypoints, p.bbox))
    return np.array(ts), items


def _nearest(ts: np.ndarray, t: float):
    if len(ts) == 0:
        return None
    i = int(np.searchsorted(ts, t))
    cands = [j for j in (i - 1, i) if 0 <= j < len(ts)]
    j = min(cands, key=lambda j: abs(ts[j] - t))
    return j if abs(ts[j] - t) <= KP_MAX_DT_S + 1e-9 else None


def _torso_heading(kp, hom: court_mod.Homography) -> float | None:
    """Rumbo (ejes de la escena) del torso con el jugador quieto, a partir de los hombros.

    La línea de hombros no distingue frente de espalda; lo resuelve la lateralidad de COCO: si el hombro izquierdo
    (kp 5) queda a la DERECHA del derecho (kp 6) en la imagen, el jugador mira a la cámara; si no, está de espalda."""
    if not kp or kp[5][2] < pose_lift.MIN_CONF or kp[6][2] < pose_lift.MIN_CONF:
        return None
    a, b = hom.to_court([(kp[5][0], kp[5][1]), (kp[6][0], kp[6][1])])
    sh = b - a
    n = float(np.hypot(*sh))
    if n < 1e-6 or abs(kp[5][0] - kp[6][0]) < 1e-6:
        return None
    perp = np.array([-sh[1], sh[0]]) / n  # en ejes del motor
    mid = (np.array([kp[5][0], kp[5][1]]) + np.array([kp[6][0], kp[6][1]])) / 2
    cam = hom.to_court([tuple(mid + [0.0, 0.02])])[0] - hom.to_court([tuple(mid)])[0]  # hacia la cámara
    facing_camera = kp[5][0] > kp[6][0]
    pick = max((perp, -perp), key=lambda c: (1.0 if facing_camera else -1.0) * float(c @ cam))
    return math.atan2(pick[0], pick[1])  # escena: dx_e = y_m, dy_e = x_m


def _track_data(
    tracks: Tracks, tid: int, hom: court_mod.Homography, aspect: float, n_frames: int, keep: bool = False
) -> _Track | None:
    fps = float(tracks.fps)
    samples = metrics._extract(tracks, [tid])
    if not samples:
        return None
    xy = hom.to_court([(s.u, s.v) for s in samples])
    for s, (x, y) in zip(samples, xy):
        s.x, s.y = float(x), float(y)
    if any(s.ankle_y is not None for s in samples):  # el tobillo está a ~8.5 cm del piso: se baja al punto de apoyo
        uv = [(s.u, s.v + (pose_lift.ANKLE * s.bbox[3] / PLAYER_H_M if s.ankle_y is not None else 0.0)) for s in samples]
        for s, (x, y) in zip(samples, hom.to_court(uv)):
            s.x, s.y = float(x), float(y)
    inside = hom.court.inside([s.x for s in samples], [s.y for s in samples])
    if not keep and inside.sum() / fps < CONFIRM_S - 1e-6:  # `keep` (modo vivo): ya confirmado, basta una muestra
        return None
    samples = metrics._reject_outliers(samples)
    segs: list[list] = []
    for s in samples:
        if segs and not s.brk and s.t - segs[-1][-1].t <= metrics.MAX_GAP_S:
            segs[-1].append(s)
        else:
            segs.append([s])
    kts, kitems = _kp_lookup(tracks, tid)

    ks, xs_, ys_, sp_, ds_, ah_, sid_, ic_, hd_ = ([] for _ in range(9))
    poses: list = []
    hands: dict = {}
    prev_heading: float | None = None
    prev_pose = None
    hgt_all = float(np.median([s.bbox[3] for s in samples]))
    cx, cy = float(np.median([s.x for s in samples])), float(np.median([s.y for s in samples]))
    pcos = _pitch_cos(hom, min(max(cx, 0.0), hom.court.width_m), min(max(cy, 0.0), hom.court.length_m), aspect)

    for si, seg in enumerate(segs):
        k0 = max(math.ceil(seg[0].t / DT - 1e-6), 0)
        k1 = min(math.floor(seg[-1].t / DT + 1e-6), n_frames - 1)
        if k1 < k0:
            continue
        kk = np.arange(k0, k1 + 1)
        tg = kk * DT
        ts = np.array([s.t for s in seg])
        x = metrics._smooth(np.interp(tg, ts, [s.x for s in seg]), float(SCENE_FPS))
        y = metrics._smooth(np.interp(tg, ts, [s.y for s in seg]), float(SCENE_FPS))
        spd, dist = metrics._speed_and_distance(x, y, tg, float(SCENE_FPS))

        # keypoints en la rejilla de 10 fps
        kp_at, bb_at = [], []
        for t in tg:
            j = _nearest(kts, float(t))
            kp_at.append(kitems[j][0] if j is not None else None)
            bb_at.append(kitems[j][1] if j is not None else None)
        hip = np.array([np.nan if kp is None else (kp[11][1] + kp[12][1]) / 2 if min(kp[11][2], kp[12][2]) >= metrics.HIP_CONF else np.nan for kp in kp_at])
        ank = np.array([np.nan if kp is None else (kp[15][1] + kp[16][1]) / 2 if min(kp[15][2], kp[16][2]) >= metrics.ANKLE_CONF else np.nan for kp in kp_at])
        air = pose_lift.airborne_m(hip, ank, float(np.median([s.bbox[3] for s in seg])), float(SCENE_FPS), PLAYER_H_M)

        # rumbo: velocidad si se mueve, torso si está quieto, y si no el último conocido
        vx, vy = np.zeros(len(kk)), np.zeros(len(kk))
        h = max(int(round(metrics.SPEED_HALF_S * SCENE_FPS)), 1)
        lo, hi = np.clip(np.arange(len(kk)) - h, 0, len(kk) - 1), np.clip(np.arange(len(kk)) + h, 0, len(kk) - 1)
        span = np.maximum(tg[hi] - tg[lo], 1e-6)
        vx, vy = (x[hi] - x[lo]) / span, (y[hi] - y[lo]) / span
        raw = []
        for i in range(len(kk)):
            hd = math.atan2(vx[i], vy[i]) if spd[i] > 0 else None  # escena: dx_e = y_m, dy_e = x_m -> atan2(x_m, y_m)
            if hd is None:
                hd = _torso_heading(kp_at[i], hom)
            if hd is not None:
                prev_heading = hd
            raw.append(hd)
        known = [r for r in raw if r is not None]
        fill = prev_heading if prev_heading is not None else 0.0
        cs, sn, last = [], [], known[0] if known else fill
        for r in raw:
            last = r if r is not None else last
            cs.append(math.cos(last))
            sn.append(math.sin(last))
        heading = np.arctan2(gaussian_filter1d(sn, HEAD_SIGMA, mode="nearest"), gaussian_filter1d(cs, HEAD_SIGMA, mode="nearest"))

        for i, k in enumerate(kk):
            prev_pose = pose_lift.lift(kp_at[i], prev_pose, aspect=aspect, pitch_cos=pcos)
            poses.append(prev_pose)
            kp, bb = kp_at[i], bb_at[i]
            if kp is not None and bb is not None:
                kpm = max(bb[3], 1e-6) / PLAYER_H_M  # alto normalizado por metro vertical de este jugador
                foot_v = bb[1] + bb[3]
                ws = [kp[w] for w in (9, 10) if kp[w][2] >= metrics.HIP_CONF]
                if ws:
                    g = hom.to_court([(w[0], foot_v) for w in ws])  # piso bajo cada muñeca
                    hands[int(k)] = [(float(a), float(b), min(max((foot_v - w[1]) / kpm, 0.0), 2.6)) for (a, b), w in zip(g, ws)]
        ks.append(kk)
        xs_.append(x)
        ys_.append(y)
        sp_.append(spd)
        ds_.append(dist)
        ah_.append(air)
        hd_.append(heading)
        sid_.append(np.full(len(kk), si))
        ic_.append(np.asarray(hom.court.inside(x, y), dtype=bool))
    if not ks:
        return None
    k_all = np.concatenate(ks)
    return _Track(
        tid=tid,
        frames={int(k): i for i, k in enumerate(k_all)},
        k=k_all,
        x=np.concatenate(xs_),
        y=np.concatenate(ys_),
        speed=np.concatenate(sp_),
        dist=np.concatenate(ds_),
        heading=np.concatenate(hd_),
        airborne=np.concatenate(ah_),
        pose=poses,
        in_court=np.concatenate(ic_),
        seg_id=np.concatenate(sid_),
        bbox_h=hgt_all,
        hands=hands,
    )


def build_scene(
    tracks: Tracks,
    calibration: CourtCalibration | None,
    identities: dict | None = None,
    *,
    court_id: str = "court",
    session_id: str | None = None,
    mode: str = "replay",
    keep_tids: frozenset | set = frozenset(),
) -> CourtScene:
    """Escena de cancha a 10 fps con todos los tracks confirmados (>= 2 s en cancha).

    `identities`: {track_id: ScenePlayer | dict} (CS-022). Un track sin identidad sale como invitado neutro.
    `keep_tids` (modo vivo, CS-068): tracks ya confirmados; no se les exige CONFIRM_S, solo una muestra en el búfer."""
    identities = identities or {}
    hom = court_mod.homography(calibration)
    ct = hom.court
    aspect = tracks.width / tracks.height
    duration = round(max((f.t for f in tracks.frames), default=0.0) + 1.0 / tracks.fps, 3) if tracks.frames else 0.0
    n_frames = int(round(duration * SCENE_FPS))

    tids = sorted({p.track_id for f in tracks.frames for p in f.players})
    data: dict[int, _Track] = {}
    for tid in tids:
        td = _track_data(tracks, tid, hom, aspect, n_frames, keep=tid in keep_tids)
        if td is not None:
            data[tid] = td

    # --- balón ---
    balls: list = [None] * n_frames
    if data and tracks.ball:
        kv = float(np.median([td.bbox_h for td in data.values()])) / PLAYER_H_M
        hands = [{tid: td.hands[k] for tid, td in data.items() if k in td.hands} for k in range(n_frames)]

        def foot_xy(tid: int, k: int):
            td = data.get(tid)
            i = td.frames.get(k) if td else None
            return None if i is None else (float(td.x[i]), float(td.y[i]))

        balls = ball3d.estimate(tracks.ball, hom, aspect=aspect, n_frames=n_frames, hands=hands, foot_xy=foot_xy, kv=kv, dt=DT)

    touches = {tid: 0 for tid in data}
    last_h, last_k = None, -10**9
    for k, b in enumerate(balls):
        h = b.holder if b is not None else None
        if h is None:
            continue
        if h in touches and not (h == last_h and k - last_k - 1 <= REHOLD_GAP_FRAMES):
            touches[h] += 1  # posesión nueva: otro jugador o una pausa larga (un bote no cuenta)
        last_h, last_k = h, k

    # --- totales (mismo motor que CS-009 por track) ---
    totals = []
    for tid, td in data.items():
        mask = td.in_court
        on_s = float(mask.sum() * DT)
        distance = float(td.dist[mask].sum())
        top = float(td.speed[mask].max()) if mask.any() else 0.0
        sprints = 0
        for sid in np.unique(td.seg_id):
            m = (td.seg_id == sid) & mask & (td.speed > metrics.SPRINT_KMH)
            sprints += sum(1 for a, b in metrics._runs(m) if (b - a) * DT >= metrics.SPRINT_MIN_S - 1e-6)
        totals.append(
            {
                "track_id": tid,
                "distance_m": _r(distance, 2),
                "top_speed_kmh": _r(top, 2),
                "avg_speed_kmh": _r(distance / on_s * 3.6 if on_s > 0 else 0.0, 2),
                "sprints": sprints,
                "touches": touches[tid],
            }
        )

    def sx(v):  # largo
        return _r(min(max(v, 0.0), 28.0), POS_ND)

    def sy(v):  # ancho
        return _r(min(max(v, 0.0), 15.0), POS_ND)

    frames = []
    for k in range(n_frames):
        pl = []
        for tid, td in data.items():
            i = td.frames.get(k)
            if i is None:
                continue
            pose = {key: _r(val, ANGLE_ND, PI_LIM if key != "rootY" else 1.0) for key, val in td.pose[i].items()}
            pl.append(
                {
                    "track_id": tid,
                    "x": sx(td.y[i]),
                    "y": sy(td.x[i]),
                    "heading_rad": _r(td.heading[i], ANGLE_ND, PI_LIM),
                    "speed_kmh": _r(td.speed[i], 2),
                    "airborne_m": _r(td.airborne[i], 3),
                    "pose": pose,
                }
            )
        b = balls[k]
        ball = None
        if b is not None:
            ball = {"x": sx(b.y), "y": sy(b.x), "z": _r(b.z, 3), "holder_track_id": b.holder}
        frames.append({"t": round(k * DT, 3), "players": pl, "ball": ball})

    calib = (
        "calibración estimada por perspectiva (sin calibrar la cancha)"
        if hom.estimated
        else "calibración de 4 esquinas"
    )
    scene = CourtScene.model_validate(
        {
            "court_id": court_id or "court",
            "session_id": session_id,
            "mode": mode,
            "fps": SCENE_FPS,
            "duration_s": _r(n_frames * DT, 3),
            "half_court": not ct.is_full,
            "estimated": True,
            "method_notes": METHOD_NOTES.format(calib=calib),
            "players": [_as_player(tid, identities.get(tid)).model_dump(mode="json") for tid in data],
            "frames": frames,
            "totals": totals,
        }
    )
    return scene


def stage(ctx) -> None:
    """Etapa `scene` (después de `metrics`): `tracks` -> `scene.json` en el bucket `worker`.

    Lee `artifacts["tracks"]` y, opcionalmente, `artifacts["scene_identities"]` ({track_id: identidad}, CS-022). Sin
    él, los `target_track_ids` salen como el jugador registrado (con `player["avatar_spec"]`) y el resto como invitados.
    Sube `{player_id}/{session_id}/scene.json` y deja `artifacts["scene_path"] = "worker/<ruta>"`; intenta guardarla
    en `sessions.scene_path`.
    """
    tracks = Tracks.model_validate(ctx.artifacts["tracks"])
    calibration = None
    court_id = ctx.session.get("court_id")
    if court_id:
        try:
            row = ctx.storage.get_row("courts", str(court_id))
            if row and row.get("calibration"):
                calibration = CourtCalibration.model_validate(row["calibration"])
        except Exception:  # noqa: BLE001 - sin calibración usable: estimación por perspectiva
            calibration = None
    ctx.report(0.1)
    identities = dict(ctx.artifacts.get("scene_identities") or {})
    ids = ctx.artifacts.get("target_track_ids") or list(tracks.target_track_ids)
    raw_spec = (ctx.player or {}).get("avatar_spec")
    if ids and raw_spec:
        try:
            spec = AvatarSpec.model_validate(raw_spec).to_json()
            for tid in ids:
                identities.setdefault(
                    int(tid),
                    {
                        "player_code": ctx.player.get("player_code"),
                        "display_name": ctx.player.get("display_name") or ctx.player.get("name"),
                        "is_registered": True,
                        "avatar_spec": spec,
                        "color_confidence": 1.0,
                    },
                )
        except ValueError:
            log.warning("avatar_spec del jugador inválido: los tracks salen como invitados")
    identities = {int(k): v for k, v in identities.items()}
    scene = build_scene(tracks, calibration, identities, court_id=str(court_id or "court"), session_id=ctx.session_id)
    ctx.report(0.7)
    path = f"{ctx.player_id}/{ctx.session_id}/scene.json"
    ctx.storage.upload_json("worker", path, scene.to_json())
    ctx.artifacts["scene_path"] = f"worker/{path}"
    try:
        ctx.storage.update_session(ctx.session_id, scene_path=ctx.artifacts["scene_path"])
    except Exception as exc:  # noqa: BLE001 - la columna puede no existir todavía; el archivo ya está subido
        log.warning("no se pudo guardar sessions.scene_path: %s", type(exc).__name__)
    ctx.report(1.0)
