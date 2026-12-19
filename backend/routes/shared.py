"""Read-only hosted reporting. No changes to the team's phone routes or database."""
from __future__ import annotations

import os
from datetime import date
from typing import Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Query, Request, Response

from ..auth import current_user, require_admin, require_user
from ..db.session import session_scope
from ..errors import ApiError
from ..services.shared_insights import Filters, Project, cache, export_csv, hosted_scope, project, report
from ..settings import get_settings

router = APIRouter(prefix="/shared", tags=["shared analytics"])


def permission(request: Request) -> tuple[Project, str | None]:
    """Use either local demo administration on this machine or hosted authorization, never both."""
    kind, _, token = request.headers.get("Authorization", "").partition(" ")
    if kind.lower() != "bearer" or not token.strip():
        raise ApiError(401, "Please sign in.")
    if os.getenv("SCENESEEN_SHARED_LOCAL_ADMIN") == "1":
        settings = get_settings()
        loopback = {"127.0.0.1", "localhost", "::1"}
        if (settings.production or settings.auth_provider != "local" or settings.database_url or not settings.demo
                or not request.client or request.client.host not in loopback
                or urlsplit(settings.web_url).hostname not in loopback or urlsplit(settings.api_url).hostname not in loopback):
            raise ApiError(403, "Local review requires a loopback demo session.")
        with session_scope() as db:
            require_admin(require_user(current_user(request, db)))
        return project(), None
    if os.getenv("SCENESEEN_SHARED_AUTH") == "1":
        source = project()
        with source.client() as client:
            return source, hosted_scope(client, token.strip())
    raise ApiError(403, "Shared reporting has not been enabled.")


def filters(brand_id: str | None = Query(None, min_length=1, max_length=160),
            category: str | None = Query(None, min_length=1, max_length=120),
            start: date | None = None, end: date | None = None, q: str = Query("", max_length=160),
            sort: Literal["generated", "no", "missing", "title", "clicks", "saves"] = "generated",
            missing: bool = False, limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0)):
    if start and end and end < start:
        raise ApiError(422, "Choose an end date on or after the start date.")
    return Filters(brand_id, category, start, end, q, sort, missing, limit, offset)


def _result(grant: tuple[Project, str | None], f: Filters, export=False):
    source, scope = grant
    if scope is not None and f.brand_id not in (None, scope):
        raise ApiError(404, "No such brand.")
    snapshot, stale = cache.get(source)
    result = report(snapshot.rows, f, scope, export=export)
    return dict(as_of=snapshot.as_of, stale=stale, **result)


@router.get("/insights")
def insights(grant=Depends(permission), f: Filters = Depends(filters)):
    """UTC ranges apply to scans, generated results, current ratings by update date and redirects.
    Inventory, saves and approved episode links describe current state. They do not establish exposure.
    Brand/category totals for scans count distinct scans returning that brand/category.
    Search text, missing and pagination affect the products list only.
    """
    return _result(grant, f)


@router.get("/insights.csv")
def download(grant=Depends(permission), f: Filters = Depends(filters)):
    """Full filtered product report. No feedback authors, scan records or viewer identifiers."""
    data = export_csv(_result(grant, f, export=True), f)
    return Response(data, media_type="text/csv", headers={"Content-Disposition": 'attachment; filename="sceneseen-shared.csv"'})


# Only the editorial selection can be viewed by a guest on the isolated demo.
_REEL = {
    "burgundy": ["organdy-9979850129724", "in_your_shoe-8386957705437"],
    "blue": ["in_your_shoe-9460161839325", "organdy-8453822120252"],
    "black": ["organdy-10189451526460", "in_your_shoe-9594178863325"],
    "white": ["organdy-8453675352380"],
}


@router.get("/reel")
def reel(request: Request, response: Response):
    import httpx
    settings = get_settings()
    if (os.getenv("SCENESEEN_SHARED_LOCAL_ADMIN") != "1" or settings.production or not settings.demo
            or settings.auth_provider != "local" or settings.database_url or not request.client
            or request.client.host not in ("127.0.0.1", "::1")
            or request.url.hostname not in ("127.0.0.1", "localhost", "::1")):
        raise ApiError(404, "Not found.")
    ids = [sku for group in _REEL.values() for sku in group]
    fields = ("id", "brand_id", "title", "price", "product_url", "image_url")
    try:
        with project().client() as client:
            result = client.get("/rest/v1/products", params={"select": ",".join(fields), "id": "in.(" + ",".join(ids) + ")"})
            result.raise_for_status()
            rows = {}
            for p in result.json():
                host = {"organdy": "organdyshop.com", "in_your_shoe": "inyourshoe.com"}.get(p["brand_id"])
                if (p["id"] in ids and host and (p["product_url"] or "").startswith(f"https://{host}/products/")
                        and (p["image_url"] or "").startswith("https://cdn.shopify.com/")):
                    rows[p["id"]] = {field: p[field] for field in fields}
    except (httpx.HTTPError, KeyError, ValueError, TypeError):
        raise ApiError(503, "Catalogue unavailable.")
    response.headers["Cache-Control"] = "private, max-age=180"
    return {k: [rows[i] for i in group if i in rows] for k, group in _REEL.items()}
