import os
import secrets
import hashlib
import hmac
from functools import lru_cache
from dotenv import load_dotenv

load_dotenv()


@lru_cache(maxsize=1)
def get_ephemeral_jwt_secret() -> str:
    return secrets.token_hex(32)


def get_database_url() -> str:
    return os.environ.get("DATABASE_URL", "").strip()


def get_clerk_secret_key() -> str:
    return os.environ.get("CLERK_SECRET_KEY", "").strip()


def get_clerk_publishable_key() -> str:
    for key in (
        "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
        "VITE_CLERK_PUBLISHABLE_KEY",
        "CLERK_PUBLISHABLE_KEY",
    ):
        val = os.environ.get(key, "").strip()
        if val.startswith("pk_"):
            return val
    return ""


def get_supabase_jwt_secret() -> str:
    configured = os.environ.get("SUPABASE_JWT_SECRET", "").strip()
    if len(configured) >= 16:
        return configured
    clerk_secret = get_clerk_secret_key()
    if len(clerk_secret) >= 16:
        return hmac.new(
            clerk_secret.encode("utf-8"),
            b"zerodeposit-supabase-bridge-v1",
            hashlib.sha256,
        ).hexdigest()
    return get_ephemeral_jwt_secret()


def get_allowed_origins() -> list[str]:
    raw = os.environ.get("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000")
    origins = [item.strip() for item in raw.split(",") if item.strip()]
    return origins or ["http://localhost:3000"]
