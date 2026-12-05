import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AppRole } from '../auth/jwtBridge.ts';
import {
  type ApplicantPresetKey,
  type ConsentPurposeCode,
  ELIGIBILITY_CONSENT_PURPOSES,
  MockAccountAggregatorProvider,
  MockCreditBureauProvider,
  MockDigiLockerProvider,
} from '../services/eligibility/providers.ts';
import {
  EXCLUDED_PROTECTED_PROXY_ATTRIBUTES,
  USED_SCORING_INPUTS,
} from '../services/eligibility/scoring.ts';
import { scoreEligibility } from '../services/eligibility/scoringClient.ts';

export class RlsForbiddenError extends Error {
  readonly statusCode = 403;
  constructor(message: string) {
    super(message);
    this.name = 'RlsForbiddenError';
  }
}

export class ConsentRequiredError extends Error {
  readonly statusCode = 403;
  readonly missingPurposes: ConsentPurposeCode[];
  constructor(message: string, missingPurposes: ConsentPurposeCode[]) {
    super(message);
    this.name = 'ConsentRequiredError';
    this.missingPurposes = missingPurposes;
  }
}

export class NotFoundError extends Error {
  readonly statusCode = 404;
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export interface SecurityContext {
  userId: string;
  clerkUserId: string;
  activeRole: AppRole;
  roles: AppRole[];
  requestId: string;
}

export function hashInviteToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function writeAuditAndOutbox(
  db: DatabaseSync,
  ctx: SecurityContext,
  params: {
    tableName: string;
    recordId: string;
    action: 'INSERT' | 'UPDATE' | 'DELETE' | 'INVITE_ACCEPT' | 'CONSENT_SIGN' | 'CONSENT_REVOKE';
    beforeState?: unknown;
    afterState?: unknown;
    outboxEventType: string;
    aggregateType: string;
    outboxPayload: unknown;
  }
): void {
  db.prepare(
    `INSERT INTO audit_log (actor_user_id, actor_role, table_name, record_id, action, before_state, after_state, request_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    ctx.userId,
    ctx.activeRole,
    params.tableName,
    params.recordId,
    params.action,
    params.beforeState !== undefined ? JSON.stringify(params.beforeState) : null,
    params.afterState !== undefined ? JSON.stringify(params.afterState) : null,
    ctx.requestId
  );

  db.prepare(
    `INSERT INTO outbox_events (id, aggregate_type, aggregate_id, event_type, payload, status)
     VALUES (?, ?, ?, ?, ?, 'pending')`
  ).run(
    crypto.randomUUID(),
    params.aggregateType,
    params.recordId,
    params.outboxEventType,
    JSON.stringify(params.outboxPayload)
  );
}

export class RlsRepository {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private hasRole(ctx: SecurityContext, role: AppRole): boolean {
    return ctx.activeRole === role || ctx.roles.includes(role);
  }

  private isOps(ctx: SecurityContext): boolean {
    return ctx.activeRole === 'ops' && ctx.roles.includes('ops');
  }

  private canAccessProperty(ctx: SecurityContext, propertyId: string): boolean {
    if (this.isOps(ctx)) return true;

    const prop = this.db
      .prepare(`SELECT id, landlord_id, broker_id FROM properties WHERE id = ?`)
      .get(propertyId) as { id: string; landlord_id: string; broker_id: string | null } | undefined;

    if (!prop) return false;
    if (prop.landlord_id === ctx.userId || prop.broker_id === ctx.userId) return true;

    const tenantParty = this.db
      .prepare(
        `SELECT 1 as ok FROM leases l
         JOIN parties_on_lease pol ON pol.lease_id = l.id
         WHERE l.property_id = ? AND pol.user_id = ? LIMIT 1`
      )
      .get(propertyId, ctx.userId);
    return Boolean(tenantParty);
  }

  private canAccessLease(ctx: SecurityContext, leaseId: string): boolean {
    if (this.isOps(ctx)) return true;

    const lease = this.db
      .prepare(`SELECT id, landlord_id, broker_id FROM leases WHERE id = ?`)
      .get(leaseId) as { id: string; landlord_id: string; broker_id: string | null } | undefined;

    if (!lease) return false;
    if (lease.landlord_id === ctx.userId || lease.broker_id === ctx.userId) return true;

    const party = this.db
      .prepare(`SELECT 1 as ok FROM parties_on_lease WHERE lease_id = ? AND user_id = ? LIMIT 1`)
      .get(leaseId, ctx.userId);
    return Boolean(party);
  }

  getUserSessionSummary(userId: string) {
    const user = this.db
      .prepare(`SELECT id, clerk_user_id, email, phone, auth_provider FROM users WHERE id = ?`)
      .get(userId) as
      | { id: string; clerk_user_id: string; email: string | null; phone: string | null; auth_provider: string }
      | undefined;
    if (!user) return null;

    const profile = this.db
      .prepare(`SELECT full_name, city, pan_masked, cibil_score, kyc_status, avatar_url FROM profiles WHERE user_id = ?`)
      .get(userId) as
      | {
          full_name: string;
          city: string;
          pan_masked: string | null;
          cibil_score: number | null;
          kyc_status: string;
          avatar_url: string | null;
        }
      | undefined;

    const roleRows = this.db
      .prepare(`SELECT role FROM roles WHERE user_id = ? ORDER BY created_at ASC`)
      .all(userId) as { role: AppRole }[];

    return {
      user,
      profile: profile || null,
      roles: roleRows.map((r) => r.role),
    };
  }

  listProperties(ctx: SecurityContext) {
    let rows: Record<string, unknown>[];

    if (this.isOps(ctx)) {
      rows = this.db
        .prepare(
          `SELECT p.*, pr.full_name as landlord_name
           FROM properties p
           LEFT JOIN profiles pr ON pr.user_id = p.landlord_id
           ORDER BY p.created_at DESC`
        )
        .all() as Record<string, unknown>[];
    } else if (ctx.activeRole === 'landlord') {
      rows = this.db
        .prepare(
          `SELECT p.*, pr.full_name as landlord_name
           FROM properties p
           LEFT JOIN profiles pr ON pr.user_id = p.landlord_id
           WHERE p.landlord_id = ?
           ORDER BY p.created_at DESC`
        )
        .all(ctx.userId) as Record<string, unknown>[];
    } else if (ctx.activeRole === 'broker') {
      rows = this.db
        .prepare(
          `SELECT p.*, pr.full_name as landlord_name
           FROM properties p
           LEFT JOIN profiles pr ON pr.user_id = p.landlord_id
           WHERE p.broker_id = ?
           ORDER BY p.created_at DESC`
        )
        .all(ctx.userId) as Record<string, unknown>[];
    } else {
      rows = this.db
        .prepare(
          `SELECT DISTINCT p.*, pr.full_name as landlord_name
           FROM properties p
           JOIN leases l ON l.property_id = p.id
           JOIN parties_on_lease pol ON pol.lease_id = l.id
           LEFT JOIN profiles pr ON pr.user_id = p.landlord_id
           WHERE pol.user_id = ?
           ORDER BY p.created_at DESC`
        )
        .all(ctx.userId) as Record<string, unknown>[];
    }

    return rows.map((prop) => {
      const units = this.db
        .prepare(`SELECT * FROM units WHERE property_id = ? ORDER BY created_at ASC`)
        .all(String(prop.id));
      return { ...prop, units };
    });
  }

  getPropertyById(ctx: SecurityContext, propertyId: string) {
    const exists = this.db.prepare(`SELECT id FROM properties WHERE id = ?`).get(propertyId);
    if (!exists) throw new NotFoundError('Property not found.');
    if (!this.canAccessProperty(ctx, propertyId)) {
      throw new RlsForbiddenError('RLS policy violation: you do not have access to this property.');
    }

    const prop = this.db.prepare(`SELECT * FROM properties WHERE id = ?`).get(propertyId) as Record<string, unknown>;
    const units = this.db.prepare(`SELECT * FROM units WHERE property_id = ?`).all(propertyId);
    return { ...prop, units };
  }

  createProperty(
    ctx: SecurityContext,
    input: {
      title: string;
      addressLine: string;
      locality: string;
      city: string;
      pincode: string;
      unitLabel: string;
      bhkType: string;
      monthlyRentInr: number;
      coverageMonths: number;
    }
  ) {
    if (!this.hasRole(ctx, 'landlord') && !this.isOps(ctx)) {
      throw new RlsForbiddenError('RLS policy violation: only landlords or ops can add properties.');
    }
    if (!input.title.trim() || !input.addressLine.trim() || !input.locality.trim() || !input.city.trim()) {
      throw new ValidationError('Property title, address, locality, and city are required.');
    }
    if (!/^\d{6}$/.test(input.pincode.trim())) {
      throw new ValidationError('Enter a valid 6-digit Indian pincode.');
    }
    if (!Number.isFinite(input.monthlyRentInr) || input.monthlyRentInr < 5000) {
      throw new ValidationError('Monthly rent must be at least ₹5,000.');
    }
    if (!Number.isFinite(input.coverageMonths) || input.coverageMonths < 2 || input.coverageMonths > 10) {
      throw new ValidationError('Coverage months must be between 2 and 10.');
    }

    const stateMap: Record<string, string> = {
      Bengaluru: 'Karnataka e-Stamp',
      Mumbai: 'Maharashtra e-SBTR',
      'Delhi NCR': 'Haryana / Delhi e-Stamp',
      Pune: 'Maharashtra e-SBTR',
      Hyderabad: 'Telangana e-Stamp',
    };
    const eStampState = stateMap[input.city] || 'State e-Stamp';
    const propertyId = `prop-${crypto.randomUUID().slice(0, 8)}`;
    const unitId = `unit-${crypto.randomUUID().slice(0, 8)}`;
    const guaranteeLimit = Math.round(input.monthlyRentInr * input.coverageMonths);
    const monthlyFee = Math.max(450, Math.round(guaranteeLimit * 0.0069));

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO properties (id, landlord_id, broker_id, title, address_line, locality, city, pincode, e_stamp_state)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          propertyId,
          ctx.userId,
          input.title.trim(),
          input.addressLine.trim(),
          input.locality.trim(),
          input.city.trim(),
          input.pincode.trim(),
          eStampState
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'properties',
        recordId: propertyId,
        action: 'INSERT',
        afterState: { id: propertyId, landlord_id: ctx.userId, title: input.title.trim(), city: input.city.trim() },
        aggregateType: 'property',
        outboxEventType: 'PropertyCreated',
        outboxPayload: { propertyId, landlordId: ctx.userId, city: input.city.trim() },
      });

      this.db
        .prepare(
          `INSERT INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'vacant')`
        )
        .run(
          unitId,
          propertyId,
          input.unitLabel.trim() || 'Unit 1',
          input.bhkType.trim() || '2BHK',
          input.monthlyRentInr,
          input.coverageMonths,
          guaranteeLimit,
          monthlyFee
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'units',
        recordId: unitId,
        action: 'INSERT',
        afterState: { id: unitId, property_id: propertyId, monthly_rent_inr: input.monthlyRentInr, guarantee_limit_inr: guaranteeLimit },
        aggregateType: 'unit',
        outboxEventType: 'UnitCreated',
        outboxPayload: { unitId, propertyId, guaranteeLimitInr: guaranteeLimit },
      });

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getPropertyById(ctx, propertyId);
  }

  createLeaseWithInvite(
    ctx: SecurityContext,
    input: {
      propertyId: string;
      unitId: string;
      termMonths?: number;
      brokerId?: string | null;
    }
  ) {
    if (!this.hasRole(ctx, 'landlord') && !this.isOps(ctx)) {
      throw new RlsForbiddenError('RLS policy violation: only the property landlord can create a lease invite.');
    }

    const prop = this.db
      .prepare(`SELECT id, landlord_id, city FROM properties WHERE id = ?`)
      .get(input.propertyId) as { id: string; landlord_id: string; city: string } | undefined;

    if (!prop) throw new NotFoundError('Property not found.');
    if (!this.isOps(ctx) && prop.landlord_id !== ctx.userId) {
      throw new RlsForbiddenError('RLS policy violation: cannot create lease on another landlord property.');
    }

    const unit = this.db
      .prepare(`SELECT * FROM units WHERE id = ? AND property_id = ?`)
      .get(input.unitId, input.propertyId) as
      | {
          id: string;
          monthly_rent_inr: number;
          guarantee_limit_inr: number;
          monthly_fee_inr: number;
        }
      | undefined;

    if (!unit) throw new NotFoundError('Unit not found on this property.');

    const leaseId = `lease-${crypto.randomUUID().slice(0, 8)}`;
    const cityCode = prop.city.slice(0, 3).toUpperCase();
    const certNo = `ZD-${cityCode}-2026-${crypto.randomInt(1000, 9999)}`;
    const rawInviteToken = crypto.randomBytes(18).toString('base64url');
    const tokenHash = hashInviteToken(rawInviteToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const termMonths = input.termMonths && input.termMonths >= 3 ? input.termMonths : 11;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO leases (id, unit_id, property_id, landlord_id, broker_id, certificate_no, monthly_rent_inr, guarantee_limit_inr, monthly_fee_inr, term_months, status, invite_token_hash, invite_expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'invited', ?, ?)`
        )
        .run(
          leaseId,
          unit.id,
          prop.id,
          prop.landlord_id,
          input.brokerId ?? null,
          certNo,
          unit.monthly_rent_inr,
          unit.guarantee_limit_inr,
          unit.monthly_fee_inr,
          termMonths,
          tokenHash,
          expiresAt
        );

      this.db
        .prepare(
          `INSERT INTO parties_on_lease (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
           VALUES (?, ?, ?, 'landlord', 1, datetime('now'))`
        )
        .run(`pol-${crypto.randomUUID().slice(0, 8)}`, leaseId, prop.landlord_id);

      this.db.prepare(`UPDATE units SET status = 'invited' WHERE id = ?`).run(unit.id);

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'leases',
        recordId: leaseId,
        action: 'INSERT',
        afterState: { id: leaseId, certificate_no: certNo, status: 'invited', property_id: prop.id },
        aggregateType: 'lease',
        outboxEventType: 'LeaseInviteCreated',
        outboxPayload: { leaseId, certificateNo: certNo, propertyId: prop.id, expiresAt },
      });

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      lease: this.getLeaseDetail(ctx, leaseId),
      inviteToken: rawInviteToken,
      inviteExpiresAt: expiresAt,
    };
  }

  getInvitePreview(rawInviteToken: string) {
    const tokenHash = hashInviteToken(rawInviteToken.trim());
    const row = this.db
      .prepare(
        `SELECT l.id, l.certificate_no, l.monthly_rent_inr, l.guarantee_limit_inr, l.monthly_fee_inr, l.term_months, l.status, l.invite_expires_at,
                p.title as property_title, p.address_line, p.locality, p.city, p.e_stamp_state,
                u.unit_label, u.bhk_type,
                pr.full_name as landlord_name
         FROM leases l
         JOIN properties p ON p.id = l.property_id
         JOIN units u ON u.id = l.unit_id
         LEFT JOIN profiles pr ON pr.user_id = l.landlord_id
         WHERE l.invite_token_hash = ?`
      )
      .get(tokenHash) as Record<string, unknown> | undefined;

    if (!row) throw new NotFoundError('Invite link is invalid or already claimed.');
    if (row.invite_expires_at && Date.now() > Date.parse(String(row.invite_expires_at))) {
      throw new ValidationError('This lease invite link has expired.');
    }
    return row;
  }

  acceptInvite(ctx: SecurityContext, rawInviteToken: string, dpdpConsentGranted: boolean) {
    if (!dpdpConsentGranted) {
      throw new ValidationError('DPDP Act 2023 consent is required to accept a lease guarantee.');
    }

    const tokenHash = hashInviteToken(rawInviteToken.trim());
    const lease = this.db
      .prepare(`SELECT id, unit_id, landlord_id, status, invite_expires_at FROM leases WHERE invite_token_hash = ?`)
      .get(tokenHash) as
      | { id: string; unit_id: string; landlord_id: string; status: string; invite_expires_at: string | null }
      | undefined;

    if (!lease) throw new NotFoundError('Invite link is invalid or already claimed.');
    if (lease.invite_expires_at && Date.now() > Date.parse(lease.invite_expires_at)) {
      throw new ValidationError('This lease invite link has expired.');
    }
    if (lease.landlord_id === ctx.userId) {
      throw new ValidationError('Landlord cannot accept their own tenant invite.');
    }

    const consentId = `cns-${crypto.randomUUID().slice(0, 8)}`;
    const partyId = `pol-${crypto.randomUUID().slice(0, 8)}`;
    const docId = `doc-${crypto.randomUUID().slice(0, 8)}`;
    const startDate = new Date().toISOString().slice(0, 10);
    const end = new Date();
    end.setMonth(end.getMonth() + 11);
    const endDate = end.toISOString().slice(0, 10);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO roles (id, user_id, role, granted_by)
           VALUES (?, ?, 'tenant', ?)
           ON CONFLICT(user_id, role) DO NOTHING`
        )
        .run(`rol-${crypto.randomUUID().slice(0, 8)}`, ctx.userId, lease.landlord_id);

      this.db
        .prepare(
          `INSERT INTO parties_on_lease (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
           VALUES (?, ?, ?, 'tenant', 1, datetime('now'))
           ON CONFLICT(lease_id, user_id, party_role) DO UPDATE SET e_signed_at = datetime('now')`
        )
        .run(partyId, lease.id, ctx.userId);

      this.db
        .prepare(
          `INSERT INTO consents (id, user_id, lease_id, purpose, dpdp_version, granted)
           VALUES (?, ?, ?, 'DigiLocker eKYC, Account Aggregator & NBFC Guarantee Underwriting', 'DPDP-2023-v1', 1)`
        )
        .run(consentId, ctx.userId, lease.id);

      this.db
        .prepare(
          `INSERT INTO documents (id, lease_id, owner_user_id, doc_type, title, storage_ref, checksum_sha256, status)
           VALUES (?, ?, ?, 'nbfc_guarantee_bond', 'NBFC Guarantee Certificate (Activated)', ?, ?, 'active')`
        )
        .run(
          docId,
          lease.id,
          ctx.userId,
          `vault://leases/${lease.id}/certificate.pdf`,
          crypto.createHash('sha256').update(`${lease.id}:${ctx.userId}`).digest('hex').slice(0, 32)
        );

      this.db
        .prepare(
          `UPDATE leases
           SET status = 'active', start_date = ?, end_date = ?, invite_token_hash = NULL
           WHERE id = ?`
        )
        .run(startDate, endDate, lease.id);

      this.db.prepare(`UPDATE units SET status = 'occupied' WHERE id = ?`).run(lease.unit_id);

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'leases',
        recordId: lease.id,
        action: 'INVITE_ACCEPT',
        beforeState: { status: lease.status },
        afterState: { status: 'active', tenant_user_id: ctx.userId, consent_id: consentId },
        aggregateType: 'lease',
        outboxEventType: 'TenantInviteAccepted',
        outboxPayload: { leaseId: lease.id, tenantUserId: ctx.userId, consentId },
      });

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getLeaseDetail(ctx, lease.id);
  }

  listLeases(ctx: SecurityContext) {
    let rows: Record<string, unknown>[];

    if (this.isOps(ctx)) {
      rows = this.db
        .prepare(
          `SELECT l.*, p.title as property_title, p.city, p.locality, p.e_stamp_state, u.unit_label, u.bhk_type
           FROM leases l
           JOIN properties p ON p.id = l.property_id
           JOIN units u ON u.id = l.unit_id
           ORDER BY l.created_at DESC`
        )
        .all() as Record<string, unknown>[];
    } else if (ctx.activeRole === 'landlord') {
      rows = this.db
        .prepare(
          `SELECT l.*, p.title as property_title, p.city, p.locality, p.e_stamp_state, u.unit_label, u.bhk_type
           FROM leases l
           JOIN properties p ON p.id = l.property_id
           JOIN units u ON u.id = l.unit_id
           WHERE l.landlord_id = ?
           ORDER BY l.created_at DESC`
        )
        .all(ctx.userId) as Record<string, unknown>[];
    } else if (ctx.activeRole === 'broker') {
      rows = this.db
        .prepare(
          `SELECT l.*, p.title as property_title, p.city, p.locality, p.e_stamp_state, u.unit_label, u.bhk_type
           FROM leases l
           JOIN properties p ON p.id = l.property_id
           JOIN units u ON u.id = l.unit_id
           WHERE l.broker_id = ?
           ORDER BY l.created_at DESC`
        )
        .all(ctx.userId) as Record<string, unknown>[];
    } else {
      rows = this.db
        .prepare(
          `SELECT DISTINCT l.*, p.title as property_title, p.city, p.locality, p.e_stamp_state, u.unit_label, u.bhk_type
           FROM leases l
           JOIN properties p ON p.id = l.property_id
           JOIN units u ON u.id = l.unit_id
           JOIN parties_on_lease pol ON pol.lease_id = l.id
           WHERE pol.user_id = ?
           ORDER BY l.created_at DESC`
        )
        .all(ctx.userId) as Record<string, unknown>[];
    }

    return rows;
  }

  getLeaseDetail(ctx: SecurityContext, leaseId: string) {
    const lease = this.db
      .prepare(
        `SELECT l.*, p.title as property_title, p.address_line, p.locality, p.city, p.pincode, p.e_stamp_state,
                u.unit_label, u.bhk_type, u.coverage_months
         FROM leases l
         JOIN properties p ON p.id = l.property_id
         JOIN units u ON u.id = l.unit_id
         WHERE l.id = ?`
      )
      .get(leaseId) as Record<string, unknown> | undefined;

    if (!lease) throw new NotFoundError('Lease not found.');
    if (!this.canAccessLease(ctx, leaseId)) {
      throw new RlsForbiddenError('RLS policy violation: you are not a party on this lease.');
    }

    const parties = this.db
      .prepare(
        `SELECT pol.id, pol.user_id, pol.party_role, pol.kyc_verified, pol.e_signed_at, pol.joined_at,
                pr.full_name, pr.cibil_score, pr.kyc_status, pr.avatar_url
         FROM parties_on_lease pol
         LEFT JOIN profiles pr ON pr.user_id = pol.user_id
         WHERE pol.lease_id = ?`
      )
      .all(leaseId);

    const documents = this.db
      .prepare(`SELECT * FROM documents WHERE lease_id = ? ORDER BY created_at DESC`)
      .all(leaseId);

    const claims = this.db
      .prepare(`SELECT * FROM claims WHERE lease_id = ? ORDER BY created_at DESC`)
      .all(leaseId);

    const consents = this.isOps(ctx)
      ? this.db.prepare(`SELECT * FROM consents WHERE lease_id = ?`).all(leaseId)
      : this.db
          .prepare(`SELECT * FROM consents WHERE lease_id = ? AND user_id = ?`)
          .all(leaseId, ctx.userId);

    return {
      ...lease,
      parties,
      documents,
      claims,
      consents,
    };
  }

  createClaim(
    ctx: SecurityContext,
    leaseId: string,
    input: { category: string; amountInr: number; notes: string }
  ) {
    const lease = this.db
      .prepare(`SELECT id, landlord_id, guarantee_limit_inr FROM leases WHERE id = ?`)
      .get(leaseId) as { id: string; landlord_id: string; guarantee_limit_inr: number } | undefined;

    if (!lease) throw new NotFoundError('Lease not found.');
    if (!this.isOps(ctx) && lease.landlord_id !== ctx.userId) {
      throw new RlsForbiddenError('RLS policy violation: only the lease landlord or ops can file a claim.');
    }
    if (!Number.isFinite(input.amountInr) || input.amountInr < 500 || input.amountInr > lease.guarantee_limit_inr) {
      throw new ValidationError(`Claim amount must be between ₹500 and ₹${lease.guarantee_limit_inr.toLocaleString('en-IN')}.`);
    }
    if (!input.notes || input.notes.trim().length < 6) {
      throw new ValidationError('Evidence notes are required.');
    }

    const claimId = `CLM-${crypto.randomInt(410, 999)}`;
    const title = input.category.split(' ').slice(0, 3).join(' ');

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO claims (id, lease_id, filed_by_user_id, title, category, amount_inr, notes, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'Under 5-Day Tenant Review')`
        )
        .run(claimId, leaseId, ctx.userId, title, input.category, Math.round(input.amountInr), input.notes.trim());

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'claims',
        recordId: claimId,
        action: 'INSERT',
        afterState: { id: claimId, lease_id: leaseId, amount_inr: Math.round(input.amountInr) },
        aggregateType: 'claim',
        outboxEventType: 'MoveOutClaimFiled',
        outboxPayload: { claimId, leaseId, amountInr: Math.round(input.amountInr) },
      });

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.db.prepare(`SELECT * FROM claims WHERE id = ?`).get(claimId);
  }

  addDocument(
    ctx: SecurityContext,
    leaseId: string,
    input: { docType: string; title: string }
  ) {
    if (!this.canAccessLease(ctx, leaseId)) {
      throw new RlsForbiddenError('RLS policy violation: cannot upload document to another tenant lease.');
    }
    if (!input.title.trim()) {
      throw new ValidationError('Document title is required.');
    }

    const docId = `doc-${crypto.randomUUID().slice(0, 8)}`;
    const checksum = crypto.createHash('sha256').update(`${leaseId}:${input.title}:${Date.now()}`).digest('hex').slice(0, 32);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO documents (id, lease_id, owner_user_id, doc_type, title, storage_ref, checksum_sha256, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'verified')`
        )
        .run(
          docId,
          leaseId,
          ctx.userId,
          input.docType || 'inspection_evidence',
          input.title.trim(),
          `vault://leases/${leaseId}/${docId}.pdf`,
          checksum
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'documents',
        recordId: docId,
        action: 'INSERT',
        afterState: { id: docId, lease_id: leaseId, title: input.title.trim() },
        aggregateType: 'document',
        outboxEventType: 'DocumentAdded',
        outboxPayload: { docId, leaseId },
      });

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.db.prepare(`SELECT * FROM documents WHERE id = ?`).get(docId);
  }

  listConsents(ctx: SecurityContext) {
    if (this.isOps(ctx)) {
      return this.db.prepare(`SELECT * FROM consents ORDER BY granted_at DESC`).all();
    }
    return this.db
      .prepare(`SELECT * FROM consents WHERE user_id = ? ORDER BY granted_at DESC`)
      .all(ctx.userId);
  }

  grantEligibilityConsents(ctx: SecurityContext, purposes: ConsentPurposeCode[]) {
    const validCodes = new Set(ELIGIBILITY_CONSENT_PURPOSES.map((p) => p.code));
    const uniquePurposes = Array.from(new Set(purposes)).filter((p) => validCodes.has(p));
    if (uniquePurposes.length === 0) {
      throw new ValidationError('Select at least one valid DPDP consent purpose.');
    }

    const grantedRows: Record<string, unknown>[] = [];
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const code of uniquePurposes) {
        const meta = ELIGIBILITY_CONSENT_PURPOSES.find((p) => p.code === code)!;
        const existingActive = this.db
          .prepare(
            `SELECT * FROM consents
             WHERE user_id = ? AND purpose_code = ? AND granted = 1 AND revoked_at IS NULL
             ORDER BY granted_at DESC LIMIT 1`
          )
          .get(ctx.userId, code) as Record<string, unknown> | undefined;

        if (existingActive) {
          grantedRows.push(existingActive);
          continue;
        }

        const consentId = `cns-${crypto.randomUUID().slice(0, 8)}`;
        this.db
          .prepare(
            `INSERT INTO consents (id, user_id, lease_id, purpose_code, purpose, dpdp_version, granted, retention_policy)
             VALUES (?, ?, NULL, ?, ?, 'DPDP-2023-v1', 1, ?)`
          )
          .run(consentId, ctx.userId, code, meta.label, meta.retentionPolicy);

        writeAuditAndOutbox(this.db, ctx, {
          tableName: 'consents',
          recordId: consentId,
          action: 'CONSENT_SIGN',
          afterState: {
            id: consentId,
            purpose_code: code,
            dpdp_version: 'DPDP-2023-v1',
            granted: 1,
          },
          aggregateType: 'consent',
          outboxEventType: 'PurposeConsentGranted',
          outboxPayload: { consentId, userId: ctx.userId, purposeCode: code },
        });

        const inserted = this.db
          .prepare(`SELECT * FROM consents WHERE id = ?`)
          .get(consentId) as Record<string, unknown>;
        grantedRows.push(inserted);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return grantedRows;
  }

  revokeConsent(ctx: SecurityContext, consentId: string) {
    const consent = this.db
      .prepare(`SELECT * FROM consents WHERE id = ?`)
      .get(consentId) as
      | {
          id: string;
          user_id: string;
          purpose_code: string;
          purpose: string;
          granted: number;
          revoked_at: string | null;
        }
      | undefined;

    if (!consent) {
      throw new NotFoundError('Consent record not found.');
    }
    if (!this.isOps(ctx) && consent.user_id !== ctx.userId) {
      throw new RlsForbiddenError('RLS policy violation: you cannot revoke another user consent.');
    }

    const reasonText = `Locked per DPDP Act 2023 Sec 6(4): user revoked consent for ${consent.purpose_code}`;
    let scrubbedPullsCount = 0;
    let lockedAssessmentsCount = 0;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE consents
           SET granted = 0, revoked_at = datetime('now')
           WHERE id = ?`
        )
        .run(consent.id);

      const providerMeta = ELIGIBILITY_CONSENT_PURPOSES.find(
        (p) => p.code === consent.purpose_code
      );

      let pullsResult;
      if (providerMeta) {
        pullsResult = this.db
          .prepare(
            `UPDATE eligibility_data_pulls
             SET payload_json = NULL,
                 status = 'deleted_on_revocation',
                 deleted_at = datetime('now')
             WHERE user_id = ?
               AND status = 'active'
               AND (consent_id = ? OR provider_type = ?)`
          )
          .run(consent.user_id, consent.id, providerMeta.providerType);
      } else {
        pullsResult = this.db
          .prepare(
            `UPDATE eligibility_data_pulls
             SET payload_json = NULL,
                 status = 'deleted_on_revocation',
                 deleted_at = datetime('now')
             WHERE user_id = ? AND consent_id = ? AND status = 'active'`
          )
          .run(consent.user_id, consent.id);
      }
      scrubbedPullsCount = Number(pullsResult.changes || 0);

      const lockResult = this.db
        .prepare(
          `UPDATE eligibility_assessments
           SET status = 'locked_consent_revoked',
               locked_reason = ?,
               locked_at = datetime('now'),
               provider_summary_json = NULL,
               guarantee_limit_inr = 0,
               monthly_fee_inr = 0,
               annual_fee_inr = 0
           WHERE user_id = ? AND status = 'active'`
        )
        .run(reasonText, consent.user_id);
      lockedAssessmentsCount = Number(lockResult.changes || 0);

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'consents',
        recordId: consent.id,
        action: 'CONSENT_REVOKE',
        beforeState: { granted: consent.granted, revoked_at: consent.revoked_at },
        afterState: {
          granted: 0,
          purpose_code: consent.purpose_code,
          scrubbedPullsCount,
          lockedAssessmentsCount,
        },
        aggregateType: 'consent',
        outboxEventType: 'ConsentRevokedAndDataPurged',
        outboxPayload: {
          consentId: consent.id,
          userId: consent.user_id,
          purposeCode: consent.purpose_code,
          scrubbedPullsCount,
          lockedAssessmentsCount,
        },
      });

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      revokedConsentId: consent.id,
      purposeCode: consent.purpose_code,
      scrubbedPullsCount,
      lockedAssessmentsCount,
      lockedReason: reasonText,
    };
  }

  async runEligibilityFlow(
    ctx: SecurityContext,
    input: {
      monthlyRentInr: number;
      coverageMonths: number;
      preset: ApplicantPresetKey;
      cosigner?: {
        kycVerified: boolean;
        netMonthlyIncomeInr: number;
        bureauScore: number;
        relation: string;
      } | null;
      protectedAttributesIgnoredTest?: Record<string, unknown>;
    }
  ) {
    if (!Number.isFinite(input.monthlyRentInr) || input.monthlyRentInr <= 0) {
      throw new ValidationError('Monthly rent must be greater than ₹0.');
    }
    if (!Number.isFinite(input.coverageMonths) || input.coverageMonths < 2 || input.coverageMonths > 10) {
      throw new ValidationError('Coverage months must be between 2 and 10.');
    }

    // 1. CONSENT LEDGER FIRST: verify active, non-revoked DPDP consents for all 3 required purposes BEFORE any provider pull
    const requiredPurposes: ConsentPurposeCode[] = [
      'digilocker_ekyc',
      'account_aggregator_cashflow',
      'credit_bureau_soft_pull',
    ];
    const activeConsentMap = new Map<ConsentPurposeCode, string>();
    const missingPurposes: ConsentPurposeCode[] = [];

    for (const code of requiredPurposes) {
      const row = this.db
        .prepare(
          `SELECT id FROM consents
           WHERE user_id = ? AND purpose_code = ? AND granted = 1 AND revoked_at IS NULL
           ORDER BY granted_at DESC LIMIT 1`
        )
        .get(ctx.userId, code) as { id: string } | undefined;
      if (!row) {
        missingPurposes.push(code);
      } else {
        activeConsentMap.set(code, row.id);
      }
    }

    if (missingPurposes.length > 0) {
      throw new ConsentRequiredError(
        `Consent ledger check failed: explicit active DPDP consent required for [${missingPurposes.join(', ')}] before pulling data.`,
        missingPurposes
      );
    }

    // 2. Execute MOCK providers (zero external calls)
    const kycProvider = new MockDigiLockerProvider();
    const aaProvider = new MockAccountAggregatorProvider();
    const bureauProvider = new MockCreditBureauProvider();

    const kycPull = kycProvider.pullEkyc(input.preset, ctx.userId);
    const aaPull = aaProvider.pullCashflow(input.preset, ctx.userId);
    const bureauPull = bureauProvider.pullSoftScore(input.preset, ctx.userId);

    // 3. Call transparent rule-based v1 scoring + pricing engine (sanitized allowlist)
    const rawScoringPayload: Record<string, unknown> = {
      ...(input.protectedAttributesIgnoredTest || {}),
      monthly_rent_inr: Math.trunc(input.monthlyRentInr),
      requested_coverage_months: Math.trunc(input.coverageMonths),
      kyc_verified: kycPull.kycVerified,
      net_monthly_income_inr: aaPull.netMonthlyIncomeInr,
      cashflow_stability_months: aaPull.cashflowStabilityMonths,
      nach_or_cheque_bounces_6m: aaPull.nachOrChequeBounces6m,
      bureau_score: bureauPull.bureauScore,
      is_student_or_new_migrant: aaPull.isStudentOrNewMigrant,
      cosigner: input.cosigner
        ? {
            kyc_verified: Boolean(input.cosigner.kycVerified),
            net_monthly_income_inr: Math.trunc(input.cosigner.netMonthlyIncomeInr),
            bureau_score: Math.trunc(input.cosigner.bureauScore),
            relation: String(input.cosigner.relation || 'parent'),
          }
        : null,
    };

    const { result, engineSource } = await scoreEligibility(rawScoringPayload);
    const assessmentId = `elg-${crypto.randomUUID().slice(0, 8)}`;

    const providerSummary = {
      mode: 'mock',
      externalNetworkCallsMade: 0,
      digilocker: kycPull,
      accountAggregator: aaPull,
      creditBureau: bureauPull,
      engineSource,
    };

    // 4. Persist pulls + assessment + audit_log + outbox_events atomically
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const insertPull = this.db.prepare(
        `INSERT INTO eligibility_data_pulls (id, user_id, consent_id, provider_type, adapter_name, payload_json, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`
      );

      const dlPullId = `pull-${crypto.randomUUID().slice(0, 8)}`;
      const aaPullId = `pull-${crypto.randomUUID().slice(0, 8)}`;
      const cbPullId = `pull-${crypto.randomUUID().slice(0, 8)}`;

      insertPull.run(
        dlPullId,
        ctx.userId,
        activeConsentMap.get('digilocker_ekyc')!,
        'digilocker',
        kycProvider.adapterName,
        JSON.stringify(kycPull)
      );
      insertPull.run(
        aaPullId,
        ctx.userId,
        activeConsentMap.get('account_aggregator_cashflow')!,
        'account_aggregator',
        aaProvider.adapterName,
        JSON.stringify(aaPull)
      );
      insertPull.run(
        cbPullId,
        ctx.userId,
        activeConsentMap.get('credit_bureau_soft_pull')!,
        'credit_bureau',
        bureauProvider.adapterName,
        JSON.stringify(bureauPull)
      );

      this.db
        .prepare(
          `INSERT INTO eligibility_assessments (
             id, user_id, profile_preset, monthly_rent_inr, coverage_months,
             decision, guarantee_limit_inr, monthly_fee_inr, annual_fee_inr,
             effective_rate_pct, bureau_band, rent_to_income_ratio,
             reasons_json, fairness_audit_json, cosigner_used, provider_summary_json, status
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`
        )
        .run(
          assessmentId,
          ctx.userId,
          input.preset,
          Math.trunc(input.monthlyRentInr),
          Math.trunc(input.coverageMonths),
          result.decision,
          result.guarantee_limit_inr,
          result.monthly_fee_inr,
          result.annual_fee_inr,
          result.effective_rate_pct,
          result.bureau_band,
          result.rent_to_income_ratio,
          JSON.stringify(result.reasons),
          JSON.stringify(result.fairness_audit),
          input.cosigner ? 1 : 0,
          JSON.stringify(providerSummary)
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'eligibility_assessments',
        recordId: assessmentId,
        action: 'INSERT',
        afterState: {
          id: assessmentId,
          decision: result.decision,
          guarantee_limit_inr: result.guarantee_limit_inr,
          monthly_fee_inr: result.monthly_fee_inr,
          preset: input.preset,
        },
        aggregateType: 'eligibility_assessment',
        outboxEventType: 'EligibilityEvaluated',
        outboxPayload: {
          assessmentId,
          userId: ctx.userId,
          decision: result.decision,
          guaranteeLimitInr: result.guarantee_limit_inr,
          mode: 'mock',
        },
      });

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getAssessmentById(ctx, assessmentId);
  }

  getAssessmentById(ctx: SecurityContext, assessmentId: string) {
    const row = this.db
      .prepare(`SELECT * FROM eligibility_assessments WHERE id = ?`)
      .get(assessmentId) as Record<string, unknown> | undefined;

    if (!row) throw new NotFoundError('Eligibility assessment not found.');
    if (!this.isOps(ctx) && row.user_id !== ctx.userId) {
      throw new RlsForbiddenError(
        'RLS policy violation: you cannot inspect another applicant eligibility record.'
      );
    }
    return this.hydrateAssessmentRow(row);
  }

  getEligibilityState(ctx: SecurityContext) {
    const consents = this.listConsents(ctx);
    const dataPulls = (
      this.isOps(ctx)
        ? this.db
            .prepare(`SELECT * FROM eligibility_data_pulls ORDER BY pulled_at DESC LIMIT 30`)
            .all()
        : this.db
            .prepare(
              `SELECT * FROM eligibility_data_pulls WHERE user_id = ? ORDER BY pulled_at DESC LIMIT 30`
            )
            .all(ctx.userId)
    ) as Record<string, unknown>[];

    const rawAssessments = (
      this.isOps(ctx)
        ? this.db
            .prepare(`SELECT * FROM eligibility_assessments ORDER BY created_at DESC LIMIT 20`)
            .all()
        : this.db
            .prepare(
              `SELECT * FROM eligibility_assessments WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`
            )
            .all(ctx.userId)
    ) as Record<string, unknown>[];

    return {
      requiredPurposes: ELIGIBILITY_CONSENT_PURPOSES,
      consents,
      dataPulls: dataPulls.map((p) => ({
        ...p,
        payload: p.payload_json ? JSON.parse(String(p.payload_json)) : null,
      })),
      assessments: rawAssessments.map((a) => this.hydrateAssessmentRow(a)),
      fairnessPolicy: {
        usedInputs: USED_SCORING_INPUTS,
        excludedProtectedProxies: EXCLUDED_PROTECTED_PROXY_ATTRIBUTES,
        requiresCounselReview: true,
        counselFlags: [
          'NEEDS COUNSEL [REG-01]: Automated Rent-to-Income cutoffs (45% co-signer / 55% ceiling) & bureau >= 650 threshold require Fair Practices Code & DPDP Act Sec 6 audit.',
          'NEEDS COUNSEL [REG-02]: Co-signer liability disclosures and KYC/income floors require Indian Contract Act s.126 guarantee wording sign-off.',
          'NEEDS COUNSEL [REG-03]: NACH/ECS bounce lookback & grace-period dispute rights require RBI Account Aggregator master direction review.',
        ],
      },
    };
  }

  private hydrateAssessmentRow(row: Record<string, unknown>) {
    return {
      ...row,
      reasons: row.reasons_json ? JSON.parse(String(row.reasons_json)) : [],
      fairness_audit: row.fairness_audit_json ? JSON.parse(String(row.fairness_audit_json)) : null,
      provider_summary: row.provider_summary_json
        ? JSON.parse(String(row.provider_summary_json))
        : null,
    };
  }

  listAuditLogs(ctx: SecurityContext) {
    if (this.isOps(ctx)) {
      return this.db.prepare(`SELECT * FROM audit_log ORDER BY id DESC LIMIT 100`).all();
    }
    return this.db
      .prepare(`SELECT * FROM audit_log WHERE actor_user_id = ? ORDER BY id DESC LIMIT 100`)
      .all(ctx.userId);
  }

  listOutboxEvents(ctx: SecurityContext) {
    if (!this.isOps(ctx)) {
      throw new RlsForbiddenError('RLS policy violation: outbox_events is restricted to ops.');
    }
    return this.db.prepare(`SELECT * FROM outbox_events ORDER BY created_at DESC LIMIT 100`).all();
  }
}
