"""One error shape for the whole API: {"error": {"code", "message", "fields"?}}."""
from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError, IntegrityError
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("sceneseen.api")
CODES = {400: "bad_request", 401: "unauthenticated", 403: "forbidden", 404: "not_found", 409: "conflict", 413: "too_large",
         415: "unsupported_media", 422: "invalid", 429: "rate_limited", 503: "unavailable"}


class ApiError(Exception):
    def __init__(self, status: int, message: str, code: str | None = None, headers: dict | None = None, **extra):
        self.status, self.message, self.code, self.headers, self.extra = status, message, code or CODES.get(status, "error"), headers, extra


def _body(code, message, **extra):
    return {"error": {"code": code, "message": message, **extra}}


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api(_: Request, e: ApiError):
        return JSONResponse(jsonable_encoder(_body(e.code, e.message, **e.extra)), e.status, headers=e.headers)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException):
        return JSONResponse(_body(CODES.get(e.status_code, "error"), str(e.detail)), e.status_code, headers=e.headers)

    @app.exception_handler(RequestValidationError)
    async def _invalid(_: Request, e: RequestValidationError):
        fields = [{"field": ".".join(str(x) for x in d["loc"][1:]), "message": d["msg"]} for d in e.errors()]
        return JSONResponse(jsonable_encoder(_body("invalid", "Some fields are not valid.", fields=fields)), 422)

    @app.exception_handler(IntegrityError)
    async def _integrity(_: Request, e: IntegrityError):
        log.info("integrity error: %s", e.orig)
        return JSONResponse(_body("conflict", "This conflicts with something that already exists or is still in use."), 409)

    @app.exception_handler(DataError)
    async def _data(_: Request, e: DataError):
        return JSONResponse(_body("not_found", "No such item."), 404)      # e.g. an id that is not a UUID
