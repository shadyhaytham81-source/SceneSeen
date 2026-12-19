"""The ONE import pipeline for catalogues from files, used by Business (a brand's own catalogue) and by Control (any brand):
read CSV / XLSX -> map columns -> validate rows -> preview (nothing written) -> confirm (upsert through catalogue.upsert, queue embedding).
Every row is either imported or reported with its number and reason: nothing is dropped silently. Bulk images are matched to SKUs here too."""
from __future__ import annotations

import csv
import io
import json
import re
import secrets
import zipfile
from pathlib import PurePosixPath

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db.models import CatalogueImport, Product, ProductImage
from ..errors import ApiError
from . import catalogue, imaging, jobs, publication
from .safe_fetch import safe_link
from .storage import storage

FIELDS = {"external_id": "Your own ID for the product (kept stable between imports)", "sku": "SKU, unique within the brand", "title": "Product name (required)",
          "title_ar": "Arabic name", "description": "Description", "category": "Category in your own words (e.g. T-Shirts)", "subcategory": "Subcategory",
          "price": "Price", "compare_at_price": "Price before discount", "currency": "3-letter code, default EGP", "url": "Link to the product in your shop (required)",
          "image_urls": "Image links, separated by | or , or space", "colour": "Colour(s), separated by | or ,", "size": "Size(s), separated by | or ,",
          "available": "yes/no", "attributes": "Anything else, as key=value;key=value (material=linen;fit=slim)"}
REQUIRED = ("title", "url")
SYN = {"external_id": ("external_id", "id", "product_id", "handle", "external id"), "sku": ("sku", "variant sku", "item code", "code"),
       "title": ("title", "name", "product name", "product", "اسم المنتج", "الاسم"), "title_ar": ("title_ar", "name_ar", "arabic name", "الاسم بالعربي"),
       "description": ("description", "body (html)", "body", "details", "الوصف"), "category": ("category", "type", "product_type", "categories", "الفئة"),
       "subcategory": ("subcategory", "sub_category", "sub category"), "price": ("price", "cost", "variant price", "regular price", "السعر"),
       "compare_at_price": ("compare_at_price", "compare at price", "variant compare at price", "old price", "sale price"), "currency": ("currency", "currency_code"),
       "url": ("url", "product_url", "link", "permalink", "product link", "رابط المنتج"), "image_urls": ("image_urls", "pics", "image_url", "image", "images", "image src", "image link"),
       "colour": ("colour", "color", "colors", "colours", "اللون"), "size": ("size", "sizes", "المقاس"), "available": ("available", "in_stock", "in stock", "availability"),
       "attributes": ("attributes",)}
MAX_ZIP_ENTRIES, MAX_ZIP_MB, MAX_FILE_MB = 500, 200, 25
IMG_EXT = {".jpg", ".jpeg", ".png", ".webp"}


# ---------------------------------------------------------------- reading

def read_table(data: bytes, filename: str = "") -> tuple[list[str], list[dict]]:
    """(columns, rows as {column: text}). CSV (UTF-8 or Windows Arabic) or XLSX (first sheet; formulas are not evaluated)."""
    if len(data) > 50 * 1024 * 1024:
        raise ApiError(413, "The file is too large. Split it into parts.")
    if data[:2] == b"PK" or filename.lower().endswith(".xlsx"):
        return _xlsx(data)
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        try:
            text = data.decode("cp1256")
        except UnicodeDecodeError as e:
            raise ApiError(400, "The file is not readable. Save it as UTF-8 CSV or as XLSX.") from e
    csv.field_size_limit(1_000_000)
    try:
        rd = csv.DictReader(io.StringIO(text))
        cols = [(c or "").strip() for c in (rd.fieldnames or []) if c is not None]
        rows = []
        for r in rd:
            rows.append({(k or "").strip(): (v or "").strip() if isinstance(v, str) else "" for k, v in r.items() if k})
            if len(rows) > catalogue.MAX_ROWS:
                raise ApiError(413, f"The file has more than {catalogue.MAX_ROWS} rows. Split it into parts.")
    except csv.Error as e:
        raise ApiError(400, f"The file is not a readable CSV ({e}).") from e
    if not cols:
        raise ApiError(422, "The file has no header row.")
    return cols, rows


def _xlsx(data: bytes) -> tuple[list[str], list[dict]]:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:                       # refuse zip bombs before parsing anything
            if sum(i.file_size for i in z.infolist()) > 200 * 1024 * 1024 or len(z.infolist()) > 2000:
                raise ApiError(413, "This spreadsheet is too large to read safely.")
        from openpyxl import load_workbook
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        ws = wb.worksheets[0]
        it = ws.iter_rows(values_only=True)
        head = next(it, None)
        if not head:
            raise ApiError(422, "The spreadsheet has no header row.")
        cols = [str(c).strip() if c is not None else "" for c in head]
        rows = []
        for r in it:
            if all(v is None or str(v).strip() == "" for v in r):
                continue
            rows.append({c: ("" if v is None else (str(int(v)) if isinstance(v, float) and v.is_integer() and c.lower() in ("sku", "id", "external_id") else str(v)).strip())
                         for c, v in zip(cols, r) if c})
            if len(rows) > catalogue.MAX_ROWS:
                raise ApiError(413, f"The file has more than {catalogue.MAX_ROWS} rows. Split it into parts.")
        return [c for c in cols if c], rows
    except ApiError:
        raise
    except Exception as e:                                                 # corrupt or hostile file
        raise ApiError(400, "This is not a readable XLSX file.") from e


def suggest_mapping(columns: list[str]) -> dict[str, str]:
    low = {c.lower().strip(): c for c in columns}
    out = {}
    for f, names in SYN.items():
        hit = next((low[n] for n in names if n in low), None)
        if hit:
            out[f] = hit
    return out


# ---------------------------------------------------------------- mapping and validation

def _list(v: str) -> list[str]:
    return [x.strip() for x in re.split(r"\s*[|,]\s*", v or "") if x.strip()]


def map_rows(rows: list[dict], mapping: dict[str, str], default_currency: str = "EGP") -> tuple[list[dict], list[dict], list[dict]]:
    """(neutral rows, errors, warnings). Errors name the spreadsheet row (header = row 1)."""
    good, errors, warns, seen, urls = [], [], [], set(), set()
    for n, r in enumerate(rows, 2):
        g = lambda f: (r.get(mapping.get(f, ""), "") or "").strip()
        title, url = g("title"), g("url")
        if not title:
            errors.append({"row": n, "reason": "no title"})
            continue
        if not safe_link(url):
            errors.append({"row": n, "reason": "the product link is missing or is not a valid http(s) address"})
            continue
        if g("price") and catalogue.price(g("price")) is None:
            errors.append({"row": n, "reason": "price is not a number"})
            continue
        sid = (g("external_id") or g("sku") or url)[:255]
        if sid in seen or url in urls:
            errors.append({"row": n, "reason": f"duplicate of an earlier row ({sid})"})
            continue
        seen.add(sid)
        urls.add(url)
        imgs = [u for u in re.split(r"[|,\s]+", g("image_urls")) if u]
        bad = [u for u in imgs if not safe_link(u)]
        if bad:
            warns.append({"row": n, "reason": f"{len(bad)} image link(s) are not valid http(s) addresses and were skipped"})
        attrs = {}
        for part in re.split(r"[;|]", g("attributes")):
            if "=" in part:
                k, v = part.split("=", 1)
                if k.strip():
                    attrs[k.strip()[:40]] = v.strip()[:200]
        if g("size"):
            attrs["size"] = ", ".join(_list(g("size")))[:200]
        av = g("available").lower()
        good.append(dict(source_id=sid, title=title, title_ar=g("title_ar") or None, description=catalogue.plain(g("description")), category=g("category"),
                         subcategory=g("subcategory") or None, sku=g("sku") or None, url=url, price=catalogue.price(g("price")),
                         compare_at_price=catalogue.price(g("compare_at_price")), currency=(g("currency") or default_currency).upper()[:3],
                         images=[u for u in imgs if safe_link(u)], variants=[], color_options=_list(g("colour")), attributes=attrs,
                         available=av not in ("0", "no", "false", "out of stock", "لا")))
    return good, errors, warns


# ---------------------------------------------------------------- preview / confirm (shared by Business and Control)

def _meta_key(pid: str) -> str:
    return f"private/import/{pid}.json"


def preview(db: Session, brand_id: str, user, data: bytes, filename: str, mapping: dict | None = None) -> dict:
    cols, rows = read_table(data, filename)
    used = {f: c for f, c in (mapping or suggest_mapping(cols)).items() if f in FIELDS and c in cols}
    missing = [f for f in REQUIRED if f not in used]
    good, errors, warns = map_rows(rows, used) if not missing else ([], [], [])
    pid = secrets.token_hex(16)
    storage().put(f"private/import/{pid}.dat", data)
    storage().put(_meta_key(pid), json.dumps({"brand_id": brand_id, "user_id": user.id, "filename": filename[:255]}).encode())
    s = catalogue.describe
    sample = [{"row": i + 2, "title": g["title"], "sku": g["sku"], "category": g["category"], "price": g["price"], "currency": g["currency"], "url": g["url"],
               "images": len(g["images"]), "detected_type": s(g["title"], g["category"], g["color_options"]).product_type} for i, g in enumerate(good[:20])]
    return {"preview_id": pid, "filename": filename, "columns": cols, "mapping": used, "suggested_mapping": suggest_mapping(cols), "fields": FIELDS,
            "required": list(REQUIRED), "missing_required": missing, "total_rows": len(rows), "valid_rows": len(good), "invalid_rows": len(errors),
            "errors": errors[:200], "warnings": warns[:200], "sample": sample, "can_confirm": not missing and bool(good), "writes_nothing": True}


def confirm(db: Session, brand_id: str, user, preview_id: str, mapping: dict | None = None) -> tuple[CatalogueImport, "jobs.Job"]:
    if not re.fullmatch(r"[0-9a-f]{32}", preview_id or ""):
        raise ApiError(404, "No such preview. Upload the file again.")
    try:
        meta = json.loads(storage().get(_meta_key(preview_id)))
        data = storage().get(f"private/import/{preview_id}.dat")
    except ApiError as e:
        raise ApiError(404, "No such preview. Upload the file again.") from e
    if meta["brand_id"] != brand_id or meta["user_id"] != user.id:
        raise ApiError(404, "No such preview. Upload the file again.")
    cols, rows = read_table(data, meta["filename"])
    used = {f: c for f, c in (mapping or suggest_mapping(cols)).items() if f in FIELDS and c in cols}
    missing = [f for f in REQUIRED if f not in used]
    if missing:
        raise ApiError(422, "Map the required columns first: " + ", ".join(missing))
    good, errors, _ = map_rows(rows, used)
    imp = CatalogueImport(brand_id=brand_id, format="mapped", filename=meta["filename"], created_by=user.id, errors=errors[:500])
    db.add(imp)
    db.flush()
    if good:
        imp.created_count, imp.updated_count = catalogue.upsert(db, brand_id, good, imp, user=user)
    else:
        imp.status = "failed"
    j = jobs.enqueue(db, "embed_brand", brand_id=brand_id, user=user)
    for k in (f"private/import/{preview_id}.dat", _meta_key(preview_id)):
        storage().delete(k)                                                   # a preview is confirmed once
    return imp, j


# ---------------------------------------------------------------- templates

def template_csv() -> str:
    cols = list(FIELDS)
    ex = [["SH-1001", "SH-1001", "White linen shirt", "قميص كتان أبيض", "Light summer shirt", "Shirts", "Casual", "1200", "1500", "EGP", "https://example.com/p/sh-1001",
           "https://example.com/img/sh-1001-1.jpg|https://example.com/img/sh-1001-2.jpg", "white", "S|M|L", "yes", "material=linen;fit=regular"],
          ["JK-2001", "JK-2001", "Brown field jacket", "", "", "Jackets", "", "1800", "", "EGP", "https://example.com/p/jk-2001", "https://example.com/img/jk-2001.jpg", "brown", "M|L", "yes", ""]]
    b = io.StringIO()
    w = csv.writer(b)
    w.writerow(cols)
    w.writerows(ex)
    return b.getvalue()


def template_xlsx() -> bytes:
    from openpyxl import Workbook
    wb = Workbook()
    ws = wb.active
    ws.title = "Products"
    rows = list(csv.reader(io.StringIO(template_csv())))
    for r in rows:
        ws.append(r)
    info = wb.create_sheet("Instructions")
    info.append(["Column", "Meaning", "Required"])
    for f, d in FIELDS.items():
        info.append([f, d, "yes" if f in REQUIRED else "no"])
    info.append([])
    info.append(["Rows 2 and 3 of the Products sheet are examples: replace them. Column names can differ: you map them before importing."])
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


# ---------------------------------------------------------------- bulk images

def _sku_candidates(stem: str) -> list[str]:
    s = stem.lower().strip()
    return list(dict.fromkeys([s, re.sub(r"[-_ ]\d{1,2}$", "", s), re.sub(r"[-_ ](front|back|side|detail)$", "", s)]))


def expand(files: list[tuple[str, bytes]]) -> tuple[list[tuple[str, bytes]], list[dict]]:
    """Plain image files, plus the images inside zip files (flat names only; paths, nested archives and oversized members are refused)."""
    out, errors = [], []
    for name, data in files:
        if name.lower().endswith(".zip") or data[:2] == b"PK":
            try:
                z = zipfile.ZipFile(io.BytesIO(data))
            except zipfile.BadZipFile:
                errors.append({"file": name, "reason": "not a readable zip"})
                continue
            infos = [i for i in z.infolist() if not i.is_dir()]
            if len(infos) > MAX_ZIP_ENTRIES or sum(i.file_size for i in infos) > MAX_ZIP_MB * 1024 * 1024:
                errors.append({"file": name, "reason": f"more than {MAX_ZIP_ENTRIES} files or {MAX_ZIP_MB} MB unpacked"})
                continue
            for i in infos:
                base = PurePosixPath(i.filename.replace("\\", "/")).name
                if not base or base.startswith(("._", ".")) or "__MACOSX" in i.filename:
                    continue
                if PurePosixPath(base).suffix.lower() not in IMG_EXT:
                    errors.append({"file": f"{name}/{base}", "reason": "not an image (jpg, png, webp)"})
                elif i.file_size > MAX_FILE_MB * 1024 * 1024:
                    errors.append({"file": f"{name}/{base}", "reason": f"larger than {MAX_FILE_MB} MB"})
                else:
                    out.append((base, z.read(i)))
        else:
            out.append((PurePosixPath(name.replace("\\", "/")).name, data))
    return out, errors


def bulk_images(db: Session, brand_id: str, files: list[tuple[str, bytes]], provenance: str = "upload") -> dict:
    """Match images to products by file name: `SKU.jpg`, `SKU-2.jpg`, `SKU_front.png` (SKU or external id, case-insensitive)."""
    images, errors = expand(files)
    prov = "zip" if any(n.lower().endswith(".zip") for n, _ in files) else provenance
    matched, unmatched = [], []
    added = set()
    for name, data in images:
        stem, ext = PurePosixPath(name).stem, PurePosixPath(name).suffix.lower()
        if ext not in IMG_EXT:
            errors.append({"file": name, "reason": "not an image (jpg, png, webp)"})
            continue
        cands = _sku_candidates(stem)
        p = db.scalar(select(Product).where(Product.brand_id == brand_id, func.lower(Product.sku).in_(cands)).limit(1)) or \
            db.scalar(select(Product).where(Product.brand_id == brand_id, func.lower(Product.source_id).in_(cands)).limit(1))
        if p is None:
            unmatched.append({"file": name, "reason": "no product with this SKU or ID"})
            continue
        try:
            key, sha = imaging.store_public(imaging.decode(data, MAX_FILE_MB), "product")
        except ApiError as e:
            errors.append({"file": name, "reason": e.message})
            continue
        have = db.scalars(select(ProductImage).where(ProductImage.product_id == p.id)).all()
        if any(i.sha256 == sha for i in have):
            matched.append({"file": name, "product_id": p.id, "status": "already there"})
            continue
        if len(have) >= 10:
            errors.append({"file": name, "reason": "the product already has 10 images"})
            continue
        db.add(ProductImage(product_id=p.id, storage_key=key, sha256=sha, position=len(have), provenance=prov))
        db.flush()
        added.add(p.id)
        matched.append({"file": name, "product_id": p.id, "status": "added"})
    if added:
        publication.bump(db)
        publication.refresh(db, brand_id)
    return {"received": len(images), "added": len([m for m in matched if m["status"] == "added"]), "matched": matched, "unmatched": unmatched, "errors": errors,
            "products_touched": len(added), "embedding_queued": bool(added)}
