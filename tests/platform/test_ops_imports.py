"""One import pipeline for Business and Control: preview (writes nothing), mapping, confirm, XLSX, templates, bulk images by SKU."""
import io
import json
import zipfile

import pytest
from sqlalchemy import select

from backend.db import models as M
from backend.services import importer
from .conftest import photo

CSV = ("Name,Code,Link,Cost,Pics,Category,Colour\n"
       "White tee,TEE-1,https://shop.example/tee,300,https://img.example/a.jpg|https://img.example/b.jpg,T-Shirts,white\n"
       ",NOTITLE,https://shop.example/x,1,,Shirts,\n"
       "Bad link,BL-1,javascript:alert(1),1,,Shirts,\n"
       "Bad price,BP-1,https://shop.example/bp,free,,Shirts,\n"
       "White tee again,TEE-1,https://shop.example/tee2,300,,T-Shirts,\n"
       "Linen shirt,SH-1,https://shop.example/sh,900,,Shirts,blue\n").encode()
MAP = {"title": "Name", "sku": "Code", "url": "Link", "price": "Cost", "image_urls": "Pics", "category": "Category", "colour": "Colour"}


@pytest.fixture
def biz(studio, fake_ai):
    w = studio
    w.db.query(M.Product).delete()
    w.db.commit()
    w.pre = lambda data=CSV, name="p.csv", mapping=None, who=None, brand=None: w.client.post(
        f"/api/v1/brand/{(brand or w.br).id}/imports/preview", headers=w.headers(who or w.partner),
        files={"file": (name, data)}, data={"mapping": json.dumps(mapping)} if mapping else {})
    return w


def test_template_downloads_and_round_trip():
    cols, rows = importer.read_table(importer.template_xlsx(), "t.xlsx")
    assert cols[:3] == ["external_id", "sku", "title"] and len(rows) == 2
    csv_cols, csv_rows = importer.read_table(importer.template_csv().encode())
    assert cols == csv_cols and rows == csv_rows
    good, errors, _ = importer.map_rows(rows, importer.suggest_mapping(cols))
    assert len(good) == 2 and not errors and good[0]["attributes"]["material"] == "linen" and good[0]["title_ar"] == "قميص كتان أبيض"


def test_public_templates(client):
    assert client.get("/api/v1/brand/template.xlsx").content[:2] == b"PK"
    assert "White linen shirt" in client.get("/api/v1/brand/example.csv").text


def test_preview_writes_nothing_and_reports_every_row(biz):
    w = biz
    r = w.pre().json()
    assert r["writes_nothing"] and r["total_rows"] == 6 and r["valid_rows"] == 2 and r["invalid_rows"] == 4
    assert r["missing_required"] == ["title"] or r["mapping"].get("title") == "Name"      # "Name" is recognised on its own
    assert r["mapping"]["url"] == "Link" and r["mapping"]["sku"] == "Code"
    reasons = {e["row"]: e["reason"] for e in r["errors"]}
    assert reasons[3] == "no title" and "valid http(s)" in reasons[4] and "price is not a number" in reasons[5] and "duplicate" in reasons[6]
    assert r["sample"][0]["detected_type"] and r["sample"][0]["images"] == 2
    assert w.db.scalar(select(M.Product.id).where(M.Product.brand_id == w.br.id)) is None and w.db.scalar(select(M.CatalogueImport.id)) is None


def test_explicit_mapping_and_missing_required(biz):
    w = biz
    odd = b"Produkt,Adresse,Preis\nTee,https://s.example/t,10\n"
    r = w.pre(odd).json()
    assert r["missing_required"] == ["title", "url"] and r["can_confirm"] is False and r["valid_rows"] == 0
    r2 = w.pre(odd, mapping={"title": "Produkt", "url": "Adresse", "price": "Preis"}).json()
    assert r2["can_confirm"] and r2["valid_rows"] == 1
    assert w.client.post(f"/api/v1/brand/{w.br.id}/imports/confirm", headers=w.headers(w.partner), json={"preview_id": r["preview_id"]}).status_code == 422
    assert w.pre(odd, mapping={"title": "Produkt"}, ).status_code == 200
    assert w.pre(b"", name="e.csv").status_code in (400, 422)


def test_confirm_imports_valid_rows_reports_the_rest_and_queues_embedding(biz):
    w = biz
    pv = w.pre().json()
    r = w.client.post(f"/api/v1/brand/{w.br.id}/imports/confirm", headers=w.headers(w.partner), json={"preview_id": pv["preview_id"]})
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["created"] == 2 and len(j["errors"]) == 4 and j["job"]["kind"] == "embed_brand" and j["format"] == "mapped"
    ps = {p.sku: p for p in w.db.scalars(select(M.Product).where(M.Product.brand_id == w.br.id))}
    assert set(ps) == {"TEE-1", "SH-1"} and ps["TEE-1"].product_type == "tshirt" and len(ps["TEE-1"].images) == 2 and ps["TEE-1"].colors == ["white"]
    # no stored image yet: validated as blocked, so not public even though the brand's policy is auto
    assert ps["TEE-1"].validation_status == "invalid" and "no_image" in ps["TEE-1"].validation_issues and ps["TEE-1"].moderation == "pending"
    assert w.client.post(f"/api/v1/brand/{w.br.id}/imports/confirm", headers=w.headers(w.partner), json={"preview_id": pv["preview_id"]}).status_code == 404   # once


def test_xlsx_import_and_hostile_files(biz):
    w = biz
    out = w.pre(importer.template_xlsx(), "t.xlsx").json()
    assert out["valid_rows"] == 2 and out["missing_required"] == []
    assert w.pre(b"PK\x03\x04 not really a spreadsheet", "x.xlsx").status_code == 400
    bomb = io.BytesIO()
    with zipfile.ZipFile(bomb, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/big.xml", b"0" * (210 * 1024 * 1024))
    assert w.pre(bomb.getvalue(), "bomb.xlsx").status_code in (400, 413)


def test_permissions_isolation_and_admin_use_the_same_pipeline(biz):
    w = biz
    # a member without the catalogue permission, an outsider, a pending organisation: refused
    helper = w.user("helper@x.co")
    w.join(helper, w.brand_org, "member")
    m = w.db.scalar(select(M.Membership).where(M.Membership.user_id == helper.id))
    m.can_catalogue = False
    w.db.commit()
    assert w.pre(who=helper).status_code == 403 and w.pre(who=helper).json()["error"]["code"] == "permission_missing"
    assert w.pre(who=w.outsider).status_code == 404
    other = w.brand(w.org("brand", "Other Org", w.outsider), "Other")
    assert w.pre(who=w.partner, brand=other).status_code == 404                                  # not their brand
    w.db.get(M.Organization, w.brand_org.id).status = "pending"
    w.db.commit()
    assert w.pre().status_code == 404                                                            # pending: no catalogue access
    w.db.get(M.Organization, w.brand_org.id).status = "approved"
    w.db.commit()
    # Control: same service, any brand
    pv = w.client.post(f"/api/v1/ops/brands/{other.id}/imports/preview", headers=w.headers(w.admin), files={"file": ("p.csv", CSV)}).json()
    assert pv["valid_rows"] == 2
    c = w.client.post(f"/api/v1/ops/brands/{other.id}/imports/confirm", headers=w.headers(w.admin), json={"preview_id": pv["preview_id"]})
    assert c.status_code == 201 and c.json()["created"] == 2
    assert w.client.post(f"/api/v1/ops/brands/{other.id}/imports/preview", headers=w.headers(w.operator if hasattr(w, "operator") else w.producer), files={"file": ("p.csv", CSV)}).status_code == 403
    # a preview belongs to its brand and person
    pv2 = w.pre().json()
    assert w.client.post(f"/api/v1/ops/brands/{other.id}/imports/confirm", headers=w.headers(w.admin), json={"preview_id": pv2["preview_id"]}).status_code == 404


def test_bulk_images_matched_by_sku_then_the_product_publishes(biz):
    w = biz
    pv = w.pre().json()
    w.client.post(f"/api/v1/brand/{w.br.id}/imports/confirm", headers=w.headers(w.partner), json={"preview_id": pv["preview_id"]})
    z = io.BytesIO()
    with zipfile.ZipFile(z, "w") as f:
        f.writestr("TEE-1.jpg", photo((10, 20, 30)))
        f.writestr("tee-1_2.jpg", photo((50, 60, 70)))
        f.writestr("folder/SH-1-front.png", photo((90, 10, 10), fmt="PNG"))
        f.writestr("nothing.jpg", photo((1, 1, 1)))
        f.writestr("../evil.jpg", photo((2, 2, 2)))
        f.writestr("notes.txt", b"hello")
    r = w.client.post(f"/api/v1/brand/{w.br.id}/images/bulk", headers=w.headers(w.partner),
                      files=[("files", ("imgs.zip", z.getvalue())), ("files", ("SH-1.jpg", photo((7, 7, 7))))])
    assert r.status_code == 200, r.text
    j = r.json()
    assert j["added"] == 4 and {u["file"] for u in j["unmatched"]} == {"nothing.jpg", "evil.jpg"} and any("notes.txt" in e["file"] for e in j["errors"])
    w.db.expire_all()
    ps = {p.sku: p for p in w.db.scalars(select(M.Product).where(M.Product.brand_id == w.br.id))}
    assert len([i for i in ps["TEE-1"].images if i.storage_key]) == 2 and {i.provenance for i in ps["TEE-1"].images if i.storage_key} == {"zip"}
    assert ps["SH-1"].moderation == "approved" and ps["TEE-1"].moderation == "approved" and ps["TEE-1"].validation_status in ("valid", "attention")   # real image: published
    again = w.client.post(f"/api/v1/brand/{w.br.id}/images/bulk", headers=w.headers(w.partner), files=[("files", ("SH-1.jpg", photo((7, 7, 7))))]).json()
    assert again["added"] == 0 and again["matched"][0]["status"] == "already there"
    assert w.client.post(f"/api/v1/brand/{other_brand(w).id}/images/bulk", headers=w.headers(w.partner), files=[("files", ("SH-1.jpg", photo()))]).status_code == 404


def other_brand(w):
    return w.brand(w.org("brand", "Zed Org", w.outsider), "Zed")
