"""Operator labs (recognition diagnostics, index health, index rebuild, similarity) and the dense recognition index.
Models are the conftest fakes; ORB, perceptual hashes, video decoding, the database and the job queue are real."""
from tests.platform.conftest import no_index
import io

import cv2
import numpy as np
import pytest
from PIL import Image
from sqlalchemy import select

from backend.db import models as M
from backend.services import ai, imaging, jobs, recognition, similar, tasks
from backend.services.storage import storage
from tests.platform.test_viewer import textured


def post(c, path, who=None, w=None, **kw):
    return c.post("/api/v1/labs" + path, headers=w.headers(who) if who else None, **kw)


def jpg_of(im):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=90)
    return b.getvalue()


@pytest.fixture
def lab(studio, client, fake_ai, monkeypatch):
    w = studio
    w.op, w.c = w.user("op@x.co", "operator"), client
    monkeypatch.setattr(recognition, "MIN_COSINE", -1)
    # fakes that accept the model argument (the real signature) and give different models different vectors
    def emb(ims, model=None):
        return np.stack([_vec(i, 512 if model != "marqo-fashionsiglip" else 768, model or ai.ACTIVE_PRODUCT_MODEL) for i in ims])
    monkeypatch.setattr(ai, "embed_products", emb)
    monkeypatch.setattr(ai, "product_version", lambda model=None: "fake" if model in (None, ai.ACTIVE_PRODUCT_MODEL) else f"fake/{model}")
    monkeypatch.setattr(ai, "installed_product_models", lambda: ["openclip-b32", ai.ACTIVE_PRODUCT_MODEL])
    return w


def _vec(im, n, model):
    a = np.asarray(im.convert("RGB").resize((8, 8)), np.float32).ravel() - 128
    v = np.zeros(n, np.float32)
    v[:192] = a if model == ai.ACTIVE_PRODUCT_MODEL else a[::-1]                   # another model sees the same picture differently
    v[n - 1] = 1
    return v / np.linalg.norm(v)


def add_frames(w, ep, pics, version=ai.FRAME_VERSION):
    for sh, p in zip(w.shots(ep), pics):
        key, _ = imaging.store_public(p, "frame")
        w.db.add(M.ReferenceFrame(episode_id=ep.id, shot_id=sh.id, time=sh.start, image_key=key, embedding=ai.embed_frames([p])[0].tolist(), embedding_model=version))
    w.db.commit()


# ---------------------------------------------------------------- authorization

LAB_ROUTES = [("POST", "/labs/recognition"), ("GET", "/labs/index-health"), ("POST", "/labs/index/{ep}"), ("POST", "/labs/similarity"), ("GET", "/labs/similarity/models"), ("POST", "/labs/scene-objects")]


@pytest.mark.parametrize("method,path", LAB_ROUTES)
def test_labs_refuse_guests_and_viewers_and_org_owners(lab, client, method, path):
    w = lab
    path = "/api/v1" + path.replace("{ep}", w.ep.id)
    assert client.request(method, path).status_code == 401
    for who in (w.outsider, w.producer, w.partner, w.stylist, w.verifier):
        assert client.request(method, path, headers=w.headers(who)).status_code == 403, who.email


@pytest.mark.parametrize("who", ["op", "admin"])
def test_operators_and_admins_are_let_in(lab, client, who):
    w = lab
    h = w.headers(w.op if who == "op" else w.admin)
    assert client.get("/api/v1/labs/index-health", headers=h).status_code == 200
    assert client.get("/api/v1/labs/similarity/models", headers=h).status_code == 200


# ---------------------------------------------------------------- index sampling (pure)

def test_sample_times_cover_every_moment_and_both_edges():
    t = recognition.sample_times([(0, 10), (10, 10.4)], every=2)
    first = [x for i, x in t if i == 0]
    assert first[0] < .2 and first[-1] > 9.8                       # just inside both cuts
    assert max(np.diff(first)) <= 2.0 + 1e-6                       # no gap longer than the interval
    assert all(0 <= x <= 10 for x in first)
    short = [x for i, x in t if i == 1]
    assert short and all(10 < x < 10.4 for x in short)
    assert (0, 5.0) in t and (1, 10.2) in t                         # the exact middle (where boxes are drawn) is always sampled
    assert recognition.sample_times([(0, 10), (10, 12)], every=0) == [(0, 5.0), (1, 11.0)]   # old scheme: one middle frame per shot


def test_dedup_drops_near_identical_frames_within_a_shot_only():
    h = [0b0, 0b1, 0b111111, 0b0]                                  # 0 and 1 differ by one bit
    assert recognition.dedup([0, 0, 0, 1], h, 3) == [0, 2, 3]       # [1] repeats [0]; [3] is another shot so it stays
    assert recognition.dedup([0, 0, 0, 1], h, -1) == [0, 1, 2, 3]   # off
    assert recognition.dedup([0, 0, 0], [0, 0, 0], 3, [False, False, True]) == [0, 2]      # a forced frame stays
    assert recognition.dedup([0, 0], [-1, -1], 0) == [0]            # signed 64-bit hashes (stored as BIGINT) compare correctly


def test_decision_rule_is_applied_in_one_place():
    c = lambda n, k: recognition.Candidate("s", "S", "e", 1, 1, f"sc{n}", n, 0.0, .9, k)
    assert recognition.decide([c(1, 60), c(2, 20)])[0] == "recognised"
    assert recognition.decide([c(1, 40), c(2, 30)])[0] == "ambiguous"        # not 2x ahead
    assert recognition.decide([c(1, 25), c(2, 3)])[0] == "ambiguous"         # not enough points to accept, enough to suggest
    out, cands, why = recognition.decide([c(1, 9), c(2, 3)])
    assert out == "unknown" and cands == [] and why
    assert recognition.decide([])[0] == "unknown"


def test_a_dense_scene_cannot_crowd_out_its_rival_from_verification():
    ref = recognition._orb(textured(1))
    mk = lambda scene, n, sim: recognition.Hit(sim, f"{scene}{n}", float(n), scene, recognition.Candidate("s", "S", "e", 1, 1, scene, 1, 0.0, sim), lambda: ref)
    hits = [mk("A", n, .99 - n * .001) for n in range(8)] + [mk("B", 0, .5)]
    ranked = recognition.verify(hits, [ref], rerank=5, per_scene=2)
    assert {c.scene_id for c in ranked} == {"A", "B"}
    assert hits[-1].inliers is not None                                  # B was verified although eight better-cosine frames of A came first
    assert sum(h.inliers is not None for h in hits if h.scene_key == "A") == 2


# ---------------------------------------------------------------- indexing an episode from its video

def make_video(path, shots=2, seconds=3, fps=10):
    w = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (320, 180))
    for s in range(shots):
        base = np.asarray(textured(10 + s, (320, 180)))[..., ::-1].copy()
        for f in range(seconds * fps):
            fr = base.copy()
            if s == 1:                                              # the second shot moves, so its frames are NOT duplicates
                fr = np.roll(fr, f * 6, axis=1)
            w.write(fr)
    w.release()


@pytest.fixture
def with_video(lab, tmp_path):
    w = lab
    f = tmp_path / "v.mp4"
    make_video(f)
    ep = w.episode(w.prod_org, "Indexed", scenes=1)                      # 1 scene, 2 shots: 0-10 and 10-20 (the database times are what is sampled)
    no_index(w.db)
    for s, (a, b) in zip(w.shots(ep), [(0, 3), (3, 6)]):
        s.start, s.end = a, b
    sc = w.scenes(ep)[0]
    sc.start, sc.end = 0, 6
    ep.duration, ep.video_key = 6.0, storage().put_file("private/video/idx_test.mp4", f)
    w.db.commit()
    w.vid = ep
    return w


def frames_of(db, ep):
    db.expire_all()
    return db.scalars(select(M.ReferenceFrame).where(M.ReferenceFrame.episode_id == ep.id).order_by(M.ReferenceFrame.time)).all()


def test_index_frames_builds_a_dense_deduplicated_and_versioned_index(with_video):
    w = with_video
    r = tasks.index_frames(w.vid.id, every=1.0, hamming=3)
    rows = frames_of(w.db, w.vid)
    assert r["frames"] == len(rows) and r["duplicates_dropped"] > 0 and r["sampled"] > r["frames"]
    static = [x for x in rows if x.time < 3]
    moving = [x for x in rows if x.time >= 3]
    assert len(static) == 2 and 1.5 in [x.time for x in static]        # a still shot needs one frame, plus the exact middle one (where boxes are drawn), never dropped
    assert len(moving) >= 4                                            # a moving one needs many
    assert {x.embedding_model for x in rows} == {recognition.index_version(1.0)} and recognition.index_version(1.0).startswith(ai.FRAME_VERSION + "|")
    assert all(x.phash is not None and storage().exists(x.image_key) for x in rows)
    assert all(recognition._orb_file(x.image_key).exists() for x in rows)       # keypoints cached at index time
    again = tasks.index_frames(w.vid.id, every=0.5, hamming=-1)               # a rebuild REPLACES the index
    rows2 = frames_of(w.db, w.vid)
    assert len(rows2) == again["frames"] > len(rows) and {x.embedding_model for x in rows2} == {recognition.index_version(0.5)}


def test_index_needs_a_video_and_shots(lab):
    w = lab
    no_index(w.db)
    with pytest.raises(Exception, match="video"):
        tasks.index_frames(w.ep.id)
    assert frames_of(w.db, w.ep) == []


def test_index_episode_is_a_job_and_replaces_frames(with_video):
    w = with_video
    assert "index_episode" in tasks.HANDLERS
    j = jobs.enqueue(w.db, "index_episode", episode_id=w.vid.id, payload={"every_seconds": 1.0})
    w.db.commit()
    assert jobs.run_one("w")
    w.db.expire_all()
    j = w.db.get(M.Job, j.id)
    assert j.status == "done" and j.result["frames"] == len(frames_of(w.db, w.vid)) and j.result["every_seconds"] == 1.0


def test_dense_index_recognises_a_moment_that_was_never_indexed(with_video, monkeypatch):
    w = with_video
    tasks.index_frames(w.vid.id, every=1.0, hamming=3)
    w.vid.status = "published"
    w.db.commit()
    monkeypatch.setattr(recognition, "ref_orb", recognition.ref_orb)
    cap = cv2.VideoCapture(str(storage().local(w.vid.video_key)))
    cap.set(cv2.CAP_PROP_POS_MSEC, 4350)                              # not a sampled instant
    ok, fr = cap.read()
    d = recognition.diagnose(w.db, Image.fromarray(fr[..., ::-1]), w.vid.id, include_unpublished=True)
    assert d["outcome"] == "recognised" and abs(d["estimated_time"] - 4.35) < 1.2


# ---------------------------------------------------------------- recognition lab

def test_recognition_lab_explains_every_step(lab):
    w = lab
    pics = [textured(i) for i in range(4)]
    add_frames(w, w.ep, pics)                                           # NOT published: the lab still sees it
    r = post(w.c, "/recognition", w.op, w, files={"image": ("a.jpg", jpg_of(pics[2]))})
    assert r.status_code == 200
    d = r.json()
    assert d["outcome"] == "recognised" and d["decision"]["top_matched_points"] >= recognition.ACCEPT_INLIERS and d["decision"]["reason"]
    assert d["candidates"][0]["scene_number"] == 2 and d["estimated_time"] is not None
    assert d["decision"]["rule"]["accept_matched_points"] == recognition.ACCEPT_INLIERS
    t = d["top_frames"][0]
    assert {"episode_id", "scene_number", "time", "cosine", "matched_points"} <= set(t) and t["scene_number"] == 2
    assert d["preprocess"]["views"][-1]["kind"] == "whole" and d["preprocess"]["input_size"] == [640, 360]
    assert {"preprocess", "embed", "search", "verify", "total"} <= set(d["timings_ms"])
    assert d["frames_searched"] == 4 and d["searched"].startswith("all episodes")
    # public scan of the same photo: unpublished content stays invisible there
    assert w.c.post("/api/v1/scans", files={"image": ("a.jpg", jpg_of(pics[2]))}).json()["outcome"] == "unknown"
    # restricting to published episodes
    assert post(w.c, "/recognition", w.op, w, files={"image": ("a.jpg", jpg_of(pics[2]))}, data={"published_only": "true"}).json()["outcome"] == "unknown"


def test_recognition_lab_reports_the_rectified_screen(lab):
    w = lab
    pics = [textured(i) for i in range(4)]
    add_frames(w, w.ep, pics)
    a = np.asarray(pics[1])[..., ::-1]
    room = np.full((720, 1000, 3), 25, np.uint8)
    q = np.float32([[150, 120], [860, 70], [880, 560], [130, 520]])
    cv2.warpPerspective(a, cv2.getPerspectiveTransform(np.float32([[0, 0], [640, 0], [640, 360], [0, 360]]), q), (1000, 720), room, borderMode=cv2.BORDER_TRANSPARENT)
    d = post(w.c, "/recognition", w.op, w, files={"image": ("a.jpg", jpg_of(Image.fromarray(room[..., ::-1])))}).json()
    s = d["preprocess"]["screens"]
    assert s and len(s[0]["quad"]) == 4 and s[0]["rectified_jpeg"].startswith("data:image/jpeg;base64,")
    assert d["outcome"] == "recognised" and d["candidates"][0]["scene_number"] == 1


def test_recognition_lab_unknown_and_bad_input(lab):
    w = lab
    add_frames(w, w.ep, [textured(i) for i in range(4)])
    d = post(w.c, "/recognition", w.op, w, files={"image": ("a.jpg", jpg_of(textured(99)))}).json()
    assert d["outcome"] == "unknown" and d["candidates"] == [] and d["decision"]["reason"] and d["estimated_time"] is None
    assert post(w.c, "/recognition", w.op, w, files={"image": ("a.txt", b"nope")}).status_code in (415, 422)
    assert post(w.c, "/recognition", w.op, w, files={"image": ("a.jpg", jpg_of(textured(1)))}, data={"episode_id": "00000000-0000-0000-0000-000000000000"}).status_code == 404


# ---------------------------------------------------------------- index health and rebuild

def test_index_health_lists_coverage_versions_and_failures(with_video):
    w = with_video
    add_frames(w, w.ep, [textured(i) for i in range(4)])                # old scheme: one frame per shot, plain model version
    tasks.index_frames(w.vid.id, every=1.0)
    w.db.add(M.Job(kind="index_episode", status="failed", episode_id=w.ep.id, error="boom"))
    w.db.commit()
    h = w.c.get("/api/v1/labs/index-health", headers=w.headers(w.op)).json()
    by = {e["episode_id"]: e for e in h["episodes"]}
    old, new = by[w.ep.id], by[w.vid.id]
    assert old["frames"] == 4 and old["coverage_seconds_per_frame"] == 10.0 and old["up_to_date"] is False and any("older" in p for p in old["problems"])
    assert new["up_to_date"] is True and new["coverage_seconds_per_frame"] < 2 and new["largest_gap_s"] <= 3.1 and new["problems"] == []
    assert new["model_versions"] == {recognition.index_version(): new["frames"]}
    assert h["index_version"] == recognition.index_version() and h["totals"]["frames"] == old["frames"] + new["frames"]
    assert [f["error"] for f in h["failed_jobs"]] == ["boom"]


def test_index_health_flags_an_episode_with_no_index(lab):
    no_index(lab.db)
    h = lab.c.get("/api/v1/labs/index-health", headers=lab.headers(lab.op)).json()
    [e] = h["episodes"]
    assert e["frames"] == 0 and e["problems"] and h["totals"]["episodes_without_index"] == 1


def test_rebuild_queues_one_job_and_audits(with_video):
    w = with_video
    r = post(w.c, f"/index/{w.vid.id}?every_seconds=2&dedup_hamming=4", w.op, w)
    assert r.status_code == 202 and r.json()["kind"] == "index_episode" and r.json()["payload"] == {"every_seconds": 2.0, "dedup_hamming": 4}
    assert post(w.c, f"/index/{w.vid.id}", w.op, w).json()["job_id"] == r.json()["job_id"]       # one waiting job per episode
    assert w.db.scalar(select(M.AuditLog.id).where(M.AuditLog.action == "index.rebuild_requested")) is not None
    assert post(w.c, "/index/00000000-0000-0000-0000-000000000000", w.op, w).status_code == 404
    assert post(w.c, f"/index/{w.ep.id}", w.op, w).status_code == 409                         # no video
    assert post(w.c, f"/index/{w.vid.id}?every_seconds=0.01", w.op, w).status_code == 422


# ---------------------------------------------------------------- similarity

@pytest.fixture
def shop(lab, jpg):
    w = lab
    im = Image.open(io.BytesIO(jpg))
    crop = ai.crop(im, [.2, .2, .8, .9])
    v = ai.embed_products([crop])[0]
    w.near = w.product(w.br, "Near shirt", vec=v)
    w.shoes = w.product(w.br, "Near shoes", "sneakers", vec=v)
    w.far = w.product(w.br, "Far shirt", vec=np.eye(512)[400])
    key, h = imaging.store_public(crop, "product")
    i = w.db.scalar(select(M.ProductImage).where(M.ProductImage.product_id == w.near.id))
    i.storage_key, i.sha256 = key, h
    w.db.commit()
    w.jpg, w.crop = jpg, crop
    return w


def sim(w, who=None, **data):
    files = {"image": ("a.jpg", w.jpg)} if "occurrence_id" not in data else None
    return post(w.c, "/similarity", who or w.op, w, files=files, data=data)


def test_similarity_lab_ranks_with_type_rule_and_reports_everything(shop):
    w = shop
    r = sim(w, type="shirt", label="Shirt").json()
    assert [x["product"]["title"] for x in r["results"]] == ["Near shirt"]               # sneakers are the same picture but the wrong kind; far shirt is under the floor
    x = r["results"][0]
    assert x["label"] == "Similar" and x["tier"] == "strict" and x["rank"] == 1 and x["similarity"] > .95
    assert r["model"] == ai.ACTIVE_PRODUCT_MODEL and r["model_version"] == ai.product_version() and r["is_active_model"] is True
    assert r["candidate_count"] == 2 and {"embed", "search", "total"} <= set(r["latency_ms"]) and r["similarity_floor"] == similar.MIN_SIMILARITY
    u = sim(w, unfiltered="true", min_similarity="-1", k="10").json()
    assert {x["product"]["title"] for x in u["results"]} == {"Near shirt", "Near shoes", "Far shirt"} and u["results"][0]["tier"] == "any"


def test_similarity_lab_filters_by_brand_umbrella_and_hides_unapproved_unless_asked(shop):
    w = shop
    other = w.brand(w.org("brand", "Other Org", w.user("o2@x.co")), "Other")
    w.product(other, "Other shirt", vec=ai.embed_products([w.crop])[0])
    both = sim(w, type="shirt", label="Shirt").json()
    assert {x["product"]["title"] for x in both["results"]} == {"Near shirt", "Other shirt"}
    only = sim(w, type="shirt", label="Shirt", brand_ids=other.id).json()
    assert [x["product"]["title"] for x in only["results"]] == ["Other shirt"] and only["candidate_count"] == 1
    assert sim(w, type="shirt", label="Shirt", umbrella="bottoms").json()["results"] == []
    w.near.moderation = "pending"
    w.db.commit()
    assert "Near shirt" not in {x["product"]["title"] for x in sim(w, type="shirt", label="Shirt").json()["results"]}
    assert "Near shirt" in {x["product"]["title"] for x in sim(w, type="shirt", label="Shirt", include_hidden="true").json()["results"]}


def test_similarity_lab_can_use_another_installed_model_and_refuses_the_rest(shop):
    w = shop
    r = sim(w, type="shirt", label="Shirt", model="openclip-b32", min_similarity="0.3").json()
    assert r["model"] == "openclip-b32" and r["is_active_model"] is False and r["model_version"] == "fake/openclip-b32"
    assert [x["product"]["title"] for x in r["results"]] == ["Near shirt"]              # only the product with a photo on disk can be embedded on the fly
    assert sim(w, model="marqo-fashionsiglip").status_code == 422                      # known but not installed
    assert sim(w, model="no-such-model").status_code == 422
    assert post(w.c, "/similarity", w.op, w, data={}).status_code == 422                # neither image nor occurrence
    assert post(w.c, "/similarity", w.op, w, files={"image": ("a.jpg", w.jpg)}, data={"occurrence_id": w.ep.id}).status_code == 422   # both
    assert post(w.c, "/similarity", w.op, w, data={"occurrence_id": "00000000-0000-0000-0000-000000000000"}).status_code == 404
    assert post(w.c, "/similarity", w.op, w, files={"image": ("a.jpg", w.jpg)}, data={"k": "0"}).status_code == 422


def test_similarity_lab_from_a_detected_object_uses_its_type_and_label(shop):
    w = shop
    inst = w.obj(w.ep, w.shots(w.ep)[:1], "shirt")
    occ = w.db.scalar(select(M.ObjectOccurrence).where(M.ObjectOccurrence.instance_id == inst.id))
    occ.crop_key = imaging.store_public(w.crop, "crop")[0]
    w.db.commit()
    r = post(w.c, "/similarity", w.op, w, data={"occurrence_id": occ.id}).json()
    assert r["query"]["kind"] == "occurrence" and r["query"]["type"] == "shirt" and [x["product"]["title"] for x in r["results"]] == ["Near shirt"]


# ---------------------------------------------------------------- similar.py: model versions

def test_vectors_of_another_model_version_are_never_compared(shop, monkeypatch):
    w = shop
    v = ai.embed_products([w.crop])[0]
    assert [m["product"].title for m in similar.find(w.db, v, "Shirt", "shirt", None)[0]] == ["Near shirt"]
    monkeypatch.setattr(ai, "product_version", lambda model=None: "newer-model")
    assert similar.find(w.db, v, "Shirt", "shirt", None)[0] == []                       # stale rows wait for the re-embed job
    assert similar.reembed_stale(w.db) == [w.br.id]
    monkeypatch.setattr(ai, "product_version", lambda model=None: "fake")
    assert similar.reembed_stale(w.db) == []


def test_stale_embeddings_are_reported_in_index_health(shop, monkeypatch):
    w = shop
    h = w.c.get("/api/v1/labs/index-health", headers=w.headers(w.op)).json()["product_embeddings"]
    assert h["active_model"] == ai.ACTIVE_PRODUCT_MODEL and h["by_version"] == {"fake": 3} and h["stale"] == 0
    monkeypatch.setattr(ai, "product_version", lambda model=None: "other")
    assert w.c.get("/api/v1/labs/index-health", headers=w.headers(w.op)).json()["product_embeddings"]["stale"] == 3


# ---------------------------------------------------------------- changing the model: the re-embed path

def test_reembed_queues_brand_jobs_before_episode_jobs_and_is_operator_only(shop, monkeypatch):
    w = shop
    w.ep.analysis_version = "cfg:openclip/fake"          # analysed with a recorded model id, as real analyses are
    w.db.commit()
    assert w.c.post("/api/v1/labs/similarity/reembed", headers=w.headers(w.stylist)).status_code == 403
    assert w.c.post("/api/v1/labs/similarity/reembed").status_code == 401
    r = w.c.post("/api/v1/labs/similarity/reembed", headers=w.headers(w.op)).json()
    assert r["brands"] == 0 and [j["kind"] for j in r["jobs"]] == ["similar_episode"] * r["episodes"]       # photos are current; the fixture episode predates the model stamp
    monkeypatch.setattr(ai, "product_version", lambda model=None: "openclip/newer-model")
    r = w.c.post("/api/v1/labs/similarity/reembed", headers=w.headers(w.op)).json()
    assert r["model_version"] == "openclip/newer-model" and r["brands"] == 1 and r["episodes"] == 1
    assert [j["kind"] for j in r["jobs"]] == ["embed_brand", "similar_episode"]
    assert w.db.scalar(select(M.AuditLog.id).where(M.AuditLog.action == "similarity.reembed_requested")) is not None
    again = w.c.post("/api/v1/labs/similarity/reembed", headers=w.headers(w.op)).json()
    assert [j["id"] for j in again["jobs"]] == [j["id"] for j in r["jobs"]]                       # still one waiting job per target


def test_similar_episode_job_reembeds_object_crops_with_the_active_model(shop, monkeypatch):
    w = shop
    inst = w.obj(w.ep, w.shots(w.ep)[:1], "shirt")
    occ = w.db.scalar(select(M.ObjectOccurrence).where(M.ObjectOccurrence.instance_id == inst.id))
    occ.crop_key, occ.embedding = imaging.store_public(w.crop, "crop")[0], [0.0] * 511 + [1.0]
    w.ep.analysis_version = "abc123:openclip/fake"
    w.db.commit()
    monkeypatch.setattr(ai, "product_version", lambda model=None: "openclip/fake")
    w.db.add(M.Job(kind="similar_episode", episode_id=w.ep.id))
    w.db.commit()
    assert jobs.run_one("w")
    w.db.expire_all()
    j = w.db.scalar(select(M.Job).where(M.Job.kind == "similar_episode"))
    assert j.status == "done" and j.result["reembedded_crops"] == 0                                # same model: nothing to redo
    assert list(map(float, w.db.get(M.ObjectOccurrence, occ.id).embedding))[-1] == 1.0
    monkeypatch.setattr(ai, "product_version", lambda model=None: "openclip/fake-v2")
    w.db.add(M.Job(kind="similar_episode", episode_id=w.ep.id))
    w.db.commit()
    assert jobs.run_one("w")
    w.db.expire_all()
    j = w.db.scalars(select(M.Job).where(M.Job.kind == "similar_episode").order_by(M.Job.created_at.desc())).first()
    assert j.result["reembedded_crops"] == 1 and j.result["product_model"] == "openclip/fake-v2"
    new = np.asarray(w.db.get(M.ObjectOccurrence, occ.id).embedding)
    assert np.allclose(new, ai.embed_products([Image.open(storage().local(occ.crop_key)).convert("RGB")])[0], atol=1e-4)
    assert w.db.get(M.Episode, w.ep.id).analysis_version == "abc123:openclip/fake-v2"


# ---------------------------------------------------------------- similar.live: request-time, current catalogue

def test_live_reads_the_current_catalogue_not_a_stored_result(shop):
    w = shop
    inst = w.obj(w.ep, w.shots(w.ep)[:2], "shirt")
    occs = w.db.scalars(select(M.ObjectOccurrence).where(M.ObjectOccurrence.instance_id == inst.id)).all()
    v = ai.embed_products([w.crop])[0]
    for o in occs:
        o.embedding = v.tolist()
    w.db.commit()
    ids = [o.id for o in occs]
    first = similar.live(w.db, occurrence_ids=ids, type_id="shirt", label="Shirt")
    assert [r["product_id"] for r in first] == [w.near.id]
    assert first[0]["tier"] == "strict" and first[0]["rank"] == 1 and first[0]["model_version"] == ai.product_version() and first[0]["similarity"] > .99
    fresh = w.product(w.br, "Imported today", vec=v)                               # no reprocessing of the episode
    assert {r["product_id"] for r in similar.live(w.db, occurrence_ids=ids, type_id="shirt", label="Shirt")} == {w.near.id, fresh.id}
    fresh.moderation = "archived"                                                  # gone the moment it is archived or unapproved
    w.near.moderation = "pending"
    w.db.commit()
    assert similar.live(w.db, occurrence_ids=ids, type_id="shirt", label="Shirt") == []
    w.near.moderation = "approved"
    w.near.archived_at = M.utcnow()
    w.db.commit()
    assert similar.live(w.db, vector=v, type_id="shirt", label="Shirt") == []
    assert similar.live(w.db, occurrence_ids=[], vector=v, type_id="shoe-that-does-not-exist") == []
    with pytest.raises(ValueError):
        similar.live(w.db, type_id="shirt")
    assert similar.live(w.db, occurrence_ids=["00000000-0000-0000-0000-000000000000"], type_id="shirt") == []     # no stored vector: nothing, not an error


def test_vectors_from_another_model_are_never_compared_and_are_redone(studio):
    """The Cairo Hour bug: object vectors from ViT-B/32 were compared with FashionCLIP catalogue vectors (same length, other space)."""
    from backend.db import models as M
    from backend.services import jobs, similar, tasks
    from backend.worker import housekeeping
    import backend.worker as W
    w = studio
    o = w.obj(w.ep, w.shots(w.ep)[:1])
    occ = w.db.scalar(select(M.ObjectOccurrence).where(M.ObjectOccurrence.instance_id == o.id))
    occ.embedding = [0.0] * 511 + [1.0]
    w.ep.analysis_version = "cfg:openclip/some-older-model"
    w.db.commit()
    assert not tasks.crops_current(w.ep)
    assert similar.live(w.db, occurrence_ids=[occ.id], type_id=o.type_id, label=o.label) == []
    W._last_housekeeping = 0.0
    housekeeping()
    w.db.expire_all()
    assert w.db.scalar(select(M.Job).where(M.Job.kind == "similar_episode", M.Job.episode_id == w.ep.id, M.Job.status == "queued")) is not None



def test_redescribing_objects_invalidates_cached_similar_answers(shop):
    from backend.services import publication
    w = shop
    before = publication.version(w.db)
    w.db.add(M.Job(kind="similar_episode", episode_id=w.ep.id))
    w.db.commit()
    assert jobs.run_one("w")
    w.db.expire_all()
    assert publication.version(w.db) > before
