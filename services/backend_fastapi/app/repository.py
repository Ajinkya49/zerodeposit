import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Optional

from psycopg.types.json import Json

from .auth import AppRole
from .eligibility import (
    ELIGIBILITY_CONSENT_PURPOSES,
    MOCK_APPLICANT_PRESETS,
    pull_mock_account_aggregator,
    pull_mock_credit_bureau,
    pull_mock_digilocker,
)
from .scoring import (
    EXCLUDED_PROTECTED_PROXY_ATTRIBUTES,
    USED_SCORING_INPUTS,
    CoSignerInput,
    EligibilityInput,
    evaluate_eligibility_v1,
)


class RlsForbiddenError(Exception):
    status_code = 403


class ConsentRequiredError(Exception):
    status_code = 403

    def __init__(self, message: str, missing_purposes: list[str]):
        super().__init__(message)
        self.missing_purposes = missing_purposes


class NotFoundError(Exception):
    status_code = 404


class ValidationError(Exception):
    status_code = 400


@dataclass
class SecurityContext:
    user_id: str
    clerk_user_id: str
    active_role: AppRole
    roles: list[AppRole]
    request_id: str


def _serialize_value(val: Any) -> Any:
    if isinstance(val, uuid.UUID):
        return str(val)
    if isinstance(val, Decimal):
        return float(val)
    if isinstance(val, (datetime, date)):
        return val.isoformat()
    if isinstance(val, list):
        return [_serialize_value(v) for v in val]
    if isinstance(val, dict):
        return {k: _serialize_value(v) for k, v in val.items()}
    return val


def _serialize_row(row: Optional[dict]) -> Optional[dict]:
    if row is None:
        return None
    return {k: _serialize_value(v) for k, v in row.items()}


def _serialize_rows(rows: list[dict]) -> list[dict]:
    return [_serialize_row(r) for r in rows]  # type: ignore[misc]


def hash_invite_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _write_audit_and_outbox(
    conn,
    ctx: SecurityContext,
    *,
    table_name: str,
    record_id: str,
    action: str,
    after_state: Any = None,
    before_state: Any = None,
    aggregate_type: str,
    outbox_event_type: str,
    outbox_payload: Any,
) -> None:
    conn.execute(
        """
        INSERT INTO public.audit_log
          (actor_user_id, actor_role, table_name, record_id, action, before_state, after_state, request_id)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
        """,
        (
            ctx.user_id,
            ctx.active_role,
            table_name,
            str(record_id),
            action,
            Json(before_state) if before_state is not None else None,
            Json(after_state) if after_state is not None else None,
            ctx.request_id,
        ),
    )
    conn.execute(
        """
        INSERT INTO public.outbox_events
          (id, aggregate_type, aggregate_id, event_type, payload, status)
        VALUES (%s, %s, %s, %s, %s, 'pending')
        """,
        (
            str(uuid.uuid4()),
            aggregate_type,
            str(record_id),
            outbox_event_type,
            Json(outbox_payload),
        ),
    )


class SupabaseRlsRepository:
    def __init__(self, conn):
        self.conn = conn

    def _has_role(self, ctx: SecurityContext, role: AppRole) -> bool:
        return ctx.active_role == role or role in ctx.roles

    def _is_ops(self, ctx: SecurityContext) -> bool:
        return ctx.active_role == "ops" and "ops" in ctx.roles

    def _can_access_property(self, ctx: SecurityContext, property_id: str) -> bool:
        if self._is_ops(ctx):
            return True
        prop = self.conn.execute(
            "SELECT id, landlord_id, broker_id FROM public.properties WHERE id = %s",
            (property_id,),
        ).fetchone()
        if not prop:
            return False
        if str(prop["landlord_id"]) == ctx.user_id or (
            prop["broker_id"] and str(prop["broker_id"]) == ctx.user_id
        ):
            return True
        tenant_row = self.conn.execute(
            """
            SELECT 1 AS ok
            FROM public.leases l
            JOIN public.parties_on_lease pol ON pol.lease_id = l.id
            WHERE l.property_id = %s AND pol.user_id = %s
            LIMIT 1
            """,
            (property_id, ctx.user_id),
        ).fetchone()
        return bool(tenant_row)

    def _can_access_lease(self, ctx: SecurityContext, lease_id: str) -> bool:
        if self._is_ops(ctx):
            return True
        lease = self.conn.execute(
            "SELECT id, landlord_id, broker_id FROM public.leases WHERE id = %s",
            (lease_id,),
        ).fetchone()
        if not lease:
            return False
        if str(lease["landlord_id"]) == ctx.user_id or (
            lease["broker_id"] and str(lease["broker_id"]) == ctx.user_id
        ):
            return True
        party = self.conn.execute(
            "SELECT 1 AS ok FROM public.parties_on_lease WHERE lease_id = %s AND user_id = %s LIMIT 1",
            (lease_id, ctx.user_id),
        ).fetchone()
        return bool(party)

    def get_user_session_summary(self, user_id: str) -> Optional[dict]:
        user = _serialize_row(
            self.conn.execute(
                "SELECT id, clerk_user_id, email, phone, auth_provider FROM public.users WHERE id = %s",
                (user_id,),
            ).fetchone()
        )
        if not user:
            return None
        profile = _serialize_row(
            self.conn.execute(
                """
                SELECT full_name, city, pan_masked, cibil_score, kyc_status, avatar_url
                FROM public.profiles
                WHERE user_id = %s
                """,
                (user_id,),
            ).fetchone()
        )
        role_rows = self.conn.execute(
            "SELECT role::text AS role FROM public.roles WHERE user_id = %s ORDER BY created_at ASC",
            (user_id,),
        ).fetchall()
        return {
            "user": user,
            "profile": profile,
            "roles": [r["role"] for r in role_rows],
        }

    def list_properties(self, ctx: SecurityContext) -> list[dict]:
        if self._is_ops(ctx):
            rows = self.conn.execute(
                """
                SELECT p.*, pr.full_name AS landlord_name
                FROM public.properties p
                LEFT JOIN public.profiles pr ON pr.user_id = p.landlord_id
                ORDER BY p.created_at DESC
                """
            ).fetchall()
        elif ctx.active_role == "landlord":
            rows = self.conn.execute(
                """
                SELECT p.*, pr.full_name AS landlord_name
                FROM public.properties p
                LEFT JOIN public.profiles pr ON pr.user_id = p.landlord_id
                WHERE p.landlord_id = %s
                ORDER BY p.created_at DESC
                """,
                (ctx.user_id,),
            ).fetchall()
        elif ctx.active_role == "broker":
            rows = self.conn.execute(
                """
                SELECT p.*, pr.full_name AS landlord_name
                FROM public.properties p
                LEFT JOIN public.profiles pr ON pr.user_id = p.landlord_id
                WHERE p.broker_id = %s
                ORDER BY p.created_at DESC
                """,
                (ctx.user_id,),
            ).fetchall()
        else:
            rows = self.conn.execute(
                """
                SELECT DISTINCT p.*, pr.full_name AS landlord_name
                FROM public.properties p
                JOIN public.leases l ON l.property_id = p.id
                JOIN public.parties_on_lease pol ON pol.lease_id = l.id
                LEFT JOIN public.profiles pr ON pr.user_id = p.landlord_id
                WHERE pol.user_id = %s
                ORDER BY p.created_at DESC
                """,
                (ctx.user_id,),
            ).fetchall()

        result = []
        for prop in _serialize_rows(rows):
            units = _serialize_rows(
                self.conn.execute(
                    "SELECT * FROM public.units WHERE property_id = %s ORDER BY created_at ASC",
                    (prop["id"],),
                ).fetchall()
            )
            result.append({**prop, "units": units})
        return result

    def get_property_by_id(self, ctx: SecurityContext, property_id: str) -> dict:
        exists = self.conn.execute(
            "SELECT id FROM public.properties WHERE id = %s", (property_id,)
        ).fetchone()
        if not exists:
            raise NotFoundError("Property not found.")
        if not self._can_access_property(ctx, property_id):
            raise RlsForbiddenError("RLS policy violation: you do not have access to this property.")
        prop = _serialize_row(
            self.conn.execute("SELECT * FROM public.properties WHERE id = %s", (property_id,)).fetchone()
        )
        units = _serialize_rows(
            self.conn.execute("SELECT * FROM public.units WHERE property_id = %s", (property_id,)).fetchall()
        )
        return {**(prop or {}), "units": units}

    def create_property(self, ctx: SecurityContext, data: dict) -> dict:
        if not self._has_role(ctx, "landlord") and not self._is_ops(ctx):
            raise RlsForbiddenError("RLS policy violation: only landlords or ops can add properties.")

        title = str(data.get("title") or "").strip()
        address_line = str(data.get("addressLine") or "").strip()
        locality = str(data.get("locality") or "").strip()
        city = str(data.get("city") or "").strip()
        pincode = str(data.get("pincode") or "").strip()
        unit_label = str(data.get("unitLabel") or "Unit 1").strip() or "Unit 1"
        bhk_type = str(data.get("bhkType") or "2BHK").strip() or "2BHK"
        monthly_rent = int(data.get("monthlyRentInr") or 0)
        coverage_months = int(data.get("coverageMonths") or 6)

        if not title or not address_line or not locality or not city:
            raise ValidationError("Property title, address, locality, and city are required.")
        if not pincode.isdigit() or len(pincode) != 6:
            raise ValidationError("Enter a valid 6-digit Indian pincode.")
        if monthly_rent < 5000:
            raise ValidationError("Monthly rent must be at least ₹5,000.")
        if coverage_months < 2 or coverage_months > 10:
            raise ValidationError("Coverage months must be between 2 and 10.")

        state_map = {
            "Bengaluru": "Karnataka e-Stamp",
            "Mumbai": "Maharashtra e-SBTR",
            "Delhi NCR": "Haryana / Delhi e-Stamp",
            "Pune": "Maharashtra e-SBTR",
            "Hyderabad": "Telangana e-Stamp",
        }
        e_stamp_state = state_map.get(city, "State e-Stamp")
        property_id = str(uuid.uuid4())
        unit_id = str(uuid.uuid4())
        guarantee_limit = monthly_rent * coverage_months
        monthly_fee = max(450, round(guarantee_limit * 0.0069))

        with self.conn.transaction():
            self.conn.execute(
                """
                INSERT INTO public.properties
                  (id, landlord_id, broker_id, title, address_line, locality, city, pincode, e_stamp_state)
                VALUES (%s, %s, NULL, %s, %s, %s, %s, %s, %s)
                """,
                (property_id, ctx.user_id, title, address_line, locality, city, pincode, e_stamp_state),
            )
            _write_audit_and_outbox(
                self.conn,
                ctx,
                table_name="properties",
                record_id=property_id,
                action="INSERT",
                after_state={"id": property_id, "landlord_id": ctx.user_id, "title": title, "city": city},
                aggregate_type="property",
                outbox_event_type="PropertyCreated",
                outbox_payload={"propertyId": property_id, "landlordId": ctx.user_id, "city": city},
            )
            self.conn.execute(
                """
                INSERT INTO public.units
                  (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, status)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'vacant')
                """,
                (unit_id, property_id, unit_label, bhk_type, monthly_rent, coverage_months, guarantee_limit, monthly_fee),
            )
            _write_audit_and_outbox(
                self.conn,
                ctx,
                table_name="units",
                record_id=unit_id,
                action="INSERT",
                after_state={"id": unit_id, "property_id": property_id, "guarantee_limit_inr": guarantee_limit},
                aggregate_type="unit",
                outbox_event_type="UnitCreated",
                outbox_payload={"unitId": unit_id, "propertyId": property_id, "guaranteeLimitInr": guarantee_limit},
            )

        return self.get_property_by_id(ctx, property_id)

    def create_lease_with_invite(
        self,
        ctx: SecurityContext,
        *,
        property_id: str,
        unit_id: str,
        term_months: int = 11,
        broker_id: Optional[str] = None,
    ) -> dict:
        if not self._has_role(ctx, "landlord") and not self._is_ops(ctx):
            raise RlsForbiddenError("RLS policy violation: only the property landlord can create a lease invite.")

        prop = self.conn.execute(
            "SELECT id, landlord_id, city FROM public.properties WHERE id = %s",
            (property_id,),
        ).fetchone()
        if not prop:
            raise NotFoundError("Property not found.")
        if not self._is_ops(ctx) and str(prop["landlord_id"]) != ctx.user_id:
            raise RlsForbiddenError("RLS policy violation: cannot create lease on another landlord property.")

        unit = self.conn.execute(
            "SELECT * FROM public.units WHERE id = %s AND property_id = %s",
            (unit_id, property_id),
        ).fetchone()
        if not unit:
            raise NotFoundError("Unit not found on this property.")

        lease_id = str(uuid.uuid4())
        city_code = str(prop["city"])[:3].upper()
        cert_no = f"ZD-{city_code}-2026-{secrets.randbelow(9000) + 1000}"
        raw_token = secrets.token_urlsafe(18)
        token_hash = hash_invite_token(raw_token)
        expires_at = datetime.now(timezone.utc) + timedelta(days=7)
        safe_term = term_months if term_months >= 3 else 11

        with self.conn.transaction():
            self.conn.execute(
                """
                INSERT INTO public.leases
                  (id, unit_id, property_id, landlord_id, broker_id, certificate_no,
                   monthly_rent_inr, guarantee_limit_inr, monthly_fee_inr, term_months,
                   status, invite_token_hash, invite_expires_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'invited', %s, %s)
                """,
                (
                    lease_id,
                    unit["id"],
                    prop["id"],
                    prop["landlord_id"],
                    broker_id,
                    cert_no,
                    unit["monthly_rent_inr"],
                    unit["guarantee_limit_inr"],
                    unit["monthly_fee_inr"],
                    safe_term,
                    token_hash,
                    expires_at,
                ),
            )
            self.conn.execute(
                """
                INSERT INTO public.parties_on_lease
                  (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
                VALUES (%s, %s, %s, 'landlord', true, now())
                """,
                (str(uuid.uuid4()), lease_id, prop["landlord_id"]),
            )
            self.conn.execute(
                "UPDATE public.units SET status = 'invited' WHERE id = %s",
                (unit["id"],),
            )
            _write_audit_and_outbox(
                self.conn,
                ctx,
                table_name="leases",
                record_id=lease_id,
                action="INSERT",
                after_state={"id": lease_id, "certificate_no": cert_no, "status": "invited"},
                aggregate_type="lease",
                outbox_event_type="LeaseInviteCreated",
                outbox_payload={"leaseId": lease_id, "certificateNo": cert_no, "expiresAt": expires_at.isoformat()},
            )

        return {
            "lease": self.get_lease_detail(ctx, lease_id),
            "inviteToken": raw_token,
            "inviteExpiresAt": expires_at.isoformat(),
        }

    def get_invite_preview(self, raw_invite_token: str) -> dict:
        token_hash = hash_invite_token(raw_invite_token.strip())
        row = self.conn.execute(
            """
            SELECT l.id, l.certificate_no, l.monthly_rent_inr, l.guarantee_limit_inr,
                   l.monthly_fee_inr, l.term_months, l.status::text AS status, l.invite_expires_at,
                   p.title AS property_title, p.address_line, p.locality, p.city, p.e_stamp_state,
                   u.unit_label, u.bhk_type,
                   pr.full_name AS landlord_name
            FROM public.leases l
            JOIN public.properties p ON p.id = l.property_id
            JOIN public.units u ON u.id = l.unit_id
            LEFT JOIN public.profiles pr ON pr.user_id = l.landlord_id
            WHERE l.invite_token_hash = %s
            """,
            (token_hash,),
        ).fetchone()
        if not row:
            raise NotFoundError("Invite link is invalid or already claimed.")
        if row["invite_expires_at"] and datetime.now(timezone.utc) > row["invite_expires_at"]:
            raise ValidationError("This lease invite link has expired.")
        return _serialize_row(row)  # type: ignore[return-value]

    def accept_invite(self, ctx: SecurityContext, raw_invite_token: str, dpdp_consent_granted: bool) -> dict:
        if not dpdp_consent_granted:
            raise ValidationError("DPDP Act 2023 consent is required to accept a lease guarantee.")

        token_hash = hash_invite_token(raw_invite_token.strip())
        lease = self.conn.execute(
            """
            SELECT id, unit_id, landlord_id, status::text AS status, invite_expires_at
            FROM public.leases
            WHERE invite_token_hash = %s
            """,
            (token_hash,),
        ).fetchone()
        if not lease:
            raise NotFoundError("Invite link is invalid or already claimed.")
        if lease["invite_expires_at"] and datetime.now(timezone.utc) > lease["invite_expires_at"]:
            raise ValidationError("This lease invite link has expired.")
        if str(lease["landlord_id"]) == ctx.user_id:
            raise ValidationError("Landlord cannot accept their own tenant invite.")

        lease_id = str(lease["id"])
        consent_id = str(uuid.uuid4())
        doc_id = str(uuid.uuid4())
        today = date.today()
        end_dt = today + timedelta(days=330)
        checksum = hashlib.sha256(f"{lease_id}:{ctx.user_id}".encode("utf-8")).hexdigest()[:32]

        with self.conn.transaction():
            self.conn.execute(
                """
                INSERT INTO public.roles (id, user_id, role, granted_by)
                VALUES (%s, %s, 'tenant', %s)
                ON CONFLICT (user_id, role) DO NOTHING
                """,
                (str(uuid.uuid4()), ctx.user_id, lease["landlord_id"]),
            )
            self.conn.execute(
                """
                INSERT INTO public.parties_on_lease
                  (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
                VALUES (%s, %s, %s, 'tenant', true, now())
                ON CONFLICT (lease_id, user_id, party_role) DO UPDATE SET e_signed_at = now()
                """,
                (str(uuid.uuid4()), lease_id, ctx.user_id),
            )
            self.conn.execute(
                """
                INSERT INTO public.consents
                  (id, user_id, lease_id, purpose, dpdp_version, granted)
                VALUES (%s, %s, %s, 'DigiLocker eKYC, Account Aggregator & NBFC Guarantee Underwriting', 'DPDP-2023-v1', true)
                """,
                (consent_id, ctx.user_id, lease_id),
            )
            self.conn.execute(
                """
                INSERT INTO public.documents
                  (id, lease_id, owner_user_id, doc_type, title, storage_ref, checksum_sha256, status)
                VALUES (%s, %s, %s, 'nbfc_guarantee_bond', 'NBFC Guarantee Certificate (Activated)', %s, %s, 'active')
                """,
                (doc_id, lease_id, ctx.user_id, f"vault://leases/{lease_id}/certificate.pdf", checksum),
            )
            self.conn.execute(
                """
                UPDATE public.leases
                SET status = 'active', start_date = %s, end_date = %s, invite_token_hash = NULL
                WHERE id = %s
                """,
                (today, end_dt, lease_id),
            )
            self.conn.execute(
                "UPDATE public.units SET status = 'occupied' WHERE id = %s",
                (lease["unit_id"],),
            )
            _write_audit_and_outbox(
                self.conn,
                ctx,
                table_name="leases",
                record_id=lease_id,
                action="INVITE_ACCEPT",
                before_state={"status": lease["status"]},
                after_state={"status": "active", "tenant_user_id": ctx.user_id, "consent_id": consent_id},
                aggregate_type="lease",
                outbox_event_type="TenantInviteAccepted",
                outbox_payload={"leaseId": lease_id, "tenantUserId": ctx.user_id, "consentId": consent_id},
            )

        return self.get_lease_detail(ctx, lease_id)

    def list_leases(self, ctx: SecurityContext) -> list[dict]:
        if self._is_ops(ctx):
            rows = self.conn.execute(
                """
                SELECT l.*, l.status::text AS status, p.title AS property_title, p.city, p.locality, p.e_stamp_state,
                       u.unit_label, u.bhk_type
                FROM public.leases l
                JOIN public.properties p ON p.id = l.property_id
                JOIN public.units u ON u.id = l.unit_id
                ORDER BY l.created_at DESC
                """
            ).fetchall()
        elif ctx.active_role == "landlord":
            rows = self.conn.execute(
                """
                SELECT l.*, l.status::text AS status, p.title AS property_title, p.city, p.locality, p.e_stamp_state,
                       u.unit_label, u.bhk_type
                FROM public.leases l
                JOIN public.properties p ON p.id = l.property_id
                JOIN public.units u ON u.id = l.unit_id
                WHERE l.landlord_id = %s
                ORDER BY l.created_at DESC
                """,
                (ctx.user_id,),
            ).fetchall()
        elif ctx.active_role == "broker":
            rows = self.conn.execute(
                """
                SELECT l.*, l.status::text AS status, p.title AS property_title, p.city, p.locality, p.e_stamp_state,
                       u.unit_label, u.bhk_type
                FROM public.leases l
                JOIN public.properties p ON p.id = l.property_id
                JOIN public.units u ON u.id = l.unit_id
                WHERE l.broker_id = %s
                ORDER BY l.created_at DESC
                """,
                (ctx.user_id,),
            ).fetchall()
        else:
            rows = self.conn.execute(
                """
                SELECT DISTINCT l.*, l.status::text AS status, p.title AS property_title, p.city, p.locality, p.e_stamp_state,
                       u.unit_label, u.bhk_type
                FROM public.leases l
                JOIN public.properties p ON p.id = l.property_id
                JOIN public.units u ON u.id = l.unit_id
                JOIN public.parties_on_lease pol ON pol.lease_id = l.id
                WHERE pol.user_id = %s
                ORDER BY l.created_at DESC
                """,
                (ctx.user_id,),
            ).fetchall()
        return _serialize_rows(rows)

    def get_lease_detail(self, ctx: SecurityContext, lease_id: str) -> dict:
        lease = _serialize_row(
            self.conn.execute(
                """
                SELECT l.*, l.status::text AS status, p.title AS property_title, p.address_line, p.locality,
                       p.city, p.pincode, p.e_stamp_state, u.unit_label, u.bhk_type, u.coverage_months
                FROM public.leases l
                JOIN public.properties p ON p.id = l.property_id
                JOIN public.units u ON u.id = l.unit_id
                WHERE l.id = %s
                """,
                (lease_id,),
            ).fetchone()
        )
        if not lease:
            raise NotFoundError("Lease not found.")
        if not self._can_access_lease(ctx, lease_id):
            raise RlsForbiddenError("RLS policy violation: you are not a party on this lease.")

        parties = _serialize_rows(
            self.conn.execute(
                """
                SELECT pol.id, pol.user_id, pol.party_role::text AS party_role, pol.kyc_verified,
                       pol.e_signed_at, pol.joined_at, pr.full_name, pr.cibil_score, pr.kyc_status, pr.avatar_url
                FROM public.parties_on_lease pol
                LEFT JOIN public.profiles pr ON pr.user_id = pol.user_id
                WHERE pol.lease_id = %s
                """,
                (lease_id,),
            ).fetchall()
        )
        documents = _serialize_rows(
            self.conn.execute(
                "SELECT * FROM public.documents WHERE lease_id = %s ORDER BY created_at DESC",
                (lease_id,),
            ).fetchall()
        )
        claims = _serialize_rows(
            self.conn.execute(
                "SELECT * FROM public.claims WHERE lease_id = %s ORDER BY created_at DESC",
                (lease_id,),
            ).fetchall()
        )
        if self._is_ops(ctx):
            consents = _serialize_rows(
                self.conn.execute("SELECT * FROM public.consents WHERE lease_id = %s", (lease_id,)).fetchall()
            )
        else:
            consents = _serialize_rows(
                self.conn.execute(
                    "SELECT * FROM public.consents WHERE lease_id = %s AND user_id = %s",
                    (lease_id, ctx.user_id),
                ).fetchall()
            )

        return {
            **lease,
            "parties": parties,
            "documents": documents,
            "claims": claims,
            "consents": consents,
        }

    def create_claim(self, ctx: SecurityContext, lease_id: str, *, category: str, amount_inr: int, notes: str) -> dict:
        lease = self.conn.execute(
            "SELECT id, landlord_id, guarantee_limit_inr FROM public.leases WHERE id = %s",
            (lease_id,),
        ).fetchone()
        if not lease:
            raise NotFoundError("Lease not found.")
        if not self._is_ops(ctx) and str(lease["landlord_id"]) != ctx.user_id:
            raise RlsForbiddenError("RLS policy violation: only the lease landlord or ops can file a claim.")
        if amount_inr < 500 or amount_inr > int(lease["guarantee_limit_inr"]):
            raise ValidationError(
                f"Claim amount must be between ₹500 and ₹{int(lease['guarantee_limit_inr']):,}."
            )
        if not notes or len(notes.strip()) < 6:
            raise ValidationError("Evidence notes are required.")

        claim_id = str(uuid.uuid4())
        title = " ".join(category.split(" ")[:3])
        with self.conn.transaction():
            self.conn.execute(
                """
                INSERT INTO public.claims
                  (id, lease_id, filed_by_user_id, title, category, amount_inr, notes, status)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'Under 5-Day Tenant Review')
                """,
                (claim_id, lease_id, ctx.user_id, title, category, int(amount_inr), notes.strip()),
            )
            _write_audit_and_outbox(
                self.conn,
                ctx,
                table_name="claims",
                record_id=claim_id,
                action="INSERT",
                after_state={"id": claim_id, "lease_id": lease_id, "amount_inr": int(amount_inr)},
                aggregate_type="claim",
                outbox_event_type="MoveOutClaimFiled",
                outbox_payload={"claimId": claim_id, "leaseId": lease_id, "amountInr": int(amount_inr)},
            )
        return _serialize_row(self.conn.execute("SELECT * FROM public.claims WHERE id = %s", (claim_id,)).fetchone())  # type: ignore[return-value]

    def add_document(self, ctx: SecurityContext, lease_id: str, *, doc_type: str, title: str) -> dict:
        if not self._can_access_lease(ctx, lease_id):
            raise RlsForbiddenError("RLS policy violation: cannot upload document to another tenant lease.")
        if not title.strip():
            raise ValidationError("Document title is required.")
        doc_id = str(uuid.uuid4())
        checksum = hashlib.sha256(f"{lease_id}:{title}".encode("utf-8")).hexdigest()[:32]
        with self.conn.transaction():
            self.conn.execute(
                """
                INSERT INTO public.documents
                  (id, lease_id, owner_user_id, doc_type, title, storage_ref, checksum_sha256, status)
                VALUES (%s, %s, %s, %s, %s, %s, %s, 'verified')
                """,
                (doc_id, lease_id, ctx.user_id, doc_type or "inspection_evidence", title.strip(), f"vault://leases/{lease_id}/{doc_id}.pdf", checksum),
            )
            _write_audit_and_outbox(
                self.conn,
                ctx,
                table_name="documents",
                record_id=doc_id,
                action="INSERT",
                after_state={"id": doc_id, "lease_id": lease_id, "title": title.strip()},
                aggregate_type="document",
                outbox_event_type="DocumentAdded",
                outbox_payload={"docId": doc_id, "leaseId": lease_id},
            )
        return _serialize_row(self.conn.execute("SELECT * FROM public.documents WHERE id = %s", (doc_id,)).fetchone())  # type: ignore[return-value]

    def list_consents(self, ctx: SecurityContext) -> list[dict]:
        if self._is_ops(ctx):
            rows = self.conn.execute("SELECT * FROM public.consents ORDER BY granted_at DESC").fetchall()
        else:
            rows = self.conn.execute(
                "SELECT * FROM public.consents WHERE user_id = %s ORDER BY granted_at DESC",
                (ctx.user_id,),
            ).fetchall()
        return _serialize_rows(rows)

    def grant_eligibility_consents(self, ctx: SecurityContext, purposes: list[str]) -> list[dict]:
        meta_map = {p["code"]: p for p in ELIGIBILITY_CONSENT_PURPOSES}
        unique = [p for p in dict.fromkeys(purposes) if p in meta_map]
        if not unique:
            raise ValidationError("Select at least one valid DPDP consent purpose.")

        granted_rows = []
        with self.conn.transaction():
            for code in unique:
                existing = self.conn.execute(
                    """
                    SELECT * FROM public.consents
                    WHERE user_id = %s AND purpose_code = %s AND granted = true AND revoked_at IS NULL
                    ORDER BY granted_at DESC LIMIT 1
                    """,
                    (ctx.user_id, code),
                ).fetchone()
                if existing:
                    granted_rows.append(_serialize_row(existing))
                    continue

                consent_id = str(uuid.uuid4())
                meta = meta_map[code]
                row = self.conn.execute(
                    """
                    INSERT INTO public.consents
                      (id, user_id, lease_id, purpose_code, purpose, dpdp_version, granted, retention_policy)
                    VALUES (%s, %s, NULL, %s, %s, 'DPDP-2023-v1', true, %s)
                    RETURNING *
                    """,
                    (consent_id, ctx.user_id, code, meta["label"], meta["retentionPolicy"]),
                ).fetchone()
                _write_audit_and_outbox(
                    self.conn,
                    ctx,
                    table_name="consents",
                    record_id=consent_id,
                    action="CONSENT_SIGN",
                    after_state={"id": consent_id, "purpose_code": code, "granted": True},
                    aggregate_type="consent",
                    outbox_event_type="PurposeConsentGranted",
                    outbox_payload={"consentId": consent_id, "userId": ctx.user_id, "purposeCode": code},
                )
                granted_rows.append(_serialize_row(row))
        return granted_rows  # type: ignore[return-value]

    def revoke_consent(self, ctx: SecurityContext, consent_id: str) -> dict:
        consent = self.conn.execute(
            "SELECT * FROM public.consents WHERE id = %s",
            (consent_id,),
        ).fetchone()
        if not consent:
            raise NotFoundError("Consent record not found.")
        if not self._is_ops(ctx) and str(consent["user_id"]) != ctx.user_id:
            raise RlsForbiddenError("RLS policy violation: you cannot revoke another user consent.")

        purpose_code = str(consent["purpose_code"])
        reason = f"Locked per DPDP Act 2023 Sec 6(4): user revoked consent for {purpose_code}"
        provider_meta = next((p for p in ELIGIBILITY_CONSENT_PURPOSES if p["code"] == purpose_code), None)

        with self.conn.transaction():
            self.conn.execute(
                "UPDATE public.consents SET granted = false, revoked_at = now() WHERE id = %s",
                (consent_id,),
            )
            if provider_meta:
                pulls_cur = self.conn.execute(
                    """
                    UPDATE public.eligibility_data_pulls
                    SET payload_json = NULL, status = 'deleted_on_revocation', deleted_at = now()
                    WHERE user_id = %s AND status = 'active' AND (consent_id = %s OR provider_type = %s)
                    """,
                    (consent["user_id"], consent_id, provider_meta["providerType"]),
                )
            else:
                pulls_cur = self.conn.execute(
                    """
                    UPDATE public.eligibility_data_pulls
                    SET payload_json = NULL, status = 'deleted_on_revocation', deleted_at = now()
                    WHERE user_id = %s AND consent_id = %s AND status = 'active'
                    """,
                    (consent["user_id"], consent_id),
                )
            scrubbed_count = pulls_cur.rowcount

            locks_cur = self.conn.execute(
                """
                UPDATE public.eligibility_assessments
                SET status = 'locked_consent_revoked',
                    locked_reason = %s,
                    locked_at = now(),
                    provider_summary_json = NULL,
                    guarantee_limit_inr = 0,
                    monthly_fee_inr = 0,
                    annual_fee_inr = 0
                WHERE user_id = %s AND status = 'active'
                """,
                (reason, consent["user_id"]),
            )
            locked_count = locks_cur.rowcount

            _write_audit_and_outbox(
                self.conn,
                ctx,
                table_name="consents",
                record_id=consent_id,
                action="CONSENT_REVOKE",
                before_state={"granted": consent["granted"], "revoked_at": _serialize_value(consent["revoked_at"])},
                after_state={"granted": False, "purpose_code": purpose_code, "scrubbedPullsCount": scrubbed_count, "lockedAssessmentsCount": locked_count},
                aggregate_type="consent",
                outbox_event_type="ConsentRevokedAndDataPurged",
                outbox_payload={
                    "consentId": consent_id,
                    "userId": str(consent["user_id"]),
                    "purposeCode": purpose_code,
                    "scrubbedPullsCount": scrubbed_count,
                    "lockedAssessmentsCount": locked_count,
                },
            )

        return {
            "revokedConsentId": str(consent_id),
            "purposeCode": purpose_code,
            "scrubbedPullsCount": scrubbed_count,
            "lockedAssessmentsCount": locked_count,
            "lockedReason": reason,
        }

    def run_eligibility_flow(
        self,
        ctx: SecurityContext,
        *,
        monthly_rent_inr: int,
        coverage_months: int,
        preset: str,
        cosigner: Optional[dict] = None,
    ) -> dict:
        if monthly_rent_inr <= 0:
            raise ValidationError("Monthly rent must be greater than ₹0.")
        if coverage_months < 2 or coverage_months > 10:
            raise ValidationError("Coverage months must be between 2 and 10.")

        required = ["digilocker_ekyc", "account_aggregator_cashflow", "credit_bureau_soft_pull"]
        consent_map: dict[str, str] = {}
        missing: list[str] = []
        for code in required:
            row = self.conn.execute(
                """
                SELECT id FROM public.consents
                WHERE user_id = %s AND purpose_code = %s AND granted = true AND revoked_at IS NULL
                ORDER BY granted_at DESC LIMIT 1
                """,
                (ctx.user_id, code),
            ).fetchone()
            if not row:
                missing.append(code)
            else:
                consent_map[code] = str(row["id"])

        if missing:
            raise ConsentRequiredError(
                f"Consent ledger check failed: explicit active DPDP consent required for [{', '.join(missing)}] before pulling data.",
                missing,
            )

        kyc_pull = pull_mock_digilocker(preset, ctx.user_id)
        aa_pull = pull_mock_account_aggregator(preset, ctx.user_id)
        bureau_pull = pull_mock_credit_bureau(preset, ctx.user_id)

        cosigner_input = (
            CoSignerInput(
                kyc_verified=bool(cosigner.get("kycVerified")),
                net_monthly_income_inr=int(cosigner.get("netMonthlyIncomeInr") or 0),
                bureau_score=int(cosigner.get("bureauScore") or 0),
                relation=str(cosigner.get("relation") or "parent"),
            )
            if cosigner
            else None
        )

        result = evaluate_eligibility_v1(
            EligibilityInput(
                monthly_rent_inr=int(monthly_rent_inr),
                requested_coverage_months=int(coverage_months),
                kyc_verified=bool(kyc_pull["kycVerified"]),
                net_monthly_income_inr=int(aa_pull["netMonthlyIncomeInr"]),
                cashflow_stability_months=int(aa_pull["cashflowStabilityMonths"]),
                nach_or_cheque_bounces_6m=int(aa_pull["nachOrChequeBounces6m"]),
                bureau_score=bureau_pull["bureauScore"],
                is_student_or_new_migrant=bool(aa_pull["isStudentOrNewMigrant"]),
                cosigner=cosigner_input,
            )
        )

        assessment_id = str(uuid.uuid4())
        provider_summary = {
            "mode": "mock",
            "externalNetworkCallsMade": 0,
            "digilocker": kyc_pull,
            "accountAggregator": aa_pull,
            "creditBureau": bureau_pull,
            "engineSource": "fastapi-v1",
        }

        with self.conn.transaction():
            for p_type, adapter_name, consent_key, payload in (
                ("digilocker", "MockDigiLockerProvider", "digilocker_ekyc", kyc_pull),
                ("account_aggregator", "MockAccountAggregatorProvider", "account_aggregator_cashflow", aa_pull),
                ("credit_bureau", "MockCreditBureauProvider", "credit_bureau_soft_pull", bureau_pull),
            ):
                self.conn.execute(
                    """
                    INSERT INTO public.eligibility_data_pulls
                      (id, user_id, consent_id, provider_type, adapter_name, payload_json, status)
                    VALUES (%s, %s, %s, %s, %s, %s, 'active')
                    """,
                    (str(uuid.uuid4()), ctx.user_id, consent_map[consent_key], p_type, adapter_name, Json(payload)),
                )

            self.conn.execute(
                """
                INSERT INTO public.eligibility_assessments (
                  id, user_id, profile_preset, monthly_rent_inr, coverage_months,
                  decision, guarantee_limit_inr, monthly_fee_inr, annual_fee_inr,
                  effective_rate_pct, bureau_band, rent_to_income_ratio,
                  reasons_json, fairness_audit_json, cosigner_used, provider_summary_json, status
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'active')
                """,
                (
                    assessment_id,
                    ctx.user_id,
                    preset,
                    int(monthly_rent_inr),
                    int(coverage_months),
                    result["decision"],
                    result["guarantee_limit_inr"],
                    result["monthly_fee_inr"],
                    result["annual_fee_inr"],
                    result["effective_rate_pct"],
                    result["bureau_band"],
                    result["rent_to_income_ratio"],
                    Json(result["reasons"]),
                    Json(result["fairness_audit"]),
                    bool(cosigner),
                    Json(provider_summary),
                ),
            )
            _write_audit_and_outbox(
                self.conn,
                ctx,
                table_name="eligibility_assessments",
                record_id=assessment_id,
                action="INSERT",
                after_state={"id": assessment_id, "decision": result["decision"], "preset": preset},
                aggregate_type="eligibility_assessment",
                outbox_event_type="EligibilityEvaluated",
                outbox_payload={"assessmentId": assessment_id, "userId": ctx.user_id, "decision": result["decision"]},
            )

        return self.get_assessment_by_id(ctx, assessment_id)

    def get_assessment_by_id(self, ctx: SecurityContext, assessment_id: str) -> dict:
        row = self.conn.execute(
            "SELECT * FROM public.eligibility_assessments WHERE id = %s",
            (assessment_id,),
        ).fetchone()
        if not row:
            raise NotFoundError("Eligibility assessment not found.")
        if not self._is_ops(ctx) and str(row["user_id"]) != ctx.user_id:
            raise RlsForbiddenError("RLS policy violation: you cannot inspect another applicant eligibility record.")
        return self._hydrate_assessment(row)

    def get_eligibility_state(self, ctx: SecurityContext) -> dict:
        consents = self.list_consents(ctx)
        if self._is_ops(ctx):
            pulls = self.conn.execute(
                "SELECT * FROM public.eligibility_data_pulls ORDER BY pulled_at DESC LIMIT 30"
            ).fetchall()
            assessments = self.conn.execute(
                "SELECT * FROM public.eligibility_assessments ORDER BY created_at DESC LIMIT 20"
            ).fetchall()
        else:
            pulls = self.conn.execute(
                "SELECT * FROM public.eligibility_data_pulls WHERE user_id = %s ORDER BY pulled_at DESC LIMIT 30",
                (ctx.user_id,),
            ).fetchall()
            assessments = self.conn.execute(
                "SELECT * FROM public.eligibility_assessments WHERE user_id = %s ORDER BY created_at DESC LIMIT 20",
                (ctx.user_id,),
            ).fetchall()

        presets = [
            {"key": k, "label": v["label"], "description": v["description"]}
            for k, v in MOCK_APPLICANT_PRESETS.items()
        ]
        return {
            "requiredPurposes": ELIGIBILITY_CONSENT_PURPOSES,
            "presets": presets,
            "consents": consents,
            "dataPulls": [{**p, "payload": p.get("payload_json")} for p in _serialize_rows(pulls)],
            "assessments": [self._hydrate_assessment(a) for a in assessments],
            "fairnessPolicy": {
                "usedInputs": USED_SCORING_INPUTS,
                "excludedProtectedProxies": EXCLUDED_PROTECTED_PROXY_ATTRIBUTES,
                "requiresCounselReview": True,
                "counselFlags": [
                    "NEEDS COUNSEL [REG-01]: Automated Rent-to-Income cutoffs (45% co-signer / 55% ceiling) & bureau >= 650 threshold require Fair Practices Code & DPDP Act Sec 6 audit.",
                    "NEEDS COUNSEL [REG-02]: Co-signer liability disclosures and KYC/income floors require Indian Contract Act s.126 guarantee wording sign-off.",
                    "NEEDS COUNSEL [REG-03]: NACH/ECS bounce lookback & grace-period dispute rights require RBI Account Aggregator master direction review.",
                ],
            },
        }

    def _hydrate_assessment(self, row: dict) -> dict:
        s = _serialize_row(row) or {}
        return {
            **s,
            "reasons": s.get("reasons_json") or [],
            "fairness_audit": s.get("fairness_audit_json"),
            "provider_summary": s.get("provider_summary_json"),
        }

    def list_audit_logs(self, ctx: SecurityContext) -> list[dict]:
        if self._is_ops(ctx):
            rows = self.conn.execute("SELECT * FROM public.audit_log ORDER BY id DESC LIMIT 100").fetchall()
        else:
            rows = self.conn.execute(
                "SELECT * FROM public.audit_log WHERE actor_user_id = %s ORDER BY id DESC LIMIT 100",
                (ctx.user_id,),
            ).fetchall()
        return _serialize_rows(rows)

    def list_outbox_events(self, ctx: SecurityContext) -> list[dict]:
        if not self._is_ops(ctx):
            raise RlsForbiddenError("RLS policy violation: outbox_events is restricted to ops.")
        rows = self.conn.execute("SELECT * FROM public.outbox_events ORDER BY created_at DESC LIMIT 100").fetchall()
        return _serialize_rows(rows)
