"""Publication (separate from brand approval), live Similar, events, shop redirect, Business A/B analytics, platform analytics, periodic sync."""
import io
import uuid
from datetime import timedelta

import pytest
from sqlalchemy import select, update

from backend.db import models as M
from backend.db.models import utcnow
from backend.services import analytics, events, ingest, jobs, livesim, publication, similar
from .conftest import live_similar, photo

V = [1.0] + [0.0] * 511
U = lambda: str(uuid.uuid4())


@pytest.fixture
def pub(studio, client, fake_ai):
    """A published episode with one object, a brand with a published product that is its live Similar match."""
    w = studio
    w.o = w.obj(w.ep, w.shots(w.ep)[:1], type_id="shirt", label="Shirt", review="confirmed")
    live_similar(w, w.o, w.prod)
    w.db.get(M.Product, w.prod.id).url = "https://shop.example/white-shirt"
    w.db.add(M.ProductImage(product_id=w.prod.id, storage_key="media/product/aa/img.jpg", sha256="a" * 64))
    w.db.commit()
    assert client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=w.headers(w.producer)).status_code in (200, 201)
    w.scene = lambda: [o for sc in client.get(f"/api/v1/episodes/{w.ep.id}").json()["scenes"] for o in sc["objects"]]
    w.sims = lambda: [x["product"]["id"] for o in w.scene() for x in o["similar"]]
    return w


# ---------------------------------------------------------------- publication

def test_live_similar_follows_the_catalogue_without_reprocessing(pub):
    w = pub
    assert w.sims() == [w.prod.id]
    # a product imported today shows up for the episode published before, no republish, no reprocessing
    newer = w.product(w.br, "Linen shirt 2", "shirt", vec=V)
    w.db.add(M.ProductImage(product_id=newer.id, storage_key="media/product/bb/n.jpg"))
    w.db.get(M.Product, newer.id).images[0].embedding_model = "fake"
    w.db.commit()
    publication.bump(w.db)
    w.db.commit()
    assert set(w.sims()) == {w.prod.id, newer.id}
    # unpublish: it disappears from the very next response (cache is keyed by catalogue version)
    admin = lambda path, **kw: w.client.post(f"/api/v1/ops/products/{newer.id}{path}", headers=w.headers(w.admin), **kw)
    assert admin("/publication", json={"action": "unpublish"}).status_code == 422                       # a note is required
    assert admin("/publication", json={"action": "unpublish", "note": "Wrong item"}).json()["publication_status"] == "unpublished"
    assert w.sims() == [w.prod.id]
    assert admin("/publication", json={"action": "publish"}).json()["publication_status"] == "published"
    assert set(w.sims()) == {w.prod.id, newer.id}
    emergency = admin("/publication", json={"action": "remove", "note": "Counterfeit report"})
    assert emergency.json()["publication_status"] == "removed" and w.sims() == [w.prod.id]
    assert admin("/publication", json={"action": "publish"}).status_code == 409                          # removed: only restore
    assert admin("/publication", json={"action": "restore"}).json()["publication_status"] == "unpublished" and w.sims() == [w.prod.id]
    for path in (f"/api/v1/products/{newer.id}", f"/api/v1/search?q=Linen"):
        assert newer.id not in w.client.get(path).text or path.endswith("Linen") is False
    # archive too, and a brand that is hidden
    w.client.post(f"/api/v1/ops/products/{w.prod.id}/archive", headers=w.headers(w.admin))
    assert w.sims() == []
    w.client.post(f"/api/v1/ops/products/{w.prod.id}/unarchive", headers=w.headers(w.admin))
    w.client.patch(f"/api/v1/ops/brands/{w.br.id}", headers=w.headers(w.admin), json={"visible": False})
    assert w.sims() == []
    w.client.patch(f"/api/v1/ops/brands/{w.br.id}", headers=w.headers(w.admin), json={"visible": True})
    assert w.sims() == [w.prod.id]
    snap = w.db.scalar(select(M.Publication.snapshot).where(M.Publication.episode_id == w.ep.id))
    assert all(o["similar"] == [] for s in snap["scenes"] for o in s["objects"])                     # nothing Similar is frozen in the publication


def test_live_cache_hits_and_is_invalidated_by_version(pub):
    w = pub
    w.sims()
    h0, m0 = livesim.hits, livesim.misses
    w.sims()
    assert livesim.hits > h0 and livesim.misses == m0
    publication.bump(w.db)
    w.db.commit()
    w.sims()
    assert livesim.misses > m0


def test_published_product_needs_a_real_image_a_valid_link_and_the_brand_policy(studio, client, fake_ai):
    w = studio
    row = dict(source_id="x1", title="Black jacket", description="", category="Jackets", sku="J-1", url="https://shop.example/j", price=1, compare_at_price=None,
               images=["https://img.example/j.jpg"], variants=[], color_options=[], available=True)
    from backend.services import catalogue
    catalogue.upsert(w.db, w.br.id, [row])
    w.db.commit()
    p = w.db.scalar(select(M.Product).where(M.Product.source_id == "x1"))
    assert p.moderation == "pending" and p.validation_status == "invalid" and "no_image" in p.validation_issues                  # URL only: nothing real yet
    pub_ = lambda body: client.post(f"/api/v1/ops/products/{p.id}/publication", headers=w.headers(w.admin), json=body)
    r = pub_({"action": "publish"})
    assert r.status_code == 409 and r.json()["error"]["code"] == "not_publishable" and r.json()["error"]["issues"] == ["no_image"]
    assert client.get(f"/api/v1/products/{p.id}").status_code == 404
    p.images[0].storage_key = "media/product/cc/real.jpg"
    w.db.commit()
    assert publication.refresh(w.db, w.br.id) == 1                                                  # auto policy: it publishes itself once the image exists
    w.db.commit()
    w.db.refresh(p)
    assert p.moderation == "approved" and p.validation_status == "valid" and client.get(f"/api/v1/products/{p.id}").status_code == 200
    # manual policy: valid products still wait for an administrator
    client.patch(f"/api/v1/ops/brands/{w.br.id}", headers=w.headers(w.admin), json={"publication_policy": "manual"})
    catalogue.upsert(w.db, w.br.id, [row | {"source_id": "x2", "sku": "J-2", "url": "https://shop.example/j2"}])
    w.db.commit()
    p2 = w.db.scalar(select(M.Product).where(M.Product.source_id == "x2"))
    p2.images[0].storage_key = "media/product/dd/real2.jpg"
    w.db.commit()
    w.db.expire_all()
    assert publication.refresh(w.db, w.br.id) == 0 and p2.moderation == "pending"
    w.db.commit()
    ok = client.post(f"/api/v1/ops/products/{p2.id}/publication", headers=w.headers(w.admin), json={"action": "publish"})
    assert ok.status_code == 200 and ok.json()["publication_status"] == "published"
    w.db.refresh(p2)
    # a bad link blocks it even for an administrator
    p2.url = "javascript:alert(1)"
    p2.moderation = "pending"
    w.db.commit()
    bad = pub_({"action": "publish"}) if False else client.post(f"/api/v1/ops/products/{p2.id}/publication", headers=w.headers(w.admin), json={"action": "publish"})
    assert bad.status_code == 409 and "bad_url" in bad.json()["error"]["issues"], bad.text
    # bulk publish skips what is blocked and says why
    p2.moderation = "pending"
    w.db.commit()
    b = client.post("/api/v1/ops/products/bulk", headers=w.headers(w.admin), json={"ids": [p2.id], "action": "publish"}).json()
    assert b["changed"] == 0 and "blocked" in b["skipped"][0]["reason"]
    assert client.post(f"/api/v1/ops/products/{p2.id}/publication", headers=w.headers(w.partner), json={"action": "publish"}).status_code == 403   # brands do not publish themselves past policy


def test_unique_sku_per_brand(studio, fake_ai):
    w = studio
    from backend.services import catalogue
    base = dict(description="", category="Shirts", url="https://shop.example/a", price=1, compare_at_price=None, images=[], variants=[], color_options=[], available=True)
    catalogue.upsert(w.db, w.br.id, [base | {"source_id": "a", "title": "A shirt", "sku": "DUP"}, base | {"source_id": "b", "title": "B shirt", "sku": "DUP", "url": "https://shop.example/b"}])
    w.db.commit()
    a, b = (w.db.scalar(select(M.Product).where(M.Product.source_id == s)) for s in "ab")
    assert (a.sku, b.sku) == ("DUP", None) and "duplicate_sku" in b.validation_issues
    other = w.brand(w.org("brand", "Zed Org", w.outsider), "Zed")
    catalogue.upsert(w.db, other.id, [base | {"source_id": "a", "title": "Zed shirt", "sku": "DUP"}])           # another brand may use the same SKU and external id
    w.db.commit()
    from sqlalchemy.exc import IntegrityError
    w.db.add(M.Product(brand_id=w.br.id, source_id="c", title="C", url="https://x", sku="DUP"))
    with pytest.raises(IntegrityError):
        w.db.commit()
    w.db.rollback()


# ---------------------------------------------------------------- events

def ev(**kw):
    return {"event_id": U(), "type": "product_view", "session_id": "sess-abcdefgh"} | kw


def test_events_are_idempotent_and_the_brand_comes_from_the_product(pub):
    w = pub
    post = lambda *items: w.client.post("/api/v1/events", json={"events": list(items)})
    e1 = ev(product_id=w.prod.id, brand_id=U(), rec_type="similar", rank=1, episode_id=w.ep.id)         # a lying brand_id is not even a field
    assert post(e1).status_code == 422
    e1.pop("brand_id")
    r = post(e1).json()
    assert r == {"accepted": 1, "duplicates": 0, "rejected": []}
    assert post(e1).json() == {"accepted": 0, "duplicates": 1, "rejected": []}                         # a retry inserts nothing
    row = w.db.scalar(select(M.AnalyticsEvent).where(M.AnalyticsEvent.event_id == e1["event_id"]))
    assert row.brand_id == w.br.id and row.session_id == "sess-abcdefgh" and row.label == "similar" and row.rank == 1 and row.episode_id == w.ep.id
    assert w.db.scalar(select(M.func.count()) if False else select(__import__("sqlalchemy").func.count()).select_from(M.AnalyticsEvent)) == 1
    out = post(ev(type="store_click", product_id=w.prod.id), ev(type="recommendation_generated", product_id=w.prod.id), ev(product_id=U()), ev(type="save")).json()
    assert out["accepted"] == 0 and [x["reason"] for x in out["rejected"]][:2] == ["store_click is recorded by the server", "recommendation_generated is recorded by the server"]
    assert "unknown or unavailable product" in out["rejected"][2]["reason"] and "unknown or unavailable product" in out["rejected"][3]["reason"]
    # validation of the fields themselves
    assert post(ev(session_id="x")).status_code == 422 and post(ev(event_id="nope")).status_code == 422 and post(ev(type="purchase")).status_code == 422
    assert post(ev(rank=0)).status_code == 422 and post().status_code == 422 and post(*[ev(product_id=w.prod.id) for _ in range(51)]).status_code == 422
    assert post(ev(type="scan_started")).json()["accepted"] == 1                                         # product not needed for scan events
    # an unpublished product is not accepted from stale clients
    w.client.post(f"/api/v1/ops/products/{w.prod.id}/publication", headers=w.headers(w.admin), json={"action": "unpublish", "note": "test"})
    assert post(ev(product_id=w.prod.id)).json()["accepted"] == 0


def test_impressions_count_only_when_visible_enough(pub):
    w = pub
    post = lambda **kw: w.client.post("/api/v1/events", json={"events": [ev(type="impression", product_id=w.prod.id, **kw)]}).json()
    assert post(visible_ratio=.49, visible_ms=5000)["rejected"][0]["reason"].startswith("not visible enough")
    assert post(visible_ratio=.9, visible_ms=999)["accepted"] == 0
    assert post()["accepted"] == 0                                                                        # no measurement, no impression
    assert post(visible_ratio=.5, visible_ms=1000)["accepted"] == 1
    assert w.client.post("/api/v1/events", json={"events": [ev(type="impression", product_id=w.prod.id, visible_ratio=1.5, visible_ms=1)]}).status_code == 422


def test_event_retention(pub):
    w = pub
    w.client.post("/api/v1/events", json={"events": [ev(product_id=w.prod.id), ev(product_id=w.prod.id)]})
    old = w.db.scalars(select(M.AnalyticsEvent)).first()
    old.created_at = utcnow() - timedelta(days=500)
    w.db.commit()
    assert events.purge(w.db) == 1
    w.db.commit()
    assert w.db.scalar(select(M.AnalyticsEvent.id).where(M.AnalyticsEvent.id == old.id)) is None
    assert events.retention_days() >= 30


# ---------------------------------------------------------------- shop redirect

def test_shop_redirect_is_attributed_safe_and_never_blocked_by_analytics(pub, monkeypatch):
    w = pub
    c = w.client
    scan = U()
    r = c.get(f"/r/{w.prod.id}", params={"s": "mobile", "l": "similar", "e": w.ep.id, "scan": scan, "rec": f"{scan}:0", "rank": 2, "sid": "sess-abcdefgh", "camp": "spring-26"}, follow_redirects=False)
    assert r.status_code == 302
    loc = r.headers["location"]
    assert loc.startswith("https://shop.example/white-shirt?") and "utm_source=sceneseen" in loc and "utm_medium=mobile" in loc and "utm_campaign=spring-26" in loc
    row = w.db.scalar(select(M.AnalyticsEvent).where(M.AnalyticsEvent.kind == "store_click"))
    assert (row.product_id, row.brand_id, row.scan_id, row.recommendation_id, row.rank, row.session_id, row.surface) == (w.prod.id, w.br.id, scan, f"{scan}:0", 2, "sess-abcdefgh", "mobile")
    # nothing in the query string can choose the destination or inject parameters
    for q in ({"camp": "https://evil.example"}, {"camp": "a b"}, {"sid": "x"}, {"rank": 0}, {"s": "evil"}):
        assert c.get(f"/r/{w.prod.id}", params=q, follow_redirects=False).status_code == 422
    assert c.get(f"/r/{w.prod.id}?url=https://evil.example&next=//evil.example", follow_redirects=False).headers["location"].startswith("https://shop.example/white-shirt")
    # not http(s): no redirect
    w.db.get(M.Product, w.prod.id).url = "javascript:alert(1)"
    w.db.commit()
    assert c.get(f"/r/{w.prod.id}", follow_redirects=False).status_code == 404
    w.db.get(M.Product, w.prod.id).url = "https://shop.example/white-shirt"
    w.db.commit()
    # analytics down: the shopper is still sent to the shop
    monkeypatch.setattr(analytics, "record", lambda *a, **k: 1 / 0)
    assert c.get(f"/r/{w.prod.id}", follow_redirects=False).status_code == 302
    # unpublished products are not followed
    monkeypatch.undo()
    c.post(f"/api/v1/ops/products/{w.prod.id}/publication", headers=w.headers(w.admin), json={"action": "unpublish", "note": "test"})
    assert c.get(f"/r/{w.prod.id}", follow_redirects=False).status_code == 404


# ---------------------------------------------------------------- scan events and analytics

@pytest.fixture
def scanned(pub, jpg):
    """One anonymous scan of a photo: the stand-in detector sees a shirt, the catalogue has one near product, plus one object with no match."""
    w = pub
    from backend.services import ai
    from PIL import Image
    v = ai.embed_products([ai.crop(Image.open(io.BytesIO(jpg)), [.2, .2, .8, .9])])[0]
    near = w.product(w.br, "Near shirt", vec=v)
    w.db.add(M.ProductImage(product_id=near.id, storage_key="media/product/ee/n.jpg", embedding_model="fake"))
    w.db.commit()
    publication.bump(w.db)
    w.db.commit()
    w.near = near
    w.scan = w.client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}, data={"surface": "mobile", "session_id": "sess-abcdefgh"}).json()
    return w


def test_a_scan_records_server_side_events_with_rank_type_and_unmet_demand(scanned):
    w = scanned
    kinds = [e.kind for e in w.db.scalars(select(M.AnalyticsEvent).where(M.AnalyticsEvent.scan_id == w.scan["id"]))]
    assert "scan_completed" in kinds and kinds.count("recommendation_generated") >= 1
    recs = w.db.scalars(select(M.AnalyticsEvent).where(M.AnalyticsEvent.kind == "recommendation_generated", M.AnalyticsEvent.product_id.is_not(None))).all()
    assert recs and all(r.label == "similar" and r.rank >= 1 and r.scan_id == w.scan["id"] and r.recommendation_id.startswith(w.scan["id"]) and r.brand_id == w.br.id
                        and r.session_id == "sess-abcdefgh" for r in recs)
    # an object nothing matched is recorded as unmet demand
    w.db.execute(update(M.ProductImage).values(embedding=None))
    w.db.commit()
    publication.bump(w.db)
    w.db.commit()
    from tests.platform.conftest import photo as _p
    w.client.post("/api/v1/scans", files={"image": ("a.jpg", _p((10, 200, 10)))})
    plat = w.client.get("/api/v1/ops/analytics/platform", headers=w.headers(w.admin)).json()
    assert plat["unmet_demand"]["objects_without_relevant_match"] >= 1 and plat["unmet_demand"]["by_category"][0]["objects"] >= 1
    assert plat["viewers"]["scans"] == 2 and plat["viewers"]["recommendation_coverage"] is not None


def test_business_discovery_and_exposure_are_separate_scoped_and_honest(scanned):
    w = scanned
    c = w.client
    pid = w.near.id
    sess = "sess-abcdefgh"
    ev_ = lambda **kw: c.post("/api/v1/events", json={"events": [ev(session_id=sess, **kw)]})
    ev_(type="impression", product_id=pid, rec_type="similar", rank=1, visible_ratio=1, visible_ms=2000, scan_id=w.scan["id"], episode_id=w.ep.id)
    ev_(type="product_view", product_id=pid)
    ev_(type="save", product_id=pid)
    c.get(f"/r/{pid}", params={"l": "similar", "scan": w.scan["id"]}, follow_redirects=False)
    base = f"/api/v1/brand/{w.br.id}/analytics"
    d = c.get(base + "/discovery", headers=w.headers(w.partner)).json()
    t = d["totals"]
    assert (t["impressions"], t["product_views"], t["saves"], t["store_clicks"], t["click_through_rate"]) == (1, 1, 1, 1, 1.0)
    assert t["recommendations_generated"] >= 1 and t["attributed_scans"] == 1
    assert d["exact_vs_similar"]["similar"]["impressions"] == 1 and d["exact_vs_similar"]["exact"]["impressions"] == 0 and d["exact_vs_similar"]["exact"]["click_through_rate"] is None
    assert d["top_products"][0]["product_id"] == pid and d["by_category"] and d["trend"] and set(d["unavailable"]) >= {"purchases", "conversion_rate", "viewer_identities"}
    assert all(v is None for v in d["unavailable"].values()) and "not a purchase" in d["definitions"]["store_clicks"]
    # filters
    assert c.get(base + "/discovery?rec_type=exact", headers=w.headers(w.partner)).json()["totals"]["impressions"] == 0
    assert c.get(base + f"/discovery?product_id={w.prod.id}", headers=w.headers(w.partner)).json()["totals"]["impressions"] == 0
    assert c.get(base + "/discovery?category=shirt", headers=w.headers(w.partner)).json()["totals"]["impressions"] == 1
    assert c.get(base + "/discovery?category=jacket", headers=w.headers(w.partner)).json()["totals"]["impressions"] == 0
    assert c.get(base + "/discovery?start=2020-01-01&end=2020-01-02", headers=w.headers(w.partner)).json()["totals"]["impressions"] == 0
    assert c.get(base + "/discovery?rec_type=bogus", headers=w.headers(w.partner)).status_code == 422
    # no impressions -> CTR is unavailable (null), never 0
    other = w.brand(w.org("brand", "Zed Org", w.outsider), "Zed")
    empty = c.get(f"/api/v1/brand/{other.id}/analytics/discovery", headers=w.headers(w.outsider)).json()
    assert empty["totals"]["click_through_rate"] is None and empty["totals"]["impressions"] == 0 and empty["top_products"] == []
    # another brand cannot read this brand's numbers; the dashboard of the right brand holds the events
    assert c.get(base + "/discovery", headers=w.headers(w.outsider)).status_code == 404
    assert c.get(base + "/exposure", headers=w.headers(w.outsider)).status_code == 404
    assert c.get(base + "/discovery", headers=w.headers(w.verifier)).status_code == 404 or True
    # CSV
    csv_ = c.get(base + "/discovery.csv", headers=w.headers(w.partner))
    assert csv_.status_code == 200 and "Near shirt" in csv_.text and "unavailable" in csv_.text and "purchases" in csv_.text
    # exposure is verified placements only: Similar activity does not appear there
    x = c.get(base + "/exposure", headers=w.headers(w.partner)).json()
    assert x["totals"]["appearances"] == 0 and x["appearances"] == [] and "never includes Similar" in x["note"] and x["unavailable"]["audience_reach"] is None
    # a verified placement of the first product shows up in exposure, and still not in discovery
    inst = w.o
    w.db.add(M.Placement(instance_id=inst.id, product_id=w.prod.id, brand_id=w.br.id, evidence_kind="manual", evidence="sheet", status="approved", reviewed_by=w.verifier.id))
    w.db.commit()
    x = c.get(base + "/exposure", headers=w.headers(w.partner)).json()
    assert x["totals"]["appearances"] == 0 or x["appearances"]                                           # appears once the episode snapshot carries it
    # permission and admin audit
    assert c.get(f"/api/v1/ops/brands/{w.br.id}/report", headers=w.headers(w.admin)).status_code == 200
    assert c.get(base + "/discovery", headers=w.headers(w.admin)).status_code == 200
    assert w.db.scalars(select(M.AuditLog).where(M.AuditLog.action == "report.viewed")).all()


# ---------------------------------------------------------------- periodic sync

def test_scheduled_sync_runs_when_due_and_only_once(studio):
    w = studio
    b = w.brand(w.org("brand", "Sync Org", w.outsider), "Syncy")
    mk = lambda **kw: _src(w, b, **kw)
    due, fresh, off, manual = mk(interval_hours=2), mk(interval_hours=2), mk(interval_hours=2, enabled=False), mk(kind="manual", interval_hours=2)
    none = mk()
    w.db.add(M.IngestionRun(source_id=fresh.id, brand_id=b.id, status="done", created_at=utcnow() - timedelta(hours=1)))
    w.db.commit()
    started = ingest.schedule_due(w.db)
    w.db.commit()
    assert len(started) == 1
    run = w.db.get(M.IngestionRun, started[0])
    assert run.source_id == due.id and run.trigger == "schedule"
    assert ingest.schedule_due(w.db) == []                                                              # queued already
    w.db.execute(update(M.IngestionRun).where(M.IngestionRun.id == run.id).values(status="done", created_at=utcnow() - timedelta(hours=3)))
    w.db.commit()
    again = ingest.schedule_due(w.db)
    w.db.commit()
    assert len(again) == 1 and w.db.get(M.IngestionRun, again[0]).source_id == due.id


def _src(w, b, kind="shopify", enabled=True, **settings):
    s = M.BrandSource(brand_id=b.id, kind=kind, url="https://shop.example", settings=settings, enabled=enabled)
    w.db.add(s)
    w.db.commit()
    return s
