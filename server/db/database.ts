import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function resolveDefaultDbPath(): string {
  const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
  return isVercel
    ? path.join('/tmp', 'zerodeposit.sqlite')
    : path.resolve(process.cwd(), 'data', 'zerodeposit.sqlite');
}

export function createDatabase(dbPath?: string): DatabaseSync {
  const resolvedPath = dbPath || resolveDefaultDbPath();
  if (resolvedPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (resolvedPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  runMigrations(db);
  seedDatabase(db);
  return db;
}

export function runMigrations(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      clerk_user_id TEXT NOT NULL UNIQUE,
      email TEXT,
      phone TEXT,
      auth_provider TEXT NOT NULL DEFAULT 'phone_otp',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT 'Bengaluru',
      pan_masked TEXT,
      cibil_score INTEGER,
      kyc_status TEXT NOT NULL DEFAULT 'pending',
      avatar_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('tenant', 'landlord', 'broker', 'ops')),
      granted_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, role)
    );

    CREATE TABLE IF NOT EXISTS properties (
      id TEXT PRIMARY KEY,
      landlord_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      broker_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      address_line TEXT NOT NULL,
      locality TEXT NOT NULL,
      city TEXT NOT NULL,
      pincode TEXT NOT NULL,
      e_stamp_state TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS units (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      unit_label TEXT NOT NULL,
      bhk_type TEXT NOT NULL,
      monthly_rent_inr INTEGER NOT NULL CHECK (monthly_rent_inr > 0),
      coverage_months INTEGER NOT NULL DEFAULT 6 CHECK (coverage_months BETWEEN 2 AND 10),
      guarantee_limit_inr INTEGER NOT NULL CHECK (guarantee_limit_inr > 0),
      monthly_fee_inr INTEGER NOT NULL CHECK (monthly_fee_inr > 0),
      status TEXT NOT NULL DEFAULT 'vacant' CHECK (status IN ('vacant', 'invited', 'occupied')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS leases (
      id TEXT PRIMARY KEY,
      unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
      landlord_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      broker_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      certificate_no TEXT NOT NULL UNIQUE,
      monthly_rent_inr INTEGER NOT NULL,
      guarantee_limit_inr INTEGER NOT NULL,
      monthly_fee_inr INTEGER NOT NULL,
      term_months INTEGER NOT NULL DEFAULT 11,
      start_date TEXT,
      end_date TEXT,
      status TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('draft', 'invited', 'pending_consent', 'active', 'claim_review', 'closed')),
      invite_token_hash TEXT UNIQUE,
      invite_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS parties_on_lease (
      id TEXT PRIMARY KEY,
      lease_id TEXT NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      party_role TEXT NOT NULL CHECK (party_role IN ('tenant', 'landlord', 'broker')),
      kyc_verified INTEGER NOT NULL DEFAULT 0,
      e_signed_at TEXT,
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (lease_id, user_id, party_role)
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      lease_id TEXT NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
      owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      doc_type TEXT NOT NULL,
      title TEXT NOT NULL,
      storage_ref TEXT NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'verified',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS consents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      lease_id TEXT REFERENCES leases(id) ON DELETE CASCADE,
      purpose_code TEXT NOT NULL DEFAULT 'lease_guarantee_underwriting',
      purpose TEXT NOT NULL,
      dpdp_version TEXT NOT NULL DEFAULT 'DPDP-2023-v1',
      granted INTEGER NOT NULL DEFAULT 1,
      retention_policy TEXT NOT NULL DEFAULT 'Delete pulled payloads & lock assessment upon revocation',
      ip_hash TEXT,
      granted_at TEXT NOT NULL DEFAULT (datetime('now')),
      revoked_at TEXT
    );

    CREATE TABLE IF NOT EXISTS eligibility_data_pulls (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      consent_id TEXT NOT NULL REFERENCES consents(id) ON DELETE CASCADE,
      provider_type TEXT NOT NULL CHECK (provider_type IN ('digilocker', 'account_aggregator', 'credit_bureau')),
      adapter_name TEXT NOT NULL,
      payload_json TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted_on_revocation')),
      pulled_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS eligibility_assessments (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      profile_preset TEXT NOT NULL,
      monthly_rent_inr INTEGER NOT NULL CHECK (monthly_rent_inr > 0),
      coverage_months INTEGER NOT NULL CHECK (coverage_months BETWEEN 2 AND 10),
      decision TEXT NOT NULL CHECK (decision IN ('approved', 'cosigner_required', 'declined')),
      guarantee_limit_inr INTEGER NOT NULL CHECK (guarantee_limit_inr >= 0 AND guarantee_limit_inr <= 600000),
      monthly_fee_inr INTEGER NOT NULL CHECK (monthly_fee_inr >= 0),
      annual_fee_inr INTEGER NOT NULL CHECK (annual_fee_inr >= 0),
      effective_rate_pct REAL NOT NULL DEFAULT 0,
      bureau_band TEXT NOT NULL,
      rent_to_income_ratio REAL NOT NULL,
      reasons_json TEXT NOT NULL,
      fairness_audit_json TEXT NOT NULL,
      cosigner_used INTEGER NOT NULL DEFAULT 0,
      provider_summary_json TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'locked_consent_revoked')),
      locked_reason TEXT,
      locked_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actor_role TEXT NOT NULL,
      table_name TEXT NOT NULL,
      record_id TEXT NOT NULL,
      action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'INVITE_ACCEPT', 'CONSENT_SIGN', 'CONSENT_REVOKE')),
      before_state TEXT,
      after_state TEXT,
      request_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS outbox_events (
      id TEXT PRIMARY KEY,
      aggregate_type TEXT NOT NULL,
      aggregate_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'failed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      lease_id TEXT NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
      filed_by_user_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      amount_inr INTEGER NOT NULL CHECK (amount_inr >= 500),
      notes TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Under 5-Day Tenant Review',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS otp_challenges (
      id TEXT PRIMARY KEY,
      phone TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      salt TEXT NOT NULL,
      provider TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      consumed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS waitlist_leads (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      city TEXT NOT NULL,
      role TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'waitlist' CHECK (mode IN ('waitlist', 'talk', 'partner')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_roles_user ON roles(user_id);
    CREATE INDEX IF NOT EXISTS idx_properties_landlord ON properties(landlord_id);
    CREATE INDEX IF NOT EXISTS idx_properties_broker ON properties(broker_id);
    CREATE INDEX IF NOT EXISTS idx_units_property ON units(property_id);
    CREATE INDEX IF NOT EXISTS idx_leases_landlord ON leases(landlord_id);
    CREATE INDEX IF NOT EXISTS idx_parties_lease ON parties_on_lease(lease_id);
    CREATE INDEX IF NOT EXISTS idx_parties_user ON parties_on_lease(user_id);
    CREATE INDEX IF NOT EXISTS idx_docs_lease ON documents(lease_id);
    CREATE INDEX IF NOT EXISTS idx_consents_user ON consents(user_id);
    CREATE INDEX IF NOT EXISTS idx_eligibility_pulls_user ON eligibility_data_pulls(user_id);
    CREATE INDEX IF NOT EXISTS idx_eligibility_assessments_user ON eligibility_assessments(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_record ON audit_log(table_name, record_id);
    CREATE INDEX IF NOT EXISTS idx_waitlist_email ON waitlist_leads(email);
  `);

  // Safe incremental alterations if upgrading an existing Phase 2 SQLite database file
  const consentCols = db.prepare(`PRAGMA table_info(consents)`).all() as { name: string }[];
  const consentColNames = new Set(consentCols.map((c) => c.name));
  if (!consentColNames.has('purpose_code')) {
    db.exec(`ALTER TABLE consents ADD COLUMN purpose_code TEXT NOT NULL DEFAULT 'lease_guarantee_underwriting';`);
  }
  if (!consentColNames.has('retention_policy')) {
    db.exec(`ALTER TABLE consents ADD COLUMN retention_policy TEXT NOT NULL DEFAULT 'Delete pulled payloads & lock assessment upon revocation';`);
  }
  if (!consentColNames.has('revoked_at')) {
    db.exec(`ALTER TABLE consents ADD COLUMN revoked_at TEXT;`);
  }

  const auditSqlRow = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'audit_log'`)
    .get() as { sql: string } | undefined;
  if (auditSqlRow && !auditSqlRow.sql.includes('CONSENT_REVOKE')) {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE audit_log_v3 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
        actor_role TEXT NOT NULL,
        table_name TEXT NOT NULL,
        record_id TEXT NOT NULL,
        action TEXT NOT NULL CHECK (action IN ('INSERT', 'UPDATE', 'DELETE', 'INVITE_ACCEPT', 'CONSENT_SIGN', 'CONSENT_REVOKE')),
        before_state TEXT,
        after_state TEXT,
        request_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO audit_log_v3 (id, actor_user_id, actor_role, table_name, record_id, action, before_state, after_state, request_id, created_at)
        SELECT id, actor_user_id, actor_role, table_name, record_id, action, before_state, after_state, request_id, created_at FROM audit_log;
      DROP TABLE audit_log;
      ALTER TABLE audit_log_v3 RENAME TO audit_log;
      CREATE INDEX IF NOT EXISTS idx_audit_record ON audit_log(table_name, record_id);
      COMMIT;
    `);
  }
}

export function seedDatabase(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existing.cnt > 0) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertUser = db.prepare(
      `INSERT INTO users (id, clerk_user_id, email, phone, auth_provider) VALUES (?, ?, ?, ?, ?)`
    );
    insertUser.run('usr-tenant-rohan', 'user_clerk_rohan', 'rohan@example.in', '+919845011111', 'phone_otp');
    insertUser.run('usr-landlord-vikram', 'user_clerk_vikram', 'vikram@example.in', '+919820022222', 'google');
    insertUser.run('usr-tenant-ananya', 'user_clerk_ananya', 'ananya@example.in', '+919811033333', 'phone_otp');
    insertUser.run('usr-broker-kabir', 'user_clerk_kabir', 'kabir.broker@example.in', '+919880044444', 'google');
    insertUser.run('usr-ops-meera', 'user_clerk_meera_ops', 'ops@zerodeposit.in', '+919900055555', 'google');
    insertUser.run('usr-landlord-arjun', 'user_clerk_arjun', 'arjun.rao@example.in', '+919845077777', 'google');

    const insertProfile = db.prepare(
      `INSERT INTO profiles (id, user_id, full_name, city, pan_masked, cibil_score, kyc_status, avatar_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertProfile.run(
      'prf-rohan',
      'usr-tenant-rohan',
      'Rohan Kulkarni',
      'Bengaluru',
      'ABCDE1234F',
      782,
      'verified',
      '/src/assets/images/avatar_rohan_1796455457225.jpg'
    );
    insertProfile.run(
      'prf-vikram',
      'usr-landlord-vikram',
      'Vikram Mehta',
      'Bengaluru',
      'VWXYZ5678K',
      804,
      'verified',
      '/src/assets/images/avatar_vikram_1796455458524.jpg'
    );
    insertProfile.run(
      'prf-ananya',
      'usr-tenant-ananya',
      'Ananya Deshmukh',
      'Mumbai',
      'PQRST9012M',
      794,
      'verified',
      '/src/assets/images/avatar_ananya_1796455457921.jpg'
    );
    insertProfile.run(
      'prf-kabir',
      'usr-broker-kabir',
      'Kabir Sharma',
      'Bengaluru',
      'LMNOP3456R',
      760,
      'verified',
      '/src/assets/images/avatar_rohan_1796455457225.jpg'
    );
    insertProfile.run(
      'prf-meera',
      'usr-ops-meera',
      'Meera Nair',
      'Bengaluru',
      'OPSZD0001A',
      810,
      'verified',
      '/src/assets/images/avatar_ananya_1796455457921.jpg'
    );
    insertProfile.run(
      'prf-arjun',
      'usr-landlord-arjun',
      'Arjun Rao',
      'Bengaluru',
      'GHJKL4321P',
      790,
      'verified',
      '/src/assets/images/avatar_vikram_1796455458524.jpg'
    );

    const insertRole = db.prepare(`INSERT INTO roles (id, user_id, role) VALUES (?, ?, ?)`);
    insertRole.run('rol-rohan', 'usr-tenant-rohan', 'tenant');
    insertRole.run('rol-vikram', 'usr-landlord-vikram', 'landlord');
    insertRole.run('rol-ananya', 'usr-tenant-ananya', 'tenant');
    insertRole.run('rol-kabir', 'usr-broker-kabir', 'broker');
    insertRole.run('rol-meera', 'usr-ops-meera', 'ops');
    insertRole.run('rol-arjun', 'usr-landlord-arjun', 'landlord');

    const insertProperty = db.prepare(
      `INSERT INTO properties (id, landlord_id, broker_id, title, address_line, locality, city, pincode, e_stamp_state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertProperty.run(
      'prop-blr-indiranagar',
      'usr-landlord-vikram',
      'usr-broker-kabir',
      'Indiranagar 2BHK · 100 Feet Road',
      '42, 100 Feet Road, HAL 2nd Stage',
      'Indiranagar',
      'Bengaluru',
      '560038',
      'Karnataka e-Stamp'
    );
    insertProperty.run(
      'prop-mum-lower-parel',
      'usr-landlord-vikram',
      null,
      'Lower Parel 2BHK · Senapati Bapat Marg',
      '1804, Peninsula Towers, Senapati Bapat Marg',
      'Lower Parel',
      'Mumbai',
      '400013',
      'Maharashtra e-SBTR'
    );
    insertProperty.run(
      'prop-blr-whitefield',
      'usr-landlord-arjun',
      null,
      'Whitefield 3BHK · ITPL Main Road',
      '19, Prestige Shantiniketan, ITPL Road',
      'Whitefield',
      'Bengaluru',
      '560048',
      'Karnataka e-Stamp'
    );

    const insertUnit = db.prepare(
      `INSERT INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertUnit.run('unit-blr-302', 'prop-blr-indiranagar', 'Apt 302', '2BHK', 30000, 6, 180000, 1250, 'occupied');
    insertUnit.run('unit-mum-1804', 'prop-mum-lower-parel', 'Flat 1804', '2BHK', 60000, 5, 300000, 1950, 'occupied');
    insertUnit.run('unit-wht-901', 'prop-blr-whitefield', 'Villa 901', '3BHK', 55000, 6, 330000, 2150, 'vacant');

    const insertLease = db.prepare(
      `INSERT INTO leases (id, unit_id, property_id, landlord_id, broker_id, certificate_no, monthly_rent_inr, guarantee_limit_inr, monthly_fee_inr, term_months, start_date, end_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertLease.run(
      'lease-blr-0194',
      'unit-blr-302',
      'prop-blr-indiranagar',
      'usr-landlord-vikram',
      'usr-broker-kabir',
      'ZD-BLR-2026-0194',
      30000,
      180000,
      1250,
      11,
      '2025-12-15',
      '2026-11-15',
      'active'
    );
    insertLease.run(
      'lease-mum-0412',
      'unit-mum-1804',
      'prop-mum-lower-parel',
      'usr-landlord-vikram',
      null,
      'ZD-MUM-2026-0412',
      60000,
      300000,
      1950,
      11,
      '2026-02-01',
      '2027-01-01',
      'active'
    );

    const insertParty = db.prepare(
      `INSERT INTO parties_on_lease (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertParty.run('pol-1', 'lease-blr-0194', 'usr-tenant-rohan', 'tenant', 1, '2025-12-15T10:15:00Z');
    insertParty.run('pol-2', 'lease-blr-0194', 'usr-landlord-vikram', 'landlord', 1, '2025-12-15T10:20:00Z');
    insertParty.run('pol-3', 'lease-blr-0194', 'usr-broker-kabir', 'broker', 1, null);
    insertParty.run('pol-4', 'lease-mum-0412', 'usr-tenant-ananya', 'tenant', 1, '2026-02-01T09:30:00Z');
    insertParty.run('pol-5', 'lease-mum-0412', 'usr-landlord-vikram', 'landlord', 1, '2026-02-01T09:45:00Z');

    const insertDoc = db.prepare(
      `INSERT INTO documents (id, lease_id, owner_user_id, doc_type, title, storage_ref, checksum_sha256, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertDoc.run(
      'doc-1',
      'lease-blr-0194',
      'usr-landlord-vikram',
      'e_stamp_agreement',
      'Karnataka Leave & License Agreement (₹500 e-Stamp)',
      'vault://leases/lease-blr-0194/agreement.pdf',
      'a8f4c12e9d0b44e1938f12c90e842c11',
      'executed'
    );
    insertDoc.run(
      'doc-2',
      'lease-blr-0194',
      'usr-tenant-rohan',
      'nbfc_guarantee_bond',
      'NBFC Guarantee Certificate #ZD-BLR-2026-0194',
      'vault://leases/lease-blr-0194/certificate.pdf',
      'b7d1e83a1f9c2208914a55e82d910f44',
      'active'
    );
    insertDoc.run(
      'doc-3',
      'lease-mum-0412',
      'usr-landlord-vikram',
      'e_stamp_agreement',
      'Maharashtra Leave & License Agreement (₹1,100 e-SBTR)',
      'vault://leases/lease-mum-0412/agreement.pdf',
      'c2f9a31b4e8d7710293c44d10a229b88',
      'executed'
    );

    const insertConsent = db.prepare(
      `INSERT INTO consents (id, user_id, lease_id, purpose, dpdp_version, granted) VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertConsent.run('cns-1', 'usr-tenant-rohan', 'lease-blr-0194', 'DigiLocker eKYC, Account Aggregator & NBFC Guarantee Underwriting', 'DPDP-2023-v1', 1);
    insertConsent.run('cns-2', 'usr-tenant-ananya', 'lease-mum-0412', 'DigiLocker eKYC, Account Aggregator & NBFC Guarantee Underwriting', 'DPDP-2023-v1', 1);

    const insertClaim = db.prepare(
      `INSERT INTO claims (id, lease_id, filed_by_user_id, title, category, amount_inr, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertClaim.run(
      'CLM-408',
      'lease-blr-0194',
      'usr-landlord-vikram',
      'Repainting & Deep Clean',
      'Physical damage beyond wear & tear',
      8500,
      'Side-by-side move-in vs move-out photo diff attached. Tenant has 5 business days to accept or submit counter-evidence.',
      'Under 5-Day Tenant Review'
    );

    const insertAudit = db.prepare(
      `INSERT INTO audit_log (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertAudit.run(
      'usr-ops-meera',
      'ops',
      'leases',
      'lease-blr-0194',
      'INSERT',
      JSON.stringify({ certificate_no: 'ZD-BLR-2026-0194', status: 'active' }),
      'seed-init-001'
    );

    const insertOutbox = db.prepare(
      `INSERT INTO outbox_events (id, aggregate_type, aggregate_id, event_type, payload, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertOutbox.run(
      'out-seed-1',
      'lease',
      'lease-blr-0194',
      'GuaranteeActivated',
      JSON.stringify({ certificateNo: 'ZD-BLR-2026-0194', guaranteeLimitInr: 180000 }),
      'published'
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
