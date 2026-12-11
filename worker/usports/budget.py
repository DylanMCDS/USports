"""Presupuesto de tiempo del tracking (CS-019).

En Vercel Hobby cada invocación dura <= 300 s con 1 vCPU. `plan_tracking` elige `stride` e `imgsz` para que un
video termine el tracking dentro del presupuesto; si no cabe ni con el stride y la resolución más bajos
aceptables, devuelve un plan por tramos (`chunked=True`): la etapa procesa lo que alcance, guarda el avance
(`track_progress`) y cede (`StageYield`); el siguiente POST continúa.

Política (determinista, sin cargar modelos):
  1. objetivo de tiempo = min(TARGET_S, time_left - RESERVE_S).
  2. se prueba imgsz 640 con stride desde ceil(fps/10) (10 fps efectivos) hasta ceil(fps/5) (5 fps efectivos);
     luego imgsz 512 y 416 con el mismo rango. Gana la primera combinación cuya estimación cabe.
  3. si ninguna cabe: tramos con stride ceil(fps/6) e imgsz 640 (menos de 5 fps efectivos degrada demasiado
     la velocidad y los saltos).
Rendimiento de referencia (pose+balón, 640 px): CPU 3 fps en 1 vCPU (estimado), MPS ~20 fps (medido en M-series).
Si se pasa `measured_fps` (fps reales medidos en esta máquina a 640 px) se usa en lugar de la tabla.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

TARGET_S = 240.0  # un video de 90 s debe terminar el tracking en < 240 s
RESERVE_S = 20.0  # margen para descarga/guardado/stitching dentro de la invocación
MIN_EFFECTIVE_FPS = 5.0
MAX_EFFECTIVE_FPS = 10.0
CHUNK_EFFECTIVE_FPS = 6.0
IMGSZ_LADDER = (640, 512, 416)

THROUGHPUT_640 = {"mps": 20.0, "cuda": 40.0, "cpu": 3.0}


@dataclass(frozen=True)
class TrackPlan:
    stride: int
    imgsz: int
    chunked: bool
    frames_to_process: int
    est_seconds: float


def throughput_fps(device: str, imgsz: int = 640, measured_fps: float | None = None) -> float:
    """Frames/s procesados a `imgsz`; el coste escala ~ imgsz^2."""
    base = measured_fps if measured_fps and measured_fps > 0 else THROUGHPUT_640.get(device, THROUGHPUT_640["cpu"])
    return base * (640 / imgsz) ** 2


def plan_tracking(
    frame_count: int,
    fps: float,
    time_left_s: float,
    device: str = "cpu",
    measured_fps: float | None = None,
) -> TrackPlan:
    fps = fps if fps > 0 else 30.0
    budget = min(TARGET_S, max(0.0, time_left_s - RESERVE_S))
    lo = max(1, math.ceil(fps / MAX_EFFECTIVE_FPS))
    hi = max(lo, math.ceil(fps / MIN_EFFECTIVE_FPS))

    def cost(stride: int, imgsz: int) -> tuple[int, float]:
        n = -(-frame_count // stride)
        return n, n / throughput_fps(device, imgsz, measured_fps)

    for imgsz in IMGSZ_LADDER:
        for stride in range(lo, hi + 1):
            n, secs = cost(stride, imgsz)
            if secs <= budget:
                return TrackPlan(stride, imgsz, False, n, secs)
    stride = max(1, math.ceil(fps / CHUNK_EFFECTIVE_FPS))
    n, secs = cost(stride, 640)
    return TrackPlan(stride, 640, True, n, secs)
