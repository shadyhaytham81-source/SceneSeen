"""What models said, kept in data/benchmark/ so a combination is scored in seconds.

The key holds everything that changes an answer (model, revision, settings, inputs): change one and it is computed again.
"""
from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path
from typing import Callable

import numpy as np

SHARD = 2048


def key(**what) -> str:
    return hashlib.sha1(json.dumps(what, sort_keys=True, default=str).encode()).hexdigest()[:16]


def _replace(file: Path, write: Callable[[Path], None]) -> None:
    file.parent.mkdir(parents=True, exist_ok=True)
    tmp = file.with_name(f".{os.getpid()}-{file.name}")          # same ending: numpy adds .npy to anything else
    write(tmp)
    tmp.replace(file)


def answers(folder: Path, name: str, make: Callable[[], dict]) -> dict:
    """A small JSON answer, computed once."""
    file = folder / f"{name}.json"
    if file.exists():
        return json.loads(file.read_text(encoding="utf-8"))
    out = make()
    _replace(file, lambda f: f.write_text(json.dumps(out), encoding="utf-8"))
    return out


def vectors(folder: Path, name: str, inputs: list, embed: Callable[[list], np.ndarray],
            say: Callable[[str], None] | None = None) -> np.ndarray:
    """One vector per input, saved every 2048, so an interrupted run carries on where it stopped."""
    parts, began, done = [], time.time(), 0
    for i in range(0, len(inputs), SHARD):
        file = folder / name / f"{i // SHARD:04d}.npy"
        if not file.exists():
            made = embed(inputs[i:i + SHARD])
            _replace(file, lambda f: np.save(f, made))
            done += len(made)
            if say:
                left = (len(inputs) - i - len(made)) * (time.time() - began) / max(done, 1)
                say(f"{name}: {min(i + SHARD, len(inputs))}/{len(inputs)} images, about {left / 60:.0f} min left")
        parts.append(np.load(file))
    return np.vstack(parts)
