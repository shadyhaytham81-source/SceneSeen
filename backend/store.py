"""Everything the API knows, in memory, and saved to Supabase when it is connected (tables: db/schema.sql).

Change stored data through the methods below: they are what keeps the database up to date.
"""
from __future__ import annotations

import json
from collections import OrderedDict
from dataclasses import dataclass, field

import numpy as np

from .database import Database, vector_text
from .schemas import (Brand, Click, DetectedItem, Episode, ItemResults, MatchResult, Product, SavedItem, Scan, Show,
                      VerifiedItem)


NO_MATCH = "no close match yet"
KEEP_VECTORS = 5000               # garment embeddings kept for tap to fix (about 3 KB each); older scans must be redone


def _row(model, **more) -> dict:
    return {**model.model_dump(mode="json"), **more}


@dataclass
class Store:
    shows: dict[str, Show] = field(default_factory=dict)
    episodes: dict[str, Episode] = field(default_factory=dict)
    brands: dict[str, Brand] = field(default_factory=dict)
    products: dict[str, Product] = field(default_factory=dict)
    product_vectors: dict[str, np.ndarray] = field(default_factory=dict)
    scans: dict[str, Scan] = field(default_factory=dict)
    scan_vectors: dict[str, np.ndarray] = field(default_factory=dict)     # frame embeddings (scene recognition)
    scan_results: dict[str, list[ItemResults]] = field(default_factory=dict)
    item_vectors: OrderedDict[str, np.ndarray] = field(default_factory=OrderedDict)  # garment id -> embedding (memory only)
    matches: dict[str, MatchResult] = field(default_factory=dict)
    verified: dict[str, VerifiedItem] = field(default_factory=dict)
    clicks: list[Click] = field(default_factory=list)
    saved: list[SavedItem] = field(default_factory=list)
    views: list[tuple[str, str]] = field(default_factory=list)            # (product_id, scan_id)

    def approved_products(self, episode_id: str | None) -> set[str]:
        if not episode_id:
            return set()
        return {v.product_id for v in self.verified.values()
                if v.episode_id == episode_id and v.status == "approved"}

    # ---------------------------------------------------------------- changes
    db: Database | None = None

    def _save(self, table: str, rows: list[dict], key: str = "id") -> None:
        if self.db and rows:
            self.db.save(table, rows, key)

    def add_products(self, products: list[Product]) -> None:
        self.products.update({p.id: p for p in products})
        self._save("products", [p.model_dump(mode="json", exclude={"brand_name"}) for p in products])

    def add_scan(self, scan: Scan, frame_vector: np.ndarray, results: list[ItemResults]) -> None:
        self.scans[scan.id], self.scan_vectors[scan.id], self.scan_results[scan.id] = scan, frame_vector, results
        found = [(r.item, m) for r in results for m in r.matches]
        self.matches.update({m.id: m for _, m in found})
        self.views += [(m.product.id, scan.id) for _, m in found]
        self._save("scans", [_row(scan, frame_embedding=vector_text(frame_vector))])
        self._save("detected_items", [_row(r.item, scan_id=scan.id, position=n) for n, r in enumerate(results)])
        self._save_matches(results)

    def remember_vectors(self, vectors: dict[str, np.ndarray]) -> None:
        """Garment embeddings, so a viewer can correct a garment's type or colour without scanning again."""
        self.item_vectors.update(vectors)
        while len(self.item_vectors) > KEEP_VECTORS:
            self.item_vectors.popitem(last=False)

    def replace_item_results(self, scan_id: str, results: ItemResults) -> None:
        """A garment's products after the viewer changed its type or colour."""
        old = self.scan_results.get(scan_id, [])
        for n, r in enumerate(old):
            if r.item.id == results.item.id:
                old[n] = results
        self.matches.update({m.id: m for m in results.matches})
        self.views += [(m.product.id, scan_id) for m in results.matches]
        if self.db:
            self.db.remove("match_results", detected_item_id=f"eq.{results.item.id}")
        self._save_matches([results])

    def _save_matches(self, results: list[ItemResults]) -> None:
        self._save("match_results", [
            {"id": m.id, "detected_item_id": r.item.id, "product_id": m.product.id, "rank": m.rank,
             "similarity": m.similarity, "label": m.label.value} for r in results for m in r.matches])

    def update_scan(self, scan: Scan) -> None:
        """After a scan was tagged: its episode and the labels of its matches changed."""
        self._save("scans", [_row(scan)])
        self._save_matches(self.scan_results.get(scan.id, []))

    def add_click(self, click: Click) -> None:
        self.clicks.append(click)
        self._save("clicks", [_row(click)])

    def add_saved(self, item: SavedItem) -> None:
        self.saved.append(item)
        self._save("saved_items", [_row(item)], "user_id,product_id")

    def put_verified(self, item: VerifiedItem) -> None:
        self.verified[item.id] = item
        self._save("verified_items", [_row(item)])

    # ---------------------------------------------------------------- Supabase
    def connect(self, db: Database) -> None:
        """Load what earlier runs saved, then keep saving. Call it once the catalogue is loaded.

        Everything is held in memory; move reports and scans to queries when this gets slow (many thousands of scans).
        Products that a teammate uploaded are loaded too. To remove a brand for good, delete its row in `brands` and its
        catalogue folder on every computer that has it.
        """
        own_brands, own_products = list(self.brands.values()), list(self.products.values())
        self.brands = {r["id"]: Brand(**r) for r in db.read("brands")} | self.brands
        self.products = {r["id"]: Product(**r, brand_name=self.brands[r["brand_id"]].name)
                         for r in db.read("products")} | self.products
        self.shows.update({r["id"]: Show(**r) for r in db.read("shows")})
        self.episodes.update({r["id"]: Episode(**r) for r in db.read("episodes")})
        self.verified.update({r["id"]: VerifiedItem(**r) for r in db.read("verified_items")})
        self.clicks += [Click(**r) for r in db.read("clicks")]
        self.saved += [SavedItem(**r) for r in db.read("saved_items", "user_id,product_id")]
        for r in db.read("scans"):
            scan = Scan(**r)
            self.scans[scan.id], self.scan_results[scan.id] = scan, []
            if r["frame_embedding"]:
                self.scan_vectors[scan.id] = np.array(json.loads(r["frame_embedding"]), dtype=np.float32)
        results: dict[str, ItemResults] = {}
        for r in db.read("detected_items", "scan_id,position"):
            results[r["id"]] = ItemResults(item=DetectedItem(**r), matches=[])
            self.scan_results[r["scan_id"]].append(results[r["id"]])
        scan_of = {res.item.id: sid for sid, all_ in self.scan_results.items() for res in all_}
        for r in db.read("match_results", "detected_item_id,rank"):
            product = self.products.get(r["product_id"])
            if product:
                m = MatchResult(**{**r, "product": product, "link": f"/r/{r['id']}?product={product.id}"})
                results[r["detected_item_id"]].matches.append(m)
                self.matches[m.id] = m
                self.views.append((product.id, scan_of[r["detected_item_id"]]))
        for res in results.values():
            res.message = None if res.matches else NO_MATCH
        self.db = db
        self._save("brands", [_row(b) for b in own_brands])
        self.add_products(own_products)


store = Store()
