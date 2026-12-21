"""Validated application settings.

Settings come from environment variables (prefix ``NEUROCV_``) or ``backend/.env``.
Defaults are safe for a personal, offline, local-only build: loopback binding,
no cloud provider, zero cloud calls, personalised caching off.
"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = BACKEND_DIR.parent


def default_data_dir() -> Path:
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / ".local" / "share")
    return Path(base) / "NeuroCV"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="NEUROCV_",
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Network binding — loopback only by default.
    host: str = "127.0.0.1"
    port: int = Field(default=8000, ge=1, le=65535)
    allowed_origins: list[str] = Field(
        default_factory=lambda: [
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:8000",
            "http://localhost:8000",
            "http://127.0.0.1:4173",
            "http://localhost:4173",
        ]
    )
    allowed_hosts: list[str] = Field(
        default_factory=lambda: ["127.0.0.1", "localhost", "testserver", "[::1]"]
    )

    data_dir: Path = Field(default_factory=default_data_dir)
    database_url: str | None = None  # overrides data_dir/neurocv.db when set
    frontend_dist: Path = REPO_DIR / "frontend" / "dist"

    # Interviewer voice model (optional; installed by scripts/setup.ps1)
    voice_dir: Path = BACKEND_DIR / "models" / "kokoro"

    # Upload limits
    max_upload_bytes: int = Field(default=5 * 1024 * 1024, ge=1024, le=20 * 1024 * 1024)
    max_pdf_pages: int = Field(default=12, ge=1, le=50)
    parse_timeout_seconds: float = Field(default=8.0, gt=0, le=60)
    max_answer_chars: int = Field(default=8000, ge=200, le=50000)

    # Optional providers — all off by default.
    ollama_enabled: bool = False
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = ""  # e.g. "llama3.2:3b" — must already be pulled; never auto-pulled
    ollama_timeout_seconds: float = Field(default=45.0, gt=0, le=300)

    gemini_api_key: SecretStr | None = None
    gemini_primary_model: str = ""  # set explicitly after checking current free-tier docs
    gemini_light_model: str = ""
    gemini_timeout_seconds: float = Field(default=25.0, gt=0, le=120)
    # Local request budgets (estimates tracked locally, not provider truth).
    cloud_daily_request_budget: int = Field(default=0, ge=0, le=10000)
    cloud_per_minute_budget: int = Field(default=0, ge=0, le=1000)
    provider_total_deadline_seconds: float = Field(default=40.0, gt=0, le=300)
    provider_max_concurrency: int = Field(default=1, ge=1, le=8)

    # Caching
    cache_ttl_seconds: int = Field(default=7 * 24 * 3600, ge=60)
    cache_memory_entries: int = Field(default=256, ge=0, le=10000)
    cache_db_entries: int = Field(default=2000, ge=0, le=100000)

    @field_validator("ollama_base_url")
    @classmethod
    def _ollama_must_be_local(cls, v: str) -> str:
        v = v.rstrip("/")
        allowed = ("http://127.0.0.1", "http://localhost", "http://[::1]")
        if not v.startswith(allowed):
            raise ValueError("ollama_base_url must point at a loopback address")
        return v

    @property
    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        self.data_dir.mkdir(parents=True, exist_ok=True)
        return f"sqlite+aiosqlite:///{(self.data_dir / 'neurocv.db').as_posix()}"

    @property
    def gemini_configured(self) -> bool:
        return bool(
            self.gemini_api_key
            and self.gemini_api_key.get_secret_value().strip()
            and self.gemini_primary_model
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
