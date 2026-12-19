"""Regression tests for the independent review (2026-12-01). Each test is one finding."""
import dataclasses
from datetime import timedelta

import pytest
from sqlalchemy import func, select

from backend.db import models as M
from backend.db.models import utcnow
from backend.services import catalogue as C
from backend.services import common, jobs, safe_fetch
from backend.settings import get_settings
from .test_identification import exact, s  # noqa: F401  (fixture)


@pytest.fixture
def approved(s):                                                     # noqa: F811
    p = s.submit().json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    s.publish()
    assert len(exact(s.public())) == 1
    s.pid = p["id"]
    s.status = lambda: (s.db.expire_all(), s.db.get(M.Placement, s.pid).status)[1]
    return s


def test_merging_into_an_approved_object_needs_a_new_decision(approved):
    s = approved
    other = s.obj(s.ep, s.shots(s.ep)[2:3])
    assert s.call(s.stylist, "POST", f"/studio/episodes/{s.ep.id}/objects/{s.o.id}/merge", {"other_id": other.id}).status_code == 200
    assert s.status() == "disputed" and exact(s.public()) == []
    s.publish()
    assert exact(s.public()) == []
    s.call(s.verifier, "POST", f"/studio/placements/{s.pid}/approve", {})
    s.publish()
    assert len(exact(s.public())) == 2                               # both scenes, now that a verifier agreed


def test_changing_the_kind_of_an_approved_object_needs_a_new_decision(approved):
    s = approved
    s.call(s.stylist, "PATCH", f"/studio/episodes/{s.ep.id}/objects/{s.o.id}", {"type_id": "hat"})
    assert s.status() == "disputed"


def test_a_brand_cannot_swap_a_verified_product(approved):
    s = approved
    u = f"/brand/{s.br.id}/products/{s.prod.id}"
    same = {"title": s.prod.title, "category": "shirt", "url": s.prod.url}
    assert s.call(s.partner, "PUT", u, same | {"price": 5, "description": "new text", "available": False}).status_code == 200
    assert s.status() == "approved"                                  # price and stock may change
    s.call(s.partner, "PUT", u, same | {"title": "Totally different gold watch"})
    assert s.status() == "disputed" and exact(s.public()) == []


def test_a_re_import_cannot_swap_it_either(approved):
    s = approved
    row = dict(source_id=s.prod.source_id, title="Something else", description="", category="shirt", sku=None, url="https://shop.example/other", price=1, compare_at_price=None,
               images=[], variants=[], color_options=[], available=True)
    C.upsert(s.db, s.br.id, [row])
    s.db.commit()
    assert s.status() == "disputed"


def test_a_split_off_appearance_stops_being_exact_at_once(approved):
    s = approved
    o2 = s.obj(s.ep, s.shots(s.ep)[:3])
    p = s.submit(o=o2).json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    s.publish()
    second = lambda: [o for o in s.public()["scenes"][1]["objects"] if o["exact"]]
    assert len(second()) == 1
    occ = [o for o in s.call(s.stylist, "GET", f"/studio/episodes/{s.ep.id}/objects/{o2.id}").json()["occurrences"] if o["start"] >= 20]
    s.call(s.stylist, "POST", f"/studio/episodes/{s.ep.id}/objects/{o2.id}/split", {"occurrence_ids": [x["id"] for x in occ]})
    assert second() == []


def test_scene_edits_keep_printed_codes_and_public_pages(approved):
    s = approved
    sc = s.scenes(s.ep)[1]
    sid = sc.id
    show = s.db.scalar(select(M.Show.id))
    q = s.call(s.producer, "POST", f"/studio/shows/{show}/qr", {"kind": "scene", "episode_id": s.ep.id, "scene_id": sid}).json()
    assert s.call(s.producer, "PUT", f"/studio/episodes/{s.ep.id}/boundaries", {"boundaries": [10]}).status_code == 200
    assert s.c.get(f"/api/v1/scenes/{sid}").status_code == 200        # the published snapshot still has it
    s.publish()
    r = s.c.get(f"/api/v1/qr/{q['code']}")
    assert r.status_code == 200 and r.json()["path"] in (f"/episodes/{s.ep.id}", f"/scenes/{sid}")
    assert s.c.post(f"/api/v1/qr/{q['code']}/scan").status_code == 204


def test_lapsed_rights_and_suspension_hide_everything(approved):
    s = approved
    seen = lambda: (len(s.c.get("/api/v1/shows").json()["items"]), len(s.c.get(f"/api/v1/products/{s.prod.id}").json()["verified_in"]),
                    len(s.c.get("/api/v1/brands/nile").json()["appears_in"]), len(s.c.get("/api/v1/home").json()["as_seen"]))
    assert seen() == (1, 1, 1, 1)
    g = s.db.scalar(select(M.RightsGrant).where(M.RightsGrant.scope == "publish"))
    g.valid_until = utcnow() - timedelta(seconds=1)
    s.db.commit()
    assert seen() == (0, 0, 0, 0)
    g.valid_until = None
    s.prod_org.status = "suspended"
    s.db.commit()
    assert seen() == (0, 0, 0, 0)


def test_approved_but_unpublished_work_stays_private(s):              # noqa: F811
    s.publish()
    p = s.submit().json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    assert s.c.get(f"/api/v1/products/{s.prod.id}").json()["verified_in"] == []
    assert s.call(s.partner, "GET", f"/brand/{s.br.id}/placements").json()["items"] == []
    assert s.call(s.partner, "GET", f"/brand/{s.br.id}/report").json()["observed_screen_time"] == []
    assert s.call(s.partner, "POST", f"/studio/placements/{p['id']}/dispute", {"note": "x"}).status_code == 404


def test_rollback_obeys_the_release_date(approved):
    s = approved
    s.call(s.producer, "POST", f"/studio/episodes/{s.ep.id}/unpublish")
    ep = s.db.get(M.Episode, s.ep.id)
    ep.release_at = utcnow() + timedelta(days=1)
    s.db.commit()
    assert s.call(s.producer, "POST", f"/studio/episodes/{s.ep.id}/rollback", {"version": 1}).status_code == 409


def test_a_brand_dispute_reveals_nothing_about_the_production(approved):
    r = approved.call(approved.partner, "POST", f"/studio/placements/{approved.pid}/dispute", {"note": "not ours"})
    assert r.status_code == 200 and set(r.json()) == {"id", "status"}


def test_published_frames_close_with_the_episode(approved, jpg):
    import io
    from PIL import Image
    from backend.services import publishing
    from backend.services.storage import storage
    s = approved
    storage().put("private/frame/zz/t.jpg", jpg)
    key = publishing._thumb(s.db.get(M.Episode, s.ep.id), "private/frame/zz/t.jpg")
    Image.open(io.BytesIO(s.c.get("/media/" + key).content))
    assert "immutable" not in s.c.get("/media/" + key).headers["cache-control"]
    s.call(s.producer, "POST", f"/studio/episodes/{s.ep.id}/unpublish")
    assert s.c.get("/media/" + key).status_code == 404


def test_saving_a_product_keeps_the_verified_variant(s):              # noqa: F811
    u = f"/brand/{s.br.id}/products/{s.prod.id}"
    body = {"title": s.prod.title, "category": "shirt", "url": s.prod.url, "variants": [{"name": "Red / M", "sku": "A"}, {"name": "Blue / M", "sku": "B"}]}
    v = s.call(s.partner, "PUT", u, body).json()["variants"]
    p = s.submit(variant_id=v[0]["id"]).json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    s.call(s.partner, "PUT", u, body | {"variants": [{"name": "Red / Medium", "sku": "A"}], "price": 3})
    s.db.expire_all()
    assert s.db.get(M.Placement, p["id"]).variant_id == v[0]["id"]


@pytest.mark.parametrize("url", ["http://[", "http://" + "a" * 70 + ".com/x.jpg", "http://exa mple.com/", "http://a.co:99999/x"])
def test_malformed_image_links_never_stop_the_catalogue(s, fake_ai, url):  # noqa: F811
    with pytest.raises(safe_fetch.FetchError):
        safe_fetch.fetch_image(url)
    s.db.add(M.ProductImage(product_id=s.prod.id, source_url=url))
    s.db.commit()
    assert C.embed_brand(s.db, s.br.id)["failed"] == 1


def test_a_slow_drip_download_is_cut_off(monkeypatch):
    import http.server
    import threading
    import time

    class R(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            try:
                for _ in range(50):
                    self.wfile.write(b"x")
                    time.sleep(.1)
            except OSError:
                pass

        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), R)
    threading.Thread(target=srv.handle_request, daemon=True).start()
    monkeypatch.setattr(safe_fetch, "public_ip", lambda h, p: "127.0.0.1")
    monkeypatch.setattr(safe_fetch, "TOTAL_SECONDS", .5)
    t = time.monotonic()
    with pytest.raises(safe_fetch.FetchError, match="too long"):
        safe_fetch.fetch_image(f"http://images.test:{srv.server_port}/a.jpg")
    assert time.monotonic() - t < 3


def test_work_added_while_a_job_runs_is_not_lost(studio):
    from backend.db.session import session_scope
    with session_scope() as db:
        a = jobs.enqueue(db, "similar_episode", episode_id=studio.ep.id).id
    assert jobs.claim("w").id == a
    with session_scope() as db:
        b = jobs.enqueue(db, "similar_episode", episode_id=studio.ep.id).id
        assert b != a and jobs.enqueue(db, "similar_episode", episode_id=studio.ep.id).id == b
    assert jobs.claim("w2") is None                                  # never two at once on one episode


def test_an_unrecognised_scan_is_not_counted_for_the_chosen_episode(approved, fake_ai, jpg):
    s = approved
    s.c.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}, data={"episode_id": s.ep.id})
    assert s.db.scalar(select(M.AnalyticsEvent.episode_id).where(M.AnalyticsEvent.kind == "scan")) is None


def test_click_flood_still_reaches_the_shop_but_is_not_counted(studio, client, monkeypatch):
    monkeypatch.setattr(common, "get_settings", lambda: dataclasses.replace(get_settings(), rate_limit=True))
    common._hits.clear()
    codes = {client.get(f"/r/{studio.prod.id}", follow_redirects=False).status_code for _ in range(60)}
    common._hits.clear()
    assert codes == {302}
    assert studio.db.scalar(select(func.count()).select_from(M.AnalyticsEvent)) == 40


def test_similar_products_need_the_analyse_right(studio, client):
    w = studio
    e = w.episode(w.prod_org, "Norights", rights=("publish",))
    assert client.post(f"/api/v1/studio/episodes/{e.id}/similar", headers=w.headers(w.producer)).status_code == 409


def test_sole_owner_cannot_vanish_and_contact_is_erased(studio, client):
    w = studio
    assert client.delete("/api/v1/me", headers=w.headers(w.partner)).status_code == 409
    w.join(w.outsider, w.brand_org, "owner")
    w.brand_org.contact_email = w.partner.email
    w.db.commit()
    assert client.delete("/api/v1/me", headers=w.headers(w.partner)).status_code == 204
    w.db.expire_all()
    assert w.db.get(M.Organization, w.brand_org.id).contact_email is None


def test_one_client_cannot_use_up_everybodys_refresh_allowance(client, monkeypatch):
    s0 = client.post("/api/v1/auth/register", json={"email": "a@b.co", "password": "long enough pw"}).json()
    monkeypatch.setattr(common, "get_settings", lambda: dataclasses.replace(get_settings(), rate_limit=True))
    common._hits.clear()
    for i in range(130):
        client.post("/api/v1/auth/refresh", json={"refresh_token": f"fake-token-number-{i:04d}"})
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": s0["refresh_token"]}).status_code == 200
    common._hits.clear()


def test_client_address_is_believed_only_from_our_web_server(monkeypatch):
    from starlette.requests import Request
    mk = lambda **h: Request({"type": "http", "headers": [(k.replace("_", "-").encode(), v.encode()) for k, v in h.items()], "client": ("9.9.9.9", 1)})
    monkeypatch.setattr(common, "get_settings", lambda: dataclasses.replace(get_settings(), proxy_secret="s3cret", trusted_proxies=0))
    assert common.client_ip(mk(x_sceneseen_client_ip="1.1.1.1")) == "9.9.9.9"
    assert common.client_ip(mk(x_sceneseen_client_ip="1.1.1.1", x_sceneseen_proxy="wrong")) == "9.9.9.9"
    assert common.client_ip(mk(x_sceneseen_client_ip="1.1.1.1", x_sceneseen_proxy="s3cret")) == "1.1.1.1"
    assert common.client_ip(mk(x_forwarded_for="1.1.1.1")) == "9.9.9.9"


def test_oversized_bodies_are_refused_before_parsing(client):
    r = client.post("/api/v1/scans", content=b"x" * (11 * 1024 * 1024), headers={"content-type": "multipart/form-data; boundary=b"})
    assert r.status_code == 413

    def chunks():
        for _ in range(14):
            yield b"x" * (1024 * 1024)
    r = client.post("/api/v1/scans", content=chunks(), headers={"content-type": "multipart/form-data; boundary=b"})
    assert r.status_code in (400, 413)


def test_file_links_need_a_secret_in_production(monkeypatch):
    import backend.settings as ST
    for k, v in dict(SCENESEEN_ENV="production", JWT_SECRET="", AUTH_PROVIDER="supabase", DATABASE_URL="postgresql://x").items():
        monkeypatch.setenv(k, v)
    with pytest.raises(RuntimeError):
        ST.get_settings.__wrapped__()


def test_boundary_edit_during_analysis_is_not_overwritten(studio):
    from backend.services import tasks
    w = studio
    assert tasks._cuts(w.db, w.ep.id) == []
    w.scenes(w.ep)[0].corrected = True
    w.db.commit()
    assert tasks._cuts(w.db, w.ep.id) == [0.0, 20.0]


def test_cleanup_removes_only_what_it_should(studio, jpg):
    import os
    import time
    from backend.services import cleanup
    from backend.services.storage import storage
    w = studio
    st = storage()
    for k in ("private/video/keep.mp4", "private/video/gone.mp4", "private/frame/aa/orphan.jpg", "private/frame/aa/fresh.jpg"):
        st.put(k, jpg)
        if "fresh" not in k:
            os.utime(st.path(k), (time.time() - 2 * 86400,) * 2)
    w.ep.video_key = "private/video/keep.mp4"
    lost = w.episode(w.prod_org, "Lost", rights=())
    lost.video_key = "private/video/gone.mp4"
    w.db.commit()
    r = cleanup.run(w.db)
    assert r["episodes_without_rights"] == [lost.id] and st.exists("private/video/gone.mp4") and st.exists("private/frame/aa/orphan.jpg")   # dry run
    cleanup.run(w.db, True)
    w.db.commit()
    assert [st.exists(k) for k in ("private/video/keep.mp4", "private/video/gone.mp4", "private/frame/aa/orphan.jpg", "private/frame/aa/fresh.jpg")] == [True, False, False, True]
