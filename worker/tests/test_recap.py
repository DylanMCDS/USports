import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from usports import recap as recap_mod
from usports.contracts import AvatarSpec, Highlight, Recap, SessionMetrics

FIX = Path(__file__).parent / "fixtures"


def _load(name):
    return json.loads((FIX / name).read_text())


@pytest.fixture
def metrics():
    return SessionMetrics.model_validate(_load("session_metrics.json"))


@pytest.fixture
def avatar():
    return AvatarSpec.model_validate(_load("avatar_spec.json"))


@pytest.fixture
def highlights():
    return [Highlight.model_validate(h) for h in _load("highlights.json")]


class FakeClient:
    def __init__(self, payload=None, error=None, stop_reason="end_turn"):
        self.calls = []
        self._payload, self._error, self._stop = payload, error, stop_reason
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        self.calls.append(kwargs)
        if self._error:
            raise self._error
        text = self._payload if isinstance(self._payload, str) else json.dumps(self._payload)
        return SimpleNamespace(stop_reason=self._stop, content=[SimpleNamespace(type="text", text=text)])


def _good(metrics):
    badges = recap_mod.compute_badges(metrics)
    return {
        "title": "Noche de cancha",
        "headline": "Corriste 2.2 km en 19 minutos y llegaste a 21.4 km/h.",
        "bullets": [
            "Metiste 14 sprints con una velocidad máxima de 21.4 km/h.",
            "Saltaste 23 veces y tu mejor salto fue de 58 cm.",
            "Pasaste el 46 % del tiempo cerca del aro.",
        ],
        "badges": [{"id": b.id, "label": "Etiqueta " + b.label, "emoji_free_icon": b.emoji_free_icon} for b in badges],
        "coach_tip": "Guarda energía para el último cuarto.",
    }


def test_recap_uses_only_given_numbers(metrics, avatar, highlights):
    client = FakeClient(_good(metrics))
    out = recap_mod.make_recap(metrics, avatar, highlights, client=client)
    assert isinstance(out, Recap)
    assert out.title == "Noche de cancha"
    kw = client.calls[0]
    assert kw["model"] == "claude-opus-5-5"
    assert kw["output_config"]["format"]["type"] == "json_schema"
    assert kw["output_config"]["effort"] == "low"
    assert kw["fallbacks"] == "default"
    assert kw["betas"] == ["server-side-fallback-2026-07-01"]
    assert "temperature" not in kw and "thinking" not in kw
    schema_txt = json.dumps(kw["output_config"]["format"]["schema"])
    for banned in ("minLength", "maxLength", "maxItems", "multipleOf", "pattern", "$schema", "$id"):
        assert banned not in schema_txt

    # número inventado -> plantilla local
    bad = _good(metrics)
    bad["bullets"][0] = "Metiste 37 sprints, 23 más que un partido promedio."
    out2 = recap_mod.make_recap(metrics, avatar, highlights, client=FakeClient(bad))
    assert out2.title != "Noche de cancha"
    assert recap_mod.numbers_ok(out2, metrics, highlights)
    assert not recap_mod.numbers_ok(Recap.model_validate(bad), metrics, highlights)


def test_badges_computed_deterministically(metrics):
    ids = [b.id for b in recap_mod.compute_badges(metrics)]
    assert ids == [b.id for b in recap_mod.compute_badges(metrics)]
    assert "resortes" in ids and "gatillo" in ids
    assert "turbo" not in ids and "motor" not in ids and "incansable" not in ids
    fast = metrics.model_copy(update={"top_speed_kmh": 27.0, "distance_m": 3500.0, "on_court_s": 2000, "max_jump_cm": 40, "shots_estimated": 5})
    fbadges = recap_mod.compute_badges(fast)
    assert {"turbo", "motor", "incansable"} <= {b.id for b in fbadges}
    assert len(fbadges) <= 4
    for b in fbadges:
        assert b.emoji_free_icon.replace("-", "").replace("_", "").isalnum()


def test_badges_in_recap_come_from_code(metrics, avatar, highlights):
    payload = _good(metrics)
    payload["badges"] = [{"id": "inventado", "label": "Falso", "emoji_free_icon": "star"}]
    out = recap_mod.make_recap(metrics, avatar, highlights, client=FakeClient(payload))
    assert [b.id for b in out.badges] == [b.id for b in recap_mod.compute_badges(metrics)]


def test_falls_back_to_template_on_api_error(metrics, avatar, highlights):
    for client in (
        FakeClient(error=RuntimeError("boom")),
        FakeClient(_good(metrics), stop_reason="refusal"),
        FakeClient("no es json"),
    ):
        out = recap_mod.make_recap(metrics, avatar, highlights, client=client)
        assert isinstance(out, Recap) and len(out.bullets) == 3
        assert recap_mod.numbers_ok(out, metrics, highlights)


def test_number_words_checked(metrics, highlights):
    r = Recap.model_validate(_good(metrics))
    ok = r.model_copy(update={"coach_tip": "Cierra con catorce sprints."})
    bad = r.model_copy(update={"coach_tip": "Hiciste diez sprints más."})
    assert recap_mod.numbers_ok(ok, metrics, highlights)
    assert not recap_mod.numbers_ok(bad, metrics, highlights)


def test_pydantic_failure_falls_back(metrics, avatar, highlights):
    payload = _good(metrics)
    payload["title"] = "x" * 61
    out = recap_mod.make_recap(metrics, avatar, highlights, client=FakeClient(payload))
    assert out.title == "Tu sesión en cancha"


def test_missing_api_key_uses_template(metrics, avatar, highlights, monkeypatch):
    monkeypatch.setattr(recap_mod, "get_settings", lambda: SimpleNamespace(anthropic_api_key=""))
    out = recap_mod.make_recap(metrics, avatar, highlights)
    assert out.title == "Tu sesión en cancha"


def test_common_basketball_phrases_pass(metrics, highlights):
    r = Recap.model_validate(_good(metrics))
    for tip in ("Dominaste desde la línea de tres.", "Fuiste uno de los más rápidos.", "Un tiro de dos y un triple."):
        assert recap_mod.numbers_ok(r.model_copy(update={"coach_tip": tip}), metrics, highlights)
    bad = r.model_copy(update={"coach_tip": "Hiciste veinte sprints."})
    assert not recap_mod.numbers_ok(bad, metrics, highlights)


def test_template_passes_when_three_zone_largest(metrics, highlights):
    m = metrics.model_copy(update={"zones": metrics.zones.model_copy(update={"paint": 0.1, "midrange": 0.2, "three": 0.7})})
    out = recap_mod.template_recap(m, highlights)
    assert "línea de tres" in out.bullets[2]
    assert recap_mod.numbers_ok(out, m, highlights)


# --- CS-037: insignias con umbrales exactos ------------------------------------
_QUIET = {"top_speed_kmh": 10.0, "max_jump_cm": 10.0, "distance_m": 100.0, "shots_estimated": 0,
          "on_court_s": 60, "sprints": 0, "jumps": 0}

# (id, métrica, valor que NO da la insignia, valor que SÍ la da, regla)
_EDGES = [
    ("turbo", "top_speed_kmh", 25.0, 25.1, "Más de 25 km/h"),
    ("resortes", "max_jump_cm", 50.0, 50.1, "Salto de más de 50 cm"),
    ("motor", "distance_m", 3000.0, 3000.1, "Más de 3 km"),
    ("gatillo", "shots_estimated", 9, 10, "10 tiros o más"),
    ("incansable", "on_court_s", 1800, 1801, "Más de 30 min en cancha"),
    ("rayo", "sprints", 14, 15, "15 sprints o más"),
    ("volador", "jumps", 29, 30, "30 saltos o más"),
]


def _quiet(metrics, **changes):
    return metrics.model_copy(update={**_QUIET, **changes})


def _ids(m):
    return [b.id for b in recap_mod.compute_badges(m)]


@pytest.mark.parametrize("badge_id,field,below,at,rule", _EDGES)
def test_awards_each_badge_at_its_threshold(metrics, badge_id, field, below, at, rule):
    assert _ids(_quiet(metrics)) == []
    assert _ids(_quiet(metrics, **{field: at})) == [badge_id]
    rules = {r.id: r for r in recap_mod.BADGE_RULES}
    assert rules[badge_id].rule == rule


@pytest.mark.parametrize("badge_id,field,below,at,rule", _EDGES)
def test_does_not_award_just_below_threshold(metrics, badge_id, field, below, at, rule):
    assert badge_id not in _ids(_quiet(metrics, **{field: below}))


def test_null_metric_awards_nothing(metrics):
    nulls = {"top_speed_kmh": None, "max_jump_cm": None, "shots_estimated": None, "jumps": None}
    assert _ids(_quiet(metrics, **nulls)) == []
    # una métrica no medida no impide premiar las medidas
    assert _ids(_quiet(metrics, **nulls, sprints=15)) == ["rayo"]


def test_full_recap_with_unmeasured_metrics(avatar, highlights):
    m = SessionMetrics.model_validate(_load("session_metrics_unmeasured.json"))
    r = recap_mod.template_recap(m, highlights)
    text = " ".join([r.title, r.headline, *r.bullets, r.coach_tip])
    assert "None" not in text and "nan" not in text
    assert "0 km/h" not in text and "0 cm" not in text and "0 saltos" not in text and "0 veces" not in text
    assert "no se pudo medir" in text
    assert recap_mod.numbers_ok(r, m, highlights)
    # el camino con Claude (pide los hechos con null) tampoco debe romper
    client = FakeClient(error=RuntimeError("sin red"))
    assert recap_mod.make_recap(m, avatar, highlights, client=client).bullets == r.bullets
    facts = recap_mod._facts(m, avatar, highlights, [])
    assert facts["metrics"]["top_speed_kmh"] is None
