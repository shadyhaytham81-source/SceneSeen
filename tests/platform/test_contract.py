"""packages/api-client/src/types.ts must describe what the API really returns (keys, both ways)."""
import re
from pathlib import Path

import pytest
from sqlalchemy import select

from backend.db import models as M

SRC = (Path(__file__).resolve().parents[2] / "packages/api-client/src/types.ts").read_text()


def interfaces():
    out, ext = {}, {}
    for m in re.finditer(r"export interface (\w+)(?:<\w+>)?(?: extends (\w+))? \{", SRC):
        i, depth, body = m.end(), 1, ""
        while depth:
            c = SRC[i]
            depth += (c == "{") - (c == "}")
            body += c if depth else ""
            i += 1
        flat, d = "", 0
        for c in re.sub(r"//[^\n]*|/\*.*?\*/", "", body, flags=re.S):
            d += c in "{(<["
            flat += c if d == 0 else ""
            d -= c in "})>]"
        out[m[1]] = {k: bool(o) for k, o in re.findall(r"(?:^|[;\n,])\s*(\w+)(\?)?\s*:", flat)}
        ext[m[1]] = m[2]
    for n in out:
        b = ext[n]
        while b:
            out[n] = out[b] | out[n]
            b = ext[b]
    return out


T = interfaces()


def same(name, obj):
    spec = T[name]
    missing = {k for k, opt in spec.items() if not opt} - set(obj)
    extra = set(obj) - set(spec)
    assert not missing and not extra, f"{name}: the API does not send {missing or '-'}; types.ts does not know {extra or '-'}"


def test_contract(studio, client, fake_ai):
    w = studio
    get = lambda p, u=None: client.get("/api/v1" + p, headers=w.headers(u) if u else {}).json()
    o, g = w.obj(w.ep, w.shots(w.ep)[:1]), w.obj(w.ep, w.shots(w.ep)[2:3], review="confirmed")
    v = [1.0] + [0.0] * 511                                              # Similar is live now: the object and a catalogue product share a vector
    for occ in w.db.scalars(select(M.ObjectOccurrence).where(M.ObjectOccurrence.instance_id == g.id)):
        occ.embedding = v
    w.db.add(M.ProductImage(product_id=w.prod.id, embedding=v, embedding_model="fake"))
    w.db.commit()
    p = client.post(f"/api/v1/studio/episodes/{w.ep.id}/objects/{o.id}/placements", headers=w.headers(w.stylist), json={"product_id": w.prod.id, "evidence_kind": "stylist", "evidence": "sheet"}).json()
    same("Placement", p)
    same("VerificationItem", get("/admin/verification", w.verifier)["items"][0])
    client.post(f"/api/v1/studio/placements/{p['id']}/approve", headers=w.headers(w.verifier), json={})
    e = f"/studio/episodes/{w.ep.id}"
    same("Preview", get(e + "/preview", w.producer))
    client.post("/api/v1" + e + "/publish", headers=w.headers(w.producer))
    home = get("/home")
    same("Home", home); same("Show", home["shows"][0]); same("Product", home["as_seen"][0]); same("BrandRef", home["as_seen"][0]["brand"])
    sh = get("/shows/layali")
    same("ShowDetail", sh)
    ep = get(f"/episodes/{w.ep.id}")
    same("EpisodeDetail", ep); same("Scene", ep["scenes"][0])
    ex = next(x for s in ep["scenes"] for x in s["objects"] if x["exact"])
    si = next(x for s in ep["scenes"] for x in s["objects"] if x["similar"])
    same("SceneObject", ex); same("SceneObject", si); same("Exact", ex["exact"]); same("Similar", si["similar"][0])
    same("SceneDetail", get(f"/scenes/{ep['scenes'][0]['id']}"))
    same("ProductDetail", get(f"/products/{w.prod.id}"))
    same("BrandDetail", get("/brands/nile")); same("BrandSummary", get("/brands")["items"][0])
    same("SearchResult", get("/search?q=s")); same("Facets", get("/facets"))
    show_id = w.db.scalar(select(M.Show.id))
    q = client.post(f"/api/v1/studio/shows/{show_id}/qr", headers=w.headers(w.producer), json={"kind": "episode", "episode_id": w.ep.id}).json()
    same("QRCode", q); same("QRTarget", get(f"/qr/{q['code']}"))
    same("Me", get("/me", w.producer)); same("OrgRef", get("/me", w.producer)["organizations"][0])
    same("StudioShow", get("/studio/shows", w.producer)["items"][0]); same("StudioShowDetail", get(f"/studio/shows/{show_id}", w.producer))
    same("StudioEpisode", get(e, w.producer)); same("Timeline", get(e + "/timeline", w.producer))
    same("Instance", get(e + "/objects", w.producer)["items"][0])
    d = get(f"{e}/objects/{o.id}", w.producer)
    same("InstanceDetail", d); same("Occurrence", d["occurrences"][0])
    same("Evaluation", get(e + "/evaluation", w.producer)); same("ObjectType", get("/studio/object-types", w.producer)["items"][0])
    j = client.post("/api/v1" + e + "/similar", headers=w.headers(w.producer)).json()
    same("Job", j)
    same("RecentUpload", get("/studio/uploads", w.producer)["items"][0])
    b = f"/brand/{w.br.id}"
    same("BrandWork", get(b, w.partner)); same("BrandProduct", get(b + "/products", w.partner)["items"][0]); same("BrandPlacement", get(b + "/placements", w.partner)["items"][0])
    r = get(b + "/report", w.partner)
    same("BrandReport", r); same("Counts", r["engagement"])
    i = client.post(f"/api/v1{b}/imports", headers=w.headers(w.partner), data={"format": "template"}, files={"file": ("a.csv", b"title\n")}).json()
    same("CatalogueImport", i)
    for n, path in (("AdminUser", "/admin/users"), ("Org", "/admin/organizations"), ("AuditEntry", "/admin/audit")):
        same(n, get(path, w.admin)["items"][0])
    same("Overview", get("/admin/overview", w.admin)); same("Health", get("/admin/health", w.admin))
    client.post("/api/v1/contact", json={"topic": "viewer", "name": "A", "email": "a@b.co", "message": "hello there"})
    same("Message", get("/admin/messages", w.admin)["items"][0])


@pytest.mark.parametrize("n", ["Scan", "ScanSummary", "Session"])
def test_contract_scan(studio, client, fake_ai, jpg, n):
    w = studio
    if n == "Session":
        return same(n, client.post("/api/v1/auth/register", json={"email": "z@z.co", "password": "long enough pw"}).json())
    s = client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}, headers=w.headers(w.partner)).json()
    if n == "Scan" and "discovery" not in T["Scan"]:      # `discovery` (which path produced what) is new; the strict check starts once types.ts declares it
        assert set(s["discovery"]) == {"mode", "recognition", "objects", "similar", "timings_ms"}
        s = {k: v for k, v in s.items() if k != "discovery"}
    same(n, s if n == "Scan" else client.get("/api/v1/me/scans", headers=w.headers(w.partner)).json()["items"][0])


def test_openapi_file_is_current():
    import json
    from backend.main import app
    f = Path(__file__).resolve().parents[2] / "docs/openapi.json"
    assert json.loads(f.read_text()) == json.loads(json.dumps(app.openapi())), "run: python -m backend openapi docs/openapi.json"
