"""CS-055: estación de respaldo (celular o laptop como cámara fija), con bucket falso: sin red."""

from __future__ import annotations

import itertools

import cv2
import numpy as np

from usports import segments, station_source

FPS = 10.0
COURT = "demo-court"


def webm_like_clip(tmp_path, n_frames: int, value: int) -> bytes:
    """Un archivo de video pequeño (MJPG/AVI: lo que OpenCV escribe sin códecs extra)."""
    path = tmp_path / f"clip{value}.avi"
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), FPS, (64, 48))
    for _ in range(n_frames):
        writer.write(np.full((48, 64, 3), value, np.uint8))
    writer.release()
    data = path.read_bytes()
    path.unlink()
    return data


class FakeBucket:
    def __init__(self, files: dict[str, bytes]) -> None:
        self.files, self.removed = dict(files), []

    def list(self, path: str):
        prefix = path.rstrip("/") + "/"
        return [{"name": k[len(prefix) :]} for k in sorted(self.files) if k.startswith(prefix)]

    def download(self, path: str) -> bytes:
        return self.files[path]

    def remove(self, paths: list[str]) -> None:
        for p in paths:
            self.files.pop(p, None)
        self.removed.extend(paths)


def path_for(t0_s: float, ext: str = "avi") -> str:
    return f"courts/{COURT}/station/{int(round(t0_s * 1000))}.{ext}"


def run(bucket, tmp_path, **kw):
    store = segments.SegmentStore()
    kw.setdefault("sleep", lambda _s: None)
    kw.setdefault("idle_polls", 1)
    out = list(station_source.frames(COURT, bucket, store=store, tmp_dir=tmp_path, pace=False, **kw))
    return out, store


def test_station_source_yields_frames_in_segment_order(tmp_path):
    # llegan desordenados al bucket: el primero en subirse es el más nuevo
    bucket = FakeBucket(
        {
            path_for(102.0): webm_like_clip(tmp_path, 3, 200),
            path_for(100.0): webm_like_clip(tmp_path, 3, 20),
            path_for(101.0): webm_like_clip(tmp_path, 3, 120),
        }
    )
    out, _ = run(bucket, tmp_path)

    assert len(out) == 9
    ts = [t for t, _ in out]
    assert ts == sorted(ts) and len(set(ts)) == 9  # reloj monotónico, como live_source
    means = [int(f.mean()) for _, f in out]
    assert means[0] < 60 < means[3] < 160 < means[6]  # tramo 100, luego 101, luego 102
    assert all(f.shape == (48, 64, 3) for _, f in out)


def test_station_source_deletes_read_segments(tmp_path):
    files = {path_for(100.0): webm_like_clip(tmp_path, 2, 50), path_for(101.0): webm_like_clip(tmp_path, 2, 90)}
    bucket = FakeBucket(files)
    out, store = run(bucket, tmp_path)

    assert len(out) == 4
    assert bucket.removed == [path_for(100.0), path_for(101.0)]  # se borra cada tramo después de leerlo
    assert bucket.files == {}
    assert store.pending(COURT) == []  # y no se queda nada pendiente en el ingreso
    assert list(tmp_path.iterdir()) == []  # ni video en disco


def test_station_source_uses_the_shared_segment_intake(tmp_path):
    bucket = FakeBucket({path_for(100.0): webm_like_clip(tmp_path, 2, 50)})
    added = []

    class SpyStore(segments.SegmentStore):
        def add_segment(self, court_id, t0, data, **kw):
            added.append((court_id, t0, kw.get("content_type")))
            return super().add_segment(court_id, t0, data, **kw)

    list(station_source.frames(COURT, bucket, store=SpyStore(), tmp_dir=tmp_path, pace=False, sleep=lambda _s: None, idle_polls=1))
    assert added == [(COURT, 100.0, "video/x-msvideo")]  # t0 sale del nombre, en segundos epoch


def test_station_source_waits_and_skips_a_bad_segment(tmp_path):
    bucket = FakeBucket({path_for(100.0): b"no es un video", path_for(101.0): webm_like_clip(tmp_path, 2, 90)})
    sleeps: list[float] = []
    out, _ = run(bucket, tmp_path, sleep=sleeps.append, idle_polls=2)

    assert len(out) == 2  # el tramo roto se descarta sin tumbar la fuente
    assert path_for(100.0) in bucket.removed  # y tampoco queda en el bucket
    assert sleeps == [station_source.POLL_S]  # el segundo sondeo vacío ya corta


def test_parse_station_source():
    assert station_source.parse_station("station:demo-court") == "demo-court"
    assert station_source.parse_station("rtsp://x/y") is None
    assert station_source.parse_station("0") is None
    assert station_source.parse_station("station:") is None
    assert station_source.parse_station("station:../etc") is None


def test_frames_is_infinite_by_default_shape(tmp_path):
    bucket = FakeBucket({})
    gen = station_source.frames(COURT, bucket, store=segments.SegmentStore(), tmp_dir=tmp_path, sleep=lambda _s: None)
    assert list(itertools.islice(gen, 0)) == []  # no se queda pegado al crearse
