"""Backend settings, read from environment variables once at startup.

    SCENESEEN_MODELS=real|stub        stub: no models, no catalogue (fast; scans find nothing)
    SCENESEEN_MATCH_CUTOFF=0.45       weakest similarity still shown as a match (FR8)
    SCENESEEN_MATCHES_PER_ITEM=6
    SCENESEEN_CORS_ORIGINS=https://a.com,https://b.com     production web origins
    SUPABASE_URL, SUPABASE_SECRET_KEY                      save data in Supabase; without them it is lost on restart
    SCENESEEN_NAME=YourName                                your name, saved with your scans, ratings and labels

They can also be written in a .env file in the project folder (see .env.example).
The catalogue folder is configured in config/default.toml or $SCENESEEN_CATALOGUE_DIR.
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
    use_models: bool = True
    match_cutoff: float = 0.45
    matches_per_item: int = 6
    max_items: int = 12                                  # most garments returned per scan
    image_long_side: int = 1280                          # same size the detector thresholds were measured at
    cors_origins: list[str] = field(default_factory=list)
    feedback_dir: Path = ROOT / "data" / "feedback"                  # without Supabase; with it, crops are cached here:
    feedback_cache: Path = ROOT / "data" / "feedback_cache"
    cutouts_dir: Path = ROOT / "data" / "cutouts"                    # product photos without background
    question_log: Path = ROOT / "data" / "question_taps.jsonl"       # answers to "Pick the closest one", on this computer
    contributor: str = ""
    pattern_reader: Path = ROOT / "models" / "pattern_reader.json"    # written by backend/train_patterns.py
    match_weights: Path = ROOT / "models" / "match_weights.json"      # written by backend/train_matcher.py

    supabase_url: str = ""
    supabase_secret_key: str = field(default="", repr=False)

    @classmethod
    def from_env(cls) -> "Settings":
        _read_env_file(ROOT / ".env")
        e = os.environ
        return cls(
            use_models=e.get("SCENESEEN_MODELS", "real").lower() != "stub",
            match_cutoff=float(e.get("SCENESEEN_MATCH_CUTOFF", cls.match_cutoff)),
            matches_per_item=int(e.get("SCENESEEN_MATCHES_PER_ITEM", cls.matches_per_item)),
            cors_origins=[o.strip() for o in e.get("SCENESEEN_CORS_ORIGINS", "").split(",") if o.strip()],
            supabase_url=e.get("SUPABASE_URL", ""),
            supabase_secret_key=e.get("SUPABASE_SECRET_KEY", ""),
            contributor=e.get("SCENESEEN_NAME", "").strip()[:40],
        )


settings = Settings.from_env()
