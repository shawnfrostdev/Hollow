from __future__ import annotations

import ipaddress
import socket
from dataclasses import dataclass
from typing import Literal
from urllib.parse import urlparse

Platform = Literal["youtube", "instagram", "pinterest"]

ALLOWED_HOST_PLATFORM: dict[str, Platform] = {
    "youtube.com": "youtube",
    "www.youtube.com": "youtube",
    "m.youtube.com": "youtube",
    "music.youtube.com": "youtube",
    "youtu.be": "youtube",
    "instagram.com": "instagram",
    "www.instagram.com": "instagram",
    "pin.it": "pinterest",
}


# Spelled out: "pinterest." followed by anything would also match pinterest.evil.com.
# Same list as the extension's entrypoints/content/index.ts and the website's format.ts.
PINTEREST_DOMAINS = frozenset(
    f"pinterest.{ending}"
    for ending in (
        "com", "co.uk", "ca", "de", "fr", "es", "it", "at", "ch", "ie", "pt", "se", "dk",
        "nz", "jp", "ph", "co.kr", "com.au", "com.mx", "cl", "ru",
    )
)


class URLValidationError(ValueError):
    """Raised when a submitted URL fails allowlist or SSRF validation."""


@dataclass(frozen=True)
class ValidatedURL:
    url: str
    platform: Platform
    hostname: str


def _is_public_ip(ip_str: str) -> bool:
    ip = ipaddress.ip_address(ip_str)
    return not (
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _match_platform(hostname: str) -> Platform | None:
    host = hostname.lower().rstrip(".")
    if host in ALLOWED_HOST_PLATFORM:
        return ALLOWED_HOST_PLATFORM[host]
    # Either the bare domain or one subdomain, such as www or a country code.
    if host in PINTEREST_DOMAINS or host.partition(".")[2] in PINTEREST_DOMAINS:
        return "pinterest"
    return None


def validate_media_url(raw_url: str) -> ValidatedURL:
    """Validate URL scheme, allowlisted platform domain, and public DNS resolution (SSRF guard)."""
    cleaned = raw_url.strip()
    if not cleaned:
        raise URLValidationError("Please enter a URL.")

    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https"):
        raise URLValidationError("Only http and https URLs are supported.")

    if not parsed.hostname:
        raise URLValidationError("Invalid URL: missing hostname.")

    if parsed.username or parsed.password:
        raise URLValidationError("URLs with embedded credentials are not allowed.")

    platform = _match_platform(parsed.hostname)
    if platform is None:
        raise URLValidationError(
            "Unsupported domain. Hollow currently supports YouTube, Instagram, and Pinterest."
        )

    try:
        addr_info = socket.getaddrinfo(parsed.hostname, None)
    except socket.gaierror as exc:
        raise URLValidationError(f"Could not resolve hostname: {parsed.hostname}") from exc

    resolved_ips = {info[4][0] for info in addr_info if info[4]}
    if not resolved_ips:
        raise URLValidationError("Hostname did not resolve to any IP address.")

    for ip_str in resolved_ips:
        if not _is_public_ip(ip_str):
            raise URLValidationError("Target resolves to a restricted internal IP address.")

    normalized = parsed._replace(scheme="https").geturl()
    return ValidatedURL(url=normalized, platform=platform, hostname=parsed.hostname.lower())
