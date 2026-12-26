"""Downloads model files from Hugging Face in a way that survives a bad connection.

    python -m benchmark.fetch                 every model file in config.toml
    python -m benchmark.fetch fashionpedia    the files of one entry

A broken download carries on where it stopped, and a file is only used once its SHA-256 matches the one Hugging Face
publishes. Files go to data/benchmark/models/ (never in Git).
"""
from __future__ import annotations

import hashlib
import sys
import time
import tomllib
from pathlib import Path

import httpx

from .data import CACHE
from .parts import CONFIG, KINDS

HUB = "https://huggingface.co"
QUIET = httpx.Timeout(20.0)                      # no data for 20 s: try again from where it stopped


def folder(repo: str, revision: str) -> Path:
    return CACHE / "models" / repo.replace("/", "--") / revision[:12]


def published(repo: str, revision: str) -> dict[str, dict]:
    """file name -> size and SHA-256 (large files only have one)."""
    r = httpx.get(f"{HUB}/api/models/{repo}/revision/{revision}", params={"blobs": "true"}, timeout=30,
                  follow_redirects=True)
    r.raise_for_status()
    return {s["rfilename"]: {"size": s.get("size"), "sha256": (s.get("lfs") or {}).get("sha256")}
            for s in r.json()["siblings"]}


def sha256(file: Path) -> str:
    with file.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def fetch(repo: str, files: list[str], revision: str, say=print, tries: int = 500) -> Path:
    """The folder holding `files`, downloaded if needed."""
    into = folder(repo, revision)
    todo = [f for f in files if not (into / f).exists()]
    if not todo:
        return into
    into.mkdir(parents=True, exist_ok=True)
    known = published(repo, revision)
    for name in todo:
        if name not in known:
            raise FileNotFoundError(f"{repo} has no file {name}")
        want, part = known[name], into / f"{name}.part"
        spoken = 0.0
        for attempt in range(tries):
            have = part.stat().st_size if part.exists() else 0
            if have == want["size"]:
                break
            try:
                with httpx.stream("GET", f"{HUB}/{repo}/resolve/{revision}/{name}", follow_redirects=True, timeout=QUIET,
                                  headers={"Range": f"bytes={have}-"} if have else {}) as r:
                    r.raise_for_status()
                    if have and r.status_code != 206:        # the server ignored the range and starts over
                        have = 0
                    with part.open("ab" if have else "wb") as f:
                        for chunk in r.iter_bytes(1 << 16):
                            f.write(chunk)
                            have += len(chunk)
                            if time.time() - spoken > 60:
                                spoken = time.time()
                                say(f"{name}: {have / 1e6:.0f} of {want['size'] / 1e6:.0f} MB")
            except httpx.HTTPStatusError as e:
                if e.response.status_code < 500 and e.response.status_code != 429:
                    raise                                    # gone or not allowed: trying again will not help
                time.sleep(min(30, 2 + attempt))
            except httpx.HTTPError:
                time.sleep(min(30, 1 + attempt))
        if part.stat().st_size != want["size"]:
            raise OSError(f"{name}: got {part.stat().st_size} of {want['size']} bytes; run it again to carry on")
        if want["sha256"] and sha256(part) != want["sha256"]:
            part.unlink()
            raise OSError(f"{name}: the downloaded file is damaged and was removed; run it again")
        part.replace(into / name)
        say(f"{name}: done")
    return into


def main() -> None:
    config, only = tomllib.loads(CONFIG.read_text(encoding="utf-8")), sys.argv[1:]
    for many in KINDS.values():
        for name, o in config.get(many, {}).items():
            if "repo" in o and (not only or name in only):
                print(f"{name}: {fetch(o['repo'], o['files'], o['revision'])}")


if __name__ == "__main__":
    main()
