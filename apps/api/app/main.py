from __future__ import annotations

import uuid
from contextlib import aclosing, asynccontextmanager
from typing import AsyncIterator, Literal, Optional
from urllib.parse import quote

from arq import create_pool
from arq.connections import ArqRedis, RedisSettings
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel

from app.config import settings
from app.extractors.download import (
    PROXY_TRACKS,
    ResolvedStream,
    ensure_filesize,
    resolve_media_stream,
    stream_chunked_upstream,
    stream_ffmpeg_output,
)
from app.extractors.probe import ProbeResponse, probe_media_url
from app.security.url_validator import URLValidationError, validate_media_url

STREAM_TOKENS: dict[str, ResolvedStream] = {}


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manage Redis/arq connection pool across application lifecycle."""
    redis_pool: Optional[ArqRedis] = None
    try:
        redis_pool = await create_pool(RedisSettings.from_dsn(settings.REDIS_URL))
    except Exception:
        redis_pool = None

    app.state.redis = redis_pool
    yield
    if app.state.redis is not None:
        await app.state.redis.close()


app = FastAPI(title=settings.APP_NAME, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ProbeRequest(BaseModel):
    url: str


class ResolveStreamRequest(BaseModel):
    url: str
    mode: Literal["video", "audio"] = "video"
    height: Optional[int] = None
    audio_format: Literal["mp3", "mp4", "wav"] = "mp3"


@app.get("/health")
async def health() -> dict[str, object]:
    """Basic liveness and Redis pool check."""
    return {
        "status": "ok",
        "service": "hollow-api",
        "redis_connected": app.state.redis is not None,
    }


@app.post("/api/probe", response_model=ProbeResponse)
async def probe_url(payload: ProbeRequest) -> ProbeResponse:
    """Validate URL against SSRF rules and extract platform metadata."""
    try:
        validated = validate_media_url(payload.url)
    except URLValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    try:
        return await probe_media_url(validated.platform, validated.url)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Extraction failed: {exc}") from exc


@app.post("/api/resolve-stream")
async def resolve_stream_endpoint(
    payload: ResolveStreamRequest,
    request: Request,
) -> dict[str, str]:
    """Resolve upstream media URLs without downloading, returning a live stream endpoint."""
    try:
        validated = validate_media_url(payload.url)
    except URLValidationError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    proxy_base = str(request.base_url).rstrip("/")
    try:
        resolved = await resolve_media_stream(
            url=validated.url,
            platform=validated.platform,
            mode=payload.mode,
            height=payload.height,
            audio_format=payload.audio_format,
            proxy_base_url=proxy_base,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Stream resolution failed: {exc}") from exc

    token = uuid.uuid4().hex
    STREAM_TOKENS[token] = resolved
    return {
        "token": token,
        "filename": resolved.filename,
        "stream_url": f"/api/stream/{token}",
    }


@app.head("/_proxy/{track_id}")
@app.get("/_proxy/{track_id}")
async def proxy_track(track_id: str, request: Request) -> Response:
    """Internal 10MB Range-chunked proxy feeding FFmpeg at full CDN speed."""
    track = PROXY_TRACKS.get(track_id)
    if track is None:
        raise HTTPException(status_code=404, detail="Track not found.")

    await ensure_filesize(track)

    if request.method == "HEAD":
        headers = {"Accept-Ranges": "bytes"}
        if track.filesize:
            headers["Content-Length"] = str(track.filesize)
        return Response(status_code=200, headers=headers)

    range_header = request.headers.get("range")
    start = 0
    end: Optional[int] = None
    status_code = 200
    resp_headers: dict[str, str] = {"Accept-Ranges": "bytes"}

    if range_header and range_header.startswith("bytes="):
        spec = range_header.removeprefix("bytes=").split(",")[0]
        parts = spec.split("-", 1)
        if parts[0]:
            start = int(parts[0])
        if len(parts) > 1 and parts[1]:
            end = int(parts[1])
        elif track.filesize:
            end = track.filesize - 1
        status_code = 206
        if track.filesize:
            actual_end = end if end is not None else track.filesize - 1
            resp_headers["Content-Range"] = f"bytes {start}-{actual_end}/{track.filesize}"
            resp_headers["Content-Length"] = str(max(0, actual_end - start + 1))
    elif track.filesize:
        resp_headers["Content-Length"] = str(track.filesize)

    return StreamingResponse(
        stream_chunked_upstream(track, start=start, end=end),
        status_code=status_code,
        media_type="application/octet-stream",
        headers=resp_headers,
    )


@app.get("/api/stream/{token}")
async def stream_media(token: str) -> StreamingResponse:
    """Stream FFmpeg-muxed/transcoded bytes directly into the browser download manager."""
    resolved = STREAM_TOKENS.pop(token, None)
    if resolved is None:
        raise HTTPException(status_code=404, detail="Stream token expired or not found.")

    # Wait for the first bytes: once headers are sent, an error can only become an
    # empty file in the user's downloads.
    output = stream_ffmpeg_output(resolved)
    try:
        first = await anext(output)
    except (StopAsyncIteration, RuntimeError) as exc:
        raise HTTPException(status_code=502, detail="The video could not be read.") from exc

    async def body() -> AsyncIterator[bytes]:
        async with aclosing(output):
            yield first
            async for chunk in output:
                yield chunk

    # Headers are ASCII only, so the full name goes in the encoded form.
    ascii_name = resolved.filename if resolved.filename.isascii() else f"hollow_media.{resolved.filename.rpartition('.')[2]}"

    return StreamingResponse(
        body(),
        media_type=resolved.media_type,
        headers={
            "Content-Disposition": (
                f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(resolved.filename)}"
            ),
            "Cache-Control": "no-store",
        },
    )
