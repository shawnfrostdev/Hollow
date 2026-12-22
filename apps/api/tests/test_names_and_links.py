import asyncio
from urllib.parse import quote

import pytest

from app import main
from app.extractors.download import ResolvedStream, _safe_filename
from app.security.url_validator import _match_platform


@pytest.mark.parametrize(
    "host",
    ["pinterest.com", "www.pinterest.com", "in.pinterest.com", "pinterest.co.uk", "www.pinterest.de", "www.pinterest.com.au", "pin.it"],
)
def test_accepts_pinterest(host):
    assert _match_platform(host) == "pinterest"


@pytest.mark.parametrize(
    "host",
    [
        "pinterest.evil.com",
        "x.pinterest.attacker.net",
        "pinterest.com.evil.com",
        "notpinterest.com",
        "evil-pinterest.com",
        "a.b.pinterest.com",
        "youtube.com.evil.com",
        "notinstagram.com",
    ],
)
def test_rejects_lookalikes(host):
    assert _match_platform(host) is None


@pytest.mark.parametrize(
    ("title", "expected"),
    [
        ("दिल की बात", "दिल_की_बात.mp4"),  # vowel signs are marks, not letters
        ("日本語タイトル", "日本語タイトル.mp4"),
        ("Café Déjà", "Café_Déjà.mp4"),
        ('a/b: "c"?\r\n', "a_b_c.mp4"),
        ("../..", "hollow_media.mp4"),
        ("🎬🎬", "hollow_media.mp4"),
    ],
)
def test_file_names(title, expected):
    assert _safe_filename(title, "mp4") == expected


def test_long_names_fit_the_file_system():
    name = _safe_filename("दि" * 200, "mp4")
    assert name.endswith(".mp4")
    assert len(name.encode()) <= 255


def test_download_header_carries_the_full_name():
    main.STREAM_TOKENS["t"] = ResolvedStream("दिल.mp4", "video/mp4", ["echo", "data"], [])
    header = asyncio.run(main.stream_media("t")).headers["content-disposition"]
    assert f"filename*=UTF-8''{quote('दिल.mp4')}" in header
    assert 'filename="hollow_media.mp4"' in header
