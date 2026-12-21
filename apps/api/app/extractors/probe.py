from __future__ import annotations

import asyncio
import json
import shutil
import sys
from pathlib import Path
from typing import Any, Optional

import yt_dlp
from pydantic import BaseModel

from app.config import settings
from app.security.url_validator import Platform


class MediaFormat(BaseModel):
    format_id: str
    ext: str
    resolution: Optional[str] = None
    height: Optional[int] = None
    fps: Optional[float] = None
    vcodec: Optional[str] = None
    acodec: Optional[str] = None
    filesize: Optional[int] = None
    has_video: bool = False
    has_audio: bool = False
    url: Optional[str] = None


class MediaItem(BaseModel):
    index: int
    kind: str  # "video" | "image"
    url: str
    width: Optional[int] = None
    height: Optional[int] = None
    ext: Optional[str] = None


class ProbeResponse(BaseModel):
    platform: Platform
    source_url: str
    title: str
    author: Optional[str] = None
    duration_seconds: Optional[float] = None
    thumbnail: Optional[str] = None
    is_carousel: bool = False
    items: list[MediaItem] = []
    formats: list[MediaFormat] = []


def _extract_with_ytdlp(url: str, platform: Platform) -> dict[str, Any]:
    base_opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "skip_download": True,
        "noplaylist": True,
        "source_address": "0.0.0.0",
        "js_runtimes": {"node": {}},
        "remote_components": ["ejs:github"],
    }

    if platform == "instagram" and settings.INSTAGRAM_COOKIES_FILE:
        base_opts["cookiefile"] = settings.INSTAGRAM_COOKIES_FILE
    elif platform == "youtube" and settings.YOUTUBE_COOKIES_FILE:
        base_opts["cookiefile"] = settings.YOUTUBE_COOKIES_FILE

    if platform != "youtube":
        with yt_dlp.YoutubeDL(base_opts) as ydl:
            return ydl.extract_info(url, download=False) or {}

    client_profiles: list[Optional[list[str]]] = [
        None,
        ["ios", "android"],
        ["tv_embedded", "web_safari"],
    ]

    last_exc: Optional[Exception] = None
    for clients in client_profiles:
        opts = dict(base_opts)
        if clients is not None:
            opts["extractor_args"] = {"youtube": {"player_client": clients}}
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=False)
                if info:
                    return info
        except Exception as exc:
            last_exc = exc

    if last_exc is not None:
        msg = str(last_exc)
        if "confirm your age" in msg.lower():
            raise RuntimeError(
                "Age-restricted YouTube video. Set YOUTUBE_COOKIES_FILE in apps/api/.env with an authenticated cookies.txt."
            ) from last_exc
        if "not a bot" in msg.lower():
            raise RuntimeError(
                "YouTube bot verification required. Set YOUTUBE_COOKIES_FILE in apps/api/.env."
            ) from last_exc
        raise last_exc
    return {}


async def _extract_with_gallery_dl(url: str, platform: Platform) -> list[Any]:
    """Run gallery-dl -j safely as an argument array (never shell=True)."""
    gallery_dl_bin = str(Path(sys.executable).parent / "gallery-dl")
    cmd = [gallery_dl_bin, "-j"]
    if platform == "instagram" and settings.INSTAGRAM_COOKIES_FILE:
        cmd.extend(["--cookies", settings.INSTAGRAM_COOKIES_FILE])
    cmd.append(url)

    proc = await asyncio.create_subprocess_exec(
        *cmd,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=25)
    if proc.returncode != 0:
        err_msg = stderr.decode("utf-8", errors="ignore").strip()
        raise RuntimeError(err_msg or "gallery-dl extraction failed")

    raw = stdout.decode("utf-8", errors="ignore").strip()
    if not raw:
        return []
    return json.loads(raw)


async def _measure_video(item: MediaItem) -> None:
    """Replace the stated size with the file's own.

    Pinterest reports the size that was uploaded, not the size of the file it serves.
    """
    ffprobe_bin = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
    try:
        proc = await asyncio.create_subprocess_exec(
            ffprobe_bin, "-v", "error", "-protocol_whitelist", "https,tls,tcp",
            "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", item.url,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
    except OSError:
        return
    try:
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=8)
        width, height = stdout.decode().strip().split(",")[:2]
        item.width, item.height = int(width), int(height)
    except (TimeoutError, ValueError):
        if proc.returncode is None:
            proc.kill()


def _normalize_ytdlp(platform: Platform, source_url: str, info: dict[str, Any]) -> ProbeResponse:
    formats: list[MediaFormat] = []
    for f in info.get("formats") or []:
        vcodec = f.get("vcodec")
        acodec = f.get("acodec")
        has_video = bool(vcodec and vcodec != "none")
        has_audio = bool(acodec and acodec != "none")
        if not has_video and not has_audio:
            continue

        height = f.get("height")
        width = f.get("width")
        res = f"{width}x{height}" if width and height else f.get("resolution")

        size = f.get("filesize") or f.get("filesize_approx")
        if not size and f.get("tbr") and info.get("duration"):
            # tbr is in kbps; convert to bytes
            size = int((float(f["tbr"]) * 1000.0 / 8.0) * float(info["duration"]))

        formats.append(
            MediaFormat(
                format_id=str(f.get("format_id", "")),
                ext=str(f.get("ext", "mp4")),
                resolution=res,
                height=height,
                fps=f.get("fps"),
                vcodec=vcodec if has_video else None,
                acodec=acodec if has_audio else None,
                filesize=size,
                has_video=has_video,
                has_audio=has_audio,
                url=f.get("url"),
            )
        )

    items: list[MediaItem] = []
    seen_thumb_urls: set[str] = set()
    thumbs = sorted(
        (t for t in (info.get("thumbnails") or []) if isinstance(t, dict) and t.get("url")),
        key=lambda t: (t.get("width") or 0) * (t.get("height") or 0),
        reverse=True,
    )
    for t in thumbs:
        t_url = str(t["url"])
        if t_url in seen_thumb_urls:
            continue
        seen_thumb_urls.add(t_url)
        items.append(
            MediaItem(
                index=len(items),
                kind="image",
                url=t_url,
                width=t.get("width"),
                height=t.get("height"),
                ext="jpg" if ".jpg" in t_url else ("webp" if ".webp" in t_url else None),
            )
        )
        if len(items) >= 4:
            break

    if not items and info.get("thumbnail"):
        items.append(
            MediaItem(
                index=0,
                kind="image",
                url=str(info["thumbnail"]),
                ext="jpg",
            )
        )

    return ProbeResponse(
        platform=platform,
        source_url=source_url,
        title=str(info.get("title") or "Untitled Media"),
        author=info.get("uploader") or info.get("channel"),
        duration_seconds=info.get("duration"),
        thumbnail=info.get("thumbnail"),
        is_carousel=False,
        items=items,
        formats=formats,
    )


def _normalize_gallery_dl(platform: Platform, source_url: str, entries: list[Any]) -> ProbeResponse:
    items: list[MediaItem] = []
    title = "Untitled Media"
    author: Optional[str] = None
    thumbnail: Optional[str] = None

    idx = 0
    errors: list[str] = []
    for entry in entries:
        # gallery-dl -j emits tuples/lists: [tag, url, metadata_dict] or [tag, metadata_dict]
        if not isinstance(entry, list) or len(entry) < 2:
            continue
        tag = entry[0]
        if tag == -1 and isinstance(entry[1], dict):
            msg = entry[1].get("message") or entry[1].get("error") or "Extraction failed"
            errors.append(str(msg))
        elif tag == 2 and isinstance(entry[1], dict):
            meta = entry[1]
            title = str(meta.get("description") or meta.get("title") or meta.get("id") or title)[:140]
            author = meta.get("username") or meta.get("owner", {}).get("username")
        elif tag == 3 and isinstance(entry[1], str):
            media_url = entry[1]
            meta = entry[2] if len(entry) > 2 and isinstance(entry[2], dict) else {}
            ext = str(meta.get("extension") or "").lower() or None
            kind = "video" if ext in ("mp4", "mov", "webm", "m4v") else "image"
            if thumbnail is None and kind == "image":
                thumbnail = media_url
            items.append(
                MediaItem(
                    index=idx,
                    kind=kind,
                    url=media_url,
                    width=meta.get("width"),
                    height=meta.get("height"),
                    ext=ext,
                )
            )
            idx += 1

    if not items and errors:
        raise RuntimeError(errors[0])

    return ProbeResponse(
        platform=platform,
        source_url=source_url,
        title=title,
        author=author,
        thumbnail=thumbnail,
        is_carousel=len(items) > 1,
        items=items,
        formats=[],
    )


async def probe_media_url(platform: Platform, url: str) -> ProbeResponse:
    """Probe metadata using yt-dlp for video streams and gallery-dl for image/carousel posts."""
    if platform == "youtube":
        info = await asyncio.to_thread(_extract_with_ytdlp, url, platform)
        return _normalize_ytdlp(platform, url, info)

    if platform == "instagram":
        # Reels/TV route to yt-dlp first; /p/ posts try gallery-dl then fallback to yt-dlp
        if "/reel/" in url or "/tv/" in url:
            info = await asyncio.to_thread(_extract_with_ytdlp, url, platform)
            return _normalize_ytdlp(platform, url, info)

        gallery_err: Optional[Exception] = None
        try:
            entries = await _extract_with_gallery_dl(url, platform)
            parsed = _normalize_gallery_dl(platform, url, entries)
            if parsed.items or parsed.formats:
                return parsed
        except Exception as exc:
            gallery_err = exc

        try:
            info = await asyncio.to_thread(_extract_with_ytdlp, url, platform)
            parsed_yt = _normalize_ytdlp(platform, url, info)
            if parsed_yt.formats or parsed_yt.items:
                return parsed_yt
        except Exception:
            pass

        if gallery_err is not None and "401" in str(gallery_err):
            raise RuntimeError(
                "Instagram blocked anonymous access (401 Unauthorized). Configure INSTAGRAM_COOKIES_FILE in apps/api/.env for authenticated posts."
            ) from gallery_err
        raise RuntimeError(
            str(gallery_err) if gallery_err else "No downloadable media found for this Instagram URL."
        )

    # Pinterest: try gallery-dl for high-res originals/pins, fallback to yt-dlp for video pins
    try:
        entries = await _extract_with_gallery_dl(url, platform)
        parsed = _normalize_gallery_dl(platform, url, entries)
        # "ytdl:" marks a stream gallery-dl hands over; yt-dlp lists its qualities.
        if parsed.items and not any(i.url.startswith("ytdl:") for i in parsed.items):
            await asyncio.gather(*(_measure_video(i) for i in parsed.items if i.kind == "video"))
            return parsed
    except Exception:
        pass

    info = await asyncio.to_thread(_extract_with_ytdlp, url, platform)
    return _normalize_ytdlp(platform, url, info)
