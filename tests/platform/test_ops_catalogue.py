"""Operator product catalogue: search, filters, sorting, editing, archive, bulk, export, quality checks, re-classification, persistence."""
import csv
import io
import json

import numpy as np
import pytest
from sqlalchemy import select

from backend.db import models as M
from backend.db import session as DB
from backend.services import jobs, similar

V = np.eye(512, dtype=np.float32)[0].tolist()


@pytest.fixture
def cat(ops, fake_ai):
    """Two brands, a spread of products."""
    w = ops
    w.db.query(M.Product).delete()
    w.db.commit()
    w.b2 = w.brand(w.brand_org, "Delta Wear")
    def P(b, title, ptype, colors=(), **kw):
        p = w.product(b, title, ptype, **kw)
        p.colors = list(colors)
        return p
    w.p = {
        "tee": P(w.br, "White cotton tee", "tshirt", ["white"], vec=V, price=300, sku="TEE-1", available=True),
        "shirt": P(w.br, "Linen shirt", "shirt", ["blue", "white"], vec=V, price=900, sku="SH-9"),
        "free": P(w.br, "Gift card", None, price=None, available=False),
        "hood": P(w.b2, "Black hoodie", "hoodie", ["black"], vec=V, price=1500, sku="HD-1"),
    }
    w.p["hood"].umbrella = "upper_layers"
    w.p["free"].umbrella = None
    w.db.commit()
    for p in w.p.values():
        w.db.refresh(p)
    w.get = lambda q="": w.call("GET", "/ops/products" + q).json()
    w.titles = lambda q="": [x["title"] for x in w.get(q)["items"]]
    return w


def test_search_filters_sorting_and_paging(cat):
    w = cat
    assert w.get()["total"] == 4
    assert w.titles("?q=tee") == ["White cotton tee"] and w.titles("?q=sh-9") == ["Linen shirt"]                  # title or sku
    assert w.titles("?q=%25") == [] and w.titles("?q=_ee") == []                                                  # LIKE wildcards are literal
    assert sorted(w.titles(f"?brand_id={w.b2.id}")) == ["Black hoodie"]
    assert w.titles("?umbrella=upper_layers") == ["Black hoodie"] and w.titles("?type=shirt") == ["Linen shirt"]
    assert w.titles("?type=unknown") == ["Gift card"] and sorted(w.titles("?colour=white")) == ["Linen shirt", "White cotton tee"]
    assert w.titles("?price_min=500&price_max=1000&sort=price") == ["Linen shirt"] and sorted(w.titles("?price_min=1000")) == ["Black hoodie"]
    assert w.titles("?available=false") == ["Gift card"] and w.titles("?visible=false") == []
    assert w.titles("?embedding=none") == ["Gift card"] and sorted(w.titles("?embedding=ready")) == ["Black hoodie", "Linen shirt", "White cotton tee"]
    assert len(w.titles("?has_images=false")) == 4 and w.titles("?has_images=true") == []                  # the stand-in rows have vectors but no stored file
    assert w.titles("?sort=title&order=asc") == ["Black hoodie", "Gift card", "Linen shirt", "White cotton tee"]
    assert w.titles("?sort=price&order=desc")[:2] == ["Black hoodie", "Linen shirt"] and w.titles("?sort=price&order=asc")[-1] == "Gift card"      # no price sorts last
    assert w.titles("?sort=brand&order=asc")[0] == "Black hoodie" and w.titles("?sort=brand&order=desc")[-1] == "Black hoodie"
    pg = w.get("?sort=title&order=asc&limit=2&offset=1")
    assert pg["total"] == 4 and [x["title"] for x in pg["items"]] == ["Gift card", "Linen shirt"]
    assert w.call("GET", "/ops/products?sort=color").status_code == 422 and w.call("GET", "/ops/products?limit=1000").status_code == 422
    row = w.get("?q=hoodie")["items"][0]
    assert row["brand"]["name"] == "Delta Wear" and row["embedding_status"] == "ready" and row["archived"] is False and "issues" in row


def test_embedding_states(cat):
    w = cat
    w.db.add(M.ProductImage(product_id=w.p["free"].id, source_url="https://x/a.jpg", error="ingest: nope"))
    w.db.add(M.ProductImage(product_id=w.p["hood"].id, source_url="https://x/b.jpg"))
    w.db.commit()
    assert w.titles("?embedding=failed") == ["Gift card"] and w.titles("?embedding=waiting") == []
    w.db.query(M.ProductImage).filter(M.ProductImage.product_id == w.p["hood"].id, M.ProductImage.embedding.is_not(None)).delete()
    w.db.commit()
    assert w.titles("?embedding=waiting") == ["Black hoodie"]


def test_quality_checks(cat):
    w = cat
    w.p["free"].sync_issue = "missing_from_source"
    w.db.add(M.Product(brand_id=w.br.id, source_id="dup1", title="WHITE  cotton-tee!", url="https://x/y", product_type="tshirt", colors=[], price=10))
    w.db.add(M.Product(brand_id=w.b2.id, source_id="dup2", title="White cotton tee", url="https://x/y", product_type="tshirt", colors=[], price=10))   # other brand: not a duplicate
    for owner, sha in ((w.p["shirt"], "a" * 64), (w.p["hood"], "a" * 64)):
        w.db.add(M.ProductImage(product_id=owner.id, storage_key=f"media/product/xx/{owner.id[:8]}.jpg", sha256=sha))
    w.db.commit()
    q = w.call("GET", "/ops/products/quality").json()
    assert q["total"] == 6 and q["unknown_type"] == 1 and q["no_price"] == 1 and q["broken_link"] == 1
    assert q["duplicate_title"] == 2 and q["duplicate_image"] == 2 and q["duplicate"] == 4 and q["no_image"] == 4
    assert sorted(w.titles("?issue=duplicate")) == sorted(["Black hoodie", "Linen shirt", "White cotton tee", "WHITE  cotton-tee!"])
    assert w.titles("?issue=broken_link") == ["Gift card"] and w.titles("?issue=no_price") == ["Gift card"] and w.titles("?issue=unknown_type") == ["Gift card"]
    gift = w.get("?q=gift")["items"][0]
    assert gift["issues"] == ["no_image", "unknown_type", "no_price", "broken_link"]
    assert w.call("GET", f"/ops/products/quality?brand_id={w.b2.id}").json()["total"] == 2
    # Arabic titles that differ are not duplicates of each other (the check must not strip non-Latin letters to nothing)
    for i, t in enumerate(("قميص كتان", "بنطلون جينز")):
        w.db.add(M.Product(brand_id=w.b2.id, source_id=f"ar{i}", title=t, url="https://x/z", product_type="shirt", colors=[], price=5))
    w.db.commit()
    assert not [x for x in w.get("?issue=duplicate&limit=100")["items"] if x["title"] in ("قميص كتان", "بنطلون جينز")]
    w.db.add(M.Product(brand_id=w.b2.id, source_id="ar9", title="قميص-كتان", url="https://x/z", product_type="shirt", colors=[], price=5))
    w.db.commit()
    assert {x["title"] for x in w.get("?issue=duplicate&limit=100")["items"] if "قميص" in x["title"]} == {"قميص كتان", "قميص-كتان"}


def test_edit_reclassifies_overrides_and_reopens_identity_bound_approvals(cat):
    w = cat
    pid = w.p["tee"].id
    r = w.call("PATCH", f"/ops/products/{pid}", json={"price": 350, "available": False, "visible": False})
    assert r.status_code == 200 and r.json()["price"] == 350 and r.json()["available"] is False and r.json()["product_type"] == "tshirt"
    assert w.call("PATCH", f"/ops/products/{pid}", json={"title": "Black hooded sweatshirt hoodie", "colors": ["black"]}).json()["product_type"] == "hoodie"
    assert w.call("PATCH", f"/ops/products/{pid}", json={"product_type": "jacket"}).json()["umbrella"] == "outerwear"
    assert w.call("PATCH", f"/ops/products/{pid}", json={"product_type": "spaceship"}).status_code == 422
    assert w.call("PATCH", f"/ops/products/{pid}", json={"url": "javascript:alert(1)"}).status_code == 422
    assert w.call("PATCH", f"/ops/products/{pid}", json={"title": None}).status_code == 422
    assert w.call("PATCH", f"/ops/products/{pid}", json={"moderation": "approved"}).status_code == 422             # unknown field
    assert w.call("PATCH", f"/ops/products/{pid}", json={"available": None}).status_code == 200                      # null is not "false"
    assert w.call("PATCH", "/ops/products/not-a-uuid", json={"price": 1}).status_code == 404
    # a type change re-embeds (the crop depends on it): vectors cleared, embedding queued
    w.db.expire_all()
    assert all(i.embedding is None for i in w.db.get(M.Product, pid).images)
    assert w.db.scalar(select(M.Job).where(M.Job.kind == "embed_brand", M.Job.brand_id == w.br.id)) is not None
    # an approved identification of this product is reopened when what the product IS changes
    inst = w.obj(w.ep, w.shots(w.ep)[:1])
    pl = M.Placement(instance_id=inst.id, product_id=pid, brand_id=w.br.id, evidence_kind="manual", evidence="sheet", status="approved", reviewed_by=w.verifier.id)
    w.db.add(pl)
    w.db.commit()
    w.call("PATCH", f"/ops/products/{pid}", json={"url": "https://shop.example/new-link"})
    w.db.refresh(pl)
    assert pl.status != "approved"


def test_archived_products_are_never_visible_or_matchable(cat):
    w = cat
    hood = w.p["hood"]
    public = lambda: w.client.get(f"/api/v1/products/{hood.id}").status_code
    assert public() == 200
    vec = np.asarray(V, np.float32)
    found = lambda: [m["product"].id for m in similar.find(w.db, vec, "Black hoodie", "hoodie", "black", min_similarity=0)[0]]
    assert hood.id in found()
    r = w.call("POST", f"/ops/products/{hood.id}/archive")
    assert r.status_code == 200 and r.json()["archived"] is True and r.json()["moderation"] == "archived" and r.json()["archived_at"]
    w.db.expire_all()
    assert public() == 404 and hood.id not in found()
    assert "Black hoodie" not in str(w.client.get("/api/v1/search?q=hoodie").json())
    assert "Black hoodie" not in w.titles() and w.titles("?archived=only") == ["Black hoodie"] and "Black hoodie" in w.titles("?archived=include")
    assert w.call("POST", f"/ops/products/{hood.id}/archive").status_code == 200                       # idempotent
    # a brand cannot undo it by editing visibility through its own API
    w.client.put(f"/api/v1/brand/{w.b2.id}/products/{hood.id}", headers=w.headers(w.partner), json={"title": "Black hoodie", "url": "https://x/h", "visible": True})
    w.db.expire_all()
    assert w.db.get(M.Product, hood.id).moderation == "archived" and public() == 404
    # re-importing the brand's catalogue does not bring it back
    from backend.services import catalogue
    catalogue.upsert(w.db, w.b2.id, [dict(source_id=hood.source_id, title="Black hoodie", description="", category="Hoodie", sku=None, url="https://x/h", price=1, compare_at_price=None,
                                          images=[], variants=[], color_options=[], available=True)])
    w.db.commit()
    assert w.db.get(M.Product, hood.id).moderation == "archived"
    assert w.call("POST", f"/ops/products/{hood.id}/unarchive").json()["archived"] is False
    w.db.expire_all()
    assert public() == 200 and hood.id in found()
    # unarchive restores what it was before: an admin-rejected product stays rejected
    tee = w.p["tee"]
    tee.moderation = "rejected"
    w.db.commit()
    w.call("POST", f"/ops/products/{tee.id}/archive")
    assert w.call("POST", f"/ops/products/{tee.id}/unarchive").json()["moderation"] == "rejected"


def test_bulk_actions(cat):
    w = cat
    ids = [w.p["tee"].id, w.p["shirt"].id, w.p["hood"].id]
    run = lambda action, **kw: w.call("POST", "/ops/products/bulk", json={"ids": ids, "action": action} | kw)
    assert run("hide").json()["changed"] == 3 and run("hide").json()["changed"] == 0                   # second time: nothing to change
    assert w.titles("?visible=false&sort=title&order=asc") == ["Black hoodie", "Linen shirt", "White cotton tee"]
    assert run("unhide").json()["changed"] == 3
    r = run("reembed").json()
    assert r["changed"] == 3 and len(r["embed_jobs"]) == 2                                              # one embedding job per brand
    w.db.expire_all()
    assert all(i.embedding is None for p in w.db.scalars(select(M.Product).where(M.Product.id.in_(ids))) for i in p.images)
    t = run("set_type", product_type="jacket").json()
    assert t["changed"] == 3 and w.titles("?type=jacket&limit=10").__len__() == 3
    assert run("set_type").status_code == 422 and run("set_type", product_type="nonsense").status_code == 422
    assert run("archive").json()["changed"] == 3 and w.get()["total"] == 1
    assert run("unarchive").json()["changed"] == 3 and w.get()["total"] == 4
    odd = w.call("POST", "/ops/products/bulk", json={"ids": ids + ["00000000-0000-0000-0000-000000000000"], "action": "hide"}).json()
    assert odd["requested"] == 4 and odd["found"] == 3 and odd["not_found"] == 1
    assert w.call("POST", "/ops/products/bulk", json={"ids": ["x"], "action": "hide"}).status_code == 422
    assert w.call("POST", "/ops/products/bulk", json={"ids": [], "action": "hide"}).status_code == 422
    assert w.call("POST", "/ops/products/bulk", json={"ids": [ids[0]] * 501, "action": "hide"}).status_code == 422
    assert w.call("POST", "/ops/products/bulk", json={"ids": ids, "action": "delete"}).status_code == 422
    assert w.db.scalar(select(M.AuditLog).where(M.AuditLog.action == "product.bulk")) is not None


def test_export_csv_and_json_with_the_same_filters(cat):
    w = cat
    w.p["shirt"].title = '=HYPERLINK("http://evil","click")'
    w.db.commit()
    r = w.call("GET", "/ops/products/export?format=csv&sort=title&order=asc")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv") and "attachment" in r.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(r.text.lstrip("﻿"))))
    assert len(rows) == 4 and {"id", "brand", "title", "product_type", "price", "issues", "embedding_status"} <= set(rows[0])
    assert next(x for x in rows if "HYPERLINK" in x["title"])["title"].startswith("'=")                      # formulas neutralised
    j = w.call("GET", f"/ops/products/export?format=json&brand_id={w.b2.id}").json()
    assert j["total"] == 1 and j["items"][0]["title"] == "Black hoodie" and j["items"][0]["brand"]["name"] == "Delta Wear"
    assert w.call("GET", "/ops/products/export?format=xml").status_code == 422


def test_reclassify_dry_run_then_apply_fixes_old_rows_without_a_reimport(cat):
    w = cat
    old = w.product(w.br, "White T-shirt", "shirt", vec=V, category="T-Shirt")                          # the old bug: T-shirt filed as shirt
    w.db.refresh(old)
    keep = w.p["shirt"]
    w.p["free"].product_type = "jacket"                                                                    # the rules no longer see it: the type is kept
    w.db.commit()
    dry = w.call("POST", "/ops/products/reclassify", json={}).json()
    assert dry["dry_run"] is True and dry["applied"] is False and dry["type_changes"] >= 1 and dry["embed_jobs"] == []
    assert {"from": "shirt", "to": "tshirt", "count": 1} in dry["transitions"] and dry["kept_unrecognised"] >= 1
    s = next(x for x in dry["sample"] if x["product_id"] == old.id)
    assert (s["from_type"], s["to_type"]) == ("shirt", "tshirt")
    w.db.expire_all()
    assert w.db.get(M.Product, old.id).product_type == "shirt" and w.db.get(M.Product, old.id).images[0].embedding is not None       # a dry run changes nothing
    done = w.call("POST", "/ops/products/reclassify", json={"apply": True, "brand_id": w.br.id}).json()
    assert done["applied"] is True and done["embed_jobs"]
    w.db.expire_all()
    p = w.db.get(M.Product, old.id)
    assert (p.product_type, p.umbrella) == ("tshirt", "tops") and all(i.embedding is None for i in p.images)       # re-embedded with the right garment crop
    assert w.db.get(M.Product, keep.id).product_type == "shirt" and w.db.get(M.Product, w.p["free"].id).product_type == "jacket"
    again = w.call("POST", "/ops/products/reclassify", json={"brand_id": w.br.id}).json()
    assert again["type_changes"] == 0                                                                      # idempotent
    assert w.db.scalar(select(M.AuditLog).where(M.AuditLog.action == "catalogue.reclassified")) is not None


def test_reclassifying_a_product_used_in_an_approved_placement_reopens_it_and_says_so(cat):
    w = cat
    old = w.product(w.br, "White T-shirt", "shirt", category="T-Shirt")
    inst = w.obj(w.ep, w.shots(w.ep)[:1])
    pl = M.Placement(instance_id=inst.id, product_id=old.id, brand_id=w.br.id, evidence_kind="manual", evidence="sheet", status="approved", reviewed_by=w.verifier.id)
    w.db.add(pl)
    w.db.commit()
    dry = w.call("POST", "/ops/products/reclassify", json={"brand_id": w.br.id}).json()
    assert next(x for x in dry["sample"] if x["product_id"] == old.id)["placements_reopened"] == 1
    w.db.refresh(pl)
    assert pl.status == "approved"
    done = w.call("POST", "/ops/products/reclassify", json={"brand_id": w.br.id, "apply": True}).json()
    assert done["placements_reopened"] == 1
    w.db.refresh(pl)
    assert pl.status != "approved"


def test_products_persist_across_a_restart(cat):
    """New engine, new session: nothing lives only in memory."""
    w = cat
    made = w.call("PATCH", f"/ops/products/{w.p['tee'].id}", json={"price": 777, "product_type": "polo"}).json()
    w.call("POST", f"/ops/products/{w.p['hood'].id}/archive")
    DB.engine().dispose()
    DB.factory.cache_clear()
    with DB.session_scope() as fresh:
        tee = fresh.get(M.Product, made["id"])
        assert (tee.price, tee.product_type) == (777, "polo") and len(tee.images) == 1 and tee.images[0].embedding is None
        assert fresh.get(M.Product, w.p["hood"].id).moderation == "archived"
        assert fresh.scalar(select(M.Product.id).where(M.Product.title == "Linen shirt")) == w.p["shirt"].id
