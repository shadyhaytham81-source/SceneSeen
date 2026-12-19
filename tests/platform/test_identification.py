"""Rules of the product: machine output never becomes Exact; identity needs evidence and a second person."""
import pytest
from .conftest import live_similar
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from backend.db import models as M

EV = {"evidence_kind": "stylist", "evidence": "Wardrobe sheet 4, look 2"}


def api(w, c, who, method, path, body=None):
    return c.request(method, "/api/v1" + path, headers=w.headers(who), json=body)


@pytest.fixture
def s(studio, client, fake_ai):
    w = studio
    w.c = client
    w.o = w.obj(w.ep, w.shots(w.ep)[:1])
    w.call = lambda who, m, p, b=None: api(w, client, who, m, p, b)
    w.submit = lambda who=None, o=None, **kw: w.call(who or w.stylist, "POST", f"/studio/episodes/{w.ep.id}/objects/{(o or w.o).id}/placements", {"product_id": w.prod.id} | EV | kw)
    w.publish = lambda: w.call(w.producer, "POST", f"/studio/episodes/{w.ep.id}/publish")
    w.public = lambda: client.get(f"/api/v1/episodes/{w.ep.id}").json()
    return w


def exact(ep):
    return [o for sc in ep["scenes"] for o in sc["objects"] if o["exact"]]


def test_evidence_is_required(s):
    assert s.submit(evidence="").status_code == 422
    assert s.submit(evidence="   ").status_code == 422
    assert s.submit(evidence_kind="looks_similar").status_code == 422
    assert s.submit(product_id=None).status_code == 422
    with pytest.raises(IntegrityError):                     # and the database itself refuses
        s.db.add(M.Placement(instance_id=s.o.id, brand_text="x", evidence_kind="manual", evidence=" "))
        s.db.flush()
    s.db.rollback()
    with pytest.raises(IntegrityError):
        s.db.add(M.Placement(instance_id=s.o.id, brand_text="x", evidence_kind="manual", evidence="seen", status="approved"))   # no reviewer
        s.db.flush()


def test_pending_is_not_exact_and_own_approval_is_refused(s):
    p = s.submit(who=s.verifier).json()
    assert p["status"] == "pending"
    s.publish()
    assert exact(s.public()) == []
    assert s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {}).status_code == 403     # own submission
    assert s.call(s.stylist, "POST", f"/studio/placements/{p['id']}/approve", {}).status_code == 403
    assert s.call(s.partner, "POST", f"/studio/placements/{p['id']}/approve", {}).status_code == 404
    assert s.call(s.admin, "POST", f"/studio/placements/{p['id']}/approve", {}).status_code == 200


def test_exact_appears_after_approval_and_publishing_only(s):
    p = s.submit().json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    assert s.c.get(f"/api/v1/episodes/{s.ep.id}").status_code == 404
    s.publish()
    [o] = exact(s.public())
    assert o["exact"]["label"] == "Exact" and o["exact"]["product"]["id"] == s.prod.id and o["exact"]["verified_by"] == "stylist"
    assert all(x["product"]["id"] != s.prod.id for x in o["similar"])


def test_exact_never_spreads_to_another_object_of_the_same_type(s):
    other = s.obj(s.ep, s.shots(s.ep)[1:2], review="confirmed")
    live_similar(s, other, s.prod)                                                      # even a perfect match
    p = s.submit().json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    s.publish()
    objs = {o["instance_id"]: o for sc in s.public()["scenes"] for o in sc["objects"]}
    assert objs[s.o.id]["exact"] and objs[other.id]["exact"] is None
    assert objs[other.id]["similar"][0]["label"] == "Similar"


def test_revocation_and_dispute_leave_the_public_site_at_once(s):
    p = s.submit().json()
    u = f"/studio/placements/{p['id']}"
    s.call(s.verifier, "POST", u + "/approve", {})
    s.publish()
    assert len(exact(s.public())) == 1
    assert s.call(s.partner, "POST", u + "/dispute", {"note": ""}).status_code == 422
    assert s.call(s.outsider, "POST", u + "/dispute", {"note": "no"}).status_code == 404
    assert s.call(s.partner, "POST", u + "/dispute", {"note": "Not ours"}).status_code == 200
    assert exact(s.public()) == []                      # without republishing
    s.call(s.verifier, "POST", u + "/approve", {})
    assert len(exact(s.public())) == 1
    assert s.call(s.producer, "POST", u + "/revoke", {"note": "x"}).status_code == 403
    assert s.call(s.verifier, "POST", u + "/revoke", {"note": "Wrong shirt"}).status_code == 200
    assert exact(s.public()) == []
    h = s.call(s.verifier, "GET", f"/studio/episodes/{s.ep.id}/objects/{s.o.id}").json()["identification_history"]
    assert [x["action"] for x in h] == ["submitted", "approved", "disputed", "approved", "revoked"] and h[-1]["note"] == "Wrong shirt"
    assert h[-1]["before"]["status"] == "approved"


def test_a_correction_supersedes_the_old_identity(s):
    a = s.submit().json()
    s.call(s.verifier, "POST", f"/studio/placements/{a['id']}/approve", {})
    p2 = s.product(s.br, "Blue shirt")
    b = s.submit(product_id=p2.id).json()
    assert s.submit().status_code == 409                # one pending at a time
    s.call(s.verifier, "POST", f"/studio/placements/{b['id']}/approve", {})
    s.db.expire_all()
    assert s.db.get(M.Placement, a["id"]).status == "superseded"
    assert s.call(s.verifier, "POST", f"/studio/placements/{a['id']}/approve", {}).status_code == 409


def test_brand_only_is_not_an_exact_product(s):
    p = s.submit(product_id=None, brand_text="Local tailor").json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    s.publish()
    assert exact(s.public()) == [] and s.public()["scenes"][0]["exact_count"] == 0
    [o] = [o for sc in s.public()["scenes"] for o in sc["objects"]]
    assert o["brand_known"]["label"] == "Brand confirmed" and o["brand_known"]["brand"] == "Local tailor"
    assert s.call(s.producer, "GET", f"/studio/episodes/{s.ep.id}/preview").json()["exact"] == 0


def test_variant_and_brand_must_belong_together(s):
    v = M.ProductVariant(product_id=s.product(s.br, "Other").id, name="M")
    s.db.add(v)
    s.db.commit()
    assert s.submit(variant_id=v.id).status_code == 422
    assert s.submit(brand_id=s.brand(s.brand_org, "Else").id).status_code == 422


def test_hidden_or_rejected_products_disappear_everywhere(s):
    p = s.submit().json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    s.publish()
    s.call(s.admin, "PATCH", f"/admin/products/{s.prod.id}", {"moderation": "rejected"})
    assert exact(s.public()) == []
    assert s.c.get(f"/api/v1/products/{s.prod.id}").status_code == 404
    assert s.c.get(f"/r/{s.prod.id}", follow_redirects=False).status_code == 404


# ---------------------------------------------------------------- object instances

def test_split_keeps_identity_with_the_original(s):
    sh = s.shots(s.ep)
    o = s.obj(s.ep, sh[:3])
    p = s.submit(o=o).json()
    s.call(s.verifier, "POST", f"/studio/placements/{p['id']}/approve", {})
    d = s.call(s.stylist, "GET", f"/studio/episodes/{s.ep.id}/objects/{o.id}").json()
    last = d["occurrences"][-1]["id"]
    r = s.call(s.stylist, "POST", f"/studio/episodes/{s.ep.id}/objects/{o.id}/split", {"occurrence_ids": [last]}).json()
    assert r["original"]["placement"] and r["new"]["placement"] is None
    assert r["original"]["appearances"] == 2 and r["new"]["appearances"] == 1
    everything = [x["id"] for x in d["occurrences"]]
    assert s.call(s.stylist, "POST", f"/studio/episodes/{s.ep.id}/objects/{o.id}/split", {"occurrence_ids": everything}).status_code == 422


def test_merge_rules(s):
    sh = s.shots(s.ep)
    a, b, same, hat = s.obj(s.ep, sh[1:2]), s.obj(s.ep, sh[2:3]), s.obj(s.ep, sh[1:2]), s.obj(s.ep, sh[3:4], "hat", "fashion", "Hat")
    u = f"/studio/episodes/{s.ep.id}/objects/{a.id}/merge"
    assert s.call(s.stylist, "POST", u, {"other_id": same.id}).json()["error"]["code"] == "same_frame"
    assert s.call(s.stylist, "POST", u, {"other_id": hat.id}).status_code == 422
    s.submit(o=b)
    assert s.call(s.stylist, "POST", u, {"other_id": b.id}).status_code == 409      # b has its own identification
    c = s.obj(s.ep, sh[3:4])
    r = s.call(s.stylist, "POST", u, {"other_id": c.id}).json()
    assert r["appearances"] == 2 and r["id"] == a.id and [e["action"] for e in r["events"]] == ["merge"]


def test_add_and_remove(s):
    sh = s.shots(s.ep)[0]
    u = f"/studio/episodes/{s.ep.id}/objects"
    assert s.call(s.stylist, "POST", u, {"shot_id": sh.id, "type_id": "shirt", "box": [.5, 0, .2, 1]}).status_code == 422
    assert s.call(s.stylist, "POST", u, {"shot_id": sh.id, "type_id": "nonsense", "box": [0, 0, .2, 1]}).status_code == 422
    n = s.call(s.stylist, "POST", u, {"shot_id": sh.id, "type_id": "handbag", "box": [0, 0, .2, 1]}).json()
    assert n["origin"] == "human" and n["detection_confidence"] is None
    assert s.call(s.stylist, "PATCH", f"{u}/{n['id']}", {"review": "removed"}).status_code == 200
    s.submit()
    assert s.call(s.stylist, "PATCH", f"{u}/{s.o.id}", {"review": "removed"}).status_code == 409     # identified


def test_reanalysis_keeps_human_work(s):
    import numpy as np
    from backend.services import instances as I
    ep = s.db.get(M.Episode, s.ep.id)
    shots = {x.index: x for x in s.shots(ep)}
    s.db.query(M.ObjectInstance).filter(M.ObjectInstance.id == s.o.id).delete()
    mk = lambda i, sh: dict(key=f"d{i}", shot=sh, type_id="shirt", label="Shirt", category="fashion", color=None, relevance=.5, score=.6, box=[0, 0, .5, 1], crop_key=None, repeats=[])
    rng = np.random.default_rng(0)
    vec = rng.normal(size=(4, 512)).astype(np.float32)
    vec[1] = vec[0] + .01                                             # same look, other shot -> one object
    vec[2] = vec[0] + .02                                             # same look, SAME shot as 0 -> must stay separate
    vec /= np.linalg.norm(vec, axis=1, keepdims=True)
    dets = [mk(0, 0), mk(1, 1), mk(2, 0), mk(3, 2)]
    stored = np.repeat(vec[:1], 4, axis=0)                            # to the product model all four look alike; identity decides
    assert I.reconcile(s.db, ep, dets, stored, shots, vec)["instances_created"] == 3
    s.db.commit()
    by = {o.machine_key: o.instance_id for o in s.db.scalars(select(M.ObjectOccurrence).where(M.ObjectOccurrence.episode_id == ep.id))}
    assert by["d0:0"] != by["d2:0"]
    assert by["d1:1"] in (by["d0:0"], by["d2:0"])
    touched = s.db.get(M.ObjectInstance, by["d3:2"])
    assert s.call(s.stylist, "PATCH", f"/studio/episodes/{ep.id}/objects/{touched.id}", {"label": "Star's shirt"}).status_code == 200
    r = I.reconcile(s.db, ep, dets, stored, shots, vec)
    s.db.commit()
    assert r["instances_kept"] == 1 and r["instances_created"] == 2
    s.db.expire_all()
    assert s.db.get(M.ObjectInstance, touched.id).label == "Star's shirt"
    assert len(list(s.db.scalars(select(M.ObjectOccurrence).where(M.ObjectOccurrence.episode_id == ep.id)))) == 4     # nothing doubled
