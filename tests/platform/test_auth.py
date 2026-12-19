import time

import jwt
import pytest

from backend.settings import get_settings
from .conftest import PASSWORD

REG = {"email": "New@User.co", "password": PASSWORD, "name": "New"}


def test_register_login_me(client):
    r = client.post("/api/v1/auth/register", json=REG)
    assert r.status_code == 201 and r.json()["user"]["email"] == "new@user.co" and r.json()["user"]["role"] == "viewer"
    assert client.post("/api/v1/auth/register", json=REG).status_code == 409
    r = client.post("/api/v1/auth/login", json={"email": "new@user.co", "password": PASSWORD})
    me = client.get("/api/v1/me", headers={"Authorization": "Bearer " + r.json()["access_token"]}).json()
    assert me["email"] == "new@user.co"
    assert client.post("/api/v1/auth/login", json={"email": "new@user.co", "password": "wrong password"}).status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "no@user.co", "password": "wrong password"}).status_code == 401


def test_role_cannot_be_supplied_by_the_client(client, world):
    assert client.post("/api/v1/auth/register", json=REG | {"role": "admin"}).status_code == 422
    u = world.user("v@x.co")
    h = world.headers(u) | {"X-User-Role": "admin", "X-User-Id": "someone"}
    assert client.get("/api/v1/admin/users", headers=h).status_code == 403
    assert client.get("/api/v1/admin/users", headers={"X-User-Role": "admin", "X-User-Id": "a"}).status_code == 401


def test_forged_and_expired_tokens_are_refused(client, world):
    u = world.user("v@x.co", "admin")
    s = get_settings().jwt_secret
    base = {"iss": "sceneseen", "sub": u.id, "exp": time.time() + 60, "typ": "access"}
    bad = [jwt.encode(base, "x" * 48, "HS256"), jwt.encode(base | {"exp": time.time() - 5}, s, "HS256"), jwt.encode(base | {"iss": "evil"}, s, "HS256"),
           jwt.encode(base | {"typ": "refresh"}, s, "HS256"), jwt.encode({k: v for k, v in base.items() if k != "exp"}, s, "HS256"),
           jwt.encode(base, "", "none"), "garbage"]
    for t in bad:
        assert client.get("/api/v1/me", headers={"Authorization": "Bearer " + t}).status_code == 401
        assert client.get("/api/v1/recommendations", headers={"Authorization": "Bearer " + t}).status_code == 401   # never downgraded to guest


def test_refresh_rotates_and_reuse_ends_the_family(client):
    r0 = client.post("/api/v1/auth/register", json=REG).json()["refresh_token"]
    r1 = client.post("/api/v1/auth/refresh", json={"refresh_token": r0}).json()["refresh_token"]
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": r0}).status_code == 401     # stolen copy
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": r1}).status_code == 401     # whole family ended


def test_logout_and_deactivation_take_effect(client, world, db):
    s = client.post("/api/v1/auth/register", json=REG).json()
    h = {"Authorization": "Bearer " + s["access_token"]}
    assert client.post("/api/v1/auth/logout", json={"refresh_token": s["refresh_token"]}).status_code == 204
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": s["refresh_token"]}).status_code == 401
    admin = world.user("a@x.co", "admin")
    assert client.patch(f"/api/v1/admin/users/{s['user']['id']}", headers=world.headers(admin), json={"active": False}).status_code == 200
    assert client.get("/api/v1/me", headers=h).status_code == 401          # immediately, although the token is still valid


def test_password_change_ends_sessions(client):
    s = client.post("/api/v1/auth/register", json=REG).json()
    h = {"Authorization": "Bearer " + s["access_token"]}
    assert client.post("/api/v1/me/password", headers=h, json={"current_password": "nope", "new_password": "another good one"}).status_code == 401
    time.sleep(1.1)
    assert client.post("/api/v1/me/password", headers=h, json={"current_password": PASSWORD, "new_password": "another good one"}).status_code == 204
    assert client.get("/api/v1/me", headers=h).status_code == 401                  # the old access token too
    n = client.post("/api/v1/auth/login", json={"email": "new@user.co", "password": "another good one"}).json()
    assert client.get("/api/v1/me", headers={"Authorization": "Bearer " + n["access_token"]}).status_code == 200
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": s["refresh_token"]}).status_code == 401


def test_last_admin_cannot_be_removed(client, world):
    a = world.user("a@x.co", "admin")
    assert client.patch(f"/api/v1/admin/users/{a.id}", headers=world.headers(a), json={"role": "viewer"}).status_code == 409
    assert client.delete("/api/v1/me", headers=world.headers(a)).status_code == 409


def test_account_deletion(client):
    s = client.post("/api/v1/auth/register", json=REG).json()
    h = {"Authorization": "Bearer " + s["access_token"]}
    assert client.delete("/api/v1/me", headers=h).status_code == 204
    assert client.get("/api/v1/me", headers=h).status_code == 401
    assert client.post("/api/v1/auth/register", json=REG).status_code == 201


def test_supabase_tokens(client, world, monkeypatch, db):
    import dataclasses
    from backend import auth as A
    s = dataclasses.replace(get_settings(), auth_provider="supabase", supabase_url="https://p.supabase.co", supabase_jwt_secret="s" * 40)
    monkeypatch.setattr(A, "get_settings", lambda: s)
    c = {"sub": "11111111-1111-1111-1111-111111111111", "email": "s@x.co", "aud": "authenticated", "iss": "https://p.supabase.co/auth/v1", "exp": time.time() + 60,
         "role": "service_role", "user_metadata": {"name": "S", "role": "admin"}}
    tok = lambda d, k="s" * 40: {"Authorization": "Bearer " + jwt.encode(d, k, "HS256")}
    me = client.get("/api/v1/me", headers=tok(c))
    assert me.status_code == 200 and me.json()["role"] == "viewer"           # claims never grant a role
    assert client.get("/api/v1/me", headers=tok(c, "z" * 40)).status_code == 401
    assert client.get("/api/v1/me", headers=tok(c | {"aud": "other"})).status_code == 401
    assert client.get("/api/v1/me", headers=tok(c | {"iss": "https://evil/auth/v1"})).status_code == 401
    world.user("taken@x.co", "admin")
    assert client.get("/api/v1/me", headers=tok(c | {"sub": "22222222-2222-2222-2222-222222222222", "email": "taken@x.co"})).status_code == 409


def test_rate_limit(client, monkeypatch):
    import dataclasses
    from backend.services import common
    monkeypatch.setattr(common, "get_settings", lambda: dataclasses.replace(get_settings(), rate_limit=True))
    common._hits.clear()
    codes = [client.post("/api/v1/auth/login", json={"email": "q@x.co", "password": "wrong password"}).status_code for _ in range(10)]
    assert codes[0] == 401 and codes[-1] == 429
    common._hits.clear()


@pytest.mark.parametrize("env", ["production"])
def test_production_refuses_to_start_without_secrets(env, monkeypatch):
    import backend.settings as ST
    monkeypatch.setenv("SCENESEEN_ENV", env)
    monkeypatch.setenv("JWT_SECRET", "short")
    with pytest.raises(RuntimeError):
        ST.get_settings.__wrapped__()
