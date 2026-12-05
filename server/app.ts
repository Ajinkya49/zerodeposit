import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { createClerkClient, verifyToken as verifyClerkSessionToken } from '@clerk/backend';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  type AppRole,
  mintSupabaseJwt,
  verifySupabaseJwt,
} from './auth/jwtBridge.ts';
import {
  ClerkDefaultSmsProvider,
  createOtpProvider,
  normalizeIndianPhone,
} from './auth/otpProvider.ts';
import {
  ConsentRequiredError,
  NotFoundError,
  RlsForbiddenError,
  RlsRepository,
  type SecurityContext,
  ValidationError,
} from './db/rlsRepository.ts';
import {
  type ApplicantPresetKey,
  type ConsentPurposeCode,
  MOCK_APPLICANT_PRESETS,
} from './services/eligibility/providers.ts';

interface AuthenticatedRequest extends Request {
  securityContext?: SecurityContext;
}

function handleRouteError(err: unknown, res: Response) {
  if (err instanceof ConsentRequiredError) {
    return res.status(403).json({
      error: err.message,
      code: 'CONSENT_REQUIRED',
      missingPurposes: err.missingPurposes,
    });
  }
  if (err instanceof RlsForbiddenError) {
    return res.status(403).json({ error: err.message, code: 'RLS_FORBIDDEN' });
  }
  if (err instanceof NotFoundError) {
    return res.status(404).json({ error: err.message, code: 'NOT_FOUND' });
  }
  if (err instanceof ValidationError) {
    return res.status(400).json({ error: err.message, code: 'VALIDATION_ERROR' });
  }
  console.error('Server route error:', err);
  return res.status(500).json({ error: 'Internal server error' });
}

export function createApiRouter(db: DatabaseSync) {
  const router = express.Router();
  const repo = new RlsRepository(db);
  const otpProvider = createOtpProvider(db);
  const clerkDefaultCheck = new ClerkDefaultSmsProvider();

  router.use(express.json({ limit: '1mb' }));

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required (missing Bearer JWT).' });
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const claims = verifySupabaseJwt(token);
    if (!claims) {
      return res.status(401).json({ error: 'Invalid or expired bridged Supabase JWT.' });
    }

    const summary = repo.getUserSessionSummary(claims.app_user_id);
    if (!summary) {
      return res.status(401).json({ error: 'Authenticated user record not found.' });
    }

    req.securityContext = {
      userId: summary.user.id,
      clerkUserId: summary.user.clerk_user_id,
      activeRole: claims.app_role,
      roles: summary.roles,
      requestId: crypto.randomUUID(),
    };
    return next();
  };

  const buildHealthPayload = () => {
    const rawPubKey =
      process.env.VITE_CLERK_PUBLISHABLE_KEY?.trim() ||
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() ||
      process.env.CLERK_PUBLISHABLE_KEY?.trim() ||
      '';
    const clerkPublishableKey = rawPubKey.startsWith('pk_') ? rawPubKey : '';
    return {
      ok: true,
      service: 'zerodeposit-api',
      databaseDriver: 'sqlite',
      otpProvider: otpProvider.providerName,
      clerkExchangeReady: Boolean(process.env.CLERK_SECRET_KEY),
      clerkPublishableKey: clerkPublishableKey || null,
      supabaseConfigured: {
        databaseUrl: Boolean(process.env.DATABASE_URL),
        supabaseUrl: Boolean(process.env.VITE_SUPABASE_URL),
        supabaseAnonKey: Boolean(process.env.VITE_SUPABASE_ANON_KEY),
        supabaseJwtSecret: Boolean(process.env.SUPABASE_JWT_SECRET),
      },
    };
  };

  router.get('/', (_req, res) => {
    res.json(buildHealthPayload());
  });

  router.get('/health', (_req, res) => {
    res.json(buildHealthPayload());
  });

  router.post('/waitlist', (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const city = String(req.body?.city || 'Bengaluru').trim().slice(0, 80);
      const role = String(req.body?.role || 'Tenant').trim().slice(0, 60);
      const rawMode = String(req.body?.mode || 'waitlist').trim();
      const mode = rawMode === 'talk' || rawMode === 'partner' ? rawMode : 'waitlist';

      if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (!city) {
        return res.status(400).json({ error: 'City is required.' });
      }

      const id = `wl-${crypto.randomUUID().slice(0, 10)}`;
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          `INSERT INTO waitlist_leads (id, email, city, role, mode) VALUES (?, ?, ?, ?, ?)`
        ).run(id, email, city, role, mode);

        db.prepare(
          `INSERT INTO audit_log (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
           VALUES (NULL, 'public', 'waitlist_leads', ?, 'INSERT', ?, ?)`
        ).run(id, JSON.stringify({ email, city, role, mode }), crypto.randomUUID());

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      return res.status(201).json({
        ok: true,
        lead: { id, email, city, role, mode },
      });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/auth/otp/check-dlt', (req, res) => {
    const rawPhone = String(req.body?.phone || '');
    const phoneE164 = normalizeIndianPhone(rawPhone);
    if (!phoneE164) {
      return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number (+91).' });
    }
    return res.json({
      phoneE164,
      clerkDefaultReport: clerkDefaultCheck.checkIndianDltCompliance(phoneE164),
      activeProviderReport: otpProvider.checkIndianDltCompliance(phoneE164),
    });
  });

  router.post('/auth/otp/send', async (req, res) => {
    try {
      const rawPhone = String(req.body?.phone || '');
      const phoneE164 = normalizeIndianPhone(rawPhone);
      if (!phoneE164) {
        return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number (+91).' });
      }
      const result = await otpProvider.sendOtp(phoneE164);
      const clerkDefaultReport = clerkDefaultCheck.checkIndianDltCompliance(phoneE164);
      return res.json({
        phoneE164,
        ...result,
        clerkDefaultReport,
      });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/auth/otp/verify', async (req, res) => {
    try {
      const challengeId = String(req.body?.challengeId || '');
      const rawPhone = String(req.body?.phone || '');
      const code = String(req.body?.code || '');
      const requestedRole = (req.body?.role || 'tenant') as AppRole;
      const fullName = String(req.body?.fullName || '').trim();

      const phoneE164 = normalizeIndianPhone(rawPhone);
      if (!phoneE164 || !challengeId || !/^\d{6}$/.test(code.trim())) {
        return res.status(400).json({ error: 'Valid phone, challenge ID, and 6-digit OTP code are required.' });
      }

      const verifyRes = await otpProvider.verifyOtp(challengeId, phoneE164, code);
      if (!verifyRes.verified) {
        return res.status(401).json({ error: verifyRes.reason || 'OTP verification failed.' });
      }

      const allowedSignupRoles: AppRole[] = ['tenant', 'landlord', 'broker'];
      const safeRole: AppRole = allowedSignupRoles.includes(requestedRole) ? requestedRole : 'tenant';

      let userRow = db
        .prepare(`SELECT id, clerk_user_id FROM users WHERE phone = ?`)
        .get(phoneE164) as { id: string; clerk_user_id: string } | undefined;

      if (!userRow) {
        const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
        const clerkId = `user_clerk_${crypto.randomUUID().slice(0, 10)}`;
        const displayName = fullName || `Member ${phoneE164.slice(-4)}`;

        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(
            `INSERT INTO users (id, clerk_user_id, phone, auth_provider) VALUES (?, ?, ?, 'phone_otp')`
          ).run(userId, clerkId, phoneE164);

          db.prepare(
            `INSERT INTO profiles (id, user_id, full_name, city, kyc_status) VALUES (?, ?, ?, 'Bengaluru', 'verified')`
          ).run(`prf-${crypto.randomUUID().slice(0, 8)}`, userId, displayName);

          db.prepare(`INSERT INTO roles (id, user_id, role) VALUES (?, ?, ?)`).run(
            `rol-${crypto.randomUUID().slice(0, 8)}`,
            userId,
            safeRole
          );

          db.prepare(
            `INSERT INTO audit_log (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
             VALUES (?, ?, 'users', ?, 'INSERT', ?, ?)`
          ).run(
            userId,
            safeRole,
            userId,
            JSON.stringify({ phone: phoneE164, auth_provider: 'phone_otp', role: safeRole }),
            crypto.randomUUID()
          );
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        userRow = { id: userId, clerk_user_id: clerkId };
      }

      const summary = repo.getUserSessionSummary(userRow.id);
      if (!summary) return res.status(500).json({ error: 'Unable to load user profile.' });

      const activeRole = summary.roles[0] || 'tenant';
      const token = mintSupabaseJwt({
        clerkUserId: summary.user.clerk_user_id,
        appUserId: summary.user.id,
        appRole: activeRole,
        appRoles: summary.roles,
        email: summary.user.email,
        phone: summary.user.phone,
        authProvider: 'phone_otp',
      });

      return res.json({
        token,
        activeRole,
        ...summary,
      });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/auth/google', (req, res) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const fullName = String(req.body?.fullName || '').trim();
      const requestedRole = (req.body?.role || 'tenant') as AppRole;

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Enter a valid Google email address.' });
      }

      const allowedRoles: AppRole[] = ['tenant', 'landlord', 'broker'];
      const safeRole: AppRole = allowedRoles.includes(requestedRole) ? requestedRole : 'tenant';

      let userRow = db
        .prepare(`SELECT id, clerk_user_id FROM users WHERE lower(email) = ?`)
        .get(email) as { id: string; clerk_user_id: string } | undefined;

      if (!userRow) {
        const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
        const clerkId = `user_clerk_${crypto.randomUUID().slice(0, 10)}`;
        const displayName = fullName || email.split('@')[0];

        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(
            `INSERT INTO users (id, clerk_user_id, email, auth_provider) VALUES (?, ?, ?, 'google')`
          ).run(userId, clerkId, email);

          db.prepare(
            `INSERT INTO profiles (id, user_id, full_name, city, kyc_status) VALUES (?, ?, ?, 'Bengaluru', 'verified')`
          ).run(`prf-${crypto.randomUUID().slice(0, 8)}`, userId, displayName);

          db.prepare(`INSERT INTO roles (id, user_id, role) VALUES (?, ?, ?)`).run(
            `rol-${crypto.randomUUID().slice(0, 8)}`,
            userId,
            safeRole
          );

          db.prepare(
            `INSERT INTO audit_log (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
             VALUES (?, ?, 'users', ?, 'INSERT', ?, ?)`
          ).run(
            userId,
            safeRole,
            userId,
            JSON.stringify({ email, auth_provider: 'google', role: safeRole }),
            crypto.randomUUID()
          );
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        userRow = { id: userId, clerk_user_id: clerkId };
      }

      const summary = repo.getUserSessionSummary(userRow.id);
      if (!summary) return res.status(500).json({ error: 'Unable to load user profile.' });

      const activeRole = summary.roles[0] || 'tenant';
      const token = mintSupabaseJwt({
        clerkUserId: summary.user.clerk_user_id,
        appUserId: summary.user.id,
        appRole: activeRole,
        appRoles: summary.roles,
        email: summary.user.email,
        phone: summary.user.phone,
        authProvider: 'google',
      });

      return res.json({
        token,
        activeRole,
        ...summary,
      });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  // Live Clerk Authentication -> Supabase JWT Bridge (for Google OAuth via Clerk)
  router.post('/auth/clerk-exchange', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Clerk session token missing in Authorization header.' });
      }
      const clerkToken = authHeader.slice('Bearer '.length).trim();
      const clerkSecret = process.env.CLERK_SECRET_KEY?.trim();
      if (!clerkSecret) {
        return res.status(503).json({
          error: 'CLERK_SECRET_KEY is not configured on the server.',
          code: 'CLERK_NOT_CONFIGURED',
        });
      }

      let claims: { sub?: string };
      try {
        claims = await verifyClerkSessionToken(clerkToken, { secretKey: clerkSecret });
      } catch {
        return res.status(401).json({ error: 'Invalid or expired Clerk session token.' });
      }

      const clerkUserId = String(claims.sub || '').trim();
      if (!clerkUserId) {
        return res.status(401).json({ error: 'Clerk token missing subject claim.' });
      }

      const clerkClient = createClerkClient({ secretKey: clerkSecret });
      const clerkUser = await clerkClient.users.getUser(clerkUserId);

      const primaryEmailObj =
        clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId) ||
        clerkUser.emailAddresses[0];
      const verifiedEmail = primaryEmailObj?.emailAddress?.trim().toLowerCase() || null;
      const displayName =
        [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ').trim() ||
        clerkUser.username ||
        (verifiedEmail ? verifiedEmail.split('@')[0] : 'Zero Deposit Member');

      const requestedRole = (req.body?.role || 'tenant') as AppRole;
      const allowedRoles: AppRole[] = ['tenant', 'landlord', 'broker'];
      const safeRole: AppRole = allowedRoles.includes(requestedRole) ? requestedRole : 'tenant';

      let userRow = db
        .prepare(`SELECT id, clerk_user_id FROM users WHERE clerk_user_id = ?`)
        .get(clerkUserId) as { id: string; clerk_user_id: string } | undefined;

      if (!userRow && verifiedEmail) {
        const byEmail = db
          .prepare(`SELECT id, clerk_user_id FROM users WHERE lower(email) = ?`)
          .get(verifiedEmail) as { id: string; clerk_user_id: string } | undefined;
        if (byEmail) {
          db.prepare(`UPDATE users SET clerk_user_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
            clerkUserId,
            byEmail.id
          );
          userRow = { id: byEmail.id, clerk_user_id: clerkUserId };
        }
      }

      if (!userRow) {
        const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(
            `INSERT INTO users (id, clerk_user_id, email, auth_provider) VALUES (?, ?, ?, 'google')`
          ).run(userId, clerkUserId, verifiedEmail);

          db.prepare(
            `INSERT INTO profiles (id, user_id, full_name, city, kyc_status, avatar_url)
             VALUES (?, ?, ?, 'Bengaluru', 'verified', ?)`
          ).run(`prf-${crypto.randomUUID().slice(0, 8)}`, userId, displayName, clerkUser.imageUrl || null);

          db.prepare(`INSERT INTO roles (id, user_id, role) VALUES (?, ?, ?)`).run(
            `rol-${crypto.randomUUID().slice(0, 8)}`,
            userId,
            safeRole
          );

          db.prepare(
            `INSERT INTO audit_log (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
             VALUES (?, ?, 'users', ?, 'INSERT', ?, ?)`
          ).run(
            userId,
            safeRole,
            userId,
            JSON.stringify({ email: verifiedEmail, clerk_user_id: clerkUserId, auth_provider: 'google', role: safeRole }),
            crypto.randomUUID()
          );
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        userRow = { id: userId, clerk_user_id: clerkUserId };
      }

      const summary = repo.getUserSessionSummary(userRow.id);
      if (!summary) return res.status(500).json({ error: 'Unable to load user profile.' });

      const activeRole = summary.roles[0] || 'tenant';
      const token = mintSupabaseJwt({
        clerkUserId: summary.user.clerk_user_id,
        appUserId: summary.user.id,
        appRole: activeRole,
        appRoles: summary.roles,
        email: summary.user.email,
        phone: summary.user.phone,
        authProvider: 'google',
      });

      return res.json({
        token,
        activeRole,
        ...summary,
      });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  // Quick Clerk -> Supabase JWT Bridge endpoint for seeded personas in preview
  router.post('/auth/clerk-bridge', (req, res) => {
    const clerkUserId = String(req.body?.clerkUserId || '').trim();
    if (!clerkUserId) {
      return res.status(400).json({ error: 'clerkUserId is required.' });
    }

    const userRow = db
      .prepare(`SELECT id, clerk_user_id FROM users WHERE clerk_user_id = ?`)
      .get(clerkUserId) as { id: string; clerk_user_id: string } | undefined;

    if (!userRow) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const summary = repo.getUserSessionSummary(userRow.id);
    if (!summary) return res.status(404).json({ error: 'Profile not found.' });

    const activeRole = summary.roles[0] || 'tenant';
    const token = mintSupabaseJwt({
      clerkUserId: summary.user.clerk_user_id,
      appUserId: summary.user.id,
      appRole: activeRole,
      appRoles: summary.roles,
      email: summary.user.email,
      phone: summary.user.phone,
      authProvider: summary.user.auth_provider,
    });

    return res.json({
      token,
      activeRole,
      ...summary,
    });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const ctx = req.securityContext!;
    const summary = repo.getUserSessionSummary(ctx.userId);
    return res.json({
      activeRole: ctx.activeRole,
      ...summary,
    });
  });

  router.post('/auth/switch-role', requireAuth, (req: AuthenticatedRequest, res) => {
    const ctx = req.securityContext!;
    const targetRole = String(req.body?.role || '') as AppRole;
    if (!ctx.roles.includes(targetRole)) {
      return res.status(403).json({
        error: `Role '${targetRole}' is not assigned to this user account.`,
        code: 'RLS_FORBIDDEN',
      });
    }
    const summary = repo.getUserSessionSummary(ctx.userId)!;
    const token = mintSupabaseJwt({
      clerkUserId: summary.user.clerk_user_id,
      appUserId: summary.user.id,
      appRole: targetRole,
      appRoles: summary.roles,
      email: summary.user.email,
      phone: summary.user.phone,
      authProvider: summary.user.auth_provider,
    });
    return res.json({
      token,
      activeRole: targetRole,
      ...summary,
    });
  });

  router.get('/properties', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const properties = repo.listProperties(req.securityContext!);
      return res.json({ properties });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/properties/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const property = repo.getPropertyById(req.securityContext!, String(req.params.id));
      return res.json({ property });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/properties', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const property = repo.createProperty(req.securityContext!, {
        title: String(req.body?.title || ''),
        addressLine: String(req.body?.addressLine || ''),
        locality: String(req.body?.locality || ''),
        city: String(req.body?.city || 'Bengaluru'),
        pincode: String(req.body?.pincode || ''),
        unitLabel: String(req.body?.unitLabel || 'Apt 101'),
        bhkType: String(req.body?.bhkType || '2BHK'),
        monthlyRentInr: Number(req.body?.monthlyRentInr || 0),
        coverageMonths: Number(req.body?.coverageMonths || 6),
      });
      return res.status(201).json({ property });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/leases', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const leases = repo.listLeases(req.securityContext!);
      return res.json({ leases });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/leases/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const lease = repo.getLeaseDetail(req.securityContext!, String(req.params.id));
      return res.json({ lease });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/leases/invite', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const result = repo.createLeaseWithInvite(req.securityContext!, {
        propertyId: String(req.body?.propertyId || ''),
        unitId: String(req.body?.unitId || ''),
        termMonths: Number(req.body?.termMonths || 11),
        brokerId: req.body?.brokerId ? String(req.body.brokerId) : null,
      });
      return res.status(201).json(result);
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/invites/:token', (req, res) => {
    try {
      const invite = repo.getInvitePreview(String(req.params.token));
      return res.json({ invite });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/invites/:token/accept', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const lease = repo.acceptInvite(
        req.securityContext!,
        String(req.params.token),
        Boolean(req.body?.dpdpConsentGranted)
      );
      return res.json({ lease });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/leases/:id/claims', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const claim = repo.createClaim(req.securityContext!, String(req.params.id), {
        category: String(req.body?.category || 'Physical damage beyond wear & tear'),
        amountInr: Number(req.body?.amountInr || 0),
        notes: String(req.body?.notes || ''),
      });
      return res.status(201).json({ claim });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/leases/:id/documents', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const document = repo.addDocument(req.securityContext!, String(req.params.id), {
        docType: String(req.body?.docType || 'inspection_evidence'),
        title: String(req.body?.title || ''),
      });
      return res.status(201).json({ document });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/consents', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const consents = repo.listConsents(req.securityContext!);
      return res.json({ consents });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/eligibility/state', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const state = repo.getEligibilityState(req.securityContext!);
      const presets = Object.entries(MOCK_APPLICANT_PRESETS).map(([key, val]) => ({
        key,
        label: val.label,
        description: val.description,
      }));
      return res.json({ ...state, presets });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/eligibility/consents', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const purposes = Array.isArray(req.body?.purposes)
        ? (req.body.purposes.map(String) as ConsentPurposeCode[])
        : [];
      const granted = repo.grantEligibilityConsents(req.securityContext!, purposes);
      return res.status(201).json({ consents: granted });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post(
    '/eligibility/consents/:id/revoke',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      try {
        const result = repo.revokeConsent(req.securityContext!, String(req.params.id));
        return res.json(result);
      } catch (err) {
        return handleRouteError(err, res);
      }
    }
  );

  router.post('/eligibility/run', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const presetRaw = String(req.body?.preset || 'salaried_prime') as ApplicantPresetKey;
      const preset: ApplicantPresetKey =
        presetRaw in MOCK_APPLICANT_PRESETS ? presetRaw : 'salaried_prime';

      const cosignerRaw = req.body?.cosigner;
      const cosigner =
        cosignerRaw && typeof cosignerRaw === 'object'
          ? {
              kycVerified: Boolean(cosignerRaw.kycVerified),
              netMonthlyIncomeInr: Number(cosignerRaw.netMonthlyIncomeInr || 0),
              bureauScore: Number(cosignerRaw.bureauScore || 0),
              relation: String(cosignerRaw.relation || 'parent'),
            }
          : null;

      const assessment = await repo.runEligibilityFlow(req.securityContext!, {
        monthlyRentInr: Number(req.body?.monthlyRentInr || 0),
        coverageMonths: Number(req.body?.coverageMonths || 6),
        preset,
        cosigner,
        protectedAttributesIgnoredTest:
          req.body?.protectedAttributesIgnoredTest &&
          typeof req.body.protectedAttributesIgnoredTest === 'object'
            ? req.body.protectedAttributesIgnoredTest
            : undefined,
      });

      return res.status(201).json({ assessment });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/eligibility/assessments/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const assessment = repo.getAssessmentById(req.securityContext!, String(req.params.id));
      return res.json({ assessment });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/audit-logs', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const auditLogs = repo.listAuditLogs(req.securityContext!);
      return res.json({ auditLogs });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/outbox-events', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const outboxEvents = repo.listOutboxEvents(req.securityContext!);
      return res.json({ outboxEvents });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      return res.status(400).json({ error: 'Invalid JSON request body.', code: 'BAD_JSON' });
    }
    console.error('Unhandled API error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return router;
}
