import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { mintSupabaseJwt, verifySupabaseJwt } from '../server/auth/jwtBridge.ts';
import { createApiRouter } from '../server/app.ts';
import { createDatabase, resolveDefaultDbPath } from '../server/db/database.ts';

async function startTestServer() {
  const db = createDatabase(':memory:');
  const app = express();
  app.use('/api', createApiRouter(db));

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Invalid test server address');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    db,
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

async function jsonFetch(
  baseUrl: string,
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('Phase 2: Indian DLT OTP check, OTP challenge/verify, email sign-in, and persona JWT auth', async () => {
  const ctx = await startTestServer();
  try {
    // 1. Verify DLT compliance audit for +91 Indian mobile number
    const dltRes = await jsonFetch(ctx.baseUrl, '/api/auth/otp/check-dlt', {
      method: 'POST',
      body: { phone: '9845099887' },
    });
    assert.equal(dltRes.status, 200);
    assert.equal(dltRes.data.phoneE164, '+919845099887');
    assert.equal(dltRes.data.standardSmsReport.compliant, false);
    assert.match(dltRes.data.standardSmsReport.reason, /TRAI DLT/i);

    // 2. Send OTP and verify invalid code fails then valid code succeeds
    const sendRes = await jsonFetch(ctx.baseUrl, '/api/auth/otp/send', {
      method: 'POST',
      body: { phone: '+919845099887' },
    });
    assert.equal(sendRes.status, 200);
    assert.ok(sendRes.data.challengeId);
    assert.match(String(sendRes.data.previewOtp), /^\d{6}$/);

    const badVerify = await jsonFetch(ctx.baseUrl, '/api/auth/otp/verify', {
      method: 'POST',
      body: {
        challengeId: sendRes.data.challengeId,
        phone: '+919845099887',
        code: '000000',
      },
    });
    assert.equal(badVerify.status, 401);

    const goodVerify = await jsonFetch(ctx.baseUrl, '/api/auth/otp/verify', {
      method: 'POST',
      body: {
        challengeId: sendRes.data.challengeId,
        phone: '+919845099887',
        code: sendRes.data.previewOtp,
        role: 'tenant',
        fullName: 'Priya Menon',
      },
    });
    assert.equal(goodVerify.status, 200);
    assert.ok(goodVerify.data.token);
    const claims = verifySupabaseJwt(goodVerify.data.token);
    assert.ok(claims);
    assert.equal(claims.role, 'authenticated');
    assert.equal(claims.aud, 'authenticated');
    assert.equal(claims.app_role, 'tenant');

    // 3. Google Sign-In flow
    const googleRes = await jsonFetch(ctx.baseUrl, '/api/auth/google', {
      method: 'POST',
      body: { email: 'vikram@example.in' },
    });
    assert.equal(googleRes.status, 200);
    assert.equal(googleRes.data.activeRole, 'landlord');
  } finally {
    await ctx.close();
  }
});

test('Phase 2 EXIT: Cross-tenant, cross-landlord, broker, and ops RLS isolation', async () => {
  const ctx = await startTestServer();
  try {
    const rohan = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-tenant-rohan' },
    });
    const ananya = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-tenant-ananya' },
    });
    const vikram = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-landlord-vikram' },
    });
    const kabir = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-broker-kabir' },
    });
    const ops = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-ops-meera' },
    });

    // Unauthenticated & tampered JWT blocked
    const noAuth = await jsonFetch(ctx.baseUrl, '/api/leases');
    assert.equal(noAuth.status, 401);
    const tampered = await jsonFetch(ctx.baseUrl, '/api/leases', {
      token: `${rohan.data.token}tampered`,
    });
    assert.equal(tampered.status, 401);

    // Tenant 1 (Rohan) can read his own lease, CANNOT read Tenant 2 (Ananya)'s lease
    const rohanOwn = await jsonFetch(ctx.baseUrl, '/api/leases/lease-blr-0194', {
      token: rohan.data.token,
    });
    assert.equal(rohanOwn.status, 200);

    const rohanCrossTenant = await jsonFetch(ctx.baseUrl, '/api/leases/lease-mum-0412', {
      token: rohan.data.token,
    });
    assert.equal(rohanCrossTenant.status, 403);
    assert.equal(rohanCrossTenant.data.code, 'RLS_FORBIDDEN');

    // Tenant 2 (Ananya) CANNOT read Tenant 1 (Rohan)'s lease or upload documents to it
    const ananyaCrossTenant = await jsonFetch(ctx.baseUrl, '/api/leases/lease-blr-0194', {
      token: ananya.data.token,
    });
    assert.equal(ananyaCrossTenant.status, 403);

    const ananyaDocAttack = await jsonFetch(ctx.baseUrl, '/api/leases/lease-blr-0194/documents', {
      method: 'POST',
      token: ananya.data.token,
      body: { docType: 'id', title: 'Forged Doc' },
    });
    assert.equal(ananyaDocAttack.status, 403);

    // Consents strictly scoped to self
    const rohanConsents = await jsonFetch(ctx.baseUrl, '/api/consents', {
      token: rohan.data.token,
    });
    assert.equal(rohanConsents.status, 200);
    assert.equal(rohanConsents.data.consents.length, 1);
    assert.equal(rohanConsents.data.consents[0].user_id, 'usr-tenant-rohan');

    // Tenant CANNOT create properties or read outbox_events
    const tenantCreateProp = await jsonFetch(ctx.baseUrl, '/api/properties', {
      method: 'POST',
      token: rohan.data.token,
      body: {
        title: 'Unauthorized Flat',
        addressLine: '1 Road',
        locality: 'HSR',
        city: 'Bengaluru',
        pincode: '560102',
        unitLabel: '101',
        bhkType: '2BHK',
        monthlyRentInr: 25000,
        coverageMonths: 6,
      },
    });
    assert.equal(tenantCreateProp.status, 403);

    const tenantOutbox = await jsonFetch(ctx.baseUrl, '/api/outbox-events', {
      token: rohan.data.token,
    });
    assert.equal(tenantOutbox.status, 403);

    // Landlord 1 (Vikram) CANNOT read or invite on Landlord 2 (Arjun)'s property
    const vikramCrossProp = await jsonFetch(ctx.baseUrl, '/api/properties/prop-blr-whitefield', {
      token: vikram.data.token,
    });
    assert.equal(vikramCrossProp.status, 403);

    const vikramCrossInvite = await jsonFetch(ctx.baseUrl, '/api/leases/invite', {
      method: 'POST',
      token: vikram.data.token,
      body: { propertyId: 'prop-blr-whitefield', unitId: 'unit-wht-901' },
    });
    assert.equal(vikramCrossInvite.status, 403);

    // Broker (Kabir) only sees assigned Indiranagar lease, NOT Lower Parel
    const kabirLeases = await jsonFetch(ctx.baseUrl, '/api/leases', {
      token: kabir.data.token,
    });
    assert.equal(kabirLeases.status, 200);
    assert.equal(kabirLeases.data.leases.length, 1);
    assert.equal(kabirLeases.data.leases[0].id, 'lease-blr-0194');

    // Ops can inspect outbox_events
    const opsOutbox = await jsonFetch(ctx.baseUrl, '/api/outbox-events', {
      token: ops.data.token,
    });
    assert.equal(opsOutbox.status, 200);
    assert.ok(opsOutbox.data.outboxEvents.length >= 1);
  } finally {
    await ctx.close();
  }
});

test('Phase 2 EXIT: Landlord add property + invite link -> Tenant OTP signup + accept invite + audit_log on every mutation', async () => {
  const ctx = await startTestServer();
  try {
    const landlord = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-landlord-vikram' },
    });
    const ops = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-ops-meera' },
    });

    const initialAudit = await jsonFetch(ctx.baseUrl, '/api/audit-logs', {
      token: ops.data.token,
    });
    const startAuditCount = initialAudit.data.auditLogs.length;

    // 1. Landlord adds a new property & unit
    const propRes = await jsonFetch(ctx.baseUrl, '/api/properties', {
      method: 'POST',
      token: landlord.data.token,
      body: {
        title: 'Koramangala 4th Block · 2BHK',
        addressLine: '14, 80 Feet Road',
        locality: 'Koramangala',
        city: 'Bengaluru',
        pincode: '560034',
        unitLabel: 'Apt 204',
        bhkType: '2BHK',
        monthlyRentInr: 40000,
        coverageMonths: 6,
      },
    });
    assert.equal(propRes.status, 201);
    const createdProp = propRes.data.property;
    assert.equal(createdProp.units.length, 1);
    const createdUnit = createdProp.units[0];

    // 2. Landlord generates tenant invite link
    const inviteRes = await jsonFetch(ctx.baseUrl, '/api/leases/invite', {
      method: 'POST',
      token: landlord.data.token,
      body: {
        propertyId: createdProp.id,
        unitId: createdUnit.id,
        termMonths: 11,
      },
    });
    assert.equal(inviteRes.status, 201);
    assert.ok(inviteRes.data.inviteToken);

    // 3. New tenant signs up with +91 Phone OTP
    const sendOtp = await jsonFetch(ctx.baseUrl, '/api/auth/otp/send', {
      method: 'POST',
      body: { phone: '+919988776655' },
    });
    const verifyOtp = await jsonFetch(ctx.baseUrl, '/api/auth/otp/verify', {
      method: 'POST',
      body: {
        challengeId: sendOtp.data.challengeId,
        phone: '+919988776655',
        code: sendOtp.data.previewOtp,
        role: 'tenant',
        fullName: 'Siddharth Nair',
      },
    });
    assert.equal(verifyOtp.status, 200);
    const newTenantToken = verifyOtp.data.token;

    // 4. Tenant previews and accepts invite with DPDP consent
    const previewRes = await jsonFetch(
      ctx.baseUrl,
      `/api/invites/${encodeURIComponent(inviteRes.data.inviteToken)}`
    );
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.data.invite.property_title, 'Koramangala 4th Block · 2BHK');

    const acceptRes = await jsonFetch(
      ctx.baseUrl,
      `/api/invites/${encodeURIComponent(inviteRes.data.inviteToken)}/accept`,
      {
        method: 'POST',
        token: newTenantToken,
        body: { dpdpConsentGranted: true },
      }
    );
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.data.lease.status, 'active');

    // 5. Verify old tenant Rohan CANNOT access Siddharth's newly accepted lease
    const rohan = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-tenant-rohan' },
    });
    const crossCheck = await jsonFetch(
      ctx.baseUrl,
      `/api/leases/${encodeURIComponent(acceptRes.data.lease.id)}`,
      { token: rohan.data.token }
    );
    assert.equal(crossCheck.status, 403);

    // 6. Landlord files a claim on the active lease
    const claimRes = await jsonFetch(
      ctx.baseUrl,
      `/api/leases/${encodeURIComponent(acceptRes.data.lease.id)}/claims`,
      {
        method: 'POST',
        token: landlord.data.token,
        body: {
          category: 'Physical damage beyond wear & tear',
          amountInr: 4500,
          notes: 'Living room repainting touch-up per exit photos',
        },
      }
    );
    assert.equal(claimRes.status, 201);

    // 7. Verify audit_log captured every mutation (Property INSERT + Unit INSERT + Lease INSERT + User INSERT + Invite ACCEPT + Claim INSERT)
    const finalAudit = await jsonFetch(ctx.baseUrl, '/api/audit-logs', {
      token: ops.data.token,
    });
    assert.ok(finalAudit.data.auditLogs.length >= startAuditCount + 6);

    const actions = new Set(finalAudit.data.auditLogs.map((r: { action: string }) => r.action));
    assert.ok(actions.has('INSERT'));
    assert.ok(actions.has('INVITE_ACCEPT'));

    const finalOutbox = await jsonFetch(ctx.baseUrl, '/api/outbox-events', {
      token: ops.data.token,
    });
    const eventTypes = new Set(finalOutbox.data.outboxEvents.map((e: { event_type: string }) => e.event_type));
    assert.ok(eventTypes.has('PropertyCreated'));
    assert.ok(eventTypes.has('UnitCreated'));
    assert.ok(eventTypes.has('LeaseInviteCreated'));
    assert.ok(eventTypes.has('TenantInviteAccepted'));
    assert.ok(eventTypes.has('MoveOutClaimFiled'));
  } finally {
    await ctx.close();
  }
});

test('Phase 2: Persona sign-in validates lookup & role-switching enforces assigned RBAC roles', async () => {
  const ctx = await startTestServer();
  try {
    const missingId = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: {},
    });
    assert.equal(missingId.status, 400);

    const unknownUser = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-does-not-exist' },
    });
    assert.equal(unknownUser.status, 404);

    const kabir = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-broker-kabir' },
    });
    assert.equal(kabir.status, 200);
    assert.ok(kabir.data.token);

    // Kabir cannot escalate to ops
    const forbiddenSwitch = await jsonFetch(ctx.baseUrl, '/api/auth/switch-role', {
      method: 'POST',
      token: kabir.data.token,
      body: { role: 'ops' },
    });
    assert.equal(forbiddenSwitch.status, 403);
    assert.equal(forbiddenSwitch.data.code, 'RLS_FORBIDDEN');

    // Kabir CAN switch to assigned property_manager role
    const pmSwitch = await jsonFetch(ctx.baseUrl, '/api/auth/switch-role', {
      method: 'POST',
      token: kabir.data.token,
      body: { role: 'property_manager' },
    });
    assert.equal(pmSwitch.status, 200);
    assert.equal(pmSwitch.data.activeRole, 'property_manager');
  } finally {
    await ctx.close();
  }
});

test('Vercel & Waitlist: POST /api/waitlist persists leads + /tmp SQLite resolution + JSON 404 + deterministic JWT signing', async () => {
  const ctx = await startTestServer();
  const prevVercel = process.env.VERCEL;
  const prevJwtSecret = process.env.SUPABASE_JWT_SECRET;

  try {
    // 1. Waitlist validation & persistence
    const badLead = await jsonFetch(ctx.baseUrl, '/api/waitlist', {
      method: 'POST',
      body: { email: 'not-an-email', city: 'Bengaluru', role: 'Tenant', mode: 'waitlist' },
    });
    assert.equal(badLead.status, 400);

    const goodLead = await jsonFetch(ctx.baseUrl, '/api/waitlist', {
      method: 'POST',
      body: { email: 'newuser@example.in', city: 'Mumbai', role: 'Landlord', mode: 'partner' },
    });
    assert.equal(goodLead.status, 201);
    assert.equal(goodLead.data.ok, true);
    assert.equal(goodLead.data.lead.email, 'newuser@example.in');
    assert.equal(goodLead.data.lead.mode, 'partner');

    const stored = ctx.db
      .prepare(`SELECT email, city, role, mode FROM waitlist_leads WHERE id = ?`)
      .get(goodLead.data.lead.id) as { email: string; city: string; role: string; mode: string } | undefined;
    assert.ok(stored);
    assert.equal(stored.email, 'newuser@example.in');

    // 2. Unknown /api route returns JSON 404
    const notFound = await jsonFetch(ctx.baseUrl, '/api/does-not-exist');
    assert.equal(notFound.status, 404);
    assert.equal(notFound.data.code, 'NOT_FOUND');

    // 3. Vercel /tmp SQLite path resolution
    process.env.VERCEL = '1';
    assert.equal(resolveDefaultDbPath(), '/tmp/zerodeposit.sqlite');

    // 4. Deterministic JWT signing using SUPABASE_JWT_SECRET
    process.env.SUPABASE_JWT_SECRET = 'consistent_vercel_lambda_signing_secret_2026';
    const token = mintSupabaseJwt({
      subjectId: 'usr-tenant-rohan',
      appUserId: 'usr-tenant-rohan',
      appRole: 'tenant',
      appRoles: ['tenant'],
      authProvider: 'phone_otp',
    });
    const verified = verifySupabaseJwt(token);
    assert.ok(verified);
    assert.equal(verified.app_user_id, 'usr-tenant-rohan');
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;

    if (prevJwtSecret === undefined) delete process.env.SUPABASE_JWT_SECRET;
    else process.env.SUPABASE_JWT_SECRET = prevJwtSecret;

    await ctx.close();
  }
});

test('Vercel API handler: /api/index?__vercel_path rewrite resolves /api/health and /api/auth/* routes', async () => {
  const { default: vercelHandler } = await import('../api/index.ts');
  const server = http.createServer(vercelHandler as http.RequestListener);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === 'string') throw new Error('Invalid server address');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const health = await jsonFetch(baseUrl, '/api/index?__vercel_path=health');
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);

    const persona = await jsonFetch(baseUrl, '/api/index?__vercel_path=auth/persona', {
      method: 'POST',
      body: { userId: 'usr-tenant-rohan' },
    });
    assert.equal(persona.status, 200);
    assert.ok(persona.data.token);

    const otpSend = await jsonFetch(baseUrl, '/api/index?__vercel_path=auth/otp/send', {
      method: 'POST',
      body: { phone: '+919845011111' },
    });
    assert.equal(otpSend.status, 200);
    assert.ok(otpSend.data.challengeId);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('Clerk exchange endpoint enforces secret & token checks, and email-only sign-in works without display name or role', async () => {
  const ctx = await startTestServer();
  const prevSecret = process.env.CLERK_SECRET_KEY;
  try {
    delete process.env.CLERK_SECRET_KEY;
    const noSecret = await jsonFetch(ctx.baseUrl, '/api/auth/clerk-exchange', {
      method: 'POST',
      body: { clerkToken: 'dummy' },
    });
    assert.equal(noSecret.status, 503);

    process.env.CLERK_SECRET_KEY = 'sk_test_dummy_for_validation_check';
    const noToken = await jsonFetch(ctx.baseUrl, '/api/auth/clerk-exchange', {
      method: 'POST',
      body: {},
    });
    assert.equal(noToken.status, 401);

    const emailOnly = await jsonFetch(ctx.baseUrl, '/api/auth/google', {
      method: 'POST',
      body: { email: 'vikram@example.in' },
    });
    assert.equal(emailOnly.status, 200);
    assert.ok(emailOnly.data.token);
    assert.equal(emailOnly.data.activeRole, 'landlord');
  } finally {
    if (prevSecret === undefined) delete process.env.CLERK_SECRET_KEY;
    else process.env.CLERK_SECRET_KEY = prevSecret;
    await ctx.close();
  }
});

