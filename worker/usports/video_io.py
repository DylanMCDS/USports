"""Lectura de video por frames con stride y metadatos (OpenCV)."""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np


@dataclass(frozen=True)
class VideoMeta:
    fps: float
    width: int
    height: int
    frame_count: int
    duration_s: float


def read_meta(path: str | Path) -> VideoMeta:
    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            raise ValueError(f"No se pudo abrir el video: {path}")
        fps = float(cap.get(cv2.CAP_PROP_FPS)) or 30.0
        width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    finally:
        cap.release()
    return VideoMeta(fps=fps, width=width, height=height, frame_count=count, duration_s=count / fps)


def iter_frames(path: str | Path, stride: int = 1, start: int = 0) -> Iterator[tuple[int, float, np.ndarray]]:
    """Genera (indice, t_segundos, frame_bgr) cada `stride` frames desde el frame `start` (múltiplo de stride).
    Los intermedios solo se saltan (grab)."""
    if stride < 1:
        raise ValueError("stride debe ser >= 1")
    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            raise ValueError(f"No se pudo abrir el video: {path}")
        fps = float(cap.get(cv2.CAP_PROP_FPS)) or 30.0
        idx = 0
        while idx < start:  # reanudar: saltar sin decodificar
            if not cap.grab():
                return
            idx += 1
        while True:
            if idx % stride == 0:
                ok, frame = cap.read()
                if not ok:
                    break
                yield idx, idx / fps, frame
            elif not cap.grab():
                break
            idx += 1
    finally:
        cap.release()
