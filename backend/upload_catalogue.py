"""Upload this computer's scraped and indexed catalogues to Supabase, for the whole team.

    python -m backend.upload_catalogue                 every brand
    python -m backend.upload_catalogue in_your_shoe    one brand

Run it after `python -m sceneseen match-catalogue --build-index`. Photos stay on the brands' websites; only links and
embeddings are uploaded. A brand that was uploaded before is replaced.
"""
from __future__ import annotations

import sys

from .database import Database, vector_text
from .services.catalogue import Catalogue
from .settings import settings
from .store import Store


def photo_rows(catalogue: Catalogue, slug: str) -> list[dict]:
    idx, rows = catalogue.index.indices[slug], []
    for it, info, vector in zip(idx.items, idx.infos(), idx.embeddings):
        from_photo = not info.colors and bool(it.crop_color) and it.crop_method in ("detector", "union")
        if it.image_url and info.product_type and not info.kids:      # kids' clothes are not offered yet; unknown types never are
            rows.append({"id": f"{slug}/{it.image_rel}", "product_id": catalogue.product_id(slug, it.product_id),
                         "image_url": it.image_url, "colours": [it.crop_color] if from_photo else list(info.colors),
                         "colour_from_photo": from_photo, "embedding": vector_text(vector)})
    return rows


def upload(db: Database, catalogue: Catalogue, slug: str) -> int:
    store, rows = catalogue.store, photo_rows(catalogue, slug)
    db.write("brands", [store.brands[slug].model_dump(mode="json")])
    db.write("products", [p.model_dump(mode="json", exclude={"brand_name"}) for p in store.products.values()
                          if p.brand_id == slug and p.category != "other"])
    db.delete("product_photos", id=f"like.{slug}/*")
    for i in range(0, len(rows), 250):
        db.write("product_photos", rows[i:i + 250])
        print(f"\r{slug}: {min(i + 250, len(rows))} of {len(rows)} photos", end="", flush=True)
    print()
    return len(rows)


def main() -> None:
    if not settings.supabase_url:
        sys.exit("Supabase is not set up: fill in .env first (see backend/README.md).")
    catalogue = Catalogue(Store())
    ready = [s for s, idx in catalogue.index.indices.items() if idx.items]
    wanted = sys.argv[1:] or ready
    if not wanted or set(wanted) - set(ready):
        sys.exit(f"No indexed catalogue for: {', '.join(set(wanted) - set(ready)) or 'any brand'}. Ready: {', '.join(ready) or 'none'}")
    db = Database(settings.supabase_url, settings.supabase_secret_key)
    for slug in wanted:
        upload(db, catalogue, slug)


if __name__ == "__main__":
    main()
