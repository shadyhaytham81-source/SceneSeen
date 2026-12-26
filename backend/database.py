"""Supabase over its REST API: tables and accounts. Used by store.py and auth.py when SUPABASE_URL is set.

Writes are queued and sent in order by one thread, so a scan never waits for the database.
"""
from __future__ import annotations

import json
import logging
import queue
import threading
import time

import httpx
import numpy as np

from .schemas import Role, User

log = logging.getLogger("sceneseen.backend.database")
PAGE = 1000                         # most rows Supabase returns per request
USER_SECONDS = 60                   # how long a checked login is trusted, so a role change takes at most this long


def vector_text(v: np.ndarray) -> str:
    """A vector as Postgres reads it."""
    return json.dumps([round(float(x), 6) for x in v])


class Database:
    def __init__(self, url: str, secret_key: str, transport: httpx.BaseTransport | None = None, retry_wait: float = 2.0):
        self.http = httpx.Client(base_url=url.rstrip("/"), timeout=20, transport=transport,
                                 headers={"apikey": secret_key, "Authorization": f"Bearer {secret_key}"})
        self.retry_wait = retry_wait
        self._users: dict[str, tuple[float, User]] = {}
        self._queue: queue.Queue = queue.Queue()
        threading.Thread(target=self._write_all, daemon=True).start()

    # ---- tables
    def read(self, table: str, order: str = "id", **where: str) -> list[dict]:
        """Every row, or those that match, such as product_id="eq.5"."""
        rows: list[dict] = []
        while True:
            r = self.http.get(f"/rest/v1/{table}", params={"select": "*", "order": order, "limit": PAGE, "offset": len(rows), **where})
            r.raise_for_status()
            page = r.json()
            rows += page
            if len(page) < PAGE:
                return rows

    def call(self, function: str, **args) -> list[dict]:
        r = self.http.post(f"/rest/v1/rpc/{function}", json=args)
        r.raise_for_status()
        return r.json()

    def delete(self, table: str, **where: str) -> None:
        if not where:
            raise ValueError("refusing to delete a whole table")
        self.http.delete(f"/rest/v1/{table}", params=where).raise_for_status()

    def save(self, table: str, rows: list[dict], key: str = "id") -> None:
        """Insert or update, soon."""
        for i in range(0, len(rows), 500):
            self._queue.put((table, rows[i:i + 500], key))

    def remove(self, table: str, **where: str) -> None:
        """Delete, soon: after the saves queued before it."""
        if not where:
            raise ValueError("refusing to delete a whole table")
        self._queue.put((table, None, where))

    def flush(self) -> None:
        """Wait until everything queued has been sent."""
        self._queue.join()

    def _write_all(self) -> None:
        while True:
            table, rows, key = self._queue.get()
            try:
                if rows is None:
                    self.delete(table, **key)
                else:
                    self.write(table, rows, key)
            except Exception:
                log.exception("%d rows could not be saved to '%s'", len(rows), table)
            finally:
                self._queue.task_done()

    def write(self, table: str, rows: list[dict], key: str = "id", tries: int = 3) -> None:
        """Insert or update now, and fail loudly."""
        for left in range(tries - 1, -1, -1):
            try:
                r = self.http.post(f"/rest/v1/{table}", params={"on_conflict": key}, json=rows,
                                   headers={"Prefer": "resolution=merge-duplicates,return=minimal"})
                if r.status_code < 500:
                    if r.is_error:                                # our mistake (bad column, missing row): retrying cannot help
                        raise ValueError(f"{r.status_code} {r.text[:300]}")
                    return
            except httpx.TransportError:
                if not left:
                    raise
            if not left:
                r.raise_for_status()
            time.sleep(self.retry_wait)

    # ---- accounts
    def user(self, token: str) -> User | None:
        """Who this login belongs to; None if it is not valid."""
        known = self._users.get(token)
        if known and known[0] > time.monotonic():
            return known[1]
        r = self.http.get("/auth/v1/user", headers={"Authorization": f"Bearer {token}"})
        if r.status_code in (400, 401, 403):
            return None
        r.raise_for_status()
        uid = r.json()["id"]
        p = self.http.get("/rest/v1/users", params={"select": "role,brand_id", "id": f"eq.{uid}"})
        p.raise_for_status()
        profile = (p.json() or [{"role": "viewer", "brand_id": None}])[0]
        user = User(id=uid, role=Role(profile["role"]), brand_id=profile["brand_id"])
        if len(self._users) > 5000:
            self._users.clear()
        self._users[token] = (time.monotonic() + USER_SECONDS, user)
        return user
