"""The graduation workflow with the REAL models on the openly licensed demo film. Slow; needs data/synthetic/synthetic_tos.mp4
(python scripts/make_synthetic.py) and model weights. Uses its own database and storage."""
import io
from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from sqlalchemy import select

from backend.db import models as M
from backend.services import jobs
from backend.services.storage import storage

ROOT = Path(__file__).resolve().parents[2]
VIDEO = ROOT / "data/synthetic/synthetic_tos.mp4"
pytestmark = [pytest.mark.slow, pytest.mark.skipif(not VIDEO.exists(), reason="demo video not built")]


def jpg(im):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=88)
    return {"image": ("a.jpg", b.getvalue(), "image/jpeg")}


def photo_of_screen(im, angle=.06):
    import cv2
    a = np.asarray(im)[..., ::-1]
    h, w = a.shape[:2]
    W, H = 1280, 960
    sw = W * .75
    sh = sw * h / w
    x, y = (W - sw) / 2, (H - sh) / 2
    q = np.float32([[x, y], [W - x, y + sh * angle * 2], [W - x - sw * angle, H - y], [x + sw * angle, H - y - sh * angle]])
    room = np.full((H, W, 3), 45, np.uint8)
    cv2.warpPerspective(a, cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), q), (W, H), room, borderMode=cv2.BORDER_TRANSPARENT)
    return Image.fromarray(cv2.GaussianBlur(room, (0, 0), .8)[..., ::-1])


def test_graduation_workflow(studio, client, db):
    w, api = studio, "/api/v1"
    P, S, V, B = (w.headers(x) for x in (w.producer, w.stylist, w.verifier, w.partner))
    # 1. a brand catalogue is imported (photo uploaded through the API)
    csv = "title,category,price,product_url\nBrown leather jacket,jacket,1800,https://shop.example/jacket\n".encode()
    assert client.post(f"{api}/brand/{w.br.id}/imports", headers=B, data={"format": "template"}, files={"file": ("c.csv", csv)}).json()["created"] == 1
    pid = client.get(f"{api}/brand/{w.br.id}/products?q=leather", headers=B).json()["items"][0]["id"]
    # 2-3. an authorised video is uploaded and processed
    ep = w.episode(w.prod_org, "Tears", rights=(), status="draft")
    for x in db.scalars(select(M.Scene).where(M.Scene.episode_id == ep.id)):
        db.delete(x)
    for x in db.scalars(select(M.Shot).where(M.Shot.episode_id == ep.id)):
        db.delete(x)
    db.commit()
    e = f"{api}/studio/episodes/{ep.id}"
    assert client.put(f"{e}/video?filename=tos.mp4", headers=P, content=VIDEO.read_bytes()).json()["error"]["code"] == "rights_missing"
    for s in ("analyse", "publish"):
        client.put(f"{e}/rights/{s}", headers=P, json={"grantor": "Blender Foundation", "reference": "CC BY 3.0"})
    assert client.put(f"{e}/video?filename=tos.mp4", headers=P, content=b"not a video").status_code == 415
    assert client.put(f"{e}/video?filename=tos.mp4", headers=P, content=VIDEO.read_bytes()).json()["duration"] > 100
    client.post(f"{e}/analyse", headers=P)
    while jobs.run_one("t"):
        pass
    st = client.get(e, headers=P).json()
    assert st["status"] == "review" and st["job"]["status"] == "done", st["job"]
    tl = client.get(e + "/timeline", headers=P).json()
    objs = client.get(e + "/objects?limit=200", headers=P).json()["items"]
    assert len(tl["scenes"]) >= 3 and len(tl["shots"]) >= 30 and objs
    # two objects of one kind seen in the same frame are two instances
    seen = {}
    for o in objs:
        for oc in client.get(f"{e}/objects/{o['id']}", headers=P).json()["occurrences"]:
            if oc["observed"]:
                k = (o["id"], oc["shot_id"])
                assert k not in seen
                seen[k] = 1
    # 4. the stylist identifies, a verifier approves
    o = max((x for x in objs if x["crop_url"]), key=lambda x: x["detection_confidence"])
    crop = Image.open(io.BytesIO(client.get(o["crop_url"].replace("http://testserver", "")).content))
    client.post(f"{api}/brand/{w.br.id}/products/{pid}/images", headers=B, files=jpg(crop.resize((crop.width * 3, crop.height * 3))))
    while jobs.run_one("t"):
        pass
    p = client.post(f"{e}/objects/{o['id']}/placements", headers=S, json={"product_id": pid, "evidence_kind": "stylist", "evidence": "Wardrobe sheet"}).json()
    assert client.post(f"{api}/studio/placements/{p['id']}/approve", headers=V, json={}).status_code == 200
    # 5. published
    assert client.post(f"{e}/publish", headers=P).json()["counts"]["exact"] == 1
    # 6-7. a viewer photographs the screen at another instant of that shot
    shot = next(s for s in tl["shots"] if s["id"] == o["shot_ids"][0])
    rf = db.scalar(select(M.ReferenceFrame).where(M.ReferenceFrame.shot_id.in_(o["shot_ids"])))
    from sceneseen.commercial.frames import extract_frame
    from backend.settings import get_settings
    sh = db.get(M.Shot, rf.shot_id)
    tmp = get_settings().var_dir / "q.jpg"
    extract_frame(VIDEO, sh.start + .25 * (sh.end - sh.start), 1280, tmp)
    r = client.post(f"{api}/scans", files=jpg(photo_of_screen(Image.open(tmp).convert("RGB")))).json()
    assert r["outcome"] == "recognised" and r["episode"]["id"] == ep.id, r
    exact = [x for x in r["scene"]["objects"] if x["exact"]]
    assert [x["exact"]["product"]["id"] for x in exact] == [pid]        # 8. exact …
    assert all(m["label"] == "Similar" for i in r["detected_items"] for m in i["similar"])      # … and similar
    noise = Image.fromarray(np.random.default_rng(1).integers(0, 255, (360, 640, 3), np.uint8))
    assert client.post(f"{api}/scans", files=jpg(noise)).json()["outcome"] == "unknown"
    # 9. the shop link, 10. the brand's report
    assert client.get(f"/r/{pid}?e={ep.id}&l=exact&s=mobile", follow_redirects=False).status_code == 302
    rep = client.get(f"{api}/brand/{w.br.id}/report", headers=B).json()
    assert rep["engagement"]["store_click"] == 1 and rep["engagement_exact"]["store_click"] == 1 and rep["observed_screen_time"][0]["seconds"] > 0
    # analysing again uses the caches and keeps the human work
    client.post(f"{e}/analyse", headers=P)
    while jobs.run_one("t"):
        pass
    assert client.get(f"{e}/objects/{o['id']}", headers=P).json()["placement"]["status"] == "approved"
    n2 = client.get(e + "/objects?limit=200", headers=P).json()["total"]
    assert n2 == len(objs), "a second analysis must not duplicate objects"
    assert storage().exists(db.scalar(select(M.Episode.video_key).where(M.Episode.id == ep.id)))
