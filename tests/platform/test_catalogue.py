import io

import pytest
from sqlalchemy import select

from backend.db import models as M
from backend.services import catalogue as C
from backend.services import jobs, safe_fetch
from .conftest import photo

TEMPLATE = ("title,category,price,currency,product_url,image_url,colour,sku,description\n"
            "Red dress,dress,1200,EGP,https://shop.co/red,https://img.co/1.jpg,red,R1,Nice\n"
            ",dress,1,EGP,https://shop.co/x,,,,\n"
            "Bad link,dress,1,EGP,javascript:alert(1),,,,\n"
            "Bad price,dress,free,EGP,https://shop.co/y,,,,\n"
            "قميص كتان,Shirts,\"1,450\",EGP,https://shop.co/ar,,white,AR,\n").encode()
SHOPIFY = (b"Handle,Title,Body (HTML),Type,Option1 Name,Option1 Value,Option2 Name,Option2 Value,Variant SKU,Variant Price,Image Src,Status\n"
           b"red-dress,Red Dress,<p>Soft &amp; long<script>x</script></p>,Dress,Color,Red,Size,S,A,1500.00,https://img.co/1.jpg,active\n"
           b"red-dress,,,,,Red,,M,B,1500.00,https://img.co/2.jpg,\n"
           b",Orphan,,,,,,,,1,,\n")
WOO = (b"ID,Type,SKU,Name,Published,Regular price,Sale price,Categories,Images,Permalink,Parent\n"
       b"7,variable,S7,Boots,1,900,700,Shoes > Boots,\"https://img.co/a.jpg, https://img.co/b.jpg\",https://w.co/boots,\n"
       b"8,variation,S8,Boots 42,1,900,700,,,,id:7\n"
       b"9,simple,S9,No link,1,10,,X,,,\n")


@pytest.fixture
def b(studio, client):
    w = studio
    w.db.query(M.Product).delete()
    w.db.commit()
    w.up = lambda data, fmt, **f: client.post(f"/api/v1/brand/{w.br.id}/imports", headers=w.headers(w.partner), data={"format": fmt} | f, files={"file": ("c.csv", data, "text/csv")})
    w.all = lambda: w.db.scalars(select(M.Product).where(M.Product.brand_id == w.br.id).order_by(M.Product.title)).all()
    w.c = client
    return w


def test_template_reports_bad_rows_and_imports_good_ones(b):
    r = b.up(TEMPLATE, "template").json()
    assert r["created"] == 2 and [e["row"] for e in r["errors"]] == [2, 3, 4]
    p = {x.title: x for x in b.all()}
    assert p["Red dress"].product_type == "dress" and p["Red dress"].colors == ["red"] and p["Red dress"].price == 1200
    assert p["قميص كتان"].price == 1450 and p["قميص كتان"].product_type == "shirt"


def test_reimport_updates_instead_of_duplicating(b):
    b.up(TEMPLATE, "template")
    r = b.up(TEMPLATE.replace(b",1200,", b",999,"), "template").json()
    assert (r["created"], r["updated"]) == (0, 2) and len(b.all()) == 2
    b.db.expire_all()
    assert {x.title: x.price for x in b.all()}["Red dress"] == 999


def test_shopify_variants_images_and_html(b):
    assert b.up(SHOPIFY, "shopify").status_code == 422                 # no shop address
    r = b.up(SHOPIFY, "shopify", store_url="https://brand.com/").json()
    assert r["created"] == 1 and len(r["errors"]) == 1
    [p] = b.all()
    assert p.url == "https://brand.com/products/red-dress" and len(p.variants) == 2 and len(p.images) == 2
    assert p.colors == ["red"] and "<" not in p.description and "Soft & long" in p.description


def test_woocommerce(b):
    r = b.up(WOO, "woocommerce").json()
    assert r["created"] == 1 and [e["row"] for e in r["errors"]] == [3]
    [p] = b.all()
    assert p.price == 700 and p.compare_at_price == 900 and len(p.images) == 2 and len(p.variants) == 1


def test_bad_files(b):
    assert b.up(b"", "template").json()["status"] == "failed"
    assert b.up(b"\xff\xfe\x00\x81\x8d", "template").status_code in (201, 400)
    assert b.up(TEMPLATE, "jsonl").status_code == 422
    assert b.up(b"x" * (9 * 1024 * 1024), "template").status_code == 413


def test_embedding_job_is_resumable_and_records_failures(b, fake_ai, monkeypatch):
    b.up(TEMPLATE, "template")
    calls = []

    def fetch(url):
        calls.append(url)
        return photo()
    monkeypatch.setattr(C, "fetch_image", fetch)
    while jobs.run_one("t"):
        pass
    [im] = b.db.scalars(select(M.ProductImage)).all()
    assert im.embedding is not None and im.storage_key.startswith("media/product/") and im.embedding_model == "fake"
    b.c.post(f"/api/v1/brand/{b.br.id}/embed", headers=b.headers(b.partner))
    jobs.run_one("t")
    assert len(calls) == 1                                             # nothing repeated
    im.embedding, im.storage_key = None, None
    b.db.commit()
    monkeypatch.setattr(C, "fetch_image", lambda u: (_ for _ in ()).throw(safe_fetch.FetchError("the address is not public")))
    b.c.post(f"/api/v1/brand/{b.br.id}/embed", headers=b.headers(b.partner))
    jobs.run_one("t")
    d = b.c.get(f"/api/v1/brand/{b.br.id}", headers=b.headers(b.partner)).json()
    assert d["catalogue"]["images_failed"] == 1 and d["job"]["status"] == "done"


@pytest.mark.parametrize("url", ["http://127.0.0.1/x", "http://localhost:8000/", "http://169.254.169.254/latest/meta-data", "http://10.0.0.1/a.jpg", "http://[::1]/",
                                 "http://0.0.0.0/", "file:///etc/passwd", "ftp://a.co/x", "http://user:pw@example.com/", "http://2130706433/", "http://[::ffff:127.0.0.1]/",
                                 "gopher://x", "https:///nohost"])
def test_ssrf_is_refused(url):
    with pytest.raises(safe_fetch.FetchError):
        safe_fetch.fetch_image(url)


def test_redirect_to_a_private_address_is_refused(monkeypatch):
    """A real local server is reached only because the first hop is allowed for this test; its redirect target is checked again."""
    import http.server
    import threading

    class R(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(302)
            self.send_header("Location", "http://169.254.169.254/secret")
            self.end_headers()

        def log_message(self, *a):
            pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), R)
    threading.Thread(target=srv.handle_request, daemon=True).start()
    real = safe_fetch.public_ip
    monkeypatch.setattr(safe_fetch, "public_ip", lambda h, p: "127.0.0.1" if h == "images.test" else real(h, p))
    with pytest.raises(safe_fetch.FetchError, match="not public"):
        safe_fetch.fetch_image(f"http://images.test:{srv.server_port}/a.jpg")


def test_download_size_limit(monkeypatch):
    import http.server
    import threading

    class R(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            try:
                for _ in range(40):
                    self.wfile.write(b"x" * 65536)
            except OSError:
                pass

        def log_message(self, *a):
            pass
    srv = http.server.HTTPServer(("127.0.0.1", 0), R)
    threading.Thread(target=srv.handle_request, daemon=True).start()
    monkeypatch.setattr(safe_fetch, "public_ip", lambda h, p: "127.0.0.1")
    with pytest.raises(safe_fetch.FetchError, match="larger"):
        safe_fetch.fetch_image(f"http://images.test:{srv.server_port}/a.jpg", max_mb=1)


def test_uploaded_images_are_decoded_and_stripped(b, jpg):
    p = b.product(b.br, "X")
    up = lambda data: b.c.post(f"/api/v1/brand/{b.br.id}/products/{p.id}/images", headers=b.headers(b.partner), files={"image": ("a.jpg", data)})
    assert up(b"<svg onload=alert(1)>").status_code == 415
    assert up(b"GIF89a" + b"0" * 50).status_code == 415
    assert up(b"").status_code == 400
    bomb = io.BytesIO()
    from PIL import Image
    Image.new("1", (9000, 9000)).save(bomb, "PNG")
    assert up(bomb.getvalue()).status_code in (413, 415)
    ex = Image.Exif()
    ex[0x010E] = "SECRET-GPS"
    buf = io.BytesIO()
    Image.open(io.BytesIO(jpg)).save(buf, "JPEG", exif=ex)
    r = up(buf.getvalue())
    assert r.status_code == 201
    img = b.c.get(r.json()["images"][0].replace("http://testserver", ""))
    assert img.status_code == 200 and b"SECRET-GPS" not in img.content and "immutable" in img.headers["cache-control"]


def test_product_crud_and_protection(b):
    h, u = b.headers(b.partner), f"/api/v1/brand/{b.br.id}/products"
    assert b.c.post(u, headers=h, json={"title": "Bag", "url": "javascript:x"}).status_code == 422
    p = b.c.post(u, headers=h, json={"title": "Leather handbag", "category": "handbag", "url": "https://s.co/b", "price": 10, "variants": [{"name": "Brown"}]}).json()
    assert p["product_type"] and p["variants"][0]["name"] == "Brown"
    assert b.c.put(f"{u}/{p['id']}", headers=h, json={"title": "Bag 2", "category": "handbag", "url": "https://s.co/b", "visible": False}).json()["visible"] is False
    assert b.c.get(f"/api/v1/products/{p['id']}").status_code == 404
    o = b.obj(b.ep, b.shots(b.ep)[:1])
    b.db.add(M.Placement(instance_id=o.id, product_id=p["id"], brand_id=b.br.id, evidence_kind="manual", evidence="seen"))
    b.db.commit()
    assert b.c.delete(f"{u}/{p['id']}", headers=h).status_code == 409
