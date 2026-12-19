"""Download a catalogue image from a URL a brand supplied. Guards against SSRF: http(s) only, public addresses only
(checked on the address actually connected to, so DNS rebinding does not help), every redirect re-checked, size capped."""
from __future__ import annotations

import ipaddress
import socket
import time
from urllib.parse import urljoin, urlsplit

import httpcore
import httpx

from ..settings import get_settings


TOTAL_SECONDS = 30


class FetchError(Exception):
    pass


def public_ip(host: str, port: int) -> str:
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError, ValueError) as e:
        raise FetchError("the address could not be found") from e
    ips = [i[4][0] for i in infos]
    if not ips:
        raise FetchError("the address could not be found")
    if not get_settings().allow_private_import_hosts:
        for ip in ips:
            a = ipaddress.ip_address(ip.split("%")[0])
            if not a.is_global or a.is_multicast:
                raise FetchError("the address is not public")
    return ips[0]


class _PinnedBackend(httpcore.NetworkBackend):
    """Resolve once, check, and connect to exactly that address."""

    def __init__(self):
        self._b = httpcore.SyncBackend()

    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        return self._b.connect_tcp(public_ip(host, port), port, timeout, local_address, socket_options)

    def connect_unix_socket(self, *a, **k):
        raise FetchError("not allowed")

    def sleep(self, seconds):
        self._b.sleep(seconds)


class _Transport(httpx.HTTPTransport):
    def __init__(self):
        super().__init__(trust_env=False)
        self._pool = httpcore.ConnectionPool(network_backend=_PinnedBackend(), ssl_context=httpx.create_ssl_context(trust_env=False),
                                             max_connections=4)


def check_url(url: str) -> str:
    try:
        u = urlsplit(url.strip())
        u.port, u.hostname               # both raise on malformed input
    except ValueError as e:
        raise FetchError("the link is malformed") from e
    if u.scheme not in ("http", "https") or not u.hostname or u.username or u.password:
        raise FetchError("only plain http(s) links are allowed")
    return u.geturl()


def fetch_response(url: str, max_mb: int = 8, redirects: int = 3, accept: str = "*/*", user_agent: str = "SceneSeenCatalogue/1.0") -> tuple[int, dict, bytes]:
    """(status, headers, body) of a GET through the SSRF-safe transport. Does not raise for HTTP error statuses (the caller decides);
    raises FetchError for unsafe or unreachable addresses, too many redirects, timeouts and bodies over the size cap."""
    url = check_url(url)
    deadline = time.monotonic() + TOTAL_SECONDS
    try:
        with httpx.Client(transport=_Transport(), timeout=15, follow_redirects=False,
                          headers={"User-Agent": user_agent, "Accept": accept}) as c:
            for _ in range(redirects + 1):
                with c.stream("GET", url) as r:
                    if r.is_redirect:
                        url = check_url(urljoin(url, r.headers.get("location", "")))
                        continue
                    buf = bytearray()
                    for chunk in r.iter_bytes():
                        buf += chunk
                        if time.monotonic() > deadline:
                            raise FetchError("the download took too long")
                        if len(buf) > max_mb * 1024 * 1024:
                            raise FetchError(f"the response is larger than {max_mb} MB")
                    return r.status_code, {k.lower(): v for k, v in r.headers.items()}, bytes(buf)
            raise FetchError("too many redirects")
    except (httpx.HTTPError, httpx.InvalidURL, UnicodeError) as e:
        raise FetchError(f"download failed ({type(e).__name__})") from e


def fetch_image(url: str, max_mb: int = 8, redirects: int = 3) -> bytes:
    status, _, body = fetch_response(url, max_mb, redirects, "image/*")
    if status != 200:
        raise FetchError(f"the server answered {status}")
    return body


def safe_link(url: str | None) -> str | None:
    """A shop link we are willing to send a viewer to."""
    if not url:
        return None
    try:
        return check_url(url)
    except (FetchError, ValueError):
        return None
