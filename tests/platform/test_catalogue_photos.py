"""A product's photos decide whether it can be matched: the catalogue and Discover must follow them at once."""
import io

from PIL import Image

from backend.db import models as M


def jpg():
    b = io.BytesIO()
    Image.new("RGB", (300, 300), (40, 90, 160)).save(b, "JPEG")
    return {"image": ("a.jpg", b.getvalue(), "image/jpeg")}


def test_adding_or_removing_the_photo_updates_what_the_product_lacks(studio, client):
    w = studio
    h, u = w.headers(w.partner), f"/api/v1/brand/{w.br.id}/products"
    p = client.post(u, headers=h, json={"title": "Blue shirt", "url": "https://shop.example/blue", "price": 300}).json()
    assert "no_image" in p["validation_issues"]
    p = client.post(f"{u}/{p['id']}/images", headers=h, files=jpg()).json()
    assert len(p["image_status"]) == 1 and "no_image" not in p["validation_issues"]
    p = client.delete(f"{u}/{p['id']}/images/{p['image_status'][0]['id']}", headers=h).json()
    assert p["image_status"] == [] and "no_image" in p["validation_issues"]


def test_discover_opens_with_products_people_can_see(studio, client):
    w = studio
    with_photo = M.Product(brand_id=w.br.id, source_id="photo", title="With photo", url="https://shop.example/1", moderation="approved")
    w.db.add(with_photo)
    w.db.flush()
    w.db.add(M.ProductImage(product_id=with_photo.id, storage_key="product/x.jpg"))
    w.db.commit()
    w.db.add(M.Product(brand_id=w.br.id, source_id="bare", title="Newer, no photo", url="https://shop.example/2", moderation="approved"))
    w.db.commit()
    titles = [p["title"] for p in client.get("/api/v1/products").json()["items"]]
    assert titles[0] == "With photo" and "Newer, no photo" in titles
