"""POST /scans, PATCH /scans/{id}, GET /scans/{id}/results (FR3-FR8), and tap to fix:
POST /scans/{id}/items/{item id}/refine."""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile
from fastapi.concurrency import run_in_threadpool

from ..auth import current_user
from ..deps import get_scan_service, get_store
from ..schemas import ItemResults, Option, RefineRequest, Scan, ScanCreated, ScanInputKind, ScanResults, TagRequest, User
from ..services.choices import colours, patterns, wearable_types
from ..services.imaging import BadImage
from ..services.scan_service import MAX_BYTES, MAX_VIDEO_BYTES, Forgotten, ScanService
from ..store import Store

router = APIRouter(prefix="/scans", tags=["scans"])


def _scan(store: Store, scan_id: str, user: User | None) -> Scan:
    scan = store.scans.get(scan_id)
    if not scan:
        raise HTTPException(404, "unknown scan")
    if scan.user_id and (not user or user.id != scan.user_id):
        raise HTTPException(403, "not your scan")
    return scan


@router.post("", response_model=ScanCreated, status_code=201)
async def create_scan(image: UploadFile = File(...), kind: ScanInputKind = Form(ScanInputKind.camera),
                      user: User | None = Depends(current_user), svc: ScanService = Depends(get_scan_service)):
    data = await image.read()
    if not data:
        raise HTTPException(400, "empty image")
    if len(data) > (MAX_VIDEO_BYTES if kind == ScanInputKind.video else MAX_BYTES):
        raise HTTPException(413, "image too large")
    try:
        if kind == ScanInputKind.video:
            return await run_in_threadpool(svc.process_video, data, user)
        return await run_in_threadpool(svc.process, data, kind, user)
    except BadImage as e:
        raise HTTPException(415, str(e))


@router.patch("/{scan_id}", response_model=Scan)
def tag_scan(scan_id: str, body: TagRequest, user: User | None = Depends(current_user),
             store: Store = Depends(get_store), svc: ScanService = Depends(get_scan_service)):
    scan = _scan(store, scan_id, user)
    if body.episode_id and body.episode_id not in store.episodes:
        raise HTTPException(404, "unknown episode")
    return svc.tag(scan, body.episode_id)


@router.get("/{scan_id}/results", response_model=ScanResults)
def scan_results(scan_id: str, user: User | None = Depends(current_user), store: Store = Depends(get_store)):
    scan = _scan(store, scan_id, user)
    return ScanResults(scan=scan, items=store.scan_results.get(scan_id, []))


@router.get("/{scan_id}/items/{item_id}/options", response_model=list[Option])
def item_options(scan_id: str, item_id: str, user: User | None = Depends(current_user), store: Store = Depends(get_store),
                 svc: ScanService = Depends(get_scan_service)):
    """The choices of "Pick the closest one". An empty list: the garment is clear, go straight to the products."""
    scan = _scan(store, scan_id, user)
    try:
        return svc.options(scan, item_id)
    except Forgotten:
        return []
    except KeyError:
        raise HTTPException(404, "unknown item")


@router.get("/{scan_id}/items/{item_id}/spotlight")
def item_spotlight(scan_id: str, item_id: str, user: User | None = Depends(current_user), store: Store = Depends(get_store),
                   svc: ScanService = Depends(get_scan_service)):
    """The scanned photo in grey with a hole where the garment is, to lay over the photo. 404: show the plain photo."""
    _scan(store, scan_id, user)
    picture = svc.spotlight.picture(scan_id, item_id) if svc.spotlight else None
    if not picture:
        raise HTTPException(404, "no outline")
    return Response(picture, media_type="image/webp", headers={"Cache-Control": "private, max-age=604800"})


@router.post("/{scan_id}/items/{item_id}/refine", response_model=ItemResults)
def refine_item(scan_id: str, item_id: str, body: RefineRequest, user: User | None = Depends(current_user),
                store: Store = Depends(get_store), svc: ScanService = Depends(get_scan_service)):
    """The viewer says what the garment really is; its products are searched again with that type and colour."""
    scan = _scan(store, scan_id, user)
    if body.type is not None and body.type not in wearable_types():
        raise HTTPException(422, "unknown type")
    if body.colour is not None and body.colour not in colours():
        raise HTTPException(422, "unknown colour")
    if body.pattern is not None and body.pattern not in patterns():
        raise HTTPException(422, "unknown pattern")
    try:
        return svc.refine(scan, item_id, body.type, body.colour, body.asked, body.pattern)
    except Forgotten:
        raise HTTPException(409, "scan again")
    except KeyError:
        raise HTTPException(404, "unknown item")
