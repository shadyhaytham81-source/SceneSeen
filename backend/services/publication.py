"""Product publication: separate from brand approval. A product is public only when its status is `approved` in the column `moderation`
(shown to clients as publication_status = published). Every query that feeds viewers or matching (similar.sellable) already requires it, so
draft, unpublished, rejected, archived and removed products are never listed and never matched.

  pending      waiting for review (policy `manual`, or a product the automatic checks do not accept)
  approved     published
  unpublished  taken down by an administrator (can be published again)
  removed      emergency removal (only an explicit administrator `restore` brings it back)
  rejected     refused in review      archived   hidden by an operator

Brand policy: `manual` = an administrator publishes new products; `auto` = new products that pass validation publish themselves.
Anything that changes what viewers may see or match calls `bump`: caches of live similarity are keyed by `version`."""
from __future__ import annotations

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..db.models import Brand, CatalogueState, Product

PUBLIC = {"approved": "published", "pending": "pending_review", "unpublished": "unpublished", "removed": "removed", "rejected": "rejected",
          "archived": "archived"}


def bump(db: Session) -> None:
    """Catalogue version +1 (in the caller's transaction)."""
    from sqlalchemy.dialects.postgresql import insert
    ins = insert(CatalogueState).values(id=1, version=2)
    db.execute(ins.on_conflict_do_update(index_elements=["id"], set_={"version": CatalogueState.version + 1}))


def version(db: Session) -> int:
    return db.scalar(select(CatalogueState.version).where(CatalogueState.id == 1)) or 1


BLOCKING = ("no_title", "bad_url", "no_image")        # a published product needs a title, a valid http(s) link and at least one REAL (stored) image


def initial_status(policy: str, validation: str) -> str:
    """Moderation value of a NEW product: published at once only under the `auto` policy and with nothing blocking."""
    return "approved" if policy == "auto" and validation != "invalid" else "pending"


def validate(*, title: str, url: str | None, product_type: str | None, price, images: int, sku_conflict: bool = False) -> tuple[str, list[str]]:
    """(status, issues). `images` counts stored (downloaded or uploaded) images. invalid = a blocking problem: it cannot be published.
    attention = publishable, with warnings (no price, unknown type so the AI cannot match it, duplicate SKU)."""
    from .safe_fetch import safe_link
    issues = []
    if not (title or "").strip():
        issues.append("no_title")
    if not safe_link(url or ""):
        issues.append("bad_url")
    if not images:
        issues.append("no_image")
    warn = []
    if product_type is None:
        warn.append("unknown_type")
    if not price:
        warn.append("no_price")
    if sku_conflict:
        warn.append("duplicate_sku")
    return ("invalid" if issues else "attention" if warn else "valid"), issues + warn


def blocking(issues: list[str]) -> list[str]:
    return [i for i in issues if i in BLOCKING]


def stored_images(p: Product) -> int:
    return sum(1 for i in p.images if i.storage_key)


def recheck_images(p: Product) -> None:
    """Photos were added or removed by hand: what the product still lacks, whatever its publication status."""
    p.validation_status, p.validation_issues = validate(title=p.title, url=p.url, product_type=p.product_type, price=p.price, images=stored_images(p),
                                                        sku_conflict="duplicate_sku" in (p.validation_issues or []))


def refresh(db: Session, brand_id: str | None = None) -> int:
    """After images arrive (download, upload, bulk): re-validate and, under the `auto` policy, publish products that now pass.
    Returns how many were published. Never touches rejected, unpublished, removed or archived products."""
    from sqlalchemy.orm import selectinload
    st = select(Product).options(selectinload(Product.images)).where(Product.moderation == "pending")
    if brand_id:
        st = st.where(Product.brand_id == brand_id)
    policies = {b.id: b.publication_policy for b in db.scalars(select(Brand))}
    n = 0
    for p in db.scalars(st):
        recheck_images(p)
        if policies.get(p.brand_id) == "auto" and p.validation_status != "invalid":
            p.moderation = "approved"
            n += 1
    if n:
        bump(db)
    return n


def set_status(db: Session, p: Product, status: str) -> bool:
    if p.moderation == status:
        return False
    p.moderation = status
    return True


def policy_of(db: Session, brand_id: str) -> str:
    return db.scalar(select(Brand.publication_policy).where(Brand.id == brand_id)) or "auto"
