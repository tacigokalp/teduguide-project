"""A-17: the access token (JWT) and the limit on login tries, without a database."""

from datetime import UTC, datetime, timedelta

import jwt
import pytest

from app.core.ratelimit import RateLimiter
from app.core.tokens import is_safe_secret, make_access_token, read_access_token

SECRET = "a-long-secret-that-is-only-for-the-tests"
OTHER = "another-long-secret-that-is-not-our-own!"


def test_token_gives_the_admin_back():
    assert read_access_token(make_access_token(7, SECRET), SECRET) == 7


def test_token_stops_after_15_minutes():
    now = datetime.now(UTC)
    fresh = make_access_token(7, SECRET, now - timedelta(minutes=14))
    old = make_access_token(7, SECRET, now - timedelta(minutes=16))
    assert read_access_token(fresh, SECRET) == 7
    assert read_access_token(old, SECRET) is None


def test_token_signed_with_another_secret_is_refused():
    assert read_access_token(make_access_token(7, OTHER), SECRET) is None


def test_token_without_signature_is_refused():
    now = datetime.now(UTC)
    claims = {"sub": "7", "iat": now, "exp": now + timedelta(minutes=5)}
    assert read_access_token(jwt.encode(claims, None, algorithm="none"), SECRET) is None


def test_token_without_an_end_time_is_refused():
    token = jwt.encode({"sub": "7", "iat": datetime.now(UTC)}, SECRET, algorithm="HS256")
    assert read_access_token(token, SECRET) is None


@pytest.mark.parametrize("token", ["", "abc", "a.b.c"])
def test_nonsense_is_refused(token):
    assert read_access_token(token, SECRET) is None


def test_example_secret_is_not_safe():
    assert not is_safe_secret("change-me")
    assert is_safe_secret(SECRET)


def test_limit_opens_again_after_a_minute():
    now = [0.0]
    limiter = RateLimiter(5, clock=lambda: now[0])
    assert [limiter.allow("a") for _ in range(6)] == [True] * 5 + [False]
    assert limiter.allow("b")  # somebody else is not blocked
    now[0] = 60.0
    assert limiter.allow("a")
    assert "b" not in limiter.tries  # old keys do not fill the memory
