import re
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, FastAPI, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from psycopg.types.json import Json
from pydantic import BaseModel, Field

from .auth import (
    AppRole,
    check_clerk_default_dlt_compliance,
    check_sandbox_dlt_compliance,
    create_otp_challenge,
    mint_supabase_jwt,
    normalize_indian_phone,
    verify_clerk_token_and_fetch_user,
    verify_otp_challenge,
    verify_supabase_jwt,
)
from .config import (
    get_allowed_origins,
    get_clerk_publishable_key,
    get_clerk_secret_key,
    get_database_url,
)
from .db import close_pool, get_conn
from .repository import (
    ConsentRequiredError,
    NotFoundError,
    RlsForbiddenError,
    SecurityContext,
    SupabaseRlsRepository,
    ValidationError,
)


app = FastAPI(title="Zero Deposit FastAPI + Supabase Backend", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.on_event("shutdown")
def on_shutdown() -> None:
    close_pool()


@app.exception_handler(ConsentRequiredError)
def consent_error_handler(_req: Request, exc: ConsentRequiredError) -> JSONResponse:
    return JSONResponse(
        status_code=403,
        content={
            "error": str(exc),
            "code": "CONSENT_REQUIRED",
            "missingPurposes": exc.missing_purposes,
        },
    )


@app.exception_handler(RlsForbiddenError)
def rls_error_handler(_req: Request, exc: RlsForbiddenError) -> JSONResponse:
    return JSONResponse(status_code=403, content={"error": str(exc), "code": "RLS_FORBIDDEN"})


@app.exception_handler(NotFoundError)
def not_found_handler(_req: Request, exc: NotFoundError) -> JSONResponse:
    return JSONResponse(status_code=404, content={"error": str(exc), "code": "NOT_FOUND"})


@app.exception_handler(ValidationError)
def validation_handler(_req: Request, exc: ValidationError) -> JSONResponse:
    return JSONResponse(status_code=400, content={"error": str(exc), "code": "VALIDATION_ERROR"})


def require_auth(authorization: Optional[str] = Header(default=None)) -> SecurityContext:
    if not authorization or not authorization.startswith("Bearer "):
        raise RlsForbiddenError("Authentication required (missing Bearer JWT).")
    token = authorization[len("Bearer ") :].strip()
    claims = verify_supabase_jwt(token)
    if not claims:
        raise RlsForbiddenError("Invalid or expired bridged Supabase JWT.")

    with get_conn() as conn:
        repo = SupabaseRlsRepository(conn)
        summary = repo.get_user_session_summary(str(claims["app_user_id"]))
        if not summary:
            raise RlsForbiddenError("Authenticated user record not found.")

    return SecurityContext(
        user_id=summary["user"]["id"],
        clerk_user_id=summary["user"]["clerk_user_id"],
        active_role=claims["app_role"],
        roles=summary["roles"],
        request_id=str(uuid.uuid4()),
    )


class WaitlistRequest(BaseModel):
    email: str
    city: str = "Bengaluru"
    role: str = "Tenant"
    mode: str = "waitlist"


class PhoneRequest(BaseModel):
    phone: str


class OtpVerifyRequest(BaseModel):
    challengeId: str
    phone: str
    code: str
    role: AppRole = "tenant"
    fullName: str = ""


class GoogleAuthRequest(BaseModel):
    email: str
    fullName: str = ""
    role: AppRole = "tenant"


class ClerkBridgeRequest(BaseModel):
    clerkUserId: str


class ClerkExchangeRequest(BaseModel):
    role: AppRole = "tenant"


class SwitchRoleRequest(BaseModel):
    role: AppRole


class CreatePropertyRequest(BaseModel):
    title: str
    addressLine: str
    locality: str
    city: str = "Bengaluru"
    pincode: str
    unitLabel: str = "Apt 101"
    bhkType: str = "2BHK"
    monthlyRentInr: int = Field(gt=0)
    coverageMonths: int = Field(ge=2, le=10, default=6)


class CreateLeaseInviteRequest(BaseModel):
    propertyId: str
    unitId: str
    termMonths: int = 11
    brokerId: Optional[str] = None


class AcceptInviteRequest(BaseModel):
    dpdpConsentGranted: bool = False


class CreateClaimRequest(BaseModel):
    category: str = "Physical damage beyond wear & tear"
    amountInr: int = Field(gt=0)
    notes: str


class AddDocumentRequest(BaseModel):
    docType: str = "inspection_evidence"
    title: str


class GrantConsentsRequest(BaseModel):
    purposes: list[str]


class CoSignerPayload(BaseModel):
    kycVerified: bool
    netMonthlyIncomeInr: int = Field(ge=0)
    bureauScore: int = Field(ge=0, le=900)
    relation: str = "parent"


class RunEligibilityRequest(BaseModel):
    monthlyRentInr: int = Field(gt=0)
    coverageMonths: int = Field(ge=2, le=10, default=6)
    preset: str = "salaried_prime"
    cosigner: Optional[CoSignerPayload] = None


router = APIRouter(prefix="/api")


def _health_payload() -> dict:
    db_ok = False
    if get_database_url():
        try:
            with get_conn() as conn:
                conn.execute("SELECT 1").fetchone()
            db_ok = True
        except Exception:
            db_ok = False
    return {
        "ok": True,
        "service": "zerodeposit-fastapi",
        "databaseDriver": "postgresql-psycopg",
        "databaseConnected": db_ok,
        "otpProvider": "sandbox_dlt_adapter",
        "clerkExchangeReady": bool(get_clerk_secret_key()),
        "clerkPublishableKey": get_clerk_publishable_key() or None,
    }


@router.get("")
@router.get("/health")
def health() -> dict:
    return _health_payload()


@router.post("/waitlist", status_code=201)
def create_waitlist(body: WaitlistRequest) -> dict:
    email = body.email.strip().lower()
    if not email or len(email) > 254 or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
        raise ValidationError("Please enter a valid email address.")
    city = (body.city or "Bengaluru").strip()[:80]
    role = (body.role or "Tenant").strip()[:60]
    mode = body.mode if body.mode in ("waitlist", "talk", "partner") else "waitlist"
    lead_id = str(uuid.uuid4())
    with get_conn() as conn:
        with conn.transaction():
            conn.execute(
                """
                INSERT INTO public.waitlist_leads (id, email, city, role, mode)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (lead_id, email, city, role, mode),
            )
    return {"ok": True, "lead": {"id": lead_id, "email": email, "city": city, "role": role, "mode": mode}}


@router.post("/auth/otp/check-dlt")
def otp_check_dlt(body: PhoneRequest) -> dict:
    phone_e164 = normalize_indian_phone(body.phone)
    if not phone_e164:
        raise ValidationError("Enter a valid 10-digit Indian mobile number (+91).")
    return {
        "phoneE164": phone_e164,
        "clerkDefaultReport": check_clerk_default_dlt_compliance(phone_e164),
        "activeProviderReport": check_sandbox_dlt_compliance(phone_e164),
    }


@router.post("/auth/otp/send")
def otp_send(body: PhoneRequest) -> dict:
    phone_e164 = normalize_indian_phone(body.phone)
    if not phone_e164:
        raise ValidationError("Enter a valid 10-digit Indian mobile number (+91).")
    with get_conn() as conn:
        result = create_otp_challenge(conn, phone_e164)
    return {
        "phoneE164": phone_e164,
        **result,
        "clerkDefaultReport": check_clerk_default_dlt_compliance(phone_e164),
    }


@router.post("/auth/otp/verify")
def otp_verify(body: OtpVerifyRequest) -> JSONResponse:
    phone_e164 = normalize_indian_phone(body.phone)
    if not phone_e164 or not body.challengeId or not re.match(r"^\d{6}$", body.code.strip()):
        raise ValidationError("Valid phone, challenge ID, and 6-digit OTP code are required.")
    safe_role: AppRole = body.role if body.role in ("tenant", "landlord", "broker") else "tenant"

    with get_conn() as conn:
        ok, reason = verify_otp_challenge(conn, body.challengeId, phone_e164, body.code)
        if not ok:
            return JSONResponse(status_code=401, content={"error": reason or "OTP verification failed."})

        user_row = conn.execute(
            "SELECT id, clerk_user_id FROM public.users WHERE phone = %s",
            (phone_e164,),
        ).fetchone()

        if not user_row:
            user_id = str(uuid.uuid4())
            clerk_id = f"user_clerk_{uuid.uuid4().hex[:10]}"
            display_name = body.fullName.strip() or f"Member {phone_e164[-4:]}"
            with conn.transaction():
                conn.execute(
                    """
                    INSERT INTO public.users (id, clerk_user_id, phone, auth_provider)
                    VALUES (%s, %s, %s, 'phone_otp')
                    """,
                    (user_id, clerk_id, phone_e164),
                )
                conn.execute(
                    """
                    INSERT INTO public.profiles (id, user_id, full_name, city, kyc_status)
                    VALUES (%s, %s, %s, 'Bengaluru', 'verified')
                    """,
                    (str(uuid.uuid4()), user_id, display_name),
                )
                conn.execute(
                    "INSERT INTO public.roles (id, user_id, role) VALUES (%s, %s, %s)",
                    (str(uuid.uuid4()), user_id, safe_role),
                )
                conn.execute(
                    """
                    INSERT INTO public.audit_log
                      (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
                    VALUES (%s, %s, 'users', %s, 'INSERT', %s, %s)
                    """,
                    (
                        user_id,
                        safe_role,
                        user_id,
                        Json({"phone": phone_e164, "auth_provider": "phone_otp", "role": safe_role}),
                        str(uuid.uuid4()),
                    ),
                )
            user_id_str = user_id
        else:
            user_id_str = str(user_row["id"])

        summary = SupabaseRlsRepository(conn).get_user_session_summary(user_id_str)
        assert summary is not None

    active_role: AppRole = summary["roles"][0] if summary["roles"] else "tenant"
    token = mint_supabase_jwt(
        clerk_user_id=summary["user"]["clerk_user_id"],
        app_user_id=summary["user"]["id"],
        app_role=active_role,
        app_roles=summary["roles"],
        email=summary["user"]["email"],
        phone=summary["user"]["phone"],
        auth_provider="phone_otp",
    )
    return JSONResponse(content={"token": token, "activeRole": active_role, **summary})


@router.post("/auth/google")
def auth_google(body: GoogleAuthRequest) -> JSONResponse:
    email = body.email.strip().lower()
    if not email or len(email) > 254 or not re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", email):
        raise ValidationError("Enter a valid Google email address.")

    safe_role: AppRole = body.role if body.role in ("tenant", "landlord", "broker") else "tenant"
    full_name = body.fullName.strip()

    with get_conn() as conn:
        user_row = conn.execute(
            "SELECT id, clerk_user_id FROM public.users WHERE lower(email) = %s",
            (email,),
        ).fetchone()

        if not user_row:
            user_id = str(uuid.uuid4())
            clerk_id = f"user_clerk_{uuid.uuid4().hex[:10]}"
            display_name = full_name or email.split("@")[0]
            with conn.transaction():
                conn.execute(
                    """
                    INSERT INTO public.users (id, clerk_user_id, email, auth_provider)
                    VALUES (%s, %s, %s, 'google')
                    """,
                    (user_id, clerk_id, email),
                )
                conn.execute(
                    """
                    INSERT INTO public.profiles (id, user_id, full_name, city, kyc_status)
                    VALUES (%s, %s, %s, 'Bengaluru', 'verified')
                    """,
                    (str(uuid.uuid4()), user_id, display_name),
                )
                conn.execute(
                    "INSERT INTO public.roles (id, user_id, role) VALUES (%s, %s, %s)",
                    (str(uuid.uuid4()), user_id, safe_role),
                )
                conn.execute(
                    """
                    INSERT INTO public.audit_log
                      (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
                    VALUES (%s, %s, 'users', %s, 'INSERT', %s, %s)
                    """,
                    (
                        user_id,
                        safe_role,
                        user_id,
                        Json({"email": email, "auth_provider": "google", "role": safe_role}),
                        str(uuid.uuid4()),
                    ),
                )
            user_id_str = user_id
        else:
            user_id_str = str(user_row["id"])

        summary = SupabaseRlsRepository(conn).get_user_session_summary(user_id_str)
        assert summary is not None

    active_role: AppRole = summary["roles"][0] if summary["roles"] else "tenant"
    token = mint_supabase_jwt(
        clerk_user_id=summary["user"]["clerk_user_id"],
        app_user_id=summary["user"]["id"],
        app_role=active_role,
        app_roles=summary["roles"],
        email=summary["user"]["email"],
        phone=summary["user"]["phone"],
        auth_provider="google",
    )
    return JSONResponse(content={"token": token, "activeRole": active_role, **summary})


@router.post("/auth/clerk-exchange")
async def clerk_exchange(
    body: Optional[ClerkExchangeRequest] = None,
    authorization: Optional[str] = Header(default=None),
) -> JSONResponse:
    if not authorization or not authorization.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"error": "Clerk session token missing."})
    if not get_clerk_secret_key():
        return JSONResponse(
            status_code=503,
            content={"error": "CLERK_SECRET_KEY is not configured.", "code": "CLERK_NOT_CONFIGURED"},
        )

    clerk_token = authorization[len("Bearer ") :].strip()
    try:
        clerk_user = await verify_clerk_token_and_fetch_user(clerk_token)
    except Exception as exc:
        return JSONResponse(
            status_code=401,
            content={"error": f"Clerk session token could not be verified ({exc}).", "code": "CLERK_TOKEN_INVALID"},
        )

    clerk_user_id = str(clerk_user["id"])
    emails = clerk_user.get("email_addresses") or []
    primary_email_id = clerk_user.get("primary_email_address_id")
    primary_email = next((e for e in emails if e.get("id") == primary_email_id), emails[0] if emails else None)
    verified_email = str(primary_email.get("email_address") or "").strip().lower() or None if primary_email else None

    phones = clerk_user.get("phone_numbers") or []
    primary_phone_id = clerk_user.get("primary_phone_number_id")
    primary_phone = next((p for p in phones if p.get("id") == primary_phone_id), phones[0] if phones else None)
    verified_phone = str(primary_phone.get("phone_number") or "").strip() or None if primary_phone else None

    auth_provider = "google" if verified_email else "phone_otp"
    display_name = (
        " ".join(filter(None, [clerk_user.get("first_name"), clerk_user.get("last_name")])).strip()
        or clerk_user.get("username")
        or (verified_email.split("@")[0] if verified_email else verified_phone or "Zero Deposit Member")
    )
    requested_role = body.role if body else "tenant"
    safe_role: AppRole = requested_role if requested_role in ("tenant", "landlord", "broker") else "tenant"

    with get_conn() as conn:
        user_row = conn.execute(
            "SELECT id FROM public.users WHERE clerk_user_id = %s",
            (clerk_user_id,),
        ).fetchone()

        if not user_row and verified_email:
            by_email = conn.execute(
                "SELECT id FROM public.users WHERE lower(email) = %s",
                (verified_email,),
            ).fetchone()
            if by_email:
                with conn.transaction():
                    conn.execute(
                        "UPDATE public.users SET clerk_user_id = %s, updated_at = now() WHERE id = %s",
                        (clerk_user_id, by_email["id"]),
                    )
                user_row = by_email

        if not user_row and verified_phone:
            by_phone = conn.execute(
                "SELECT id FROM public.users WHERE phone = %s",
                (verified_phone,),
            ).fetchone()
            if by_phone:
                with conn.transaction():
                    conn.execute(
                        "UPDATE public.users SET clerk_user_id = %s, updated_at = now() WHERE id = %s",
                        (clerk_user_id, by_phone["id"]),
                    )
                user_row = by_phone

        if not user_row:
            new_user_id = str(uuid.uuid4())
            with conn.transaction():
                conn.execute(
                    """
                    INSERT INTO public.users (id, clerk_user_id, email, phone, auth_provider)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (new_user_id, clerk_user_id, verified_email, verified_phone, auth_provider),
                )
                conn.execute(
                    """
                    INSERT INTO public.profiles (id, user_id, full_name, city, kyc_status, avatar_url)
                    VALUES (%s, %s, %s, 'Bengaluru', 'verified', %s)
                    """,
                    (str(uuid.uuid4()), new_user_id, display_name, clerk_user.get("image_url")),
                )
                conn.execute(
                    "INSERT INTO public.roles (id, user_id, role) VALUES (%s, %s, %s)",
                    (str(uuid.uuid4()), new_user_id, safe_role),
                )
            user_id_str = new_user_id
        else:
            user_id_str = str(user_row["id"])

        summary = SupabaseRlsRepository(conn).get_user_session_summary(user_id_str)
        assert summary is not None

    active_role: AppRole = summary["roles"][0] if summary["roles"] else "tenant"
    token = mint_supabase_jwt(
        clerk_user_id=summary["user"]["clerk_user_id"],
        app_user_id=summary["user"]["id"],
        app_role=active_role,
        app_roles=summary["roles"],
        email=summary["user"]["email"],
        phone=summary["user"]["phone"],
        auth_provider=auth_provider,
    )
    return JSONResponse(content={"token": token, "activeRole": active_role, **summary})


@router.post("/auth/clerk-bridge")
def clerk_bridge(body: ClerkBridgeRequest) -> dict:
    with get_conn() as conn:
        user_row = conn.execute(
            "SELECT id FROM public.users WHERE clerk_user_id = %s",
            (body.clerkUserId.strip(),),
        ).fetchone()
        if not user_row:
            raise NotFoundError("User not found.")
        summary = SupabaseRlsRepository(conn).get_user_session_summary(str(user_row["id"]))
        if not summary:
            raise NotFoundError("Profile not found.")
    active_role: AppRole = summary["roles"][0] if summary["roles"] else "tenant"
    token = mint_supabase_jwt(
        clerk_user_id=summary["user"]["clerk_user_id"],
        app_user_id=summary["user"]["id"],
        app_role=active_role,
        app_roles=summary["roles"],
        email=summary["user"]["email"],
        phone=summary["user"]["phone"],
        auth_provider=summary["user"]["auth_provider"],
    )
    return {"token": token, "activeRole": active_role, **summary}


@router.get("/auth/me")
def auth_me(ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        summary = SupabaseRlsRepository(conn).get_user_session_summary(ctx.user_id)
        return {"activeRole": ctx.active_role, **(summary or {})}


@router.post("/auth/switch-role")
def switch_role(body: SwitchRoleRequest, ctx: SecurityContext = Depends(require_auth)) -> dict:
    if body.role not in ctx.roles:
        raise RlsForbiddenError(f"Role '{body.role}' is not assigned to this user account.")
    with get_conn() as conn:
        summary = SupabaseRlsRepository(conn).get_user_session_summary(ctx.user_id)
        assert summary is not None
    token = mint_supabase_jwt(
        clerk_user_id=summary["user"]["clerk_user_id"],
        app_user_id=summary["user"]["id"],
        app_role=body.role,
        app_roles=summary["roles"],
        email=summary["user"]["email"],
        phone=summary["user"]["phone"],
        auth_provider=summary["user"]["auth_provider"],
    )
    return {"token": token, "activeRole": body.role, **summary}


@router.get("/properties")
def list_properties(ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"properties": SupabaseRlsRepository(conn).list_properties(ctx)}


@router.get("/properties/{property_id}")
def get_property(property_id: str, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"property": SupabaseRlsRepository(conn).get_property_by_id(ctx, property_id)}


@router.post("/properties", status_code=201)
def create_property(body: CreatePropertyRequest, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"property": SupabaseRlsRepository(conn).create_property(ctx, body.model_dump())}


@router.get("/leases")
def list_leases(ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"leases": SupabaseRlsRepository(conn).list_leases(ctx)}


@router.get("/leases/{lease_id}")
def get_lease(lease_id: str, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"lease": SupabaseRlsRepository(conn).get_lease_detail(ctx, lease_id)}


@router.post("/leases/invite", status_code=201)
def create_lease_invite(body: CreateLeaseInviteRequest, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return SupabaseRlsRepository(conn).create_lease_with_invite(
            ctx,
            property_id=body.propertyId,
            unit_id=body.unitId,
            term_months=body.termMonths,
            broker_id=body.brokerId,
        )


@router.get("/invites/{token}")
def get_invite_preview(token: str) -> dict:
    with get_conn() as conn:
        return {"invite": SupabaseRlsRepository(conn).get_invite_preview(token)}


@router.post("/invites/{token}/accept")
def accept_invite(token: str, body: AcceptInviteRequest, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"lease": SupabaseRlsRepository(conn).accept_invite(ctx, token, body.dpdpConsentGranted)}


@router.post("/leases/{lease_id}/claims", status_code=201)
def create_claim(lease_id: str, body: CreateClaimRequest, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {
            "claim": SupabaseRlsRepository(conn).create_claim(
                ctx, lease_id, category=body.category, amount_inr=body.amountInr, notes=body.notes
            )
        }


@router.post("/leases/{lease_id}/documents", status_code=201)
def add_document(lease_id: str, body: AddDocumentRequest, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {
            "document": SupabaseRlsRepository(conn).add_document(
                ctx, lease_id, doc_type=body.docType, title=body.title
            )
        }


@router.get("/consents")
def list_consents(ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"consents": SupabaseRlsRepository(conn).list_consents(ctx)}


@router.get("/eligibility/state")
def get_eligibility_state(ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return SupabaseRlsRepository(conn).get_eligibility_state(ctx)


@router.post("/eligibility/consents", status_code=201)
def grant_eligibility_consents(body: GrantConsentsRequest, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"consents": SupabaseRlsRepository(conn).grant_eligibility_consents(ctx, body.purposes)}


@router.post("/eligibility/consents/{consent_id}/revoke")
def revoke_eligibility_consent(consent_id: str, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return SupabaseRlsRepository(conn).revoke_consent(ctx, consent_id)


@router.post("/eligibility/run", status_code=201)
def run_eligibility(body: RunEligibilityRequest, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        assessment = SupabaseRlsRepository(conn).run_eligibility_flow(
            ctx,
            monthly_rent_inr=body.monthlyRentInr,
            coverage_months=body.coverageMonths,
            preset=body.preset,
            cosigner=body.cosigner.model_dump() if body.cosigner else None,
        )
        return {"assessment": assessment}


@router.get("/eligibility/assessments/{assessment_id}")
def get_assessment(assessment_id: str, ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"assessment": SupabaseRlsRepository(conn).get_assessment_by_id(ctx, assessment_id)}


@router.get("/audit-logs")
def list_audit_logs(ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"auditLogs": SupabaseRlsRepository(conn).list_audit_logs(ctx)}


@router.get("/outbox-events")
def list_outbox_events(ctx: SecurityContext = Depends(require_auth)) -> dict:
    with get_conn() as conn:
        return {"outboxEvents": SupabaseRlsRepository(conn).list_outbox_events(ctx)}


app.include_router(router)
