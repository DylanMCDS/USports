"""Rutas del worker para procesar sesiones (CS-011). Todas exigen `Authorization: Bearer $WORKER_TOKEN`.

- `POST /sessions/{id}/process`: 202 y corre en un hilo de fondo (modo por defecto; no fiable en Vercel).
  `?sync=1` corre inline y responde 200 con `outcome` (ready | failed | yielded); usar en Vercel y
  reintentar mientras `outcome == "yielded"`. Si ya hay un job de la sesión responde 202 `running`.
- `GET /sessions/{id}/status`: estado de la sesión + etapas completadas.
"""

from __future__ import annotations

import hmac
from functools import lru_cache

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response

from usports.jobs import JobManager
from usports.pipeline import Deps, get_row, load_state
from usports.settings import get_settings
from usports.storage import get_storage

router = APIRouter()


@lru_cache
def get_manager() -> JobManager:
    return JobManager()


@lru_cache
def get_deps() -> Deps:
    return Deps(storage=get_storage(), settings=get_settings())


def require_token(request: Request, deps: Deps = Depends(get_deps)) -> None:
    expected = deps.settings.require("worker_token")
    header = request.headers.get("authorization", "")
    scheme, _, given = header.partition(" ")
    if scheme.lower() != "bearer" or not hmac.compare_digest(given.encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Token del worker inválido o ausente")


@router.post("/sessions/{session_id}/process", dependencies=[Depends(require_token)])
def process(
    session_id: str,
    response: Response,
    sync: bool = Query(False),
    deps: Deps = Depends(get_deps),
    manager: JobManager = Depends(get_manager),
) -> dict:
    row = get_row(deps.storage, "sessions", session_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Sesión no encontrada")
    if row.get("status") == "ready":
        response.status_code = 200
        return {"session_id": session_id, "outcome": "ready", "running": False}
    if sync:
        outcome = manager.run_sync(session_id, deps)
        if outcome is None:
            response.status_code = 202
            return {"session_id": session_id, "outcome": "running", "running": True}
        response.status_code = 200
        return {"session_id": session_id, "outcome": outcome, "running": False}
    started = manager.start(session_id, deps)
    response.status_code = 202
    return {"session_id": session_id, "outcome": "started" if started else "running", "running": True}


@router.get("/sessions/{session_id}/status", dependencies=[Depends(require_token)])
def status(
    session_id: str,
    deps: Deps = Depends(get_deps),
    manager: JobManager = Depends(get_manager),
) -> dict:
    row = get_row(deps.storage, "sessions", session_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Sesión no encontrada")
    state = load_state(deps.storage, str(row["player_id"]), session_id)
    return {
        "session_id": session_id,
        "status": row.get("status"),
        "stage": row.get("stage"),
        "progress": row.get("progress"),
        "error": row.get("error"),
        "running": manager.is_running(session_id),
        "completed_stages": state["completed"],
        "degraded": state["degraded"],
    }
