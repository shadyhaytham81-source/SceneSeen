"""GET /products/{id} (FR12), GET /media/...: catalogue photos."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, Response

from ..deps import get_catalogue, get_cutouts, get_store
from ..schemas import ProductDetail
from ..services.catalogue import Catalogue
from ..services.cutouts import Cutouts
from ..services.imaging import thumbnail
from ..store import Store

router = APIRouter(tags=["products"])
CACHE = {"Cache-Control": "public, max-age=604800"}


@router.get("/products/{product_id}", response_model=ProductDetail)
def product(product_id: str, image: str | None = None, store: Store = Depends(get_store), catalogue: Catalogue | None = Depends(get_catalogue)):
    p = store.products.get(product_id)
    if not p:
        raise HTTPException(404, "unknown product")
    images = catalogue.photos(p.id) if catalogue else []
    if catalogue and image in images:                    # opened from a scan: start with the photo that was tapped
        images = [image, *(i for i in images if i != image)]
        p = catalogue.shown(p.id, image)
    return ProductDetail(product=p, images=images or ([p.image_url] if p.image_url else []),
                         similar=catalogue.similar(p.id, 6, p.image_url) if catalogue else [], link=f"/r/{p.id}")


@router.get("/products/{product_id}/cutout")
def cutout(product_id: str, image: str, catalogue: Catalogue | None = Depends(get_catalogue), cutouts: Cutouts = Depends(get_cutouts)):
    """One of the product's own photos without its background. 404: there is no good one, show the photo itself."""
    file = catalogue.photo_file(product_id, image) if catalogue else None
    done = cutouts.get(file) if file else None
    if not done:
        raise HTTPException(404, "no cut-out")
    return FileResponse(done, media_type="image/webp", headers=CACHE)


@router.get("/media/{brand}/{path:path}", include_in_schema=False)
def media(brand: str, path: str, w: int = 0, catalogue: Catalogue | None = Depends(get_catalogue)):
    f = catalogue.image_file(brand, path) if catalogue else None
    if not f:
        raise HTTPException(404, "unknown image")
    if not w:
        return FileResponse(f, headers=CACHE)
    return Response(thumbnail(f, min(max(w, 64), 1600)), media_type="image/jpeg", headers=CACHE)
