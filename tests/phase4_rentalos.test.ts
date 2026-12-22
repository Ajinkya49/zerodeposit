import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createApiRouter } from '../server/app.ts';
import { createDatabase } from '../server/db/database.ts';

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
  reqPath: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;

  const res = await fetch(`${baseUrl}${reqPath}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

test('RentalOS Phase 4: Marketplace search filters, Portable Passport consent RLS, and digital application-to-lease conversion', async () => {
  const srv = await startTestServer();
  try {
    // 1. Public marketplace listings with filters
    const allListings = await jsonFetch(srv.baseUrl, '/api/marketplace/listings');
    assert.equal(allListings.status, 200);
    assert.ok(allListings.data.listings.length >= 4);

    const pgListings = await jsonFetch(srv.baseUrl, '/api/marketplace/listings?listingType=pg');
    assert.equal(pgListings.status, 200);
    assert.ok(pgListings.data.listings.every((l: { listing_type: string }) => l.listing_type === 'pg'));

    // 2. Sign in as Tenant, Landlord, and Property Manager / Broker
    const tenantBridge = await jsonFetch(srv.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-tenant-rohan' },
    });
    const landlordBridge = await jsonFetch(srv.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-landlord-vikram' },
    });
    const managerBridge = await jsonFetch(srv.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-broker-kabir' },
    });

    assert.equal(tenantBridge.status, 200);
    assert.equal(landlordBridge.status, 200);
    assert.equal(managerBridge.status, 200);

    const landlordToken = landlordBridge.data.token as string;
    const landlordUserId = landlordBridge.data.user.id as string;

    // 3. Register a fresh tenant via Google sign-in endpoint and test Passport Consent RLS
    const newTenantRes = await jsonFetch(srv.baseUrl, '/api/auth/google', {
      method: 'POST',
      body: {
        email: 'kavya.tenant@example.in',
        role: 'tenant',
        fullName: 'Kavya Nair',
        city: 'Bengaluru',
      },
    });
    assert.equal(newTenantRes.status, 200);
    const kavyaToken = newTenantRes.data.token as string;
    const kavyaUserId = newTenantRes.data.user.id as string;

    const kavyaPassport = await jsonFetch(srv.baseUrl, '/api/tenant/passport', {
      token: kavyaToken,
    });
    assert.equal(kavyaPassport.status, 200);

    // Landlord tries to view Kavya's passport before consent -> 403 RLS_FORBIDDEN
    const blockedPassport = await jsonFetch(srv.baseUrl, `/api/passports/tenant/${kavyaUserId}`, {
      token: landlordToken,
    });
    assert.equal(blockedPassport.status, 403);

    // Kavya grants explicit consent share to Landlord Vikram
    const shareRes = await jsonFetch(srv.baseUrl, '/api/tenant/passport/share', {
      method: 'POST',
      token: kavyaToken,
      body: { targetUserId: landlordUserId, grantConsent: true },
    });
    assert.equal(shareRes.status, 200);

    const allowedPassport = await jsonFetch(srv.baseUrl, `/api/passports/tenant/${kavyaUserId}`, {
      token: landlordToken,
    });
    assert.equal(allowedPassport.status, 200);
    assert.equal(allowedPassport.data.passport.profile.full_name, 'Kavya Nair');

    // 4. Tenant submits rental application on vacant unit owned by Vikram and Landlord approves -> creates lease
    const vacantListing = allListings.data.listings.find(
      (l: { unit_status: string; landlord_id: string }) =>
        l.unit_status === 'vacant' && l.landlord_id === landlordUserId
    );
    assert.ok(vacantListing, 'Expected an available listing owned by Vikram');

    const submitApp = await jsonFetch(srv.baseUrl, '/api/applications', {
      method: 'POST',
      token: kavyaToken,
      body: {
        unitId: vacantListing.unit_id,
        depositOption: 'zero_deposit',
        preferredMoveIn: '2027-02-01',
        message: 'Moving to Bengaluru next month.',
        sharePassportConsent: true,
      },
    });
    assert.equal(submitApp.status, 201);

    const approveApp = await jsonFetch(
      srv.baseUrl,
      `/api/applications/${submitApp.data.application.id}/decision`,
      {
        method: 'POST',
        token: landlordToken,
        body: { decision: 'approved', note: 'Verified Passport & income.' },
      }
    );
    assert.equal(approveApp.status, 200);
    assert.ok(approveApp.data.createdLeaseId);
  } finally {
    await srv.close();
  }
});

test('RentalOS Phase 4: Finance applications, Home Services commissions, Digital Passport, Admin Console & AI endpoints', async () => {
  const srv = await startTestServer();
  try {
    const tenantBridge = await jsonFetch(srv.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-tenant-rohan' },
    });
    const landlordBridge = await jsonFetch(srv.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-landlord-vikram' },
    });
    const opsBridge = await jsonFetch(srv.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-ops-meera' },
    });

    assert.equal(tenantBridge.status, 200);
    assert.equal(landlordBridge.status, 200);
    assert.equal(opsBridge.status, 200);

    const tenantToken = tenantBridge.data.token as string;
    const landlordToken = landlordBridge.data.token as string;
    const opsToken = opsBridge.data.token as string;

    // 1. Finance application create + tenant blocked from reviewing (403) + ops approves (200)
    const finRes = await jsonFetch(srv.baseUrl, '/api/finance/applications', {
      method: 'POST',
      token: tenantToken,
      body: {
        applicationType: 'deposit_installment',
        requestedDepositInr: 120000,
        tenureMonths: 6,
      },
    });
    assert.equal(finRes.status, 201);
    const finId = finRes.data.application.id as string;

    const nonOpsReview = await jsonFetch(srv.baseUrl, `/api/finance/applications/${finId}/status`, {
      method: 'POST',
      token: tenantToken,
      body: { status: 'approved' },
    });
    assert.equal(nonOpsReview.status, 403);

    const opsReview = await jsonFetch(srv.baseUrl, `/api/finance/applications/${finId}/status`, {
      method: 'POST',
      token: opsToken,
      body: { status: 'active' },
    });
    assert.equal(opsReview.status, 200);
    assert.equal(opsReview.data.application.status, 'active');

    // 2. Home Services Marketplace catalog has 11 categories & calculates platform commission
    const catalogRes = await jsonFetch(srv.baseUrl, '/api/services/catalog');
    assert.equal(catalogRes.status, 200);
    assert.equal(catalogRes.data.catalog.length, 11);

    const bookRes = await jsonFetch(srv.baseUrl, '/api/services/bookings', {
      method: 'POST',
      token: tenantToken,
      body: {
        serviceSlug: 'deep-cleaning',
        scheduledDate: '2027-01-12',
        notes: '3BHK empty cleaning before move-in',
      },
    });
    assert.equal(bookRes.status, 201);
    assert.ok(bookRes.data.booking.commission_inr > 0);

    // 3. Landlord Digital Passport, Inspections, Expenses, and Rental Intelligence
    const propsRes = await jsonFetch(srv.baseUrl, '/api/properties', { token: landlordToken });
    assert.ok(propsRes.data.properties.length >= 1);
    const propId = propsRes.data.properties[0].id as string;

    const expRes = await jsonFetch(srv.baseUrl, `/api/properties/${propId}/expenses`, {
      method: 'POST',
      token: landlordToken,
      body: {
        category: 'painting',
        description: 'Living room Asian Paints touch-up',
        amountInr: 4500,
        incurredOn: '2026-12-18',
      },
    });
    assert.equal(expRes.status, 201);

    const digitalPsp = await jsonFetch(srv.baseUrl, `/api/properties/${propId}/passport`, {
      token: landlordToken,
    });
    assert.equal(digitalPsp.status, 200);
    assert.ok(digitalPsp.data.passport.expenses.length >= 1);

    const intelRes = await jsonFetch(srv.baseUrl, '/api/intelligence/summary', {
      token: landlordToken,
    });
    assert.equal(intelRes.status, 200);
    assert.ok(intelRes.data.intelligence.benchmarkCities.length >= 4);

    // 4. Admin console blocked for non-ops (403), accessible for ops (200)
    const adminForbidden = await jsonFetch(srv.baseUrl, '/api/admin/overview', {
      token: landlordToken,
    });
    assert.equal(adminForbidden.status, 403);

    const adminOk = await jsonFetch(srv.baseUrl, '/api/admin/overview', {
      token: opsToken,
    });
    assert.equal(adminOk.status, 200);
    assert.ok(adminOk.data.metrics.serviceCommissionRevenueInr > 0);

    // 5. Smart Agreement Assistant deterministic generator & AI Assistant honest 503 if unconfigured
    const draftRes = await jsonFetch(srv.baseUrl, '/api/ai/smart-agreement-draft', {
      method: 'POST',
      token: landlordToken,
      body: {
        city: 'Mumbai',
        propertyTitle: 'Lower Parel One 2BHK',
        monthlyRentInr: 68000,
        depositOption: 'zero_deposit',
        termMonths: 11,
        lockInMonths: 6,
        escalationPct: 5,
      },
    });
    assert.equal(draftRes.status, 200);
    assert.match(draftRes.data.analysis.agreementType, /Maharashtra Leave & License/i);
    assert.ok(draftRes.data.analysis.highlights.length >= 3);

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const aiRes = await jsonFetch(srv.baseUrl, '/api/ai/assistant', {
        method: 'POST',
        token: tenantToken,
        body: { prompt: 'Summarize my leases' },
      });
      assert.equal(aiRes.status, 503);
      assert.equal(aiRes.data.code, 'GEMINI_NOT_CONFIGURED');
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }
  } finally {
    await srv.close();
  }
});
