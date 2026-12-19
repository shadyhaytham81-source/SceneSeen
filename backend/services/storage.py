"""File storage behind one small interface: local disk, or Supabase Storage (private bucket).

Keys look like "product/ab/abcd….jpg". `media/` keys are public images (product photos, published thumbs);
everything else (videos, unpublished frames) is private and only leaves through an authorised route or a signed link.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import shutil
import time
from functools import lru_cache
from pathlib import Path

from ..errors import ApiError
from ..settings import get_settings

KEY = re.compile(r"^[a-z0-9_\-]+(/[A-Za-z0-9_\-.]+){1,5}$")


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root

    def path(self, key: str) -> Path:
        if not KEY.match(key) or ".." in key:
            raise ApiError(404, "No such file.")
        return self.root / key

    def put(self, key: str, data: bytes) -> str:
        p = self.path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        t = p.with_name(p.name + ".tmp")
        t.write_bytes(data)
        os.replace(t, p)
        return key

    def put_file(self, key: str, src: Path, move: bool = False) -> str:
        p = self.path(key)
        p.parent.mkdir(parents=True, exist_ok=True)
        if move:
            shutil.move(str(src), p)
        else:
            try:
                os.link(src, p)            # no second copy of a large video on the same disk
            except OSError:
                shutil.copyfile(src, p)
        return key

    def get(self, key: str) -> bytes:
        p = self.path(key)
        if not p.is_file():
            raise ApiError(404, "No such file.")
        return p.read_bytes()

    def exists(self, key: str) -> bool:
        return self.path(key).is_file()

    def local(self, key: str) -> Path:
        p = self.path(key)
        if not p.is_file():
            raise ApiError(404, "No such file.")
        return p

    def delete(self, key: str) -> None:
        self.path(key).unlink(missing_ok=True)


class SupabaseStorage(LocalStorage):
    """Writes go to a private Supabase bucket; reads keep a local cache so the AI worker can open files."""
    bucket = "sceneseen"

    def __init__(self, root: Path, url: str, key: str):
        import httpx
        super().__init__(root)
        self.http = httpx.Client(base_url=f"{url}/storage/v1", headers={"Authorization": f"Bearer {key}", "apikey": key}, timeout=60)

    def put(self, key, data):
        super().put(key, data)
        self.http.post(f"/object/{self.bucket}/{key}", content=data, headers={"x-upsert": "true"}).raise_for_status()
        return key

    def put_file(self, key, src, move=False):
        super().put_file(key, src, move)
        with self.path(key).open("rb") as f:
            self.http.post(f"/object/{self.bucket}/{key}", content=f, headers={"x-upsert": "true"}).raise_for_status()
        return key

    def local(self, key):
        p = self.path(key)
        if not p.is_file():
            r = self.http.get(f"/object/authenticated/{self.bucket}/{key}")
            if r.status_code != 200:
                raise ApiError(404, "No such file.")
            super().put(key, r.content)
        return p

    def get(self, key):
        return self.local(key).read_bytes()

    def exists(self, key):
        return self.path(key).is_file() or self.http.head(f"/object/authenticated/{self.bucket}/{key}").status_code == 200

    def delete(self, key):
        super().delete(key)
        self.http.delete(f"/object/{self.bucket}/{key}")


@lru_cache
def storage() -> LocalStorage:
    s = get_settings()
    root = Path(s.var_dir) / "files"
    if s.storage == "supabase":
        return SupabaseStorage(root, s.supabase_url, s.supabase_service_key)
    return LocalStorage(root)


# ---- signed links to private files (Studio video/frames in <img>/<video> tags, which cannot send a bearer token)

def sign(key: str, minutes: int = 120) -> str:
    s = get_settings()
    exp = int(time.time()) + minutes * 60
    exp -= exp % 600                       # stable for a few minutes so browsers can cache
    mac = hmac.new(("file:" + s.jwt_secret).encode(), f"{key}|{exp}".encode(),
                   hashlib.sha256).hexdigest()[:40]
    return f"{s.api_url}/api/v1/files/{key}?e={exp}&s={mac}"


def verify(key: str, exp: int, mac: str) -> bool:
    s = get_settings()
    good = hmac.new(("file:" + s.jwt_secret).encode(), f"{key}|{exp}".encode(),
                    hashlib.sha256).hexdigest()[:40]
    return exp >= time.time() and hmac.compare_digest(good, mac)


def public_url(key: str | None) -> str | None:
    return f"{get_settings().api_url}/media/{key}" if key else None
