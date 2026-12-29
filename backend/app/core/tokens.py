"""The two tokens of the admin login (A-17).

Access token  = a JWT: "admin number 3, valid until 14:15" plus our signature. Valid 15 minutes.
                The server does not store it, it only checks the signature.
Refresh token = a long random text that gets a new access token without the password.
                Works once. The database keeps only its hash.
"""

import hashlib
import secrets
from datetime import UTC, datetime, timedelta

import jwt

ACCESS_MINUTES = 15
REFRESH_DAYS = 7
# Fixed on purpose. If we accepted the algorithm written inside the token, an attacker could
# choose "none" and send a token without a signature.
ALGORITHM = "HS256"
MIN_SECRET_LENGTH = 32


def is_safe_secret(secret: str) -> bool:
    """False for the "change-me" of .env.example: with a known secret anyone can sign a token."""
    return len(secret) >= MIN_SECRET_LENGTH


def make_access_token(admin_id: int, secret: str, now: datetime | None = None) -> str:
    now = now or datetime.now(UTC)
    claims = {
        "sub": str(admin_id),  # who
        "iat": now,  # made at
        "exp": now + timedelta(minutes=ACCESS_MINUTES),  # valid until
        "jti": secrets.token_hex(8),  # makes every token different
    }
    return jwt.encode(claims, secret, algorithm=ALGORITHM)


def read_access_token(token: str, secret: str) -> int | None:
    """The admin id, or None if the token is changed, expired or not ours."""
    try:
        claims = jwt.decode(
            token, secret, algorithms=[ALGORITHM], options={"require": ["sub", "iat", "exp"]}
        )
        return int(claims["sub"])
    except (jwt.InvalidTokenError, ValueError):
        return None


def make_refresh_token() -> str:
    return secrets.token_urlsafe(32)  # 256 random bits


def hash_refresh_token(token: str) -> str:
    """Plain SHA-256 is enough here: nobody can guess 256 random bits, unlike a password."""
    return hashlib.sha256(token.encode()).hexdigest()
