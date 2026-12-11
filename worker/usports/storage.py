"""Adaptador de Supabase Storage y progreso de sesiones para el worker.

`Storage` recibe cualquier cliente con la forma de `supabase.Client`
(`table(...)` y `storage.from_(...)`), así los tests inyectan un falso.
"""

from typing import Any, Protocol

SESSION_STATUSES = ("checked_in", "recording", "processing", "ready", "failed")
BUCKETS = ("selfies", "videos", "avatars", "highlights", "share")


class SupabaseLike(Protocol):
    storage: Any

    def table(self, name: str) -> Any: ...


class Storage:
    def __init__(self, client: SupabaseLike):
        self._client = client

    # --- archivos ---
    def upload(self, bucket: str, path: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        """Sube (o sobrescribe) un archivo y devuelve su ruta."""
        self._client.storage.from_(bucket).upload(
            path, data, {"content-type": content_type, "upsert": "true"}
        )
        return path

    def download(self, bucket: str, path: str) -> bytes:
        return self._client.storage.from_(bucket).download(path)

    def public_url(self, bucket: str, path: str) -> str:
        return self._client.storage.from_(bucket).get_public_url(path)

    # --- sesiones ---
    def update_session(self, session_id: str, **fields: Any) -> None:
        self._client.table("sessions").update(fields).eq("id", session_id).execute()

    def update_progress(
        self,
        session_id: str,
        *,
        stage: str | None = None,
        progress: int | None = None,
        status: str | None = None,
        error: str | None = None,
    ) -> None:
        """Actualiza stage/progress/status/error de la sesión (solo los campos dados)."""
        if progress is not None and not 0 <= progress <= 100:
            raise ValueError("progress debe estar entre 0 y 100")
        if status is not None and status not in SESSION_STATUSES:
            raise ValueError(f"status inválido: {status}")
        fields = {
            k: v
            for k, v in {"stage": stage, "progress": progress, "status": status, "error": error}.items()
            if v is not None
        }
        if fields:
            self.update_session(session_id, **fields)


def get_storage() -> Storage:
    """Construye el adaptador real con la service role key (solo en el worker)."""
    from supabase import create_client

    from usports.settings import get_settings

    s = get_settings()
    return Storage(create_client(s.require("supabase_url"), s.require("supabase_service_role_key")))
