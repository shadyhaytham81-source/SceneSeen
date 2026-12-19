"""Every route that changes data refuses a stranger, unless it is on the short list of routes meant for everyone.
A new route is covered the day it is written: forgetting its access check fails here."""
import re

PUBLIC = {"/api/v1/auth/register", "/api/v1/auth/login", "/api/v1/auth/refresh", "/api/v1/auth/logout", "/api/v1/events", "/api/v1/events/impressions",
          "/api/v1/contact", "/api/v1/qr/{code}/scan",
          # Guests may scan. Their own scan is opened with the secret it was created with (tests/platform/test_scan_discovery.py).
          "/api/v1/scans", "/api/v1/scans/{scan_id}", "/api/v1/scans/{scan_id}/region"}


def test_write_routes_refuse_strangers(client):
    open_, tried = [], 0
    spec = client.app.openapi()["paths"]                     # the paths as served, with their prefixes
    for path, methods in spec.items():
        for m in set(methods) & {"post", "put", "patch", "delete"}:
            if path in PUBLIC:
                continue
            tried += 1
            url = re.sub(r"\{[^}]+\}", "00000000-0000-0000-0000-000000000000", path)
            code = client.request(m.upper(), url).status_code
            if code not in (401, 403):
                open_.append(f"{m.upper()} {path} -> {code}")
    assert tried > 80
    assert not open_, "\n".join(open_)
