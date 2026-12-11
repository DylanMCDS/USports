"""Ejecución de jobs de sesión: lock en proceso + hilo de fondo (CS-011).

Dos modos (ver `routes.py`):
- asíncrono (por defecto): `start()` lanza un hilo y el POST responde 202 enseguida. Sirve en la Mac o en
  un contenedor de larga vida; en Vercel el trabajo posterior a la respuesta NO está garantizado.
- síncrono (`?sync=1`): `run_sync()` corre inline dentro de la petición (usar en Vercel; la invocación dura
  como máximo el presupuesto de 300 s y `run_session` cede con "yielded" antes de agotarlo).

Un job por sesión: el lock en proceso evita duplicados en esta instancia; entre instancias se usa
`running_since` del state.json (ver `pipeline.py`).
"""

from __future__ import annotations

import logging
import threading

from usports.pipeline import Deps, run_session

log = logging.getLogger("usports.jobs")


class JobManager:
    def __init__(self) -> None:
        self._guard = threading.Lock()
        self._active: dict[str, threading.Thread | None] = {}
        self._threads: dict[str, threading.Thread] = {}
        self.last_outcome: dict[str, str] = {}

    def try_acquire(self, session_id: str) -> bool:
        with self._guard:
            if session_id in self._active:
                return False
            self._active[session_id] = None
            return True

    def release(self, session_id: str) -> None:
        with self._guard:
            self._active.pop(session_id, None)

    def is_running(self, session_id: str) -> bool:
        with self._guard:
            return session_id in self._active

    def _run(self, session_id: str, deps: Deps) -> str:
        try:
            outcome = run_session(session_id, deps)
        except Exception as exc:  # noqa: BLE001 - un job nunca debe tumbar el servidor
            log.exception("job %s falló", session_id)
            try:
                deps.storage.update_progress(session_id, status="failed", error=f"Error interno: {exc}"[:500])
            except Exception:  # noqa: BLE001
                pass
            outcome = "failed"
        finally:
            self.release(session_id)
        self.last_outcome[session_id] = outcome
        return outcome

    def run_sync(self, session_id: str, deps: Deps) -> str | None:
        """Corre inline. Devuelve el resultado o None si ya había un job (lock tomado)."""
        if not self.try_acquire(session_id):
            return None
        return self._run(session_id, deps)

    def start(self, session_id: str, deps: Deps) -> bool:
        """Lanza el job en un hilo. False si ya hay uno para la sesión."""
        if not self.try_acquire(session_id):
            return False
        t = threading.Thread(target=self._run, args=(session_id, deps), daemon=True, name=f"job-{session_id}")
        self._threads[session_id] = t
        t.start()
        return True

    def join(self, session_id: str, timeout: float | None = None) -> None:
        t = self._threads.get(session_id)
        if t is not None:
            t.join(timeout)
