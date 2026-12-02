from __future__ import annotations

import asyncio
import re
import shutil
import uuid
from dataclasses import dataclass
from typing import Any, AsyncIterator, Literal, Optional

import httpx
import yt_dlp

from app.config import settings
from app.security.url_validator import Platform

CHUNK_SIZE = 10 * 1024 * 1024  # 10 MB chunks bypass YouTube CDN throttling


@dataclass
class ProxyTrack:
    url: str
    headers: dict[str, str]
    filesize: Optional[int] = None


@dataclass
class ResolvedStream:
    filename: str
    media_type: str
    ffmpeg_args: list[str]
    proxy_ids: list[str]


PROXY_TRACKS: dict[str, ProxyTrack] = {}


def _safe_filename(title: str, ext: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", title).strip("._")
    base = cleaned[:80] or "hollow_media"
    return f"{base}.{ext}"


def _resolve_ytdlp_stream(
    url: str,
    platform: Platform,
    mode: Literal["video", "audio"],
    height: Optional[int],
    audio_format: Literal["mp3", "mp4", "wav"],
    proxy_base_url: str,
) -> ResolvedStream:
    ffmpeg_bin = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"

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

    if mode == "video":
        if height:
            base_opts["format"] = (
                f"bestvideo[height<={height}][ext=mp4]+bestaudio[ext=m4a]/"
                f"bestvideo[height<={height}]+bestaudio/"
                f"best[height<={height}]/best"
            )
        else:
            base_opts["format"] = "bestvideo+bestaudio/best"
    else:
        base_opts["format"] = "bestaudio/best"

    client_profiles: list[Optional[list[str]]] = (
        [None, ["ios", "android"], ["tv_embedded", "web_safari"]]
        if platform == "youtube"
        else [None]
    )

    info: Optional[dict[str, Any]] = None
    last_exc: Optional[Exception] = None
    for clients in client_profiles:
        opts = dict(base_opts)
        if clients is not None:
            opts["extractor_args"] = {"youtube": {"player_client": clients}}
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                extracted = ydl.extract_info(url, download=False)
                if extracted:
                    info = extracted
                    break
        except Exception as exc:
            last_exc = exc

    if not info:
        if last_exc is not None:
            raise last_exc
        raise RuntimeError("Could not resolve media stream.")

    title = str(info.get("title") or "hollow_media")
    req_formats = info.get("requested_formats") or []

    tracks: list[ProxyTrack] = []
    if req_formats:
        for f in req_formats:
            if f.get("url"):
                tracks.append(
                    ProxyTrack(
                        url=str(f["url"]),
                        headers=dict(f.get("http_headers") or {}),
                        filesize=f.get("filesize") or f.get("filesize_approx"),
                    )
                )
    elif info.get("url"):
        tracks.append(
            ProxyTrack(
                url=str(info["url"]),
                headers=dict(info.get("http_headers") or {}),
                filesize=info.get("filesize") or info.get("filesize_approx"),
            )
        )

    if not tracks:
        raise RuntimeError("No stream URL found.")

    proxy_ids: list[str] = []
    args: list[str] = [ffmpeg_bin, "-loglevel", "error"]
    for trk in tracks:
        tid = uuid.uuid4().hex
        PROXY_TRACKS[tid] = trk
        proxy_ids.append(tid)
        args.extend(["-i", f"{proxy_base_url}/_proxy/{tid}"])

    if mode == "video":
        audio_codec = ""
        if req_formats and len(req_formats) >= 2:
            audio_codec = str(req_formats[1].get("acodec") or "")
        elif info.get("acodec"):
            audio_codec = str(info.get("acodec") or "")

        is_aac = audio_codec.startswith("mp4a") or audio_codec == "aac"
        if len(tracks) >= 2:
            args.extend(["-map", "0:v:0", "-map", "1:a:0"])
        args.extend(
            [
                "-c:v",
                "copy",
                "-c:a",
                "copy" if is_aac else "aac",
                "-movflags",
                "frag_keyframe+empty_moov",
                "-f",
                "mp4",
                "pipe:1",
            ]
        )
        return ResolvedStream(
            filename=_safe_filename(title, "mp4"),
            media_type="video/mp4",
            ffmpeg_args=args,
            proxy_ids=proxy_ids,
        )

    if audio_format == "mp3":
        args.extend(["-vn", "-c:a", "libmp3lame", "-b:a", "320k", "-f", "mp3", "pipe:1"])
        return ResolvedStream(
            filename=_safe_filename(title, "mp3"),
            media_type="audio/mpeg",
            ffmpeg_args=args,
            proxy_ids=proxy_ids,
        )
    if audio_format == "wav":
        args.extend(["-vn", "-c:a", "pcm_s24le", "-ar", "48000", "-f", "wav", "pipe:1"])
        return ResolvedStream(
            filename=_safe_filename(title, "wav"),
            media_type="audio/wav",
            ffmpeg_args=args,
            proxy_ids=proxy_ids,
        )

    args.extend(
        [
            "-vn",
            "-c:a",
            "aac",
            "-b:a",
            "256k",
            "-movflags",
            "frag_keyframe+empty_moov",
            "-f",
            "mp4",
            "pipe:1",
        ]
    )
    return ResolvedStream(
        filename=_safe_filename(title, "mp4"),
        media_type="audio/mp4",
        ffmpeg_args=args,
        proxy_ids=proxy_ids,
    )


async def resolve_media_stream(
    url: str,
    platform: Platform,
    mode: Literal["video", "audio"],
    height: Optional[int] = None,
    audio_format: Literal["mp3", "mp4", "wav"] = "mp3",
    proxy_base_url: str = "http://127.0.0.1:8000",
) -> ResolvedStream:
    """Resolve direct stream URLs and register 10MB range-chunked proxy tracks for FFmpeg."""
    return await asyncio.to_thread(
        _resolve_ytdlp_stream,
        url,
        platform,
        mode,
        height,
        audio_format,
        proxy_base_url,
    )


async def stream_chunked_upstream(
    track: ProxyTrack,
    start: int = 0,
    end: Optional[int] = None,
) -> AsyncIterator[bytes]:
    """Fetch upstream media in 10MB HTTP Range chunks with background prefetching."""
    queue: asyncio.Queue[Optional[bytes]] = asyncio.Queue(maxsize=64)

    async def _producer() -> None:
        try:
            async with httpx.AsyncClient(
                headers=track.headers,
                follow_redirects=True,
                timeout=30.0,
            ) as client:
                offset = start
                while True:
                    if end is not None and offset > end:
                        break
                    chunk_end = offset + CHUNK_SIZE - 1
                    if end is not None:
                        chunk_end = min(chunk_end, end)

                    headers = {"Range": f"bytes={offset}-{chunk_end}"}
                    async with client.stream("GET", track.url, headers=headers) as resp:
                        if resp.status_code == 416:
                            break
                        if resp.status_code not in (200, 206):
                            resp.raise_for_status()

                        received = 0
                        async for piece in resp.aiter_bytes(262144):
                            received += len(piece)
                            await queue.put(piece)

                        if resp.status_code == 200 or received < (chunk_end - offset + 1):
                            break
                        offset += received
        finally:
            await queue.put(None)

    task = asyncio.create_task(_producer())
    try:
        while True:
            item = await queue.get()
            if item is None:
                break
            yield item
    finally:
        if not task.done():
            task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def stream_ffmpeg_output(resolved: ResolvedStream) -> AsyncIterator[bytes]:
    """Spawn FFmpeg reading from the chunked local proxy and yield output bytes."""
    proc = await asyncio.create_subprocess_exec(
        *resolved.ffmpeg_args,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    assert proc.stdout is not None
    try:
        while True:
            chunk = await proc.stdout.read(131072)
            if not chunk:
                break
            yield chunk
    finally:
        if proc.returncode is None:
            proc.kill()
        await proc.wait()
        for tid in resolved.proxy_ids:
            PROXY_TRACKS.pop(tid, None)
