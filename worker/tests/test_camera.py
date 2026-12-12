"""CS-048: estado de la cámara fija e ingreso de tramos, con cámara y Supabase falsos (sin red)."""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import json
import logging

import cv2
import numpy as np
import pytest

from usports import camera_status, live_source, segments

FPS = 10.0
SECRET_URL = "rtsp://admin:s3cr3to!@192.168.1.10:554/stream?token=abc123"


class FakeBucket:
    def __init__(self, name: str) -> None:
        self.name, self.uploads, self.removed = name, [], []

    def upload(self, path, data, options):
        self.uploads.append((path, data, options))

    def remove(self, paths):
        self.removed.extend(paths)


class FakeQuery:
    def __init__(self, log: list, table: str) -> None:
        self.log, self.table, self.row, self.where = log, table, None, None

    def update(self, row):
        self.row = row
        return self

    def eq(self, column, value):
        self.where = (column, value)
        return self

    def execute(self):
        self.log.append((self.table, self.row, self.where))


class FakeClient:
    """Forma mínima de `supabase.Client`: `table(...)` y `storage.from_(...)`."""

    def __init__(self) -> None:
        self.updates: list = []
        self.buckets: dict[str, FakeBucket] = {}
        self.storage = self

    def table(self, name):
        return FakeQuery(self.updates, name)

    def from_(self, name):
        return self.buckets.setdefault(name, FakeBucket(name))

    def uploads(self, bucket):
        return self.from_(bucket).uploads


class FakeClock:
    def __init__(self, now: float = 100.0) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


class DeadCap:
    """Cámara que no abre."""

    def isOpened(self):
        return False

    def release(self):
        pass


def mp4_camera(tmp_path, seconds: float, clock: FakeClock):
    """Un MP4 leído como si fuera un stream (una sola pasada, sin esperar)."""
    path = str(tmp_path / "camara.mp4")
    writer = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), FPS, (64, 48))
    for i in range(int(seconds * FPS)):
        writer.write(np.full((48, 64, 3), i % 255, np.uint8))
    writer.release()
    for i, (_, frame) in enumerate(live_source.frames(path, loop=False, pace=False)):
        clock.now = 100.0 + i / FPS
        yield clock.now, frame


def run_now(fn):
    fn()


def test_records_ordered_segments_from_camera_source(tmp_path):
    client, clock, work = FakeClient(), FakeClock(), tmp_path / "work"
    work.mkdir()
    store = segments.SegmentStore(client, record=True, segment_s=1.0, submit=run_now, wall=clock, tmp_dir=work)

    seen = sum(1 for _ in store.record_from("demo-court", mp4_camera(tmp_path, 2.5, clock)))

    assert seen == 25  # los cuadros siguen su camino al tracker
    got = store.pending("demo-court")
    assert [round(s.t0, 1) for s in got] == [100.0, 101.0, 102.0]
    assert all(isinstance(s.data, bytes) and s.data for s in got)
    uploads = client.uploads("videos")
    assert [u[0] for u in uploads] == [s.path for s in got]
    assert all(p.startswith("courts/demo-court/segments/") and p.endswith(".mp4") for p, _, _ in uploads)
    assert all(o["content-type"] == "video/mp4" for _, _, o in uploads)
    assert list(work.iterdir()) == []  # no queda video en disco
    for n, segment in enumerate(got):  # cada tramo conserva el ritmo real de la cámara, también el primero
        clip = tmp_path / f"tramo{n}.mp4"
        clip.write_bytes(segment.data)
        cap = cv2.VideoCapture(str(clip))
        assert cap.get(cv2.CAP_PROP_FPS) == pytest.approx(FPS, abs=0.5)
        cap.release()

    # el mismo ingreso ordena tramos que llegan tarde (estación de respaldo, CS-055)
    store.add_segment("demo-court", 99.0, b"tarde", content_type="video/webm")
    assert [s.t0 for s in store.pending("demo-court")][0] == 99.0
    assert store.pending("demo-court")[0].path.endswith(".webm")

    first = store.take("demo-court")
    assert first.t0 == 99.0
    store.done(first)
    assert client.from_("videos").removed == [first.path]  # se borra después de procesarse
    store.close()
    assert sorted(client.from_("videos").removed) == sorted(u[0] for u in client.uploads("videos"))
    assert store.pending("demo-court") == []


def test_segments_off_by_default_never_write_video(tmp_path):
    client, clock, work = FakeClient(), FakeClock(), tmp_path / "work"
    work.mkdir()
    store = segments.SegmentStore(client, segment_s=1.0, submit=run_now, wall=clock, tmp_dir=work)

    seen = sum(1 for _ in store.record_from("demo-court", mp4_camera(tmp_path, 2.5, clock)))
    store.add_segment("demo-court", 5.0, [np.zeros((48, 64, 3), np.uint8)])

    assert seen == 25
    assert client.uploads("videos") == []
    assert list(work.iterdir()) == []
    assert [s.t0 for s in store.pending("demo-court")] == [5.0]  # el ingreso sigue en memoria
    assert store.pending("demo-court")[0].path is None

    parser = argparse.ArgumentParser()
    segments.add_arguments(parser)
    assert parser.parse_args([]).record_segments is False
    assert parser.parse_args(["--record-segments"]).record_segments is True


def test_camera_status_reports_human_error():
    client, clock = FakeClient(), FakeClock()
    wall = lambda: datetime(2026, 12, 12, 18, 0, tzinfo=timezone.utc)  # noqa: E731
    monitor = camera_status.CameraMonitor("demo-court", client, clock=clock, now=wall)

    monitor.tick()
    table, row, where = client.updates[-1]
    assert (table, where) == ("courts", ("id", "demo-court"))
    status = row["camera_status"]
    assert set(status) == {"connected", "fps", "latency_ms", "last_frame_at", "error"}
    assert status["connected"] is False and status["last_frame_at"] is None
    assert status["error"] == camera_status.NEVER_CONNECTED

    def frames():
        for i in range(30):
            clock.now = 100.0 + i / FPS
            yield clock.now, np.zeros((48, 64, 3), np.uint8)

    for _ in monitor.watch(frames()):
        clock.now += 0.02  # lo que tarda quien consume el cuadro
    clock.now = 105.0 - 2.0
    monitor.tick()
    assert len(client.updates) == 1  # el latido es cada 5 s, no en cada llamada
    clock.now = 105.0
    monitor.tick()
    status = client.updates[-1][1]["camera_status"]
    assert status["connected"] is True and status["error"] is None
    assert status["fps"] == pytest.approx(FPS, abs=0.5)
    assert status["latency_ms"] == 20
    assert status["last_frame_at"] == "2026-12-12T18:00:00+00:00"

    thumbs = client.uploads("worker")
    assert [(p, o["content-type"]) for p, _, o in thumbs] == [("courts/demo-court/thumb.jpg", "image/jpeg")]
    assert thumbs[0][1][:2] == b"\xff\xd8"  # JPEG

    clock.now = 112.0  # sin cuadros desde hace más de 3 s
    monitor.tick()
    status = client.updates[-1][1]["camera_status"]
    assert status["connected"] is False and status["fps"] == 0
    assert status["error"] == camera_status.LOST
    assert len(client.uploads("worker")) == 1  # sin señal no se sube miniatura

    clock.now = 140.0
    for _ in monitor.watch(iter([(140.0, np.zeros((48, 64, 3), np.uint8))])):
        pass
    monitor.tick()
    assert len(client.uploads("worker")) == 2  # otra miniatura pasados 30 s


def test_camera_credentials_never_leave_config(monkeypatch, caplog):
    monkeypatch.setenv("COURT_CAMERAS", json.dumps({"demo-court": SECRET_URL}))
    source = camera_status.camera_source("demo-court", camera_status.CameraSettings(_env_file=None))
    assert source == SECRET_URL

    client = FakeClient()
    monitor = camera_status.CameraMonitor("demo-court", client)
    caplog.set_level(logging.DEBUG)
    with pytest.raises(ConnectionError):
        for _ in monitor.watch(
            live_source.frames(source, opener=lambda s: DeadCap(), sleep=lambda s: None, max_failures=1)
        ):
            pass
    monitor.tick()

    public = caplog.text + json.dumps(client.updates)
    assert "192.168.1.10" in caplog.text  # el aviso sigue siendo útil
    for secret in ("s3cr3to", "admin", "abc123"):
        assert secret not in public
    assert camera_status.redact_source(SECRET_URL) == "rtsp://192.168.1.10:554/stream"
    assert camera_status.redact_source("0") == "0"
