"""Catalogue import (Shopify export, WooCommerce export, SceneSeen template, scraper JSONL) and product embeddings.

Rows are parsed into one neutral shape, then upserted on (brand, source_id): re-importing updates products and never
duplicates them. Bad rows are reported with their number and reason; good rows still import."""
from __future__ import annotations

import csv
import html
import io
import json
import logging
import re
from pathlib import Path

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from ..db.models import CatalogueImport, Product, ProductImage, ProductVariant
from ..errors import ApiError
from . import imaging, publication
from .safe_fetch import FetchError, fetch_image, safe_link
from .storage import storage

log = logging.getLogger("sceneseen.catalogue")
MAX_ROWS = 20_000


def price(text) -> float | None:
    t = re.sub(r"[^\d.,\-]", "", str(text or "")).replace(",", "")
    try:
        v = float(t)
    except ValueError:
        return None
    return v if 0 <= v < 1e9 else None


def plain(text: str | None, n: int = 4000) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]{0,500}>", " ", text or ""))).strip()[:n]


class RowError(ValueError):
    pass


def _rows(data: bytes) -> list[dict]:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            text = data.decode("cp1256")             # Excel on Arabic Windows
        except UnicodeDecodeError as e:
            raise ApiError(400, "The file is not a readable CSV. Save it as UTF-8.") from e
    csv.field_size_limit(1_000_000)
    try:
        rows = list(csv.DictReader(io.StringIO(text)))
    except csv.Error as e:
        raise ApiError(400, f"The file is not a readable CSV ({e}).") from e
    if len(rows) > MAX_ROWS:
        raise ApiError(413, f"The file has more than {MAX_ROWS} rows. Split it into parts.")
    return [{(k or "").strip(): (v or "").strip() if isinstance(v, str) else "" for k, v in r.items() if k} for r in rows]


def parse_shopify(data: bytes, store_url: str) -> tuple[list[dict], list[dict]]:
    """Products span several rows sharing a Handle: the first has the Title; the others add variants and images."""
    if not safe_link(store_url):
        raise ApiError(422, "A Shopify export does not contain links. Give the shop address, e.g. https://brand.com")
    base = store_url.rstrip("/")
    out, errors = {}, []
    for n, r in enumerate(_rows(data), 1):
        h = r.get("Handle", "")
        if not h:
            errors.append({"row": n, "reason": "no Handle"})
            continue
        p = out.get(h)
        if p is None:
            if not r.get("Title"):
                errors.append({"row": n, "reason": "no Title for a new product"})
                continue
            p = out[h] = dict(source_id=h, title=r["Title"], description=plain(r.get("Body (HTML)")), category=r.get("Type", ""),
                              price=price(r.get("Variant Price")), compare_at_price=price(r.get("Variant Compare At Price")),
                              sku=r.get("Variant SKU") or None, url=f"{base}/products/{h}", images=[], variants=[], color_options=[], _names={},
                              available=r.get("Status", "active").lower() in ("", "active"))
        if r.get("Image Src") and r["Image Src"] not in p["images"]:
            p["images"].append(r["Image Src"])
        for i in (1, 2, 3):                  # option names are written on the product's first row only
            if r.get(f"Option{i} Name"):
                p["_names"][i] = r[f"Option{i} Name"].lower()
        opts = {p["_names"].get(i, f"option {i}"): r.get(f"Option{i} Value", "") for i in (1, 2, 3) if r.get(f"Option{i} Value")}
        vals = [v for v in opts.values() if v != "Default Title"]
        if vals:
            col = opts.get("color") or opts.get("colour") or None
            if col and col not in p["color_options"]:
                p["color_options"].append(col)
            p["variants"].append(dict(name=" / ".join(vals), sku=r.get("Variant SKU") or None, color=col, size=opts.get("size") or None,
                                      price=price(r.get("Variant Price"))))
    return list(out.values()), errors


def parse_woocommerce(data: bytes, _store: str = "") -> tuple[list[dict], list[dict]]:
    out, by_sku, errors = [], {}, []
    for n, r in enumerate(_rows(data), 1):
        kind = r.get("Type", "simple").lower()
        if kind == "variation":
            parent = by_sku.get(r.get("Parent", "").removeprefix("id:"))
            if parent is not None:
                parent["variants"].append(dict(name=r.get("Attribute 1 value(s)") or r.get("Name", ""), sku=r.get("SKU") or None,
                                               color=None, size=None, price=price(r.get("Sale price") or r.get("Regular price"))))
            continue
        url = r.get("Permalink") or r.get("External URL")
        if not r.get("Name") or not url:
            errors.append({"row": n, "reason": "missing Name or Permalink"})
            continue
        if not safe_link(url):
            errors.append({"row": n, "reason": "the link is not a valid http(s) address"})
            continue
        p = dict(source_id=r.get("ID") or r.get("SKU") or url, title=r["Name"], description=plain(r.get("Description") or r.get("Short description")),
                 category=r.get("Categories", "").split(",")[0].split(">")[-1].strip(), sku=r.get("SKU") or None, url=url,
                 price=price(r.get("Sale price")) or price(r.get("Regular price")),
                 compare_at_price=price(r.get("Regular price")) if price(r.get("Sale price")) else None,
                 images=[x.strip() for x in r.get("Images", "").split(",") if x.strip()], variants=[], color_options=[],
                 available=r.get("Published", "1") not in ("0", "-1"))
        out.append(p)
        for k in (r.get("ID"), r.get("SKU")):
            if k:
                by_sku[k] = p
    return out, errors


TEMPLATE_COLUMNS = ["title", "category", "price", "currency", "product_url", "image_url", "colour", "sku", "description"]


def parse_template(data: bytes, _store: str = "") -> tuple[list[dict], list[dict]]:
    out, errors = [], []
    for n, r in enumerate(_rows(data), 1):
        r = {k.lower(): v for k, v in r.items()}
        missing = [c for c in ("title", "category", "product_url") if not r.get(c)]
        if missing:
            errors.append({"row": n, "reason": "missing " + ", ".join(missing)})
            continue
        if not safe_link(r["product_url"]):
            errors.append({"row": n, "reason": "product_url is not a valid http(s) address"})
            continue
        if r.get("price") and price(r["price"]) is None:
            errors.append({"row": n, "reason": "price is not a number"})
            continue
        out.append(dict(source_id=r.get("sku") or r["product_url"], title=r["title"], description=plain(r.get("description")),
                        category=r["category"], sku=r.get("sku") or None, url=r["product_url"], price=price(r.get("price")),
                        compare_at_price=None, currency=(r.get("currency") or "EGP").upper()[:3], variants=[], available=True,
                        images=[x for x in re.split(r"[|,\s]+", r.get("image_url", "")) if x],
                        color_options=[r["colour"]] if r.get("colour") else []))
    return out, errors


def parse_jsonl(data: bytes, _store: str = "") -> tuple[list[dict], list[dict]]:
    """Output of scraper/ (catalogue.jsonl). Local image paths are used by `import_dir` only."""
    out, errors = [], []
    for n, line in enumerate(data.decode("utf-8").splitlines(), 1):
        if not line.strip():
            continue
        try:
            d = json.loads(line)
            if not safe_link(d["url"]):
                raise RowError("bad link")
            cols = [v for o in d.get("options") or [] if "colo" in str(o.get("name", "")).lower() for v in o.get("values", [])]
            out.append(dict(source_id=str(d["product_id"]), title=d["name"], description=plain(d.get("description")),
                            category=d.get("product_type") or d.get("category") or "", sku=None, url=d["url"], price=price(d.get("price")),
                            compare_at_price=price(d.get("compare_at_price")), currency=d.get("currency") or "EGP",
                            images=list(d.get("image_urls") or []), local_images=list(d.get("local_images") or []), variants=[],
                            color_options=cols, available=bool(d.get("available", True))))
        except (ValueError, KeyError, TypeError) as e:
            errors.append({"row": n, "reason": f"unreadable line ({e})"})
    return out, errors


PARSERS = {"shopify": parse_shopify, "woocommerce": parse_woocommerce, "template": parse_template, "jsonl": parse_jsonl}


def describe(title: str, category: str, color_options: list[str]):
    from sceneseen.commercial.product_taxonomy import load_taxonomy
    return load_taxonomy().describe_product(title, category, color_options)


def identity(p: Product) -> dict:
    """What makes it THIS product. Price, stock, photos and wording of the description may change freely."""
    return {"title": p.title, "link": p.url, "kind": p.product_type, "SKU": p.sku}


def recheck(db: Session, p: Product, before: dict, user) -> None:
    from . import placements
    placements.product_changed(db, p, user, [k for k, v in identity(p).items() if before[k] != v])


def set_variants(p: Product, rows: list[dict]) -> None:
    """Keep the ids of variants that are still there: verified placements point at them."""
    key = lambda sku, name: ("s", sku) if sku else ("n", name)
    old = {key(v.sku, v.name): v for v in p.variants}
    out = []
    for r in rows:
        v = old.pop(key(r.get("sku"), r.get("name") or ""), None) or ProductVariant()
        for k, x in r.items():
            setattr(v, k, x)
        out.append(v)
    p.variants = out


def upsert(db: Session, brand_id: str, rows: list[dict], imp: CatalogueImport | None = None, image_root: Path | None = None,
           max_images: int = 4, user=None) -> tuple[int, int]:
    """Create or update products by (brand, source_id). New products get their publication status from the brand's policy and their validation
    result; existing ones keep their status. Row keys beyond the basic ones (title_ar, subcategory, attributes) are stored when present."""
    from . import publication

    ids = [r["source_id"][:255] for r in rows]
    existing = {p.source_id: p for p in db.scalars(select(Product).where(Product.brand_id == brand_id, Product.source_id.in_(ids)).options(
        selectinload(Product.images), selectinload(Product.variants)))}
    skus = {r["sku"] for r in rows if r.get("sku")}
    held = dict(db.execute(select(Product.sku, Product.source_id).where(Product.brand_id == brand_id, Product.sku.in_(skus))).all()) if skus else {}
    policy = publication.policy_of(db, brand_id)
    made = changed = 0
    for r in rows:
        info = describe(r["title"], r["category"], r["color_options"])
        p = existing.get(r["source_id"])
        new = p is None
        if new:
            p = Product(brand_id=brand_id, source_id=r["source_id"][:255])
            db.add(p)
            existing[r["source_id"]] = p
            made += 1
        else:
            changed += 1
        before = identity(p)
        p.title, p.description, p.category = r["title"][:300], r["description"], r["category"][:120]
        for k, n in (("title_ar", 300), ("subcategory", 120)):
            if r.get(k) is not None:
                setattr(p, k, (r[k] or None) and r[k][:n])
        if r.get("attributes"):
            p.attributes = dict(r["attributes"])
        p.product_type, p.umbrella, p.colors = info.product_type, info.umbrella, list(info.colors)
        conflict = bool(r["sku"]) and held.get(r["sku"]) not in (None, p.source_id)
        p.sku = None if conflict else r["sku"]                       # (brand, sku) is unique: the second holder keeps no SKU and is flagged
        if p.sku:
            held[p.sku] = p.source_id
        p.url, p.price, p.compare_at_price = r["url"], r["price"], r["compare_at_price"]
        if p.id and before != identity(p):
            recheck(db, p, before, user)
        p.currency, p.available = r.get("currency", "EGP"), r["available"]
        p.import_id = imp.id if imp else p.import_id
        want = r["images"][:max_images]
        local = r.get("local_images") or []
        have = {i.source_url: i for i in p.images if i.source_url}
        p.images = [i for i in p.images if not i.source_url or i.source_url in want]      # uploaded images stay
        for pos, u in enumerate(want):
            im = have.get(u)
            if im is None:
                im = ProductImage(source_url=u, position=pos, provenance="import_url")
                p.images.append(im)
            im.position = pos
            if image_root and pos < len(local) and im.storage_key is None:
                _from_disk(im, image_root, local[pos])
        if r["variants"]:
            set_variants(p, r["variants"])
        p.validation_status, p.validation_issues = publication.validate(title=p.title, url=p.url, product_type=p.product_type, price=p.price,
                                                                        images=publication.stored_images(p), sku_conflict=conflict)
        if new:
            p.moderation = publication.initial_status(policy, p.validation_status)
    db.flush()
    publication.bump(db)
    return made, changed


def _from_disk(im: ProductImage, root: Path, rel) -> None:
    f = root / (rel.get("path") if isinstance(rel, dict) else str(rel))
    f = f if f.is_file() else root / "images" / Path(str(f)).name
    if f.is_file() and f.resolve().is_relative_to(root.resolve()):
        try:
            im.storage_key, im.sha256 = imaging.store_public(imaging.decode(f.read_bytes(), 20), "product")
        except ApiError as e:
            im.error = e.message


def run_import(db: Session, brand_id: str, fmt: str, data: bytes, filename: str, user, store_url: str = "") -> CatalogueImport:
    if fmt not in PARSERS or fmt == "jsonl":
        raise ApiError(422, "Choose one of: shopify, woocommerce, template.")
    rows, errors = PARSERS[fmt](data, store_url)
    imp = CatalogueImport(brand_id=brand_id, format=fmt, filename=filename[:255], created_by=user.id if user else None, errors=errors[:500])
    db.add(imp)
    db.flush()
    imp.created_count, imp.updated_count = upsert(db, brand_id, rows, imp, user=user)
    if not rows:
        imp.status = "failed"
    return imp


# ---------------------------------------------------------------- background: download + embed

def pending_images(db: Session, brand_id: str, version: str):
    return db.scalars(select(ProductImage).join(Product).where(Product.brand_id == brand_id, or_(
        ProductImage.embedding.is_(None), ProductImage.embedding_model != version)).options(selectinload(ProductImage.product))
        .order_by(ProductImage.position, ProductImage.id)).all()


def embed_brand(db: Session, brand_id: str, progress=lambda f: None, batch: int = 16) -> dict:
    """Resumable: every finished batch is committed; a second run only does what is still missing."""
    from . import ai

    version = ai.product_version()
    todo = pending_images(db, brand_id, version)
    done = failed = 0
    for i in range(0, len(todo), batch):
        ims, rows = [], []
        for r in todo[i:i + batch]:
            try:
                if not r.storage_key:
                    if not r.source_url:
                        raise FetchError("no image")
                    if (r.error or "").startswith("ingest:"):
                        continue                    # the Brand Data Hub already tried politely (robots.txt, rate limit); it retries on the next sync
                    r.storage_key, r.sha256 = imaging.store_public(imaging.decode(fetch_image(r.source_url)), "product")
                im = imaging.decode(storage().get(r.storage_key), 20)
                c, box = ai.garment_crop(im, r.product.product_type)
                r.crop_box = [round(v, 4) for v in box] if box else None
                ims.append(c)
                rows.append(r)
                r.error = None
            except (FetchError, ApiError, ValueError, OSError) as e:      # one bad row never stops the catalogue
                r.error = getattr(e, "message", str(e))[:300]
                failed += 1
        if ims:
            for r, v in zip(rows, ai.embed_products(ims)):
                r.embedding, r.embedding_model = v.tolist(), version
                done += 1
        publication.bump(db)
        db.commit()
        progress((i + batch) / max(1, len(todo)))
    if todo:
        publication.refresh(db, brand_id)
        db.commit()
    return {"embedded": done, "failed": failed, "model": version}
