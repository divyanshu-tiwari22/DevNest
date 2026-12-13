from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt


def hash_password(raw_password: str) -> str:
    """Hash a password using BCrypt with cost 10 ($2b$)."""
    secret_bytes = raw_password.encode("utf-8")[:72]
    return bcrypt.hashpw(secret_bytes, bcrypt.gensalt(rounds=10)).decode("utf-8")


def verify_password(raw_password: str, encoded_hash: str | None) -> bool:
    """Verify a plaintext password against a stored BCrypt hash safely."""
    if not raw_password or not encoded_hash or not encoded_hash.startswith("$2"):
        return False
    try:
        secret_bytes = raw_password.encode("utf-8")[:72]
        return bcrypt.checkpw(secret_bytes, encoded_hash.encode("utf-8"))
    except ValueError:
        return False


def _jwt_signing_key(secret_key: str) -> bytes | str:
    raw = (secret_key or "devnest-super-secret-jwt-key-2026").encode("utf-8")
    if len(raw) < 32:
        return hashlib.sha256(raw).digest()
    return raw


def create_access_token(
    user_id: int,
    secret_key: str,
    algorithm: str = "HS256",
    expire_minutes: int = 1440,
) -> str:
    """Issue an HS256 JWT token with string `sub` matching frontend & legacy format."""
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=max(1, expire_minutes))
    payload = {
        "sub": str(user_id),
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(payload, _jwt_signing_key(secret_key), algorithm=algorithm or "HS256")


def decode_access_token(
    token: str | None,
    secret_key: str,
    algorithm: str = "HS256",
) -> int | None:
    """Decode and validate an access token, returning the positive numeric user ID or None."""
    if not token or not token.strip():
        return None
    try:
        claims = jwt.decode(
            token.strip(),
            _jwt_signing_key(secret_key),
            algorithms=[algorithm or "HS256"],
        )
        sub = claims.get("sub")
        if sub is None:
            return None
        user_id = int(str(sub).strip())
        return user_id if user_id > 0 else None
    except Exception:
        return None


def compute_webhook_signature(raw_body: bytes | None, secret: str | None) -> str:
    """Compute GitHub X-Hub-Signature-256 (`sha256=<hex>`) over exact raw request bytes."""
    key = (secret or "").encode("utf-8")
    digest = hmac.new(key, raw_body or b"", hashlib.sha256).hexdigest()
    return f"sha256={digest}"


def verify_webhook_signature(
    raw_body: bytes | None,
    signature_header: str | None,
    secret: str | None,
) -> bool:
    """Constant-time verification of GitHub X-Hub-Signature-256 header."""
    if not secret:
        return True
    if not signature_header or not signature_header.strip():
        return False
    expected = compute_webhook_signature(raw_body, secret)
    return hmac.compare_digest(expected.encode("utf-8"), signature_header.strip().encode("utf-8"))


def sha256_hex(value: str | None) -> str:
    """Compute lowercase SHA-256 hex digest of UTF-8 text."""
    return hashlib.sha256((value or "").encode("utf-8")).hexdigest()


def hash_reset_token(raw_token: str | None) -> str:
    """Hash a raw password reset token if within allowed length bounds (32-256 chars)."""
    if not raw_token:
        return ""
    cleaned = raw_token.strip()
    if len(cleaned) < 32 or len(cleaned) > 256:
        return ""
    return sha256_hex(cleaned)


def generate_reset_token_pair() -> tuple[str, str]:
    """Generate a cryptographically random 64-char hex token and its SHA-256 hash."""
    raw_token = secrets.token_bytes(32).hex()
    return raw_token, hash_reset_token(raw_token)
