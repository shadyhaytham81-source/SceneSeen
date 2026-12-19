"""Check one deployment component's effective environment without opening connections."""

import argparse
import base64
import binascii
import ipaddress
import json
import os
import re
from collections.abc import Mapping
from urllib.parse import urlsplit


def https_origin(value: str) -> bool:
    try:
        url = urlsplit(value)
        host = url.hostname
        if (url.scheme != "https" or not host or url.username is not None
                or url.path not in ("", "/") or url.query or url.fragment):
            return False
        if url.port is not None and not 0 < url.port <= 65535:
            return False
        host = host.rstrip(".").lower()
        try:
            return ipaddress.ip_address(host).is_global
        except ValueError:
            return ("." in host and not host.endswith((".localhost", ".local"))
                    and all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", part) for part in host.split(".")))
    except ValueError:
        return False


def publishable_key(value: str) -> bool:
    if re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]+", value):
        return True
    try:
        _, payload, _ = value.split(".")
        # Classify legacy anon keys without contacting the provider. The provider verifies the signature.
        decoded = json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)))
        return isinstance(decoded, dict) and decoded.get("role") == "anon"
    except (ValueError, binascii.Error):
        return False


def errors(component: str, env: Mapping[str, str]) -> list[str]:
    problems = [f"{key} still holds the template's placeholder" for key, value in env.items() if value.startswith("<") and value.endswith(">")]

    def require(key: str, predicate, message: str) -> None:
        if not predicate(env.get(key, "")):
            problems.append(f"{key} {message}")

    def origin(key: str) -> None:
        require(key, https_origin, "must be an HTTPS origin without a path")

    for key in ("SCENESEEN_PREVIEW_ACCOUNTS", "SCENESEEN_PYTHON", "SCENESEEN_REPO"):
        require(key, lambda value: not value, "must be unset")
    for key in ("SCENESEEN_DEV", "SCENESEEN_OWNER_SETUP", "EXPO_PUBLIC_ALLOW_LAN"):
        require(key, lambda value: value in ("", "0"), "must be unset or 0")
    for key in env:
        if key.startswith(("NEXT_PUBLIC_", "EXPO_PUBLIC_")) and re.search(
                r"SECRET|SERVICE_(?:ROLE|KEY)|DATABASE_URL|PASSWORD|PRIVATE_KEY|ACCESS_TOKEN|REFRESH_TOKEN", key, flags=re.I):
            problems.append(f"{key} must be removed from the public environment")

    if component == "api":
        require("SCENESEEN_ENV", lambda value: value == "production", "must be production")
        require("AUTH_PROVIDER", lambda value: value == "supabase", "must be supabase for unified accounts")
        require("DATABASE_URL", lambda value: value.startswith(("postgresql://", "postgresql+psycopg://")),
                "must use an external PostgreSQL connection")
        origins = (env.get("CORS_ORIGINS") or env.get("WEB_URL", "")).split(",")
        if not all(https_origin(item.strip()) for item in origins):
            problems.append("CORS_ORIGINS must list HTTPS origins")
        for key in ("WEB_URL", "API_URL", "SUPABASE_URL"):
            origin(key)
        require("JWT_SECRET", lambda value: len(value.strip()) >= 32, "must have at least 32 characters")
        require("RATE_LIMIT", lambda value: value in ("", "1"), "must be enabled")
        require("ALLOW_PRIVATE_IMPORT_HOSTS", lambda value: value in ("", "0"), "must be disabled")
        require("AI_INLINE_JOBS", lambda value: value in ("", "0"), "must be disabled with a dedicated worker")
        require("STORAGE", lambda value: value in ("local", "supabase"), "must be local or supabase")
        if env.get("STORAGE") == "supabase":
            require("SUPABASE_SERVICE_KEY", bool, "is required for Supabase Storage")
    elif component == "web":
        require("AUTH_PROVIDER", lambda value: value == "supabase", "must match the API auth provider")
        origin("SUPABASE_URL")
        require("SUPABASE_PUBLISHABLE_KEY", publishable_key, "must use a public project key")
        for key in ("API_URL", "NEXT_PUBLIC_API_URL", "NEXT_PUBLIC_WEB_URL"):
            origin(key)
        require("NODE_ENV", lambda value: value in ("", "production"), "must be unset during build or production")
    elif component == "mobile":
        for key in ("EXPO_PUBLIC_API_URL", "EXPO_PUBLIC_SUPABASE_URL"):
            origin(key)
        require("EXPO_PUBLIC_PLATFORM", lambda value: value == "1", "must be enabled")
        require("EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY", publishable_key,
                "must contain the project's publishable client key")
    return problems


def main() -> int:
    command = argparse.ArgumentParser(description=__doc__)
    command.add_argument("component", choices=("api", "web", "mobile"))
    component = command.parse_args().component
    problems = errors(component, os.environ)
    if problems:
        for problem in problems:
            print(problem)
        return 1
    print(f"{component} deployment environment passed static checks")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

