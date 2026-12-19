"""Failures must be explained and must reach browsers: 503 ai_unavailable for model-load problems, CORS on 500s, /ready tells about recognition."""
from tests.platform.conftest import no_index
import os

from backend.services import recognition

ORIGIN = "http://localhost:3000"


def scan(client, jpg):
    return client.post("/api/v1/scans", files={"image": ("a.jpg", jpg)}, headers={"Origin": ORIGIN})


def test_model_load_failure_in_the_scan_path_is_a_503_with_a_code(studio, client, fake_ai, jpg, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("Failed to download weights for tag 'laion2b'")
    monkeypatch.setattr(recognition, "recognise", boom)
    r = scan(client, jpg)
    assert r.status_code == 503 and r.json()["error"]["code"] == "ai_unavailable" and "weights" not in r.text
    assert r.headers["access-control-allow-origin"] == ORIGIN


def test_a_500_carries_cors_headers_and_leaks_nothing(studio, client, fake_ai, jpg, monkeypatch):
    def boom(*a, **k):
        raise ValueError("secret internal detail")
    monkeypatch.setattr(recognition, "recognise", boom)
    from fastapi.testclient import TestClient
    from backend.main import app
    r = scan(TestClient(app, raise_server_exceptions=False), jpg)
    assert r.status_code == 500 and r.json()["error"]["code"] == "internal" and "secret" not in r.text and r.json()["error"]["request_id"]
    assert r.headers["access-control-allow-origin"] == ORIGIN and r.headers["vary"] == "Origin"
    other = TestClient(app, raise_server_exceptions=False).post("/api/v1/scans", files={"image": ("a.jpg", jpg)}, headers={"Origin": "http://evil.example"})
    assert other.status_code == 500 and "access-control-allow-origin" not in other.headers          # only allowed origins


def test_ready_reports_the_recognition_index(studio, client, db):
    no_index(db)
    r = client.get("/ready").json()
    assert r["status"] == "ready" and r["recognition"]["reference_frames"] == 0 and r["recognition"]["index_available"] is False
    assert set(r["recognition"]) >= {"enabled", "models_loadable", "weights_found", "hf_home"}
    from backend.db import models as M
    s = studio.shots(studio.ep)[0]
    db.add(M.ReferenceFrame(episode_id=studio.ep.id, shot_id=s.id, time=0, image_key="private/frame/aa/x.jpg", embedding=[0.0] * 383 + [1.0]))
    db.commit()
    assert client.get("/ready").json()["recognition"]["index_available"] is True


def test_local_model_cache_is_the_default_when_it_exists():
    from pathlib import Path
    if (Path.home() / ".cache" / "sceneseen-hf").is_dir() and not os.environ.get("HF_HOME_FROM_TEST"):
        assert os.environ.get("HF_HOME")


def test_an_episode_without_a_recognition_index_or_still_analysing_cannot_be_published(studio, client):
    """Publishing promises that viewers can scan it: before the index exists (or while analysis runs) it is refused."""
    from sqlalchemy import delete

    from backend.db import models as M
    w = studio
    e = w.episode(w.prod_org, title="No index yet", number=7)
    w.db.execute(delete(M.ReferenceFrame).where(M.ReferenceFrame.episode_id == e.id))
    w.db.commit()
    r = client.post(f"/api/v1/studio/episodes/{e.id}/publish", headers=w.headers(w.producer))
    assert r.status_code == 409 and r.json()["error"]["code"] == "index_missing"
    w.db.add(M.ReferenceFrame(episode_id=e.id, shot_id=w.shots(e)[0].id, time=1.0, image_key="k"))
    w.db.add(M.Job(kind="index_episode", episode_id=e.id, status="running"))
    w.db.commit()
    r = client.post(f"/api/v1/studio/episodes/{e.id}/publish", headers=w.headers(w.producer))
    assert r.status_code == 409 and r.json()["error"]["code"] == "analysis_running"


def test_a_client_can_name_its_request_for_tracing(client):
    assert client.get("/health", headers={"x-request-id": "scan1a2b3c4d"}).headers["x-request-id"] == "scan1a2b3c4d"
    assert client.get("/health", headers={"x-request-id": "bad id; drop table"}).headers["x-request-id"] != "bad id; drop table"


def test_a_gif_product_photo_is_accepted_as_its_first_frame():
    import io

    from PIL import Image

    from backend.services import imaging
    b = io.BytesIO()
    Image.new("RGB", (80, 60), "red").save(b, "GIF")
    im = imaging.decode(b.getvalue())
    assert im.mode == "RGB" and im.size == (80, 60) and imaging.jpeg(im)[:2] == b"\xff\xd8"
