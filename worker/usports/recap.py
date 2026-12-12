"""CS-012: recap narrado con Claude, badges deterministas y plantilla local."""

from __future__ import annotations

import json
import logging
import operator
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from .settings import get_settings
from .contracts import AvatarSpec, Badge, Highlight, Recap, SessionMetrics

log = logging.getLogger(__name__)

MODEL = "claude-opus-5-5"
BETA = "server-side-fallback-2026-07-01"
SCHEMA_PATH = Path(__file__).resolve().parents[2] / "contracts" / "recap.schema.json"

_STRIP = {
    "minLength", "maxLength", "pattern", "format", "minimum", "maximum",
    "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "maxItems", "uniqueItems",
    "$schema", "$id",
}

SYSTEM_PROMPT = (
    "Eres el narrador de una app deportiva en español (tono de Strava o Nike Run Club): "
    "cercano, motivador, directo, sin emojis. Escribe el recap de una sesión de baloncesto. "
    "Usa EXCLUSIVAMENTE los números del JSON de entrada; nunca inventes, compares con promedios "
    "ni estimes cifras nuevas. Distancia en km con un decimal, tiempo en minutos enteros. "
    "Las métricas son estimaciones por visión. Un valor null significa «no medido»: nunca lo cuentes como 0 ni lo inventes; omítelo o di que no se midió. En 'badges' devuelve exactamente los badges dados "
    "(mismo id e icono) y solo redacta su label (máx. 30 caracteres). "
    "title máx. 60, headline máx. 140, 3 bullets máx. 160, coach_tip máx. 200 caracteres."
)


def claude_schema(schema: Any) -> Any:
    """Quita palabras clave no soportadas por structured outputs; const -> enum."""
    if isinstance(schema, list):
        return [claude_schema(s) for s in schema]
    if not isinstance(schema, dict):
        return schema
    out: dict[str, Any] = {}
    for k, v in schema.items():
        if k in _STRIP:
            continue
        if k == "minItems" and v > 1:
            continue
        if k == "const":
            out["enum"] = [v]
            continue
        if k == "properties":
            out[k] = {n: claude_schema(s) for n, s in v.items()}
        else:
            out[k] = claude_schema(v)
    return out


# --- Badges -------------------------------------------------------------------
@dataclass(frozen=True)
class BadgeRule:
    """Regla declarativa: `metric op threshold`. `rule` es el texto que muestra la UI (CS-041)."""

    id: str
    icon: str
    label: str
    metric: str
    op: Callable[[float, float], bool]
    threshold: float
    rule: str

    def applies(self, metrics: SessionMetrics) -> bool:
        value = getattr(metrics, self.metric)
        return value is not None and self.op(value, self.threshold)  # None = no medido: sin insignia


# El orden es la prioridad; máximo 4 insignias.
BADGE_RULES: tuple[BadgeRule, ...] = (
    BadgeRule("turbo", "bolt", "Turbo", "top_speed_kmh", operator.gt, 25, "Más de 25 km/h"),
    BadgeRule("resortes", "arrow-up", "Resortes", "max_jump_cm", operator.gt, 50, "Salto de más de 50 cm"),
    BadgeRule("motor", "route", "Motor", "distance_m", operator.gt, 3000, "Más de 3 km"),
    BadgeRule("gatillo", "target", "Gatillo", "shots_estimated", operator.ge, 10, "10 tiros o más"),
    BadgeRule("incansable", "timer", "Incansable", "on_court_s", operator.gt, 30 * 60, "Más de 30 min en cancha"),
    BadgeRule("rayo", "bolt", "Rayo", "sprints", operator.ge, 15, "15 sprints o más"),
    BadgeRule("volador", "wind", "Volador", "jumps", operator.ge, 30, "30 saltos o más"),
)


def compute_badges(metrics: SessionMetrics) -> list[Badge]:
    out = [Badge(id=r.id, label=r.label, emoji_free_icon=r.icon) for r in BADGE_RULES if r.applies(metrics)]
    return out[:4]


# --- Verificación de números --------------------------------------------------
_NUM = re.compile(r"\d+(?:[.,]\d+)?")


# uno/dos/tres quedan fuera: son español de baloncesto normal ("línea de tres", "uno de los más rápidos").
_WORDS = {w: i for i, w in {0: "cero", 4: "cuatro", 5: "cinco", 6: "seis", 7: "siete", 8: "ocho",
          9: "nueve", 10: "diez", 11: "once", 12: "doce", 13: "trece", 14: "catorce", 15: "quince",
          16: "dieciséis", 17: "diecisiete", 18: "dieciocho", 19: "diecinueve", 20: "veinte"}.items()}
_WORDS.update({"treinta": 30, "cuarenta": 40, "cincuenta": 50, "sesenta": 60, "setenta": 70,
               "ochenta": 80, "noventa": 90, "cien": 100})


def _allowed_values(m: SessionMetrics, highlights: list[Highlight]) -> list[float]:
    measured = [m.top_speed_kmh, m.jumps, m.max_jump_cm, m.shots_estimated]  # None = no medido: no vale como número
    vals = [
        m.duration_s, m.on_court_s, m.distance_m, m.avg_speed_kmh, m.sprints,
        *(v for v in measured if v is not None),
        m.duration_s / 60, m.on_court_s / 60, m.distance_m / 1000,
        m.zones.paint * 100, m.zones.midrange * 100, m.zones.three * 100,
        m.zones.paint, m.zones.midrange, m.zones.three, len(highlights),
    ]
    for h in highlights:  # Claude solo recibe el caption de cada highlight
        vals += [float(x.replace(",", ".")) for x in _NUM.findall(h.caption)]
    return vals


def _matches(n: str, allowed: list[float]) -> bool:
    n = n.replace(",", ".")
    decimals = len(n.split(".")[1]) if "." in n else 0
    x = float(n)
    tol = 0.5 * 10 ** -decimals + 1e-9
    for a in allowed:
        if abs(a - x) <= tol:
            return True
    return False


def numbers_ok(recap: Recap, metrics: SessionMetrics, highlights: list[Highlight]) -> bool:
    allowed = _allowed_values(metrics, highlights)
    texts = [recap.title, recap.headline, *recap.bullets, recap.coach_tip, *(b.label for b in recap.badges)]
    for t in texts:
        if not all(_matches(n, allowed) for n in _NUM.findall(t)):
            return False
        for word in re.findall(r"[a-záéíóúñ]+", t.lower()):
            if word in _WORDS and not _matches(str(_WORDS[word]), allowed):
                return False
    return True


# --- Plantilla local ----------------------------------------------------------
# Una métrica None es "no medida": se dice así y nunca se escribe como 0.
def _speed_bullet(m: SessionMetrics) -> str:
    if m.top_speed_kmh is None:
        return f"Hiciste {m.sprints} sprints; tu velocidad máxima no se pudo medir en esta sesión."
    return f"Tu velocidad máxima fue {m.top_speed_kmh:.1f} km/h con {m.sprints} sprints."


def _jump_bullet(m: SessionMetrics) -> str:
    if m.jumps is None and m.max_jump_cm is None:
        return "Los saltos no se pudieron medir en esta sesión."
    if m.jumps is None:
        return f"Tu mejor salto estimado fue de {m.max_jump_cm:.0f} cm; el conteo de saltos no se midió."
    if m.max_jump_cm is None:
        return f"Saltaste {m.jumps} veces; la altura del salto no se pudo medir."
    return f"Saltaste {m.jumps} veces y tu mejor salto estimado fue de {m.max_jump_cm:.0f} cm."


def _zone_bullet(zone_val: float, zone_name: str, shots: int | None) -> str:
    base = f"Pasaste el {zone_val * 100:.0f} % del tiempo {zone_name}"
    if shots is None:
        return f"{base}; los tiros no se pudieron estimar."
    return f"{base} y lanzaste unos {shots} tiros."


def template_recap(metrics: SessionMetrics, highlights: list[Highlight]) -> Recap:
    km = f"{metrics.distance_m / 1000:.1f}"
    mins = round(metrics.on_court_s / 60)
    zones = {"cerca del aro": metrics.zones.paint, "en media distancia": metrics.zones.midrange,
             "en la línea de tres": metrics.zones.three}
    zone_name, zone_val = max(zones.items(), key=lambda kv: kv[1])
    badges = compute_badges(metrics)
    jump, speed = metrics.max_jump_cm, metrics.top_speed_kmh
    if jump is not None and jump > 50:
        tip = "Tus saltos son tu arma: cuida rodillas con movilidad y calentamiento antes de cada sesión."
    elif speed is not None and speed > 25:
        tip = "Tienes explosividad de sobra: trabaja la resistencia para repetirla todo el partido."
    else:
        tip = "Suma arranques cortos y explosivos en tu próximo entrenamiento para subir tu velocidad máxima."
    if metrics.avg_speed_kmh >= 7 or metrics.distance_m >= 3000:
        vibe = "¡Ritmo de competencia!"
    elif metrics.avg_speed_kmh >= 4 or metrics.distance_m >= 1500:
        vibe = "¡Buen ritmo, sigue sumando!"
    else:
        vibe = "Buen punto de partida: cada sesión cuenta."
    return Recap(
        title="Tu sesión en cancha",
        headline=f"Recorriste {km} km en {mins} minutos sobre la cancha. {vibe}",
        bullets=[
            _speed_bullet(metrics),
            _jump_bullet(metrics),
            _zone_bullet(zone_val, zone_name, metrics.shots_estimated),
        ],
        badges=badges,
        coach_tip=tip,
    )


# --- Claude -------------------------------------------------------------------
def _facts(metrics: SessionMetrics, avatar_spec: AvatarSpec, highlights: list[Highlight], badges: list[Badge]) -> dict:
    m = metrics.model_dump(mode="json", exclude={"intensity_series", "heatmap", "method_notes"})
    m["distance_km"] = round(metrics.distance_m / 1000, 1)
    m["on_court_min"] = round(metrics.on_court_s / 60)
    return {
        "metrics": m,
        "player": avatar_spec.signature,
        "highlights": [{"kind": h.kind, "caption": h.caption} for h in highlights],
        "badges": [b.model_dump(mode="json") for b in badges],
    }


def _default_client():
    import anthropic

    return anthropic.Anthropic(timeout=45.0, max_retries=2)


def make_recap(
    metrics: SessionMetrics,
    avatar_spec: AvatarSpec,
    highlights: list[Highlight],
    client: Any = None,
) -> Recap:
    badges = compute_badges(metrics)
    try:
        if client is None:
            if not get_settings().anthropic_api_key:
                raise RuntimeError("sin ANTHROPIC_API_KEY")
            client = _default_client()
        schema = claude_schema(json.loads(SCHEMA_PATH.read_text()))
        response = client.beta.messages.create(
            model=MODEL,
            max_tokens=4000,
            betas=[BETA],
            fallbacks="default",
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}},
            system=SYSTEM_PROMPT,
            messages=[{"role": "user", "content": [
                {"type": "text", "text": json.dumps(_facts(metrics, avatar_spec, highlights, badges), ensure_ascii=False)},
            ]}],
        )
        if response.stop_reason == "refusal":
            raise RuntimeError("refusal")
        text = next(b.text for b in response.content if b.type == "text")
        data = json.loads(text)
        # Los badges los decide el código; Claude solo aporta la redacción del label.
        labels = {b.get("id"): b.get("label") for b in data.get("badges", []) if isinstance(b, dict)}
        data["badges"] = [
            Badge(id=b.id, emoji_free_icon=b.emoji_free_icon, label=(labels.get(b.id) or b.label)[:30]).model_dump()
            for b in badges
        ]
        recap = Recap.model_validate(data)
        if not numbers_ok(recap, metrics, highlights):
            raise ValueError("números fuera de los datos")
        return recap
    except Exception as exc:  # noqa: BLE001 - cualquier fallo degrada a la plantilla
        log.warning("recap: usando plantilla local (%s)", exc)
        return template_recap(metrics, highlights)


def stage(ctx) -> None:
    """Etapa de pipeline (CS-011): lee metrics/highlights de ctx.artifacts y el avatar del jugador."""
    metrics = SessionMetrics.model_validate(ctx.artifacts["metrics"])
    if not ctx.player.get("avatar_spec"):
        raise ValueError("El jugador no tiene avatar_spec para el recap")
    avatar = AvatarSpec.model_validate(ctx.player["avatar_spec"])
    highlights = [
        Highlight.model_validate({
            "kind": h["kind"], "start_s": h["start_s"], "end_s": h["end_s"],
            "clip_path": h.get("clip_file") or "pendiente", "reel_path": None,
            "caption": h["caption"], "score": h["score"],
        })
        for h in ctx.artifacts.get("highlights") or []
    ]
    ctx.artifacts["recap"] = make_recap(metrics, avatar, highlights).to_json()
