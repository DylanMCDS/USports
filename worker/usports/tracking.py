"""Detección + tracking + pose de jugadores y balón (ultralytics YOLO11 + ByteTrack).

`track_video` acepta modelos inyectables (objetos con `persons(frame)` y `balls(frame)`) para
probar la lógica sin pesos. Los modelos reales viven en `UltralyticsPose` / `UltralyticsBall`.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
import time
from typing import Protocol

import cv2
import numpy as np

from usports.contracts import BallDetection, TrackFrame, TrackPlayer, Tracks
from usports.video_io import iter_frames, read_meta

MODELS_DIR = Path(__file__).resolve().parent.parent / "models"
POSE_WEIGHTS = "yolo11n-pose.pt"
DET_WEIGHTS = "yolo11n.pt"
COCO_PERSON, COCO_SPORTS_BALL = 0, 32
MAX_GAP_S = 1.0


@dataclass
class RawPerson:
    """Detección de persona en píxeles (xyxy) con keypoints (17,3) en píxeles + conf."""

    track_id: int
    xyxy: list[float]
    conf: float
    keypoints: np.ndarray | None = None
    appearance: np.ndarray | None = field(default=None, repr=False)


class PoseModel(Protocol):
    def persons(self, frame: np.ndarray) -> list[RawPerson]: ...


class BallModel(Protocol):
    def balls(self, frame: np.ndarray) -> list[tuple[list[float], float]]: ...


# --- dispositivo, pesos y coste ----------------------------------------------------
def pick_device() -> str:
    try:
        import torch

        if torch.backends.mps.is_available():
            return "mps"
    except Exception:  # pragma: no cover
        pass
    return "cpu"


def _load_yolo(name: str):
    from ultralytics import YOLO
    from ultralytics.utils.downloads import attempt_download_asset

    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    target = MODELS_DIR / name
    if not target.exists():
        attempt_download_asset(str(target))  # descarga una sola vez a worker/models/
    return YOLO(str(target))


class UltralyticsPose:
    def __init__(self, imgsz: int = 640, device: str | None = None, conf: float = 0.25):
        self.model, self.imgsz, self.device, self.conf = _load_yolo(POSE_WEIGHTS), imgsz, device or pick_device(), conf

    def persons(self, frame: np.ndarray) -> list[RawPerson]:
        r = self.model.track(
            frame,
            persist=True,
            tracker="bytetrack.yaml",
            classes=[COCO_PERSON],
            imgsz=self.imgsz,
            device=self.device,
            conf=self.conf,
            verbose=False,
        )[0]
        if r.boxes is None or r.boxes.id is None:
            return []
        ids = r.boxes.id.int().cpu().tolist()
        xyxy = r.boxes.xyxy.cpu().numpy()
        conf = r.boxes.conf.cpu().numpy()
        kps = None
        if r.keypoints is not None and r.keypoints.data is not None and r.keypoints.data.shape[0] == len(ids):
            kps = r.keypoints.data.cpu().numpy()
        return [
            RawPerson(int(i), xyxy[j].tolist(), float(conf[j]), kps[j] if kps is not None else None)
            for j, i in enumerate(ids)
        ]


class UltralyticsBall:
    def __init__(self, imgsz: int = 640, device: str | None = None, conf: float = 0.15):
        self.model, self.imgsz, self.device, self.conf = _load_yolo(DET_WEIGHTS), imgsz, device or pick_device(), conf

    def balls(self, frame: np.ndarray) -> list[tuple[list[float], float]]:
        r = self.model.predict(
            frame, classes=[COCO_SPORTS_BALL], imgsz=self.imgsz, device=self.device, conf=self.conf, verbose=False
        )[0]
        if r.boxes is None:
            return []
        return [(b.tolist(), float(c)) for b, c in zip(r.boxes.xyxy.cpu().numpy(), r.boxes.conf.cpu().numpy())]


# Frames/s procesados (pose+balón, 640 px) por dispositivo; mps medido en M-series, cpu 1 vCPU estimado.
_THROUGHPUT_640 = {"mps": 20.0, "cuda": 40.0, "cpu": 3.0}


@dataclass(frozen=True)
class CostEstimate:
    frames_to_process: int
    est_seconds: float
    fits_300s: bool


def estimate_cost(frames: int, stride: int, device: str = "cpu", imgsz: int = 640) -> CostEstimate:
    """Estimación barata (sin cargar modelos) del tiempo de `track_video`; el coste escala ~ imgsz²."""
    n = -(-frames // max(1, stride))
    fps = _THROUGHPUT_640.get(device, _THROUGHPUT_640["cpu"]) * (640 / imgsz) ** 2
    secs = n / fps
    return CostEstimate(frames_to_process=n, est_seconds=secs, fits_300s=secs < 300)


# --- apariencia y stitching --------------------------------------------------------
def _appearance(frame: np.ndarray, xyxy: list[float]) -> np.ndarray | None:
    h, w = frame.shape[:2]
    x1, y1, x2, y2 = xyxy
    bw, bh = x2 - x1, y2 - y1
    cx1, cx2 = int(max(0, x1 + bw * 0.25)), int(min(w, x2 - bw * 0.25))
    cy1, cy2 = int(max(0, y1 + bh * 0.15)), int(min(h, y1 + bh * 0.65))
    if cx2 - cx1 < 2 or cy2 - cy1 < 2:
        return None
    hsv = cv2.cvtColor(frame[cy1:cy2, cx1:cx2], cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1], None, [12, 4], [0, 180, 0, 256]).flatten()
    s = hist.sum()
    return hist / s if s > 0 else None


def _iou(a: list[float], b: list[float]) -> float:
    ix = max(0.0, min(a[2], b[2]) - max(a[0], b[0]))
    iy = max(0.0, min(a[3], b[3]) - max(a[1], b[1]))
    inter = ix * iy
    union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter
    return inter / union if union > 0 else 0.0


@dataclass
class _Tracklet:
    id: int
    first_t: float
    last_t: float
    first_box: list[float]
    last_box: list[float]
    hists: list[np.ndarray] = field(default_factory=list)

    @property
    def appearance(self) -> np.ndarray | None:
        return np.mean(self.hists, axis=0) if self.hists else None


def stitch_ids(samples: list[tuple[float, list[RawPerson]]], max_gap_s: float = MAX_GAP_S) -> dict[int, int]:
    """Mapa id_original -> id_unificado uniendo tracklets separados por huecos < max_gap_s.

    Criterio: sin solapamiento temporal, posición del final de A (tolerancia creciente con el hueco)
    cercana al inicio de B, y apariencia (histograma HSV del torso) compatible si existe.
    """
    tl: dict[int, _Tracklet] = {}
    for t, persons in samples:
        for p in persons:
            cur = tl.get(p.track_id)
            if cur is None:
                cur = tl[p.track_id] = _Tracklet(p.track_id, t, t, p.xyxy, p.xyxy)
            cur.last_t, cur.last_box = t, p.xyxy
            if p.appearance is not None:
                cur.hists.append(p.appearance)

    mapping = {i: i for i in tl}
    ordered = sorted(tl.values(), key=lambda x: x.first_t)
    absorbed: set[int] = set()  # tracklets A que ya tienen sucesor
    for b in ordered:
        best, best_cost = None, 1e9
        for a in ordered:
            if a.id == b.id or a.id in absorbed or a.last_t >= b.first_t:
                continue
            gap = b.first_t - a.last_t
            if gap > max_gap_s:
                continue
            ah = max(a.last_box[3] - a.last_box[1], 1.0)
            acx, acy = (a.last_box[0] + a.last_box[2]) / 2, (a.last_box[1] + a.last_box[3]) / 2
            bcx, bcy = (b.first_box[0] + b.first_box[2]) / 2, (b.first_box[1] + b.first_box[3]) / 2
            dist = float(np.hypot(acx - bcx, acy - bcy)) / ah  # en alturas de persona
            if dist > 0.6 + 2.5 * gap and _iou(a.last_box, b.first_box) < 0.1:
                continue
            aa, ba = a.appearance, b.appearance
            if aa is not None and ba is not None and float(np.minimum(aa, ba).sum()) < 0.4:
                continue
            cost = dist + gap
            if cost < best_cost:
                best, best_cost = a, cost
        if best is not None:
            absorbed.add(best.id)
            mapping[b.id] = best.id

    def root(i: int) -> int:
        while mapping[i] != i:
            i = mapping[i]
        return i

    return {i: root(i) for i in mapping}


# --- API principal -----------------------------------------------------------------
def _norm_box(xyxy: list[float], w: int, h: int) -> list[float]:
    x1, y1 = min(max(xyxy[0], 0.0), w), min(max(xyxy[1], 0.0), h)
    x2, y2 = min(max(xyxy[2], 0.0), w), min(max(xyxy[3], 0.0), h)
    return [x1 / w, y1 / h, max(x2 - x1, 0.0) / w, max(y2 - y1, 0.0) / h]


def _norm_kps(kps: np.ndarray, w: int, h: int) -> list[list[float]]:
    return [
        [float(np.clip(x / w, 0, 1)), float(np.clip(y / h, 0, 1)), float(np.clip(c, 0, 1))] for x, y, c in kps[:17]
    ]


def build_tracks(
    samples: list[tuple[float, list[RawPerson]]],
    ball_raw: list[tuple[float, list[float]]],
    fps: float,
    W: int,
    H: int,
    stride: int,
) -> Tracks:
    """Une ids (stitching) y arma el contrato `Tracks` a partir de las muestras crudas."""
    remap = stitch_ids(samples)
    frames: list[TrackFrame] = []
    for t, persons in samples:
        players, used = [], set()
        for p in persons:
            tid = remap[p.track_id]
            if tid in used:  # dos tracklets unidos no pueden coexistir en un frame
                tid = p.track_id
            used.add(tid)
            has_kp = p.keypoints is not None and len(p.keypoints) >= 17
            players.append(
                TrackPlayer(
                    track_id=tid,
                    bbox=_norm_box(p.xyxy, W, H),
                    conf=float(np.clip(p.conf, 0, 1)),
                    keypoints=_norm_kps(p.keypoints, W, H) if has_kp else None,
                )
            )
        frames.append(TrackFrame(t=round(t, 4), players=players))
    return Tracks(
        fps=fps / stride,
        width=W,
        height=H,
        frames=frames,
        ball=[BallDetection(t=round(t, 4), bbox=_norm_box(b, W, H)) for t, b in ball_raw],
        target_track_ids=[],
    )


def track_video(
    path: str | Path,
    stride: int = 2,
    on_progress: Callable[[float], None] | None = None,
    *,
    imgsz: int = 640,
    device: str | None = None,
    pose_model: PoseModel | None = None,
    ball_model: BallModel | None | str = "default",
) -> Tracks:
    """Trackea jugadores (pose + ByteTrack) y balón. `on_progress` recibe una fracción 0-1 monótona.

    `ball_model=None` desactiva el balón (más rápido). El fps de salida es fps_video / stride.
    """
    meta = read_meta(path)
    W, H = meta.width, meta.height
    pose = pose_model or UltralyticsPose(imgsz, device)
    ball = UltralyticsBall(imgsz, device) if ball_model == "default" else ball_model
    total = max(1, -(-meta.frame_count // stride)) if meta.frame_count else 0

    samples: list[tuple[float, list[RawPerson]]] = []
    ball_raw: list[tuple[float, list[float]]] = []
    done = 0
    for _, t, frame in iter_frames(path, stride):
        persons = pose.persons(frame)
        for p in persons:
            p.appearance = _appearance(frame, p.xyxy)
        samples.append((t, persons))
        if ball is not None:
            cands = ball.balls(frame)
            if cands:
                ball_raw.append((t, max(cands, key=lambda c: c[1])[0]))
        done += 1
        if on_progress and total:
            on_progress(min(0.99, done / total))

    if on_progress:
        on_progress(1.0)
    return build_tracks(samples, ball_raw, meta.fps, W, H, stride)


# --- etapa de pipeline: tracking por tramos y reanudable (CS-019) ---------------------
STAGE_RESERVE_S = 8.0  # margen para guardar el avance antes de ceder


def _load_models(imgsz: int, device: str):
    return UltralyticsPose(imgsz, device), UltralyticsBall(imgsz, device)


def _pack_person(p: RawPerson, offset: int) -> list:
    kps = None if p.keypoints is None else [[round(float(x), 1), round(float(y), 1), round(float(c), 3)] for x, y, c in p.keypoints[:17]]
    app = None if p.appearance is None else [round(float(v), 4) for v in p.appearance]
    return [p.track_id + offset, [round(float(v), 1) for v in p.xyxy], round(p.conf, 4), kps, app]


def _unpack_person(r: list) -> RawPerson:
    return RawPerson(
        track_id=int(r[0]), xyxy=list(r[1]), conf=float(r[2]),
        keypoints=None if r[3] is None else np.array(r[3], dtype=float),
        appearance=None if r[4] is None else np.array(r[4], dtype=float),
    )


def stage(ctx) -> None:
    """Etapa `track`: procesa frames dentro de `ctx.time_left()` y cede (`StageYield`) si no alcanza.

    Avance en `ctx.artifacts["track_progress"]` (JSON): stride, imgsz, next_frame, id_offset, samples, ball.
    Cada tramo usa un tracker nuevo; sus ids se desplazan para no chocar y `build_tracks` (stitching sobre
    todo el resultado) los reconecta en el límite. Al terminar escribe `tracks` y borra el avance.
    """
    from usports.budget import plan_tracking
    from usports.pipeline import StageYield

    video = ctx.paths["video"]
    meta = read_meta(video)
    device = pick_device()
    prog = ctx.artifacts.get("track_progress")
    if prog is None:
        plan = plan_tracking(meta.frame_count, meta.fps, ctx.time_left(), device)
        prog = {"stride": plan.stride, "imgsz": plan.imgsz, "next_frame": 0, "id_offset": 0, "samples": [], "ball": []}
        ctx.artifacts["track_progress"] = prog
    stride, imgsz = int(prog["stride"]), int(prog["imgsz"])
    total = max(1, -(-meta.frame_count // stride))

    prog["id_offset"] = max((r[0] for _, ps in prog["samples"] for r in ps), default=0)
    pose, ball = _load_models(imgsz, device)  # tracker nuevo: sus ids empiezan en 1
    offset = int(prog["id_offset"])
    started, n_new = time.monotonic(), 0
    for idx, t, frame in iter_frames(video, stride, start=int(prog["next_frame"])):
        if n_new:  # siempre al menos un frame por invocación (garantiza progreso)
            avg = (time.monotonic() - started) / n_new
            if ctx.time_left() < STAGE_RESERVE_S + 2 * avg:
                raise StageYield(f"tracking en {idx}/{meta.frame_count} frames")
        persons = pose.persons(frame)
        for p in persons:
            p.appearance = _appearance(frame, p.xyxy)
        prog["samples"].append([round(t, 4), [_pack_person(p, offset) for p in persons]])
        if ball is not None:
            cands = ball.balls(frame)
            if cands:
                prog["ball"].append([round(t, 4), [round(float(v), 1) for v in max(cands, key=lambda c: c[1])[0]]])
        prog["next_frame"] = idx + stride
        n_new += 1
        ctx.report(min(0.99, len(prog["samples"]) / total))

    samples = [(t, [_unpack_person(r) for r in ps]) for t, ps in prog["samples"]]
    ctx.artifacts["tracks"] = build_tracks(
        samples, [(t, b) for t, b in prog["ball"]], meta.fps, meta.width, meta.height, stride
    ).to_json()
    del ctx.artifacts["track_progress"]
    ctx.report(1.0)
