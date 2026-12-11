"""CS-010: selección de mejores momentos y reel vertical 9:16 con el avatar."""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy as np
import pytest

from usports import highlights, reel

FPS = 10.0
W, H = 640, 360


# --- Selección ------------------------------------------------------------------------------------------------
def _timeline(duration=30.0, sprint=(8.0, 26.0), jump=(15.0, 55.0), hustle=(25.0, 29.0)):
    t = np.arange(0, duration, 1 / FPS)
    speed = np.full_like(t, 4.0)
    speed += 0.5 * np.sin(t)  # ruido de fondo
    if sprint:
        speed += (sprint[1] - 4.0) * np.exp(-((t - sprint[0]) ** 2) / (2 * 0.6**2))
    if hustle:
        speed[(t >= hustle[0]) & (t <= hustle[1])] = 11.0
    jump_cm = np.zeros_like(t)
    if jump:
        jump_cm += jump[1] * np.exp(-((t - jump[0]) ** 2) / (2 * 0.1**2))
        jump_cm[jump_cm < 12] = 0.0
    return SimpleNamespace(
        t=t,
        speed_kmh=speed,
        jump_cm=jump_cm,
        in_court=np.ones_like(t, dtype=bool),
        fps=FPS,
        duration_s=duration,
    )


def _metrics(tl):
    sec = np.floor(tl.t).astype(int)
    series = [SimpleNamespace(t=s, speed_kmh=float(tl.speed_kmh[sec == s].mean())) for s in range(int(tl.duration_s))]
    return SimpleNamespace(
        duration_s=tl.duration_s,
        on_court_s=tl.duration_s,
        distance_m=812.0,
        top_speed_kmh=float(tl.speed_kmh.max()),
        avg_speed_kmh=6.1,
        sprints=1,
        jumps=1,
        max_jump_cm=float(tl.jump_cm.max()),
        shots_estimated=1,
        intensity_series=series,
    )


def _assert_valid(moments, duration):
    assert len(moments) == 3
    for m in moments:
        assert 4.0 - 1e-6 <= m.end_s - m.start_s <= 7.0 + 1e-6, m
        assert 0.0 <= m.start_s < m.end_s <= duration + 1e-6, m
        assert m.start_s <= m.peak_s <= m.end_s
        assert 0.0 <= m.score <= 1.0
        assert m.caption and len(m.caption) <= 90
    ordered = sorted(moments, key=lambda m: m.start_s)
    for a, b in zip(ordered, ordered[1:]):
        assert a.end_s <= b.start_s + 1e-9, (a, b)


def test_picks_top_three_non_overlapping_moments():
    tl = _timeline()
    ms = highlights.select_moments(_metrics(tl), tl, [22.0])
    _assert_valid(ms, 30.0)
    kinds = {m.kind for m in ms}
    assert {"sprint", "jump", "shot"} == kinds
    sprint = next(m for m in ms if m.kind == "sprint")
    jump = next(m for m in ms if m.kind == "jump")
    shot = next(m for m in ms if m.kind == "shot")
    assert sprint.start_s < 8.0 < sprint.end_s and 8.0 - sprint.start_s >= 1.5  # margen previo
    assert jump.start_s < 15.0 < jump.end_s and 15.0 - jump.start_s >= 1.5
    assert shot.start_s < 22.0 < shot.end_s
    assert sprint.stat_value == f"{tl.speed_kmh.max():.1f}" and sprint.stat_unit == "km/h"
    assert 26.0 <= float(sprint.stat_value) <= 27.0
    assert jump.stat_value == "55" and jump.stat_unit == "cm"

    # sin tiros: el tercer momento es "hustle" (intensidad sostenida)
    ms2 = highlights.select_moments(_metrics(tl), tl, [])
    _assert_valid(ms2, 30.0)
    assert {m.kind for m in ms2} == {"sprint", "jump", "hustle"}

    # sprint y salto casi simultáneos: nunca se solapan y se sigue devolviendo 3
    tl3 = _timeline(sprint=(8.0, 26.0), jump=(9.5, 55.0))
    ms3 = highlights.select_moments(_metrics(tl3), tl3, [20.0])
    _assert_valid(ms3, 30.0)

    # se recorta al video (pico pegado al final) y respeta 4 s mínimo
    tl4 = _timeline(duration=12.0, sprint=(11.5, 24.0), jump=(0.3, 40.0), hustle=None)
    ms4 = highlights.select_moments(_metrics(tl4), tl4, [6.0])
    assert ms4 and all(m.end_s <= 12.0 + 1e-6 and m.start_s >= 0.0 and m.end_s - m.start_s >= 4.0 - 1e-6 for m in ms4)


def test_select_moments_handles_short_or_empty_sessions():
    tl = _timeline(duration=3.0, sprint=None, jump=None, hustle=None)
    ms = highlights.select_moments(_metrics(tl), tl, [])
    assert len(ms) == 1 and ms[0].start_s == 0.0 and ms[0].end_s == pytest.approx(3.0)


# --- Reel -----------------------------------------------------------------------------------------------------
pytestmark_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg no instalado")

MAGENTA_RGB = (255, 0, 200)  # color distintivo del avatar de prueba


def _synthetic_video(path: Path, seconds=6.0, fps=30.0) -> tuple[list[dict], int]:
    """Video apaisado con un 'jugador' (rectángulo) que cruza el cuadro. Devuelve (frames de tracks, n frames)."""
    vw = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (W, H))
    assert vw.isOpened()
    n = int(seconds * fps)
    track_frames = []
    for i in range(n):
        t = i / fps
        img = np.zeros((H, W, 3), np.uint8)
        img[:] = (60, 90, 60)
        cv2.line(img, (0, 250), (W, 250), (200, 200, 200), 2)
        px = 100 + (W - 260) * t / seconds
        x0, y0, bw, bh = int(px), 120, 40, 110
        cv2.rectangle(img, (x0, y0), (x0 + bw, y0 + bh), (40, 60, 220), -1)
        vw.write(img)
        if i % 3 == 0:
            track_frames.append(
                {
                    "t": round(t, 4),
                    "players": [{"track_id": 7, "bbox": [x0 / W, y0 / H, bw / W, bh / H], "conf": 0.9}],
                }
            )
    vw.release()
    return track_frames, n


def _tracks(frames):
    from usports.contracts import Tracks

    return Tracks.model_validate(
        {"fps": 10.0, "width": W, "height": H, "frames": frames, "ball": [], "target_track_ids": [7]}
    )


def _moments():
    return [
        highlights.Moment(
            kind="sprint",
            start_s=0.5,
            end_s=4.5,
            peak_s=2.5,
            score=0.9,
            caption="Sprint a 31.4 km/h",
            stat_value="31.4",
            stat_unit="km/h",
            stat_label="SPRINT MÁS RÁPIDO",
        )
    ]


def _metrics_for_reel():
    return SimpleNamespace(
        duration_s=6.0, on_court_s=6.0, distance_m=48.0, top_speed_kmh=31.4, avg_speed_kmh=7.2,
        sprints=2, jumps=3, max_jump_cm=58.0, shots_estimated=1,
    )


def _probe(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height,codec_name,pix_fmt:format=duration,size", "-of", "json", str(path)],
        capture_output=True, text=True, check=True,
    ).stdout
    return json.loads(out)


def _render(tmp_path: Path, avatar: Path | None, name="reel.mp4"):
    video = tmp_path / "in.mp4"
    frames, _ = _synthetic_video(video)
    out = tmp_path / name
    res = reel.render_reel(
        video, _tracks(frames), _moments(), out,
        avatar_png=avatar, name="Dylan", player_code="US-K7QP", metrics=_metrics_for_reel(),
        quality="fast", export_clips=True,
    )
    return out, res


@pytestmark_ffmpeg
def test_reel_is_vertical_1080x1920(tmp_path):
    out, res = _render(tmp_path, None)
    info = _probe(out)
    st = info["streams"][0]
    assert (st["width"], st["height"]) == (1080, 1920)
    assert st["codec_name"] == "h264" and st["pix_fmt"] == "yuv420p"
    expected = reel.INTRO_S + 4.0 + reel.OUTRO_S
    assert float(info["format"]["duration"]) == pytest.approx(expected, abs=0.35)
    assert int(info["format"]["size"]) < 15 * 1024 * 1024
    data = out.read_bytes()
    assert 0 < data.find(b"moov") < data.find(b"mdat"), "falta +faststart"
    # clip individual exportado, también vertical
    assert len(res.clip_files) == 1
    cst = _probe(res.clip_files[0])["streams"][0]
    assert (cst["width"], cst["height"]) == (1080, 1920)


def _frame_at(path: Path, t: float) -> np.ndarray:
    cap = cv2.VideoCapture(str(path))
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
    ok, f = cap.read()
    cap.release()
    assert ok
    return f


def _count_color(frame_bgr: np.ndarray, rgb=MAGENTA_RGB, tol=60) -> int:
    target = np.array(rgb[::-1], dtype=np.int16)
    return int((np.abs(frame_bgr.astype(np.int16) - target).max(axis=2) < tol).sum())


@pytestmark_ffmpeg
def test_reel_includes_avatar_intro_when_png_present(tmp_path):
    from PIL import Image, ImageDraw

    png = tmp_path / "avatar.png"
    im = Image.new("RGBA", (400, 800), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((100, 60, 300, 760), 60, fill=MAGENTA_RGB + (255,))
    im.save(png)

    (tmp_path / "a").mkdir()
    with_png, _ = _render(tmp_path / "a", png)
    (tmp_path / "b").mkdir()
    without, _ = _render(tmp_path / "b", None)

    # la intro dura 1.5 s: el avatar ya está dentro (t=1.2) y NO aparece en el clip (t=3.0)
    n_intro = _count_color(_frame_at(with_png, 1.2))
    assert n_intro > 20_000, n_intro
    assert _count_color(_frame_at(with_png, 3.0)) < 500
    # sin PNG: placeholder, el reel se genera igual y no contiene el color
    assert _count_color(_frame_at(without, 1.2)) < 500


@pytestmark_ffmpeg
def test_stage_writes_highlights_and_reel_artifacts(tmp_path):
    video = tmp_path / "in.mp4"
    frames, _ = _synthetic_video(video, seconds=6.0)
    ctx = SimpleNamespace(
        artifacts={"tracks": _tracks(frames), "metrics": _metrics_for_reel(), "player_track_id": 7,
                   "timeline": _timeline(duration=6.0, sprint=(3.0, 24.0), jump=None, hustle=None), "shots": []},
        paths={"video": str(video)}, local_files=[], player={"display_name": "Dylan", "player_code": "US-K7QP"},
        workdir=tmp_path,
    )
    highlights.stage(ctx, quality="fast")
    hl = ctx.artifacts["highlights"]
    assert hl and set(hl[0]) == {"kind", "start_s", "end_s", "caption", "score", "clip_file"}
    assert (tmp_path / ctx.artifacts["reel_file"]).is_file() and (tmp_path / hl[0]["clip_file"]).is_file()
    assert ctx.artifacts["reel_file"] in ctx.local_files and hl[0]["clip_file"] in ctx.local_files
