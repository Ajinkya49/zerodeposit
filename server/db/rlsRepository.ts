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
import { findHomeService } from '../services/homeServicesCatalog.ts';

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

  private isManagerOrBroker(ctx: SecurityContext): boolean {
    return (
      ctx.activeRole === 'broker' ||
      ctx.activeRole === 'property_manager' ||
      this.hasRole(ctx, 'broker') ||
      this.hasRole(ctx, 'property_manager')
    );
  }

  private canAccessProperty(ctx: SecurityContext, propertyId: string): boolean {
    if (this.isOps(ctx)) return true;

    const prop = this.db
      .prepare(`SELECT id, landlord_id, broker_id, manager_user_id FROM properties WHERE id = ?`)
      .get(propertyId) as
      | { id: string; landlord_id: string; broker_id: string | null; manager_user_id: string | null }
      | undefined;

    if (!prop) return false;
    if (
      prop.landlord_id === ctx.userId ||
      prop.broker_id === ctx.userId ||
      prop.manager_user_id === ctx.userId
    ) {
      return true;
    }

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
      .prepare(
        `SELECT l.id, l.landlord_id, l.broker_id, p.manager_user_id
         FROM leases l
         LEFT JOIN properties p ON p.id = l.property_id
         WHERE l.id = ?`
      )
      .get(leaseId) as
      | { id: string; landlord_id: string; broker_id: string | null; manager_user_id: string | null }
      | undefined;

    if (!lease) return false;
    if (
      lease.landlord_id === ctx.userId ||
      lease.broker_id === ctx.userId ||
      lease.manager_user_id === ctx.userId
    ) {
      return true;
    }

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
    } else if (ctx.activeRole === 'broker' || ctx.activeRole === 'property_manager') {
      rows = this.db
        .prepare(
          `SELECT p.*, pr.full_name as landlord_name
           FROM properties p
           LEFT JOIN profiles pr ON pr.user_id = p.landlord_id
           WHERE p.broker_id = ? OR p.manager_user_id = ?
           ORDER BY p.created_at DESC`
        )
        .all(ctx.userId, ctx.userId) as Record<string, unknown>[];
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
      listingType?: 'apartment' | 'flat' | 'pg' | 'shared';
      depositOption?: 'zero_deposit' | 'reduced_deposit' | 'installment' | 'standard';
      furnishing?: string;
      isListed?: boolean;
    }
  ) {
    if (
      !this.hasRole(ctx, 'landlord') &&
      !this.hasRole(ctx, 'property_manager') &&
      !this.isOps(ctx)
    ) {
      throw new RlsForbiddenError(
        'RLS policy violation: only landlords, property managers, or ops can add properties.'
      );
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
    const listingType = input.listingType || 'apartment';
    const depositOption = input.depositOption || 'zero_deposit';
    const furnishing = input.furnishing || 'Semi-Furnished';
    const isListed = input.isListed === false ? 0 : 1;
    const managerId = ctx.activeRole === 'property_manager' ? ctx.userId : null;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO properties (id, landlord_id, broker_id, manager_user_id, title, address_line, locality, city, pincode, e_stamp_state, listing_type, is_listed, deposit_option, furnishing, image_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          propertyId,
          ctx.userId,
          managerId,
          managerId,
          input.title.trim(),
          input.addressLine.trim(),
          input.locality.trim(),
          input.city.trim(),
          input.pincode.trim(),
          eStampState,
          listingType,
          isListed,
          depositOption,
          furnishing,
          '/src/assets/images/prop_whitefield_villa_1797863277764.jpg'
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'properties',
        recordId: propertyId,
        action: 'INSERT',
        afterState: {
          id: propertyId,
          landlord_id: ctx.userId,
          title: input.title.trim(),
          city: input.city.trim(),
          listing_type: listingType,
          deposit_option: depositOption,
        },
        aggregateType: 'property',
        outboxEventType: 'PropertyCreated',
        outboxPayload: { propertyId, landlordId: ctx.userId, city: input.city.trim() },
      });

      this.db
        .prepare(
          `INSERT INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, standard_deposit_inr, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'vacant')`
        )
        .run(
          unitId,
          propertyId,
          input.unitLabel.trim() || 'Unit 1',
          input.bhkType.trim() || '2BHK',
          input.monthlyRentInr,
          input.coverageMonths,
          guaranteeLimit,
          monthlyFee,
          Math.round(input.monthlyRentInr * 5)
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
    } else if (ctx.activeRole === 'broker' || ctx.activeRole === 'property_manager') {
      rows = this.db
        .prepare(
          `SELECT l.*, p.title as property_title, p.city, p.locality, p.e_stamp_state, u.unit_label, u.bhk_type
           FROM leases l
           JOIN properties p ON p.id = l.property_id
           JOIN units u ON u.id = l.unit_id
           WHERE l.broker_id = ? OR p.manager_user_id = ?
           ORDER BY l.created_at DESC`
        )
        .all(ctx.userId, ctx.userId) as Record<string, unknown>[];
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

  // ==================== RentalOS India Platform Modules ====================

  listMarketplaceListings(filters?: {
    city?: string;
    listingType?: string;
    depositOption?: string;
    search?: string;
  }) {
    const clauses: string[] = ['p.is_listed = 1'];
    const params: string[] = [];

    if (filters?.city && filters.city !== 'All') {
      clauses.push('lower(p.city) = lower(?)');
      params.push(filters.city.trim());
    }
    if (filters?.listingType && filters.listingType !== 'all') {
      clauses.push('p.listing_type = ?');
      params.push(filters.listingType.trim());
    }
    if (filters?.depositOption && filters.depositOption !== 'all') {
      clauses.push('p.deposit_option = ?');
      params.push(filters.depositOption.trim());
    }
    if (filters?.search && filters.search.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      clauses.push(
        '(lower(p.title) LIKE ? OR lower(p.locality) LIKE ? OR lower(p.city) LIKE ? OR lower(u.bhk_type) LIKE ?)'
      );
      params.push(q, q, q, q);
    }

    const sql = `
      SELECT p.id as property_id, p.title, p.address_line, p.locality, p.city, p.pincode, p.e_stamp_state,
             p.listing_type, p.deposit_option, p.furnishing, p.amenities_json, p.image_url, p.landlord_id,
             pr.full_name as landlord_name,
             u.id as unit_id, u.unit_label, u.bhk_type, u.monthly_rent_inr, u.coverage_months,
             u.guarantee_limit_inr, u.monthly_fee_inr, u.standard_deposit_inr, u.available_from, u.area_sqft, u.status as unit_status
      FROM properties p
      JOIN units u ON u.property_id = p.id
      LEFT JOIN profiles pr ON pr.user_id = p.landlord_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY CASE WHEN u.status = 'vacant' THEN 0 ELSE 1 END, p.created_at DESC
    `;
    const rows = this.db.prepare(sql).all(...params) as Record<string, unknown>[];
    return rows.map((row) => ({
      ...row,
      amenities: row.amenities_json ? JSON.parse(String(row.amenities_json)) : [],
    }));
  }

  private ensureRentalPassportRow(userId: string) {
    let row = this.db
      .prepare(`SELECT * FROM rental_passports WHERE user_id = ?`)
      .get(userId) as Record<string, unknown> | undefined;

    if (!row) {
      const codeSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
      const passportId = `psp-${crypto.randomUUID().slice(0, 8)}`;
      this.db
        .prepare(
          `INSERT INTO rental_passports (id, user_id, share_code) VALUES (?, ?, ?)`
        )
        .run(passportId, userId, `ROS-PSP-${codeSuffix}`);
      row = this.db.prepare(`SELECT * FROM rental_passports WHERE id = ?`).get(passportId) as Record<
        string,
        unknown
      >;
    }
    return row;
  }

  getRentalPassport(ctx: SecurityContext) {
    const profile = this.db
      .prepare(
        `SELECT pr.full_name, pr.city, pr.pan_masked, pr.cibil_score, pr.kyc_status, pr.avatar_url,
                u.email, u.phone
         FROM profiles pr
         JOIN users u ON u.id = pr.user_id
         WHERE pr.user_id = ?`
      )
      .get(ctx.userId) as Record<string, unknown> | undefined;

    const row = this.ensureRentalPassportRow(ctx.userId);
    const sharedWithIds = row.shared_with_user_ids_json
      ? (JSON.parse(String(row.shared_with_user_ids_json)) as string[])
      : [];

    const landlordDirectory = this.db
      .prepare(
        `SELECT u.id, pr.full_name, pr.city
         FROM users u
         JOIN roles r ON r.user_id = u.id
         JOIN profiles pr ON pr.user_id = u.id
         WHERE r.role IN ('landlord', 'property_manager')
         GROUP BY u.id`
      )
      .all();

    return {
      ...row,
      sharedWithUserIds: sharedWithIds,
      profile: profile || null,
      landlordDirectory,
    };
  }

  updateRentalPassport(
    ctx: SecurityContext,
    input: {
      employmentType?: string;
      employerName?: string;
      monthlyIncomeInr?: number;
      rentalHistorySummary?: string;
      city?: string;
    }
  ) {
    const existing = this.ensureRentalPassportRow(ctx.userId);
    const employmentType = input.employmentType?.trim() || String(existing.employment_type);
    const employerName = input.employerName?.trim() || String(existing.employer_name);
    const monthlyIncome =
      input.monthlyIncomeInr && Number.isFinite(input.monthlyIncomeInr) && input.monthlyIncomeInr >= 10000
        ? Math.round(input.monthlyIncomeInr)
        : Number(existing.monthly_income_inr);
    const historySummary =
      input.rentalHistorySummary?.trim() || String(existing.rental_history_summary);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE rental_passports
           SET employment_type = ?, employer_name = ?, monthly_income_inr = ?, rental_history_summary = ?, updated_at = datetime('now')
           WHERE user_id = ?`
        )
        .run(employmentType, employerName, monthlyIncome, historySummary, ctx.userId);

      if (input.city?.trim()) {
        this.db
          .prepare(`UPDATE profiles SET city = ?, updated_at = datetime('now') WHERE user_id = ?`)
          .run(input.city.trim(), ctx.userId);
      }

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'rental_passports',
        recordId: String(existing.id),
        action: 'UPDATE',
        afterState: { employmentType, employerName, monthlyIncome },
        aggregateType: 'rental_passport',
        outboxEventType: 'RentalPassportUpdated',
        outboxPayload: { userId: ctx.userId, monthlyIncome },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getRentalPassport(ctx);
  }

  shareRentalPassport(ctx: SecurityContext, targetUserId: string, grantConsent: boolean) {
    const row = this.ensureRentalPassportRow(ctx.userId);
    const targetExists = this.db.prepare(`SELECT id FROM users WHERE id = ?`).get(targetUserId);
    if (!targetExists) throw new NotFoundError('Target landlord or manager account not found.');

    const current = new Set<string>(
      row.shared_with_user_ids_json
        ? (JSON.parse(String(row.shared_with_user_ids_json)) as string[])
        : []
    );
    if (grantConsent) {
      current.add(targetUserId);
    } else {
      current.delete(targetUserId);
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE rental_passports SET shared_with_user_ids_json = ?, updated_at = datetime('now') WHERE user_id = ?`
        )
        .run(JSON.stringify(Array.from(current)), ctx.userId);

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'rental_passports',
        recordId: String(row.id),
        action: grantConsent ? 'CONSENT_SIGN' : 'CONSENT_REVOKE',
        afterState: { sharedWithUserIds: Array.from(current) },
        aggregateType: 'rental_passport',
        outboxEventType: grantConsent ? 'PassportSharedWithLandlord' : 'PassportShareRevoked',
        outboxPayload: { tenantUserId: ctx.userId, targetUserId, grantConsent },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getRentalPassport(ctx);
  }

  viewTenantPassportForLandlord(ctx: SecurityContext, tenantUserId: string) {
    const row = this.db
      .prepare(`SELECT * FROM rental_passports WHERE user_id = ?`)
      .get(tenantUserId) as Record<string, unknown> | undefined;
    if (!row) throw new NotFoundError('Tenant Rental Passport not found.');

    if (!this.isOps(ctx) && tenantUserId !== ctx.userId) {
      const sharedWith = row.shared_with_user_ids_json
        ? (JSON.parse(String(row.shared_with_user_ids_json)) as string[])
        : [];
      const hasSharedApplication = this.db
        .prepare(
          `SELECT 1 as ok FROM rental_applications
           WHERE tenant_user_id = ? AND landlord_id = ? AND share_passport_consent = 1 LIMIT 1`
        )
        .get(tenantUserId, ctx.userId);

      if (!sharedWith.includes(ctx.userId) && !hasSharedApplication) {
        throw new RlsForbiddenError(
          'Consent required: tenant has not shared their Portable Rental Passport with you.'
        );
      }
    }

    const profile = this.db
      .prepare(
        `SELECT full_name, city, pan_masked, cibil_score, kyc_status, avatar_url FROM profiles WHERE user_id = ?`
      )
      .get(tenantUserId);
    const docs = this.db
      .prepare(`SELECT id, category, title, issuer, status, created_at FROM tenant_vault_documents WHERE user_id = ?`)
      .all(tenantUserId);

    return {
      ...row,
      profile,
      vaultDocuments: docs,
    };
  }

  listVaultDocuments(ctx: SecurityContext) {
    if (this.isOps(ctx)) {
      return this.db
        .prepare(
          `SELECT d.*, pr.full_name as owner_name
           FROM tenant_vault_documents d
           LEFT JOIN profiles pr ON pr.user_id = d.user_id
           ORDER BY d.created_at DESC`
        )
        .all();
    }
    return this.db
      .prepare(`SELECT * FROM tenant_vault_documents WHERE user_id = ? ORDER BY created_at DESC`)
      .all(ctx.userId);
  }

  addVaultDocument(
    ctx: SecurityContext,
    input: { category: 'identity' | 'income' | 'rental' | 'agreement'; title: string; issuer: string }
  ) {
    if (!input.title.trim()) throw new ValidationError('Document title is required.');
    const docId = `vlt-${crypto.randomUUID().slice(0, 8)}`;
    const checksum = crypto
      .createHash('sha256')
      .update(`${ctx.userId}:${input.title}:${Date.now()}`)
      .digest('hex')
      .slice(0, 20);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO tenant_vault_documents (id, user_id, category, title, issuer, status, checksum_sha256)
           VALUES (?, ?, ?, ?, ?, 'verified', ?)`
        )
        .run(
          docId,
          ctx.userId,
          input.category || 'identity',
          input.title.trim(),
          input.issuer.trim() || 'DigiLocker Self-Upload',
          checksum
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'tenant_vault_documents',
        recordId: docId,
        action: 'INSERT',
        afterState: { id: docId, category: input.category, title: input.title.trim() },
        aggregateType: 'vault_document',
        outboxEventType: 'VaultDocumentUploaded',
        outboxPayload: { docId, userId: ctx.userId },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return this.db.prepare(`SELECT * FROM tenant_vault_documents WHERE id = ?`).get(docId);
  }

  listApplications(ctx: SecurityContext) {
    const baseSql = `
      SELECT a.*, p.title as property_title, p.city, p.locality, u.unit_label, u.bhk_type, u.monthly_rent_inr,
             tp.full_name as tenant_name, tp.cibil_score as tenant_cibil, tp.kyc_status as tenant_kyc,
             lp.full_name as landlord_name,
             rp.share_code as passport_share_code, rp.monthly_income_inr as tenant_income_inr,
             rp.employer_name as tenant_employer, rp.previous_landlord_rating as tenant_rating
      FROM rental_applications a
      JOIN properties p ON p.id = a.property_id
      JOIN units u ON u.id = a.unit_id
      LEFT JOIN profiles tp ON tp.user_id = a.tenant_user_id
      LEFT JOIN profiles lp ON lp.user_id = a.landlord_id
      LEFT JOIN rental_passports rp ON rp.user_id = a.tenant_user_id
    `;

    if (this.isOps(ctx)) {
      return this.db.prepare(`${baseSql} ORDER BY a.created_at DESC`).all();
    }
    if (ctx.activeRole === 'landlord' || ctx.activeRole === 'property_manager' || ctx.activeRole === 'broker') {
      return this.db
        .prepare(
          `${baseSql} WHERE a.landlord_id = ? OR p.manager_user_id = ? OR p.broker_id = ? ORDER BY a.created_at DESC`
        )
        .all(ctx.userId, ctx.userId, ctx.userId);
    }
    return this.db
      .prepare(`${baseSql} WHERE a.tenant_user_id = ? ORDER BY a.created_at DESC`)
      .all(ctx.userId);
  }

  submitRentalApplication(
    ctx: SecurityContext,
    input: {
      unitId: string;
      depositOption: 'zero_deposit' | 'reduced_deposit' | 'installment' | 'standard';
      preferredMoveIn: string;
      message: string;
      sharePassportConsent: boolean;
    }
  ) {
    const unit = this.db
      .prepare(
        `SELECT u.id, u.property_id, p.landlord_id
         FROM units u
         JOIN properties p ON p.id = u.property_id
         WHERE u.id = ?`
      )
      .get(input.unitId) as { id: string; property_id: string; landlord_id: string } | undefined;

    if (!unit) throw new NotFoundError('Listing unit not found.');
    if (unit.landlord_id === ctx.userId) {
      throw new ValidationError('Owners cannot submit a rental application on their own property.');
    }

    const appId = `app-${crypto.randomUUID().slice(0, 8)}`;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO rental_applications (id, unit_id, property_id, tenant_user_id, landlord_id, deposit_option, preferred_move_in, message, share_passport_consent, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')`
        )
        .run(
          appId,
          unit.id,
          unit.property_id,
          ctx.userId,
          unit.landlord_id,
          input.depositOption || 'zero_deposit',
          input.preferredMoveIn || '2027-01-15',
          input.message.trim() || 'Interested in moving in with verified Zero Deposit Passport.',
          input.sharePassportConsent ? 1 : 0
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'rental_applications',
        recordId: appId,
        action: 'INSERT',
        afterState: { id: appId, unitId: unit.id, depositOption: input.depositOption },
        aggregateType: 'rental_application',
        outboxEventType: 'RentalApplicationSubmitted',
        outboxPayload: { appId, tenantUserId: ctx.userId, landlordId: unit.landlord_id },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.db.prepare(`SELECT * FROM rental_applications WHERE id = ?`).get(appId);
  }

  reviewApplication(
    ctx: SecurityContext,
    applicationId: string,
    decision: 'shortlisted' | 'approved' | 'rejected',
    note?: string
  ) {
    const app = this.db
      .prepare(
        `SELECT a.*, p.manager_user_id, p.broker_id, p.city, u.monthly_rent_inr, u.guarantee_limit_inr, u.monthly_fee_inr
         FROM rental_applications a
         JOIN properties p ON p.id = a.property_id
         JOIN units u ON u.id = a.unit_id
         WHERE a.id = ?`
      )
      .get(applicationId) as Record<string, unknown> | undefined;

    if (!app) throw new NotFoundError('Rental application not found.');
    const allowedOwner =
      this.isOps(ctx) ||
      app.landlord_id === ctx.userId ||
      app.manager_user_id === ctx.userId ||
      app.broker_id === ctx.userId;
    if (!allowedOwner) {
      throw new RlsForbiddenError('RLS policy violation: you cannot review this application.');
    }

    let createdLeaseId: string | null = null;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE rental_applications
           SET status = ?, reviewed_by_user_id = ?, decision_note = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(decision, ctx.userId, note?.trim() || null, applicationId);

      if (decision === 'approved') {
        createdLeaseId = `lease-${crypto.randomUUID().slice(0, 8)}`;
        const certNo = `ROS-${String(app.city).slice(0, 3).toUpperCase()}-2026-${crypto.randomInt(1000, 9999)}`;
        const startDate = String(app.preferred_move_in || new Date().toISOString().slice(0, 10));
        const end = new Date(startDate);
        end.setMonth(end.getMonth() + 11);
        const endDate = end.toISOString().slice(0, 10);

        this.db
          .prepare(
            `INSERT INTO leases (id, unit_id, property_id, landlord_id, broker_id, certificate_no, monthly_rent_inr, guarantee_limit_inr, monthly_fee_inr, term_months, start_date, end_date, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 11, ?, ?, 'active')`
          )
          .run(
            createdLeaseId,
            String(app.unit_id),
            String(app.property_id),
            String(app.landlord_id),
            app.broker_id
              ? String(app.broker_id)
              : app.manager_user_id
                ? String(app.manager_user_id)
                : null,
            certNo,
            Number(app.monthly_rent_inr),
            Number(app.guarantee_limit_inr),
            Number(app.monthly_fee_inr),
            startDate,
            endDate
          );

        this.db
          .prepare(
            `INSERT INTO parties_on_lease (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
             VALUES (?, ?, ?, 'tenant', 1, datetime('now'))`
          )
          .run(`pol-${crypto.randomUUID().slice(0, 8)}`, createdLeaseId, String(app.tenant_user_id));

        this.db
          .prepare(
            `INSERT INTO parties_on_lease (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
             VALUES (?, ?, ?, 'landlord', 1, datetime('now'))`
          )
          .run(`pol-${crypto.randomUUID().slice(0, 8)}`, createdLeaseId, String(app.landlord_id));

        this.db.prepare(`UPDATE units SET status = 'occupied' WHERE id = ?`).run(String(app.unit_id));
      }

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'rental_applications',
        recordId: applicationId,
        action: 'UPDATE',
        afterState: { decision, createdLeaseId },
        aggregateType: 'rental_application',
        outboxEventType: 'RentalApplicationReviewed',
        outboxPayload: { applicationId, decision, createdLeaseId },
      });

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return {
      application: this.db.prepare(`SELECT * FROM rental_applications WHERE id = ?`).get(applicationId),
      createdLeaseId,
    };
  }

  listFinanceApplications(ctx: SecurityContext) {
    const sql = `
      SELECT f.*, pr.full_name as applicant_name, p.title as property_title
      FROM finance_applications f
      LEFT JOIN profiles pr ON pr.user_id = f.user_id
      LEFT JOIN properties p ON p.id = f.property_id
    `;
    if (this.isOps(ctx)) {
      return this.db.prepare(`${sql} ORDER BY f.created_at DESC`).all();
    }
    return this.db
      .prepare(`${sql} WHERE f.user_id = ? ORDER BY f.created_at DESC`)
      .all(ctx.userId);
  }

  createFinanceApplication(
    ctx: SecurityContext,
    input: {
      applicationType: 'zero_deposit_guarantee' | 'reduced_deposit' | 'deposit_installment';
      propertyId?: string | null;
      requestedDepositInr: number;
      tenureMonths?: number;
    }
  ) {
    if (!Number.isFinite(input.requestedDepositInr) || input.requestedDepositInr < 10000) {
      throw new ValidationError('Deposit amount must be at least ₹10,000.');
    }
    const tenure = input.tenureMonths && input.tenureMonths >= 3 ? Math.min(24, input.tenureMonths) : 11;
    const type = input.applicationType || 'zero_deposit_guarantee';

    const partnerMap = {
      zero_deposit_guarantee: {
        partner: 'KredSafe NBFC Partners Ltd (RBI Reg)',
        financed: Math.round(input.requestedDepositInr),
        monthly: Math.max(450, Math.round(input.requestedDepositInr * 0.0069)),
        terms: `Regulated NBFC partner underwrites full 100% claim guarantee up to ₹${Math.round(input.requestedDepositInr).toLocaleString('en-IN')}. Non-refundable service fee applies.`,
      },
      reduced_deposit: {
        partner: 'Kotak Surety & Escrow Partner Desk',
        financed: Math.round(input.requestedDepositInr * 0.8),
        monthly: Math.max(390, Math.round(input.requestedDepositInr * 0.0052)),
        terms: `Tenant pays 20% refundable cash deposit; authorised surety partner covers remaining 80%.`,
      },
      deposit_installment: {
        partner: 'Fibe / Liquiloans Partner NBFC',
        financed: Math.round(input.requestedDepositInr),
        monthly: Math.round((input.requestedDepositInr * 1.075) / tenure),
        terms: `Regulated partner credit line splits cash deposit across ${tenure} monthly EMIs directly to owner escrow.`,
      },
    } as const;

    const spec = partnerMap[type];
    const id = `fin-${crypto.randomUUID().slice(0, 8)}`;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO finance_applications (id, user_id, property_id, application_type, partner_name, partner_verified, requested_deposit_inr, financed_amount_inr, monthly_fee_or_emi_inr, tenure_months, status, terms_summary)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 'pending_partner_check', ?)`
        )
        .run(
          id,
          ctx.userId,
          input.propertyId || null,
          type,
          spec.partner,
          Math.round(input.requestedDepositInr),
          spec.financed,
          spec.monthly,
          tenure,
          spec.terms
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'finance_applications',
        recordId: id,
        action: 'INSERT',
        afterState: { id, type, partner: spec.partner, requestedDepositInr: input.requestedDepositInr },
        aggregateType: 'finance_application',
        outboxEventType: 'FinanceApplicationSubmitted',
        outboxPayload: { id, userId: ctx.userId, type },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.db.prepare(`SELECT * FROM finance_applications WHERE id = ?`).get(id);
  }

  reviewFinanceApplication(
    ctx: SecurityContext,
    id: string,
    status: 'approved' | 'active' | 'declined'
  ) {
    if (!this.isOps(ctx)) {
      throw new RlsForbiddenError('RLS policy violation: only Ops/Partner Desk can update finance partner status.');
    }
    const existing = this.db.prepare(`SELECT * FROM finance_applications WHERE id = ?`).get(id);
    if (!existing) throw new NotFoundError('Finance application not found.');

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`UPDATE finance_applications SET status = ? WHERE id = ?`).run(status, id);
      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'finance_applications',
        recordId: id,
        action: 'UPDATE',
        afterState: { status },
        aggregateType: 'finance_application',
        outboxEventType: 'FinanceApplicationUpdated',
        outboxPayload: { id, status },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return this.db.prepare(`SELECT * FROM finance_applications WHERE id = ?`).get(id);
  }

  listRentPayments(ctx: SecurityContext) {
    const baseSql = `
      SELECT rp.*, p.title as property_title, p.city, u.unit_label,
             tp.full_name as tenant_name, lp.full_name as landlord_name,
             l.certificate_no
      FROM rent_payments rp
      JOIN leases l ON l.id = rp.lease_id
      JOIN properties p ON p.id = l.property_id
      JOIN units u ON u.id = l.unit_id
      LEFT JOIN profiles tp ON tp.user_id = rp.tenant_user_id
      LEFT JOIN profiles lp ON lp.user_id = rp.landlord_id
    `;
    if (this.isOps(ctx)) {
      return this.db.prepare(`${baseSql} ORDER BY rp.due_date DESC`).all();
    }
    if (ctx.activeRole === 'landlord' || ctx.activeRole === 'property_manager' || ctx.activeRole === 'broker') {
      return this.db
        .prepare(
          `${baseSql} WHERE rp.landlord_id = ? OR p.manager_user_id = ? OR p.broker_id = ? ORDER BY rp.due_date DESC`
        )
        .all(ctx.userId, ctx.userId, ctx.userId);
    }
    return this.db
      .prepare(`${baseSql} WHERE rp.tenant_user_id = ? ORDER BY rp.due_date DESC`)
      .all(ctx.userId);
  }

  payRentPayment(ctx: SecurityContext, paymentId: string, method = 'UPI AutoPay') {
    const row = this.db
      .prepare(`SELECT * FROM rent_payments WHERE id = ?`)
      .get(paymentId) as Record<string, unknown> | undefined;
    if (!row) throw new NotFoundError('Payment record not found.');
    if (!this.isOps(ctx) && row.tenant_user_id !== ctx.userId) {
      throw new RlsForbiddenError('RLS policy violation: only the tenant or ops can settle this rent invoice.');
    }

    const receiptNo = `RCPT-ROS-${crypto.randomInt(100000, 999999)}`;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE rent_payments
           SET status = 'paid', paid_at = datetime('now'), payment_method = ?, receipt_no = ?
           WHERE id = ?`
        )
        .run(method, receiptNo, paymentId);

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'rent_payments',
        recordId: paymentId,
        action: 'UPDATE',
        afterState: { status: 'paid', receiptNo, method },
        aggregateType: 'rent_payment',
        outboxEventType: 'RentPaymentSettled',
        outboxPayload: { paymentId, receiptNo, amountInr: row.amount_inr },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.db.prepare(`SELECT * FROM rent_payments WHERE id = ?`).get(paymentId);
  }

  sendRentReminder(ctx: SecurityContext, paymentId: string) {
    const row = this.db
      .prepare(`SELECT * FROM rent_payments WHERE id = ?`)
      .get(paymentId) as Record<string, unknown> | undefined;
    if (!row) throw new NotFoundError('Payment record not found.');
    if (!this.canAccessLease(ctx, String(row.lease_id))) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized to send rent reminder.');
    }

    this.db
      .prepare(`UPDATE rent_payments SET reminder_sent_at = datetime('now') WHERE id = ?`)
      .run(paymentId);
    return this.db.prepare(`SELECT * FROM rent_payments WHERE id = ?`).get(paymentId);
  }

  listSettlements(ctx: SecurityContext) {
    const sql = `
      SELECT ds.*, l.certificate_no, p.title as property_title, p.city, u.unit_label
      FROM deposit_settlements ds
      JOIN leases l ON l.id = ds.lease_id
      JOIN properties p ON p.id = l.property_id
      JOIN units u ON u.id = l.unit_id
    `;
    const rows = (
      this.isOps(ctx)
        ? this.db.prepare(sql).all()
        : this.db
            .prepare(
              `${sql} WHERE l.landlord_id = ? OR p.manager_user_id = ? OR EXISTS (SELECT 1 FROM parties_on_lease pol WHERE pol.lease_id = l.id AND pol.user_id = ?)`
            )
            .all(ctx.userId, ctx.userId, ctx.userId)
    ) as Array<Record<string, unknown> & { id: string }>;

    return rows.map((r) => ({
      ...r,
      breakdown: r.breakdown_json ? JSON.parse(String(r.breakdown_json)) : [],
    }));
  }

  disputeSettlement(ctx: SecurityContext, settlementId: string, note: string) {
    const row = this.db
      .prepare(`SELECT * FROM deposit_settlements WHERE id = ?`)
      .get(settlementId) as Record<string, unknown> | undefined;
    if (!row) throw new NotFoundError('Settlement record not found.');
    if (!this.canAccessLease(ctx, String(row.lease_id))) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized lease access.');
    }

    const breakdown = row.breakdown_json ? (JSON.parse(String(row.breakdown_json)) as unknown[]) : [];
    breakdown.push({
      item: `Tenant Counter-Evidence (${new Date().toISOString().slice(0, 10)})`,
      claimedInr: 0,
      status: note.trim() || 'Requested inspection photo re-verification',
    });

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE deposit_settlements SET dispute_status = 'disputed', breakdown_json = ?, updated_at = datetime('now') WHERE id = ?`
        )
        .run(JSON.stringify(breakdown), settlementId);

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'deposit_settlements',
        recordId: settlementId,
        action: 'UPDATE',
        afterState: { dispute_status: 'disputed', note },
        aggregateType: 'deposit_settlement',
        outboxEventType: 'SettlementDisputed',
        outboxPayload: { settlementId, leaseId: row.lease_id },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.listSettlements(ctx).find((s) => s.id === settlementId);
  }

  listRoommateSplits(ctx: SecurityContext) {
    const rows = (
      this.isOps(ctx)
        ? this.db
            .prepare(
              `SELECT rs.*, l.certificate_no, p.title as property_title
               FROM roommate_splits rs
               JOIN leases l ON l.id = rs.lease_id
               JOIN properties p ON p.id = l.property_id
               ORDER BY rs.created_at DESC`
            )
            .all()
        : this.db
            .prepare(
              `SELECT rs.*, l.certificate_no, p.title as property_title
               FROM roommate_splits rs
               JOIN leases l ON l.id = rs.lease_id
               JOIN properties p ON p.id = l.property_id
               JOIN parties_on_lease pol ON pol.lease_id = l.id
               WHERE pol.user_id = ?
               ORDER BY rs.created_at DESC`
            )
            .all(ctx.userId)
    ) as Array<Record<string, unknown> & { id: string }>;

    return rows.map((r) => ({
      ...r,
      roommateNames: r.roommate_names_json ? JSON.parse(String(r.roommate_names_json)) : [],
    }));
  }

  createRoommateSplit(
    ctx: SecurityContext,
    input: {
      leaseId: string;
      title: string;
      category: 'rent' | 'utilities' | 'groceries' | 'internet' | 'maid';
      totalAmountInr: number;
      roommateNames: string[];
      dueDate: string;
    }
  ) {
    if (!this.canAccessLease(ctx, input.leaseId)) {
      throw new RlsForbiddenError('RLS policy violation: not a party on this lease.');
    }
    if (!input.title.trim() || !Number.isFinite(input.totalAmountInr) || input.totalAmountInr <= 0) {
      throw new ValidationError('Split title and positive INR amount are required.');
    }
    const cleanNames = input.roommateNames.map((s) => s.trim()).filter(Boolean);
    const splitCount = Math.max(2, cleanNames.length);
    const share = Math.ceil(input.totalAmountInr / splitCount);
    const id = `spl-${crypto.randomUUID().slice(0, 8)}`;

    this.db
      .prepare(
        `INSERT INTO roommate_splits (id, lease_id, created_by_user_id, title, category, total_amount_inr, split_count, share_per_person_inr, roommate_names_json, settled_count, due_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      )
      .run(
        id,
        input.leaseId,
        ctx.userId,
        input.title.trim(),
        input.category || 'utilities',
        Math.round(input.totalAmountInr),
        splitCount,
        share,
        JSON.stringify(cleanNames.length >= 2 ? cleanNames : ['Primary Tenant', 'Co-Resident']),
        input.dueDate || '2027-01-05'
      );

    return this.listRoommateSplits(ctx).find((s) => s.id === id);
  }

  settleRoommateSplit(ctx: SecurityContext, splitId: string) {
    const row = this.db
      .prepare(`SELECT * FROM roommate_splits WHERE id = ?`)
      .get(splitId) as { id: string; lease_id: string; settled_count: number; split_count: number } | undefined;
    if (!row) throw new NotFoundError('Split item not found.');
    if (!this.canAccessLease(ctx, row.lease_id)) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized lease.');
    }
    const nextCount = Math.min(row.split_count, row.settled_count + 1);
    this.db.prepare(`UPDATE roommate_splits SET settled_count = ? WHERE id = ?`).run(nextCount, splitId);
    return this.listRoommateSplits(ctx).find((s) => s.id === splitId);
  }

  listMaintenanceTickets(ctx: SecurityContext) {
    const baseSql = `
      SELECT m.*, p.title as property_title, p.city, u.unit_label, pr.full_name as reporter_name
      FROM maintenance_tickets m
      JOIN properties p ON p.id = m.property_id
      LEFT JOIN units u ON u.id = m.unit_id
      LEFT JOIN profiles pr ON pr.user_id = m.reported_by_user_id
    `;
    if (this.isOps(ctx)) {
      return this.db.prepare(`${baseSql} ORDER BY m.created_at DESC`).all();
    }
    if (ctx.activeRole === 'landlord' || ctx.activeRole === 'property_manager' || ctx.activeRole === 'broker') {
      return this.db
        .prepare(
          `${baseSql} WHERE p.landlord_id = ? OR p.manager_user_id = ? OR p.broker_id = ? ORDER BY m.created_at DESC`
        )
        .all(ctx.userId, ctx.userId, ctx.userId);
    }
    return this.db
      .prepare(`${baseSql} WHERE m.reported_by_user_id = ? ORDER BY m.created_at DESC`)
      .all(ctx.userId);
  }

  createMaintenanceTicket(
    ctx: SecurityContext,
    input: {
      propertyId: string;
      leaseId?: string | null;
      category: 'plumbing' | 'electrical' | 'appliance' | 'painting' | 'structural';
      priority: 'low' | 'medium' | 'urgent';
      title: string;
      description: string;
      estimatedCostInr?: number;
    }
  ) {
    if (!this.canAccessProperty(ctx, input.propertyId)) {
      throw new RlsForbiddenError('RLS policy violation: you do not have access to this property.');
    }
    if (!input.title.trim()) throw new ValidationError('Maintenance title is required.');

    const id = `MNT-${crypto.randomInt(210, 999)}`;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO maintenance_tickets (id, lease_id, property_id, reported_by_user_id, category, priority, title, description, estimated_cost_inr, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`
        )
        .run(
          id,
          input.leaseId || null,
          input.propertyId,
          ctx.userId,
          input.category || 'plumbing',
          input.priority || 'medium',
          input.title.trim(),
          input.description.trim() || 'Tenant inspection request logged via Zero Deposit.',
          Math.max(0, Math.round(input.estimatedCostInr || 1200))
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'maintenance_tickets',
        recordId: id,
        action: 'INSERT',
        afterState: { id, propertyId: input.propertyId, title: input.title.trim() },
        aggregateType: 'maintenance_ticket',
        outboxEventType: 'MaintenanceRequested',
        outboxPayload: { ticketId: id, propertyId: input.propertyId },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.db.prepare(`SELECT * FROM maintenance_tickets WHERE id = ?`).get(id);
  }

  updateMaintenanceTicket(
    ctx: SecurityContext,
    ticketId: string,
    input: { status: 'approved' | 'scheduled' | 'resolved' | 'rejected'; assignedVendor?: string }
  ) {
    const ticket = this.db
      .prepare(`SELECT * FROM maintenance_tickets WHERE id = ?`)
      .get(ticketId) as Record<string, unknown> | undefined;
    if (!ticket) throw new NotFoundError('Maintenance ticket not found.');
    if (!this.canAccessProperty(ctx, String(ticket.property_id))) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized property access.');
    }

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE maintenance_tickets
           SET status = ?, assigned_vendor = COALESCE(?, assigned_vendor), updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(input.status, input.assignedVendor?.trim() || null, ticketId);

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'maintenance_tickets',
        recordId: ticketId,
        action: 'UPDATE',
        afterState: { status: input.status, assignedVendor: input.assignedVendor },
        aggregateType: 'maintenance_ticket',
        outboxEventType: 'MaintenanceUpdated',
        outboxPayload: { ticketId, status: input.status },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.db.prepare(`SELECT * FROM maintenance_tickets WHERE id = ?`).get(ticketId);
  }

  getPropertyDigitalPassport(ctx: SecurityContext, propertyId: string) {
    const prop = this.getPropertyById(ctx, propertyId);
    const inspections = (
      this.db
        .prepare(
          `SELECT i.*, pr.full_name as inspector_name
           FROM property_inspections i
           LEFT JOIN profiles pr ON pr.user_id = i.inspector_user_id
           WHERE i.property_id = ?
           ORDER BY i.signed_off_at DESC`
        )
        .all(propertyId) as Record<string, unknown>[]
    ).map((i) => ({
      ...i,
      findings: i.findings_json ? JSON.parse(String(i.findings_json)) : [],
    }));

    const inventory = this.db
      .prepare(`SELECT * FROM property_inventory WHERE property_id = ? ORDER BY created_at DESC`)
      .all(propertyId);

    const expenses = this.db
      .prepare(`SELECT * FROM property_expenses WHERE property_id = ? ORDER BY incurred_on DESC`)
      .all(propertyId);

    const maintenance = this.db
      .prepare(`SELECT * FROM maintenance_tickets WHERE property_id = ? ORDER BY created_at DESC`)
      .all(propertyId);

    const tenancyHistory = this.db
      .prepare(
        `SELECT l.id, l.certificate_no, l.monthly_rent_inr, l.start_date, l.end_date, l.status,
                pr.full_name as tenant_name
         FROM leases l
         LEFT JOIN parties_on_lease pol ON pol.lease_id = l.id AND pol.party_role = 'tenant'
         LEFT JOIN profiles pr ON pr.user_id = pol.user_id
         WHERE l.property_id = ?
         ORDER BY l.created_at DESC`
      )
      .all(propertyId);

    return {
      property: prop,
      inspections,
      inventory,
      expenses,
      maintenance,
      tenancyHistory,
    };
  }

  addInspection(
    ctx: SecurityContext,
    propertyId: string,
    input: {
      inspectionType: 'move_in' | 'periodic' | 'move_out';
      overallCondition: string;
      photoCount: number;
      videoCount: number;
      summary: string;
      findings: string[];
      leaseId?: string | null;
    }
  ) {
    if (!this.canAccessProperty(ctx, propertyId)) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized property inspection.');
    }
    const id = `ins-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO property_inspections (id, property_id, lease_id, inspector_user_id, inspection_type, overall_condition, photo_count, video_count, summary, findings_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        propertyId,
        input.leaseId || null,
        ctx.userId,
        input.inspectionType || 'periodic',
        input.overallCondition.trim() || 'Good',
        Math.max(0, Math.round(input.photoCount || 0)),
        Math.max(0, Math.round(input.videoCount || 0)),
        input.summary.trim() || 'Joint room-by-room visual check completed.',
        JSON.stringify(input.findings.filter(Boolean))
      );

    writeAuditAndOutbox(this.db, ctx, {
      tableName: 'property_inspections',
      recordId: id,
      action: 'INSERT',
      afterState: { id, propertyId, type: input.inspectionType },
      aggregateType: 'property_inspection',
      outboxEventType: 'PropertyInspectionRecorded',
      outboxPayload: { id, propertyId },
    });

    return this.db.prepare(`SELECT * FROM property_inspections WHERE id = ?`).get(id);
  }

  addInventoryItem(
    ctx: SecurityContext,
    propertyId: string,
    input: { itemName: string; category: string; quantity: number; condition: string; notes: string }
  ) {
    if (!this.canAccessProperty(ctx, propertyId)) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized inventory write.');
    }
    if (!input.itemName.trim()) throw new ValidationError('Inventory item name is required.');
    const id = `inv-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO property_inventory (id, property_id, item_name, category, quantity, condition, serial_or_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        propertyId,
        input.itemName.trim(),
        input.category.trim() || 'Fixture',
        Math.max(1, Math.round(input.quantity || 1)),
        input.condition.trim() || 'Working',
        input.notes.trim() || ''
      );
    return this.db.prepare(`SELECT * FROM property_inventory WHERE id = ?`).get(id);
  }

  addPropertyExpense(
    ctx: SecurityContext,
    propertyId: string,
    input: {
      category: 'maintenance' | 'society_dues' | 'tax' | 'painting' | 'insurance' | 'service';
      description: string;
      amountInr: number;
      incurredOn: string;
    }
  ) {
    if (!this.canAccessProperty(ctx, propertyId)) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized expense write.');
    }
    if (!input.description.trim() || !Number.isFinite(input.amountInr) || input.amountInr <= 0) {
      throw new ValidationError('Expense description and positive INR amount required.');
    }
    const id = `exp-${crypto.randomUUID().slice(0, 8)}`;
    this.db
      .prepare(
        `INSERT INTO property_expenses (id, property_id, recorded_by_user_id, category, description, amount_inr, incurred_on)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        propertyId,
        ctx.userId,
        input.category || 'maintenance',
        input.description.trim(),
        Math.round(input.amountInr),
        input.incurredOn || new Date().toISOString().slice(0, 10)
      );
    return this.db.prepare(`SELECT * FROM property_expenses WHERE id = ?`).get(id);
  }

  renewLease(ctx: SecurityContext, leaseId: string, escalationPct = 5, additionalMonths = 11) {
    const lease = this.db
      .prepare(`SELECT * FROM leases WHERE id = ?`)
      .get(leaseId) as Record<string, unknown> | undefined;
    if (!lease) throw new NotFoundError('Lease not found.');
    if (!this.isOps(ctx) && lease.landlord_id !== ctx.userId && lease.broker_id !== ctx.userId) {
      throw new RlsForbiddenError('RLS policy violation: only landlord, manager, or ops can renew leases.');
    }

    const oldRent = Number(lease.monthly_rent_inr);
    const nextRent = Math.round(oldRent * (1 + Math.max(0, Math.min(20, escalationPct)) / 100));
    const currentEnd = lease.end_date ? new Date(String(lease.end_date)) : new Date();
    currentEnd.setMonth(currentEnd.getMonth() + additionalMonths);
    const nextEndDate = currentEnd.toISOString().slice(0, 10);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `UPDATE leases
           SET monthly_rent_inr = ?, term_months = term_months + ?, end_date = ?
           WHERE id = ?`
        )
        .run(nextRent, additionalMonths, nextEndDate, leaseId);

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'leases',
        recordId: leaseId,
        action: 'UPDATE',
        beforeState: { monthly_rent_inr: oldRent, end_date: lease.end_date },
        afterState: { monthly_rent_inr: nextRent, end_date: nextEndDate },
        aggregateType: 'lease',
        outboxEventType: 'LeaseRenewed',
        outboxPayload: { leaseId, nextRent, nextEndDate },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.getLeaseDetail(ctx, leaseId);
  }

  getRentalIntelligence(ctx: SecurityContext) {
    const properties = this.listProperties(ctx) as Array<Record<string, unknown> & { units?: Array<Record<string, unknown>> }>;
    const leases = this.listLeases(ctx) as Array<Record<string, unknown>>;
    const expenses = this.isOps(ctx)
      ? (this.db.prepare(`SELECT * FROM property_expenses`).all() as Array<Record<string, unknown>>)
      : (this.db
          .prepare(
            `SELECT e.* FROM property_expenses e
             JOIN properties p ON p.id = e.property_id
             WHERE p.landlord_id = ? OR p.manager_user_id = ? OR p.broker_id = ?`
          )
          .all(ctx.userId, ctx.userId, ctx.userId) as Array<Record<string, unknown>>);

    const payments = this.listRentPayments(ctx) as Array<Record<string, unknown>>;

    const totalUnits = properties.reduce((acc, p) => acc + (p.units?.length || 0), 0);
    const occupiedUnits = properties.reduce(
      (acc, p) => acc + (p.units?.filter((u) => u.status === 'occupied').length || 0),
      0
    );
    const occupancyRatePct = totalUnits > 0 ? Math.round((occupiedUnits / totalUnits) * 100) : 0;

    const monthlyContractedRentInr = leases
      .filter((l) => l.status === 'active')
      .reduce((acc, l) => acc + Number(l.monthly_rent_inr || 0), 0);

    const collectedRentInr = payments
      .filter((p) => p.status === 'paid')
      .reduce((acc, p) => acc + Number(p.amount_inr || 0), 0);

    const overdueRentInr = payments
      .filter((p) => p.status === 'overdue')
      .reduce((acc, p) => acc + Number(p.amount_inr || 0), 0);

    const totalExpensesInr = expenses.reduce((acc, e) => acc + Number(e.amount_inr || 0), 0);

    const benchmarkCities = [
      { city: 'Bengaluru', avg2BhkRentInr: 34500, yoyGrowthPct: 9.2, avgVoidDays: 11 },
      { city: 'Mumbai', avg2BhkRentInr: 62000, yoyGrowthPct: 7.8, avgVoidDays: 8 },
      { city: 'Delhi NCR', avg2BhkRentInr: 29500, yoyGrowthPct: 8.4, avgVoidDays: 14 },
      { city: 'Pune', avg2BhkRentInr: 27000, yoyGrowthPct: 7.1, avgVoidDays: 13 },
    ];

    const expiringSoon = leases.filter((l) => {
      if (!l.end_date) return false;
      const diffDays = (Date.parse(String(l.end_date)) - Date.now()) / (1000 * 60 * 60 * 24);
      return diffDays <= 90;
    });

    return {
      totalProperties: properties.length,
      totalUnits,
      occupiedUnits,
      vacantUnits: totalUnits - occupiedUnits,
      occupancyRatePct,
      monthlyContractedRentInr,
      collectedRentInr,
      overdueRentInr,
      totalExpensesInr,
      netOperatingEstimateInr: monthlyContractedRentInr - totalExpensesInr,
      expiringSoonLeases: expiringSoon,
      benchmarkCities,
    };
  }

  listServiceBookings(ctx: SecurityContext) {
    const sql = `
      SELECT sb.*, p.title as property_title, pr.full_name as booked_by_name
      FROM service_bookings sb
      LEFT JOIN properties p ON p.id = sb.property_id
      LEFT JOIN profiles pr ON pr.user_id = sb.user_id
    `;
    if (this.isOps(ctx)) {
      return this.db.prepare(`${sql} ORDER BY sb.created_at DESC`).all();
    }
    return this.db
      .prepare(`${sql} WHERE sb.user_id = ? OR p.landlord_id = ? OR p.manager_user_id = ? ORDER BY sb.created_at DESC`)
      .all(ctx.userId, ctx.userId, ctx.userId);
  }

  createServiceBooking(
    ctx: SecurityContext,
    input: {
      serviceSlug: string;
      propertyId?: string | null;
      leaseId?: string | null;
      scheduledDate: string;
      notes?: string;
    }
  ) {
    const item = findHomeService(input.serviceSlug);
    if (!item) throw new ValidationError('Invalid home service slug.');
    if (input.propertyId && !this.canAccessProperty(ctx, input.propertyId)) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized property booking.');
    }

    const id = `srv-${crypto.randomUUID().slice(0, 8)}`;
    const commissionInr = Math.round((item.basePriceInr * item.platformCommissionPct) / 100);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare(
          `INSERT INTO service_bookings (id, user_id, property_id, lease_id, service_slug, service_name, provider_name, scheduled_date, base_price_inr, commission_inr, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?)`
        )
        .run(
          id,
          ctx.userId,
          input.propertyId || null,
          input.leaseId || null,
          item.slug,
          item.name,
          item.providerName,
          input.scheduledDate || '2027-01-05',
          item.basePriceInr,
          commissionInr,
          input.notes?.trim() || ''
        );

      writeAuditAndOutbox(this.db, ctx, {
        tableName: 'service_bookings',
        recordId: id,
        action: 'INSERT',
        afterState: { id, serviceSlug: item.slug, basePriceInr: item.basePriceInr, commissionInr },
        aggregateType: 'service_booking',
        outboxEventType: 'HomeServiceBooked',
        outboxPayload: { bookingId: id, serviceSlug: item.slug, commissionInr },
      });
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return this.db.prepare(`SELECT * FROM service_bookings WHERE id = ?`).get(id);
  }

  updateServiceBookingStatus(
    ctx: SecurityContext,
    bookingId: string,
    status: 'confirmed' | 'completed' | 'cancelled'
  ) {
    const existing = this.db
      .prepare(`SELECT * FROM service_bookings WHERE id = ?`)
      .get(bookingId) as Record<string, unknown> | undefined;
    if (!existing) throw new NotFoundError('Service booking not found.');
    if (!this.isOps(ctx) && existing.user_id !== ctx.userId) {
      throw new RlsForbiddenError('RLS policy violation: unauthorized booking update.');
    }

    this.db.prepare(`UPDATE service_bookings SET status = ? WHERE id = ?`).run(status, bookingId);
    return this.db.prepare(`SELECT * FROM service_bookings WHERE id = ?`).get(bookingId);
  }

  listSupportTickets(ctx: SecurityContext) {
    const sql = `
      SELECT st.*, pr.full_name as user_name, u.phone as user_phone
      FROM support_tickets st
      LEFT JOIN profiles pr ON pr.user_id = st.user_id
      LEFT JOIN users u ON u.id = st.user_id
    `;
    if (this.isOps(ctx)) {
      return this.db.prepare(`${sql} ORDER BY st.created_at DESC`).all();
    }
    return this.db
      .prepare(`${sql} WHERE st.user_id = ? ORDER BY st.created_at DESC`)
      .all(ctx.userId);
  }

  createSupportTicket(
    ctx: SecurityContext,
    input: {
      category: 'rent_billing' | 'agreement' | 'deposit_claim' | 'service_partner' | 'account_kyc';
      subject: string;
      message: string;
      priority?: string;
      leaseId?: string | null;
    }
  ) {
    if (!input.subject.trim() || !input.message.trim()) {
      throw new ValidationError('Ticket subject and message are required.');
    }
    const id = `TKT-${crypto.randomInt(910, 9999)}`;
    this.db
      .prepare(
        `INSERT INTO support_tickets (id, user_id, lease_id, category, subject, message, priority, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open')`
      )
      .run(
        id,
        ctx.userId,
        input.leaseId || null,
        input.category || 'rent_billing',
        input.subject.trim(),
        input.message.trim(),
        input.priority || 'normal'
      );
    return this.db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(id);
  }

  updateSupportTicket(
    ctx: SecurityContext,
    ticketId: string,
    input: { status: 'open' | 'in_progress' | 'resolved'; adminResponse?: string }
  ) {
    if (!this.isOps(ctx)) {
      throw new RlsForbiddenError('RLS policy violation: only Ops admins can triage support tickets.');
    }
    const existing = this.db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(ticketId);
    if (!existing) throw new NotFoundError('Support ticket not found.');

    this.db
      .prepare(
        `UPDATE support_tickets SET status = ?, admin_response = COALESCE(?, admin_response), updated_at = datetime('now') WHERE id = ?`
      )
      .run(input.status, input.adminResponse?.trim() || null, ticketId);

    return this.db.prepare(`SELECT * FROM support_tickets WHERE id = ?`).get(ticketId);
  }

  getAdminOverview(ctx: SecurityContext) {
    if (!this.isOps(ctx)) {
      throw new RlsForbiddenError('RLS policy violation: Admin Console restricted to Ops role.');
    }

    const users = this.db
      .prepare(
        `SELECT u.id, u.email, u.phone, u.auth_provider, pr.full_name, pr.city, pr.kyc_status, pr.cibil_score,
                GROUP_CONCAT(r.role) as roles_csv
         FROM users u
         LEFT JOIN profiles pr ON pr.user_id = u.id
         LEFT JOIN roles r ON r.user_id = u.id
         GROUP BY u.id
         ORDER BY u.created_at DESC`
      )
      .all();

    const financeApps = this.listFinanceApplications(ctx);
    const serviceBookings = this.listServiceBookings(ctx) as Array<Record<string, unknown>>;
    const supportTickets = this.listSupportTickets(ctx);
    const fraudAlerts = this.db
      .prepare(
        `SELECT fa.*, pr.full_name as target_name
         FROM fraud_alerts fa
         LEFT JOIN profiles pr ON pr.user_id = fa.target_user_id
         ORDER BY fa.created_at DESC`
      )
      .all();
    const payments = this.listRentPayments(ctx) as Array<Record<string, unknown>>;
    const leases = this.listLeases(ctx) as Array<Record<string, unknown>>;
    const claims = this.db.prepare(`SELECT * FROM claims ORDER BY created_at DESC`).all();
    const properties = this.listProperties(ctx);

    const subscriptionRevenueInr = leases
      .filter((l) => l.status === 'active')
      .reduce((acc, l) => acc + Number(l.monthly_fee_inr || 0), 0);
    const serviceCommissionInr = serviceBookings
      .filter((b) => b.status !== 'cancelled')
      .reduce((acc, b) => acc + Number(b.commission_inr || 0), 0);
    const gtvRentVolumeInr = payments
      .filter((p) => p.status === 'paid')
      .reduce((acc, p) => acc + Number(p.amount_inr || 0), 0);

    return {
      metrics: {
        totalUsers: users.length,
        totalProperties: properties.length,
        activeLeases: leases.filter((l) => l.status === 'active').length,
        monthlySubscriptionRevenueInr: subscriptionRevenueInr,
        serviceCommissionRevenueInr: serviceCommissionInr,
        gtvRentVolumeInr,
        openFraudAlerts: (fraudAlerts as Array<Record<string, unknown>>).filter((f) => f.status === 'open').length,
      },
      users,
      properties,
      financeApplications: financeApps,
      serviceBookings,
      supportTickets,
      fraudAlerts,
      claims,
      payments,
    };
  }

  updateFraudAlertStatus(
    ctx: SecurityContext,
    alertId: string,
    status: 'open' | 'investigating' | 'cleared'
  ) {
    if (!this.isOps(ctx)) {
      throw new RlsForbiddenError('RLS policy violation: Ops role required.');
    }
    const existing = this.db.prepare(`SELECT * FROM fraud_alerts WHERE id = ?`).get(alertId);
    if (!existing) throw new NotFoundError('Fraud alert not found.');

    this.db.prepare(`UPDATE fraud_alerts SET status = ? WHERE id = ?`).run(status, alertId);
    writeAuditAndOutbox(this.db, ctx, {
      tableName: 'fraud_alerts',
      recordId: alertId,
      action: 'UPDATE',
      afterState: { status },
      aggregateType: 'fraud_alert',
      outboxEventType: 'FraudAlertTriaged',
      outboxPayload: { alertId, status },
    });
    return this.db.prepare(`SELECT * FROM fraud_alerts WHERE id = ?`).get(alertId);
  }

  buildAiContextSummary(ctx: SecurityContext): string {
    const leases = this.listLeases(ctx) as Array<Record<string, unknown>>;
    const payments = this.listRentPayments(ctx) as Array<Record<string, unknown>>;
    const properties = this.listProperties(ctx) as Array<Record<string, unknown>>;
    const maintenance = this.listMaintenanceTickets(ctx) as Array<Record<string, unknown>>;
    const finance = this.listFinanceApplications(ctx) as Array<Record<string, unknown>>;

    return JSON.stringify(
      {
        role: ctx.activeRole,
        propertiesCount: properties.length,
        properties: properties.slice(0, 5).map((p) => ({
          id: p.id,
          title: p.title,
          city: p.city,
          deposit_option: p.deposit_option,
          e_stamp_state: p.e_stamp_state,
        })),
        leases: leases.slice(0, 5).map((l) => ({
          id: l.id,
          certificate_no: l.certificate_no,
          property_title: l.property_title,
          monthly_rent_inr: l.monthly_rent_inr,
          guarantee_limit_inr: l.guarantee_limit_inr,
          monthly_fee_inr: l.monthly_fee_inr,
          end_date: l.end_date,
          status: l.status,
        })),
        upcomingOrOverduePayments: payments
          .filter((p) => p.status !== 'paid')
          .slice(0, 5)
          .map((p) => ({
            billing_month: p.billing_month,
            amount_inr: p.amount_inr,
            status: p.status,
            due_date: p.due_date,
          })),
        openMaintenanceCount: maintenance.filter((m) => m.status !== 'resolved').length,
        financeApplicationsCount: finance.length,
      },
      null,
      2
    );
  }
}

