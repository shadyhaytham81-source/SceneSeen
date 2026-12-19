"""Brand lifecycle: application -> decision, duplicates, claims, per-member permissions, partner flag stays separate."""
import pytest
from sqlalchemy import select

from backend.db import models as M

APP = {"kind": "brand", "name": "Atelier Nour", "website": "https://www.nour-atelier.example/shop", "description": "Linen", "categories": ["shirts", "dresses"],
       "contact_name": "Nour", "contact_phone": "+20100", "ownership_evidence": "Domain e-mail nour@nour-atelier.example", "requested_integration": "xlsx_upload"}


@pytest.fixture
def lc(studio):
    w = studio
    w.applicant = w.user("nour@x.co")
    w.apply = lambda **kw: w.client.post("/api/v1/organizations", headers=w.headers(w.applicant), json=APP | kw)
    w.decide = lambda org, action, note="", **kw: w.client.post(f"/api/v1/admin/organizations/{org}/decision", headers=w.headers(w.admin), json={"action": action, "note": note} | kw)
    return w


def test_application_to_approval_and_backend_enforced_access(lc):
    w = lc
    r = w.apply()
    assert r.status_code == 201 and r.json()["status"] == "pending"
    oid = r.json()["id"]
    o = w.db.get(M.Organization, oid)
    assert o.application["ownership_evidence"].startswith("Domain") and o.application["categories"] == ["shirts", "dresses"] and o.application["requested_integration"] == "xlsx_upload"
    # pending: no brand, no catalogue, no analytics, no import
    assert w.client.get("/api/v1/brand", headers=w.headers(w.applicant)).json()["items"] == []
    assert w.client.post("/api/v1/brand", headers=w.headers(w.applicant), json={"org_id": oid, "name": "Atelier Nour"}).status_code == 404
    assert w.db.scalar(select(M.Brand.id).where(M.Brand.org_id == oid)) is None
    # the administrator asks for information; a note is required and the applicant can read it
    assert w.decide(oid, "request_info").status_code == 422
    assert w.decide(oid, "request_info", "Please send the trade licence number").json()["status"] == "info_requested"
    got = w.client.get(f"/api/v1/organizations/{oid}/application", headers=w.headers(w.applicant)).json()
    assert got["status"] == "info_requested" and got["admin_note"] == "Please send the trade licence number"
    assert w.client.get(f"/api/v1/organizations/{oid}/application", headers=w.headers(w.outsider)).status_code == 404
    e = w.client.patch(f"/api/v1/organizations/{oid}/application", headers=w.headers(w.applicant), json={"ownership_evidence": "Licence 123/2020"})
    assert e.status_code == 200 and e.json()["status"] == "pending" and e.json()["application"]["ownership_evidence"] == "Licence 123/2020"
    assert w.client.patch(f"/api/v1/organizations/{oid}/application", headers=w.headers(w.applicant), json={"website": "ftp://x"}).status_code == 422
    # only an administrator decides
    assert w.client.post(f"/api/v1/admin/organizations/{oid}/decision", headers=w.headers(w.applicant), json={"action": "approve"}).status_code == 403
    d = w.decide(oid, "approve")
    assert d.status_code == 200 and d.json()["status"] == "approved" and d.json()["brand_id"]
    b = w.db.get(M.Brand, d.json()["brand_id"])
    assert (b.name, b.domain, b.partner_verified, b.org_id) == ("Atelier Nour", "nour-atelier.example", False, oid)         # partner is a separate action
    assert [x["name"] for x in w.client.get("/api/v1/brand", headers=w.headers(w.applicant)).json()["items"]] == ["Atelier Nour"]
    assert w.client.get(f"/api/v1/brand/{b.id}/products", headers=w.headers(w.partner)).status_code == 404                         # another brand's owner
    kinds = [a.action for a in w.db.scalars(select(M.AuditLog).where(M.AuditLog.org_id == oid).order_by(M.AuditLog.id))]
    assert {"organization.applied", "organization.request_info", "organization.approve"} <= set(kinds)
    # suspension takes everything away at once, reinstating gives it back
    assert w.decide(oid, "suspend", "Complaint 7").json()["status"] == "suspended"
    assert w.client.get(f"/api/v1/brand/{b.id}/products", headers=w.headers(w.applicant)).status_code == 404
    assert w.decide(oid, "approve").status_code == 409
    assert w.decide(oid, "reinstate").json()["status"] == "approved"
    assert w.client.get(f"/api/v1/brand/{b.id}/products", headers=w.headers(w.applicant)).status_code == 200


def test_rejection(lc):
    w = lc
    oid = w.apply(name="Nope Co", website="https://nope.example").json()["id"]
    assert w.decide(oid, "reject", "No proof of ownership").json()["status"] == "rejected"
    assert w.client.post(f"/api/v1/brand", headers=w.headers(w.applicant), json={"org_id": oid, "name": "Nope Co"}).status_code == 404
    assert w.client.patch(f"/api/v1/organizations/{oid}/application", headers=w.headers(w.applicant), json={"description": "x"}).status_code == 409


def test_no_duplicate_brands(lc):
    w = lc
    from backend.services import ops
    imported = M.Brand(org_id=ops.catalogue_org(w.db).id, name="Cairo Denim", slug="cairo-denim", website="https://cairodenim.example")
    from backend.services import brandlife
    brandlife.set_keys(imported)
    w.db.add(imported)
    w.db.commit()
    nile = w.br                                                        # an owned brand (created in a test fixture: set its keys like the API does)
    brandlife.set_keys(nile)
    w.db.commit()
    # same normalised name, or same website host, however it is spelled
    for kw in ({"name": "CAIRO  denim!", "website": None}, {"name": "Other", "website": "http://WWW.cairodenim.example/"}):
        r = w.apply(**kw)
        assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate_brand"
        assert r.json()["error"]["existing_brand"] == {"id": imported.id, "name": "Cairo Denim", "slug": "cairo-denim", "claimable": True}
    owned = w.apply(name="nile", website=None)
    assert owned.status_code == 409 and "existing_brand" not in owned.json()["error"]                  # an owned brand's details are not revealed
    assert w.client.post("/api/v1/brand", headers=w.headers(w.partner), json={"org_id": w.brand_org.id, "name": "Nile"}).status_code == 409
    assert w.client.post("/api/v1/ops/brands", headers=w.headers(w.admin), json={"name": "cairo denim"}).json()["error"]["existing_brand"]["id"] == imported.id
    rename = w.client.patch(f"/api/v1/brand/{nile.id}", headers=w.headers(w.partner), json={"name": "Cairo Denim"})
    assert rename.status_code == 409
    assert w.apply(name="Brand New Name", website="https://brand-new.example").status_code == 201


def test_editing_a_brand_rechecks_only_what_changes(lc):
    w = lc
    from backend.services import brandlife, ops
    other = M.Brand(org_id=ops.catalogue_org(w.db).id, name="Shared Site Co", slug="shared-site-co", website="https://shared.example")
    brandlife.set_keys(other)
    w.db.add(other)
    nile = w.br
    nile.website = "https://shared.example"                            # two brands already share a website (demo data had this)
    brandlife.set_keys(nile)
    w.db.commit()
    edit = lambda **kw: w.client.patch(f"/api/v1/brand/{nile.id}", headers=w.headers(w.partner), json=kw)
    keep = edit(name=nile.name, website="https://shared.example", description="Only the description changes")
    assert keep.status_code == 200, keep.text                           # unchanged name and website are not re-checked
    assert edit(name="Shared Site Co").status_code == 409               # a changed name is still checked


def test_claiming_an_imported_brand_and_verified_ownership(lc):
    w = lc
    from backend.services import brandlife, ops
    imp = M.Brand(org_id=ops.catalogue_org(w.db).id, name="Imported One", slug="imported-one")
    brandlife.set_keys(imp)
    w.db.add(imp)
    w.db.commit()
    org = w.brand_org
    claim = lambda who, **kw: w.client.post("/api/v1/claims", headers=w.headers(who), json={"brand_id": imp.id, "org_id": org.id, "evidence": "Trade licence and DNS record shown"} | kw)
    assert claim(w.outsider).status_code == 404                                                      # not an owner of that organisation
    assert claim(w.partner, brand_id=w.br.id).status_code == 404                                       # an owned brand cannot be claimed
    assert claim(w.partner, evidence="short").status_code == 422
    c = claim(w.partner)
    assert c.status_code == 201 and c.json()["status"] == "pending" and claim(w.partner).status_code == 409
    assert w.db.get(M.Brand, imp.id).org_id != org.id                                                  # nothing changes before a decision
    assert w.client.post(f"/api/v1/admin/claims/{c.json()['id']}/decision", headers=w.headers(w.partner), json={"approve": True, "note": "ok ok"}).status_code == 403
    assert [x["id"] for x in w.client.get("/api/v1/admin/claims", headers=w.headers(w.admin)).json()["items"]] == [c.json()["id"]]
    d = w.client.post(f"/api/v1/admin/claims/{c.json()['id']}/decision", headers=w.headers(w.admin), json={"approve": True, "note": "Licence checked"})
    assert d.status_code == 200 and d.json()["status"] == "approved"
    w.db.refresh(imp)
    assert imp.org_id == org.id and imp.partner_verified is False                                      # owned now, still not a partner
    assert w.client.get(f"/api/v1/brand/{imp.id}", headers=w.headers(w.partner)).status_code == 200
    assert w.client.post(f"/api/v1/admin/claims/{c.json()['id']}/decision", headers=w.headers(w.admin), json={"approve": False, "note": "again"}).status_code == 409
    # direct, verified assignment by an administrator, and adoption while approving
    imp2 = M.Brand(org_id=ops.catalogue_org(w.db).id, name="Imported Two", slug="imported-two")
    brandlife.set_keys(imp2)
    w.db.add(imp2)
    w.db.commit()
    own = w.client.post(f"/api/v1/admin/brands/{imp2.id}/owner", headers=w.headers(w.admin), json={"org_id": org.id, "note": "Contract seen"})
    w.db.expire_all()
    assert own.status_code == 200 and w.db.get(M.Brand, imp2.id).org_id == org.id
    assert w.db.scalar(select(M.AuditLog).where(M.AuditLog.action == "brand.owner_assigned")).detail["note"] == "Contract seen"
    imp3 = M.Brand(org_id=ops.catalogue_org(w.db).id, name="Atelier Nour Old", slug="an-old", website="https://nour-atelier.example")
    brandlife.set_keys(imp3)
    w.db.add(imp3)
    w.db.commit()
    app = w.client.post("/api/v1/organizations", headers=w.headers(w.applicant), json={"kind": "brand", "name": "Nour Atelier Official"}).json()["id"]
    assert w.decide(app, "approve", adopt_brand_id=w.br.id).status_code == 409                          # owned: cannot be adopted
    r = w.decide(app, "approve", adopt_brand_id=imp3.id)
    w.db.expire_all()
    assert r.json()["brand_id"] == imp3.id and w.db.get(M.Brand, imp3.id).org_id == app


def test_per_member_permissions_are_enforced(lc):
    w = lc
    member = w.user("analyst@x.co")
    w.join(member, w.brand_org, "member")
    base = f"/api/v1/brand/{w.br.id}"
    get = lambda path: w.client.get(base + path, headers=w.headers(member)).status_code
    assert (get("/products"), get("/report"), get("/placements")) == (200, 200, 200)                       # default: both
    put = lambda **kw: w.client.put(f"/api/v1/admin/organizations/{w.brand_org.id}/members", headers=w.headers(w.partner), json={"email": member.email, "role": "member"} | kw)
    assert put(can_analytics=False).status_code == 200
    assert (get("/products"), get("/report"), get("/placements"), get("/report.csv")) == (200, 403, 403, 403)
    assert w.client.get(base + "/report", headers=w.headers(member)).json()["error"]["code"] == "permission_missing"
    assert put(can_analytics=True, can_catalogue=False).status_code == 200
    assert (get("/products"), get("/report")) == (403, 200)
    assert w.client.post(base + "/embed", headers=w.headers(member)).status_code == 403
    assert w.client.post(base + "/images/bulk", headers=w.headers(member), files=[("files", ("a.jpg", b"x"))]).status_code == 403
    assert w.client.get(base + "/analytics/discovery", headers=w.headers(member)).status_code == 200
    # members cannot give themselves permissions; owners are never limited
    assert w.client.put(f"/api/v1/admin/organizations/{w.brand_org.id}/members", headers=w.headers(member), json={"email": member.email, "role": "member", "can_catalogue": True}).status_code == 404
    assert w.client.get(base + "/products", headers=w.headers(w.partner)).status_code == 200
    members = w.client.get(f"/api/v1/admin/organizations/{w.brand_org.id}/members", headers=w.headers(w.partner)).json()["members"]
    assert {m["email"]: (m["can_catalogue"], m["can_analytics"]) for m in members}["analyst@x.co"] == (False, True)
