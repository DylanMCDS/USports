from pathlib import Path

import cv2
import numpy as np
import pytest

from usports.contracts import Tracks
from usports.tracking import RawPerson, estimate_cost, track_video
from usports.video_io import iter_frames, read_meta

W, H, FPS, N = 320, 240, 20, 60


@pytest.fixture(scope="module")
def clip(tmp_path_factory) -> Path:
    path = tmp_path_factory.mktemp("clip") / "synthetic.mp4"
    vw = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), FPS, (W, H))
    for i in range(N):
        f = np.full((H, W, 3), 40, np.uint8)
        cv2.rectangle(f, (10 + 3 * i, 60), (50 + 3 * i, 140), (0, 0, 255), -1)
        cv2.rectangle(f, (200, 30 + 2 * i), (240, 110 + 2 * i), (255, 0, 0), -1)
        vw.write(f)
    vw.release()
    return path


class FakeModel:
    """Sigue los rectángulos conocidos; `hide` = frames (índice de muestreo) sin detección; ids configurables."""

    def __init__(self, ids_by_call=None, hide=(), overflow=False):
        self.calls = 0
        self.ids_by_call = ids_by_call or (lambda k: 1)
        self.hide = set(hide)
        self.overflow = overflow

    def persons(self, frame):
        k = self.calls
        self.calls += 1
        if k in self.hide:
            return []
        x = 10 + 3 * (k * 2)  # stride=2 en los tests
        box = [x, 60, x + 40, 140]
        if self.overflow:
            box = [-20, -10, W + 30, H + 40]
        kp = np.tile(np.array([[x + 20, 80, 0.9]], dtype=float), (17, 1))
        if self.overflow:
            kp[:, 0] = W + 50
        return [RawPerson(track_id=self.ids_by_call(k), xyxy=box, conf=0.9, keypoints=kp)]

    def balls(self, frame):
        return [([100, 100, 110, 110], 0.6)]


def test_iter_frames_and_meta(clip):
    meta = read_meta(clip)
    assert (meta.width, meta.height, meta.frame_count) == (W, H, N)
    assert meta.fps == pytest.approx(FPS)
    assert meta.duration_s == pytest.approx(N / FPS)
    got = list(iter_frames(clip, 3))
    assert [i for i, _, _ in got] == list(range(0, N, 3))
    assert got[1][1] == pytest.approx(3 / FPS)


def test_normalizes_boxes_to_unit_range(clip):
    tr = track_video(clip, stride=2, pose_model=FakeModel(overflow=True), ball_model=FakeModel())
    Tracks.model_validate(tr.to_json())
    assert tr.width == W and tr.height == H
    p = tr.frames[0].players[0]
    x, y, w, h = p.bbox
    assert all(0 <= v <= 1 for v in p.bbox)
    assert x == 0 and y == 0 and x + w <= 1 + 1e-9 and y + h <= 1 + 1e-9
    assert all(0 <= v <= 1 for kp in p.keypoints for v in kp)
    # caso normal: bbox [x,y,w,h] relativo al tamaño del video
    tr2 = track_video(clip, stride=2, pose_model=FakeModel(), ball_model=FakeModel())
    assert tr2.frames[0].players[0].bbox == pytest.approx([10 / W, 60 / H, 40 / W, 80 / H])
    assert tr2.fps == pytest.approx(FPS / 2)


def test_stitches_tracklets_across_short_gaps(clip):
    # id 1 hasta el muestreo 9; hueco de 3 muestreos (0.3 s) ; id 7 desde el 13
    ids = lambda k: 1 if k < 10 else 7
    tr = track_video(clip, stride=2, pose_model=FakeModel(ids, hide={10, 11, 12}), ball_model=FakeModel())
    seen = {p.track_id for f in tr.frames for p in f.players}
    assert seen == {1}


def test_does_not_stitch_long_gaps(clip):
    # hueco de 1.4 s > 1 s: se mantienen separados
    ids = lambda k: 1 if k < 5 else 7
    tr = track_video(clip, stride=2, pose_model=FakeModel(ids, hide=set(range(5, 19))), ball_model=FakeModel())
    seen = {p.track_id for f in tr.frames for p in f.players}
    assert seen == {1, 7}


def test_reports_progress_monotonically(clip):
    seen: list[float] = []
    track_video(clip, stride=2, on_progress=seen.append, pose_model=FakeModel(), ball_model=FakeModel())
    assert len(seen) >= 2
    assert all(b >= a for a, b in zip(seen, seen[1:]))
    assert all(0 <= v <= 1 for v in seen)
    assert seen[-1] == 1.0


def test_ball_detections_are_separate_from_players(clip):
    tr = track_video(clip, stride=2, pose_model=FakeModel(), ball_model=FakeModel())
    assert len(tr.ball) == len(tr.frames) == N // 2
    assert tr.ball[0].bbox == pytest.approx([100 / W, 100 / H, 10 / W, 10 / H])
    assert all(len(f.players) == 1 for f in tr.frames)
    tr2 = track_video(clip, stride=2, pose_model=FakeModel(), ball_model=None)
    assert tr2.ball == []


def test_estimate_cost_scales_with_stride_and_device():
    a = estimate_cost(1800, 2, "cpu")
    b = estimate_cost(1800, 4, "cpu")
    assert a.frames_to_process == 900 and b.frames_to_process == 450
    assert b.est_seconds == pytest.approx(a.est_seconds / 2)
    assert estimate_cost(1800, 2, "mps").est_seconds < a.est_seconds
    assert estimate_cost(1800, 2, "cpu", imgsz=320).est_seconds < a.est_seconds
    assert isinstance(a.fits_300s, bool)


@pytest.mark.slow
def test_real_model_on_sample():
    sample = Path(__file__).parent / "assets" / "sample.mp4"
    if not sample.exists():
        pytest.skip("falta tests/assets/sample.mp4")
    tr = track_video(sample, stride=3)
    Tracks.model_validate(tr.to_json())
    assert tr.frames
