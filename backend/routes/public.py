"""Guest-readable discovery. Reads published snapshots only."""
from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import Field
from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session, selectinload

from .. import serializers as S
from ..db.models import (AnalyticsEvent, Brand, ContactMessage, Episode, Organization, Product, ProductImage, Publication, QRCode, Scene, Season, Show)
from ..db.session import get_db
from ..errors import ApiError
from ..services import analytics, publishing
from ..services.common import client_ip, hit, limiter, page
from ..services.safe_fetch import safe_link
from ..services.similar import sellable
from ..services.storage import KEY, storage, verify
from ..settings import get_settings
from .auth import EMAIL, Strict

router = APIRouter(tags=["public"])
media = APIRouter(include_in_schema=False)
Surface = Literal["web", "mobile", "widget", "qr"]
VISIBLE_PRODUCT = select(Product).join(Brand).join(Organization).where(*sellable()).options(selectinload(Product.images), selectinload(Product.brand))


def live_show():
    """Shows with at least one published episode, from an approved production."""
    return select(Show).where(Show.id.in_(select(Season.show_id).join(Episode, Episode.season_id == Season.id).where(publishing.live_filter())))


def live_episode(db: Session, episode_id: str):
    ep = db.get(Episode, episode_id)
    pub = publishing.current(db, ep) if ep else None
    if pub is None:
        raise ApiError(404, "This episode is not available on SceneSeen.")
    se, sh = S.season_of(db, ep)
    return ep, pub, se, sh


@router.get("/home")
def home(db: Session = Depends(get_db)):
    shows = db.scalars(live_show().order_by(desc(Show.featured), desc(Show.created_at)).limit(12)).all()
    hot = dict(db.execute(select(AnalyticsEvent.product_id, func.count()).where(
        AnalyticsEvent.kind.in_(("product_view", "store_click", "save")), AnalyticsEvent.created_at > func.now() - func.make_interval(0, 0, 0, 30),
        AnalyticsEvent.product_id.is_not(None)).group_by(AnalyticsEvent.product_id).order_by(desc(func.count())).limit(24)).all())
    ids = list(hot)
    exact = []
    for ep in db.scalars(select(Episode).where(publishing.live_filter()).order_by(desc(Episode.created_at)).limit(6)):
        pub = publishing.current(db, ep)
        if pub:
            ok = publishing.live_exact(db, pub.snapshot)
            exact += [o["exact"]["product_id"] for s in pub.snapshot["scenes"] for o in s["objects"]
                      if o["exact"] and o["exact"]["product_id"] and o["exact"]["placement_id"] in ok]
    prods = S.products_by_id(db, ids + exact)
    as_seen = [S.product(prods[i]) for i in dict.fromkeys(exact) if i in prods][:12]
    trending = [S.product(prods[i]) for i in ids if i in prods][:12]
    newest = [] if len(trending) >= 4 else [S.product(p) for p in db.scalars(VISIBLE_PRODUCT.where(
        select(ProductImage.id).where(ProductImage.product_id == Product.id, ProductImage.storage_key.is_not(None)).exists())
        .order_by(desc(Product.created_at)).limit(12))]
    return {"demo": get_settings().demo, "shows": [S.show(s) for s in shows], "as_seen": as_seen, "trending": trending, "new_products": newest}


@router.get("/shows")
def shows(q: str = Query("", max_length=80), kind: str | None = None, limit: int = Query(24, ge=1, le=60), offset: int = Query(0, ge=0),
          db: Session = Depends(get_db)):
    st = live_show().order_by(desc(Show.featured), Show.title)
    if q:
        st = st.where(or_(Show.title.icontains(q, autoescape=True), Show.title_ar.icontains(q, autoescape=True)))
    if kind:
        st = st.where(Show.kind == kind)
    rows, total = page(db, st, limit, offset)
    return {"items": [S.show(s) for s in rows], "total": total}


@router.get("/shows/{slug}")
def show(slug: str, db: Session = Depends(get_db)):
    sh = db.scalar(live_show().where(Show.slug == slug))
    if sh is None:
        raise ApiError(404, "This show is not available on SceneSeen.")
    seasons = []
    for se in db.scalars(select(Season).where(Season.show_id == sh.id).order_by(Season.number)):
        eps = []
        for e in db.scalars(select(Episode).where(Episode.season_id == se.id, publishing.live_filter()).order_by(Episode.number)):
            pub = publishing.current(db, e)
            if pub:
                thumb = next((s["thumb_key"] for s in pub.snapshot["scenes"] if s["thumb_key"]), None)
                eps.append(S.episode_line(e, se.number) | {"counts": pub.snapshot["counts"], "thumb_url": S.public_url(thumb)})
        if eps:
            seasons.append({"number": se.number, "episodes": eps})
    return S.show(sh) | {"seasons": seasons}


@router.get("/episodes/{episode_id}")
def episode(episode_id: str, surface: Surface = "web", db: Session = Depends(get_db)):
    ep, pub, se, sh = live_episode(db, episode_id)
    analytics.record(db, "episode_view", episode_id=ep.id, surface=surface)
    db.commit()
    return S.episode_line(ep, se.number) | {"show": S.show(sh), "version": pub.version, "scenes": S.snapshot_public(db, pub.snapshot)}


@router.get("/episodes/{episode_id}/qr.svg", include_in_schema=True)
def episode_qr(episode_id: str, db: Session = Depends(get_db)):
    """A code that leads to a PUBLISHED episode's page, for a partner's player. Printed campaigns use the Studio's revocable codes."""
    import io

    import segno
    from fastapi.responses import Response

    live_episode(db, episode_id)
    b = io.BytesIO()
    segno.make(f"{get_settings().web_url}/episodes/{episode_id}", error="m").save(b, kind="svg", scale=8, border=4, xmldecl=False)
    return Response(b.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=120", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})


@router.get("/scan/qr.svg", include_in_schema=True)
def scan_qr():
    """For someone at a computer: opens the scanner on their phone."""
    import io

    import segno
    from fastapi.responses import Response
    b = io.BytesIO()
    segno.make(f"{get_settings().web_url}/scan", error="m").save(b, kind="svg", scale=8, border=4, xmldecl=False)
    return Response(b.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "public, max-age=3600", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})


@router.get("/scenes/{scene_id}")
def scene(scene_id: str, db: Session = Depends(get_db)):
    # the published snapshot decides, not the working copy: editing scenes in the studio never breaks a public page
    eid = db.scalar(select(Episode.id).join(Publication, Publication.id == Episode.current_publication_id).where(
        publishing.live_filter(), Publication.snapshot.contains({"scenes": [{"scene_id": scene_id}]})))
    if eid is None:
        raise ApiError(404, "This scene is not available on SceneSeen.")
    ep, pub, se, sh = live_episode(db, eid)
    found = S.snapshot_public(db, pub.snapshot, scene_id)
    if not found:
        raise ApiError(404, "This scene is not available on SceneSeen.")
    return found[0] | {"episode": S.episode_line(ep, se.number), "show": S.show(sh)}


@router.get("/products")
def products(q: str = Query("", max_length=80), type: str | None = Query(None, max_length=60), umbrella: str | None = Query(None, max_length=60),
             brand: str | None = Query(None, max_length=160), color: str | None = Query(None, max_length=30), min_price: float | None = Query(None, ge=0),
             max_price: float | None = Query(None, ge=0), sort: Literal["new", "price", "-price", "title"] = "new",
             limit: int = Query(24, ge=1, le=60), offset: int = Query(0, ge=0), db: Session = Depends(get_db)):
    st = VISIBLE_PRODUCT
    if q:
        st = st.where(or_(Product.title.icontains(q, autoescape=True), Brand.name.icontains(q, autoescape=True), Product.category.icontains(q, autoescape=True)))
    for cond, val in ((Product.product_type == type, type), (Product.umbrella == umbrella, umbrella), (Brand.slug == brand, brand)):
        if val:
            st = st.where(cond)
    if color:
        st = st.where(Product.colors.any(color))
    if min_price is not None:
        st = st.where(Product.price >= min_price)
    if max_price is not None:
        st = st.where(Product.price <= max_price)
    order = {"new": desc(Product.created_at), "price": Product.price.asc().nulls_last(), "-price": Product.price.desc().nulls_last(), "title": Product.title}[sort]
    by = [order, Product.id]
    if sort == "new":                       # the default browse: a product nobody can see yet does not open the page
        by.insert(0, desc(select(ProductImage.id).where(ProductImage.product_id == Product.id, ProductImage.storage_key.is_not(None)).exists()))
    rows, total = page(db, st.order_by(*by), limit, offset)
    return {"items": [S.product(p) for p in rows], "total": total}


@router.get("/facets")
def facets(db: Session = Depends(get_db)):
    from sceneseen.commercial.product_taxonomy import load_taxonomy
    t = load_taxonomy()
    base = select(Product.umbrella, Product.product_type, func.count()).join(Brand).join(Organization).where(*sellable(), Product.product_type.is_not(None))
    out: dict[str, dict] = {}
    for u, ty, n in db.execute(base.group_by(Product.umbrella, Product.product_type)):
        g = out.setdefault(u, {"id": u, "name": t.umbrellas.get(u, u), "count": 0, "types": []})
        g["count"] += n
        g["types"].append({"id": ty, "name": ty.replace("_", " "), "count": n})
    return {"umbrellas": sorted(out.values(), key=lambda g: -g["count"])}


def _visible_product(db: Session, product_id: str) -> Product:
    p = db.scalar(VISIBLE_PRODUCT.where(Product.id == product_id).options(selectinload(Product.variants)))
    if p is None:
        raise ApiError(404, "This product is not available on SceneSeen.")
    return p


@router.get("/products/{product_id}")
def product(product_id: str, surface: Surface = "web", episode_id: str | None = None, label: Literal["exact", "similar"] | None = None,
            db: Session = Depends(get_db)):
    from ..db.models import ObjectInstance, Placement
    p = _visible_product(db, product_id)
    mine = db.execute(select(Placement.id, ObjectInstance.episode_id).join(ObjectInstance, ObjectInstance.id == Placement.instance_id)
                      .where(Placement.product_id == p.id, Placement.status == "approved")).all()
    shown = publishing.published_placement_ids(db, {e for _, e in mine}) if mine else set()
    seen = [{"episode": S.episode_line(e, se.number), "show": S.show(sh)} for e, se, sh in db.execute(
        select(Episode, Season, Show).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id).where(
            publishing.live_filter(), Episode.id.in_({e for pid, e in mine if pid in shown})).limit(12))]
    more = db.scalars(VISIBLE_PRODUCT.where(Product.id != p.id, Product.product_type == p.product_type, Product.product_type.is_not(None))
                      .order_by(Product.brand_id != p.brand_id, desc(Product.created_at)).limit(8)).all()
    ep, label = _truthful(db, p, episode_id, label)
    analytics.record(db, "product_view", product=p, episode_id=ep, label=label, surface=surface)
    db.commit()
    return S.product(p, True) | {"verified_in": seen, "more": [S.product(m) for m in more], "store_path": f"/r/{p.id}"}


def _truthful(db: Session, p: Product, episode_id: str | None, label: str | None) -> tuple[str | None, str | None]:
    """The client says which label it showed; "exact" is believed only where the published episode really says so."""
    ep = _episode_or_none(db, episode_id)
    if label == "exact":
        pub = publishing.current(db, db.get(Episode, ep)) if ep else None
        ok = publishing.live_exact(db, pub.snapshot) if pub else set()
        if not pub or not any(o["exact"] and o["exact"]["product_id"] == p.id and o["exact"]["placement_id"] in ok for s in pub.snapshot["scenes"] for o in s["objects"]):
            label = None
    return ep, label


def _episode_or_none(db: Session, episode_id: str | None) -> str | None:
    if not episode_id:
        return None
    try:
        return live_episode(db, episode_id)[0].id
    except Exception:
        db.rollback()
        return None


DEMO_HOSTS = {"example.com"}
SIMILAR_MIN = 0.55   # AI "similar style" on a brand page: close matches only (evaluation round 3: most matches below this were judged poor)


def _demo_brand(b: Brand) -> bool:
    """The demo loaders give their fictional brands example.com, a domain reserved for documentation (RFC 2606): no real brand can own it."""
    from urllib.parse import urlparse
    return (urlparse(b.website or "").hostname or "").removeprefix("www.") in DEMO_HOSTS


def _public_brands(demo: bool):
    """Outside demo mode the fictional demonstration brands are not listed."""
    st = select(Brand).join(Organization).where(Brand.visible.is_(True), Organization.status == "approved")
    return st if demo else st.where(or_(Brand.website.is_(None), ~Brand.website.regexp_match(r"^https?://(www\.)?example\.com(/|$)", "i")))


def _status(b: Brand) -> str:
    """Only what the data proves: a partner is one an admin verified (with a note); every other brand is a listed catalogue."""
    return "demo" if _demo_brand(b) else "partner" if b.partner_verified else "catalogue"


def _brand_facts(db: Session, b: Brand) -> dict:
    from sceneseen.commercial.product_taxonomy import load_taxonomy
    mine = VISIBLE_PRODUCT.where(Product.brand_id == b.id)
    n = db.scalar(select(func.count()).select_from(mine.subquery()))
    photos = [S.product(p)["image_url"] for p in db.scalars(mine.where(select(ProductImage.id).where(
        ProductImage.product_id == Product.id, ProductImage.storage_key.is_not(None)).exists()).order_by(desc(Product.created_at), Product.id).limit(4))]
    um = load_taxonomy().umbrellas
    focus = [um.get(u, u) for u, _ in db.execute(select(Product.umbrella, func.count()).join(Brand).join(Organization).where(
        *sellable(), Product.brand_id == b.id, Product.umbrella.is_not(None)).group_by(Product.umbrella).order_by(desc(func.count())).limit(2))]
    st = analytics.screen_time(db, b.id)
    return {"status": _status(b), "product_count": n, "photos": photos, "focus": focus,
            "on_screen": {"products": len({r["product_id"] for r in st if r["product_id"]}), "episodes": len({r["episode_id"] for r in st}),
                          "seconds": round(sum(r["seconds"] for r in analytics.screen_time(db, b.id, by_episode=True)) if st else 0, 1)}}


@router.get("/brands")
def brands(q: str = Query("", max_length=80), limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0), db: Session = Depends(get_db),
           seen: bool = False):
    """Directory: each brand with its proven status, a few catalogue photos and its verified on-screen appearances. seen=true keeps brands that have some."""
    st = _public_brands(get_settings().demo).order_by(Brand.name, Brand.id)
    if q:
        st = st.where(Brand.name.icontains(q, autoescape=True))
    if seen:
        rows = [b for b in db.scalars(st) if analytics.screen_time(db, b.id)]
        total, rows = len(rows), rows[offset:offset + limit]
    else:
        rows, total = page(db, st, limit, offset)
    return {"items": [S.brand(b) | _brand_facts(db, b) for b in rows], "total": total}


def _appearances(db: Session, b: Brand) -> tuple[list[dict], list[dict]]:
    """From published episodes only. Exact: a person verified this brand's product in the scene. Similar: an unidentified object whose closest
    live catalogue match from this brand scores SIMILAR_MIN or more. The two are never mixed."""
    secs = {(r["product_id"], r["episode_id"]): r["seconds"] for r in analytics.screen_time(db, b.id)}
    exact: dict[tuple, dict] = {}
    similar: dict[str, dict] = {}
    recent = select(Episode.id).where(publishing.live_filter()).order_by(desc(Episode.created_at), Episode.id).limit(40)
    credited = {eid for pid, eid in secs if pid}
    eligible = select(Episode).where(publishing.live_filter(), or_(Episode.id.in_(recent), Episode.id.in_(credited)))
    for ep in db.scalars(eligible.order_by(desc(Episode.created_at), Episode.id)):
        pub = publishing.current(db, ep)
        if pub is None:
            continue
        se, sh = S.season_of(db, ep)
        line = {"episode": S.episode_line(ep, se.number), "show": S.show(sh)}
        for s in S.snapshot_public(db, pub.snapshot):
            for o in s["objects"]:
                spot = o["spots"][0] if o["spots"] else None
                base = {"scene": {"id": s["id"], "number": s["number"], "title": s["title"]}, "frame_url": spot["frame_url"] if spot else s["thumb_url"],
                        "box": spot["box"] if spot else None, "time": spot["time"] if spot else o["first_seen"], "object": o["label"], **line}
                ex = o["exact"]
                if ex and ex["brand_id"] == b.id:
                    exact.setdefault((ex["product"]["id"], ep.id), base | {"product": ex["product"], "seconds": secs.get((ex["product"]["id"], ep.id))})
                elif not ex:
                    m = next((m for m in o["similar"] if m["product"]["brand"]["id"] == b.id), None)
                    if m and m["similarity"] >= SIMILAR_MIN and m["similarity"] > similar.get(m["product"]["id"], {}).get("similarity", 0):
                        similar[m["product"]["id"]] = base | {"product": m["product"], "similarity": round(m["similarity"], 3)}
    return (sorted(exact.values(), key=lambda a: -(a["seconds"] or 0)), sorted(similar.values(), key=lambda a: -a["similarity"])[:8])


@router.get("/brands/{slug}")
def brand(slug: str, db: Session = Depends(get_db)):
    b = db.scalar(_public_brands(get_settings().demo).where(Brand.slug == slug))
    if b is None:
        raise ApiError(404, "This brand is not on SceneSeen.")
    shows_ = {}
    for r in analytics.screen_time(db, b.id):
        shows_.setdefault(r["show"], []).append({"season": r["season"], "episode": r["episode"], "episode_id": r["episode_id"]})
    exact, similar = _appearances(db, b)
    return S.brand(b) | _brand_facts(db, b) | {"appears_in": [{"show": k, "episodes": v} for k, v in shows_.items()],
                                               "appearances": exact, "similar_on_screen": similar}


@router.get("/search")
def search(q: str = Query(min_length=1, max_length=80), db: Session = Depends(get_db)):
    p = products(q, None, None, None, None, None, None, "new", 12, 0, db)
    eps = [S.episode_line(e, se.number) | {"show": S.show(sh)} for e, se, sh in db.execute(
        select(Episode, Season, Show).join(Season, Season.id == Episode.season_id).join(Show, Show.id == Season.show_id).where(
            publishing.live_filter(), or_(Episode.title.icontains(q, autoescape=True), Show.title.icontains(q, autoescape=True), Show.title_ar.icontains(q, autoescape=True)))
        .order_by(Show.title, Season.number, Episode.number).limit(8))]
    return {"episodes": eps, "shows": shows(q, None, 8, 0, db)["items"], "products": p["items"], "product_total": p["total"], "brands": brands(q, 8, 0, db)["items"]}


class Impressions(Strict):
    product_ids: list[str] = Field(max_length=60)
    episode_id: str | None = None
    scene_id: str | None = None
    label: Literal["exact", "similar"] | None = None
    surface: Surface = "web"


@router.post("/events/impressions", status_code=204, dependencies=[Depends(limiter("imp", 120, 60))])
def impressions(body: Impressions, db: Session = Depends(get_db)):
    ep = _episode_or_none(db, body.episode_id)
    sc = None
    if ep and body.scene_id:
        row = db.get(Scene, body.scene_id)
        sc = row.id if row and row.episode_id == ep else None
    for p in S.products_by_id(db, body.product_ids).values():
        analytics.record(db, "impression", product=p, episode_id=ep, scene_id=sc, label=_truthful(db, p, ep, body.label)[1], surface=body.surface)
    db.commit()


class Contact(Strict):
    topic: Literal["viewer", "brand", "production", "press", "privacy"]
    name: str = Field(min_length=1, max_length=120)
    email: str = Field(pattern=EMAIL, max_length=254)
    message: str = Field(min_length=5, max_length=4000)


@router.post("/contact", status_code=201, dependencies=[Depends(limiter("contact", 5, 3600))])
def contact(body: Contact, db: Session = Depends(get_db)):
    db.add(ContactMessage(**body.model_dump()))
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- QR and store links

def resolve_qr(db: Session, code: str) -> tuple[QRCode, dict]:
    q = db.scalar(select(QRCode).where(QRCode.code == code))
    if q is None or not q.active:
        raise ApiError(404, "This code is not active.", "qr_inactive")
    try:
        t = None
        if q.scene_id:
            try:
                s = scene(q.scene_id, db)
                t = {"kind": "scene", "scene_id": q.scene_id, "episode_id": s["episode"]["id"], "path": f"/scenes/{q.scene_id}"}
            except ApiError:
                pass                              # the scene was re-cut: the episode is still right
        if t is not None:
            pass
        elif q.episode_id:
            live_episode(db, q.episode_id)
            t = {"kind": "episode", "episode_id": q.episode_id, "path": f"/episodes/{q.episode_id}"}
        else:
            sh = db.scalar(live_show().where(Show.id == q.show_id))
            if sh is None:
                raise ApiError(404, "")
            t = {"kind": "show", "show_slug": sh.slug, "path": f"/shows/{sh.slug}"}
    except ApiError as e:
        raise ApiError(404, "The content behind this code is not available right now.", "qr_unpublished") from e
    return q, t | {"code": q.code, "campaign": q.campaign}


@router.get("/qr/{code}")
def qr(code: str, db: Session = Depends(get_db)):
    """Resolve only. The page that was opened by a scan reports it with POST, so link previews and bots do not count."""
    return resolve_qr(db, code)[1]


@router.post("/qr/{code}/scan", status_code=204, dependencies=[Depends(limiter("qr", 60, 60))])
def qr_scan(code: str, db: Session = Depends(get_db)):
    q, t = resolve_qr(db, code)
    analytics.record(db, "qr_scan", qr_id=q.id, episode_id=t.get("episode_id"), scene_id=t.get("scene_id"), surface="qr")
    db.commit()


@media.get("/r/{product_id}")
def store_redirect(product_id: str, request: Request, e: str | None = None, l: Literal["exact", "similar"] | None = None, s: Surface = "web",
                   sid: str | None = Query(None, pattern=r"^[A-Za-z0-9_\-]{8,64}$"), scan: str | None = None, rec: str | None = Query(None, max_length=64),
                   o: str | None = None, rank: int | None = Query(None, ge=1, le=100), camp: str | None = Query(None, pattern=r"^[A-Za-z0-9_\-]{1,40}$"),
                   db: Session = Depends(get_db)):
    """Record the attributed click, then leave for the shop. The destination is ONLY the link stored on a published product (never a parameter),
    http(s) only. Only utm_source=sceneseen, utm_medium=<surface> and an optional utm_campaign (letters, digits, - _) are added. A click is a click, not a
    purchase. If recording fails the shopper is redirected anyway."""
    from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
    from ..services.events import _uuid
    p = _visible_product(db, product_id)
    link = safe_link(p.url)
    if not link:
        raise ApiError(404, "This product has no shop link.")
    if request.method == "GET" and "bot" not in request.headers.get("user-agent", "").lower():
        try:
            hit(f"click:{client_ip(request)}", 40, 60)      # over the limit the viewer still reaches the shop; it is just not counted
            ep, l = _truthful(db, p, e, l)
            analytics.record(db, "store_click", product=p, episode_id=ep, label=l, surface=s, session_id=sid, scan_id=_uuid(scan), object_id=_uuid(o),
                             recommendation_id=rec, rank=rank)
            db.commit()
        except Exception:                                    # analytics must never block the shopper
            db.rollback()
    u = urlsplit(link)
    q = dict(parse_qsl(u.query, keep_blank_values=True)) | {"utm_source": "sceneseen", "utm_medium": s} | ({"utm_campaign": camp} if camp else {})
    return RedirectResponse(urlunsplit(u._replace(query=urlencode(q))), 302, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


@media.get("/media/{path:path}")
def public_media(path: str, db: Session = Depends(get_db)):
    key, age = path, "public, max-age=31536000, immutable"
    if not key.startswith("media/") or not KEY.match(key):
        raise ApiError(404, "No such file.")
    if key.startswith("media/frame/"):                     # film frames close together with the episode's rights
        if not publishing.is_live(db, key.split("/")[2]):
            raise ApiError(404, "No such file.")
        age = "public, max-age=120"
    return FileResponse(storage().local(key), media_type="image/jpeg", headers={"Cache-Control": age,
                                                                                "X-Content-Type-Options": "nosniff"})


@router.get("/files/{path:path}", include_in_schema=False)
def private_file(path: str, e: int, s: str):
    if not path.startswith("private/") or not KEY.match(path) or not verify(path, e, s):
        raise ApiError(403, "This link has expired.")
    mt = "video/mp4" if path.endswith(".mp4") else "image/jpeg"
    return FileResponse(storage().local(path), media_type=mt, headers={"Cache-Control": "private, max-age=600", "X-Content-Type-Options": "nosniff"})
