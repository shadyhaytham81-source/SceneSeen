"""Configuration from environment variables (.env.example lists them all). No secrets have defaults in production."""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _load_env_file() -> None:
    """Minimal .env reader: real environment variables always win."""
    p = ROOT / ".env"
    if not p.exists():
        return
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default)


def _dev_secret(var: Path) -> str:
    """Development only: a random signing key kept outside Git so logins survive restarts."""
    f = var / "dev_jwt_secret"
    if not f.exists():
        var.mkdir(parents=True, exist_ok=True)
        f.write_text(secrets.token_urlsafe(48))
        f.chmod(0o600)
    return f.read_text().strip()


@dataclass(frozen=True)
class Settings:
    env: str = "development"
    database_url: str = ""                  # empty -> embedded local PostgreSQL (pgserver) under var_dir
    var_dir: Path = ROOT / "data" / "platform"
    jwt_secret: str = ""
    access_minutes: int = 30
    refresh_days: int = 30
    auth_provider: str = "local"            # local | supabase
    supabase_url: str = ""
    supabase_jwt_secret: str = ""           # legacy HS256 projects; otherwise JWKS from supabase_url
    supabase_audience: str = "authenticated"
    storage: str = "local"                  # local | supabase
    supabase_service_key: str = ""          # server only, never sent to a client
    web_url: str = "http://localhost:3000"
    api_url: str = "http://localhost:8000"
    app_scheme: str = "sceneseen"
    cors_origins: tuple[str, ...] = ()
    ai: str = "on"                          # on | off (off: recognition/detection answer 503 with a manual fallback)
    ai_inline_jobs: bool = False            # run jobs in the API process (tests / single-command demo)
    rate_limit: bool = True
    proxy_secret: str = ""                  # shared with the web server: lets it state the real client address
    trusted_proxies: int = 0                # how many reverse proxies set X-Forwarded-For
    max_image_mb: int = 8
    max_video_mb: int = 4096
    max_csv_mb: int = 8
    allow_private_import_hosts: bool = False
    extra: dict = field(default_factory=dict)

    @property
    def demo(self) -> bool:
        """The fictional demonstration is loaded here: every client says so."""
        return not self.production and (self.var_dir / "demo_accounts.json").exists()

    @property
    def production(self) -> bool:
        return self.env == "production"


@lru_cache
def get_settings() -> Settings:
    _load_env_file()
    env = _env("SCENESEEN_ENV", "development")
    var = Path(_env("SCENESEEN_VAR", str(ROOT / "data" / "platform"))).expanduser()
    secret = _env("JWT_SECRET")
    if env == "production" and len(secret) < 32:       # also signs private file links, whatever the login provider
        raise RuntimeError("JWT_SECRET of at least 32 characters is required when SCENESEEN_ENV=production")
    if env == "production" and not _env("DATABASE_URL"):
        raise RuntimeError("DATABASE_URL is required when SCENESEEN_ENV=production")
    web = _env("WEB_URL", "http://localhost:3000").rstrip("/")
    origins = tuple(o.strip().rstrip("/") for o in _env("CORS_ORIGINS", "").split(",") if o.strip()) or \
        ((web,) if env == "production" else (web, "http://localhost:8081", "http://localhost:8082"))
    return Settings(
        env=env, database_url=_env("DATABASE_URL"), var_dir=var, jwt_secret=secret or (_dev_secret(var) if env != "production" else ""),
        auth_provider=_env("AUTH_PROVIDER", "local"), supabase_url=_env("SUPABASE_URL").rstrip("/"),
        supabase_jwt_secret=_env("SUPABASE_JWT_SECRET"), storage=_env("STORAGE", "local"),
        supabase_service_key=_env("SUPABASE_SERVICE_KEY"), web_url=web,
        api_url=_env("API_URL", "http://localhost:8000").rstrip("/"), app_scheme=_env("APP_SCHEME", "sceneseen"),
        cors_origins=origins, ai=_env("SCENESEEN_AI", "on"), ai_inline_jobs=_env("AI_INLINE_JOBS") == "1",
        rate_limit=_env("RATE_LIMIT", "1") == "1", proxy_secret=_env("PROXY_SECRET"), trusted_proxies=int(_env("TRUSTED_PROXIES", "0") or 0),
        max_video_mb=int(_env("MAX_VIDEO_MB", "4096")), allow_private_import_hosts=_env("ALLOW_PRIVATE_IMPORT_HOSTS") == "1")
