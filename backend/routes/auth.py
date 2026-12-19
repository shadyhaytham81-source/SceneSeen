from __future__ import annotations

from fastapi import APIRouter, Depends, File, UploadFile
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from .. import auth as A
from ..services import imaging, website_auth
from ..services.storage import sign, storage
from ..auth import access, require_user
from ..db.models import Invitation, Membership, Organization, RefreshToken, SavedItem, Scan, User, utcnow
from ..db.session import get_db
from typing import Literal

from ..errors import ApiError
from ..services.safe_fetch import safe_link
from ..services.common import audit, hit, limiter, unique_slug
from ..settings import get_settings

router = APIRouter(tags=["auth"])
EMAIL = r"^[^@\s]{1,64}@[^@\s]{1,180}\.[^@\s.]{2,24}$"


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Credentials(Strict):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)
    email: str = Field(pattern=EMAIL, max_length=254)
    password: str = Field(min_length=1, max_length=200)

    @field_validator("email")
    @classmethod
    def lower(cls, v):
        return v.lower()


class Register(Credentials):
    password: str = Field(min_length=10, max_length=200)
    name: str = Field("", max_length=120)


class Refresh(Strict):
    refresh_token: str = Field(min_length=20, max_length=200)


class ProfilePatch(Strict):
    name: str | None = Field(None, max_length=120)
    locale: str | None = Field(None, pattern="^(en|ar)$")


class PasswordChange(Strict):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)
    current_password: str = Field(max_length=200)
    new_password: str = Field(min_length=10, max_length=200)


class OrgApply(Strict):
    kind: str = Field(pattern="^(brand|production)$")
    name: str = Field(min_length=2, max_length=160)
    website: str | None = Field(None, max_length=500)
    description: str = Field("", max_length=4000)
    categories: list[str] = Field(default_factory=list, max_length=12)
    contact_name: str = Field("", max_length=120)
    contact_phone: str = Field("", max_length=40)
    ownership_evidence: str = Field("", max_length=4000)        # how the applicant can prove they own the brand (domain e-mail, trade licence, ...)
    requested_integration: Literal["csv_upload", "xlsx_upload", "shopify", "woocommerce", "feed", "api", "none"] | None = None


def local_only():
    if get_settings().auth_provider != "local":
        raise ApiError(404, "Sign-in is handled by Supabase on this server.")


def avatar_key(user_id: str) -> str:
    return f"private/avatars/{user_id}.jpg"


def avatar_url(u: User) -> str | None:
    """Profile pictures live in private storage under the user's id: no database column, a signed link that expires."""
    key = avatar_key(u.id)
    return sign(key) if storage().exists(key) else None


def me_dict(u: User, ac: A.Access) -> dict:
    return {"external": bool(u.external_id), "id": u.id, "email": u.email, "name": u.name, "role": u.role, "locale": u.locale,
            "avatar_url": avatar_url(u),
            "organizations": [{"id": m.org_id, "name": m.org.name, "kind": m.org.kind, "status": m.org.status, "role": m.role}
                              for m in ac.all_memberships]}


def session_dict(db: Session, u: User, refresh: str) -> dict:
    s = get_settings()
    return {"access_token": A.access_token(u, s), "refresh_token": refresh, "token_type": "bearer", "expires_in": s.access_minutes * 60,
            "user": me_dict(u, A.Access(db, u))}


@router.post("/auth/register", status_code=201, dependencies=[Depends(local_only), Depends(limiter("register", 10, 3600))])
def register(body: Register, db: Session = Depends(get_db)):
    if website_auth.enabled():
        if website_auth.demo_login(body.email):
            raise ApiError(409, "This address is reserved for local preview.")
        u = website_auth.authenticate(db, body, signup=True)
        if u is None:
            return {"confirmation_required": True}
    else:
        if db.scalar(select(User.id).where(User.email == body.email)):
            raise ApiError(409, "An account with this e-mail already exists.")
        u = User(email=body.email, name=body.name, password_hash=A.hash_password(body.password), role="viewer", last_login_at=utcnow())
        db.add(u)
        db.flush()
    r = A.new_refresh(db, u, get_settings())
    db.commit()
    return session_dict(db, u, r)


@router.post("/auth/login", dependencies=[Depends(local_only), Depends(limiter("login", 30, 300))])
def login(body: Credentials, db: Session = Depends(get_db)):
    hit(f"login:{body.email}", 8, 300)          # per account as well as per address
    if website_auth.enabled() and not website_auth.demo_login(body.email):
        u = website_auth.authenticate(db, body)
    else:
        u = db.scalar(select(User).where(User.email == body.email))
        if not A.check_password(u.password_hash if u else None, body.password) or not u.active:
            raise ApiError(401, "The e-mail or password is not correct.")
        u.last_login_at = utcnow()
    r = A.new_refresh(db, u, get_settings())
    db.commit()
    return session_dict(db, u, r)


@router.post("/auth/refresh", dependencies=[Depends(local_only), Depends(limiter("refresh", 3000, 300))])
def refresh(body: Refresh, db: Session = Depends(get_db)):
    hit(f"refresh:{A.sha(body.refresh_token)[:24]}", 20, 60)        # per token: one abuser cannot use up everybody's allowance
    u, r = A.rotate_refresh(db, body.refresh_token, get_settings())
    db.commit()
    return session_dict(db, u, r)


@router.post("/auth/logout", status_code=204, dependencies=[Depends(local_only)])
def logout(body: Refresh, db: Session = Depends(get_db)):
    t = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == A.sha(body.refresh_token)))
    if t:
        A.revoke_family(db, t.family)
        db.commit()


@router.get("/me")
def me(user: User = Depends(require_user), ac: A.Access = Depends(access)):
    return me_dict(user, ac)


@router.patch("/me")
def update_me(body: ProfilePatch, user: User = Depends(require_user), ac: A.Access = Depends(access), db: Session = Depends(get_db)):
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(user, k, v)
    db.commit()
    return me_dict(user, ac)


@router.put("/me/avatar", dependencies=[Depends(limiter("avatar", 20, 600))])
def set_avatar(image: UploadFile = File(...), user: User = Depends(require_user), ac: A.Access = Depends(access), db: Session = Depends(get_db)):
    """JPEG, PNG or WebP up to 5 MB. Re-encoded without metadata, cropped to a square of 256 pixels."""
    im = imaging.decode(image.file.read(5 * 1024 * 1024 + 1), max_mb=5, min_side=64)
    side = min(im.size)
    im = im.crop(((im.width - side) // 2, (im.height - side) // 2, (im.width + side) // 2, (im.height + side) // 2)).resize((256, 256))
    storage().put(avatar_key(user.id), imaging.jpeg(im, 256, 86))
    audit(db, user, "user.avatar_set", "user", user.id)
    db.commit()
    return me_dict(user, ac)


@router.delete("/me/avatar")
def remove_avatar(user: User = Depends(require_user), ac: A.Access = Depends(access), db: Session = Depends(get_db)):
    storage().delete(avatar_key(user.id))
    audit(db, user, "user.avatar_removed", "user", user.id)
    db.commit()
    return me_dict(user, ac)


@router.post("/me/password", status_code=204, dependencies=[Depends(local_only), Depends(limiter("pw", 10, 600))])
def change_password(body: PasswordChange, user: User = Depends(require_user), db: Session = Depends(get_db)):
    if not A.check_password(user.password_hash, body.current_password):
        raise ApiError(401, "The current password is not correct.")
    user.password_hash = A.hash_password(body.new_password)
    user.sessions_valid_from = utcnow()
    A.revoke_all(db, user.id)
    db.commit()


@router.delete("/me", status_code=204)
def delete_me(user: User = Depends(require_user), db: Session = Depends(get_db)):
    """The viewer's right to erasure: account, saved items, scans and sessions go; anonymous event counts stay."""
    if user.role == "admin" and not db.scalar(select(User.id).where(User.role == "admin", User.active.is_(True), User.id != user.id).limit(1)):
        raise ApiError(409, "You are the only administrator. Make somebody else one first.")
    for o in db.scalars(select(Membership.org_id).where(Membership.user_id == user.id, Membership.role == "owner")):
        if not db.scalar(select(Membership.id).where(Membership.org_id == o, Membership.role == "owner", Membership.user_id != user.id).limit(1)):
            raise ApiError(409, "You are the only owner of an organisation. Make somebody else an owner first.")
    db.execute(update(Organization).where(Organization.contact_email == user.email).values(contact_email=None))
    for m in (SavedItem, Scan):
        db.execute(delete(m).where(m.user_id == user.id))
    storage().delete(avatar_key(user.id))
    audit(db, None, "user.self_deleted", "user", user.id)
    db.delete(user)
    db.commit()


class Accept(Strict):
    token: str = Field(min_length=20, max_length=200)


@router.post("/invitations/accept", dependencies=[Depends(limiter("invite", 20, 600))])
def accept_invitation(body: Accept, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """The one-time link is the proof. The address it was made for must match too, so a forwarded link is useless to others."""
    v = db.scalar(select(Invitation).where(Invitation.token_hash == A.sha(body.token)).with_for_update())
    if v is None or v.accepted_at or v.expires_at < utcnow() or v.email != user.email:
        raise ApiError(404, "This invitation is not valid for your account. Ask for a new link.")
    if not db.scalar(select(Membership.id).where(Membership.user_id == user.id, Membership.org_id == v.org_id)):
        db.add(Membership(user_id=user.id, org_id=v.org_id, role=v.role))
    v.accepted_at = utcnow()
    audit(db, user, "invitation.accepted", "organization", v.org_id, v.org_id, role=v.role)
    db.commit()
    o = db.get(Organization, v.org_id)
    return {"id": o.id, "name": o.name, "kind": o.kind}


@router.post("/organizations", status_code=201, dependencies=[Depends(limiter("orgs", 10, 3600))])
def apply_organization(body: OrgApply, user: User = Depends(require_user), db: Session = Depends(get_db)):
    """A brand or production asks to join. It can do nothing until an administrator approves it."""
    app = body.model_dump(exclude={"kind", "name"})
    if body.kind == "brand":
        from ..services import brandlife
        if body.website and not safe_link(body.website):
            raise ApiError(422, "Give the website as a full http(s) address.")
        brandlife.refuse_duplicate(db, body.name, body.website)
    o = Organization(kind=body.kind, name=body.name, slug=unique_slug(db, Organization, body.name), contact_email=user.email, application=app)
    db.add(o)
    db.flush()
    db.add(Membership(user_id=user.id, org_id=o.id, role="owner"))
    audit(db, user, "organization.applied", "organization", o.id, o.id, kind=body.kind)
    db.commit()
    return {"id": o.id, "name": o.name, "kind": o.kind, "status": o.status}
