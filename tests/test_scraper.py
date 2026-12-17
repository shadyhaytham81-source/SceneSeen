"""The shared Shopify scraper, without touching any store."""
import json

import pytest
import requests

from scraper import shopify
from scraper.base import _stop_if_refused
from scraper.run import load_brands, reprice, scrape
from scraper.shopify import ShopifyScraper


class Session:
    _default_timeout = 1

    def __init__(self, pages, status=200):
        self.pages, self.status, self.asked = pages, status, []

    def get(self, url, **_):
        self.asked.append(url)
        r = requests.Response()
        r.status_code, r.url = self.status, url
        r._content = json.dumps({"products": self.pages[len(self.asked) - 1] if self.asked else []}).encode()
        _stop_if_refused(r)
        return r


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    waits = []
    monkeypatch.setattr(shopify.time, "sleep", waits.append)
    return waits


def products(n, start=0):
    return [{"id": i, "handle": f"p{i}", "title": f"Shirt {i}"} for i in range(start, start + n)]


def test_pages_are_saved_and_a_second_run_does_not_ask_the_store(tmp_path, no_waiting):
    first = Session([products(250), products(3, 250)])
    assert len(ShopifyScraper("B", "https://b.test", source_dir=tmp_path).fetch_product_urls(first)) == 253
    assert len(first.asked) == 2 and no_waiting == [8.0]
    second = Session([])
    assert len(ShopifyScraper("B", "https://b.test", source_dir=tmp_path).fetch_product_urls(second)) == 253
    assert second.asked == []


def test_a_resumed_run_asks_only_for_the_missing_page(tmp_path):
    ShopifyScraper("B", "https://b.test", source_dir=tmp_path, max_products=10).fetch_product_urls(Session([products(250)]))
    session = Session([products(3, 250)])
    assert len(ShopifyScraper("B", "https://b.test", source_dir=tmp_path).fetch_product_urls(session)) == 253
    assert session.asked == ["https://b.test/products.json?limit=250&page=2"]


def test_a_small_run_reads_one_page():
    session = Session([products(250)])
    assert len(ShopifyScraper("B", "https://b.test", max_products=10).fetch_product_urls(session)) == 10
    assert len(session.asked) == 1


@pytest.mark.parametrize("status", [403, 429, 430, 503, 500, 404])
def test_a_refused_or_failed_page_ends_the_run_after_one_request(status, tmp_path):
    session = Session([products(250)], status)
    with pytest.raises(SystemExit, match="Stopped"):
        ShopifyScraper("B", "https://b.test", source_dir=tmp_path).fetch_product_urls(session)
    assert len(session.asked) == 1 and not list(tmp_path.iterdir())


def test_a_store_is_only_scraped_after_approval(tmp_path):
    brand = {"slug": "b", "name": "B", "website": "https://b.test", "platform": "shopify", "status": "proposed"}
    with pytest.raises(SystemExit, match="approved"):
        scrape(brand, tmp_path)
    assert not list(tmp_path.iterdir())


def test_brand_list_is_usable():
    import re
    brands = load_brands()
    for slug, b in brands.items():
        assert slug == re.sub(r"[^\w\-]", "_", b["name"].lower())       # the folder BrandScraper.run writes to
        if b["status"] != "find_site":
            assert b["website"].startswith("https://")
    assert len({b["website"] for b in brands.values() if b["website"]}) == sum(bool(b["website"]) for b in brands.values())


@pytest.mark.parametrize("currency", ["", "AED"])
def test_a_full_catalogue_needs_a_currency_we_can_show_in_egp(currency, tmp_path):
    brand = {"slug": "b", "name": "B", "website": "https://b.test", "platform": "shopify", "status": "approved", "currency": currency}
    with pytest.raises(SystemExit, match="currency"):
        scrape(brand, tmp_path)
    assert not list(tmp_path.iterdir())


def test_egp_price_is_added_and_the_stores_own_price_is_kept(tmp_path):
    (tmp_path / "b").mkdir()
    file = tmp_path / "b" / "catalogue.jsonl"
    file.write_text(json.dumps({"product_id": "1", "price": 2200.0}) + "\n" + json.dumps({"product_id": "2", "price": None}) + "\n")
    brand = {"slug": "b", "currency": "AED", "egp_rate": "14.7715"}
    reprice(brand, tmp_path)
    reprice(brand, tmp_path)                                    # running it again must not convert twice
    first, second = map(json.loads, file.read_text().splitlines())
    assert (first["price"], first["currency"], first["price_egp"]) == (2200.0, "AED", 32497.3)
    assert second["price_egp"] is None


def test_the_catalogue_reads_converted_prices(tmp_path):
    from sceneseen.commercial.matching import CatalogueIndex
    folder = tmp_path / "b"
    (folder / "images" / "b" / "coat").mkdir(parents=True)
    (folder / "images" / "b" / "coat" / "1.jpg").write_bytes(b"x")
    (folder / "catalogue.jsonl").write_text(json.dumps({"product_id": "1", "handle": "coat", "name": "Coat", "price": 100,
        "compare_at_price": 200, "currency": "AED", "egp_rate": 15.0, "price_egp": 1500}))
    item = CatalogueIndex("B", folder).scan()[0][0]
    assert (item.price, item.compare_at_price, item.currency) == (1500.0, 3000.0, "EGP")


class Photos(Session):
    def get(self, url, **_):
        self.asked.append(url)
        r = requests.Response()
        r.status_code, r.url, r._content = self.status, url, b"photo"
        r.headers["Content-Type"] = "image/jpeg"
        _stop_if_refused(r)
        return r


def shop(tmp_path, monkeypatch, status=200):
    photos, pages = Photos([], status), Session([[
        {"id": 1, "handle": "coat", "title": "Wool Coat", "variants": [{"price": "900", "available": True}],
         "images": [{"src": f"https://cdn.test/{i}.jpg"} for i in range(9)]},
        {"id": 2, "handle": "gone", "title": "Dress", "variants": [{"price": "900", "available": False}]},
        {"id": 3, "handle": "gift", "title": "Shirt", "variants": [{"price": "0", "available": True}]}]])
    monkeypatch.setattr("scraper.base.make_session", lambda **_: pages)
    monkeypatch.setattr(shopify, "make_session", lambda **_: photos)
    s = ShopifyScraper("B", "https://b.test", "EGP", image_workers=6, photos_per_product=4, sellable_only=True)
    return s, photos


def test_fast_download_takes_four_spread_photos_of_products_on_sale(tmp_path, monkeypatch):
    s, photos = shop(tmp_path, monkeypatch)
    assert s.run(tmp_path, delay=0)["total_in_jsonl"] == 1
    assert sorted(photos.asked) == [f"https://cdn.test/{i}.jpg" for i in (0, 3, 5, 8)]
    assert len(list((tmp_path / "b" / "images").rglob("*.jpg"))) == 4


def test_a_refused_photo_ends_the_run(tmp_path, monkeypatch):
    s, photos = shop(tmp_path, monkeypatch, status=429)
    with pytest.raises(SystemExit, match="refused"):
        s.run(tmp_path, delay=0)
    assert len(photos.asked) <= 4 and not (tmp_path / "b" / "catalogue.jsonl").exists()


def test_woocommerce_products_use_the_shared_scraper(tmp_path):
    from scraper.woocommerce import WooCommerceScraper
    item = {"id": 7, "name": "Men&#8217;s Suit", "slug": "mens-suit", "permalink": "https://w.test/product/mens-suit/",
            "prices": {"price": "450050", "regular_price": "500000", "currency_code": "EGP", "currency_minor_unit": 2},
            "on_sale": True, "is_in_stock": True, "categories": [{"name": "Suits"}],
            "images": [{"src": "https://w.test/full.jpg", "srcset": "https://w.test/s.jpg 300w, https://w.test/m.jpg 1300w, https://w.test/l.jpg 2000w"}]}

    class Woo(Session):
        def get(self, url, **_):
            r = super().get(url)
            r._content = json.dumps([item]).encode()
            return r

    session = Woo([[]])
    s = WooCommerceScraper("W", "https://w.test", "EGP", source_dir=tmp_path, sellable_only=True)
    [url] = s.fetch_product_urls(session)
    p = s.parse_product(url, session)
    assert url == "https://w.test/product/mens-suit/" and "/wp-json/wc/store/v1/products?per_page=100&page=1" in session.asked[0]
    assert (p.name, p.price, p.compare_at_price, p.available) == ("Men\u2019s Suit", 4500.5, 5000.0, True)
    assert p.image_urls == ["https://w.test/m.jpg"] and p.category == "Suits"
    with pytest.raises(SystemExit, match="AED"):
        WooCommerceScraper("W", "https://w.test", "AED").fetch_product_urls(Woo([[]]))


def test_a_store_with_nothing_on_sale_saves_an_empty_catalogue(tmp_path, monkeypatch):
    s, _ = shop(tmp_path, monkeypatch)
    sold_out = Session([[{"id": 1, "handle": "a", "title": "Coat", "images": [{"src": "https://cdn.test/1.jpg"}],
                          "variants": [{"price": "9", "available": False}]}]])
    monkeypatch.setattr("scraper.base.make_session", lambda **_: sold_out)
    assert s.run(tmp_path, delay=0)["total_in_jsonl"] == 0


def test_a_small_run_counts_only_products_it_can_use():
    sold = [{**p, "images": [{"src": "x"}], "variants": [{"price": "9", "available": p["id"] >= 20}]} for p in products(40)]
    s = ShopifyScraper("B", "https://b.test", max_products=10, sellable_only=True)
    assert len(s.fetch_product_urls(Session([sold]))) == 10


def test_woocommerce_categories_have_their_own_saved_pages(tmp_path):
    from scraper.woocommerce import WooCommerceScraper
    whole = WooCommerceScraper("W", "https://w.test", source_dir=tmp_path)
    men = WooCommerceScraper("W", "https://w.test", source_dir=tmp_path, categories="41,42")
    assert men._page_url(2).endswith("per_page=100&page=2&category=41,42") and "category" not in whole._page_url(2)
    assert men._page_file(1) != whole._page_file(1)


def test_the_page_cap_keeps_what_was_listed(tmp_path):
    session = Session([products(250), products(250), products(250), products(250)])
    s = ShopifyScraper("B", "https://b.test", page_delay=0, max_pages=3)
    s.fetch_product_urls(session)
    assert len(session.asked) == 3


def test_a_lost_connection_stops_the_run_and_saves_no_product_without_photos(tmp_path, monkeypatch):
    s, photos = shop(tmp_path, monkeypatch)
    listing = [{"id": i, "handle": f"coat-{i}", "title": "Wool Coat", "variants": [{"price": "900", "available": True}],
                "images": [{"src": f"https://cdn.test/{i}.jpg"}]} for i in range(1, 9)]
    monkeypatch.setattr("scraper.base.make_session", lambda **_: Session([listing]))

    def offline(url, **_):
        raise requests.ConnectionError("no network")
    online, photos.get = photos.get, offline
    with pytest.raises(SystemExit, match="connection"):
        s.run(tmp_path, delay=0)
    saved = tmp_path / "b" / "catalogue.jsonl"
    assert not saved.exists()
    photos.get, s._offline_in_a_row = online, 0
    assert s.run(tmp_path, delay=0)["total_in_jsonl"] == 8


def test_a_product_with_only_a_name_gets_its_type_from_the_tags():
    from scraper.shopify import _type_from_tags
    assert _type_from_tags(["Bottoms", "Linen", "New arrivals", "Pants"]) in ("Bottoms", "Pants")
    assert _type_from_tags(["Bottoms", "Denim", "Pants"]) == "Denim"
    assert _type_from_tags(["Linen", "SS25"]) == "" and _type_from_tags(["Skirts", "Shirts"]) == ""
