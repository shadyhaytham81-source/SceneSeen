"""Data classes from the SRS class diagram (3.9), as API models.

These mirror the planned Supabase tables in db/schema.sql. Embeddings are kept out of the
API responses; they live only in the store.
"""
from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from uuid import uuid4

from pydantic import BaseModel, Field


def new_id() -> str:
    return uuid4().hex


def now() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------- users

class Role(str, Enum):
    viewer = "viewer"
    brand_partner = "brand_partner"
    stylist = "stylist"
    admin = "admin"


class User(BaseModel):
    id: str
    role: Role = Role.viewer
    brand_id: str | None = None          # BrandPartner only: the one brand they manage


# ---------------------------------------------------------------- shows

class Show(BaseModel):
    id: str = Field(default_factory=new_id)
    title: str
    type: str = "series"                 # series | movie


class Episode(BaseModel):
    id: str = Field(default_factory=new_id)
    show_id: str
    season: int
    number: int


# ---------------------------------------------------------------- catalogue

class Brand(BaseModel):
    id: str = Field(default_factory=new_id)
    name: str
    price_tier: str | None = None        # budget | mid | premium


class Product(BaseModel):
    id: str = Field(default_factory=new_id)
    brand_id: str
    brand_name: str | None = None
    title: str
    category: str                        # from the product taxonomy
    price: float | None = None           # EGP
    product_url: str
    image_url: str | None = None
    colour: str | None = None


class ProductDetail(BaseModel):
    product: Product
    images: list[str]
    similar: list[Product]               # FR12
    link: str                            # tracked redirect to the brand's page


# ---------------------------------------------------------------- scans

class ScanInputKind(str, Enum):
    camera = "camera"                    # photo of a TV / laptop screen (main method)
    screenshot = "screenshot"
    video = "video"                      # a few seconds of the screen: several looks at each garment


class TagSource(str, Enum):
    user = "user"
    suggested = "suggested"
    none = "none"


class Box(BaseModel):
    x: float                             # fractions of the image, 0..1
    y: float
    w: float
    h: float


class DetectedItem(BaseModel):
    id: str = Field(default_factory=new_id)
    category: str
    label: str | None = None             # what the viewer reads, e.g. "Black jacket"
    colour: str | None = None
    colour_confidence: float = Field(1.0, exclude=True)      # how much colour may influence the ranking
    confidence: float
    box: Box


class MatchLabel(str, Enum):
    exact = "Exact"
    similar = "Similar"


class MatchResult(BaseModel):
    """ExactMatch / SimilarMatch from the class diagram, told apart by `label`."""
    id: str = Field(default_factory=new_id)
    rank: int
    similarity: float
    label: MatchLabel
    product: Product
    link: str                            # /r/{id}: tracked redirect to the brand's page


class Guess(BaseModel):
    """What the detector thinks a garment is, as the viewer can correct it (tap to fix)."""
    types: list[str] = []                # product types it may be, likeliest first
    colour: str | None = None            # the colour the viewer was shown; None when we were not sure
    pattern: str | None = None           # striped, checked ...; None when it looks plain or we were not sure


class Choice(BaseModel):
    """What the viewer says a garment is. None: any type the detector suggested / any colour / any pattern."""
    type: str | None = None
    colour: str | None = None
    pattern: str | None = None


class ItemResults(BaseModel):
    item: DetectedItem
    matches: list[MatchResult]
    message: str | None = None           # "no close match yet" when nothing passes the cutoff
    guess: Guess | None = None
    chosen: Choice | None = None         # set once the viewer changed the type or colour
    other_colours: bool = False          # nothing in the chosen colour, so other colours are shown
    other_patterns: bool = False         # the same for the chosen pattern


class RefineRequest(Choice):
    asked: bool = False                  # an answer to the quick question, not a correction afterwards


class Option(BaseModel):
    """One of the choices in the quick question "Pick the closest one"."""
    type: str
    product: Product                     # an example from the catalogue, the closest one of that type


class Scan(BaseModel):
    id: str = Field(default_factory=new_id)
    user_id: str | None = None           # scanning needs no account (FR1)
    input_kind: ScanInputKind
    episode_id: str | None = None
    tag_source: TagSource = TagSource.none
    flagged: bool = False
    created_at: datetime = Field(default_factory=now)
    processing_ms: int | None = None     # logged for NFR1 (scan < 5 s)


class ScanCreated(BaseModel):
    scan_id: str
    suggested_episode: Episode | None = None
    still: str | None = None             # video scans: the frame the boxes are drawn on (a JPEG data URL)


class ScanResults(BaseModel):
    scan: Scan
    items: list[ItemResults]


class TagRequest(BaseModel):
    episode_id: str | None = None        # None = user skipped


# ---------------------------------------------------------------- confirmations and engagement

class VerifiedStatus(str, Enum):
    pending = "pending"
    approved = "approved"


class VerifiedItemCreate(BaseModel):
    episode_id: str
    product_id: str
    character: str | None = None
    scene_time: str | None = None        # e.g. "00:12:30"


class VerifiedItem(VerifiedItemCreate):
    id: str = Field(default_factory=new_id)
    confirmed_by: str
    status: VerifiedStatus = VerifiedStatus.pending
    approved_by: str | None = None


class Verdict(str, Enum):
    yes = "yes"
    mid = "mid"
    no = "no"


class FeedbackCreate(BaseModel):
    item_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    product_id: str
    verdict: Verdict | None              # None takes the rating back


class Click(BaseModel):
    id: str = Field(default_factory=new_id)
    match_id: str | None = None          # None: opened from a saved item or a product page
    product_id: str
    user_id: str | None = None
    utm_source: str = "sceneseen"
    clicked_at: datetime = Field(default_factory=now)


class SavedItem(BaseModel):
    user_id: str
    product_id: str
    saved_at: datetime = Field(default_factory=now)


# ---------------------------------------------------------------- reports

class ImportReport(BaseModel):
    brand_id: str
    format: str
    imported: int
    skipped_rows: list[int]              # unreadable rows (1-based, header excluded)


class ProductStats(BaseModel):
    product_id: str
    title: str
    views: int
    clicks: int


class BrandReport(BaseModel):
    brand_id: str
    period_days: int
    views: int
    clicks: int
    products: list[ProductStats]         # aggregated only, no user ids (NFR12)
