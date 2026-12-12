"""CS-034: el ejemplo real corre por track -> identify -> metrics -> highlights -> recap con números plausibles."""

import json
import time
from pathlib import Path
from types import SimpleNamespace

import pytest

from usports import budget, highlights, identify, metrics
from usports.contracts import Recap, SessionMetrics
from usports.example import EXAMPLE_DIR, recap_from_template, stage_from_bundle

CAL = {k: v for k, v in json.loads((EXAMPLE_DIR / "corners.json").read_text()).items() if k != "demo_data"}


class _Storage:
    def get_row(self, table, row_id):
        return {"calibration": CAL}


@pytest.fixture(scope="module")
def run(tmp_path_factory):
    wd = tmp_path_factory.mktemp("example")
    ctx = SimpleNamespace(
        artifacts={}, report=lambda f: None, workdir=wd, local_files=[], storage=_Storage(), time_left=lambda: 250.0,
        session_id="s", player_id="p", session={"court_id": "c"},
        paths={"video": EXAMPLE_DIR / "video.mp4", "selfie": EXAMPLE_DIR / "photo.jpg"},
        player={"avatar_spec": json.loads((EXAMPLE_DIR / "avatar_spec.json").read_text()), "selfie_path": "x"},
    )
    times = {}
    for name, fn in [("track", stage_from_bundle), ("identify", identify.stage), ("metrics", metrics.stage),
                     ("highlights", highlights.stage), ("recap", recap_from_template)]:
        t0 = time.perf_counter()
        fn(ctx)
        times[name] = time.perf_counter() - t0
    return ctx.artifacts, times


def test_example_video_produces_plausible_summary(run):
    art, _ = run
    m = SessionMetrics.model_validate(art["metrics"])
    assert 8 <= m.top_speed_kmh <= 35
    assert 1.0 <= m.distance_m / m.on_court_s <= 8.0  # m/s promedio en cancha
    assert len(art["highlights"]) == 3
    Recap.model_validate(art["recap"])


def test_example_identifies_the_right_player(run):
    art, _ = run
    annotated = json.loads((EXAMPLE_DIR / "tracks.json").read_text())["target_track_ids"]
    assert art["match"]["confirmed"] is True
    assert art["player_track_id"] in annotated
    assert art["target_track_ids"] == annotated


def test_processing_time_is_within_budget(run):
    _, times = run
    # las etapas con trabajo real (sin el track de ejemplo) caben en lo que deja el tracking dentro de los 300 s
    assert sum(times.values()) < budget.RESERVE_S
