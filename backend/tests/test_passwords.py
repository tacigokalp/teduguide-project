"""A-17: passwords are stored as Argon2id hashes."""

from app.core.passwords import hash_password, verify_password


def test_hash_does_not_contain_the_password():
    stored = hash_password("blue-table-42")
    assert stored.startswith("$argon2id$")
    assert "blue-table-42" not in stored


def test_same_password_gives_different_hashes():
    assert hash_password("blue-table-42") != hash_password("blue-table-42")


def test_right_password_is_accepted():
    assert verify_password(hash_password("blue-table-42"), "blue-table-42") is True


def test_wrong_password_is_refused():
    assert verify_password(hash_password("blue-table-42"), "blue-table-43") is False
