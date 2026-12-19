from unittest.mock import Mock
from uuid import uuid4

import httpx
import pytest

from backend.errors import ApiError
from backend.routes.auth import Credentials, Register
from backend.services import website_auth as provider


def setup_provider(monkeypatch, reply):
    original = httpx.Client
    monkeypatch.setattr(provider, "project", lambda: Mock(origin="https://fixture.invalid", key="test-only"))
    monkeypatch.setattr(provider.httpx, "Client", lambda **kw: original(transport=httpx.MockTransport(reply), **kw))


def test_confirmation_does_not_create_a_local_session(monkeypatch):
    def reply(req):
        assert req.url.path == "/auth/v1/signup" and "authorization" not in req.headers
        return httpx.Response(200, json={"id":str(uuid4())})
    setup_provider(monkeypatch, reply)
    db = Mock()
    assert provider.authenticate(db, Register(email="example@example.invalid", password="NoAtSymbol12", name="Test"), True) is None
    db.add.assert_not_called()


def test_login_uses_verified_identity_and_ignores_metadata_roles(monkeypatch):
    uid = str(uuid4())
    def reply(req):
        if req.url.path.endswith("/token"):
            assert b'"password":" spaced "' in req.content
            return httpx.Response(200, json={"access_token":"fixture"})
        if req.url.path.endswith("/user"):
            return httpx.Response(200, json={"id":uid,"email":"example@example.invalid","email_confirmed_at":"today","user_metadata":{"role":"admin"}})
        assert req.url.query == b"scope=local"
        return httpx.Response(204)
    setup_provider(monkeypatch, reply)
    db = Mock()
    db.scalar.return_value = None
    db.flush.side_effect = lambda: setattr(db.add.call_args.args[0], "active", True)
    who = provider.authenticate(db, Credentials(email="example@example.invalid",password=" spaced "))
    assert who.external_id == uid and who.role == "viewer"


def test_unconfirmed_account_cannot_enter(monkeypatch):
    setup_provider(monkeypatch, lambda req:httpx.Response(400,json={"error_code":"email_not_confirmed"}))
    with pytest.raises(ApiError) as err:
        provider.authenticate(Mock(), Credentials(email="example@example.invalid",password="testing"))
    assert err.value.status == 403
