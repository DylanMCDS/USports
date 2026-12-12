"""Modo ejemplo (CS-033): el pipeline corre sin red con los tracks precalculados de worker/example/.

`demo_stages(stages, settings)` sustituye la etapa `track` por `stage_from_bundle` y el recap por la plantilla local,
solo con DEMO_MODE. Sin DEMO_MODE devuelve las etapas intactas: una sesión nueva siempre hace su propio trabajo.
"""

import json
from dataclasses import replace
from pathlib import Path

from usports.contracts import AvatarSpec, Highlight, SessionMetrics, Tracks

EXAMPLE_DIR = Path(__file__).resolve().parent.parent / "example"


def stage_from_bundle(ctx) -> None:
    """Etapa `track` del modo ejemplo: entrega los tracks precalculados del paquete en vez de procesar el video."""
    tracks = Tracks.model_validate(json.loads((EXAMPLE_DIR / "tracks.json").read_text()))
    ctx.artifacts["tracks"] = tracks.to_json()
    ctx.artifacts["demo_data"] = True
    ctx.report(1.0)


def recap_from_template(ctx) -> None:
    """Etapa `recap` del modo ejemplo: siempre la plantilla local (CS-012), nunca Claude."""
    from usports.recap import template_recap

    metrics = SessionMetrics.model_validate(ctx.artifacts["metrics"])
    if ctx.player.get("avatar_spec"):
        AvatarSpec.model_validate(ctx.player["avatar_spec"])
    highlights = [
        Highlight.model_validate({
            "kind": h["kind"], "start_s": h["start_s"], "end_s": h["end_s"],
            "clip_path": h.get("clip_file") or "pendiente", "reel_path": None,
            "caption": h["caption"], "score": h["score"],
        })
        for h in ctx.artifacts.get("highlights") or []
    ]
    ctx.artifacts["recap"] = template_recap(metrics, highlights).to_json()


_DEMO_FN = {"track": stage_from_bundle, "recap": recap_from_template}


def demo_stages(stages, settings):
    """Devuelve las etapas del pipeline; con DEMO_MODE cambia `track` y `recap` por las del ejemplo."""
    if not settings.demo_mode:
        return list(stages)
    return [replace(s, fn=_DEMO_FN[s.name]) if s.name in _DEMO_FN else s for s in stages]
