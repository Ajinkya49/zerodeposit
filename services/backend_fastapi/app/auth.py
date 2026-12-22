import base64
import hashlib
import hmac
import json
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal, Optional

import httpx
import jwt
from jwt import PyJWKClient

from .config import (
    get_clerk_publishable_key,
    get_clerk_secret_key,
    get_supabase_jwt_secret,
)

AppRole = Literal["tenant", "landlord", "broker", "ops"]

_jwks_clients: dict[str, PyJWKClient] = {}


def normalize_indian_phone(raw_phone: str) -> Optional[str]:
    cleaned = re.sub(r"[\s\-()]", "", raw_phone or "")
    if re.match(r"^\+91[6-9]\d{9}$", cleaned):
        return cleaned
    if re.match(r"^91[6-9]\d{9}$", cleaned):
        return f"+{cleaned}"
    if re.match(r"^[6-9]\d{9}$", cleaned):
        return f"+91{cleaned}"
    if re.match(r"^\+[1-9]\d{7,14}$", cleaned):
        return cleaned
    return None


def check_clerk_default_dlt_compliance(phone_e164: str) -> dict:
    is_india = phone_e164.startswith("+91")
    return {
        "compliant": not is_india,
        "provider": "clerk_default_sms",
        "countryCode": "IN (+91)" if is_india else "INTL",
        "entityIdConfigured": False,
        "templateIdConfigured": False,
        "senderIdConfigured": False,
        "reason": (
            "TRAI DLT rules drop unregistered +91 OTP SMS sent over Clerk default shared routes without Entity ID & Template ID."
            if is_india
            else "International route supported."
        ),
        "recommendedAlternative": "Built-in Sandbox IOtpProvider (preview) or Custom SMS Webhook adapter",
    }


def check_sandbox_dlt_compliance(phone_e164: str) -> dict:
    is_india = phone_e164.startswith("+91")
    return {
        "compliant": True,
        "provider": "sandbox_dlt_adapter",
        "countryCode": "IN (+91)" if is_india else "INTL",
        "entityIdConfigured": True,
        "templateIdConfigured": True,
        "senderIdConfigured": True,
        "reason": (
            "Clerk default SMS fails TRAI DLT for +91 without Entity/Template IDs. Routing via built-in OTP preview adapter (no external SMS API secrets required)."
            if is_india
            else "Preview OTP route ready."
        ),
        "recommendedAlternative": "Pluggable Custom SMS Webhook behind OTP provider for live production SMS.",
    }


def hash_otp_code(code: str, salt: str) -> str:
    digest = hashlib.scrypt(
        code.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return digest.hex()


def verify_otp_hash(code: str, salt: str, expected_hex: str) -> bool:
    actual = bytes.fromhex(hash_otp_code(code, salt))
    try:
        expected = bytes.fromhex(expected_hex)
    except ValueError:
        return False
    return len(actual) == len(expected) and hmac.compare_digest(actual, expected)


def create_otp_challenge(conn, phone_e164: str) -> dict:
    challenge_id = str(uuid.uuid4())
    otp = str(secrets.randbelow(900000) + 100000)
    salt = secrets.token_hex(16)
    otp_hash = hash_otp_code(otp, salt)
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=5)

    with conn.transaction():
        conn.execute(
            """
            INSERT INTO public.otp_challenges (id, phone, otp_hash, salt, provider, expires_at)
            VALUES (%s, %s, %s, %s, 'sandbox_dlt_adapter', %s)
            """,
            (challenge_id, phone_e164, otp_hash, salt, expires_at),
        )

    return {
        "challengeId": challenge_id,
        "expiresAt": expires_at.isoformat(),
        "deliveryChannel": "sandbox_dlt_preview",
        "dltReport": check_sandbox_dlt_compliance(phone_e164),
        "previewOtp": otp,
    }


def verify_otp_challenge(conn, challenge_id: str, phone_e164: str, code: str) -> tuple[bool, Optional[str]]:
    row = conn.execute(
        """
        SELECT id, phone, otp_hash, salt, expires_at, attempts, consumed_at
        FROM public.otp_challenges
        WHERE id = %s AND phone = %s
        """,
        (challenge_id, phone_e164),
    ).fetchone()

    if not row:
        return False, "OTP challenge not found."
    if row["consumed_at"] is not None:
        return False, "OTP already used."
    if int(row["attempts"]) >= 5:
        return False, "Too many invalid attempts. Request a new OTP."
    if datetime.now(timezone.utc) > row["expires_at"]:
        return False, "OTP expired. Request a new OTP."

    if not verify_otp_hash(code.strip(), row["salt"], row["otp_hash"]):
        with conn.transaction():
            conn.execute(
                "UPDATE public.otp_challenges SET attempts = attempts + 1 WHERE id = %s",
                (row["id"],),
            )
        return False, "Invalid 6-digit OTP code."

    with conn.transaction():
        conn.execute(
            "UPDATE public.otp_challenges SET consumed_at = now() WHERE id = %s",
            (row["id"],),
        )
    return True, None


def mint_supabase_jwt(
    *,
    clerk_user_id: str,
    app_user_id: str,
    app_role: AppRole,
    app_roles: list[AppRole],
    email: Optional[str] = None,
    phone: Optional[str] = None,
    auth_provider: str = "phone_otp",
    ttl_seconds: int = 3600,
) -> str:
    now = int(time.time())
    payload = {
        "sub": clerk_user_id,
        "app_user_id": str(app_user_id),
        "role": "authenticated",
        "aud": "authenticated",
        "iss": "https://clerk.zerodeposit.in/supabase-bridge",
        "app_role": app_role,
        "app_roles": app_roles,
        "email": email,
        "phone": phone,
        "auth_provider": auth_provider,
        "iat": now,
        "exp": now + ttl_seconds,
    }
    return jwt.encode(payload, get_supabase_jwt_secret(), algorithm="HS256")


def verify_supabase_jwt(token: str) -> Optional[dict]:
    try:
        claims = jwt.decode(
            token,
            get_supabase_jwt_secret(),
            algorithms=["HS256"],
            audience="authenticated",
        )
        if not claims.get("sub") or not claims.get("app_user_id"):
            return None
        if claims.get("role") != "authenticated":
            return None
        return claims
    except jwt.PyJWTError:
        return None


def _derive_clerk_jwks_url(token: str) -> Optional[str]:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        padded = parts[1] + "=" * (-len(parts[1]) % 4)
        claims = json.loads(base64.urlsafe_b64decode(padded))
        iss = str(claims.get("iss") or "").rstrip("/")
        if iss.startswith("https://"):
            return f"{iss}/.well-known/jwks.json"
    except Exception:
        pass

    pub = get_clerk_publishable_key()
    if pub.startswith(("pk_test_", "pk_live_")):
        try:
            b64 = pub.split("_", 2)[2]
            b64 += "=" * (-len(b64) % 4)
            host = base64.b64decode(b64).decode("utf-8").rstrip("$")
            if host:
                return f"https://{host}/.well-known/jwks.json"
        except Exception:
            pass
    return None


async def verify_clerk_token_and_fetch_user(clerk_token: str) -> dict:
    clerk_secret = get_clerk_secret_key()
    if not clerk_secret:
        raise RuntimeError("CLERK_SECRET_KEY is not configured on the server.")

    jwks_url = _derive_clerk_jwks_url(clerk_token)
    if not jwks_url:
        raise ValueError("Could not determine Clerk JWKS issuer from session token.")

    if jwks_url not in _jwks_clients:
        _jwks_clients[jwks_url] = PyJWKClient(jwks_url)

    signing_key = _jwks_clients[jwks_url].get_signing_key_from_jwt(clerk_token)
    claims = jwt.decode(
        clerk_token,
        signing_key.key,
        algorithms=["RS256"],
        leeway=60,
        options={"verify_aud": False},
    )
    clerk_user_id = str(claims.get("sub") or "").strip()
    if not clerk_user_id:
        raise ValueError("Clerk session token missing subject claim.")

    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.get(
            f"https://api.clerk.com/v1/users/{clerk_user_id}",
            headers={"Authorization": f"Bearer {clerk_secret}"},
        )
        if resp.status_code != 200:
            raise ValueError(f"Clerk user lookup failed ({resp.status_code}).")
        return resp.json()
