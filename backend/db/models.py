"""Relational model. Machine output (observations, similar matches) and human knowledge (verified
placements) live in different tables on purpose: nothing a model writes can become an Exact product."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone

from pgvector.sqlalchemy import Vector
from sqlalchemy import (BigInteger, Boolean, CheckConstraint, Date, DateTime, Float, ForeignKey, Index, Integer, Numeric, String, Text,
                        UniqueConstraint, text)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

FRAME_DIM = 384       # DINOv2-small: scene recognition
PRODUCT_DIM = 512     # OpenCLIP ViT-B/32: crops and catalogue images


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


def pk():
    return mapped_column(UUID(as_uuid=False), primary_key=True, default=lambda: str(uuid.uuid4()))


def fk(target: str, ondelete: str = "CASCADE", nullable: bool = False, index: bool = True):
    return mapped_column(UUID(as_uuid=False), ForeignKey(target, ondelete=ondelete), nullable=nullable, index=index)


def created():
    return mapped_column(DateTime(timezone=True), default=utcnow, server_default=text("now()"), nullable=False)


def choice(col: str, *values: str, name: str):
    return CheckConstraint(f"{col} IN ({', '.join(repr(v) for v in values)})", name=name)


# ---------------------------------------------------------------- identity

class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = pk()
    email: Mapped[str] = mapped_column(String(254), unique=True)
    name: Mapped[str] = mapped_column(String(120), default="")
    password_hash: Mapped[str | None] = mapped_column(Text)          # null for external (Supabase) accounts
    external_id: Mapped[str | None] = mapped_column(String(64), unique=True)
    role: Mapped[str] = mapped_column(String(20), default="viewer")  # platform role, set only by admins
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    locale: Mapped[str] = mapped_column(String(5), default="en")
    created_at: Mapped[datetime] = created()
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sessions_valid_from: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))   # older access tokens are refused
    memberships: Mapped[list["Membership"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    __table_args__ = (choice("role", "viewer", "verifier", "operator", "admin", name="user_role"),)


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"
    id: Mapped[str] = pk()
    user_id: Mapped[str] = fk("users.id")
    family: Mapped[str] = mapped_column(String(36), index=True)      # reuse of a rotated token revokes the family
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created()


class Organization(Base):
    __tablename__ = "organizations"
    id: Mapped[str] = pk()
    kind: Mapped[str] = mapped_column(String(20))                    # brand | production
    name: Mapped[str] = mapped_column(String(160))
    slug: Mapped[str] = mapped_column(String(160), unique=True)
    status: Mapped[str] = mapped_column(String(20), default="pending")
    contact_email: Mapped[str | None] = mapped_column(String(254))
    application: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))   # brand application: website, categories, contact, evidence ...
    created_at: Mapped[datetime] = created()
    memberships: Mapped[list["Membership"]] = relationship(back_populates="org", cascade="all, delete-orphan")
    __table_args__ = (choice("kind", "brand", "production", name="org_kind"),
                      choice("status", "pending", "approved", "rejected", "info_requested", "suspended", name="org_status"))


class Membership(Base):
    __tablename__ = "memberships"
    id: Mapped[str] = pk()
    user_id: Mapped[str] = fk("users.id")
    org_id: Mapped[str] = fk("organizations.id")
    role: Mapped[str] = mapped_column(String(20), default="member")  # owner | member | stylist
    can_catalogue: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))     # brand members: manage products and imports
    can_analytics: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))     # brand members: read reports
    created_at: Mapped[datetime] = created()
    user: Mapped[User] = relationship(back_populates="memberships")
    org: Mapped[Organization] = relationship(back_populates="memberships")
    __table_args__ = (UniqueConstraint("user_id", "org_id"), choice("role", "owner", "member", "stylist", name="membership_role"))


# ---------------------------------------------------------------- catalogue

class Brand(Base):
    __tablename__ = "brands"
    id: Mapped[str] = pk()
    org_id: Mapped[str] = fk("organizations.id")
    name: Mapped[str] = mapped_column(String(160))
    slug: Mapped[str] = mapped_column(String(160), unique=True)
    description: Mapped[str] = mapped_column(Text, default="")
    website: Mapped[str | None] = mapped_column(Text)
    logo_key: Mapped[str | None] = mapped_column(Text)
    price_tier: Mapped[str | None] = mapped_column(String(12))
    visible: Mapped[bool] = mapped_column(Boolean, default=True)
    name_key: Mapped[str | None] = mapped_column(String(200), index=True)      # normalised name: duplicate prevention
    domain: Mapped[str | None] = mapped_column(String(200), index=True)        # normalised website host: duplicate prevention
    publication_policy: Mapped[str] = mapped_column(String(10), default="auto", server_default="auto")   # manual: an admin reviews new products | auto: valid ones publish
    partner_verified: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))   # set only by an admin action with a note
    partner_note: Mapped[str | None] = mapped_column(Text)
    partner_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    partner_verified_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    org: Mapped[Organization] = relationship()


class CatalogueImport(Base):
    __tablename__ = "catalogue_imports"
    id: Mapped[str] = pk()
    brand_id: Mapped[str] = fk("brands.id")
    format: Mapped[str] = mapped_column(String(20))
    filename: Mapped[str] = mapped_column(String(255), default="")
    status: Mapped[str] = mapped_column(String(20), default="done")
    created_count: Mapped[int] = mapped_column(Integer, default=0)
    updated_count: Mapped[int] = mapped_column(Integer, default=0)
    errors: Mapped[list] = mapped_column(JSONB, default=list)
    created_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()


class Product(Base):
    __tablename__ = "products"
    id: Mapped[str] = pk()
    brand_id: Mapped[str] = fk("brands.id")
    import_id: Mapped[str | None] = fk("catalogue_imports.id", "SET NULL", True)
    source_id: Mapped[str] = mapped_column(String(255))              # id inside the brand's shop: re-imports update
    title: Mapped[str] = mapped_column(String(300))
    title_ar: Mapped[str | None] = mapped_column(String(300))
    description: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(120), default="")   # shop's own words
    subcategory: Mapped[str | None] = mapped_column(String(120))
    attributes: Mapped[dict] = mapped_column(JSONB, default=dict, server_default=text("'{}'::jsonb"))   # material, fit, ... stored only; not used by the AI
    validation_status: Mapped[str] = mapped_column(String(12), default="valid", server_default="valid")  # valid | attention (valid + warnings) | invalid
    validation_issues: Mapped[list] = mapped_column(JSONB, default=list, server_default=text("'[]'::jsonb"))
    product_type: Mapped[str | None] = mapped_column(String(60), index=True)  # taxonomy; null = unknown
    umbrella: Mapped[str | None] = mapped_column(String(60), index=True)
    colors: Mapped[list[str]] = mapped_column(ARRAY(String(30)), default=list)
    sku: Mapped[str | None] = mapped_column(String(120))
    price: Mapped[float | None] = mapped_column(Numeric(12, 2, asdecimal=False))
    compare_at_price: Mapped[float | None] = mapped_column(Numeric(12, 2, asdecimal=False))
    currency: Mapped[str] = mapped_column(String(3), default="EGP")
    url: Mapped[str] = mapped_column(Text)
    available: Mapped[bool] = mapped_column(Boolean, default=True)
    visible: Mapped[bool] = mapped_column(Boolean, default=True)     # brand's choice
    moderation: Mapped[str] = mapped_column(String(20), default="approved")   # 'archived' (operators): never visible, never matched
    moderation_before: Mapped[str | None] = mapped_column(String(20))        # restored by unarchive
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source_ref_id: Mapped[str | None] = fk("brand_sources.id", "SET NULL", True)   # the Brand Data Hub source that last supplied it
    content_hash: Mapped[str | None] = mapped_column(String(64))             # of the source row: unchanged rows are not rewritten
    sync_issue: Mapped[str | None] = mapped_column(String(40))               # e.g. missing_from_source (set by the last sync)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ingest_run_id: Mapped[str | None] = fk("ingestion_runs.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    brand: Mapped[Brand] = relationship()
    images: Mapped[list["ProductImage"]] = relationship(back_populates="product", cascade="all, delete-orphan",
                                                        order_by="ProductImage.position")
    variants: Mapped[list["ProductVariant"]] = relationship(back_populates="product", cascade="all, delete-orphan")
    __table_args__ = (UniqueConstraint("brand_id", "source_id"),
                      choice("moderation", "pending", "approved", "rejected", "archived", "unpublished", "removed", name="product_moderation"),
                      choice("validation_status", "valid", "attention", "invalid", name="product_validation"),
                      Index("ux_products_brand_sku", "brand_id", "sku", unique=True, postgresql_where=text("sku IS NOT NULL AND sku <> ''")),
                      Index("ix_products_brand_mod_updated", "brand_id", "moderation", "updated_at"), Index("ix_products_mod_type", "moderation", "product_type"),
                      Index("ix_products_title_fts", text("to_tsvector('simple', title)"), postgresql_using="gin"))


class ProductVariant(Base):
    __tablename__ = "product_variants"
    id: Mapped[str] = pk()
    product_id: Mapped[str] = fk("products.id")
    name: Mapped[str] = mapped_column(String(200), default="")
    sku: Mapped[str | None] = mapped_column(String(120))
    color: Mapped[str | None] = mapped_column(String(60))
    size: Mapped[str | None] = mapped_column(String(60))
    price: Mapped[float | None] = mapped_column(Numeric(12, 2, asdecimal=False))
    url: Mapped[str | None] = mapped_column(Text)
    product: Mapped[Product] = relationship(back_populates="variants")


class ProductImage(Base):
    __tablename__ = "product_images"
    id: Mapped[str] = pk()
    product_id: Mapped[str] = fk("products.id")
    position: Mapped[int] = mapped_column(Integer, default=0)
    source_url: Mapped[str | None] = mapped_column(Text)
    storage_key: Mapped[str | None] = mapped_column(Text)            # null until downloaded / uploaded
    sha256: Mapped[str | None] = mapped_column(String(64), index=True)
    provenance: Mapped[str | None] = mapped_column(String(20))       # import_url | upload | zip | scraper | manual
    embedding: Mapped[list[float] | None] = mapped_column(Vector(PRODUCT_DIM))
    embedding_model: Mapped[str | None] = mapped_column(String(120)) # model version + crop mode: stale ones are rebuilt
    crop_box: Mapped[list | None] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(Text)
    product: Mapped[Product] = relationship(back_populates="images")
    __table_args__ = (Index("ix_product_images_hnsw", "embedding", postgresql_using="hnsw",
                            postgresql_ops={"embedding": "vector_cosine_ops"}),)


# ---------------------------------------------------------------- productions

class Show(Base):
    __tablename__ = "shows"
    id: Mapped[str] = pk()
    org_id: Mapped[str] = fk("organizations.id")
    title: Mapped[str] = mapped_column(String(200))
    title_ar: Mapped[str | None] = mapped_column(String(200))
    slug: Mapped[str] = mapped_column(String(200), unique=True)
    kind: Mapped[str] = mapped_column(String(12), default="series")
    synopsis: Mapped[str] = mapped_column(Text, default="")
    year: Mapped[int | None] = mapped_column(Integer)
    poster_key: Mapped[str | None] = mapped_column(Text)
    credit: Mapped[str | None] = mapped_column(Text)                 # licence / attribution line shown publicly
    release_date: Mapped[date | None] = mapped_column(Date)
    featured: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = created()
    org: Mapped[Organization] = relationship()
    seasons: Mapped[list["Season"]] = relationship(back_populates="show", cascade="all, delete-orphan", order_by="Season.number")
    __table_args__ = (choice("kind", "series", "movie", "standalone", name="show_kind"),)


class Season(Base):
    __tablename__ = "seasons"
    id: Mapped[str] = pk()
    show_id: Mapped[str] = fk("shows.id")
    number: Mapped[int] = mapped_column(Integer)
    show: Mapped[Show] = relationship(back_populates="seasons")
    episodes: Mapped[list["Episode"]] = relationship(back_populates="season", cascade="all, delete-orphan", order_by="Episode.number")
    __table_args__ = (UniqueConstraint("show_id", "number"),)


class Episode(Base):
    __tablename__ = "episodes"
    id: Mapped[str] = pk()
    season_id: Mapped[str] = fk("seasons.id")
    number: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(200), default="")
    title_ar: Mapped[str | None] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="draft")
    duration: Mapped[float | None] = mapped_column(Float)
    video_id: Mapped[str | None] = mapped_column(String(32))         # content hash used by the sceneseen cache
    video_key: Mapped[str | None] = mapped_column(Text)              # private storage key
    video_sha256: Mapped[str | None] = mapped_column(String(64), index=True)   # of the uploaded file: duplicate detection
    video_bytes: Mapped[int | None] = mapped_column(BigInteger)
    preview_key: Mapped[str | None] = mapped_column(Text)
    release_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    analysis_version: Mapped[str | None] = mapped_column(String(64))
    current_publication_id: Mapped[str | None] = mapped_column(UUID(as_uuid=False))
    created_at: Mapped[datetime] = created()
    season: Mapped[Season] = relationship(back_populates="episodes")
    grants: Mapped[list["RightsGrant"]] = relationship(cascade="all, delete-orphan")
    __table_args__ = (UniqueConstraint("season_id", "number"),
                      choice("status", "draft", "processing", "review", "published", "unpublished", name="episode_status"))


class RightsGrant(Base):
    """Written permission for one episode. No `analyse` grant -> no processing; no `publish` grant -> no publishing."""
    __tablename__ = "rights_grants"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    scope: Mapped[str] = mapped_column(String(20))
    grantor: Mapped[str] = mapped_column(String(200))
    reference: Mapped[str] = mapped_column(Text)                     # contract no., licence name + URL ...
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    __table_args__ = (UniqueConstraint("episode_id", "scope"),
                      choice("scope", "analyse", "retain", "publish", "commercialise", name="grant_scope"))


class Scene(Base):
    __tablename__ = "scenes"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    number: Mapped[int] = mapped_column(Integer)
    start: Mapped[float] = mapped_column(Float)
    end: Mapped[float] = mapped_column("end_s", Float)
    title: Mapped[str] = mapped_column(String(200), default="")
    venue: Mapped[str | None] = mapped_column(String(80))            # machine hint
    thumb_key: Mapped[str | None] = mapped_column(Text)
    corrected: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (UniqueConstraint("episode_id", "number", deferrable=True, initially="DEFERRED"),)


class Shot(Base):
    __tablename__ = "shots"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    scene_id: Mapped[str | None] = fk("scenes.id", "SET NULL", True)
    index: Mapped[int] = mapped_column("idx", Integer)
    start: Mapped[float] = mapped_column(Float)
    end: Mapped[float] = mapped_column("end_s", Float)
    unique_group: Mapped[str | None] = mapped_column(String(20))
    is_representative: Mapped[bool] = mapped_column(Boolean, default=True)
    thumb_key: Mapped[str | None] = mapped_column(Text)
    __table_args__ = (UniqueConstraint("episode_id", "idx"),)


class ReferenceFrame(Base):
    __tablename__ = "reference_frames"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    shot_id: Mapped[str] = fk("shots.id")
    time: Mapped[float] = mapped_column("time_s", Float)
    image_key: Mapped[str] = mapped_column(Text)
    phash: Mapped[int | None] = mapped_column(BigInteger)
    embedding: Mapped[list[float] | None] = mapped_column(Vector(FRAME_DIM))
    embedding_model: Mapped[str | None] = mapped_column(String(120))
    __table_args__ = (Index("ix_reference_frames_hnsw", "embedding", postgresql_using="hnsw",
                            postgresql_ops={"embedding": "vector_cosine_ops"}),)


class ObjectInstance(Base):
    """One physical object in one episode. Stable id: re-analysis and edits never renumber it."""
    __tablename__ = "object_instances"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    type_id: Mapped[str] = mapped_column(String(40), index=True)
    label: Mapped[str] = mapped_column(String(120))
    category: Mapped[str] = mapped_column(String(40))
    color: Mapped[str | None] = mapped_column(String(30))
    relevance: Mapped[float] = mapped_column(Float, default=0.0)     # commercial relevance, a rule, not a probability
    origin: Mapped[str] = mapped_column(String(12), default="machine")
    review: Mapped[str] = mapped_column(String(20), default="suggested")
    created_at: Mapped[datetime] = created()
    occurrences: Mapped[list["ObjectOccurrence"]] = relationship(back_populates="instance", order_by="ObjectOccurrence.start")
    __table_args__ = (choice("origin", "machine", "human", name="instance_origin"),
                      choice("review", "suggested", "confirmed", "not_commercial", "removed", name="instance_review"))


class ObjectOccurrence(Base):
    __tablename__ = "object_occurrences"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    instance_id: Mapped[str] = fk("object_instances.id")
    shot_id: Mapped[str] = fk("shots.id")
    start: Mapped[float] = mapped_column(Float)
    end: Mapped[float] = mapped_column("end_s", Float)
    box: Mapped[list] = mapped_column(JSONB)                         # x1,y1,x2,y2 fractions
    detection_score: Mapped[float | None] = mapped_column(Float)     # detector score; null when drawn by a person
    crop_key: Mapped[str | None] = mapped_column(Text)
    embedding: Mapped[list[float] | None] = mapped_column(Vector(PRODUCT_DIM))
    observed: Mapped[bool] = mapped_column(Boolean, default=True)    # False: repeated camera set-up, not analysed itself
    machine_key: Mapped[str | None] = mapped_column(String(64))      # reconciles re-analysis
    instance: Mapped[ObjectInstance] = relationship(back_populates="occurrences")
    __table_args__ = (UniqueConstraint("episode_id", "machine_key"),)


class InstanceEvent(Base):
    __tablename__ = "instance_events"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    instance_id: Mapped[str] = mapped_column(UUID(as_uuid=False), index=True)
    action: Mapped[str] = mapped_column(String(30))
    detail: Mapped[dict] = mapped_column(JSONB, default=dict)
    actor_id: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()


class Placement(Base):
    """Human statement of what one object instance IS. Only `approved` with a product is shown as Exact."""
    __tablename__ = "placements"
    id: Mapped[str] = pk()
    instance_id: Mapped[str] = fk("object_instances.id")
    brand_id: Mapped[str | None] = fk("brands.id", "RESTRICT", True)
    product_id: Mapped[str | None] = fk("products.id", "RESTRICT", True)
    variant_id: Mapped[str | None] = fk("product_variants.id", "SET NULL", True)
    brand_text: Mapped[str | None] = mapped_column(String(160))      # brand known, not on SceneSeen
    evidence_kind: Mapped[str] = mapped_column(String(30))
    evidence: Mapped[str] = mapped_column(Text)
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")
    submitted_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    reviewed_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created()
    instance: Mapped[ObjectInstance] = relationship()
    product: Mapped[Product | None] = relationship()
    brand: Mapped[Brand | None] = relationship()
    variant: Mapped[ProductVariant | None] = relationship()
    __table_args__ = (
        choice("evidence_kind", "stylist", "production", "brand", "manual", "scene_document", name="evidence_kind"),
        choice("status", "pending", "approved", "rejected", "revoked", "superseded", "disputed", name="placement_status"),
        CheckConstraint("length(trim(evidence)) > 0", name="placement_needs_evidence"),
        CheckConstraint("product_id IS NOT NULL OR brand_id IS NOT NULL OR brand_text IS NOT NULL", name="placement_says_something"),
        CheckConstraint("status <> 'approved' OR reviewed_by IS NOT NULL", name="approved_needs_reviewer"),
        Index("ux_one_live_placement", "instance_id", unique=True, postgresql_where=text("status = 'approved'")))


class PlacementEvent(Base):
    __tablename__ = "placement_events"
    id: Mapped[str] = pk()
    placement_id: Mapped[str] = fk("placements.id")
    action: Mapped[str] = mapped_column(String(30))
    before: Mapped[dict | None] = mapped_column(JSONB)
    after: Mapped[dict | None] = mapped_column(JSONB)
    note: Mapped[str] = mapped_column(Text, default="")
    actor_id: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()


class SimilarMatch(Base):
    """Retrieval output. Never read when deciding what is Exact."""
    __tablename__ = "similar_matches"
    id: Mapped[str] = pk()
    instance_id: Mapped[str] = fk("object_instances.id")
    product_id: Mapped[str] = fk("products.id")
    rank: Mapped[int] = mapped_column(Integer)
    similarity: Mapped[float] = mapped_column(Float)                 # cosine similarity, NOT a probability
    tier: Mapped[str] = mapped_column(String(10))                    # strict | broad
    model: Mapped[str] = mapped_column(String(120))
    created_at: Mapped[datetime] = created()
    product: Mapped[Product] = relationship()
    __table_args__ = (UniqueConstraint("instance_id", "product_id"),)


class Publication(Base):
    __tablename__ = "publications"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    version: Mapped[int] = mapped_column(Integer)
    snapshot: Mapped[dict] = mapped_column(JSONB)
    published_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    __table_args__ = (UniqueConstraint("episode_id", "version"),)


# ---------------------------------------------------------------- viewers

class QRCode(Base):
    __tablename__ = "qr_codes"
    id: Mapped[str] = pk()
    code: Mapped[str] = mapped_column(String(16), unique=True)
    kind: Mapped[str] = mapped_column(String(12))
    show_id: Mapped[str | None] = fk("shows.id", "CASCADE", True)
    episode_id: Mapped[str | None] = fk("episodes.id", "CASCADE", True)
    scene_id: Mapped[str | None] = fk("scenes.id", "SET NULL", True)  # a printed code survives scene edits: it falls back to the episode
    campaign: Mapped[str | None] = mapped_column(String(120))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (choice("kind", "show", "episode", "scene", "campaign", name="qr_kind"),)


class Scan(Base):
    """A recognition attempt. The photo itself is never stored."""
    __tablename__ = "scans"
    id: Mapped[str] = pk()
    user_id: Mapped[str | None] = fk("users.id", "CASCADE", True)
    owner_key: Mapped[str | None] = mapped_column(String(64))        # hash of the guest's scan token
    input_kind: Mapped[str] = mapped_column(String(12))
    outcome: Mapped[str] = mapped_column(String(12))                 # recognised | ambiguous | unknown | manual
    episode_id: Mapped[str | None] = fk("episodes.id", "SET NULL", True)
    scene_id: Mapped[str | None] = fk("scenes.id", "SET NULL", True)
    candidates: Mapped[list] = mapped_column(JSONB, default=list)
    items: Mapped[list] = mapped_column(JSONB, default=list)
    detail: Mapped[dict] = mapped_column(JSONB, default=dict)
    processing_ms: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = created()
    __table_args__ = (choice("outcome", "recognised", "ambiguous", "unknown", "manual", name="scan_outcome"),)


class SavedItem(Base):
    __tablename__ = "saved_items"
    id: Mapped[str] = pk()
    user_id: Mapped[str] = fk("users.id")
    product_id: Mapped[str] = fk("products.id")
    created_at: Mapped[datetime] = created()
    __table_args__ = (UniqueConstraint("user_id", "product_id"),)


class AnalyticsEvent(Base):
    """Engagement only. No user id, no IP, no cookie id: nothing here identifies a viewer."""
    __tablename__ = "analytics_events"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    kind: Mapped[str] = mapped_column(String(24))
    product_id: Mapped[str | None] = fk("products.id", "SET NULL", True, index=False)
    brand_id: Mapped[str | None] = fk("brands.id", "SET NULL", True, index=False)
    episode_id: Mapped[str | None] = fk("episodes.id", "SET NULL", True, index=False)
    scene_id: Mapped[str | None] = fk("scenes.id", "SET NULL", True, index=False)
    qr_id: Mapped[str | None] = fk("qr_codes.id", "SET NULL", True, index=False)
    label: Mapped[str | None] = mapped_column(String(8))             # exact | similar | null
    event_id: Mapped[str | None] = mapped_column(UUID(as_uuid=False), unique=True)   # client-generated: a retry inserts nothing
    session_id: Mapped[str | None] = mapped_column(String(64))       # pseudonymous, rotates; never an account id
    scan_id: Mapped[str | None] = mapped_column(UUID(as_uuid=False))
    object_id: Mapped[str | None] = mapped_column(UUID(as_uuid=False))
    recommendation_id: Mapped[str | None] = mapped_column(String(64))
    rank: Mapped[int | None] = mapped_column(Integer)
    client_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    detail: Mapped[dict | None] = mapped_column(JSONB)
    surface: Mapped[str] = mapped_column(String(12), default="web")  # web | mobile | widget | qr
    created_at: Mapped[datetime] = created()
    __table_args__ = (choice("kind", "impression", "product_view", "store_click", "save", "unsave", "scan", "qr_scan", "episode_view", "scan_started", "scan_completed",
                             "scene_recognised", "object_selected", "recommendation_generated", name="event_kind"),
                      Index("ix_events_created", "created_at"), Index("ix_events_brand", "brand_id", "created_at"), Index("ix_events_episode", "episode_id", "created_at"),
                      Index("ix_events_product", "product_id", "created_at"))


# ---------------------------------------------------------------- operations

class Job(Base):
    __tablename__ = "jobs"
    id: Mapped[str] = pk()
    kind: Mapped[str] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(String(12), default="queued", index=True)
    episode_id: Mapped[str | None] = fk("episodes.id", "CASCADE", True)
    brand_id: Mapped[str | None] = fk("brands.id", "CASCADE", True)
    payload: Mapped[dict] = mapped_column(JSONB, default=dict)
    stage: Mapped[str] = mapped_column(String(60), default="")
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    max_attempts: Mapped[int] = mapped_column(Integer, default=3)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    worker: Mapped[str | None] = mapped_column(String(60))
    error: Mapped[str | None] = mapped_column(Text)
    result: Mapped[dict] = mapped_column(JSONB, default=dict)
    target: Mapped[str | None] = mapped_column(String(100))           # extra identity for dedupe (e.g. the brand source of an ingestion)
    versions: Mapped[dict] = mapped_column(JSONB, default=dict)      # model + pipeline versions in force when the job last started
    created_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))   # of the latest attempt
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (choice("status", "queued", "running", "done", "failed", "cancelled", name="job_status"),
                      Index("ux_one_queued_job", "kind", text("coalesce(episode_id::text, '')"), text("coalesce(brand_id::text, '')"),
                            text("coalesce(target, '')"), unique=True,
                            postgresql_where=text("status = 'queued'")))


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    actor_id: Mapped[str | None] = fk("users.id", "SET NULL", True)
    action: Mapped[str] = mapped_column(String(60), index=True)
    entity: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[str | None] = mapped_column(String(64))
    org_id: Mapped[str | None] = mapped_column(UUID(as_uuid=False), index=True)
    detail: Mapped[dict] = mapped_column(JSONB, default=dict)
    created_at: Mapped[datetime] = created()


class Invitation(Base):
    """Joining an organisation needs the one-time link, not just an e-mail address: addresses are not verified."""
    __tablename__ = "invitations"
    id: Mapped[str] = pk()
    org_id: Mapped[str] = fk("organizations.id")
    email: Mapped[str] = mapped_column(String(254))
    role: Mapped[str] = mapped_column(String(20))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    __table_args__ = (choice("role", "owner", "member", "stylist", name="invitation_role"),)


class ApiClient(Base):
    """A streaming platform's integration key. Only a hash is stored."""
    __tablename__ = "api_clients"
    id: Mapped[str] = pk()
    org_id: Mapped[str] = fk("organizations.id")
    name: Mapped[str] = mapped_column(String(120))
    key_hash: Mapped[str] = mapped_column(String(64), unique=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = created()


class ContactMessage(Base):
    __tablename__ = "contact_messages"
    id: Mapped[str] = pk()
    topic: Mapped[str] = mapped_column(String(30))
    name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(254))
    message: Mapped[str] = mapped_column(Text)
    handled: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = created()


class JobLog(Base):
    """Append-only lines written by the worker (services/jobs.py: log). Never edited."""
    __tablename__ = "job_logs"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    job_id: Mapped[str] = fk("jobs.id")
    at: Mapped[datetime] = created()
    level: Mapped[str] = mapped_column(String(8), default="info")
    message: Mapped[str] = mapped_column(Text)
    __table_args__ = (choice("level", "info", "warning", "error", name="joblog_level"),)


class WorkerHeartbeat(Base):
    __tablename__ = "worker_heartbeats"
    worker: Mapped[str] = mapped_column(String(60), primary_key=True)
    host: Mapped[str] = mapped_column(String(120), default="")
    pid: Mapped[int | None] = mapped_column(Integer)
    started_at: Mapped[datetime] = created()
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    current_job_id: Mapped[str | None] = mapped_column(UUID(as_uuid=False))


class UploadSession(Base):
    """A resumable video upload: chunks are appended in order to var/uploads/<id>.part until `complete`."""
    __tablename__ = "upload_sessions"
    id: Mapped[str] = pk()
    episode_id: Mapped[str] = fk("episodes.id")
    filename: Mapped[str] = mapped_column(String(255))
    ext: Mapped[str] = mapped_column(String(8))
    size: Mapped[int] = mapped_column(BigInteger)                    # declared total
    received: Mapped[int] = mapped_column(BigInteger, default=0)
    declared_sha256: Mapped[str | None] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(12), default="open")
    created_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    __table_args__ = (choice("status", "open", "completed", "cancelled", "expired", name="upload_status"),)


# ---------------------------------------------------------------- brand data hub

class BrandSource(Base):
    __tablename__ = "brand_sources"
    id: Mapped[str] = pk()
    brand_id: Mapped[str] = fk("brands.id")
    kind: Mapped[str] = mapped_column(String(60))                    # shopify | woocommerce | csv | json | feed | scraper:<name> | manual
    url: Mapped[str | None] = mapped_column(Text)
    settings: Mapped[dict] = mapped_column(JSONB, default=dict)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_status: Mapped[str | None] = mapped_column(String(20))
    created_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    brand: Mapped[Brand] = relationship()
    __table_args__ = (CheckConstraint("kind IN ('shopify','woocommerce','csv','json','feed','manual') OR kind LIKE 'scraper:%'", name="source_kind"),)


class IngestionRun(Base):
    __tablename__ = "ingestion_runs"
    id: Mapped[str] = pk()
    source_id: Mapped[str] = fk("brand_sources.id")
    brand_id: Mapped[str] = fk("brands.id")
    job_id: Mapped[str | None] = fk("jobs.id", "SET NULL", True)
    status: Mapped[str] = mapped_column(String(12), default="queued")
    trigger: Mapped[str] = mapped_column(String(12), default="manual")
    input_key: Mapped[str | None] = mapped_column(Text)             # uploaded csv/json, kept private until the run ends
    discovered: Mapped[int] = mapped_column(Integer, default=0)
    created_count: Mapped[int] = mapped_column(Integer, default=0)
    updated_count: Mapped[int] = mapped_column(Integer, default=0)
    unchanged_count: Mapped[int] = mapped_column(Integer, default=0)
    duplicates: Mapped[int] = mapped_column(Integer, default=0)
    failed: Mapped[int] = mapped_column(Integer, default=0)
    images_downloaded: Mapped[int] = mapped_column(Integer, default=0)
    images_failed: Mapped[int] = mapped_column(Integer, default=0)
    errors: Mapped[list] = mapped_column(JSONB, default=list)
    log: Mapped[list] = mapped_column(JSONB, default=list)
    robots: Mapped[dict] = mapped_column(JSONB, default=dict)       # per host: what robots.txt said (or why it could not be read)
    embed_job_id: Mapped[str | None] = mapped_column(UUID(as_uuid=False))
    created_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    created_at: Mapped[datetime] = created()
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (choice("status", "queued", "running", "done", "failed", "cancelled", name="run_status"),)


class BrandClaim(Base):
    """An approved brand asks to take over an imported brand's catalogue. Decided by an administrator after checking ownership evidence."""
    __tablename__ = "brand_claims"
    id: Mapped[str] = pk()
    brand_id: Mapped[str] = fk("brands.id")
    org_id: Mapped[str] = fk("organizations.id")
    user_id: Mapped[str | None] = fk("users.id", "SET NULL", True)
    evidence: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(10), default="pending")
    note: Mapped[str | None] = mapped_column(Text)
    decided_by: Mapped[str | None] = fk("users.id", "SET NULL", True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = created()
    __table_args__ = (choice("status", "pending", "approved", "rejected", name="claim_status"),)


class CatalogueState(Base):
    """One row. `version` goes up whenever what viewers may see or match changes (publish, unpublish, archive, import, re-embed):
    caches of live similarity are keyed by it."""
    __tablename__ = "catalogue_state"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    version: Mapped[int] = mapped_column(BigInteger, default=1)
