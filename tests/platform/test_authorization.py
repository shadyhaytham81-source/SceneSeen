"""Every sensitive endpoint, for every kind of person. A new route that forgets its check fails test_every_route_is_covered."""
import pytest

from backend.main import app

GUEST_OK = {  # deliberately public
    "/api/v1/auth/register", "/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/logout", "/api/v1/home", "/api/v1/shows", "/api/v1/shows/{slug}",
    "/api/v1/episodes/{episode_id}", "/api/v1/scenes/{scene_id}", "/api/v1/products", "/api/v1/facets", "/api/v1/products/{product_id}", "/api/v1/brands",
    "/api/v1/brands/{slug}", "/api/v1/search", "/api/v1/events/impressions", "/api/v1/events", "/api/v1/contact", "/api/v1/qr/{code}", "/api/v1/qr/{code}/scan", "/api/v1/scans",
    "/api/v1/scans/{scan_id}", "/api/v1/scans/{scan_id}/region", "/api/v1/episodes/{episode_id}/qr.svg", "/api/v1/scan/qr.svg", "/api/v1/recommendations", "/api/v1/brand/template.csv", "/api/v1/brand/template.xlsx", "/api/v1/brand/example.csv", "/health", "/ready",
    "/api/v1/shared/reel"}  # landing-page film products: public on the local preview only, 404 everywhere else
Z = "00000000-0000-4000-8000-000000000000"


def routes():
    for path, ops in app.openapi()["paths"].items():
        for m in ops:
            if path not in GUEST_OK:
                yield m.upper(), path


def fill(path):
    import re
    return re.sub(r"\{(\w+)\}", lambda m: {"scope": "publish", "ext": "csv", "action": "approve", "code": "x"}.get(m[1], Z), path)


@pytest.mark.parametrize("method,path", sorted(set(routes())))
def test_guests_are_refused(client, method, path):
    r = client.request(method, fill(path), json={})
    assert r.status_code == 401, (method, path, r.status_code, r.text[:200])


@pytest.mark.parametrize("method,path", sorted({x for x in routes() if x[1].startswith("/api/v1/admin")}))
def test_viewers_cannot_administer(client, world, method, path):
    u = world.user("v@x.co")
    r = client.request(method, fill(path), headers=world.headers(u), json={"email": "a@b.co", "role": "admin", "org_id": Z, "name": "xx", "status": "approved",
                                                                          "moderation": "approved", "featured": True, "active": True})
    assert r.status_code in (403, 404, 422), (method, path, r.status_code)
    assert r.status_code != 422 or client.request(method, fill(path), headers=world.headers(u), json={k: v for k, v in body_for(path).items()}).status_code in (403, 404)


def body_for(path):
    if "members" in path:
        return {"email": "a@b.co", "role": "member"}
    if "api-clients" in path:
        return {"org_id": Z, "name": "xx"}
    if "organizations" in path:
        return {"status": "approved"}
    if "products" in path:
        return {"moderation": "approved"}
    if "shows" in path:
        return {"featured": True}
    return {"role": "admin"}


def H(w, u):
    return w.headers(u)


def test_production_isolation(studio, client):
    w = studio
    e = w.ep.id
    o = w.obj(w.ep, w.shots(w.ep)[:1])
    grant = {"grantor": "me", "reference": "mine"}
    calls = [("GET", f"/studio/episodes/{e}", None), ("GET", f"/studio/episodes/{e}/timeline", None), ("GET", f"/studio/episodes/{e}/objects", None),
             ("GET", f"/studio/episodes/{e}/objects/{o.id}", None), ("POST", f"/studio/episodes/{e}/publish", None), ("POST", f"/studio/episodes/{e}/analyse", None),
             ("PUT", f"/studio/episodes/{e}/rights/publish", grant), ("GET", f"/studio/episodes/{e}/export.csv", None), ("GET", f"/studio/episodes/{e}/evaluation", None),
             ("PATCH", f"/studio/episodes/{e}/objects/{o.id}", {"review": "removed"}), ("GET", f"/studio/episodes/{e}/publications", None),
             ("POST", f"/studio/episodes/{e}/objects/{o.id}/placements", {"brand_text": "X", "evidence_kind": "manual", "evidence": "saw it"}),
             ("PUT", f"/studio/episodes/{e}/boundaries", {"boundaries": []}), ("POST", f"/studio/episodes/{e}/unpublish", None)]
    for who in (w.outsider, w.partner, w.user("rand@x.co")):
        for m, p, b in calls:
            r = client.request(m, "/api/v1" + p, headers=H(w, who), json=b)
            assert r.status_code in (403, 404), (who.email, m, p, r.status_code)
            assert "Layali" not in r.text
    assert client.get("/api/v1/studio/shows", headers=H(w, w.outsider)).json()["items"] == []
    for m, p, b in calls[:4]:
        assert client.request(m, "/api/v1" + p, headers=H(w, w.producer), json=b).status_code == 200


def test_objects_of_another_episode_cannot_be_reached_through_mine(studio, client):
    w = studio
    other = w.episode(w.other_org, "Secret", 1)
    o = w.obj(other, w.shots(other)[:1])
    for m, p, b in (("GET", "", None), ("PATCH", "", {"review": "removed"}), ("POST", "/merge", {"other_id": o.id}), ("POST", "/split", {"occurrence_ids": [o.id]})):
        assert client.request(m, f"/api/v1/studio/episodes/{w.ep.id}/objects/{o.id}{p}", headers=H(w, w.producer), json=b).status_code == 404
    mine = w.obj(w.ep, w.shots(w.ep)[:1])
    assert client.post(f"/api/v1/studio/episodes/{w.ep.id}/objects/{mine.id}/merge", headers=H(w, w.producer), json={"other_id": o.id}).status_code == 404
    sh = w.shots(other)[0]
    assert client.post(f"/api/v1/studio/episodes/{w.ep.id}/objects", headers=H(w, w.producer), json={"shot_id": sh.id, "type_id": "shirt", "box": [0, 0, .5, .5]}).status_code == 404


def test_stylist_can_identify_but_not_publish_or_upload(studio, client):
    w = studio
    e, h = w.ep.id, H(w, w.stylist)
    o = w.obj(w.ep, w.shots(w.ep)[:1])
    assert client.post(f"/api/v1/studio/episodes/{e}/objects/{o.id}/placements", headers=h, json={"product_id": w.prod.id, "evidence_kind": "stylist", "evidence": "I dressed her"}).status_code == 201
    for m, p, b in (("POST", "publish", None), ("POST", "analyse", None), ("PUT", "rights/publish", {"grantor": "me", "reference": "mine"}), ("PATCH", "", {"title": "x"})):
        assert client.request(m, f"/api/v1/studio/episodes/{e}/{p}".rstrip("/"), headers=h, json=b).status_code == 403, p
    assert client.put(f"/api/v1/studio/episodes/{e}/video?filename=a.mp4", headers=h, content=b"x").status_code == 403


def test_verifier_reads_and_approves_but_cannot_edit_the_production(studio, client):
    w = studio
    h = H(w, w.verifier)
    assert client.get(f"/api/v1/studio/episodes/{w.ep.id}", headers=h).status_code == 200
    assert client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=h).status_code == 403
    assert client.get("/api/v1/admin/verification", headers=h).status_code == 200
    assert client.get("/api/v1/admin/users", headers=h).status_code == 403


def test_brand_isolation(studio, client):
    w = studio
    rival = w.user("rival@x.co")
    ro = w.org("brand", "Rival Org", rival)
    rb = w.brand(ro, "Rival")
    rp = w.product(rb, "Rival shoe")
    h, b = H(w, rival), w.br.id
    body = {"title": "t", "url": "https://a.co"}
    for m, p, j in (("GET", "", None), ("PATCH", "", {"name": "stolen"}), ("GET", "/products", None), ("POST", "/products", body), ("GET", f"/products/{w.prod.id}", None),
                    ("PUT", f"/products/{w.prod.id}", body), ("DELETE", f"/products/{w.prod.id}", None), ("GET", "/report", None), ("GET", "/report.csv", None),
                    ("GET", "/placements", None), ("GET", "/imports", None), ("POST", "/embed", None)):
        assert client.request(m, f"/api/v1/brand/{b}{p}", headers=h, json=j).status_code == 404, (m, p)
    # a product id of another brand under my own brand's path
    assert client.put(f"/api/v1/brand/{rb.id}/products/{w.prod.id}", headers=h, json=body).status_code == 404
    assert client.get(f"/api/v1/brand/{rb.id}/products/{rp.id}", headers=h).status_code == 200
    assert [x["name"] for x in client.get("/api/v1/brand", headers=h).json()["items"]] == ["Rival"]


def test_unapproved_or_suspended_organisations_have_no_access(studio, client):
    w = studio
    u = w.user("new@x.co")
    o = w.org("brand", "Pending Org", u, status="pending")
    assert client.post("/api/v1/brand", headers=H(w, u), json={"org_id": o.id, "name": "P"}).status_code == 404
    a = H(w, w.admin)
    assert client.patch(f"/api/v1/admin/organizations/{o.id}", headers=a, json={"status": "approved"}).status_code == 200
    assert client.post("/api/v1/brand", headers=H(w, u), json={"org_id": o.id, "name": "P"}).status_code == 201
    client.patch(f"/api/v1/admin/organizations/{w.brand_org.id}", headers=a, json={"status": "suspended"})
    assert client.get(f"/api/v1/brand/{w.br.id}", headers=H(w, w.partner)).status_code == 404
    assert client.get(f"/api/v1/products/{w.prod.id}").status_code == 404           # leaves the public site too


def test_owners_manage_members_but_cannot_lock_themselves_out(studio, client):
    w = studio
    h, o = H(w, w.producer), w.prod_org.id
    inv = client.put(f"/api/v1/admin/organizations/{o}/members", headers=h, json={"email": "out@x.co", "role": "member"}).json()["invitation"]
    token = inv["url"].split("#")[1]
    assert client.get(f"/api/v1/studio/episodes/{w.ep.id}", headers=H(w, w.outsider)).status_code == 404        # an address alone gives nothing
    accept = lambda u: client.post("/api/v1/invitations/accept", headers=H(w, u), json={"token": token}).status_code
    assert accept(w.partner) == 404 and accept(w.outsider) == 200 and accept(w.outsider) == 404                 # right person, once
    assert client.get(f"/api/v1/studio/episodes/{w.ep.id}", headers=H(w, w.outsider)).status_code == 200
    assert client.put(f"/api/v1/admin/organizations/{o}/members", headers=h, json={"email": "prod@x.co", "role": "member"}).status_code == 409
    assert client.delete(f"/api/v1/admin/organizations/{o}/members/{w.producer.id}", headers=h).status_code == 409
    assert client.put(f"/api/v1/admin/organizations/{o}/members", headers=H(w, w.stylist), json={"email": "out@x.co", "role": "owner"}).status_code == 404
    assert client.put(f"/api/v1/admin/organizations/{w.other_org.id}/members", headers=h, json={"email": "prod@x.co", "role": "owner"}).status_code == 404


def test_private_files_need_a_signed_link(client, db):
    from backend.services.storage import sign, storage
    storage().put("private/frame/aa/x.jpg", b"secret")
    for u in ("/media/private/frame/aa/x.jpg", "/api/v1/files/private/frame/aa/x.jpg?e=9999999999&s=bad", "/media/media/../private/frame/aa/x.jpg",
              "/media/media/%2e%2e/private/frame/aa/x.jpg"):
        assert client.get(u).status_code in (403, 404), u
    good = sign("private/frame/aa/x.jpg").replace("http://testserver", "")
    assert client.get(good).content == b"secret"
    assert client.get(good.replace("x.jpg", "y.jpg")).status_code == 403


def test_integration_key_is_limited_to_its_organisation(studio, client):
    w = studio
    k = client.post("/api/v1/admin/api-clients", headers=H(w, w.admin), json={"org_id": w.other_org.id, "name": "player"}).json()
    client.post(f"/api/v1/studio/episodes/{w.ep.id}/publish", headers=H(w, w.producer))
    h = {"X-API-Key": k["key"]}
    assert client.get("/api/v1/integration/v1/episodes", headers=h).json()["items"] == []
    assert client.get(f"/api/v1/integration/v1/episodes/{w.ep.id}/cues", headers=h).status_code == 404
    assert client.get("/api/v1/integration/v1/episodes", headers={"X-API-Key": "nope"}).status_code == 401
    client.delete(f"/api/v1/admin/api-clients/{k['id']}", headers=H(w, w.admin))
    assert client.get("/api/v1/integration/v1/episodes", headers=h).status_code == 401
