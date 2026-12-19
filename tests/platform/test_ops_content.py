"""Operator content: shows (series | movie | standalone), episodes, rights, resumable upload, duplicate detection, authorization."""
import hashlib

import pytest
from sqlalchemy import select

from backend.db import models as M

POSTER = None


def body(**kw):
    return {"title": "Layali Cairo", "title_ar": "ليالي القاهرة", "description": "Nights in the city", "release_date": "2026-03-01"} | kw


def test_operator_creates_series_movie_and_standalone(ops):
    w = ops
    s = w.call("POST", "/ops/shows", json=body()).json()
    assert s["kind"] == "series" and s["title_ar"] == "ليالي القاهرة" and s["description"] == "Nights in the city" and s["year"] == 2026
    assert s["org_name"] == "SceneSeen Studio"                                   # default organisation: the built-in Studio
    m = w.call("POST", "/ops/shows", json=body(kind="movie", title="Hana", title_ar="هناء")).json()
    sa = w.call("POST", "/ops/shows", json=body(kind="standalone", title="Ad film", title_ar="إعلان")).json()
    assert (m["kind"], sa["kind"]) == ("movie", "standalone") and m["episodes"] == sa["episodes"] == 1
    d = w.call("GET", f"/ops/shows/{m['id']}").json()
    [e] = d["seasons"][0]["episodes"]
    assert (e["season"], e["number"], e["title"], e["show_kind"]) == (1, 1, "Hana", "movie") and e["release_at"].startswith("2026-03-01")
    assert w.call("POST", f"/ops/shows/{m['id']}/episodes", json={"number": 2}).status_code == 409      # a movie has one episode
    assert w.call("POST", f"/ops/shows/{m['id']}/seasons", json={"number": 2}).status_code == 409
    assert {x["kind"] for x in w.call("GET", "/ops/shows").json()["items"]} == {"series", "movie", "standalone"}
    assert [x["id"] for x in w.call("GET", "/ops/shows?kind=standalone").json()["items"]] == [sa["id"]]
    assert [x["id"] for x in w.call("GET", "/ops/shows?q=" + "ليالي").json()["items"]] == [s["id"]]


def test_series_seasons_episodes_and_edits(ops):
    w = ops
    sid = w.call("POST", "/ops/shows", json=body()).json()["id"]
    assert w.call("POST", f"/ops/shows/{sid}/seasons", json={"number": 2}).status_code == 201
    assert w.call("POST", f"/ops/shows/{sid}/seasons", json={"number": 2}).status_code == 409
    e = w.call("POST", f"/ops/shows/{sid}/episodes", json={"season": 2, "number": 3, "title": "Third", "title_ar": "الثالثة", "description": "d",
                                                          "release_at": "2026-04-01T20:00:00Z"})
    assert e.status_code == 201 and e.json()["season"] == 2 and e.json()["title_ar"] == "الثالثة"
    assert w.call("POST", f"/ops/shows/{sid}/episodes", json={"season": 2, "number": 3}).status_code == 409
    eid = e.json()["id"]
    p = w.call("PATCH", f"/ops/episodes/{eid}", json={"title": "Third, edited", "description": "new"}).json()
    assert p["title"] == "Third, edited" and p["description"] == "new" and p["title_ar"] == "الثالثة"
    assert w.call("PATCH", f"/ops/episodes/{eid}", json={"status": "published"}).status_code == 422          # unknown fields refused
    sh = w.call("PATCH", f"/ops/shows/{sid}", json={"title": "Layali 2", "description": "Changed", "release_date": "2027-01-01"}).json()
    assert (sh["title"], sh["description"], sh["year"]) == ("Layali 2", "Changed", 2026) and sh["release_date"] == "2027-01-01"
    assert w.call("POST", "/ops/shows", json=body(kind="film")).status_code == 422
    assert w.call("GET", f"/ops/episodes?show_id={sid}").json()["total"] == 1
    assert w.call("GET", "/ops/episodes?status=draft&q=edited").json()["total"] == 1


def test_operator_acts_on_any_organisation(ops):
    w = ops
    o = w.call("GET", "/ops/organizations?kind=production").json()["items"]
    assert {"Delta Films", "Other Films", "SceneSeen Studio"} <= {x["name"] for x in o}
    s = w.call("POST", "/ops/shows", json=body(org_id=w.other_org.id)).json()
    assert s["org_id"] == w.other_org.id
    assert w.call("POST", "/ops/shows", json=body(org_id=w.brand_org.id)).status_code == 404          # a brand org cannot own a show
    assert w.call("GET", f"/ops/episodes/{w.ep.id}").status_code == 200                                # content of Delta Films
    assert w.call("PATCH", f"/ops/episodes/{w.ep.id}", json={"title": "Edited by ops"}).json()["title"] == "Edited by ops"
    assert w.call("GET", "/ops/me").json()["role"] == "operator"
    audit = w.db.scalars(select(M.AuditLog).where(M.AuditLog.action == "episode.edited")).all()
    assert audit and audit[0].detail["by"] == "operator" and audit[0].actor_id == w.operator.id


def test_poster_upload(ops, jpg):
    w = ops
    sid = w.call("POST", "/ops/shows", json=body()).json()["id"]
    r = w.call("PUT", f"/ops/shows/{sid}/poster", files={"image": ("p.jpg", jpg, "image/jpeg")})
    assert r.status_code == 200 and "/media/poster/" in r.json()["poster_url"]
    assert w.call("PUT", f"/ops/shows/{sid}/poster", files={"image": ("p.jpg", b"not an image")}).status_code in (400, 415, 422)


def test_rights_recorded_by_operator(ops):
    w = ops
    eid = w.ep.id
    g = {"grantor": "Delta Films", "reference": "Contract 7"}
    assert w.call("PUT", f"/ops/episodes/{eid}/rights/commercialise", json=g).json()["grantor"] == "Delta Films"
    assert {r["scope"] for r in w.call("GET", f"/ops/episodes/{eid}").json()["rights"]} == {"analyse", "publish", "commercialise"}
    assert w.call("DELETE", f"/ops/episodes/{eid}/rights/commercialise").status_code == 204
    assert w.call("PUT", f"/ops/episodes/{eid}/rights/everything", json=g).status_code == 422


# ---------------------------------------------------------------- upload

def new_episode(w, kind="movie"):
    s = w.call("POST", "/ops/shows", json=body(kind=kind, title="T" + hashlib.md5(str(w.db.scalar(select(M.Show.id).limit(1))).encode()).hexdigest()[:4])).json()
    return w.call("GET", f"/ops/shows/{s['id']}").json()["seasons"][0]["episodes"][0]["id"]


def chunks(data, n):
    return [(i, data[i:i + n]) for i in range(0, len(data), n)]


def test_chunked_upload_resume_complete_and_rights_in_same_flow(ops, make_video):
    w = ops
    eid = new_episode(w)
    data = make_video("mp4", "red")
    assert w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": len(data)}).json()["error"]["code"] == "rights_missing"
    u = w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": len(data), "rights": {"grantor": "Studio", "reference": "Licence 1"}})
    assert u.status_code == 201 and u.json()["received"] == 0
    uid = u.json()["id"]
    parts = chunks(data, 400)
    for off, part in parts[:2]:
        r = w.call("PUT", f"/ops/uploads/{uid}/chunks?offset={off}", content=part, headers={"content-type": "application/octet-stream"})
        assert r.status_code == 200
    # a lost response: the same chunk again is harmless; a gap is refused and tells where to resume
    assert w.call("PUT", f"/ops/uploads/{uid}/chunks?offset={parts[1][0]}", content=parts[1][1]).status_code == 200
    gap = w.call("PUT", f"/ops/uploads/{uid}/chunks?offset={parts[3][0]}", content=parts[3][1])
    assert gap.status_code == 409 and gap.json()["error"]["code"] == "offset_mismatch" and gap.json()["error"]["received"] == 800
    assert w.call("GET", f"/ops/uploads/{uid}").json()["received"] == 800                           # "resume from here"
    assert w.call("POST", f"/ops/uploads/{uid}/complete").json()["error"]["code"] == "incomplete"
    for off, part in parts[2:]:
        assert w.call("PUT", f"/ops/uploads/{uid}/chunks?offset={off}", content=part).status_code == 200
    done = w.call("POST", f"/ops/uploads/{uid}/complete", json={"analyse": True})
    assert done.status_code == 200, done.text
    j = done.json()
    assert j["sha256"] == hashlib.sha256(data).hexdigest() and j["duration"] > 0 and j["unchanged"] is False
    assert j["analysis_job"]["kind"] == "analyse_episode" and j["analysis_job"]["status"] == "queued"
    ep = w.db.get(M.Episode, eid)
    w.db.refresh(ep)
    assert ep.video_key and ep.video_sha256 == j["sha256"] and ep.video_bytes == len(data) and ep.status == "processing"
    from backend.services import uploads
    assert not uploads.part_path(uid).exists()
    assert w.call("PUT", f"/ops/uploads/{uid}/chunks?offset=0", content=b"x").status_code == 409     # closed


@pytest.mark.parametrize("ext", ["mov", "mkv", "webm"])
def test_other_containers_are_accepted(ops, make_video, ext):
    w = ops
    eid = new_episode(w)
    data = make_video(ext, "blue")
    uid = w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": f"a.{ext}", "size": len(data), "rights": {"grantor": "Studio", "reference": "L-1"}}).json()["id"]
    assert w.call("PUT", f"/ops/uploads/{uid}/chunks?offset=0", content=data).status_code == 200
    assert w.call("POST", f"/ops/uploads/{uid}/complete").status_code == 200


def test_duplicate_video_is_a_409_that_names_the_episode(ops, make_video):
    w = ops
    a, b = new_episode(w), new_episode(w)
    w.call("PUT", f"/ops/episodes/{a}/rights/analyse", json={"grantor": "Studio", "reference": "L-1"})
    w.call("PUT", f"/ops/episodes/{b}/rights/analyse", json={"grantor": "Studio", "reference": "L-1"})
    data = make_video("mp4", "green")
    assert w.call("PUT", f"/ops/episodes/{a}/video?filename=x.mp4", content=data).status_code == 200
    sha = hashlib.sha256(data).hexdigest()
    # announced hash: refused before any bytes
    r = w.call("POST", f"/ops/episodes/{b}/uploads", json={"filename": "x.mp4", "size": len(data), "sha256": sha})
    assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate_video"
    assert r.json()["error"]["existing_episode"]["episode_id"] == a and "Hana" not in r.json()["error"]["message"]
    show = r.json()["error"]["existing_episode"]["show_title"]
    assert show in r.json()["error"]["message"] and "season 1 episode 1" in r.json()["error"]["message"]
    # not announced: caught when the file is complete
    uid = w.call("POST", f"/ops/episodes/{b}/uploads", json={"filename": "y.mp4", "size": len(data)}).json()["id"]
    w.call("PUT", f"/ops/uploads/{uid}/chunks?offset=0", content=data)
    c = w.call("POST", f"/ops/uploads/{uid}/complete")
    assert c.status_code == 409 and c.json()["error"]["existing_episode"]["episode_id"] == a
    assert w.db.get(M.Episode, b).video_key is None and w.call("GET", f"/ops/uploads/{uid}").json()["status"] == "cancelled"
    # same file to the same episode again is idempotent (a retry), not an error
    again = w.call("PUT", f"/ops/episodes/{a}/video?filename=x.mp4", content=data)
    assert again.status_code == 200 and again.json()["unchanged"] is True
    assert w.call("POST", f"/ops/episodes/{a}/uploads", json={"filename": "x.mp4", "size": len(data), "sha256": sha}).json()["status"] == "unchanged"
    # a different file is fine
    other = make_video("mp4", "yellow")
    assert w.call("PUT", f"/ops/episodes/{b}/video?filename=z.mp4", content=other).status_code == 200


def test_studio_upload_detects_duplicates_and_does_not_leak_other_organisations(ops, make_video):
    w = ops
    data = make_video("mp4", "white")
    mine = w.ep
    other_ep = w.episode(w.other_org, title="Secret show", number=1, rights=("analyse",))
    w.db.refresh(other_ep)
    assert w.call("PUT", f"/ops/episodes/{other_ep.id}/video?filename=a.mp4", content=data).status_code == 200
    r = w.client.put(f"/api/v1/studio/episodes/{mine.id}/video?filename=a.mp4", headers=w.headers(w.producer), content=data)
    assert r.status_code == 409 and r.json()["error"]["code"] == "duplicate_video"
    assert "Secret show" not in r.text and "existing_episode" not in r.text                            # the producer may not learn where it is
    own = w.episode(w.prod_org, title="Own show", number=1, rights=("analyse",))
    w.call("PUT", f"/ops/episodes/{own.id}/video?filename=b.mp4", content=make_video("mp4", "black"))
    r = w.client.put(f"/api/v1/studio/episodes/{mine.id}/video?filename=b.mp4", headers=w.headers(w.producer), content=make_video("mp4", "black"))
    assert r.status_code == 409 and "Own show" in r.json()["error"]["message"]                         # their own organisation: named
    ok = w.client.put(f"/api/v1/studio/episodes/{mine.id}/video?filename=c.mp4", headers=w.headers(w.producer), content=make_video("mp4", "cyan"))
    assert ok.status_code == 200 and ok.json()["sha256"] == hashlib.sha256(make_video("mp4", "cyan")).hexdigest()


def test_upload_validation_and_cancel(ops, make_video):
    w = ops
    eid = new_episode(w)
    rights = {"grantor": "Studio", "reference": "L-1"}
    assert w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.exe", "size": 5, "rights": rights}).status_code == 415
    assert w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.avi", "size": 5, "rights": rights}).status_code == 415      # not in the operator list
    assert w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": 0, "rights": rights}).status_code == 422
    assert w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": 5 * 1024 ** 4, "rights": rights}).status_code == 413
    assert w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": 5, "sha256": "zz", "rights": rights}).status_code == 422
    # too many bytes, junk content, wrong checksum
    uid = w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": 5, "rights": rights}).json()["id"]
    assert w.call("PUT", f"/ops/uploads/{uid}/chunks?offset=0", content=b"123456").status_code == 413
    assert w.call("PUT", f"/ops/uploads/{uid}/chunks?offset=0", content=b"12345").status_code == 200
    assert w.call("POST", f"/ops/uploads/{uid}/complete").status_code == 415                          # not a real MP4
    assert w.call("GET", f"/ops/uploads/{uid}").json()["status"] == "cancelled"
    data = make_video("mp4", "magenta")
    uid = w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": len(data), "sha256": "0" * 64}).json()["id"]
    w.call("PUT", f"/ops/uploads/{uid}/chunks?offset=0", content=data)
    assert w.call("POST", f"/ops/uploads/{uid}/complete").json()["error"]["code"] == "checksum_mismatch"
    # cancel removes the partial file; a new upload replaces an open one
    from backend.services import uploads
    u1 = w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": 100}).json()["id"]
    w.call("PUT", f"/ops/uploads/{u1}/chunks?offset=0", content=b"x" * 10)
    assert uploads.part_path(u1).stat().st_size == 10
    assert w.call("DELETE", f"/ops/uploads/{u1}").status_code == 204
    assert not uploads.part_path(u1).exists() and w.call("GET", f"/ops/uploads/{u1}").json()["status"] == "cancelled"
    u2 = w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": 100}).json()["id"]
    u3 = w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": 100}).json()["id"]
    assert w.call("GET", f"/ops/uploads/{u2}").json()["status"] == "cancelled" and w.call("GET", f"/ops/uploads/{u3}").json()["status"] == "open"
    assert [x["id"] for x in w.call("GET", f"/ops/episodes/{eid}").json()["open_uploads"]] == [u3]
    assert w.call("GET", "/ops/uploads/not-a-uuid").status_code == 404


def test_analysis_needs_rights_and_a_video(ops, make_video):
    w = ops
    eid = new_episode(w)
    assert w.call("POST", f"/ops/episodes/{eid}/analyse").json()["error"]["code"] == "rights_missing"
    w.call("PUT", f"/ops/episodes/{eid}/rights/analyse", json={"grantor": "Studio", "reference": "L-1"})
    assert w.call("POST", f"/ops/episodes/{eid}/analyse").status_code == 409                          # no video yet
    w.call("PUT", f"/ops/episodes/{eid}/video?filename=a.mp4", content=make_video("mp4", "orange"))
    r = w.call("POST", f"/ops/episodes/{eid}/analyse")
    assert r.status_code == 202 and r.json()["kind"] == "analyse_episode" and w.call("GET", f"/ops/episodes/{eid}").json()["status"] == "processing"


def test_chunk_over_the_body_limit_is_refused_early(ops):
    w = ops
    eid = new_episode(w)
    uid = w.call("POST", f"/ops/episodes/{eid}/uploads", json={"filename": "a.mp4", "size": 4 * 1024 ** 3, "rights": {"grantor": "Studio", "reference": "L-1"}}).json()["id"]
    r = w.client.put(f"/api/v1/ops/uploads/{uid}/chunks?offset=0", headers=w.headers(w.operator) | {"content-length": str(70 * 1024 * 1024)}, content=b"x")
    assert r.status_code == 413
