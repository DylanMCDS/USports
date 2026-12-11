"""Adaptador de Supabase Storage y progreso de sesiones para el worker.

`Storage` recibe cualquier cliente con la forma de `supabase.Client`
(`table(...)` y `storage.from_(...)`), así los tests inyectan un falso.
"""

from typing import Any, Protocol

SESSION_STATUSES = ("checked_in", "recording", "processing", "ready", "failed")
BUCKETS = ("selfies", "videos", "avatars", "highlights", "share", "worker")


def assert_owned_path(path: str, owner_id: str) -> None:
    """Falla si la primera carpeta de `path` no es `owner_id`.

    El worker usa la service role (salta RLS): antes de descargar una ruta que vino de una fila
    editable por el cliente (video_path, selfie_path...) hay que comprobar que pertenece al dueño.
    """
    parts = path.split("/") if path else []
    if len(parts) < 2 or parts[0] != owner_id or not all(parts) or ".." in parts:
        raise ValueError(f"La ruta {path!r} no pertenece al jugador {owner_id!r}")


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

    def download_owned(self, bucket: str, path: str, owner_id: str) -> bytes:
        """Descarga validando que la ruta está bajo la carpeta del jugador dueño (anti confused deputy)."""
        assert_owned_path(path, owner_id)
        return self.download(bucket, path)

    def upload_json(self, bucket: str, path: str, obj: Any) -> str:
        import json

        return self.upload(bucket, path, json.dumps(obj).encode(), "application/json")

    def public_url(self, bucket: str, path: str) -> str:
        return self._client.storage.from_(bucket).get_public_url(path)

    # --- filas ---
    def get_row(self, table: str, row_id: str) -> dict | None:
        """Fila por id; None solo si no existe (cualquier otro error se propaga)."""
        res = self._client.table(table).select("*").eq("id", row_id).limit(1).execute()
        return res.data[0] if res.data else None

    def insert_rows(self, table: str, rows: list[dict]) -> None:
        if rows:
            self._client.table(table).insert(rows).execute()

    def delete_where(self, table: str, column: str, value: Any) -> None:
        self._client.table(table).delete().eq(column, value).execute()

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
