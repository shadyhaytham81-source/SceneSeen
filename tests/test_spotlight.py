"""The scanned garment in colour with the rest of the photo in grey."""
import os

os.environ["SUPABASE_URL"] = ""          # tests never touch the real database, whatever .env says

import io

import numpy as np
from PIL import Image

from backend.schemas import Box, DetectedItem
from backend.services.spotlight import KEEP, Spotlight, apart, garment_mask

from .test_backend_stubs import _scan, env  # noqa: F401  (fixtures)

BOX = Box(x=0.25, y=0.25, w=0.5, h=0.5)


def outline(top=16, bottom=48, left=16, right=48):
    o = np.full((64, 64), -9.0, np.float32)
    o[top:bottom, left:right] = 9.0
    return o


class Fake:
    def __init__(self, sure=0.9, broken=False):
        self.sure, self.broken = sure, broken

    def load(self):
        pass

    def outlines(self, im, boxes):
        if self.broken:
            raise RuntimeError("no model")
        return [(outline(), self.sure) for _ in boxes]


def item():
    return DetectedItem(category="shirt", confidence=0.9, box=BOX)


def photo(size=(400, 200)):
    out = io.BytesIO()
    Image.new("RGB", size, (200, 30, 30)).save(out, "JPEG")
    return out.getvalue()


def test_only_the_garment_is_left_open():
    s, i = Spotlight(Fake()), item()
    s.remember("a", photo(), [i])
    im = Image.open(io.BytesIO(s.picture("a", i.id)))
    assert im.size == (400, 200) and im.mode == "RGBA"
    assert im.getpixel((200, 100))[3] == 0                          # the garment: the viewer's own photo shows through
    r, g, b, a = im.getpixel((20, 20))
    assert a == 255 and max(r, g, b) - min(r, g, b) < 6             # the red wall is grey
    assert min(im.getpixel((98, 100))[:3]) > 215                    # a white line just outside the garment


def test_an_outline_stays_in_its_box():
    mask = garment_mask(outline(bottom=64), BOX, 200, 200)          # it ran on into the skirt
    assert mask[100, 100] > 0.9 and mask[170, 100] == 0


def test_a_sweater_gives_the_skirt_back():
    both, skirt, twin = outline(), outline(top=32), outline(top=18)
    sweater, same_skirt, _ = apart([both, skirt, twin])
    assert sweater[20, 30] > 0 and sweater[40, 30] < 0 and (same_skirt == skirt).all()
    assert (apart([both, twin])[0] == both).all()                   # one garment found twice stays whole


def test_specks_and_scraps_are_dropped():
    o = outline()
    o[16:19, 16:48], o[19:21, 16:48], o[16:18, 17:19] = -9, -9, 9
    mask = garment_mask(o, BOX, 640, 640)
    assert mask[400, 300] > 0.9 and mask[160:178, 168:190].max() < 0.5
    assert garment_mask(outline(30, 32, 30, 32), BOX, 200, 200) is None


def test_no_picture_when_unsure_broken_or_forgotten():
    i = item()
    for fake in (Fake(sure=0.3), Fake(broken=True)):
        s = Spotlight(fake)
        s.remember("a", photo(), [i])
        assert s.picture("a", i.id) is None
    s = Spotlight(Fake())
    for n in range(KEEP + 1):
        s.remember(str(n), photo((40, 20)), [i])
    assert s.picture("0", i.id) is None and s.picture(str(KEEP), i.id)


def test_the_app_gets_the_picture_or_a_404(env):
    from backend import deps
    from backend.main import app

    client, *_ = env
    svc = app.dependency_overrides[deps.get_scan_service]()
    sid = _scan(client)
    iid = client.get(f"/scans/{sid}/results").json()["items"][0]["item"]["id"]
    assert client.get(f"/scans/{sid}/items/{iid}/spotlight").status_code == 404
    svc.spotlight = Spotlight(Fake())
    svc.spotlight.remember(sid, photo(), [DetectedItem(id=iid, category="dress", confidence=0.9, box=BOX)])
    r = client.get(f"/scans/{sid}/items/{iid}/spotlight")
    assert r.status_code == 200 and r.headers["content-type"] == "image/webp" and "private" in r.headers["cache-control"]
    assert client.get("/scans/nope/items/x/spotlight").status_code == 404
