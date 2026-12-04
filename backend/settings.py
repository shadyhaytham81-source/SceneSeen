"""Backend settings, read from environment variables once at startup.

    SUPABASE_URL, SUPABASE_SECRET_KEY       save data in Supabase; without them it is lost on restart

They can also be written in a .env file in the project folder (see .env.example).
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _read_env_file(file: Path) -> None:
    """KEY=value lines. Variables that are already set win."""
    for line in file.read_text().splitlines() if file.is_file() else []:
        key, eq, value = line.strip().partition("=")
        if eq and not key.startswith("#"):
            os.environ.setdefault(key.strip(), value.strip().strip("\"'"))


@dataclass(frozen=True)
class Settings:
    supabase_url: str = ""
    supabase_secret_key: str = field(default="", repr=False)

    @classmethod
    def from_env(cls) -> "Settings":
        _read_env_file(ROOT / ".env")
        return cls(supabase_url=os.environ.get("SUPABASE_URL", ""),
                   supabase_secret_key=os.environ.get("SUPABASE_SECRET_KEY", ""))


settings = Settings.from_env()
