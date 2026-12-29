"""Password hashing for the admin login (A-17).

We never store a password, only its Argon2id hash. The salt is random and is stored inside the
hash text, so the same password gives a different hash every time.
"""

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

# Argon2id with the OWASP minimum: 19 MiB of memory, 2 rounds. The library's default takes 64 MiB
# for each login, which is a lot for our free server (512 MB, a tenth of a processor).
_hasher = PasswordHasher(memory_cost=19 * 1024, time_cost=2, parallelism=1)


def hash_password(password: str) -> str:
    """What we store in admin_users.password_hash."""
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    """True when the password belongs to this hash."""
    try:
        return _hasher.verify(password_hash, password)
    except VerifyMismatchError:
        return False
