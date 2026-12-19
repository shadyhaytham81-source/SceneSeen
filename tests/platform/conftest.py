"""Real PostgreSQL + pgvector (embedded). One database per run, emptied before each test. AI models are replaced by
small deterministic fakes unless a test is marked `slow`."""
import io
import os
import tempfile

import numpy as np
import pytest

_tmp = tempfile.mkdtemp(prefix="sceneseen-test-", dir="/tmp")
os.environ.update(SCENESEEN_VAR=_tmp, DATABASE_URL="", SCENESEEN_ENV="development", RATE_LIMIT="0", JWT_SECRET="t" * 48, AUTH_PROVIDER="local",
                  WEB_URL="http://localhost:3000", API_URL="http://testserver", SCENESEEN_AI="on")

from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402
from sqlalchemy import select, text  # noqa: E402

from backend import auth as A  # noqa: E402
from backend.db import models as M  # noqa: E402
from backend.db import session as DB  # noqa: E402
from backend.main import app  # noqa: E402
from backend.services import ai  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def _db():
    import pgserver
    import shutil
    DB.migrate()
    yield
    DB.engine().dispose()
    pgserver.get_server(_tmp + "/pg").cleanup()          # stop it, then leave nothing on disk
    shutil.rmtree(_tmp, ignore_errors=True)


@pytest.fixture(autouse=True)
def clean(_db):
    names = ", ".join(f'"{t.name}"' for t in reversed(M.Base.metadata.sorted_tables))
    with DB.engine().begin() as c:
        c.execute(text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))


@pytest.fixture
def db():
    s = DB.factory()()
    yield s
    s.rollback()
    s.close()


@pytest.fixture
def client():
    return TestClient(app, raise_server_exceptions=True)


PASSWORD = "correct horse battery"
_HASH = A.hash_password(PASSWORD)


class World:
    """Builds people, organisations and content directly in the database."""

    def __init__(self, db, client):
        self.db, self.client = db, client

    def user(self, email, role="viewer", active=True):
        u = M.User(email=email, name=email.split("@")[0], password_hash=_HASH, role=role, active=active)
        self.db.add(u)
        self.db.commit()
        return u

    def headers(self, user):
        from backend.settings import get_settings
        return {"Authorization": "Bearer " + A.access_token(user, get_settings())}

    def org(self, kind, name, owner=None, status="approved", role="owner"):
        o = M.Organization(kind=kind, name=name, slug=name.lower().replace(" ", "-"), status=status)
        self.db.add(o)
        self.db.flush()
        if owner:
            self.db.add(M.Membership(user_id=owner.id, org_id=o.id, role=role))
        self.db.commit()
        return o

    def join(self, user, org, role="member"):
        self.db.add(M.Membership(user_id=user.id, org_id=org.id, role=role))
        self.db.commit()

    def brand(self, org, name="Nile"):
        b = M.Brand(org_id=org.id, name=name, slug=name.lower())
        self.db.add(b)
        self.db.commit()
        return b

    def product(self, brand, title="White shirt", ptype="shirt", vec=None, **kw):
        kw.setdefault("url", "https://shop.example/p")
        p = M.Product(brand_id=brand.id, source_id=title, title=title, product_type=ptype, umbrella="tops", colors=[], **kw)
        self.db.add(p)
        self.db.flush()
        if vec is not None:
            self.db.add(M.ProductImage(product_id=p.id, embedding=list(map(float, vec)), embedding_model="fake"))
        self.db.commit()
        return p

    def episode(self, org, title="Layali", number=1, scenes=2, rights=("analyse", "publish"), status="review", indexed=True):
        sh = self.db.scalar(select(M.Show).where(M.Show.title == title)) or M.Show(org_id=org.id, title=title, slug=title.lower())
        self.db.add(sh)
        self.db.flush()
        se = self.db.scalar(select(M.Season).where(M.Season.show_id == sh.id)) or M.Season(show_id=sh.id, number=1)
        self.db.add(se)
        self.db.flush()
        e = M.Episode(season_id=se.id, number=number, status=status, duration=scenes * 20.0, analysis_version="v")
        self.db.add(e)
        self.db.flush()
        for s in rights:
            self.db.add(M.RightsGrant(episode_id=e.id, scope=s, grantor="Test producer", reference="Contract 1"))
        for n in range(scenes):
            sc = M.Scene(episode_id=e.id, number=n + 1, start=n * 20.0, end=n * 20.0 + 20)
            self.db.add(sc)
            self.db.flush()
            for k in range(2):
                self.db.add(M.Shot(episode_id=e.id, scene_id=sc.id, index=n * 2 + k, start=n * 20 + k * 10.0, end=n * 20 + k * 10 + 10.0))
        if indexed and status not in ("draft", "processing"):
            # an analysed episode always has a recognition index (publishing refuses one without); placeholder rows that no search
            # can return (no embedding) and that are never the frame a box is drawn on (far from every shot)
            self.db.flush()
            for sh_ in self.db.scalars(select(M.Shot).where(M.Shot.episode_id == e.id)):
                self.db.add(M.ReferenceFrame(episode_id=e.id, shot_id=sh_.id, time=1e6, image_key="private/frame/none.jpg"))
        self.db.commit()
        return e

    def shots(self, e):
        return self.db.scalars(select(M.Shot).where(M.Shot.episode_id == e.id).order_by(M.Shot.index)).all()

    def scenes(self, e):
        return self.db.scalars(select(M.Scene).where(M.Scene.episode_id == e.id).order_by(M.Scene.number)).all()

    def obj(self, e, shots, type_id="shirt", category="fashion", label="Shirt", **kw):
        i = M.ObjectInstance(episode_id=e.id, type_id=type_id, label=label, category=category, relevance=.7, **kw)
        self.db.add(i)
        self.db.flush()
        for s in shots:
            self.db.add(M.ObjectOccurrence(episode_id=e.id, instance_id=i.id, shot_id=s.id, start=s.start, end=s.end, box=[.1, .1, .5, .9], detection_score=.6,
                                           machine_key=f"k{i.id[:8]}:{s.index}"))
        self.db.commit()
        return i


@pytest.fixture
def world(db, client):
    return World(db, client)


@pytest.fixture
def studio(world):
    """A production with an owner, a stylist, a verifier and a brand with one product."""
    w = world
    w.admin, w.verifier = w.user("admin@x.co", "admin"), w.user("ver@x.co", "verifier")
    w.producer, w.stylist, w.outsider = w.user("prod@x.co"), w.user("sty@x.co"), w.user("out@x.co")
    w.prod_org = w.org("production", "Delta Films", w.producer)
    w.join(w.stylist, w.prod_org, "stylist")
    w.other_org = w.org("production", "Other Films", w.outsider)
    w.partner = w.user("brand@x.co")
    w.brand_org = w.org("brand", "Nile Org", w.partner)
    w.br = w.brand(w.brand_org)
    w.prod = w.product(w.br)
    w.ep = w.episode(w.prod_org)
    return w


def photo(color=(200, 30, 30), size=(640, 360), fmt="JPEG"):
    im = Image.new("RGB", size, color)
    d = ImageDraw.Draw(im)
    for k in range(12):
        d.rectangle([k * 50, 10 + (k * 37) % 200, k * 50 + 30, 10 + (k * 37) % 200 + 40], fill=((k * 40) % 255, (k * 90) % 255, 120))
    b = io.BytesIO()
    im.save(b, fmt)
    return b.getvalue()


@pytest.fixture
def jpg():
    return photo()


@pytest.fixture
def fake_ai(monkeypatch):
    """Deterministic stand-ins: an image's vector depends only on its content."""
    def vec(im, n):
        a = np.asarray(im.convert("RGB").resize((8, 8)), np.float32).ravel() - 128
        v = np.zeros(n, np.float32)
        v[:192] = a
        v[n - 1] = 1
        return v / np.linalg.norm(v)
    monkeypatch.setattr(ai, "embed_products", lambda ims: np.stack([vec(i, 512) for i in ims]))
    monkeypatch.setattr(ai, "embed_frames", lambda ims, batch=16: np.stack([vec(i, 384) for i in ims]))
    monkeypatch.setattr(ai, "detect_objects", lambda im: [dict(type_id="shirt", label="Shirt", category="fashion", score=.7, box=[.2, .2, .8, .9], color=None)])
    monkeypatch.setattr(ai, "garment_crop", lambda im, t: (im, None))
    monkeypatch.setattr(ai, "product_version", lambda: "fake")
    return ai


# ---------------------------------------------------------------- operator workspace helpers

@pytest.fixture
def ops(studio):
    """`studio` plus an operator, and `w.call(method, path, who=operator, **kw)` against /api/v1/ops."""
    w = studio
    w.operator = w.user("op@x.co", "operator")

    CONTENT = ("/ops/shows", "/ops/episodes", "/ops/uploads", "/ops/organizations", "/ops/me")      # operator routes; the rest is Control (admin)

    def call(method, path, who=None, **kw):
        who = who or (w.operator if path.startswith(CONTENT) else w.admin)
        h = w.headers(who) | kw.pop("headers", {})
        return w.client.request(method, "/api/v1" + path, headers=h, **kw)
    w.call = call
    return w


@pytest.fixture(scope="session")
def make_video(tmp_path_factory):
    """Tiny real videos (FFmpeg test pattern) in any container; `colour` makes the bytes differ."""
    import subprocess
    from sceneseen.media import ffmpeg_exe
    d = tmp_path_factory.mktemp("videos")

    def make(ext="mp4", colour="red", seconds=1) -> bytes:
        f = d / f"{colour}{seconds}.{ext}"
        if not f.exists():
            subprocess.run([ffmpeg_exe(), "-v", "error", "-y", "-f", "lavfi", "-i", f"color=c={colour}:size=160x90:rate=10:duration={seconds}",
                            "-pix_fmt", "yuv420p", str(f)], check=True)
        return f.read_bytes()
    return make


def live_similar(w, inst, prod, model="fake"):
    """Make `prod` a live Similar candidate of `inst`: same vector on the object's appearances and on a catalogue image (needs the fake_ai fixture)."""
    v = [1.0] + [0.0] * 511
    for occ in w.db.scalars(select(M.ObjectOccurrence).where(M.ObjectOccurrence.instance_id == inst.id)):
        occ.embedding = v
    w.db.add(M.ProductImage(product_id=prod.id, embedding=v, embedding_model=model))
    w.db.commit()


def no_index(db):
    """Remove the placeholder recognition index that `episode()` gives analysed episodes (for tests about the index itself)."""
    from sqlalchemy import delete
    db.execute(delete(M.ReferenceFrame))
    db.commit()
