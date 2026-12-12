"""court_live.py elige la fuente de cuadros: `station:<courtId>` lee la estación; lo demás, live_source."""

import importlib.util
from pathlib import Path

import pytest

from usports import live_source, station_source

_spec = importlib.util.spec_from_file_location("court_live", Path(__file__).resolve().parent.parent / "scripts" / "court_live.py")
court_live = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(court_live)


def test_station_source_reads_the_court_bucket(monkeypatch):
    seen = {}
    monkeypatch.setattr(station_source, "frames", lambda court, bucket: seen.update(court=court, bucket=bucket) or iter(()))
    court_live.open_frames("station:demo-court", lambda: "BUCKET")
    assert seen == {"court": "demo-court", "bucket": "BUCKET"}


def test_other_sources_do_not_touch_storage(monkeypatch):
    monkeypatch.setattr(live_source, "frames", lambda src: iter([src]))
    def no_bucket():
        raise AssertionError("no debe pedir el bucket")
    assert list(court_live.open_frames("0", no_bucket)) == ["0"]
    assert list(court_live.open_frames("rtsp://x/y", no_bucket)) == ["rtsp://x/y"]


def test_invalid_station_is_rejected():
    with pytest.raises(SystemExit):
        court_live.open_frames("station:../etc", lambda: "BUCKET")
