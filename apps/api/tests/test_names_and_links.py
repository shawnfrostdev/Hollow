import pytest

from app.security.url_validator import _match_platform


@pytest.mark.parametrize(
    "host",
    ["pinterest.com", "www.pinterest.com", "in.pinterest.com", "pinterest.co.uk", "www.pinterest.de", "pin.it"],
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
        "youtube.com.evil.com",
    ],
)
def test_rejects_lookalikes(host):
    assert _match_platform(host) is None
