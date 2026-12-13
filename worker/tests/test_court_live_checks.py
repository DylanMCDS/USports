"""CS-073: el vivo solo lee check-ins recientes y revisa la calibración al arrancar. Sin red ni modelos."""

from datetime import datetime, timedelta, timezone
import importlib.util
import logging
from pathlib import Path
import sys

from usports import court, tracking
from usports.contracts import CourtCalibration

_spec = importlib.util.spec_from_file_location("court_live", Path(__file__).resolve().parent.parent / "scripts" / "court_live.py")
court_live = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(court_live)

GOOD = [(0.1, 0.9), (0.9, 0.9), (0.7, 0.4), (0.3, 0.4)]


class FakeClient:
    """Registra los filtros que recibe la consulta y devuelve filas fijas."""

    def __init__(self, rows):
        self.rows, self.filters = rows, []

    def table(self, name):
        return self

    def select(self, *cols):
        return self

    def eq(self, col, value):
        self.filters.append(("eq", col, value))
        return self

    def in_(self, col, values):
        self.filters.append(("in", col, list(values)))
        return self

    def gte(self, col, value):
        self.filters.append(("gte", col, value))
        return self

    def execute(self):
        self.data = self.rows
        return self


def calibration(corners, placeholder=False):
    return CourtCalibration.model_validate(
        {"corners": [{"x": x, "y": y} for x, y in corners], "width_m": 6, "length_m": 5, "placeholder": placeholder}
    )


def row(code):
    return {"status": "checked_in", "players": {"player_code": code, "display_name": "Ana", "avatar_spec": None}}


def test_checkin_reader_filters_last_three_hours():
    client = FakeClient([])
    court_live.checkin_reader(client, "demo-court")()
    [since] = [v for op, col, v in client.filters if op == "gte" and col == "started_at"] or [None]
    assert since is not None, client.filters
    age = datetime.now(timezone.utc) - datetime.fromisoformat(since)
    assert timedelta(hours=3) - timedelta(seconds=5) < age < timedelta(hours=3, seconds=5)
    assert ("eq", "court_id", "demo-court") in client.filters


def test_checkin_reader_dedupes_player_code():
    client = FakeClient([row("USP-0001"), row("USP-0001"), row("USP-0002")])
    out = court_live.checkin_reader(client, "demo-court")()
    assert [c["player_code"] for c in out] == ["USP-0001", "USP-0002"]


def test_check_calibration_flags_wrong_corner_order():
    assert court.check_calibration(calibration(GOOD)) == []
    mirrored = [GOOD[1], GOOD[0], GOOD[3], GOOD[2]]
    upside_down = [GOOD[3], GOOD[2], GOOD[1], GOOD[0]]
    for corners in (mirrored, upside_down):
        assert any("orden" in w for w in court.check_calibration(calibration(corners)))
    assert any("placeholder" in w for w in court.check_calibration(calibration(GOOD, placeholder=True)))


def test_check_calibration_flags_non_convex_or_tiny():
    bowtie = [GOOD[0], GOOD[1], GOOD[3], GOOD[2]]
    assert any("convexo" in w for w in court.check_calibration(calibration(bowtie)))
    tiny = [(0.5, 0.52), (0.52, 0.52), (0.52, 0.5), (0.5, 0.5)]
    assert any("3 %" in w for w in court.check_calibration(calibration(tiny)))


def test_court_live_logs_calibration_warnings_at_start(monkeypatch, caplog):
    monkeypatch.setattr(sys, "argv", ["court_live.py", "--court", "demo-court", "--source", "x.mp4", "--dry-run"])
    monkeypatch.setattr(tracking, "pick_device", lambda: "cpu")
    monkeypatch.setattr(tracking, "UltralyticsPose", lambda *a: None)
    monkeypatch.setattr(court_live, "open_frames", lambda *a: iter(()))
    caplog.set_level(logging.INFO, logger="court_live")
    court_live.main()  # el aviso no bloquea: main termina solo al acabarse la fuente
    records = [r for r in caplog.records if r.name == "court_live"]
    assert any(r.levelno == logging.WARNING and "placeholder" in r.getMessage() for r in records)
    assert any("ancho=15 m largo=14 m" in r.getMessage() for r in records)
