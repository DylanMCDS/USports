from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parent.parent / ".env", extra="ignore"
    )

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    anthropic_api_key: str = ""
    worker_url: str = ""
    worker_token: str = ""
    demo_mode: bool = False  # DEMO_MODE=1: paquete de ejemplo sin red (CS-033)

    def require(self, name: str) -> str:
        """Devuelve la variable requerida o falla con un mensaje claro al usarla."""
        value = getattr(self, name.lower(), "")
        if not value:
            raise RuntimeError(
                f"Falta la variable de entorno {name.upper()}. "
                "Defínela en worker/.env (ver worker/.env.example)."
            )
        return value


@lru_cache
def get_settings() -> Settings:
    return Settings()
