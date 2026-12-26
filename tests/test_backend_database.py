"""Saving to Supabase and loading it back, against a stand-in that enforces the tables in backend/db/schema.sql."""
import json
import os
import re
from pathlib import Path

os.environ["SUPABASE_URL"] = ""          # tests never touch the real database, whatever .env says

import httpx
import numpy as np
import pytest
from fastapi import HTTPException

from backend import auth
from backend.database import Database
from backend.schemas import (Box, Brand, Click, DetectedItem, ItemResults, MatchLabel, MatchResult, Product, Role, SavedItem,
                             Scan, VerifiedItem)
from backend.store import Store

SCHEMA = (Path(__file__).parent.parent / "backend/db/schema.sql").read_text()
UID = "11111111-1111-1111-1111-111111111111"


class FakeSupabase:
    def __init__(self):
        self.tables, self.columns, self.links, self.down = {}, {}, {}, 0
        for name, body in re.findall(r"create table (\w+) \((.*?)\n\);", SCHEMA, re.S):
            rows = [l.split() for l in body.splitlines() if l.strip() and not re.match(r"\s*(unique|primary key)", l)]
            self.tables[name], self.columns[name] = {}, {r[0] for r in rows}
            self.links[name] = {c: t for c, t in re.findall(r"^\s+(\w+) .*references (\w+)", body, re.M) if t != "auth"}
        self.tables["users"][UID] = {"id": UID, "role": "stylist", "brand_id": None}
        self.tables["shows"]["s"] = {"id": "s", "title": "Show", "type": "series"}
        self.tables["episodes"]["e"] = {"id": "e", "show_id": "s", "season": 1, "number": 1}

    def __call__(self, req: httpx.Request) -> httpx.Response:
        assert req.headers["apikey"] == "secret"
        if self.down:
            self.down -= 1
            return httpx.Response(503)
        if req.url.path == "/auth/v1/user":
            return httpx.Response(200, json={"id": UID}) if req.headers["authorization"] == "Bearer good" else httpx.Response(403)
        table, q = req.url.path.rsplit("/", 1)[1], req.url.params
        if req.method == "GET":
            rows = list(self.tables[table].values())
            if "id" in q:
                return httpx.Response(200, json=[r for r in rows if f"eq.{r['id']}" == q["id"]])
            rows.sort(key=lambda r: [r[c] for c in q["order"].split(",")])
            blank = dict.fromkeys(self.columns[table])
            return httpx.Response(200, json=[{**blank, **r} for r in rows[int(q["offset"]):][:int(q["limit"])]])
        if req.method == "DELETE":
            (column, value), = q.items()
            self.tables[table] = {k: r for k, r in self.tables[table].items() if f"eq.{r.get(column)}" != value}
            return httpx.Response(204)
        for row in json.loads(req.content):
            assert set(row) <= self.columns[table], (table, set(row) - self.columns[table])
            for column, target in self.links[table].items():
                assert row.get(column) is None or row[column] in self.tables[target], (table, column)
            key = "|".join(row[k] for k in q["on_conflict"].split(","))
            self.tables[table][key] = {**self.tables[table].get(key, {}), **row}
        return httpx.Response(201)


@pytest.fixture
def fake():
    return FakeSupabase()


def _started(fake):
    """The backend after a (re)start: the catalogue comes from disk, the rest from the database."""
    store = Store()
    store.brands["b"] = Brand(id="b", name="Brand")
    store.products["b-1"] = Product(id="b-1", brand_id="b", brand_name="Brand", title="Coat", category="coat", product_url="https://x")
    store.connect(Database("https://db", "secret", httpx.MockTransport(fake), retry_wait=0))
    return store


def test_everything_survives_a_restart(fake, caplog):
    store = _started(fake)
    item = DetectedItem(category="coat", label="Black coat", confidence=0.6, box=Box(x=0, y=0, w=1, h=1))
    bare = DetectedItem(category="hat", confidence=0.5, box=Box(x=0, y=0, w=1, h=1))
    match = MatchResult(rank=1, similarity=0.7, label=MatchLabel.similar, product=store.products["b-1"], link="/r/x")
    scan = Scan(input_kind="camera", user_id=UID, processing_ms=5)
    vector = np.eye(512, dtype=np.float32)[3]
    fake.down = 1                                                        # a short outage loses nothing
    store.add_scan(scan, vector, [ItemResults(item=item, matches=[match]), ItemResults(item=bare, matches=[])])
    scan.episode_id, match.label = "e", MatchLabel.exact
    store.update_scan(scan)
    store.add_click(Click(match_id=match.id, product_id="b-1", user_id=UID))
    store.add_saved(SavedItem(user_id=UID, product_id="b-1"))
    store.put_verified(VerifiedItem(episode_id="e", product_id="b-1", confirmed_by=UID, status="approved"))
    store.db.flush()
    assert not caplog.records

    again = _started(fake)
    assert again.scans == {scan.id: scan}
    assert np.allclose(again.scan_vectors[scan.id], vector)
    first, second = again.scan_results[scan.id]
    assert (first.item.label, first.matches[0].label, first.matches[0].product.title) == ("Black coat", "Exact", "Coat")
    assert second.matches == [] and second.message
    assert again.views == store.views == [("b-1", scan.id)]
    assert again.clicks == store.clicks and again.saved == store.saved
    assert again.approved_products("e") == {"b-1"}


def test_tap_to_fix_replaces_a_garments_saved_matches(fake):
    store = _started(fake)
    store.products["b-2"] = Product(id="b-2", brand_id="b", title="Jacket", category="jacket", product_url="https://y")
    store.add_products([store.products["b-2"]])
    item = DetectedItem(category="coat", confidence=0.6, box=Box(x=0, y=0, w=1, h=1))
    first = MatchResult(rank=1, similarity=0.7, label=MatchLabel.similar, product=store.products["b-1"], link="/r/a")
    scan = Scan(input_kind="camera")
    store.add_scan(scan, np.eye(512, dtype=np.float32)[0], [ItemResults(item=item, matches=[first])])
    fixed = MatchResult(rank=1, similarity=0.6, label=MatchLabel.similar, product=store.products["b-2"], link="/r/b")
    store.replace_item_results(scan.id, ItemResults(item=item, matches=[fixed]))   # queued straight after the first save
    store.db.flush()
    assert [r["product_id"] for r in fake.tables["match_results"].values()] == ["b-2"]
    assert [m.product.id for m in _started(fake).scan_results[scan.id][0].matches] == ["b-2"]


def test_teammates_without_the_catalogue_see_its_products(fake):
    _started(fake).db.flush()
    teammate = Store()
    teammate.connect(Database("https://db", "secret", httpx.MockTransport(fake), retry_wait=0))
    assert teammate.products["b-1"].title == "Coat" and teammate.brands["b"].name == "Brand"


def test_reads_more_rows_than_one_page(fake):
    fake.tables["shows"].update({f"{n:04}": {"id": f"{n:04}", "title": "x", "type": "series"} for n in range(2100)})
    assert len(_started(fake).shows) == 2101


def test_the_role_comes_from_the_database_not_from_headers(fake, monkeypatch):
    monkeypatch.setattr(auth, "settings", type("S", (), {"supabase_url": "https://db"}))
    store = _started(fake)
    who = lambda token: auth.current_user("someone", "admin", None, token, store)
    assert who(None) is None                                            # X-User-Role: admin is ignored
    assert who("Bearer good").role == Role.stylist
    with pytest.raises(HTTPException) as e:
        who("Bearer forged")
    assert e.value.status_code == 401


def test_no_table_is_open_to_the_public_key():
    assert "enable row level security" in SCHEMA and "create policy" not in SCHEMA
    assert SCHEMA.rindex("create table") < SCHEMA.index("enable row level security")
