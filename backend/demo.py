"""Reproducible demonstration data, created through the same services the product uses (docs/DEMO.md).

Video: scenes of *Tears of Steel* (CC BY 3.0, (c) Blender Foundation, mango.blender.org), built by scripts/make_synthetic.py.
Brand: "Demo Atelier", FICTIONAL. Its products are photographs cut from the same film, so an Exact placement in the demo is
true by construction and no real brand is claimed to appear. A locally scraped catalogue is added only with DEMO_LOCAL_CATALOGUE=1.
Accounts get random passwords, written to data/platform/demo_accounts.json (not in Git)."""
from __future__ import annotations

import io
import json
import os
import secrets

from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from .auth import Access, hash_password
from .db.models import (Brand, CatalogueImport, Episode, Membership, ObjectInstance, Organization, Product, ProductImage, RightsGrant, Scene, Season, Show, User, QRCode)
from .db.session import migrate, session_scope
from .services import catalogue, imaging, jobs, placements, publishing
from .services.common import unique_slug
from .services.storage import storage
from .settings import ROOT, get_settings

VIDEO = ROOT / "data" / "synthetic" / "synthetic_tos.mp4"
CREDIT = "Tears of Steel, (CC BY 3.0) Blender Foundation, mango.blender.org. Scenes re-ordered for this demo."
PEOPLE = {"admin": ("admin", "Demo Administrator"), "verifier": ("verifier", "Demo Verifier"), "producer": ("viewer", "Demo Producer"),
          "stylist": ("viewer", "Demo Stylist"), "brand": ("viewer", "Demo Brand Partner"), "viewer": ("viewer", "Demo Viewer")}
NAMES = {"jacket": "Field jacket", "suit": "Tailored jacket", "shirt": "Everyday shirt", "tshirt": "Crew T-shirt", "trousers": "Straight trousers", "sunglasses": "City sunglasses",
         "eyeglasses": "Round frames", "dress": "Evening dress", "hat": "Canvas hat", "shoes": "Leather shoes", "sneakers": "Low sneakers", "handbag": "Day bag"}


def load() -> None:
    if not VIDEO.exists():
        raise SystemExit(f"{VIDEO} is missing. Build it first: python scripts/make_synthetic.py")
    migrate()
    acc_file = get_settings().var_dir / "demo_accounts.json"
    with session_scope() as db:
        if db.scalar(select(Show.id).where(Show.slug == "tears-of-steel-demo")):
            raise SystemExit(f"The demo is already loaded. Accounts: {acc_file}")
        accounts, users = {}, {}
        for k, (role, name) in PEOPLE.items():
            pw = secrets.token_urlsafe(10)
            users[k] = User(email=f"{k}@sceneseen.test", name=name, role=role, password_hash=hash_password(pw))
            db.add(users[k])
            accounts[f"{k}@sceneseen.test"] = pw
        prod = Organization(kind="production", name="Demo Productions", slug=unique_slug(db, Organization, "Demo Productions"), status="approved")
        borg = Organization(kind="brand", name="Demo Atelier", slug=unique_slug(db, Organization, "Demo Atelier"), status="approved")
        db.add_all([prod, borg])
        db.flush()
        db.add_all([Membership(user_id=users["producer"].id, org_id=prod.id, role="owner"), Membership(user_id=users["stylist"].id, org_id=prod.id, role="stylist"),
                    Membership(user_id=users["brand"].id, org_id=borg.id, role="owner")])
        brand = Brand(org_id=borg.id, name="Demo Atelier", slug=unique_slug(db, Brand, "Demo Atelier"), website="https://example.com",
                      description="A fictional brand for the SceneSeen demonstration.")
        show = Show(org_id=prod.id, title="Tears of Steel (demo)", title_ar="دموع الفولاذ (عرض تجريبي)", slug="tears-of-steel-demo", kind="movie", year=2012, credit=CREDIT, featured=True,
                    synopsis="A demonstration episode built from the open movie Tears of Steel.")
        db.add_all([brand, show])
        db.flush()
        se = Season(show_id=show.id, number=1)
        db.add(se)
        db.flush()
        ep = Episode(season_id=se.id, number=1, title="Demonstration", video_key=storage().put_file("private/video/demo_tos.mp4", VIDEO))
        db.add(ep)
        db.flush()
        for s in ("analyse", "retain", "publish"):
            db.add(RightsGrant(episode_id=ep.id, scope=s, grantor="Blender Foundation", reference="CC BY 3.0, https://mango.blender.org/sharing/", created_by=users["producer"].id))
        extra = ROOT / "data" / "catalogues" / "in_your_shoe"
        if os.environ.get("DEMO_LOCAL_CATALOGUE") == "1" and (extra / "catalogue.jsonl").exists():     # scraped, development only: never part of the public demo
            o2 = Organization(kind="brand", name="Local catalogue (development)", slug=unique_slug(db, Organization, "Local catalogue"), status="approved")
            db.add(o2)
            db.flush()
            b2 = Brand(org_id=o2.id, name="IN YOUR SHOE", slug=unique_slug(db, Brand, "in your shoe"), website="https://inyourshoe.com",
                       description="Locally scraped catalogue for development only. Not a SceneSeen partner.")
            db.add(b2)
            db.flush()
            rows, errors = catalogue.parse_jsonl((extra / "catalogue.jsonl").read_bytes())
            imp = CatalogueImport(brand_id=b2.id, format="jsonl", filename="in_your_shoe", errors=errors)
            db.add(imp)
            db.flush()
            imp.created_count, imp.updated_count = catalogue.upsert(db, b2.id, rows, imp, extra, max_images=2)
            jobs.enqueue(db, "embed_brand", brand_id=b2.id)
            print("local catalogue:", imp.created_count, "products")
        jobs.enqueue(db, "analyse_episode", episode_id=ep.id, user=users["producer"])
        ep.status = "processing"
        ids = dict(ep=ep.id, brand=brand.id, org=prod.id, show=show.id)
    acc_file.parent.mkdir(parents=True, exist_ok=True)
    acc_file.write_text(json.dumps(accounts, indent=1))
    acc_file.chmod(0o600)
    print("analysing the demo video and preparing the catalogue (several minutes the first time) ...")
    while jobs.run_one("demo"):
        pass
    _brand_products(ids)
    with session_scope() as db:
        jobs.enqueue(db, "embed_brand", brand_id=ids["brand"])
        jobs.enqueue(db, "similar_episode", episode_id=ids["ep"])
    while jobs.run_one("demo"):
        pass
    _verify_and_publish(ids)
    print("demo ready. Accounts and passwords:", acc_file)


def _brand_products(ids: dict) -> None:
    """One product per clearly detected clothing/accessory object: its photo is the film's own crop."""
    with session_scope() as db:
        inst = db.scalars(select(ObjectInstance).where(ObjectInstance.episode_id == ids["ep"], ObjectInstance.category.in_(("fashion", "accessories")))
                          .options(selectinload(ObjectInstance.occurrences)).order_by(ObjectInstance.relevance.desc()))
        n = 0
        for i in inst:
            best = max((o for o in i.occurrences if o.crop_key), key=lambda o: o.detection_score or 0, default=None)
            if best is None or (best.detection_score or 0) < .45 or n >= 8:
                continue
            if (best.box[2] - best.box[0]) * (best.box[3] - best.box[1]) < .05:      # too small to serve as a product photo
                continue
            title = f"{(i.color or '').capitalize()} {NAMES.get(i.type_id, i.type_id.replace('_', ' '))}".strip()
            info = catalogue.describe(title, i.type_id.replace("_", " "), [i.color] if i.color else [])
            p = Product(brand_id=ids["brand"], source_id=f"demo-{i.id}", title=f"{title} No. {n + 1}", category=i.type_id, product_type=info.product_type, umbrella=info.umbrella,
                        colors=[i.color] if i.color else [], price=900 + 150 * n, url=f"https://example.com/products/demo-{n + 1}",
                        description="Fictional demonstration product. Photo: Tears of Steel (CC BY 3.0) Blender Foundation.")
            db.add(p)
            db.flush()
            key, h = imaging.store_public(Image.open(io.BytesIO(storage().get(best.crop_key))).convert("RGB"), "product")
            db.add(ProductImage(product_id=p.id, storage_key=key, sha256=h))
            n += 1
        print("fictional brand products:", n)


def _verify_and_publish(ids: dict) -> None:
    with session_scope() as db:
        who = {k: db.scalar(select(User).where(User.email == f"{k}@sceneseen.test")) for k in PEOPLE}
        ac = Access(db, who["verifier"])
        prods = db.scalars(select(Product).where(Product.brand_id == ids["brand"])).all()
        done = 0
        for p in prods:
            inst = db.get(ObjectInstance, p.source_id.removeprefix("demo-"))
            pl = placements.submit(db, inst, who["stylist"], ids["org"], product_id=p.id, variant_id=None, brand_id=None, brand_text=None, evidence_kind="stylist",
                                   evidence="Demo item: its identity is set by the demo data, not by a real stylist.", notes="")
            if done < max(1, len(prods) - 1):              # the last one stays pending, to show approval live
                placements.decide(db, pl, "approve", "demo", ac, ids["org"])
                done += 1
        ep = db.get(Episode, ids["ep"])
        show = db.get(Show, ids["show"])
        sc = db.scalar(select(Scene).where(Scene.episode_id == ep.id).order_by(Scene.number))
        poster = next((s.thumb_key for s in db.scalars(select(Scene).where(Scene.episode_id == ep.id)) if s.thumb_key), None)
        if poster:
            show.poster_key, _ = imaging.store_public(imaging.decode(storage().get(poster), 20), "poster", 1400)
        pub = publishing.publish(db, ep, who["producer"])
        for kind, e, s in (("show", None, None), ("episode", ep.id, None), ("scene", ep.id, sc.id)):
            q = QRCode(code=secrets.token_urlsafe(6).replace("-", "a").replace("_", "b"), kind=kind, show_id=show.id, episode_id=e, scene_id=s)
            db.add(q)
            print(f"QR {kind}: {get_settings().web_url}/q/{q.code}")
        print("published version", pub.version, pub.snapshot["counts"])
