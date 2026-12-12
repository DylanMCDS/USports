import json
import subprocess
from pathlib import Path

import pytest

from usports.contracts import AvatarSpec, CourtCalibration, Tracks

EX = Path(__file__).resolve().parent.parent / "example"
FILES = ["photo.jpg", "video.mp4", "corners.json", "avatar_spec.json", "tracks.json", "LICENSE.md", "manifest.json"]


def _load(name):
    return json.loads((EX / name).read_text())


def test_example_bundle_is_complete_and_valid():
    for f in FILES:
        assert (EX / f).is_file() and (EX / f).stat().st_size > 0, f
    assert (EX / "video.mp4").stat().st_size <= 50 * 1024 * 1024
    AvatarSpec.model_validate(_load("avatar_spec.json"))
    tracks = Tracks.model_validate(_load("tracks.json"))
    assert tracks.frames and tracks.target_track_ids
    corners = _load("corners.json")
    assert corners["demo_data"] is True
    CourtCalibration.model_validate({k: v for k, v in corners.items() if k != "demo_data"})
    manifest = _load("manifest.json")
    assert manifest["demo_data"] is True
    for f in FILES:
        if f not in ("manifest.json",):
            assert f in manifest["assets"], f


def test_example_assets_declare_license():
    manifest = _load("manifest.json")
    lic = (EX / "LICENSE.md").read_text()
    assert len(lic) > 80
    for name, meta in manifest["assets"].items():
        assert meta.get("license"), name
        assert meta.get("origin") in ("synthetic", "licensed", "permission"), name
    assert manifest["license_file"] == "LICENSE.md"


def test_corners_are_inside_first_frame():
    corners = CourtCalibration.model_validate({k: v for k, v in _load("corners.json").items() if k != "demo_data"})
    for c in corners.corners:
        assert 0 <= c.x <= 1 and 0 <= c.y <= 1
    xs = [c.x for c in corners.corners]
    ys = [c.y for c in corners.corners]
    assert max(xs) - min(xs) > 0.3 and max(ys) - min(ys) > 0.2
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,duration",
         "-of", "json", str(EX / "video.mp4")], capture_output=True, text=True, check=True)
    st = json.loads(out.stdout)["streams"][0]
    assert int(st["width"]) > 0 and int(st["height"]) > 0
    tracks = Tracks.model_validate(_load("tracks.json"))
    assert (tracks.width, tracks.height) == (int(st["width"]), int(st["height"]))
    assert float(st["duration"]) >= tracks.frames[-1].t


def test_example_player_moves_at_human_speeds():
    """CS-059: el jugador anotado se mueve lo bastante rápido para un resumen plausible (8-35 km/h, 1-8 m/s)."""
    from usports.contracts import SessionMetrics  # noqa: F401
    from usports.metrics import compute_metrics

    cal = CourtCalibration.model_validate({k: v for k, v in _load("corners.json").items() if k != "demo_data"})
    tracks = Tracks.model_validate(_load("tracks.json"))
    m = compute_metrics(tracks, list(tracks.target_track_ids), cal, None)
    assert 8 <= m.top_speed_kmh <= 35
    assert 1.0 <= m.distance_m / m.on_court_s <= 8.0
