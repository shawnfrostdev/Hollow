"""Downloads must arrive whole or fail; never end early in silence."""

import asyncio

import httpx
import pytest

from app.extractors import download
from app.extractors.download import ProxyTrack, ResolvedStream, stream_chunked_upstream, stream_ffmpeg_output

DATA = bytes(range(256)) * 4096  # 1 MB


class Upstream:
    """A file server that drops the connection part-way, `drops` times."""

    def __init__(self, drops: int = 0, supports_ranges: bool = True) -> None:
        self.drops = drops
        self.supports_ranges = supports_ranges

    def __call__(self, request: httpx.Request) -> httpx.Response:
        start, end = 0, len(DATA) - 1
        if self.supports_ranges:
            first, last = request.headers["range"].removeprefix("bytes=").split("-")
            start, end = int(first), min(int(last), end)
        body = DATA[start : end + 1]
        drop = self.drops > 0
        self.drops -= 1

        async def stream():
            if drop:
                yield body[: len(body) // 2]
                raise httpx.ReadError("connection lost")
            yield body

        return httpx.Response(206 if self.supports_ranges else 200, content=stream())


@pytest.fixture
def serve(monkeypatch):
    real_client = httpx.AsyncClient

    def use(handler) -> None:
        monkeypatch.setattr(
            download.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw)
        )
        monkeypatch.setattr(download, "RETRY_DELAY", 0, raising=False)

    return use


async def read(track: ProxyTrack) -> bytes:
    return b"".join([chunk async for chunk in stream_chunked_upstream(track, end=len(DATA) - 1)])


def test_resumes_after_a_dropped_connection(serve):
    serve(Upstream(drops=2))
    track = ProxyTrack("https://cdn/file", {}, len(DATA))
    assert asyncio.run(read(track)) == DATA
    assert not track.failed


def test_marks_the_track_failed_when_retries_run_out(serve):
    serve(Upstream(drops=99))
    track = ProxyTrack("https://cdn/file", {}, len(DATA))
    assert len(asyncio.run(read(track))) < len(DATA)
    assert track.failed


def test_never_resumes_on_a_server_that_restarts_the_file(serve):
    serve(Upstream(drops=1, supports_ranges=False))
    track = ProxyTrack("https://cdn/file", {}, len(DATA))
    received = asyncio.run(read(track))
    assert DATA.startswith(received)
    assert track.failed


def test_abandoned_read_stops_at_once(serve):
    async def endless():
        while True:
            await asyncio.sleep(0)
            yield b"x" * 262144

    serve(lambda request: httpx.Response(206, content=endless()))

    async def scenario() -> bool:
        reader = stream_chunked_upstream(ProxyTrack("https://cdn/file", {}))
        await anext(reader)
        await asyncio.sleep(0.2)  # let the read-ahead queue fill up
        done, _ = await asyncio.wait([asyncio.ensure_future(reader.aclose())], timeout=2)
        return bool(done)

    assert asyncio.run(scenario())


def run_ffmpeg_stand_in(track: ProxyTrack) -> None:
    async def scenario() -> None:
        download.PROXY_TRACKS["t"] = track
        # Exits with 0 after partial output, as FFmpeg does when its input ends early.
        resolved = ResolvedStream("a.mp4", "video/mp4", ["echo", "partial"], ["t"])
        async for _ in stream_ffmpeg_output(resolved):
            pass

    asyncio.run(scenario())


def test_a_failed_source_fails_the_download():
    track = ProxyTrack("https://cdn/file", {}, 1)
    track.failed = True
    with pytest.raises(RuntimeError):
        run_ffmpeg_stand_in(track)


def test_a_complete_source_succeeds():
    run_ffmpeg_stand_in(ProxyTrack("https://cdn/file", {}, 1))
    assert "t" not in download.PROXY_TRACKS


@pytest.mark.parametrize(
    "message",
    [
        "[http @ 0x1] Stream ends prematurely at 10161306, should be 13306640",
        "[hls @ 0x1] Failed to open segment 3 of playlist 0",
    ],
)
def test_a_playlist_with_a_gap_fails_the_download(message):
    # FFmpeg reads playlists itself. It skips what it cannot get and still exits with 0.
    async def scenario() -> None:
        command = ["sh", "-c", 'echo partial; echo "$0" >&2', message]
        async for _ in stream_ffmpeg_output(ResolvedStream("a.mp4", "video/mp4", command, [])):
            pass

    with pytest.raises(RuntimeError):
        asyncio.run(scenario())


def test_harmless_ffmpeg_messages_are_ignored():
    async def scenario() -> bytes:
        # Far more than a pipe holds: unread messages would block FFmpeg.
        command = ["sh", "-c", "yes 'Unexpected offset' | head -n 20000 >&2; echo done"]
        output = stream_ffmpeg_output(ResolvedStream("a.mp4", "video/mp4", command, []))
        return b"".join([chunk async for chunk in output])

    assert asyncio.run(asyncio.wait_for(scenario(), 10)) == b"done\n"
