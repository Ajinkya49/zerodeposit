import crypto from 'node:crypto';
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
  seedRentalOsExtensions(db);
  return db;
}

function addColumnIfMissing(
  db: DatabaseSync,
  table: string,
  column: string,
  definition: string
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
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
      role TEXT NOT NULL CHECK (role IN ('tenant', 'landlord', 'property_manager', 'broker', 'ops')),
      granted_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, role)
    );

    CREATE TABLE IF NOT EXISTS properties (
      id TEXT PRIMARY KEY,
      landlord_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      broker_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      manager_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      address_line TEXT NOT NULL,
      locality TEXT NOT NULL,
      city TEXT NOT NULL,
      pincode TEXT NOT NULL,
      e_stamp_state TEXT NOT NULL,
      listing_type TEXT NOT NULL DEFAULT 'apartment',
      is_listed INTEGER NOT NULL DEFAULT 1,
      deposit_option TEXT NOT NULL DEFAULT 'zero_deposit',
      furnishing TEXT NOT NULL DEFAULT 'Semi-Furnished',
      amenities_json TEXT NOT NULL DEFAULT '[]',
      image_url TEXT,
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
      standard_deposit_inr INTEGER NOT NULL DEFAULT 150000,
      available_from TEXT NOT NULL DEFAULT 'Immediate',
      area_sqft INTEGER NOT NULL DEFAULT 1150,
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

    -- RentalOS India Phase 4 Tables
    CREATE TABLE IF NOT EXISTS rental_passports (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      employment_type TEXT NOT NULL DEFAULT 'Salaried Full-Time',
      employer_name TEXT NOT NULL DEFAULT 'Verified Employer',
      monthly_income_inr INTEGER NOT NULL DEFAULT 95000,
      pan_verified INTEGER NOT NULL DEFAULT 1,
      aadhaar_verified INTEGER NOT NULL DEFAULT 1,
      income_verified INTEGER NOT NULL DEFAULT 1,
      rental_history_summary TEXT NOT NULL DEFAULT '24 months timely rent, zero disputes',
      previous_landlord_rating REAL NOT NULL DEFAULT 4.9,
      share_code TEXT NOT NULL UNIQUE,
      shared_with_user_ids_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tenant_vault_documents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('identity', 'income', 'rental', 'agreement')),
      title TEXT NOT NULL,
      issuer TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'verified' CHECK (status IN ('verified', 'pending_review')),
      checksum_sha256 TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rental_applications (
      id TEXT PRIMARY KEY,
      unit_id TEXT NOT NULL REFERENCES units(id) ON DELETE CASCADE,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      tenant_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      landlord_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      deposit_option TEXT NOT NULL CHECK (deposit_option IN ('zero_deposit', 'reduced_deposit', 'installment', 'standard')),
      preferred_move_in TEXT NOT NULL,
      message TEXT NOT NULL,
      share_passport_consent INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'shortlisted', 'approved', 'rejected')),
      reviewed_by_user_id TEXT REFERENCES users(id),
      decision_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS finance_applications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lease_id TEXT REFERENCES leases(id) ON DELETE SET NULL,
      property_id TEXT REFERENCES properties(id) ON DELETE SET NULL,
      application_type TEXT NOT NULL CHECK (application_type IN ('zero_deposit_guarantee', 'reduced_deposit', 'deposit_installment')),
      partner_name TEXT NOT NULL,
      partner_verified INTEGER NOT NULL DEFAULT 1,
      requested_deposit_inr INTEGER NOT NULL,
      financed_amount_inr INTEGER NOT NULL,
      monthly_fee_or_emi_inr INTEGER NOT NULL,
      tenure_months INTEGER NOT NULL DEFAULT 11,
      status TEXT NOT NULL DEFAULT 'pending_partner_check' CHECK (status IN ('pending_partner_check', 'approved', 'active', 'declined')),
      terms_summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rent_payments (
      id TEXT PRIMARY KEY,
      lease_id TEXT NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
      tenant_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      landlord_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      billing_month TEXT NOT NULL,
      payment_type TEXT NOT NULL CHECK (payment_type IN ('monthly_rent', 'guarantee_fee', 'deposit_installment')),
      amount_inr INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      paid_at TEXT,
      payment_method TEXT NOT NULL DEFAULT 'UPI AutoPay',
      receipt_no TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('paid', 'due', 'overdue')),
      reminder_sent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS deposit_settlements (
      id TEXT PRIMARY KEY,
      lease_id TEXT NOT NULL UNIQUE REFERENCES leases(id) ON DELETE CASCADE,
      deposit_mode TEXT NOT NULL,
      total_protected_inr INTEGER NOT NULL,
      claimed_deductions_inr INTEGER NOT NULL DEFAULT 0,
      approved_deductions_inr INTEGER NOT NULL DEFAULT 0,
      refundable_inr INTEGER NOT NULL DEFAULT 0,
      dispute_status TEXT NOT NULL DEFAULT 'none' CHECK (dispute_status IN ('none', 'tenant_review', 'disputed', 'settled')),
      breakdown_json TEXT NOT NULL DEFAULT '[]',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roommate_splits (
      id TEXT PRIMARY KEY,
      lease_id TEXT NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
      created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('rent', 'utilities', 'groceries', 'internet', 'maid')),
      total_amount_inr INTEGER NOT NULL,
      split_count INTEGER NOT NULL DEFAULT 2,
      share_per_person_inr INTEGER NOT NULL,
      roommate_names_json TEXT NOT NULL DEFAULT '[]',
      settled_count INTEGER NOT NULL DEFAULT 1,
      due_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS maintenance_tickets (
      id TEXT PRIMARY KEY,
      lease_id TEXT REFERENCES leases(id) ON DELETE SET NULL,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      unit_id TEXT REFERENCES units(id) ON DELETE SET NULL,
      reported_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('plumbing', 'electrical', 'appliance', 'painting', 'structural')),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'urgent')),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      estimated_cost_inr INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'approved', 'scheduled', 'resolved', 'rejected')),
      assigned_vendor TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS property_inspections (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      lease_id TEXT REFERENCES leases(id) ON DELETE SET NULL,
      inspector_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      inspection_type TEXT NOT NULL CHECK (inspection_type IN ('move_in', 'periodic', 'move_out')),
      overall_condition TEXT NOT NULL,
      photo_count INTEGER NOT NULL DEFAULT 0,
      video_count INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL,
      findings_json TEXT NOT NULL DEFAULT '[]',
      signed_off_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS property_inventory (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      unit_id TEXT REFERENCES units(id) ON DELETE SET NULL,
      item_name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 1,
      condition TEXT NOT NULL DEFAULT 'Good',
      serial_or_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS property_expenses (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      recorded_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK (category IN ('maintenance', 'society_dues', 'tax', 'painting', 'insurance', 'service')),
      description TEXT NOT NULL,
      amount_inr INTEGER NOT NULL,
      incurred_on TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS service_bookings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      property_id TEXT REFERENCES properties(id) ON DELETE SET NULL,
      lease_id TEXT REFERENCES leases(id) ON DELETE SET NULL,
      service_slug TEXT NOT NULL,
      service_name TEXT NOT NULL,
      provider_name TEXT NOT NULL,
      scheduled_date TEXT NOT NULL,
      base_price_inr INTEGER NOT NULL,
      commission_inr INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'confirmed', 'completed', 'cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lease_id TEXT REFERENCES leases(id) ON DELETE SET NULL,
      category TEXT NOT NULL CHECK (category IN ('rent_billing', 'agreement', 'deposit_claim', 'service_partner', 'account_kyc')),
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
      admin_response TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS fraud_alerts (
      id TEXT PRIMARY KEY,
      target_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high')),
      rule_code TEXT NOT NULL,
      summary TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'cleared')),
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
    CREATE INDEX IF NOT EXISTS idx_apps_tenant ON rental_applications(tenant_user_id);
    CREATE INDEX IF NOT EXISTS idx_apps_landlord ON rental_applications(landlord_id);
    CREATE INDEX IF NOT EXISTS idx_payments_lease ON rent_payments(lease_id);
    CREATE INDEX IF NOT EXISTS idx_maint_prop ON maintenance_tickets(property_id);
  `);

  // Incremental upgrades for existing SQLite files
  addColumnIfMissing(db, 'consents', 'purpose_code', `TEXT NOT NULL DEFAULT 'lease_guarantee_underwriting'`);
  addColumnIfMissing(db, 'consents', 'retention_policy', `TEXT NOT NULL DEFAULT 'Delete pulled payloads & lock assessment upon revocation'`);
  addColumnIfMissing(db, 'consents', 'revoked_at', `TEXT`);

  addColumnIfMissing(db, 'properties', 'manager_user_id', `TEXT REFERENCES users(id) ON DELETE SET NULL`);
  addColumnIfMissing(db, 'properties', 'listing_type', `TEXT NOT NULL DEFAULT 'apartment'`);
  addColumnIfMissing(db, 'properties', 'is_listed', `INTEGER NOT NULL DEFAULT 1`);
  addColumnIfMissing(db, 'properties', 'deposit_option', `TEXT NOT NULL DEFAULT 'zero_deposit'`);
  addColumnIfMissing(db, 'properties', 'furnishing', `TEXT NOT NULL DEFAULT 'Semi-Furnished'`);
  addColumnIfMissing(db, 'properties', 'amenities_json', `TEXT NOT NULL DEFAULT '[]'`);
  addColumnIfMissing(db, 'properties', 'image_url', `TEXT`);

  addColumnIfMissing(db, 'units', 'standard_deposit_inr', `INTEGER NOT NULL DEFAULT 150000`);
  addColumnIfMissing(db, 'units', 'available_from', `TEXT NOT NULL DEFAULT 'Immediate'`);
  addColumnIfMissing(db, 'units', 'area_sqft', `INTEGER NOT NULL DEFAULT 1150`);

  const rolesSqlRow = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'roles'`)
    .get() as { sql: string } | undefined;
  if (rolesSqlRow && !rolesSqlRow.sql.includes('property_manager')) {
    db.exec(`
      BEGIN IMMEDIATE;
      CREATE TABLE roles_v4 (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('tenant', 'landlord', 'property_manager', 'broker', 'ops')),
        granted_by TEXT REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (user_id, role)
      );
      INSERT INTO roles_v4 (id, user_id, role, granted_by, created_at)
        SELECT id, user_id, role, granted_by, created_at FROM roles;
      DROP TABLE roles;
      ALTER TABLE roles_v4 RENAME TO roles;
      CREATE INDEX IF NOT EXISTS idx_roles_user ON roles(user_id);
      COMMIT;
    `);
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
    insertUser.run('usr-broker-kabir', 'user_clerk_kabir', 'kabir.pm@example.in', '+919880044444', 'google');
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
    insertRole.run('rol-kabir-pm', 'usr-broker-kabir', 'property_manager');
    insertRole.run('rol-meera', 'usr-ops-meera', 'ops');
    insertRole.run('rol-arjun', 'usr-landlord-arjun', 'landlord');

    const insertProperty = db.prepare(
      `INSERT INTO properties (id, landlord_id, broker_id, manager_user_id, title, address_line, locality, city, pincode, e_stamp_state, listing_type, is_listed, deposit_option, furnishing, amenities_json, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertProperty.run(
      'prop-blr-indiranagar',
      'usr-landlord-vikram',
      'usr-broker-kabir',
      'usr-broker-kabir',
      'Indiranagar 2BHK · 100 Feet Road',
      '42, 100 Feet Road, HAL 2nd Stage',
      'Indiranagar',
      'Bengaluru',
      '560038',
      'Karnataka e-Stamp',
      'apartment',
      1,
      'zero_deposit',
      'Semi-Furnished',
      JSON.stringify(['Covered Parking', 'Power Backup', 'Modular Kitchen', '24x7 Security']),
      '/src/assets/images/testimonial_bengaluru_1796455458825.jpg'
    );
    insertProperty.run(
      'prop-mum-lower-parel',
      'usr-landlord-vikram',
      null,
      null,
      'Lower Parel 2BHK · Senapati Bapat Marg',
      '1804, Peninsula Towers, Senapati Bapat Marg',
      'Lower Parel',
      'Mumbai',
      '400013',
      'Maharashtra e-SBTR',
      'apartment',
      1,
      'reduced_deposit',
      'Fully Furnished',
      JSON.stringify(['Sea-View Deck', 'Gym & Pool', 'Biometric Lock', 'Piped PNG']),
      '/src/assets/images/testimonial_mumbai_1796455459337.jpg'
    );
    insertProperty.run(
      'prop-blr-whitefield',
      'usr-landlord-arjun',
      null,
      null,
      'Whitefield 3BHK · ITPL Main Road',
      '19, Prestige Shantiniketan, ITPL Road',
      'Whitefield',
      'Bengaluru',
      '560048',
      'Karnataka e-Stamp',
      'flat',
      1,
      'zero_deposit',
      'Semi-Furnished',
      JSON.stringify(['Terrace Garden', 'Clubhouse', 'EV Charging', '2 Covered Bays']),
      '/src/assets/images/prop_whitefield_villa_1797863277764.jpg'
    );

    const insertUnit = db.prepare(
      `INSERT INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, standard_deposit_inr, available_from, area_sqft, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertUnit.run('unit-blr-302', 'prop-blr-indiranagar', 'Apt 302', '2BHK', 30000, 6, 180000, 1250, 180000, 'Occupied', 1240, 'occupied');
    insertUnit.run('unit-mum-1804', 'prop-mum-lower-parel', 'Flat 1804', '2BHK', 60000, 5, 300000, 1950, 300000, 'Occupied', 1180, 'occupied');
    insertUnit.run('unit-wht-901', 'prop-blr-whitefield', 'Villa 901', '3BHK', 55000, 6, 330000, 2150, 330000, 'Immediate', 1820, 'vacant');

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

export function seedRentalOsExtensions(db: DatabaseSync): void {
  const existingPassports = db.prepare('SELECT COUNT(*) as cnt FROM rental_passports').get() as { cnt: number };
  if (existingPassports.cnt > 0) return;

  db.exec('BEGIN IMMEDIATE');
  try {
    // Ensure property images & listing types exist on upgraded DBs
    db.prepare(
      `UPDATE properties SET image_url = ?, listing_type = 'apartment', deposit_option = 'zero_deposit', manager_user_id = 'usr-broker-kabir', furnishing = 'Semi-Furnished', amenities_json = ? WHERE id = 'prop-blr-indiranagar'`
    ).run(
      '/src/assets/images/testimonial_bengaluru_1796455458825.jpg',
      JSON.stringify(['Covered Parking', 'Power Backup', 'Modular Kitchen', '24x7 Security'])
    );
    db.prepare(
      `UPDATE properties SET image_url = ?, listing_type = 'apartment', deposit_option = 'reduced_deposit', furnishing = 'Fully Furnished', amenities_json = ? WHERE id = 'prop-mum-lower-parel'`
    ).run(
      '/src/assets/images/testimonial_mumbai_1796455459337.jpg',
      JSON.stringify(['Sea-View Deck', 'Gym & Pool', 'Biometric Lock', 'Piped PNG'])
    );
    db.prepare(
      `UPDATE properties SET image_url = ?, listing_type = 'flat', deposit_option = 'zero_deposit', furnishing = 'Semi-Furnished', amenities_json = ? WHERE id = 'prop-blr-whitefield'`
    ).run(
      '/src/assets/images/prop_whitefield_villa_1797863277764.jpg',
      JSON.stringify(['Terrace Garden', 'Clubhouse', 'EV Charging', '2 Covered Bays'])
    );

    // Ensure Kabir also has property_manager role
    db.prepare(
      `INSERT OR IGNORE INTO roles (id, user_id, role) VALUES ('rol-kabir-pm', 'usr-broker-kabir', 'property_manager')`
    ).run();

    // Additional Searchable Listings (PG / Co-living in HSR & Builder Floor in Gurugram)
    db.prepare(
      `INSERT OR IGNORE INTO properties (id, landlord_id, broker_id, manager_user_id, title, address_line, locality, city, pincode, e_stamp_state, listing_type, is_listed, deposit_option, furnishing, amenities_json, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'prop-blr-hsr-pg',
      'usr-landlord-vikram',
      null,
      'usr-broker-kabir',
      'HSR Sector 2 Studio & Co-Living · 27th Main',
      '108, 27th Main Road, HSR Sector 2',
      'HSR Layout',
      'Bengaluru',
      '560102',
      'Karnataka e-Stamp',
      'pg',
      1,
      'zero_deposit',
      'Fully Furnished',
      JSON.stringify(['100 Mbps Fiber', 'Housekeeping', 'Work Desk', 'Meals Optional']),
      '/src/assets/images/prop_coliving_hsr_1797863277096.jpg'
    );
    db.prepare(
      `INSERT OR IGNORE INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, standard_deposit_inr, available_from, area_sqft, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('unit-hsr-204', 'prop-blr-hsr-pg', 'Studio 204', '1RK / Co-Living', 18500, 3, 55500, 520, 55500, 'Immediate', 420, 'vacant');

    db.prepare(
      `INSERT OR IGNORE INTO properties (id, landlord_id, broker_id, manager_user_id, title, address_line, locality, city, pincode, e_stamp_state, listing_type, is_listed, deposit_option, furnishing, amenities_json, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'prop-ncr-dlf4',
      'usr-landlord-arjun',
      null,
      null,
      'DLF Phase 4 Builder Floor · Galleria Road',
      'B-112, Supermart 1 Lane, DLF Phase 4',
      'DLF Phase 4',
      'Delhi NCR',
      '122009',
      'Haryana e-Stamp',
      'shared',
      1,
      'installment',
      'Fully Furnished',
      JSON.stringify(['Italian Marble', 'Power Backup', '3 Split ACs', 'Dedicated Lift']),
      '/src/assets/images/prop_gurugram_floor_1797863277547.jpg'
    );
    db.prepare(
      `INSERT OR IGNORE INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, standard_deposit_inr, available_from, area_sqft, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('unit-ncr-2f', 'prop-ncr-dlf4', 'Floor 2B', '3BHK Shared', 24000, 2, 48000, 590, 96000, '01 Jan 2027', 680, 'vacant');

    // Portable Rental Passports
    const insertPassport = db.prepare(
      `INSERT OR IGNORE INTO rental_passports (id, user_id, employment_type, employer_name, monthly_income_inr, pan_verified, aadhaar_verified, income_verified, rental_history_summary, previous_landlord_rating, share_code, shared_with_user_ids_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertPassport.run(
      'psp-rohan',
      'usr-tenant-rohan',
      'Salaried · Senior Software Engineer',
      'Razorpay Software Pvt Ltd',
      115000,
      1,
      1,
      1,
      '34 months verified rent history across Pune & Bengaluru · 0 late payments',
      4.9,
      'ROS-PSP-RK782',
      JSON.stringify(['usr-landlord-vikram'])
    );
    insertPassport.run(
      'psp-ananya',
      'usr-tenant-ananya',
      'Salaried · Product Designer',
      'Nykaa E-Retail Ltd',
      165000,
      1,
      1,
      1,
      '22 months verified tenancy in Lower Parel · 0 move-out disputes',
      5.0,
      'ROS-PSP-AD794',
      JSON.stringify(['usr-landlord-vikram'])
    );

    // Tenant Document Vault
    const insertVault = db.prepare(
      `INSERT OR IGNORE INTO tenant_vault_documents (id, user_id, category, title, issuer, status, checksum_sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertVault.run('vlt-1', 'usr-tenant-rohan', 'identity', 'Aadhaar eKYC XML (DigiLocker)', 'UIDAI / DigiLocker', 'verified', '94ae11f0291b8a42c');
    insertVault.run('vlt-2', 'usr-tenant-rohan', 'income', '6-Month Salary & Bank Cashflow Statement', 'Account Aggregator (Finvu)', 'verified', '77bd20c84a1e91d43');
    insertVault.run('vlt-3', 'usr-tenant-rohan', 'rental', 'Previous Landlord Reference Letter (Kothrud)', 'R. Deshpande', 'verified', '51ce39f10b8e47a12');
    insertVault.run('vlt-4', 'usr-tenant-ananya', 'identity', 'PAN + Aadhaar Verified Bundle', 'Income Tax & UIDAI', 'verified', '32fa98b44c1d09e15');

    // Sample Rental Application (Rohan interested in HSR / Whitefield; or Ananya)
    db.prepare(
      `INSERT OR IGNORE INTO rental_applications (id, unit_id, property_id, tenant_user_id, landlord_id, deposit_option, preferred_move_in, message, share_passport_consent, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'app-seed-101',
      'unit-hsr-204',
      'prop-blr-hsr-pg',
      'usr-tenant-rohan',
      'usr-landlord-vikram',
      'zero_deposit',
      '2027-01-05',
      'Relocating closer to HSR metro; attaching my verified Zero Deposit Passport and NBFC guarantee pre-approval.',
      1,
      'shortlisted'
    );

    // Finance Applications (Partner-backed Deposit Alternatives)
    const insertFinance = db.prepare(
      `INSERT OR IGNORE INTO finance_applications (id, user_id, lease_id, property_id, application_type, partner_name, partner_verified, requested_deposit_inr, financed_amount_inr, monthly_fee_or_emi_inr, tenure_months, status, terms_summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertFinance.run(
      'fin-blr-01',
      'usr-tenant-rohan',
      'lease-blr-0194',
      'prop-blr-indiranagar',
      'zero_deposit_guarantee',
      'KredSafe NBFC Partners Ltd (RBI Reg)',
      1,
      180000,
      180000,
      1250,
      11,
      'active',
      'Non-refundable guarantee fee (0.69%/mo). Partner NBFC underwrites landlord claim protection up to Rs. 1,80,000.'
    );
    insertFinance.run(
      'fin-mum-02',
      'usr-tenant-ananya',
      'lease-mum-0412',
      'prop-mum-lower-parel',
      'reduced_deposit',
      'Kotak Surety & Escrow Partner Desk',
      1,
      300000,
      240000,
      1550,
      11,
      'approved',
      '1-month cash deposit (Rs. 60,000) + Partner Surety Guarantee covering remaining 4 months (Rs. 2,40,000).'
    );

    // Rent Payments & Receipts
    const insertPayment = db.prepare(
      `INSERT OR IGNORE INTO rent_payments (id, lease_id, tenant_user_id, landlord_id, billing_month, payment_type, amount_inr, due_date, paid_at, payment_method, receipt_no, status, reminder_sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertPayment.run('pay-blr-nov', 'lease-blr-0194', 'usr-tenant-rohan', 'usr-landlord-vikram', 'Nov 2026', 'monthly_rent', 30000, '2026-11-05', '2026-11-05T08:15:00Z', 'UPI AutoPay', 'RCPT-ROS-2611-0194', 'paid', '2026-11-02T09:00:00Z');
    insertPayment.run('pay-blr-dec', 'lease-blr-0194', 'usr-tenant-rohan', 'usr-landlord-vikram', 'Dec 2026', 'monthly_rent', 30000, '2026-12-05', '2026-12-05T08:12:00Z', 'UPI AutoPay', 'RCPT-ROS-2612-0194', 'paid', '2026-12-02T09:00:00Z');
    insertPayment.run('pay-blr-jan', 'lease-blr-0194', 'usr-tenant-rohan', 'usr-landlord-vikram', 'Jan 2027', 'monthly_rent', 30000, '2027-01-05', null, 'UPI AutoPay', 'RCPT-ROS-2701-PENDING', 'due', '2026-12-20T09:00:00Z');
    insertPayment.run('pay-mum-dec', 'lease-mum-0412', 'usr-tenant-ananya', 'usr-landlord-vikram', 'Dec 2026', 'monthly_rent', 60000, '2026-12-05', '2026-12-05T09:00:00Z', 'UPI AutoPay', 'RCPT-ROS-2612-0412', 'paid', '2026-12-02T09:00:00Z');
    insertPayment.run('pay-mum-jan', 'lease-mum-0412', 'usr-tenant-ananya', 'usr-landlord-vikram', 'Jan 2027', 'monthly_rent', 60000, '2027-01-05', null, 'UPI AutoPay', 'RCPT-ROS-2701-0412P', 'overdue', '2026-12-19T10:00:00Z');

    // Deposit Settlement Tracker
    const insertSettlement = db.prepare(
      `INSERT OR IGNORE INTO deposit_settlements (id, lease_id, deposit_mode, total_protected_inr, claimed_deductions_inr, approved_deductions_inr, refundable_inr, dispute_status, breakdown_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertSettlement.run(
      'stl-blr-01',
      'lease-blr-0194',
      'Zero Deposit NBFC Guarantee',
      180000,
      8500,
      0,
      180000,
      'tenant_review',
      JSON.stringify([
        { item: 'Repainting & Deep Clean (CLM-408)', claimedInr: 8500, status: 'Awaiting 5-day tenant counter-evidence' },
      ])
    );
    insertSettlement.run(
      'stl-mum-01',
      'lease-mum-0412',
      'Reduced Deposit + Partner Surety',
      300000,
      0,
      0,
      60000,
      'none',
      JSON.stringify([])
    );

    // Roommate Split Expenses
    const insertSplit = db.prepare(
      `INSERT OR IGNORE INTO roommate_splits (id, lease_id, created_by_user_id, title, category, total_amount_inr, split_count, share_per_person_inr, roommate_names_json, settled_count, due_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertSplit.run('spl-1', 'lease-blr-0194', 'usr-tenant-rohan', 'December Base Rent Split', 'rent', 30000, 2, 15000, JSON.stringify(['Rohan Kulkarni', 'Siddharth Menon']), 2, '2026-12-05');
    insertSplit.run('spl-2', 'lease-blr-0194', 'usr-tenant-rohan', 'BESCOM Power & ACT Fibernet', 'utilities', 3840, 2, 1920, JSON.stringify(['Rohan Kulkarni', 'Siddharth Menon']), 1, '2026-12-28');

    // Maintenance Requests
    const insertMaint = db.prepare(
      `INSERT OR IGNORE INTO maintenance_tickets (id, lease_id, property_id, unit_id, reported_by_user_id, category, priority, title, description, estimated_cost_inr, status, assigned_vendor)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertMaint.run('MNT-204', 'lease-blr-0194', 'prop-blr-indiranagar', 'unit-blr-302', 'usr-tenant-rohan', 'plumbing', 'urgent', 'Master bathroom sink P-trap slow leak', 'Slow dripping beneath washbasin cabinet during morning use.', 1200, 'approved', 'UrbanFix Bengaluru Plumbing');
    insertMaint.run('MNT-205', 'lease-mum-0412', 'prop-mum-lower-parel', 'unit-mum-1804', 'usr-tenant-ananya', 'electrical', 'medium', 'Modular kitchen chimney switchboard flicker', 'Tactile fan speed button intermittently resets.', 1850, 'open', null);

    // Property Digital Passport: Inspections, Inventory, Expenses
    const insertInspection = db.prepare(
      `INSERT OR IGNORE INTO property_inspections (id, property_id, lease_id, inspector_user_id, inspection_type, overall_condition, photo_count, video_count, summary, findings_json, signed_off_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertInspection.run(
      'ins-blr-01',
      'prop-blr-indiranagar',
      'lease-blr-0194',
      'usr-landlord-vikram',
      'move_in',
      'Excellent (24 photos + 2 walkthrough clips)',
      24,
      2,
      'Move-in baseline signed jointly on 15 Dec 2025. Walls Ivory paint clean, Elica chimney & Daikin ACs verified.',
      JSON.stringify(['Living Room: Clean', 'Modular Kitchen: Tested', '2 Bedrooms & Bath: Verified']),
      '2025-12-15T11:30:00Z'
    );
    insertInspection.run(
      'ins-blr-02',
      'prop-blr-indiranagar',
      'lease-blr-0194',
      'usr-broker-kabir',
      'periodic',
      'Good (Routine 6-month check)',
      10,
      1,
      'Semi-annual preventive plumbing & balcony seal inspection by Kabir Sharma (Property Manager).',
      JSON.stringify(['Balcony sliding track lubricated', 'Noted minor sink P-trap moisture']),
      '2026-06-18T14:00:00Z'
    );

    const insertInv = db.prepare(
      `INSERT OR IGNORE INTO property_inventory (id, property_id, unit_id, item_name, category, quantity, condition, serial_or_notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertInv.run('inv-1', 'prop-blr-indiranagar', 'unit-blr-302', 'Daikin 1.5T Inverter Split AC', 'Appliance', 2, 'Working', '2 original remotes handed over');
    insertInv.run('inv-2', 'prop-blr-indiranagar', 'unit-blr-302', 'Elica 60cm Auto-Clean Chimney', 'Kitchen', 1, 'Working', 'Filter serviced Dec 2025');
    insertInv.run('inv-3', 'prop-blr-indiranagar', 'unit-blr-302', 'Racold 25L Storage Water Heater', 'Bathroom', 2, 'Working', '5-yr warranty card in Property Passport');

    const insertExpense = db.prepare(
      `INSERT OR IGNORE INTO property_expenses (id, property_id, recorded_by_user_id, category, description, amount_inr, incurred_on)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertExpense.run('exp-1', 'prop-blr-indiranagar', 'usr-landlord-vikram', 'society_dues', 'HAL 2nd Stage RWA Monthly Maintenance', 3200, '2026-12-01');
    insertExpense.run('exp-2', 'prop-blr-indiranagar', 'usr-broker-kabir', 'maintenance', 'Annual AC jet service (2 units)', 1400, '2026-11-18');
    insertExpense.run('exp-3', 'prop-mum-lower-parel', 'usr-landlord-vikram', 'tax', 'BMC Half-Yearly Property Assessment', 6800, '2026-11-10');

    // Home Services Marketplace Bookings
    db.prepare(
      `INSERT OR IGNORE INTO service_bookings (id, user_id, property_id, lease_id, service_slug, service_name, provider_name, scheduled_date, base_price_inr, commission_inr, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'srv-bk-101',
      'usr-tenant-rohan',
      'prop-blr-indiranagar',
      'lease-blr-0194',
      'deep-cleaning',
      'Full 2BHK Deep Cleaning',
      'UrbanCare Pro Bengaluru',
      '2026-12-27',
      3499,
      525,
      'confirmed',
      'Kitchen degreasing + bathroom descaling included'
    );

    // Support Tickets & Fraud Alerts (Admin Console)
    db.prepare(
      `INSERT OR IGNORE INTO support_tickets (id, user_id, lease_id, category, subject, message, priority, status, admin_response)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'TKT-901',
      'usr-tenant-rohan',
      'lease-blr-0194',
      'deposit_claim',
      'Need clarification on 5-day counter-evidence upload for CLM-408',
      'Can I upload timestamped move-in comparison video for the living room wall section?',
      'high',
      'in_progress',
      'Assigned to Meera Nair (Dispute Desk): Yes, video frames can be attached directly under Inspection Evidence.'
    );

    db.prepare(
      `INSERT OR IGNORE INTO fraud_alerts (id, target_user_id, entity_type, entity_id, severity, rule_code, summary, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      'FRD-301',
      'usr-tenant-ananya',
      'rent_payment',
      'pay-mum-jan',
      'medium',
      'NACH_RETRY_WATCH',
      'AutoPay bank window retry queued for Flat 1804 Jan billing cycle — auto reminder triggered.',
      'open'
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function seedStarterWorkspaceForUser(
  db: DatabaseSync,
  userId: string,
  displayName: string
): void {
  const userExists = db.prepare(`SELECT id FROM users WHERE id = ?`).get(userId);
  if (!userExists) return;

  const existingLease = db
    .prepare(
      `SELECT 1 as ok FROM parties_on_lease WHERE user_id = ?
       UNION
       SELECT 1 as ok FROM properties WHERE landlord_id = ?
       LIMIT 1`
    )
    .get(userId, userId);
  if (existingLease) return;

  const seedLandlord = db
    .prepare(`SELECT id FROM users WHERE id = 'usr-landlord-vikram'`)
    .get() as { id: string } | undefined;
  const seedTenant = db
    .prepare(`SELECT id FROM users WHERE id = 'usr-tenant-rohan'`)
    .get() as { id: string } | undefined;
  const seedTenant2 = db
    .prepare(`SELECT id FROM users WHERE id = 'usr-tenant-ananya'`)
    .get() as { id: string } | undefined;

  const suffix = crypto.randomUUID().slice(0, 8);
  const certSuffix = suffix.slice(0, 4).toUpperCase();
  const safeName = displayName.trim() || 'Zero Deposit Member';
  const partnerLandlordId = seedLandlord?.id || userId;

  db.exec('BEGIN IMMEDIATE');
  try {
    // 1. Portable Rental Passport & Vault Docs for Tenant onboarding
    db.prepare(
      `INSERT OR IGNORE INTO rental_passports (id, user_id, employment_type, employer_name, monthly_income_inr, pan_verified, aadhaar_verified, income_verified, rental_history_summary, previous_landlord_rating, share_code, shared_with_user_ids_json)
       VALUES (?, ?, 'Salaried Full-Time', 'Verified Technology Partner', 105000, 1, 1, 1, '18 months timely UPI AutoPay rent · Zero disputes', 4.9, ?, ?)`
    ).run(
      `psp-${suffix}`,
      userId,
      `ZD-PSP-${certSuffix}${crypto.randomInt(10, 99)}`,
      JSON.stringify(seedLandlord ? [seedLandlord.id] : [])
    );

    db.prepare(
      `INSERT OR IGNORE INTO tenant_vault_documents (id, user_id, category, title, issuer, status, checksum_sha256)
       VALUES (?, ?, 'identity', 'Aadhaar & PAN eKYC Bundle', 'UIDAI / DigiLocker', 'verified', ?)`
    ).run(
      `vlt-id-${suffix}`,
      userId,
      crypto.createHash('sha256').update(`id:${userId}:${suffix}`).digest('hex').slice(0, 20)
    );
    db.prepare(
      `INSERT OR IGNORE INTO tenant_vault_documents (id, user_id, category, title, issuer, status, checksum_sha256)
       VALUES (?, ?, 'income', '6-Month Bank Cashflow Verification', 'Account Aggregator (Finvu)', 'verified', ?)`
    ).run(
      `vlt-inc-${suffix}`,
      userId,
      crypto.createHash('sha256').update(`inc:${userId}:${suffix}`).digest('hex').slice(0, 20)
    );

    // 2. Active Starter Tenant Residence & Lease (so Rent & Splits, Settlements, Care & Consents work immediately)
    if (seedLandlord && seedLandlord.id !== userId) {
      const tenantPropId = `prop-ten-${suffix}`;
      const tenantUnitId = `unit-ten-${suffix}`;
      const tenantLeaseId = `lease-ten-${suffix}`;

      db.prepare(
        `INSERT INTO properties (id, landlord_id, broker_id, manager_user_id, title, address_line, locality, city, pincode, e_stamp_state, listing_type, is_listed, deposit_option, furnishing, amenities_json, image_url)
         VALUES (?, ?, NULL, NULL, ?, ?, 'Koramangala', 'Bengaluru', '560034', 'Karnataka e-Stamp', 'apartment', 0, 'zero_deposit', 'Semi-Furnished', ?, '/src/assets/images/testimonial_bengaluru_1796455458825.jpg')`
      ).run(
        tenantPropId,
        partnerLandlordId,
        'Koramangala 4th Block Residence',
        '18, 80 Feet Road, Koramangala 4th Block',
        JSON.stringify(['Covered Parking', 'Power Backup', 'Modular Kitchen'])
      );

      db.prepare(
        `INSERT INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, standard_deposit_inr, available_from, area_sqft, status)
         VALUES (?, ?, 'Apt 204', '2BHK', 32000, 6, 192000, 1320, 192000, 'Occupied', 1180, 'occupied')`
      ).run(tenantUnitId, tenantPropId);

      db.prepare(
        `INSERT INTO leases (id, unit_id, property_id, landlord_id, broker_id, certificate_no, monthly_rent_inr, guarantee_limit_inr, monthly_fee_inr, term_months, start_date, end_date, status)
         VALUES (?, ?, ?, ?, NULL, ?, 32000, 192000, 1320, 11, '2026-06-01', '2027-04-30', 'active')`
      ).run(tenantLeaseId, tenantUnitId, tenantPropId, partnerLandlordId, `ZD-BLR-${certSuffix}`);

      db.prepare(
        `INSERT INTO parties_on_lease (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
         VALUES (?, ?, ?, 'tenant', 1, datetime('now'))`
      ).run(`pol-t-${suffix}`, tenantLeaseId, userId);

      db.prepare(
        `INSERT INTO parties_on_lease (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
         VALUES (?, ?, ?, 'landlord', 1, datetime('now'))`
      ).run(`pol-l-${suffix}`, tenantLeaseId, partnerLandlordId);

      db.prepare(
        `INSERT INTO documents (id, lease_id, owner_user_id, doc_type, title, storage_ref, checksum_sha256, status)
         VALUES (?, ?, ?, 'nbfc_guarantee_bond', ?, ?, ?, 'active')`
      ).run(
        `doc-ten-${suffix}`,
        tenantLeaseId,
        userId,
        `NBFC Guarantee Certificate #ZD-BLR-${certSuffix}`,
        `vault://leases/${tenantLeaseId}/certificate.pdf`,
        crypto.createHash('sha256').update(tenantLeaseId).digest('hex').slice(0, 32)
      );

      db.prepare(
        `INSERT INTO consents (id, user_id, lease_id, purpose_code, purpose, dpdp_version, granted)
         VALUES (?, ?, ?, 'lease_guarantee_underwriting', 'DigiLocker eKYC, Account Aggregator & NBFC Guarantee Underwriting', 'DPDP-2023-v1', 1)`
      ).run(`cns-ten-${suffix}`, userId, tenantLeaseId);

      db.prepare(
        `INSERT INTO finance_applications (id, user_id, lease_id, property_id, application_type, partner_name, partner_verified, requested_deposit_inr, financed_amount_inr, monthly_fee_or_emi_inr, tenure_months, status, terms_summary)
         VALUES (?, ?, ?, ?, 'zero_deposit_guarantee', 'KredSafe NBFC Partners Ltd (RBI Reg)', 1, 192000, 192000, 1320, 11, 'active', 'Zero-Deposit Guarantee active (0.69%/mo fee). Partner NBFC covers up to Rs. 1,92,000.')`
      ).run(`fin-ten-${suffix}`, userId, tenantLeaseId, tenantPropId);

      db.prepare(
        `INSERT INTO rent_payments (id, lease_id, tenant_user_id, landlord_id, billing_month, payment_type, amount_inr, due_date, paid_at, payment_method, receipt_no, status)
         VALUES (?, ?, ?, ?, 'Dec 2026', 'monthly_rent', 32000, '2026-12-05', '2026-12-05T08:30:00Z', 'UPI AutoPay', ?, 'paid')`
      ).run(`pay-dec-${suffix}`, tenantLeaseId, userId, partnerLandlordId, `RCPT-ZD-${certSuffix}-DEC`);

      db.prepare(
        `INSERT INTO rent_payments (id, lease_id, tenant_user_id, landlord_id, billing_month, payment_type, amount_inr, due_date, paid_at, payment_method, receipt_no, status)
         VALUES (?, ?, ?, ?, 'Jan 2027', 'monthly_rent', 32000, '2027-01-05', NULL, 'UPI AutoPay', ?, 'due')`
      ).run(`pay-jan-${suffix}`, tenantLeaseId, userId, partnerLandlordId, `RCPT-ZD-${certSuffix}-JAN`);

      db.prepare(
        `INSERT INTO deposit_settlements (id, lease_id, deposit_mode, total_protected_inr, claimed_deductions_inr, approved_deductions_inr, refundable_inr, dispute_status, breakdown_json)
         VALUES (?, ?, 'Zero Deposit NBFC Guarantee', 192000, 0, 0, 192000, 'none', ?)`
      ).run(
        `stl-ten-${suffix}`,
        tenantLeaseId,
        JSON.stringify([{ item: 'Move-In Baseline Verified (18 photos)', claimedInr: 0, status: 'No open claims' }])
      );

      db.prepare(
        `INSERT INTO roommate_splits (id, lease_id, created_by_user_id, title, category, total_amount_inr, split_count, share_per_person_inr, roommate_names_json, settled_count, due_date)
         VALUES (?, ?, ?, 'BESCOM Electricity & ACT Fiber Split', 'utilities', 3400, 2, 1700, ?, 1, '2027-01-10')`
      ).run(`spl-ten-${suffix}`, tenantLeaseId, userId, JSON.stringify([safeName, 'Co-Resident']));

      db.prepare(
        `INSERT INTO maintenance_tickets (id, lease_id, property_id, unit_id, reported_by_user_id, category, priority, title, description, estimated_cost_inr, status, assigned_vendor)
         VALUES (?, ?, ?, ?, ?, 'plumbing', 'medium', 'Kitchen RO filter cartridge service', 'Scheduled preventive RO membrane service before Jan billing.', 950, 'scheduled', 'AquaCare Bengaluru')`
      ).run(`MNT-${certSuffix}`, tenantLeaseId, tenantPropId, tenantUnitId, userId);
    }

    // 3. Starter Owner / Property Manager / Broker Portfolio (for seamless multi-role evaluation)
    const ownPropId = `prop-own-${suffix}`;
    const ownUnitOccId = `unit-occ-${suffix}`;
    const ownUnitVacId = `unit-vac-${suffix}`;
    const ownLeaseId = `lease-own-${suffix}`;

    db.prepare(
      `INSERT INTO properties (id, landlord_id, broker_id, manager_user_id, title, address_line, locality, city, pincode, e_stamp_state, listing_type, is_listed, deposit_option, furnishing, amenities_json, image_url)
       VALUES (?, ?, ?, ?, ?, ?, 'HSR Layout', 'Bengaluru', '560102', 'Karnataka e-Stamp', 'apartment', 0, 'zero_deposit', 'Fully Furnished', ?, '/src/assets/images/prop_whitefield_villa_1797863277764.jpg')`
    ).run(
      ownPropId,
      userId,
      userId,
      userId,
      `${safeName.split(' ')[0]}'s HSR Layout 2BHK Portfolio`,
      '27, 19th Main Road, HSR Sector 1',
      JSON.stringify(['Covered Parking', 'Power Backup', 'Clubhouse', '24x7 Security'])
    );

    db.prepare(
      `INSERT INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, standard_deposit_inr, available_from, area_sqft, status)
       VALUES (?, ?, 'Unit 301', '2BHK', 38000, 6, 228000, 1570, 228000, 'Occupied', 1220, 'occupied')`
    ).run(ownUnitOccId, ownPropId);

    db.prepare(
      `INSERT INTO units (id, property_id, unit_label, bhk_type, monthly_rent_inr, coverage_months, guarantee_limit_inr, monthly_fee_inr, standard_deposit_inr, available_from, area_sqft, status)
       VALUES (?, ?, 'Unit 302', '2BHK', 39500, 6, 237000, 1635, 237000, 'Immediate', 1240, 'vacant')`
    ).run(ownUnitVacId, ownPropId);

    if (seedTenant2) {
      db.prepare(
        `INSERT INTO leases (id, unit_id, property_id, landlord_id, broker_id, certificate_no, monthly_rent_inr, guarantee_limit_inr, monthly_fee_inr, term_months, start_date, end_date, status)
         VALUES (?, ?, ?, ?, ?, ?, 38000, 228000, 1570, 11, '2026-03-01', '2027-01-31', 'active')`
      ).run(ownLeaseId, ownUnitOccId, ownPropId, userId, userId, `ZD-OWN-${certSuffix}`);

      db.prepare(
        `INSERT INTO parties_on_lease (id, lease_id, user_id, party_role, kyc_verified, e_signed_at)
         VALUES (?, ?, ?, 'tenant', 1, datetime('now'))`
      ).run(`pol-own-${suffix}`, ownLeaseId, seedTenant2.id);

      db.prepare(
        `INSERT INTO rent_payments (id, lease_id, tenant_user_id, landlord_id, billing_month, payment_type, amount_inr, due_date, paid_at, payment_method, receipt_no, status)
         VALUES (?, ?, ?, ?, 'Dec 2026', 'monthly_rent', 38000, '2026-12-05', '2026-12-05T09:15:00Z', 'UPI AutoPay', ?, 'paid')`
      ).run(`pay-own-${suffix}`, ownLeaseId, seedTenant2.id, userId, `RCPT-OWN-${certSuffix}`);
    }

    if (seedTenant) {
      db.prepare(
        `INSERT INTO rental_applications (id, unit_id, property_id, tenant_user_id, landlord_id, deposit_option, preferred_move_in, message, share_passport_consent, status)
         VALUES (?, ?, ?, ?, ?, 'zero_deposit', '2027-01-15', 'Applying with verified Zero Deposit Rental Passport and 782 CIBIL.', 1, 'submitted')`
      ).run(`app-own-${suffix}`, ownUnitVacId, ownPropId, seedTenant.id, userId);
    }

    db.prepare(
      `INSERT INTO property_inspections (id, property_id, lease_id, inspector_user_id, inspection_type, overall_condition, photo_count, video_count, summary, findings_json)
       VALUES (?, ?, ?, ?, 'periodic', 'Excellent (18 photos + 1 walkthrough)', 18, 1, 'Semi-annual Digital Passport check completed across kitchen, bathrooms, and appliances.', ?)`
    ).run(
      `ins-own-${suffix}`,
      ownPropId,
      seedTenant2 ? ownLeaseId : null,
      userId,
      JSON.stringify(['All electrical breakers & geysers working', 'Zero dampness observed on exterior walls'])
    );

    db.prepare(
      `INSERT INTO property_inventory (id, property_id, unit_id, item_name, category, quantity, condition, serial_or_notes)
       VALUES (?, ?, ?, 'LG 1.5T Dual Inverter Split AC', 'Appliance', 2, 'Working', 'Serviced prior to handover')`
    ).run(`inv-own-${suffix}`, ownPropId, ownUnitOccId);

    db.prepare(
      `INSERT INTO property_expenses (id, property_id, recorded_by_user_id, category, description, amount_inr, incurred_on)
       VALUES (?, ?, ?, 'society_dues', 'HSR Residents Association Monthly Dues', 2800, '2026-12-01')`
    ).run(`exp-own-${suffix}`, ownPropId, userId);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
