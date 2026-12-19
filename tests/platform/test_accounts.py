"""One account system: profile pictures, and administrators recorded as such when they act outside their memberships."""
from sqlalchemy import select

from backend.db.models import AuditLog
from .conftest import photo


def test_avatar_upload_signed_and_removed(client, world):
    u = world.user("pic@x.co")
    h = world.headers(u)
    assert client.get("/api/v1/me", headers=h).json()["avatar_url"] is None
    r = client.put("/api/v1/me/avatar", headers=h, files={"image": ("a.png", photo(size=(500, 300), fmt="PNG"), "image/png")})
    assert r.status_code == 200, r.text
    url = r.json()["avatar_url"]
    assert "/files/private/avatars/" in url and "s=" in url
    img = client.get(url[url.index("/api/v1/"):])
    assert img.status_code == 200 and img.headers["content-type"] == "image/jpeg"
    from PIL import Image
    import io
    assert Image.open(io.BytesIO(img.content)).size == (256, 256)             # square crop, no metadata kept
    assert client.put("/api/v1/me/avatar", headers=h, files={"image": ("a.txt", b"not an image", "text/plain")}).status_code in (400, 415)
    assert client.delete("/api/v1/me/avatar", headers=h).json()["avatar_url"] is None


def test_avatar_needs_sign_in(client):
    assert client.put("/api/v1/me/avatar", files={"image": ("a.png", photo(fmt="PNG"), "image/png")}).status_code == 401


def test_admin_action_outside_membership_is_recorded(client, world, db):
    owner = world.user("owner@x.co")
    o = world.org("production", "Prod A", owner=owner)
    admin = world.user("boss@x.co", role="admin")
    for who, as_admin in ((admin, True), (owner, None)):
        r = client.post("/api/v1/studio/shows", headers=world.headers(who), json={"org_id": o.id, "title": f"Show by {who.email}", "kind": "series"})
        assert r.status_code == 201, r.text
        row = db.scalar(select(AuditLog).where(AuditLog.action == "show.created", AuditLog.actor_id == who.id))
        assert row.detail.get("as_admin") is as_admin
