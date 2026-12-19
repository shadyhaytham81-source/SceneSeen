"""Optional hosted password verification for the isolated website session store."""
import os
from uuid import UUID
import httpx
from sqlalchemy import select

from ..db.models import User, utcnow
from ..errors import ApiError
from ..settings import get_settings
from .shared_insights import project


def enabled():
    return os.getenv("SCENESEEN_WEB_AUTH") == "supabase"


def demo_login(email):
    import json
    settings = get_settings()
    if settings.production or not settings.demo or settings.database_url:
        return False
    return email in json.loads((settings.var_dir / "demo_accounts.json").read_text())


def authenticate(db, body, signup=False):
    # Only ordinary end-user Auth routes. Never send an administrative bearer.
    source = project()
    payload = {"email": body.email, "password": body.password}
    if signup:
        payload["data"] = {"name": body.name}
    try:
        with httpx.Client(base_url=source.origin, headers={"apikey": source.key},
                          trust_env=False, follow_redirects=False, timeout=15) as client:
            result = client.post("/auth/v1/signup" if signup else "/auth/v1/token?grant_type=password", json=payload)
            data = result.json()
            if not result.is_success:
                if result.status_code == 429:
                    raise ApiError(429, "Please wait before trying again. Check your inbox for a confirmation email.")
                if data.get("error_code") == "email_not_confirmed":
                    raise ApiError(403, "Confirm your email first, then sign in.")
                if data.get("error_code") == "weak_password":
                    raise ApiError(422, "Choose a stronger password with a mix of letters, numbers and symbols.")
                if result.status_code >= 500:
                    raise ApiError(503, "Account service unavailable. Please try again later.")
                if signup:
                    raise ApiError(422, "Could not register this address. Check your email or try signing in.")
                raise ApiError(401, "The email or password is incorrect.")
            if signup and not data.get("access_token") and data.get("id"):
                return None
            headers = {"Authorization": "Bearer " + data["access_token"]}
            verified = client.get("/auth/v1/user", headers=headers)
            verified.raise_for_status()
            profile = verified.json()
            uid = str(UUID(profile["id"]))
            email = profile["email"].strip().lower()
            # The website issues its own rotating session. Retire this exchange only.
            client.post("/auth/v1/logout?scope=local", headers=headers).raise_for_status()
    except (httpx.HTTPError, KeyError, ValueError, TypeError):
        raise ApiError(503, "Could not verify your account. Please try again.") from None
    if not profile.get("email_confirmed_at") or email != body.email:
        raise ApiError(403, "Confirm your email before signing in.")
    user = db.scalar(select(User).where(User.external_id == uid))
    if user is None:
        if db.scalar(select(User.id).where(User.email == email)):
            raise ApiError(409, "This email belongs to a separate website profile. Contact support to link it.")
        name = (profile.get("user_metadata") or {}).get("name")
        user = User(external_id=uid, email=email, name=name[:120] if isinstance(name,str) else "", role="viewer")
        db.add(user)
        db.flush()
    if not user.active:
        raise ApiError(403, "This account is inactive.")
    user.last_login_at = utcnow()
    return user
