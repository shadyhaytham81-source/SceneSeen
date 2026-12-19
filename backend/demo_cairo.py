"""The second demonstration: "The Cairo Hour", the launch film's FICTIONAL series, in HD. Added next to the first demo; nothing is replaced.

Exact products are cut from the same frames (true by construction, fictional brand "Demo Atelier"). A second fictional brand, "Demo Basics", sells
the film's stock product photos: they can only ever appear as Similar."""
from __future__ import annotations

import io
from pathlib import Path

from PIL import Image
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from sceneseen.commercial import taxonomy

from .auth import Access
from .db.models import Brand, Episode, ObjectInstance, Organization, Product, ProductImage, ReferenceFrame, RightsGrant, Scene, Season, Shot, Show, User
from .db.session import migrate, session_scope
from .errors import ApiError
from .services import catalogue, imaging, instances, jobs, placements, publishing
from .services.common import unique_slug
from .services.storage import storage
from .settings import ROOT

VIDEO = ROOT / "data" / "synthetic" / "cairo_hour_demo.mp4"
CREDIT = "Fictional demonstration series. Footage: Pexels."
LICENCE = "Pexels licence, footage 8508641, 9531113, 9530766, 7877137, 5827869, 7239170, 8431985"
PHOTOS = {"tee_exact": ("Heavyweight cotton tee", "t-shirt", "white"), "tee_sim1": ("Everyday crew tee", "t-shirt", "white"), "tee_sim2": ("Oversized tee", "t-shirt", "blue"), "tee_sim3": ("Relaxed tee", "t-shirt", "white"),
          "jacket": ("Biker jacket", "jacket", "black"), "hoodie": ("Zip hoodie", "hoodie", "grey"), "sneakers": ("Court sneakers", "sneakers", "white"), "sneakers2": ("Runner sneakers", "sneakers", "white"),
          "sunglasses": ("Tinted sunglasses", "sunglasses", "red"), "watch": ("Steel watch", "watch", "black"), "watch2": ("Dress watch", "watch", "silver"), "bags": ("Leather tote", "handbag", "brown"),
          "armchair": ("Lounge armchair", "armchair", "red"), "chair_lamp": ("Reading chair and lamp", "armchair", "grey")}
# What a stylist would correct after the analysis: the same garment split over several tracks, and its name and colour.
# (scene, kind the model proposed) -> (kind, product title, colour). The footage is fixed, so the list is too; anything else the model found is left as it is.
STYLED = {(1, "tshirt"): ("tshirt", "Heavyweight white tee", "white"), (1, "shirt"): ("tshirt", "Heavyweight white tee", "white"), (2, "jacket"): ("jacket", "Leather biker jacket", "black"),
          (3, "sunglasses"): ("sunglasses", "Red-lens sunglasses", "red"), (3, "jewelry"): ("jewelry", "Gold bead necklace", "yellow"), (4, "sofa"): ("sofa", "Low grey sofa", "grey"),
          (6, "sneakers"): ("sneakers", "Grey runner sneakers", "grey")}


def load(assets: str = "~/Developer/sceneseen-launch-video/assets") -> None:
    if not VIDEO.exists():
        raise SystemExit("Build the video first: python scripts/make_cairo_demo.py")
    migrate()
    photos = Path(assets).expanduser() / "photos"
    with session_scope() as db:
        who = {k: db.scalar(select(User).where(User.email == f"{k}@sceneseen.test")) for k in ("producer", "stylist", "verifier")}
        prod = db.scalar(select(Organization).where(Organization.slug == "demo-productions"))
        brand = db.scalar(select(Brand).where(Brand.slug == "demo-atelier"))
        if not all(who.values()) or not prod or not brand:
            raise SystemExit("Load the first demonstration before this one: python -m backend demo")
        if db.scalar(select(Show.id).where(Show.slug == "the-cairo-hour")):
            raise SystemExit("The Cairo Hour is already loaded.")
        org = Organization(kind="brand", name="Demo Basics", slug=unique_slug(db, Organization, "Demo Basics"), status="approved")
        db.add(org)
        db.flush()
        basics = Brand(org_id=org.id, name="Demo Basics", slug=unique_slug(db, Brand, "Demo Basics"), website="https://example.com", description="A fictional brand. Photos: Pexels.")
        db.add(basics)
        db.flush()
        for n, (k, (title, cat, col)) in enumerate(PHOTOS.items()):
            f = photos / f"{k}.jpg"
            if not f.exists():
                continue
            info = catalogue.describe(f"{col} {title}", cat, [col])
            p = Product(brand_id=basics.id, source_id=f"basics-{k}", title=title, category=cat, product_type=info.product_type, umbrella=info.umbrella, colors=list(info.colors), price=390 + 130 * n,
                        url=f"https://example.com/basics/{k}", description="Fictional demonstration product. Photo: Pexels.")
            db.add(p)
            db.flush()
            key, h = imaging.store_public(imaging.decode(f.read_bytes(), 20), "product")
            db.add(ProductImage(product_id=p.id, storage_key=key, sha256=h))
        for s in db.scalars(select(Show)):
            s.featured = False
        show = Show(org_id=prod.id, title="The Cairo Hour", title_ar="ساعة القاهرة", slug="the-cairo-hour", kind="series", year=2026, featured=True, credit=CREDIT,
                    synopsis="A fictional series for the SceneSeen demonstration.")
        db.add(show)
        db.flush()
        se = Season(show_id=show.id, number=2)
        db.add(se)
        db.flush()
        ep = Episode(season_id=se.id, number=4, title="Night drive", video_key=storage().put_file("private/video/cairo_hour_demo.mp4", VIDEO), status="processing")
        db.add(ep)
        db.flush()
        for s in ("analyse", "retain", "publish"):
            db.add(RightsGrant(episode_id=ep.id, scope=s, grantor="Pexels licence", reference=LICENCE, created_by=who["producer"].id))
        jobs.enqueue(db, "embed_brand", brand_id=basics.id)
        jobs.enqueue(db, "analyse_episode", episode_id=ep.id, user=who["producer"])
        eid, bid, oid, sid = ep.id, brand.id, prod.id, show.id
    print("analysing the HD episode ...")
    _drain(eid)
    with session_scope() as db:
        stylist = db.scalar(select(User).where(User.email == "stylist@sceneseen.test"))
        for n, i in enumerate(_correct(db, eid, stylist)):
            best = max((o for o in i.occurrences if o.crop_key), key=_photo)
            title = STYLED[(_scene(db, i), i.type_id)][1]
            info = catalogue.describe(title, i.type_id.replace("_", " "), [i.color] if i.color else [])
            p = Product(brand_id=bid, source_id=f"cairo-{i.id}", title=title, category=i.type_id, product_type=info.product_type, umbrella=info.umbrella, colors=[i.color] if i.color else [],
                        price=690 + 240 * n, url=f"https://example.com/products/cairo-{n + 1}", description="Fictional demonstration product, photographed in the film itself.")
            db.add(p)
            db.flush()
            key, h = imaging.store_public(Image.open(io.BytesIO(storage().get(best.crop_key))).convert("RGB"), "product")
            db.add(ProductImage(product_id=p.id, storage_key=key, sha256=h))
        jobs.enqueue(db, "embed_brand", brand_id=bid)
        jobs.enqueue(db, "similar_episode", episode_id=eid)
    _drain(eid)
    _publish(eid, oid, sid)


def _publish(eid: str, oid: str, sid: str) -> None:
    with session_scope() as db:
        who = {k: db.scalar(select(User).where(User.email == f"{k}@sceneseen.test")) for k in ("producer", "stylist", "verifier")}
        ac = Access(db, who["verifier"])
        items = db.scalars(select(Product).where(Product.source_id.like("cairo-%"))).all()
        for p in items:
            pl = placements.submit(db, db.get(ObjectInstance, p.source_id.removeprefix("cairo-")), who["stylist"], oid, product_id=p.id, variant_id=None, brand_id=None, brand_text=None, evidence_kind="stylist",
                                   evidence="Demo item: its identity is set by the demo data, not by a real stylist.", notes="")
            placements.decide(db, pl, "approve", "demo", ac, oid)
        ep = db.get(Episode, eid)
        show = db.get(Show, sid)
        poster = db.scalar(select(Scene.thumb_key).where(Scene.episode_id == eid, Scene.number == 2)) or db.scalar(select(Scene.thumb_key).where(Scene.episode_id == eid))
        hd = db.scalar(select(ReferenceFrame.image_key).join(Shot, Shot.id == ReferenceFrame.shot_id).where(ReferenceFrame.episode_id == eid, Shot.start >= 13).order_by(Shot.start)) or poster
        show.poster_key, _ = imaging.store_public(imaging.decode(storage().get(hd), 20), "poster", 1400)
        pub = publishing.publish(db, ep, who["producer"])
        print("published", pub.snapshot["counts"], "episode", eid)


def _photo(o) -> tuple:
    """The clearest appearance that is big enough to serve as a product photo."""
    return ((o.box[2] - o.box[0]) * (o.box[3] - o.box[1]) >= .012, o.detection_score or 0)


def _scene(db, i) -> int:
    shot = db.get(Shot, min((o for o in i.occurrences), key=lambda o: o.start).shot_id)
    return db.get(Scene, shot.scene_id).number


def _correct(db, eid: str, stylist: User) -> list[ObjectInstance]:
    """The stylist's corrections, through the same service the Studio uses. Returns one object per corrected item."""
    keep: dict[tuple, ObjectInstance] = {}
    found = db.scalars(select(ObjectInstance).where(ObjectInstance.episode_id == eid).options(selectinload(ObjectInstance.occurrences)).order_by(ObjectInstance.relevance.desc())).all()
    for i in found:
        fix = STYLED.get((_scene(db, i), i.type_id)) if any(o.crop_key for o in i.occurrences) else None
        if not fix:
            continue
        before = dict(type_id=i.type_id, label=i.label, color=i.color)
        i.type_id, i.color = fix[0], fix[2]
        i.label = f"{fix[2]} {taxonomy.OBJECTS[fix[0]].label.lower()}".capitalize() if fix[0] not in ("jewelry", "sunglasses") else taxonomy.OBJECTS[fix[0]].label
        instances.log_event(db, i, "edited", stylist, before=before, after=dict(type_id=i.type_id, label=i.label, color=i.color))
        k = (_scene(db, i), fix[0])
        if k in keep:
            try:
                instances.merge(db, keep[k], i, stylist)
            except ApiError as e:
                print("left separate:", k, e)
        else:
            i.review = "confirmed"
            keep[k] = i
    db.flush()
    for i in keep.values():
        db.refresh(i, ["occurrences"])
    return list(keep.values())


def _drain(eid: str) -> None:
    """Work the queue here; a running worker may take jobs too, so wait until this episode's are done."""
    import time

    from .db.models import Job
    while True:
        jobs.run_one("demo-cairo")
        with session_scope() as db:
            left = db.scalars(select(Job.status).where(Job.status.in_(("queued", "running")))).all()
        if not left:
            return
        time.sleep(1)
