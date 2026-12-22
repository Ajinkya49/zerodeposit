import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createApiRouter } from '../server/app.ts';
import { createDatabase } from '../server/db/database.ts';
import {
  MIN_MONTHLY_FEE_INR,
  POLICY_GUARANTEE_CAP_INR,
  priceEligibilityOffer,
} from '../server/services/eligibility/pricing.ts';
import {
  EXCLUDED_PROTECTED_PROXY_ATTRIBUTES,
  evaluateEligibilityV1,
  sanitizeScoringInput,
} from '../server/services/eligibility/scoring.ts';
import { SAMPLE_LEASES } from '../src/data/leases.ts';
import {
  buildLeaseAgreementAndStampPdf,
  buildLeasePdfFilename,
  normalizePdfText,
} from '../src/lib/leasePdfExport.ts';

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

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

test('Phase 3 EXIT: Golden-file tests match scoring + pricing rules and every decline has a reason', () => {
  const fixturePath = path.resolve(process.cwd(), 'tests', 'fixtures', 'eligibility_golden.json');
  const cases = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as {
    name: string;
    input: Record<string, unknown>;
    expected: {
      decision: string;
      guarantee_limit_inr: number;
      monthly_fee_inr: number;
      bureau_band: string;
    };
  }[];

  assert.ok(cases.length >= 8);

  for (const c of cases) {
    const clean = sanitizeScoringInput(c.input);
    const out = evaluateEligibilityV1(clean);
    assert.equal(out.decision, c.expected.decision, `Mismatch on decision for ${c.name}`);
    assert.equal(
      out.guarantee_limit_inr,
      c.expected.guarantee_limit_inr,
      `Mismatch on guarantee_limit_inr for ${c.name}`
    );
    assert.equal(
      out.monthly_fee_inr,
      c.expected.monthly_fee_inr,
      `Mismatch on monthly_fee_inr for ${c.name}`
    );
    assert.equal(out.bureau_band, c.expected.bureau_band, `Mismatch on bureau_band for ${c.name}`);
    assert.ok(out.reasons.length >= 1, `Missing human-readable reasons for ${c.name}`);
    assert.equal(out.fairness_audit.requires_counsel_review, true);
  }
});

test('Phase 3 EXIT: Property-based pricing & fairness invariance (fee >= 0, limit <= cap, protected attrs excluded)', () => {
  const rand = makeRng(20261205);
  const bands = ['prime', 'standard', 'cosigner_thin', 'other'];

  for (let i = 0; i < 200; i += 1) {
    const rent = Math.floor(rand() * 250000) - 2000;
    const months = Math.floor(rand() * 18) - 2;
    const approved = rand() > 0.4;
    const band = bands[i % bands.length];
    const quote = priceEligibilityOffer({
      monthlyRentInr: rent,
      coverageMonths: months,
      band,
      approved,
    });

    assert.ok(quote.monthly_fee_inr >= 0, 'Fee must never be negative');
    assert.ok(quote.annual_fee_inr >= 0, 'Annual fee must never be negative');
    assert.ok(quote.guarantee_limit_inr >= 0, 'Limit must never be negative');
    assert.ok(
      quote.guarantee_limit_inr <= POLICY_GUARANTEE_CAP_INR,
      'Guarantee limit must never exceed policy cap'
    );
    if (approved && rent > 0 && months > 0) {
      assert.ok(quote.monthly_fee_inr >= MIN_MONTHLY_FEE_INR);
    } else {
      assert.equal(quote.guarantee_limit_inr, 0);
      assert.equal(quote.monthly_fee_inr, 0);
    }
  }

  // Protected/proxy attribute invariance
  const baseInput = {
    monthly_rent_inr: 30000,
    requested_coverage_months: 6,
    kyc_verified: true,
    net_monthly_income_inr: 95000,
    cashflow_stability_months: 12,
    nach_or_cheque_bounces_6m: 0,
    bureau_score: 782,
    is_student_or_new_migrant: false,
  };
  const mutatedInput: Record<string, unknown> = { ...baseInput };
  for (const attr of EXCLUDED_PROTECTED_PROXY_ATTRIBUTES) {
    mutatedInput[attr] = `synthetic_${attr}_value`;
  }

  const resA = evaluateEligibilityV1(sanitizeScoringInput(baseInput));
  const resB = evaluateEligibilityV1(sanitizeScoringInput(mutatedInput));
  assert.deepEqual(resA, resB);
});

test('Phase 3 EXIT: Consent ledger gate, mock provider flow, co-signer unlock, revocation purge/lock, and zero external calls', async () => {
  const ctx = await startTestServer();
  const originalFetch = globalThis.fetch;
  const externalFetchUrls: string[] = [];

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (!urlStr.startsWith(ctx.baseUrl)) {
      externalFetchUrls.push(urlStr);
      throw new Error(`Unexpected external provider call: ${urlStr}`);
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    const rohan = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-tenant-rohan' },
    });
    const ananya = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-tenant-ananya' },
    });
    const ops = await jsonFetch(ctx.baseUrl, '/api/auth/persona', {
      method: 'POST',
      body: { userId: 'usr-ops-meera' },
    });

    // 1. Running eligibility BEFORE explicit DPDP consent MUST fail with 403 CONSENT_REQUIRED
    const blockedBeforeConsent = await jsonFetch(ctx.baseUrl, '/api/eligibility/run', {
      method: 'POST',
      token: rohan.data.token,
      body: {
        monthlyRentInr: 30000,
        coverageMonths: 6,
        preset: 'salaried_prime',
      },
    });
    assert.equal(blockedBeforeConsent.status, 403);
    assert.equal(blockedBeforeConsent.data.code, 'CONSENT_REQUIRED');
    assert.equal(blockedBeforeConsent.data.missingPurposes.length, 3);

    // 2. Partial consent (only 1 purpose) MUST still fail before any provider pull
    const partialConsent = await jsonFetch(ctx.baseUrl, '/api/eligibility/consents', {
      method: 'POST',
      token: rohan.data.token,
      body: { purposes: ['digilocker_ekyc'] },
    });
    assert.equal(partialConsent.status, 201);

    const blockedPartial = await jsonFetch(ctx.baseUrl, '/api/eligibility/run', {
      method: 'POST',
      token: rohan.data.token,
      body: {
        monthlyRentInr: 30000,
        coverageMonths: 6,
        preset: 'salaried_prime',
      },
    });
    assert.equal(blockedPartial.status, 403);
    assert.equal(blockedPartial.data.code, 'CONSENT_REQUIRED');
    assert.deepEqual(blockedPartial.data.missingPurposes, [
      'account_aggregator_cashflow',
      'credit_bureau_soft_pull',
    ]);

    // 3. Grant remaining required purpose-bound consents
    const fullConsents = await jsonFetch(ctx.baseUrl, '/api/eligibility/consents', {
      method: 'POST',
      token: rohan.data.token,
      body: { purposes: ['account_aggregator_cashflow', 'credit_bureau_soft_pull'] },
    });
    assert.equal(fullConsents.status, 201);

    // 4. Student thin-file without co-signer -> returns cosigner_required with clear reason
    const studentNoCosigner = await jsonFetch(ctx.baseUrl, '/api/eligibility/run', {
      method: 'POST',
      token: rohan.data.token,
      body: {
        monthlyRentInr: 22000,
        coverageMonths: 5,
        preset: 'student_thin_file',
      },
    });
    assert.equal(studentNoCosigner.status, 201);
    assert.equal(studentNoCosigner.data.assessment.decision, 'cosigner_required');
    assert.ok(studentNoCosigner.data.assessment.reasons.length >= 1);

    // 5. Same student with verified co-signer -> approved
    const studentWithCosigner = await jsonFetch(ctx.baseUrl, '/api/eligibility/run', {
      method: 'POST',
      token: rohan.data.token,
      body: {
        monthlyRentInr: 22000,
        coverageMonths: 5,
        preset: 'student_thin_file',
        cosigner: {
          kycVerified: true,
          netMonthlyIncomeInr: 70000,
          bureauScore: 765,
          relation: 'parent',
        },
      },
    });
    assert.equal(studentWithCosigner.status, 201);
    assert.equal(studentWithCosigner.data.assessment.decision, 'approved');
    assert.equal(studentWithCosigner.data.assessment.guarantee_limit_inr, 110000);
    assert.equal(studentWithCosigner.data.assessment.bureau_band, 'cosigner_thin');
    assert.equal(studentWithCosigner.data.assessment.provider_summary.externalNetworkCallsMade, 0);

    // 6. Cross-tenant RLS isolation: Ananya cannot read Rohan's assessment or revoke Rohan's consent
    const assessmentId = studentWithCosigner.data.assessment.id;
    const ananyaReadAttempt = await jsonFetch(
      ctx.baseUrl,
      `/api/eligibility/assessments/${encodeURIComponent(assessmentId)}`,
      { token: ananya.data.token }
    );
    assert.equal(ananyaReadAttempt.status, 403);
    assert.equal(ananyaReadAttempt.data.code, 'RLS_FORBIDDEN');

    const rohanStateBefore = await jsonFetch(ctx.baseUrl, '/api/eligibility/state', {
      token: rohan.data.token,
    });
    assert.equal(rohanStateBefore.status, 200);
    const aaConsent = rohanStateBefore.data.consents.find(
      (c: { purpose_code: string; granted: number }) =>
        c.purpose_code === 'account_aggregator_cashflow' && c.granted === 1
    );
    assert.ok(aaConsent);

    const ananyaRevokeAttempt = await jsonFetch(
      ctx.baseUrl,
      `/api/eligibility/consents/${encodeURIComponent(aaConsent.id)}/revoke`,
      { method: 'POST', token: ananya.data.token }
    );
    assert.equal(ananyaRevokeAttempt.status, 403);
    assert.equal(ananyaRevokeAttempt.data.code, 'RLS_FORBIDDEN');

    // 7. Rohan revokes AA consent -> downstream pulls deleted & active assessments locked
    const revokeRes = await jsonFetch(
      ctx.baseUrl,
      `/api/eligibility/consents/${encodeURIComponent(aaConsent.id)}/revoke`,
      { method: 'POST', token: rohan.data.token }
    );
    assert.equal(revokeRes.status, 200);
    assert.ok(revokeRes.data.scrubbedPullsCount >= 1);
    assert.ok(revokeRes.data.lockedAssessmentsCount >= 1);

    const rohanStateAfter = await jsonFetch(ctx.baseUrl, '/api/eligibility/state', {
      token: rohan.data.token,
    });
    const aaPullsAfter = rohanStateAfter.data.dataPulls.filter(
      (p: { provider_type: string }) => p.provider_type === 'account_aggregator'
    );
    assert.ok(aaPullsAfter.length >= 1);
    for (const pull of aaPullsAfter) {
      assert.equal(pull.status, 'deleted_on_revocation');
      assert.equal(pull.payload, null);
      assert.ok(pull.deleted_at);
    }

    const lockedAssessment = rohanStateAfter.data.assessments.find(
      (a: { id: string }) => a.id === assessmentId
    );
    assert.equal(lockedAssessment.status, 'locked_consent_revoked');
    assert.equal(lockedAssessment.guarantee_limit_inr, 0);
    assert.equal(lockedAssessment.monthly_fee_inr, 0);
    assert.equal(lockedAssessment.provider_summary, null);

    // 8. Re-running eligibility after revocation is blocked by Consent Gate
    const blockedAfterRevoke = await jsonFetch(ctx.baseUrl, '/api/eligibility/run', {
      method: 'POST',
      token: rohan.data.token,
      body: {
        monthlyRentInr: 30000,
        coverageMonths: 6,
        preset: 'salaried_prime',
      },
    });
    assert.equal(blockedAfterRevoke.status, 403);
    assert.equal(blockedAfterRevoke.data.code, 'CONSENT_REQUIRED');
    assert.deepEqual(blockedAfterRevoke.data.missingPurposes, ['account_aggregator_cashflow']);

    // 9. Ops audit log & outbox recorded CONSENT_REVOKE and ConsentRevokedAndDataPurged
    const opsAudit = await jsonFetch(ctx.baseUrl, '/api/audit-logs', { token: ops.data.token });
    const actions = new Set(opsAudit.data.auditLogs.map((a: { action: string }) => a.action));
    assert.ok(actions.has('CONSENT_SIGN'));
    assert.ok(actions.has('CONSENT_REVOKE'));

    const opsOutbox = await jsonFetch(ctx.baseUrl, '/api/outbox-events', { token: ops.data.token });
    const eventTypes = new Set(
      opsOutbox.data.outboxEvents.map((e: { event_type: string }) => e.event_type)
    );
    assert.ok(eventTypes.has('PurposeConsentGranted'));
    assert.ok(eventTypes.has('EligibilityEvaluated'));
    assert.ok(eventTypes.has('ConsentRevokedAndDataPurged'));

    // 10. Confirm zero external provider HTTP calls occurred
    assert.equal(externalFetchUrls.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    await ctx.close();
  }
});

test('Lease PDF Export: generates multi-page formatted agreement & e-stamping PDF without Rupee mojibake', () => {
  const lease = SAMPLE_LEASES[0];
  assert.equal(
    normalizePdfText('₹2,40,000 · Karnataka e-Stamp — ₹500'),
    'Rs. 2,40,000 | Karnataka e-Stamp - Rs. 500'
  );
  assert.equal(
    buildLeasePdfFilename(lease),
    'ZeroDeposit-Agreement-eStamp-ZD-BLR-2026-0194.pdf'
  );

  const doc = buildLeaseAgreementAndStampPdf(lease, {
    autopayActive: true,
    exportedAt: '16 Dec 2026',
  });
  assert.ok(doc.getNumberOfPages() >= 2, 'Expected at least 2 pages for e-Stamp + Agreement');

  const pdfBytes = Buffer.from(doc.output('arraybuffer'));
  assert.equal(pdfBytes.subarray(0, 5).toString('ascii'), '%PDF-');
  assert.ok(pdfBytes.length > 4000, 'Expected substantial formatted PDF payload');

  // Inspect page stream content directly via jsPDF internal pages array to confirm normalized copy & e-Stamp content
  const internalPages = (doc as unknown as { internal: { pages: string[][] } }).internal.pages
    .flat()
    .join('\n');
  assert.ok(internalPages.includes('INDIA NON-JUDICIAL DIGITAL E-STAMPING CERTIFICATE'));
  assert.ok(internalPages.includes('FINALIZED LEAVE & LICENSE RENTAL AGREEMENT'));
  assert.ok(internalPages.includes('IN-ESTP-ZDBLR20260194'));
  assert.ok(internalPages.includes('Karnataka e-Stamp'));
  assert.ok(internalPages.includes('#ZD-BLR-2026-0194'));
  assert.ok(!internalPages.includes('₹'), 'Should normalize raw ₹ before rendering Helvetica text');
});
