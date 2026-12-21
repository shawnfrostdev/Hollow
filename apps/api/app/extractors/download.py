from __future__ import annotations

import asyncio
import logging
import re
import shutil
import subprocess
import time
import unicodedata
import uuid
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, AsyncIterator, Literal, Optional

import httpx
import yt_dlp

from app.config import settings
from app.security.url_validator import Platform

logger = logging.getLogger("uvicorn.error")

CHUNK_SIZE = 10 * 1024 * 1024  # 10 MB chunks bypass YouTube CDN throttling

H264_MAX_SIDE = 4096
MAX_READY_WAIT = 30  # seconds
MAX_RETRIES = 4  # in a row, without receiving anything
# What FFmpeg says when part of a playlist is missing. It carries on regardless.
SOURCE_GAP = re.compile(rb"ends prematurely|Failed to open segment")
RETRY_DELAY = 1  # seconds, longer after each try


@dataclass
class ProxyTrack:
    url: str
    headers: dict[str, str]
    filesize: Optional[int] = None
    is_hls: bool = False
    failed: bool = False


@dataclass
class ResolvedStream:
    filename: str
    media_type: str
    ffmpeg_args: list[str]
    proxy_ids: list[str]


PROXY_TRACKS: dict[str, ProxyTrack] = {}


def _safe_filename(title: str, ext: str) -> str:
    # Keep letters, digits and marks: Hindi, for one, writes its vowels as marks.
    kept = "".join(
        c if c in "._-" or unicodedata.category(c)[0] in "LNM" else " "
        for c in unicodedata.normalize("NFKC", title)
    )
    cleaned = re.sub(r"[\s_]+", "_", kept).strip("._")
    # File systems count bytes, and non-Latin letters take several each.
    base = cleaned[:80].encode()[:200].decode(errors="ignore") or "hollow_media"
    return f"{base}.{ext}"


@lru_cache
def _has_encoder(ffmpeg_bin: str, name: str) -> bool:
    listing = subprocess.run([ffmpeg_bin, "-hide_banner", "-encoders"], capture_output=True, text=True)
    return f" {name} " in listing.stdout


def _encode_for_editing(ffmpeg_bin: str, video: dict[str, Any]) -> list[str]:
    """Convert AV1/VP9, which After Effects and Premiere often cannot open.

    H.264 up to 4K. Above that editors' H.264 decoders give up, and HDR needs
    10 bits, so both use HEVC.
    """
    hdr = str(video.get("dynamic_range") or "SDR") != "SDR"
    side = max(video.get("width") or 0, video.get("height") or 0)
    if side <= H264_MAX_SIDE and not hdr:
        return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"]

    if _has_encoder(ffmpeg_bin, "hevc_videotoolbox"):
        codec = ["-c:v", "hevc_videotoolbox", "-q:v", "70", "-pix_fmt", "p010le" if hdr else "yuv420p"]
    else:
        codec = ["-c:v", "libx265", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p10le" if hdr else "yuv420p"]
    return [*codec, "-tag:v", "hvc1"]


def _hls_input(track: ProxyTrack) -> list[str]:
    """FFmpeg input for a playlist, which the byte-range proxy cannot relay."""
    headers = "".join(f"{name}: {value}\r\n" for name, value in track.headers.items())
    return [
        # A playlist can name any address: keep FFmpeg off local files and plain http.
        "-protocol_whitelist",
        "https,tls,tcp,crypto",
        # Without this, FFmpeg stops after one segment when a playlist keeps all
        # its segments in a single file, as Pinterest's do.
        "-http_seekable",
        "0",
        "-headers",
        headers,
        "-i",
        track.url,
    ]


def _h264(filters: str = "") -> str:
    """Format selector for H.264, which Premiere and Resolve edit most reliably.

    Plain files only: the range proxy cannot relay HLS playlists.
    """
    video = f"bestvideo{filters}[vcodec^=avc1][protocol=https]"
    return f"{video}+bestaudio[ext=m4a]/{video}+bestaudio"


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
        # At equal resolution take standard range: HDR looks washed out once converted.
        "format_sort": ["res", "hdr:SDR"],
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
                f"{_h264(f'[height={height}]')}/"
                f"bestvideo[height={height}][dynamic_range=SDR][protocol=https]+bestaudio[ext=m4a]/"
                f"bestvideo[height={height}][protocol=https]+bestaudio[ext=m4a]/"
                f"bestvideo[height<={height}][ext=mp4]+bestaudio[ext=m4a]/"
                f"bestvideo[height<={height}]+bestaudio/"
                f"best[height<={height}]/best"
            )
        else:
            fallback = "bestvideo+bestaudio/best"
            if platform == "instagram":
                # Instagram's complete files are H.264 (without saying so) but stop at
                # 720p. Anything larger is VP9, which is converted below.
                fallback = (
                    "bestvideo[height>1280]+bestaudio/bestvideo[width>1280]+bestaudio/"
                    f"best[format_id!^=dash][protocol=https]/{fallback}"
                )
            base_opts["format"] = f"{_h264()}/{fallback}"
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
                        filesize=f.get("filesize"),
                        is_hls=str(f.get("protocol") or "").startswith("m3u8"),
                    )
                )
    elif info.get("url"):
        tracks.append(
            ProxyTrack(
                url=str(info["url"]),
                headers=dict(info.get("http_headers") or {}),
                filesize=info.get("filesize"),
                is_hls=str(info.get("protocol") or "").startswith("m3u8"),
            )
        )

    if not tracks:
        raise RuntimeError("No stream URL found.")

    # YouTube answers 403 until a few seconds after it hands out a URL.
    ready_at = max((f.get("available_at") or 0 for f in req_formats or [info]), default=0)
    time.sleep(min(max(ready_at - time.time(), 0), MAX_READY_WAIT))

    proxy_ids: list[str] = []
    args: list[str] = [ffmpeg_bin, "-loglevel", "error"]
    for trk in tracks:
        if trk.is_hls:
            args.extend(_hls_input(trk))
            continue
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

        video = req_formats[0] if req_formats else info
        convert = str(video.get("vcodec") or "").startswith(("vp", "av01"))

        is_aac = audio_codec.startswith("mp4a") or audio_codec == "aac"
        if len(tracks) >= 2:
            args.extend(["-map", "0:v:0", "-map", "1:a:0"])
        if is_aac and any(trk.is_hls for trk in tracks):
            # Playlist segments carry AAC in a form MP4 does not accept as is.
            args.extend(["-bsf:a", "aac_adtstoasc"])
        args.extend(
            [
                *(
                    _encode_for_editing(ffmpeg_bin, video)
                    if convert
                    else ["-c:v", "copy"]
                ),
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


async def ensure_filesize(track: ProxyTrack) -> None:
    """Learn the exact size from the CDN when yt-dlp does not report one.

    FFmpeg seeks inside MP4 files, which only works when the proxy can send an
    exact Content-Range. Without it, output stops after the file header.
    """
    if track.filesize:
        return
    async with httpx.AsyncClient(
        headers=track.headers, follow_redirects=True, timeout=30.0
    ) as client:
        async with client.stream("GET", track.url, headers={"Range": "bytes=0-0"}) as resp:
            total = resp.headers.get("content-range", "").rpartition("/")[2]
            if resp.status_code == 200:
                total = resp.headers.get("content-length", "")
    if total.isdigit():
        track.filesize = int(total)


async def stream_chunked_upstream(
    track: ProxyTrack,
    start: int = 0,
    end: Optional[int] = None,
) -> AsyncIterator[bytes]:
    """Fetch upstream media in 10MB HTTP Range chunks with background prefetching."""
    queue: asyncio.Queue[Optional[bytes]] = asyncio.Queue(maxsize=64)

    async def _fetch() -> None:
        offset = start
        attempts = 0
        async with httpx.AsyncClient(
            headers=track.headers,
            follow_redirects=True,
            timeout=30.0,
        ) as client:
            while end is None or offset <= end:
                chunk_end = offset + CHUNK_SIZE - 1
                if end is not None:
                    chunk_end = min(chunk_end, end)

                try:
                    headers = {"Range": f"bytes={offset}-{chunk_end}"}
                    async with client.stream("GET", track.url, headers=headers) as resp:
                        if resp.status_code == 416:
                            return
                        resp.raise_for_status()
                        if resp.status_code == 200 and offset > 0:
                            raise RuntimeError("The server cannot resume this file.")

                        async for piece in resp.aiter_bytes(262144):
                            offset += len(piece)
                            attempts = 0
                            await queue.put(piece)
                except httpx.HTTPError:
                    attempts += 1
                    if attempts > MAX_RETRIES:
                        raise
                    await asyncio.sleep(RETRY_DELAY * attempts)
                    continue

                # Without a known size, a short answer means the end of the file.
                if resp.status_code == 200 or (end is None and offset <= chunk_end):
                    return

    async def _producer() -> None:
        try:
            await _fetch()
        except Exception as exc:
            track.failed = True
            logger.warning("Source stopped early: %s", type(exc).__name__)
        # Not in a "finally": when cancelled nobody empties the queue, so this
        # would wait forever on a full one.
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
    assert proc.stdout is not None and proc.stderr is not None

    async def _watch(messages: asyncio.StreamReader) -> bool:
        gap = False
        async for line in messages:
            logger.warning("FFmpeg: %s", line.decode(errors="replace").strip())
            gap = gap or bool(SOURCE_GAP.search(line))
        return gap

    watcher = asyncio.create_task(_watch(proc.stderr))
    tracks = [PROXY_TRACKS[tid] for tid in resolved.proxy_ids if tid in PROXY_TRACKS]
    try:
        while True:
            chunk = await proc.stdout.read(131072)
            if not chunk:
                break
            yield chunk
        # Break the connection, so the browser reports a failed download
        # instead of keeping a cut-off file.
        if await proc.wait() != 0:
            raise RuntimeError(f"FFmpeg exited with code {proc.returncode}.")
        # FFmpeg takes a source that stops early for a finished one.
        if await watcher or any(track.failed for track in tracks):
            raise RuntimeError("The source stopped before the end.")
    finally:
        if proc.returncode is None:
            proc.kill()
        await proc.wait()
        watcher.cancel()
        for tid in resolved.proxy_ids:
            PROXY_TRACKS.pop(tid, None)
