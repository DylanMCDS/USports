"""Pipeline de procesamiento de una sesión (CS-011).

Etapas, en orden (registro explícito `STAGES`):

    download -> track -> identify -> metrics -> scene -> highlights -> recap -> upload -> ready

`download` y `upload` viven en este módulo. Las demás se registran por nombre de módulo y se importan
de forma perezosa (`"usports.tracking:stage"`): si el módulo aún no existe, la etapa obligatoria falla con
un mensaje claro y la opcional (scene, highlights, recap) degrada. Los tests inyectan `StageSpec.fn` falsas.

CONTRATO DE ETAPA (lo que cada módulo debe exportar)
---------------------------------------------------
Cada módulo exporta `stage(ctx: StageContext) -> None` (síncrona; se ejecuta en un hilo).
Lee/escribe solo a través de `ctx`:

    ctx.session_id: str          id de la sesión
    ctx.session: dict            fila de `sessions` (video_path, ...), solo lectura
    ctx.player_id: str           dueño de la sesión
    ctx.player: dict             fila de `players` (avatar_spec, selfie_path, ...), solo lectura
    ctx.workdir: Path            carpeta local de la sesión (el disco puede perderse entre invocaciones)
    ctx.paths: dict[str, Path]   "video" (siempre) y "selfie" (si el jugador tiene) ya descargados
    ctx.artifacts: dict          estado compartido, JSON-serializable, SE PERSISTE tras cada etapa
    ctx.local_files: list[str]   rutas relativas a workdir que esta etapa deja en disco y que etapas
                                 posteriores necesitan; si faltan al reanudar, la etapa se vuelve a correr
    ctx.storage, ctx.settings    adaptador Storage (cliente inyectable) y Settings
    ctx.report(frac: float)      progreso dentro de la etapa, 0..1 (monotónico, se escala por el peso)
    ctx.time_left() -> float     segundos que quedan del presupuesto de la invocación (CS-019)

Errores: cualquier excepción = fallo de la etapa (sesión `failed` con la etapa y el mensaje; en scene,
highlights y recap solo degrada). `raise StageYield("motivo")` = "me quedé sin tiempo, guardé avance en
ctx.artifacts, continúa en la siguiente invocación": la sesión sigue en `processing` y un nuevo
`POST /sessions/{id}/process` reanuda esta misma etapa con los artifacts guardados.

Claves de `ctx.artifacts` por etapa:
    track       lee paths["video"]            escribe "tracks"  (dict, `Tracks.to_json()`)
                                              (puede guardar avance parcial bajo "track_progress")
    identify    lee "tracks", paths["selfie"], player["avatar_spec"]
                                              escribe "player_track_id" (int | None) y puede
                                              actualizar "tracks" (solo el jugador identificado)
    metrics     lee "tracks", "player_track_id"
                                              escribe "metrics" (dict, `SessionMetrics.to_json()`)
    scene       (opcional, CS-021) lee "tracks" (todos los tracks), "target_track_ids",
                                              player["avatar_spec"] y opcional "scene_identities" (CS-022);
                                              sube `worker/{player_id}/{session_id}/scene.json` y escribe
                                              "scene_path"; guarda `sessions.scene_path` (migración 0003)
    highlights  (opcional) lee "tracks", "metrics", paths["video"]
                                              escribe "highlights": lista de dicts
                                              {kind, start_s, end_s, caption, score, clip_file}
                                              con `clip_file` relativo a workdir, y opcional
                                              "reel_file" (relativo a workdir); añade ambos a
                                              ctx.local_files
    recap       (opcional) lee "metrics", "highlights", player["avatar_spec"]
                                              escribe "recap" (dict, `Recap.to_json()`)
    upload      (interno) valida metrics/recap/highlights con los modelos pydantic de contracts.py,
                sube clips/reel (bucket `highlights`), escribe en `sessions` tracks_path/metrics/recap y
                reemplaza las filas de `highlights` de la sesión.

Rutas en Storage: `{player_id}/{session_id}/...`. state.json y tracks.json van en el bucket PRIVADO
`worker` (solo service role; el jugador no puede escribirlo). `sessions.tracks_path` se guarda como
`worker/{player_id}/{session_id}/tracks.json` (con el nombre del bucket como primer segmento). Clips y
reel van a `highlights/{player_id}/{session_id}/clips/<archivo>` y `.../reel.mp4`.
`tracks` se persiste como archivo propio (`artifacts["tracks_ref"]`), no dentro de state.json; el pipeline
lo vuelve a cargar en `ctx.artifacts["tracks"]` al reanudar.

RESUMIBILIDAD (presupuesto de 300 s en Vercel)
----------------------------------------------
El estado (`completed`, `artifacts`, `files`, `running_since`, `degraded`) se guarda en Storage como
`worker/{player_id}/{session_id}/state.json` (no hay columna en la migración). Un `POST` repetido
reanuda desde la primera etapa incompleta. Entre etapas se revisa `Deps.time_budget_s`; si se agota, el
job devuelve "yielded" con el avance guardado.

Un job por sesión: `jobs.JobManager` da un lock en proceso; entre instancias el lock es
`running_since` (epoch) del state.json, que se ignora si es más viejo que `Deps.stale_after_s`
(un job caído libera la sesión tras ese tiempo). Es un lock blando (lectura-escritura no atómica).
Un `running_since` en el futuro (más allá de una tolerancia de reloj) se considera corrupto y se ignora.
Las rutas locales de los artifacts siempre se resuelven dentro de `workdir`.
"""

from __future__ import annotations

import hashlib
import importlib
import json
import shutil

import logging

log = logging.getLogger(__name__)
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from usports.contracts import Highlight, Recap, SessionMetrics
from usports.settings import Settings
from usports.storage import Storage

STATE_BUCKET = "worker"
CLOCK_SKEW_S = 60.0


class StageYield(Exception):
    """La etapa se quedó sin tiempo: el avance quedó en ctx.artifacts; reanuda en otra invocación."""


@dataclass(frozen=True)
class StageSpec:
    name: str
    ref: str  # "modulo:atributo"
    weight: int  # peso en el progreso total (la suma es 100)
    optional: bool = False
    fn: Callable[["StageContext"], None] | None = None  # inyección (tests)


STAGES: list[StageSpec] = [
    StageSpec("download", "usports.pipeline:download_stage", 8),
    StageSpec("track", "usports.tracking:stage", 47),
    StageSpec("identify", "usports.identify:stage", 8),
    StageSpec("metrics", "usports.metrics:stage", 6),
    StageSpec("scene", "usports.scene:stage", 3, optional=True),
    StageSpec("highlights", "usports.highlights:stage", 16, optional=True),
    StageSpec("recap", "usports.recap:stage", 5, optional=True),
    StageSpec("upload", "usports.pipeline:upload_stage", 7),
]


@dataclass
class Deps:
    storage: Storage
    settings: Settings
    stages: list[StageSpec] = field(default_factory=lambda: list(STAGES))
    workdir_root: Path = field(default_factory=lambda: Path(tempfile.gettempdir()) / "usports")
    time_budget_s: float = 270.0
    stale_after_s: float = 600.0
    clock: Callable[[], float] = time.monotonic


@dataclass
class StageContext:
    session_id: str
    session: dict
    player_id: str
    player: dict
    workdir: Path
    storage: Storage
    settings: Settings
    artifacts: dict = field(default_factory=dict)
    paths: dict[str, Path] = field(default_factory=dict)
    local_files: list[str] = field(default_factory=list)
    report: Callable[[float], None] = lambda frac: None
    time_left: Callable[[], float] = lambda: float("inf")


# --- estado ---------------------------------------------------------------------
def _state_path(player_id: str, session_id: str) -> str:
    return f"{player_id}/{session_id}/state.json"


def load_state(storage: Storage, player_id: str, session_id: str) -> dict:
    try:
        raw = storage.download(STATE_BUCKET, _state_path(player_id, session_id))
        state = json.loads(raw)
        rs = state.get("running_since")
        if not isinstance(rs, (int, float)) or rs > time.time() + CLOCK_SKEW_S:
            state["running_since"] = None  # ausente, corrupto o en el futuro: no bloquea
        if isinstance(state, dict):
            state.setdefault("completed", [])
            state.setdefault("artifacts", {})
            state.setdefault("files", {})
            state.setdefault("degraded", {})
            state.setdefault("running_since", None)
            return state
    except Exception:
        pass
    return {"completed": [], "artifacts": {}, "files": {}, "degraded": {}, "running_since": None}


def save_state(storage: Storage, player_id: str, session_id: str, state: dict) -> None:
    persisted = dict(state)
    persisted["artifacts"] = {k: v for k, v in state["artifacts"].items() if k != "tracks"}
    storage.upload_json(STATE_BUCKET, _state_path(player_id, session_id), persisted)


def _tracks_path(player_id: str, session_id: str) -> str:
    return f"{player_id}/{session_id}/tracks.json"


def _sync_tracks(storage: Storage, player_id: str, session_id: str, state: dict) -> None:
    """Guarda `artifacts["tracks"]` como su propio archivo (si cambió) y deja solo la referencia."""
    tracks = state["artifacts"].get("tracks")
    if tracks is None:
        return
    blob = json.dumps(tracks, sort_keys=True)
    digest = hashlib.sha256(blob.encode()).hexdigest()
    if state.get("tracks_sha") != digest:
        path = _tracks_path(player_id, session_id)
        storage.upload_json(STATE_BUCKET, path, tracks)
        state["artifacts"]["tracks_ref"] = path
        state["tracks_sha"] = digest


# --- etapas internas ------------------------------------------------------------
def download_stage(ctx: StageContext) -> None:
    video_path = ctx.session.get("video_path")
    if not video_path:
        raise ValueError("La sesión no tiene video subido (video_path vacío).")
    ctx.workdir.mkdir(parents=True, exist_ok=True)
    data = ctx.storage.download_owned("videos", video_path, ctx.player_id)
    video = ctx.workdir / ("video" + (Path(video_path).suffix or ".mp4"))
    video.write_bytes(data)
    ctx.local_files.append(video.name)
    ctx.report(0.7)
    selfie_path = ctx.player.get("selfie_path")
    if selfie_path:
        sdata = ctx.storage.download_owned("selfies", selfie_path, ctx.player_id)
        selfie = ctx.workdir / ("selfie" + (Path(selfie_path).suffix or ".jpg"))
        selfie.write_bytes(sdata)
        ctx.local_files.append(selfie.name)
    # Avatar PNG (opcional): lo usa el reel de highlights; si falla, el reel usa una silueta.
    avatar_path = ctx.player.get("avatar_png_path")
    if avatar_path:
        try:
            adata = ctx.storage.download_owned("avatars", avatar_path, ctx.player_id)
            avatar = ctx.workdir / "avatar.png"
            avatar.write_bytes(adata)
            ctx.local_files.append(avatar.name)
        except Exception as e:  # noqa: BLE001 — el avatar nunca debe tumbar la sesión
            log.warning("avatar no descargado: %s", type(e).__name__)


def _inside(workdir: Path, rel: str) -> Path | None:
    p = (workdir / rel).resolve()
    return p if p.is_relative_to(workdir.resolve()) and p.is_file() else None


def upload_stage(ctx: StageContext) -> None:
    base = f"{ctx.player_id}/{ctx.session_id}"
    fields: dict[str, Any] = {}
    ref = ctx.artifacts.get("tracks_ref")
    if ref:
        fields["tracks_path"] = f"{STATE_BUCKET}/{ref}"
    match = ctx.artifacts.get("match")
    if isinstance(match, dict):
        fields["match"] = {k: match.get(k) for k in ("confirmed", "confidence", "reason")}
        if match.get("confirmed") is False:
            fields.update(metrics=None, recap=None)  # sesión `ready` sin métricas ni highlights
    # Lo que escribe el service role en `sessions` se valida contra los contratos.
    if ctx.artifacts.get("metrics") is not None:
        fields["metrics"] = SessionMetrics.model_validate(ctx.artifacts["metrics"]).to_json()
    if ctx.artifacts.get("recap") is not None:
        try:
            fields["recap"] = Recap.model_validate(ctx.artifacts["recap"]).to_json()
        except ValueError:
            ctx.artifacts["recap_invalid"] = True  # el recap degrada; la sesión no falla
    ctx.report(0.3)
    reel_path = None
    reel = ctx.artifacts.get("reel_file")
    if reel and (f := _inside(ctx.workdir, reel)):
        reel_path = ctx.storage.upload("highlights", f"{base}/reel.mp4", f.read_bytes(), "video/mp4")
    rows = []
    for h in ctx.artifacts.get("highlights") or []:
        f = _inside(ctx.workdir, str(h.get("clip_file", "")))
        if f is None:
            continue  # clip perdido: ese highlight se omite, la sesión no falla
        clip_path = f"{base}/clips/{f.name}"
        try:
            valid = Highlight.model_validate({
                "kind": h.get("kind"), "start_s": h.get("start_s"), "end_s": h.get("end_s"),
                "clip_path": clip_path, "reel_path": reel_path,
                "caption": h.get("caption"), "score": h.get("score"),
            })
        except ValueError:
            continue
        ctx.storage.upload("highlights", clip_path, f.read_bytes(), "video/mp4")
        rows.append({"session_id": ctx.session_id, **valid.to_json(), "reel_path": reel_path})
    ctx.report(0.8)
    ctx.storage.delete_where("highlights", "session_id", ctx.session_id)  # idempotente al reanudar
    ctx.storage.insert_rows("highlights", rows)
    if fields:
        ctx.storage.update_session(ctx.session_id, **fields)


# --- orquestación ---------------------------------------------------------------
def resolve_stage(spec: StageSpec) -> Callable[[StageContext], None]:
    if spec.fn is not None:
        return spec.fn
    module_name, _, attr = spec.ref.partition(":")
    try:
        module = importlib.import_module(module_name)
    except ImportError as exc:
        raise RuntimeError(f"El módulo {module_name!r} de la etapa '{spec.name}' no está disponible: {exc}") from exc
    fn = getattr(module, attr or "stage", None)
    if not callable(fn):
        raise RuntimeError(f"El módulo {module_name!r} no exporta {attr or 'stage'}(ctx).")
    return fn


def _refresh_paths(ctx: StageContext) -> None:
    for key in ("video", "selfie", "avatar"):
        found = sorted(ctx.workdir.glob(f"{key}.*")) if ctx.workdir.exists() else []
        if found:
            ctx.paths[key] = found[0]


POST_IDENTIFY = ("metrics", "scene", "highlights", "recap")


def _unconfirmed(artifacts: dict) -> bool:
    match = artifacts.get("match")
    return isinstance(match, dict) and match.get("confirmed") is False


def run_session(session_id: str, deps: Deps) -> str:
    """Corre (o reanuda) el pipeline. Devuelve "ready" | "failed" | "yielded" | "busy"."""
    storage = deps.storage
    row = storage.get_row("sessions", session_id)
    if row is None:
        raise LookupError(f"Sesión {session_id} no encontrada")
    player_id = str(row["player_id"])
    player = storage.get_row("players", player_id) or {}
    state = load_state(storage, player_id, session_id)

    rs = state.get("running_since")
    if rs and time.time() - rs < deps.stale_after_s:
        return "busy"

    workdir = deps.workdir_root / session_id
    workdir.mkdir(parents=True, exist_ok=True)

    # etapas completadas cuyos archivos locales se perdieron (otra instancia, workdir borrado) se repiten
    state["completed"] = [
        name for name in state["completed"]
        if all((workdir / rel).exists() for rel in state["files"].get(name, []))
    ]

    ref = state["artifacts"].get("tracks_ref")
    if ref and "tracks" not in state["artifacts"]:
        try:
            state["artifacts"]["tracks"] = json.loads(storage.download(STATE_BUCKET, ref))
        except Exception:  # noqa: BLE001 - tracks perdidos: se rehace desde track
            state["completed"] = [c for c in state["completed"] if c not in ("track", "identify", "metrics")]
            state["artifacts"].pop("tracks_ref", None)
    state["running_since"] = time.time()
    save_state(storage, player_id, session_id, state)

    start = deps.clock()
    deadline = start + deps.time_budget_s
    last = [int(row.get("progress") or 0) if row.get("status") == "processing" else 0]
    bases, acc = {}, 0
    for s in deps.stages:
        bases[s.name] = acc
        acc += s.weight

    def push(stage: str, progress: int, **kw: Any) -> None:
        progress = max(progress, last[0])  # monotónico
        last[0] = progress
        storage.update_progress(session_id, stage=stage, progress=min(progress, 100), **kw)

    def finish(outcome: str) -> str:
        state["running_since"] = None
        _sync_tracks(storage, player_id, session_id, state)
        save_state(storage, player_id, session_id, state)
        if outcome in ("ready", "failed"):
            shutil.rmtree(workdir, ignore_errors=True)
        return outcome

    ctx = StageContext(
        session_id=session_id, session=row, player_id=player_id, player=player, workdir=workdir,
        storage=storage, settings=deps.settings, artifacts=state["artifacts"],
        time_left=lambda: max(0.0, deadline - deps.clock()),
    )
    storage.update_session(session_id, status="processing", error=None)

    for spec in deps.stages:
        if spec.name in state["completed"]:
            continue
        if deps.clock() >= deadline:
            return finish("yielded")
        base = bases[spec.name]
        if spec.name in POST_IDENTIFY and _unconfirmed(ctx.artifacts):
            # CS-035: sin confirmar que es el jugador, jamás se calculan métricas de otra persona
            for key in ("metrics", "recap", "highlights", "reel_file", "scene_path"):
                ctx.artifacts.pop(key, None)
            state["completed"].append(spec.name)
            state["files"][spec.name] = []
            push(spec.name, base + spec.weight)
            continue
        push(spec.name, base)
        ctx.local_files = []
        _refresh_paths(ctx)
        ctx.report = lambda frac, spec=spec, base=base: push(
            spec.name, base + int(spec.weight * min(max(frac, 0.0), 0.99))
        )
        snapshot = dict(ctx.artifacts)
        try:
            resolve_stage(spec)(ctx)
        except StageYield:
            state["files"][spec.name] = list(ctx.local_files)
            return finish("yielded")
        except Exception as exc:  # noqa: BLE001
            if spec.optional:
                ctx.artifacts.clear()
                ctx.artifacts.update(snapshot)
                state["degraded"][spec.name] = str(exc)[:300]
            else:
                state["files"][spec.name] = list(ctx.local_files)
                finish("failed")
                msg = f"Falló la etapa '{spec.name}': {exc}"[:500]
                storage.update_progress(session_id, stage=spec.name, status="failed", error=msg)
                return "failed"
        state["completed"].append(spec.name)
        state["files"][spec.name] = list(ctx.local_files)
        push(spec.name, base + spec.weight)
        _sync_tracks(storage, player_id, session_id, state)
        save_state(storage, player_id, session_id, state)

    storage.update_progress(session_id, stage="ready", progress=100, status="ready")
    return finish("ready")
