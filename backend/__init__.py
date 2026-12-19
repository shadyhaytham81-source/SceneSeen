"""SceneSeen platform API: auth, catalogue, studio, publishing, discovery, analytics (docs/ARCHITECTURE.md)."""
import os as _os
from pathlib import Path as _Path

# Local model weights live in ~/.cache/sceneseen-hf when present. Set before transformers / open_clip are imported; HF_HOME in the environment wins.
_hf = _Path.home() / ".cache" / "sceneseen-hf"
if _hf.is_dir():
    _os.environ.setdefault("HF_HOME", str(_hf))
