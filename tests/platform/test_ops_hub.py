"""Brand Data Hub: brands and sources CRUD, adapters against a real local HTTP server (through the SSRF-safe fetcher),
incremental upserts, images, robots.txt, rate limit, uploads, live counts."""
import http.server
import json
import threading
from urllib.parse import parse_qs, urlsplit

import pytest
from sqlalchemy import func, select

from backend.db import models as M
from backend.services import ingest, jobs, safe_fetch
from .conftest import photo


class Site:
    """One server answering for any host name (shop.test, cdn.test): routes by path, records what was asked."""

    def __init__(self):
        self.routes, self.hits = {}, []
        site = self

        class H(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                path = urlsplit(self.path).path
                site.hits.append({"path": self.path, "host": self.headers.get("Host", "").split(":")[0], "ua": self.headers.get("User-Agent", "")})
                status, ctype, body, extra = site.routes.get(path, (404, "text/plain", b"nope", {}))
                if callable(body):
                    body = body(parse_qs(urlsplit(self.path).query))
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(body)))
                for k, v in extra.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *a):
                pass
        self.srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.port = self.srv.server_port
        self.shop, self.cdn = f"http://shop.test:{self.port}", f"http://cdn.test:{self.port}"

    def add(self, path, body, status=200, ctype="application/json", **headers):
        self.routes[path] = (status, ctype, body if isinstance(body, bytes) or callable(body) else json.dumps(body).encode(), headers)

    def paths(self, host=None):
        return [h["path"] for h in self.hits if host is None or h["host"] == host]


@pytest.fixture
def site(monkeypatch):
    s = Site()
    real = safe_fetch.public_ip
    monkeypatch.setattr(safe_fetch, "public_ip", lambda h, p: "127.0.0.1" if h.endswith(".test") else real(h, p))
    monkeypatch.setattr(ingest, "MIN_DELAY", 0.0)
    monkeypatch.setattr(ingest, "_last", {})
    monkeypatch.setitem(ingest.DEFAULTS, "delay_seconds", 0.0)           # the 1 s default is tested with a fake clock below
    yield s
    s.srv.shutdown()


def shopify_item(i, site, title=None, price="100.00", ptype="T-Shirt", images=1):
    return {"id": 1000 + i, "handle": f"item-{i}", "title": title or f"Cotton tee {i}", "body_html": "<p>Soft</p>", "product_type": ptype, "vendor": "Nile",
            "tags": [], "options": [{"name": "Color", "values": ["White"]}, {"name": "Size", "values": ["M"]}],
            "variants": [{"id": 9000 + i, "title": "White / M", "sku": f"SKU{i}", "price": price, "compare_at_price": None, "available": True,
                          "option1": "White", "option2": "M"}],
            "images": [{"src": f"{site.cdn}/img/{i}-{k}.jpg"} for k in range(images)]}


def stock(site, n=3, **kw):
    site.add("/robots.txt", b"User-agent: *\nDisallow: /cart\n", ctype="text/plain")
    site.add("/products.json", {"products": [shopify_item(i, site, **kw) for i in range(n)]})
    for i in range(n):
        site.add(f"/img/{i}-0.jpg", photo((20 * i, 90, 160)), ctype="image/jpeg")


@pytest.fixture
def hub(ops, site, fake_ai):
    w = ops
    w.site = site
    w.b = w.call("POST", "/ops/brands", json={"name": "Nile Wear", "website": site.shop}).json()
    w.source = lambda kind="shopify", url=None, **s: w.call("POST", f"/ops/brands/{w.b['id']}/sources", json={"kind": kind, "url": url if url is not None else site.shop, "settings": s})

    def run(sid, who=None):
        r = w.call("POST", f"/ops/sources/{sid}/sync", who=who)
        assert r.status_code == 202, r.text
        for _ in range(5):                                       # oldest first: an embedding job queued by an earlier run may go before
            jobs.run_one("w")
            out = w.call("GET", f"/ops/runs/{r.json()['id']}").json()
            if out["status"] not in ("queued", "running"):
                return out
        return out
    w.run = run
    w.products = lambda: {p.source_id: p for p in w.db.scalars(select(M.Product).where(M.Product.brand_id == w.b["id"]))}
    return w


# ---------------------------------------------------------------- brands and sources

def test_brand_crud(ops, jpg):
    w = ops
    b = w.call("POST", "/ops/brands", json={"name": "Nile Wear", "description": "d", "website": "https://nile.example", "price_tier": "mid"})
    assert b.status_code == 201 and b.json()["slug"] == "nile-wear" and b.json()["visible"] is True
    bid = b.json()["id"]
    assert w.db.get(M.Organization, b.json()["org_id"]).slug == "sceneseen-catalogue"                       # built-in owner
    assert w.call("POST", "/ops/brands", json={"name": "X", "website": "javascript:alert(1)"}).status_code == 422
    assert w.call("POST", "/ops/brands", json={"name": "X", "org_id": w.prod_org.id}).status_code == 404       # production org cannot own a brand
    p = w.call("PATCH", f"/ops/brands/{bid}", json={"name": "Nile Wear 2", "visible": False, "website": None}).json()
    assert p["name"] == "Nile Wear 2" and p["visible"] is False and p["website"] is None
    assert w.call("PUT", f"/ops/brands/{bid}/logo", files={"image": ("l.jpg", jpg, "image/jpeg")}).json()["logo_url"]
    assert [x["id"] for x in w.call("GET", "/ops/brands?visible=false").json()["items"]] == [bid]
    assert w.call("GET", f"/ops/brands/{bid}").json()["images"] == {"total": 0, "embedded": 0, "failed": 0}
    assert {x["name"] for x in w.call("GET", "/ops/brands").json()["items"]} == {"Nile", "Nile Wear 2"}
    assert w.call("DELETE", f"/ops/brands/{bid}").status_code == 204 and w.call("GET", f"/ops/brands/{bid}").status_code == 404
    # a brand used in an identification cannot be deleted
    i = w.obj(w.ep, w.shots(w.ep)[:1])
    w.db.add(M.Placement(instance_id=i.id, brand_id=w.br.id, evidence_kind="manual", evidence="e", status="pending"))
    w.db.commit()
    assert w.call("DELETE", f"/ops/brands/{w.br.id}").status_code == 409


def test_sources_crud_and_validation(ops):
    w = ops
    bid = w.call("POST", "/ops/brands", json={"name": "B"}).json()["id"]
    ad = w.call("GET", "/ops/adapters").json()
    kinds = {a["kind"] for a in ad["items"]}
    assert {"shopify", "woocommerce", "csv", "json", "feed", "manual", "scraper:inyourshoe", "scraper:novencci", "scraper:ystudios"} <= kinds
    assert ad["min_delay_seconds"] >= 0 and "SceneSeenBot" in ad["user_agent"]
    mk = lambda **j: w.call("POST", f"/ops/brands/{bid}/sources", json=j)
    assert mk(kind="ftp", url="https://a.co").status_code == 422
    assert mk(kind="scraper:nope").status_code == 422
    assert mk(kind="shopify").status_code == 422                                          # needs a url
    assert mk(kind="shopify", url="ftp://shop.example").status_code == 422
    assert mk(kind="shopify", url="https://shop.example", settings={"delay_seconds": 0.1}).status_code == 422     # politeness floor
    assert mk(kind="shopify", url="https://shop.example", settings={"bogus": 1}).status_code == 422
    s = mk(kind="shopify", url="https://shop.example", settings={"delay_seconds": 2, "max_images": 2})
    assert s.status_code == 201 and s.json()["settings"] == {"delay_seconds": 2.0, "max_images": 2} and s.json()["enabled"] and s.json()["last_sync_at"] is None
    sid = s.json()["id"]
    assert mk(kind="csv").status_code == 201 and mk(kind="manual").status_code == 201 and mk(kind="scraper:novencci").status_code == 201
    pr = w.call("PATCH", f"/ops/sources/{sid}", json={"enabled": False, "settings": {"max_pages": 5}}).json()
    assert pr["enabled"] is False and pr["settings"]["max_pages"] == 5 and pr["settings"]["max_images"] == 2
    assert w.call("POST", f"/ops/sources/{sid}/sync").status_code == 409                    # disabled
    assert w.call("PATCH", f"/ops/sources/{sid}", json={"url": None}).status_code == 422
    assert w.call("GET", f"/ops/sources?brand_id={bid}").json()["total"] == 4
    assert w.call("GET", f"/ops/brands/{bid}").json()["sources"] == 4
    manual = w.call("GET", f"/ops/sources?brand_id={bid}&kind=manual").json()["items"][0]["id"]
    assert w.call("POST", f"/ops/sources/{manual}/sync").status_code == 409                 # nothing to sync
    assert w.call("DELETE", f"/ops/sources/{sid}").status_code == 204 and w.call("GET", f"/ops/sources/{sid}").status_code == 404


# ---------------------------------------------------------------- shopify

def test_shopify_run_end_to_end_then_incremental(hub, fake_ai):
    w, site = hub, hub.site
    stock(site, 3)
    sid = w.source().json()["id"]
    r = w.run(sid)
    assert r["status"] == "done", r
    assert (r["discovered"], r["created"], r["updated"], r["unchanged"], r["duplicates"], r["failed"]) == (3, 3, 0, 0, 0, 0)
    assert (r["images_downloaded"], r["images_failed"]) == (3, 0) and r["progress"] == 1.0
    assert r["robots"][site.shop.replace("http://", "http://")]["state"] == "read" or any(v["state"] == "read" for v in r["robots"].values())
    assert any("started: shopify" in x for x in r["log"]) and any("done:" in x for x in r["log"])
    ps = w.products()
    assert len(ps) == 3
    p = ps["1000"]
    assert p.title == "Cotton tee 0" and p.product_type is not None and p.url == f"{site.shop}/products/item-0" and p.price == 100 and p.sku == "SKU0"
    assert p.colors == ["white"] and len(p.variants) == 1 and p.source_ref_id == sid and p.content_hash and p.ingest_run_id == r["id"]
    ims = w.db.scalars(select(M.ProductImage)).all()
    assert len(ims) == 3 and all(i.storage_key.startswith("media/product/") and i.sha256 for i in ims)
    # a clear User-Agent on every request, polite paging, and only the paths asked for
    assert {h["ua"].split("/")[0] for h in site.hits} == {"SceneSeenBot"} and "contact" not in site.hits[0]["ua"].lower()
    assert site.paths("shop.test") == ["/robots.txt", "/products.json?limit=250&page=1"]
    # the embedding job was queued and, run with the stand-in model, the run reports it live
    ej = w.db.scalar(select(M.Job).where(M.Job.kind == "embed_brand"))
    assert ej and r["embed_job_id"] == ej.id and w.call("GET", f"/ops/runs/{r['id']}").json()["embedding_pending"] == 3
    assert jobs.run_one("w") is True
    again = w.call("GET", f"/ops/runs/{r['id']}").json()
    assert again["embedded"] == 3 and again["embedding_pending"] == 0
    s = w.call("GET", f"/ops/sources/{sid}").json()
    assert s["last_status"] == "ok" and s["last_sync_at"] and s["last_run"]["id"] == r["id"]

    # second sync: nothing changed -> nothing rewritten, nothing downloaded again
    w.db.expire_all()
    before = {k: (v.updated_at, v.content_hash) for k, v in w.products().items()}
    n_img = len(site.paths("cdn.test"))
    r2 = w.run(sid)
    assert (r2["created"], r2["updated"], r2["unchanged"], r2["images_downloaded"]) == (0, 0, 3, 0) and len(site.paths("cdn.test")) == n_img
    w.db.expire_all()
    assert {k: (v.updated_at, v.content_hash) for k, v in w.products().items()} == before
    # one price changes, one product disappears, one id is repeated
    items = [shopify_item(i, site, price="150.00" if i == 0 else "100.00") for i in (0, 1)] + [shopify_item(0, site)]
    site.add("/products.json", {"products": items})
    r3 = w.run(sid)
    assert (r3["discovered"], r3["updated"], r3["unchanged"], r3["duplicates"], r3["created"]) == (3, 1, 1, 1, 0)
    w.db.expire_all()
    ps = w.products()
    assert ps["1000"].price == 150 and ps["1002"].sync_issue == "missing_from_source" and ps["1000"].sync_issue is None
    assert any("no longer listed" in x for x in r3["log"])


def test_pages_are_followed_and_a_repeating_shop_cannot_loop(hub):
    w, site = hub, hub.site
    site.add("/robots.txt", b"", ctype="text/plain")
    page1 = [shopify_item(i, site) for i in range(250)]
    page2 = [shopify_item(i, site) for i in range(250, 260)]
    site.add("/products.json", lambda q: json.dumps({"products": page1 if q["page"] == ["1"] else page2 if q["page"] == ["2"] else []}).encode())
    r = w.run(w.source(download_images=False).json()["id"])
    assert r["status"] == "done" and r["created"] == 260 and r["images_downloaded"] == 0
    assert [p for p in site.paths("shop.test") if p.startswith("/products.json")] == ["/products.json?limit=250&page=1", "/products.json?limit=250&page=2"]
    assert w.db.scalar(select(func.count()).select_from(M.Product).where(M.Product.brand_id == w.b["id"], M.Product.product_type.is_not(None))) == 260
    # a shop that answers the same page for every page number cannot make the run loop for ever
    site.add("/products.json", {"products": page1})
    site.hits.clear()
    again = w.run(w.source(download_images=False).json()["id"])
    assert again["status"] == "done" and again["unchanged"] == 250 and len([p for p in site.paths("shop.test") if "products.json" in p]) == 2


def test_ssrf_private_address_source_fails_without_a_request(ops, monkeypatch):
    w = ops
    monkeypatch.setattr(ingest, "MIN_DELAY", 0.0)
    monkeypatch.setitem(ingest.DEFAULTS, "delay_seconds", 0.0)
    b = w.call("POST", "/ops/brands", json={"name": "Local"}).json()
    for url in ("http://127.0.0.1:9/", "http://169.254.169.254/", "http://localhost/"):
        sid = w.call("POST", f"/ops/brands/{b['id']}/sources", json={"kind": "shopify", "url": url}).json()["id"]
        assert w.call("POST", f"/ops/sources/{sid}/sync").status_code == 202
        jobs.run_one("w")                                       # one attempt: an unreachable-by-policy address is permanent
        assert w.call("GET", "/ops/jobs?kind=ingest_source&status=failed").json()["items"][0]["attempts"] == 1
        run = w.call("GET", "/ops/runs?source_id=" + sid).json()["items"][0]
        assert run["status"] == "failed" and run["discovered"] == 0 and run["error_count"] >= 1
        full = w.call("GET", f"/ops/runs/{run['id']}").json()
        assert "not public" in json.dumps(full["errors"]) and full["robots"][list(full["robots"])[0]]["state"] == "unreadable"


# ---------------------------------------------------------------- robots.txt and politeness

def test_robots_disallow_is_honoured_for_data_and_images(hub):
    w, site = hub, hub.site
    stock(site, 2)
    site.add("/robots.txt", b"User-agent: *\nDisallow: /products.json\n", ctype="text/plain")
    r = w.run(w.source().json()["id"])
    assert r["status"] == "failed" and any("robots.txt disallows" in e["reason"] for e in r["errors"])
    assert site.paths() == ["/robots.txt"] and w.products() == {}                         # not one request to the disallowed path
    # the products are allowed, the image folder is not: products import, images are reported failed, never fetched
    site.hits.clear()
    site.add("/robots.txt", b"User-agent: *\nDisallow: /img/\n", ctype="text/plain")
    r = w.run(w.source().json()["id"])
    assert r["status"] == "done" and r["created"] == 2 and r["images_failed"] == 2 and r["images_downloaded"] == 0
    assert not [p for p in site.paths() if p.startswith("/img/")]
    assert w.db.scalars(select(M.ProductImage.error)).first().startswith("ingest: robots.txt disallows")
    # the brand's own bot name is honoured as well
    site.add("/robots.txt", b"User-agent: SceneSeenBot\nDisallow: /\n", ctype="text/plain")
    assert w.run(w.source().json()["id"])["status"] == "failed"


def test_robots_unreadable_allows_only_public_json_endpoints(hub):
    w, site = hub, hub.site
    stock(site, 2)
    site.add("/robots.txt", b"oops", status=500, ctype="text/plain")
    r = w.run(w.source().json()["id"])
    assert r["status"] == "done" and r["created"] == 2                                     # the Shopify JSON endpoint is proceeded with ...
    rec = next(iter(r["robots"].values()))
    assert rec["state"] == "unreadable" and rec["proceeded"] is True and "500" in rec["detail"]       # ... and the run says so
    assert (r["images_downloaded"], r["images_failed"]) == (0, 2)                          # ... but images are not fetched from an unreadable host
    assert any("robots.txt could not be read" in e["reason"] for e in r["errors"])
    # unless the operator explicitly accepts that for images
    site.hits.clear()
    w2 = w.run(w.source(images_if_robots_unreadable=True).json()["id"])
    assert w2["images_downloaded"] == 2 and w2["images_failed"] == 0
    # a generic feed has no such exception
    site.add("/feed.json", [{"id": "a", "title": "A", "url": "https://x.example/a"}])
    f = w.run(w.source("feed", site.shop + "/feed.json").json()["id"])
    assert f["status"] == "failed" and any("could not be read" in e["reason"] for e in f["errors"])
    # robots.txt that is simply absent (404) means no restrictions
    site.add("/robots.txt", b"", status=404, ctype="text/plain")
    assert w.run(w.source("feed", site.shop + "/feed.json").json()["id"])["status"] == "done"


def test_server_refusal_is_not_worked_around(hub):
    w, site = hub, hub.site
    site.add("/robots.txt", b"", ctype="text/plain")
    site.add("/products.json", b"captcha", status=403, ctype="text/html")
    r = w.run(w.source().json()["id"])
    assert r["status"] == "failed" and any("refused access (403)" in e["reason"] for e in r["errors"])
    assert site.paths("shop.test").count("/products.json?limit=250&page=1") == 1          # asked once, never retried with tricks
    assert all("cookie" not in str(h).lower() for h in site.hits)


def test_requests_to_one_host_are_spaced_by_at_least_the_floor():
    """Fake clock: the fetcher sleeps so that two requests to a host are >= max(delay, floor) apart; other hosts are independent."""
    now = [100.0]
    slept = []

    def sleep(s):
        slept.append(round(s, 3))
        now[0] += s
    ingest._last.clear()
    f = ingest.Fetcher(0.2, lambda m: None, {}, True, sleep=sleep, clock=lambda: now[0])
    assert f.delay == ingest.MIN_DELAY == 1.0                       # configurable upwards only: the floor holds
    f._wait("a.example"); f._wait("a.example"); f._wait("b.example"); now[0] += 5; f._wait("a.example"); f._wait("a.example")
    assert slept == [1.0, 1.0]
    g = ingest.Fetcher(3.0, lambda m: None, {}, True, sleep=sleep, clock=lambda: now[0])
    slept.clear()
    g._wait("c.example"); g._wait("c.example")
    assert slept == [3.0]


# ---------------------------------------------------------------- other adapters

def test_woocommerce_store_api_is_paginated(hub):
    w, site = hub, hub.site
    site.add("/robots.txt", b"", status=404, ctype="text/plain")
    woo = lambda i: {"id": 50 + i, "name": f"Linen shirt {i}", "slug": f"linen-{i}", "permalink": f"{site.shop}/product/linen-{i}", "sku": f"L{i}",
                     "description": "<p>Cool</p>", "prices": {"price": "120000", "regular_price": "150000", "currency_code": "EGP", "currency_minor_unit": 2},
                     "images": [{"src": f"{site.cdn}/img/w{i}.jpg"}], "categories": [{"name": "Shirts"}], "is_in_stock": True,
                     "attributes": [{"name": "Colour", "terms": [{"name": "Blue"}]}]}
    site.add("/wp-json/wc/store/v1/products", [woo(0), woo(1)], **{"X-WP-TotalPages": "1"})
    site.add("/img/w0.jpg", photo(), ctype="image/jpeg"), site.add("/img/w1.jpg", photo((1, 2, 3)), ctype="image/jpeg")
    r = w.run(w.source("woocommerce").json()["id"])
    assert r["status"] == "done" and r["created"] == 2 and r["images_downloaded"] == 2
    p = w.products()["50"]
    assert p.price == 1200 and p.compare_at_price == 1500 and p.product_type == "shirt" and p.colors == ["blue"] and p.url.endswith("/product/linen-0")
    assert "/wp-json/wc/store/v1/products?per_page=100&page=1" in site.paths("shop.test")
    # not WooCommerce at all
    site.add("/wp-json/wc/store/v1/products", {"code": "rest_no_route"}, status=200)
    bad = w.run(w.source("woocommerce").json()["id"])
    assert bad["status"] == "failed" and any("does not look like WooCommerce" in e["reason"] for e in bad["errors"])


def test_generic_json_feed_with_a_field_mapping(hub):
    w, site = hub, hub.site
    site.add("/robots.txt", b"", status=404, ctype="text/plain")
    site.add("/feed.json", {"items": [{"sku": "A1", "label": "Black hoodie", "link": "https://x.example/h", "cost": "300", "pics": ["https://x.example/h.jpg"], "kind": "hoodie"},
                                      {"sku": "A2", "label": "No link"}, "garbage"]})
    sid = w.source("feed", site.shop + "/feed.json", download_images=False, mapping={"title": "label", "price": "cost", "images": "pics", "url": "link", "category": "kind"}).json()["id"]
    r = w.run(sid)
    assert r["status"] == "done" and (r["discovered"], r["created"], r["failed"]) == (3, 1, 2)
    p = w.products()["A1"]
    assert (p.title, p.price, p.category) == ("Black hoodie", 300, "hoodie") and r["error_count"] == 2
    assert w.call("GET", f"/ops/sources/{sid}").json()["last_status"] == "partial"


def test_named_scraper_uses_the_registered_shop_with_an_override(hub):
    w, site = hub, hub.site
    stock(site, 2)
    r = w.run(w.source("scraper:novencci", site.shop, download_images=False).json()["id"])
    assert r["status"] == "done" and r["created"] == 2
    assert w.products()["1000"].currency == "EGP"
    from scraper.adapters import named
    assert named()["novencci"]["base_url"] == "https://novenccieg.com"


def test_csv_and_json_uploads(hub):
    w, site = hub, hub.site
    site.add("/robots.txt", b"", status=404, ctype="text/plain")
    csv_ = ("title,category,price,currency,product_url,image_url,colour,sku,description\nRed dress,dress,1200,EGP,https://shop.co/red,,red,R1,Nice\n"
            "Bad,dress,x,EGP,javascript:1,,,,\n").encode()
    sid = w.source("csv", "").json()["id"]
    assert w.call("POST", f"/ops/sources/{sid}/sync").status_code == 409                    # a file is needed
    up = w.call("POST", f"/ops/sources/{sid}/upload", files={"file": ("c.csv", csv_, "text/csv")})
    assert up.status_code == 202 and up.json()["trigger"] == "upload"
    jobs.run_one("w")
    r = w.call("GET", f"/ops/runs/{up.json()['id']}").json()
    assert r["status"] == "done" and (r["created"], r["failed"], r["discovered"]) == (1, 0, 2) or (r["created"], r["discovered"]) == (1, 2)
    assert w.products()["R1"].product_type == "dress"
    assert w.call("POST", f"/ops/sources/{sid}/upload", files={"file": ("c.csv", b"  ", "text/csv")}).status_code == 422
    jid = w.source("json", "").json()["id"]
    arr = json.dumps([{"id": 7, "title": "Silk scarf", "url": "https://shop.co/scarf", "price": 90, "category": "scarf"}]).encode()
    up = w.call("POST", f"/ops/sources/{jid}/upload", files={"file": ("p.json", arr, "application/json")})
    jobs.run_one("w")
    assert w.call("GET", f"/ops/runs/{up.json()['id']}").json()["created"] == 1 and "7" in w.products()
    lines = (json.dumps({"product_id": 8, "name": "Tote", "url": "https://shop.co/tote", "price": "50", "product_type": "bag", "image_urls": []}) + "\nnot json\n").encode()
    up = w.call("POST", f"/ops/sources/{jid}/upload", files={"file": ("p.jsonl", lines, "application/json")})
    jobs.run_one("w")
    r = w.call("GET", f"/ops/runs/{up.json()['id']}").json()
    assert r["created"] == 1 and "8" in w.products()
    # the scrapers in scraper/ write JSON lines whose first key is "brand" (the real IN YOUR SHOE file): still JSON lines, not one document
    scraped = "\n".join(json.dumps({"brand": "Nile", "product_id": n, "handle": f"h{n}", "name": f"Shirt {n}", "url": f"https://shop.co/s{n}",
                                    "price": 10, "product_type": "Shirts", "image_urls": []}) for n in (9, 10)).encode()
    up = w.call("POST", f"/ops/sources/{jid}/upload", files={"file": ("catalogue.jsonl", scraped, "application/json")})
    jobs.run_one("w")
    r = w.call("GET", f"/ops/runs/{up.json()['id']}").json()
    assert r["status"] == "done" and r["created"] == 2 and {"9", "10"} <= set(w.products())
    assert w.call("POST", f"/ops/sources/{w.source('shopify').json()['id']}/upload", files={"file": ("p.json", arr)}).status_code == 409


# ---------------------------------------------------------------- runs: live counts, cancel, retry, queueing

def test_counts_are_live_while_the_run_is_in_progress(hub, monkeypatch):
    w, site = hub, hub.site
    stock(site, 3)
    sid = w.source().json()["id"]
    seen = {}
    real = ingest.Run.images

    def spy(self, *a, **k):
        rid = self.run_id
        seen.update(w.call("GET", f"/ops/runs/{rid}").json())
        return real(self, *a, **k)
    monkeypatch.setattr(ingest.Run, "images", spy)
    r = w.run(sid)
    assert seen["status"] == "running" and seen["stage"] and (seen["discovered"], seen["created"]) == (3, 3) and seen["images_downloaded"] == 0 and seen["finished_at"] is None
    assert r["status"] == "done" and r["images_downloaded"] == 3
    assert w.call("GET", f"/ops/runs?brand_id={w.b['id']}&status=done").json()["total"] == 1
    assert w.call("GET", "/ops/runs?status=bogus").status_code == 422


def test_syncing_twice_while_one_waits_returns_that_run_and_cancel_works(hub):
    w, site = hub, hub.site
    stock(site, 1)
    sid = w.source().json()["id"]
    a = w.call("POST", f"/ops/sources/{sid}/sync").json()
    b = w.call("POST", f"/ops/sources/{sid}/sync").json()
    assert a["id"] == b["id"] and a["status"] == "queued"
    c = w.call("POST", f"/ops/runs/{a['id']}/cancel")
    assert c.status_code == 200 and c.json()["status"] == "cancelled"
    assert w.call("GET", f"/ops/sources/{sid}").json()["last_status"] == "cancelled"
    assert w.call("POST", f"/ops/runs/{a['id']}/cancel").status_code == 409
    assert jobs.run_one("w") is False and site.hits == []                              # nothing was fetched


def test_cancel_while_running_and_retry_creates_a_fresh_run(hub, monkeypatch):
    w, site = hub, hub.site
    stock(site, 2)
    sid = w.source().json()["id"]
    real = ingest.Run.page

    def cancel_then_page(self, *a, **k):
        w.call("POST", f"/ops/runs/{self.run_id}/cancel")                             # the operator presses cancel mid-run
        return real(self, *a, **k)
    monkeypatch.setattr(ingest.Run, "page", cancel_then_page)
    r0 = w.call("POST", f"/ops/sources/{sid}/sync").json()
    jobs.run_one("w")
    r = w.call("GET", f"/ops/runs/{r0['id']}").json()
    assert r["status"] == "cancelled" and w.call("GET", f"/ops/jobs/{r0['job_id']}").json()["status"] == "cancelled"
    monkeypatch.setattr(ingest.Run, "page", real)
    new = w.call("POST", f"/ops/jobs/{r0['job_id']}/retry")
    assert new.status_code == 202 and new.json()["run_id"] and new.json()["run_id"] != r0["id"]
    jobs.run_one("w")
    assert w.call("GET", f"/ops/runs/{new.json()['run_id']}").json()["status"] == "done"


def test_a_crashing_source_fails_the_run_and_marks_the_source(hub, monkeypatch):
    w, site = hub, hub.site
    site.add("/robots.txt", b"", status=404, ctype="text/plain")
    site.add("/products.json", b"<html>not json</html>", ctype="text/html")
    sid = w.source().json()["id"]
    r = w.run(sid)
    assert r["status"] == "failed" and "did not return JSON" in r["errors"][0]["reason"]
    assert w.call("GET", f"/ops/sources/{sid}").json()["last_status"] == "failed"
    j = w.call("GET", f"/ops/jobs/{r['job_id']}").json()
    assert j["status"] == "failed" and j["attempts"] == 1                              # a permanent problem is not retried
    assert w.call("DELETE", f"/ops/sources/{sid}").status_code == 204                   # no active run: allowed


def test_a_429_is_retried_only_as_the_server_asks():
    from backend.services.ingest import _retry_after
    assert _retry_after({"Retry-After": "60"}) == 60
    assert _retry_after({"retry-after": "3600"}) is None          # asks for an hour: stop, do not hammer
    assert _retry_after({}) is None and _retry_after({"Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT"}) is None
