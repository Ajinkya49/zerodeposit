import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { createClerkClient, verifyToken } from '@clerk/backend';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  type AppRole,
  mintSupabaseJwt,
  verifySupabaseJwt,
} from './auth/jwtBridge.ts';
import {
  createOtpProvider,
  normalizeIndianPhone,
  StandardSharedSmsProvider,
} from './auth/otpProvider.ts';
import { seedStarterWorkspaceForUser } from './db/database.ts';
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
import {
  AiNotConfiguredError,
  AiUpstreamError,
  buildGroundedWorkspaceBrief,
  buildSmartAgreementAnalysis,
  isGeminiConfigured,
  runRentalOsAiAssistant,
} from './services/aiAssistant.ts';
import { HOME_SERVICES_CATALOG } from './services/homeServicesCatalog.ts';

interface AuthenticatedRequest extends Request {
  securityContext?: SecurityContext;
}

function handleRouteError(err: unknown, res: Response) {
  if (err instanceof AiNotConfiguredError) {
    return res.status(503).json({ error: err.message, code: err.code });
  }
  if (err instanceof AiUpstreamError) {
    return res.status(502).json({ error: err.message, code: err.code });
  }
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
  const sharedSmsCheck = new StandardSharedSmsProvider();

  router.use(express.json({ limit: '1mb' }));

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required (missing Bearer JWT).' });
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const claims = verifySupabaseJwt(token);
    if (!claims) {
      return res.status(401).json({ error: 'Invalid or expired authentication JWT.' });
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

  const getValidClerkPublishableKey = () => {
    const raw = (
      process.env.VITE_CLERK_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ||
      ''
    ).trim();
    return /^pk_(test|live)_[A-Za-z0-9+/=_-]+$/.test(raw) ? raw : '';
  };

  const buildHealthPayload = () => {
    const clerkPublishableKey = getValidClerkPublishableKey();
    return {
      ok: true,
      service: 'zerodeposit-india-api',
      databaseDriver: 'sqlite',
      otpProvider: otpProvider.providerName,
      geminiConfigured: isGeminiConfigured(),
      clerkConfigured: Boolean(clerkPublishableKey && process.env.CLERK_SECRET_KEY),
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
      standardSmsReport: sharedSmsCheck.checkIndianDltCompliance(phoneE164),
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
      const standardSmsReport = sharedSmsCheck.checkIndianDltCompliance(phoneE164);
      return res.json({
        phoneE164,
        ...result,
        standardSmsReport,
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

      const allowedSignupRoles: AppRole[] = ['tenant', 'landlord', 'property_manager', 'broker'];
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

      const allowedRoles: AppRole[] = ['tenant', 'landlord', 'property_manager', 'broker'];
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

  // Exchange verified Clerk session JWT (e.g. Clerk Google OAuth) for an RLS-scoped app JWT
  router.post('/auth/clerk-exchange', async (req, res) => {
    try {
      const secretKey = (process.env.CLERK_SECRET_KEY || '').trim();
      if (!secretKey) {
        return res.status(503).json({
          error: 'CLERK_SECRET_KEY is not configured on the server.',
          code: 'CLERK_NOT_CONFIGURED',
        });
      }

      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice('Bearer '.length).trim()
          : '';
      const clerkToken = bearerToken || String(req.body?.clerkToken || '').trim();
      if (!clerkToken) {
        return res.status(401).json({ error: 'Clerk session token is required.' });
      }

      const verified = await verifyToken(clerkToken, { secretKey, clockSkewInMs: 60_000 });
      const clerkUserId = verified.sub;
      if (!clerkUserId) {
        return res.status(401).json({ error: 'Invalid Clerk session token.' });
      }

      const clerkClient = createClerkClient({ secretKey });
      const clerkUser = await clerkClient.users.getUser(clerkUserId);
      const primaryEmailObj =
        clerkUser.emailAddresses.find((e) => e.id === clerkUser.primaryEmailAddressId) ||
        clerkUser.emailAddresses[0];
      const email = primaryEmailObj?.emailAddress?.trim().toLowerCase() || null;
      const hasGoogleAccount = clerkUser.externalAccounts.some(
        (acct) => acct.provider === 'oauth_google' || acct.provider === 'google'
      );
      const clerkAuthProvider = hasGoogleAccount ? 'clerk_google' : 'clerk_email_otp';
      const displayName =
        [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(' ').trim() ||
        clerkUser.username ||
        (email ? email.split('@')[0] : 'Zero Deposit Member');

      let userRow = db
        .prepare(`SELECT id, clerk_user_id FROM users WHERE clerk_user_id = ?`)
        .get(clerkUserId) as { id: string; clerk_user_id: string } | undefined;

      if (!userRow && email) {
        const byEmail = db
          .prepare(`SELECT id, clerk_user_id FROM users WHERE lower(email) = ?`)
          .get(email) as { id: string; clerk_user_id: string } | undefined;
        if (byEmail) {
          db.prepare(
            `UPDATE users SET clerk_user_id = ?, auth_provider = ?, updated_at = datetime('now') WHERE id = ?`
          ).run(clerkUserId, clerkAuthProvider, byEmail.id);
          userRow = { id: byEmail.id, clerk_user_id: clerkUserId };
        }
      }

      if (!userRow) {
        const userId = `usr-${crypto.randomUUID().slice(0, 8)}`;
        const defaultRole: AppRole = 'tenant';

        db.exec('BEGIN IMMEDIATE');
        try {
          db.prepare(
            `INSERT INTO users (id, clerk_user_id, email, auth_provider) VALUES (?, ?, ?, ?)`
          ).run(userId, clerkUserId, email, clerkAuthProvider);

          db.prepare(
            `INSERT INTO profiles (id, user_id, full_name, city, kyc_status, avatar_url) VALUES (?, ?, ?, 'Bengaluru', 'verified', ?)`
          ).run(
            `prf-${crypto.randomUUID().slice(0, 8)}`,
            userId,
            displayName,
            clerkUser.imageUrl || null
          );

          db.prepare(`INSERT INTO roles (id, user_id, role) VALUES (?, ?, ?)`).run(
            `rol-${crypto.randomUUID().slice(0, 8)}`,
            userId,
            defaultRole
          );

          db.prepare(
            `INSERT INTO audit_log (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
             VALUES (?, ?, 'users', ?, 'INSERT', ?, ?)`
          ).run(
            userId,
            defaultRole,
            userId,
            JSON.stringify({ email, clerkUserId, auth_provider: clerkAuthProvider, role: defaultRole }),
            crypto.randomUUID()
          );
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        userRow = { id: userId, clerk_user_id: clerkUserId };
      }

      seedStarterWorkspaceForUser(db, userRow.id, displayName);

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
        authProvider: clerkAuthProvider,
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

  // Seeded role persona quick sign-in for preview & testing
  router.post('/auth/persona', (req, res) => {
    const identifier = String(req.body?.userId || req.body?.personaId || '').trim();
    if (!identifier) {
      return res.status(400).json({ error: 'userId is required.' });
    }

    const userRow = db
      .prepare(`SELECT id, clerk_user_id FROM users WHERE id = ? OR clerk_user_id = ?`)
      .get(identifier, identifier) as { id: string; clerk_user_id: string } | undefined;

    if (!userRow) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const summary = repo.getUserSessionSummary(userRow.id);
    if (!summary) return res.status(404).json({ error: 'Profile not found.' });

    const activeRole = summary.roles[0] || 'tenant';
    const token = mintSupabaseJwt({
      subjectId: summary.user.id,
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

  // Allow verified Clerk accounts to switch across the 5 Zero Deposit role workspaces
  router.post('/auth/workspace-role', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const ctx = req.securityContext!;
      const targetRole = String(req.body?.role || '') as AppRole;
      const validRoles: AppRole[] = ['tenant', 'landlord', 'property_manager', 'broker', 'ops'];
      if (!validRoles.includes(targetRole)) {
        return res.status(400).json({ error: 'Invalid workspace role requested.', code: 'VALIDATION_ERROR' });
      }

      const initialSummary = repo.getUserSessionSummary(ctx.userId);
      if (!initialSummary) {
        return res.status(401).json({ error: 'Authenticated user record not found.' });
      }

      if (!initialSummary.user.auth_provider.startsWith('clerk_')) {
        return res.status(403).json({
          error: 'Workspace role switching is only available for Clerk-verified accounts.',
          code: 'RLS_FORBIDDEN',
        });
      }

      db.prepare(
        `INSERT OR IGNORE INTO roles (id, user_id, role, granted_by)
         VALUES (?, ?, ?, ?)`
      ).run(`rol-${crypto.randomUUID().slice(0, 8)}`, ctx.userId, targetRole, ctx.userId);

      seedStarterWorkspaceForUser(
        db,
        ctx.userId,
        initialSummary.profile?.full_name || 'Zero Deposit Member'
      );

      db.prepare(
        `INSERT INTO audit_log (actor_user_id, actor_role, table_name, record_id, action, after_state, request_id)
         VALUES (?, ?, 'roles', ?, 'UPDATE', ?, ?)`
      ).run(
        ctx.userId,
        targetRole,
        ctx.userId,
        JSON.stringify({ workspaceRole: targetRole }),
        ctx.requestId
      );

      const updatedSummary = repo.getUserSessionSummary(ctx.userId)!;
      const token = mintSupabaseJwt({
        clerkUserId: updatedSummary.user.clerk_user_id,
        appUserId: updatedSummary.user.id,
        appRole: targetRole,
        appRoles: updatedSummary.roles,
        email: updatedSummary.user.email,
        phone: updatedSummary.user.phone,
        authProvider: updatedSummary.user.auth_provider,
      });

      return res.json({
        token,
        activeRole: targetRole,
        ...updatedSummary,
      });
    } catch (err) {
      return handleRouteError(err, res);
    }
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
        listingType: req.body?.listingType,
        depositOption: req.body?.depositOption,
        furnishing: req.body?.furnishing,
        isListed: req.body?.isListed,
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

  // ==================== RentalOS India Endpoints ====================

  router.get('/marketplace/listings', (req, res) => {
    try {
      const listings = repo.listMarketplaceListings({
        city: req.query.city ? String(req.query.city) : undefined,
        listingType: req.query.listingType ? String(req.query.listingType) : undefined,
        depositOption: req.query.depositOption ? String(req.query.depositOption) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
      });
      return res.json({ listings });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/services/catalog', (_req, res) => {
    res.json({ catalog: HOME_SERVICES_CATALOG });
  });

  router.get('/tenant/passport', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const passport = repo.getRentalPassport(req.securityContext!);
      return res.json({ passport });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.put('/tenant/passport', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const passport = repo.updateRentalPassport(req.securityContext!, {
        employmentType: req.body?.employmentType ? String(req.body.employmentType) : undefined,
        employerName: req.body?.employerName ? String(req.body.employerName) : undefined,
        monthlyIncomeInr:
          req.body?.monthlyIncomeInr !== undefined ? Number(req.body.monthlyIncomeInr) : undefined,
        rentalHistorySummary: req.body?.rentalHistorySummary
          ? String(req.body.rentalHistorySummary)
          : undefined,
        city: req.body?.city ? String(req.body.city) : undefined,
      });
      return res.json({ passport });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/tenant/passport/share', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const passport = repo.shareRentalPassport(
        req.securityContext!,
        String(req.body?.targetUserId || ''),
        Boolean(req.body?.grantConsent)
      );
      return res.json({ passport });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/passports/tenant/:userId', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const passport = repo.viewTenantPassportForLandlord(
        req.securityContext!,
        String(req.params.userId)
      );
      return res.json({ passport });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/tenant/vault', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const documents = repo.listVaultDocuments(req.securityContext!);
      return res.json({ documents });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/tenant/vault', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const document = repo.addVaultDocument(req.securityContext!, {
        category: req.body?.category || 'identity',
        title: String(req.body?.title || ''),
        issuer: String(req.body?.issuer || 'DigiLocker Self-Upload'),
      });
      return res.status(201).json({ document });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/applications', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const applications = repo.listApplications(req.securityContext!);
      return res.json({ applications });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/applications', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const application = repo.submitRentalApplication(req.securityContext!, {
        unitId: String(req.body?.unitId || ''),
        depositOption: req.body?.depositOption || 'zero_deposit',
        preferredMoveIn: String(req.body?.preferredMoveIn || '2027-01-15'),
        message: String(req.body?.message || ''),
        sharePassportConsent: Boolean(req.body?.sharePassportConsent ?? true),
      });
      return res.status(201).json({ application });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/applications/:id/decision', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const decision = String(req.body?.decision || '');
      if (decision !== 'shortlisted' && decision !== 'approved' && decision !== 'rejected') {
        return res.status(400).json({ error: 'Decision must be shortlisted, approved, or rejected.' });
      }
      const result = repo.reviewApplication(
        req.securityContext!,
        String(req.params.id),
        decision,
        req.body?.note ? String(req.body.note) : undefined
      );
      return res.json(result);
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/finance/applications', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const applications = repo.listFinanceApplications(req.securityContext!);
      return res.json({ applications });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/finance/applications', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const application = repo.createFinanceApplication(req.securityContext!, {
        applicationType: req.body?.applicationType || 'zero_deposit_guarantee',
        propertyId: req.body?.propertyId ? String(req.body.propertyId) : null,
        requestedDepositInr: Number(req.body?.requestedDepositInr || 0),
        tenureMonths: req.body?.tenureMonths ? Number(req.body.tenureMonths) : 11,
      });
      return res.status(201).json({ application });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/finance/applications/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const status = String(req.body?.status || '');
      if (status !== 'approved' && status !== 'active' && status !== 'declined') {
        return res.status(400).json({ error: 'Status must be approved, active, or declined.' });
      }
      const application = repo.reviewFinanceApplication(
        req.securityContext!,
        String(req.params.id),
        status
      );
      return res.json({ application });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/rent/payments', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const payments = repo.listRentPayments(req.securityContext!);
      return res.json({ payments });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/rent/payments/:id/pay', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const payment = repo.payRentPayment(
        req.securityContext!,
        String(req.params.id),
        String(req.body?.paymentMethod || 'UPI AutoPay')
      );
      return res.json({ payment });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/rent/payments/:id/remind', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const payment = repo.sendRentReminder(req.securityContext!, String(req.params.id));
      return res.json({ payment });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/settlements', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const settlements = repo.listSettlements(req.securityContext!);
      return res.json({ settlements });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/settlements/:id/dispute', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const settlement = repo.disputeSettlement(
        req.securityContext!,
        String(req.params.id),
        String(req.body?.note || '')
      );
      return res.json({ settlement });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/roommates/splits', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const splits = repo.listRoommateSplits(req.securityContext!);
      return res.json({ splits });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/roommates/splits', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const split = repo.createRoommateSplit(req.securityContext!, {
        leaseId: String(req.body?.leaseId || ''),
        title: String(req.body?.title || ''),
        category: req.body?.category || 'utilities',
        totalAmountInr: Number(req.body?.totalAmountInr || 0),
        roommateNames: Array.isArray(req.body?.roommateNames)
          ? req.body.roommateNames.map(String)
          : ['Rohan Kulkarni', 'Siddharth Menon'],
        dueDate: String(req.body?.dueDate || '2027-01-05'),
      });
      return res.status(201).json({ split });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/roommates/splits/:id/settle', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const split = repo.settleRoommateSplit(req.securityContext!, String(req.params.id));
      return res.json({ split });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/maintenance', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const tickets = repo.listMaintenanceTickets(req.securityContext!);
      return res.json({ tickets });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/maintenance', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const ticket = repo.createMaintenanceTicket(req.securityContext!, {
        propertyId: String(req.body?.propertyId || ''),
        leaseId: req.body?.leaseId ? String(req.body.leaseId) : null,
        category: req.body?.category || 'plumbing',
        priority: req.body?.priority || 'medium',
        title: String(req.body?.title || ''),
        description: String(req.body?.description || ''),
        estimatedCostInr: req.body?.estimatedCostInr ? Number(req.body.estimatedCostInr) : 1200,
      });
      return res.status(201).json({ ticket });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.patch('/maintenance/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const status = String(req.body?.status || 'approved') as
        | 'approved'
        | 'scheduled'
        | 'resolved'
        | 'rejected';
      const ticket = repo.updateMaintenanceTicket(req.securityContext!, String(req.params.id), {
        status,
        assignedVendor: req.body?.assignedVendor ? String(req.body.assignedVendor) : undefined,
      });
      return res.json({ ticket });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/properties/:id/passport', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const passport = repo.getPropertyDigitalPassport(
        req.securityContext!,
        String(req.params.id)
      );
      return res.json({ passport });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/properties/:id/inspections', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const inspection = repo.addInspection(req.securityContext!, String(req.params.id), {
        inspectionType: req.body?.inspectionType || 'periodic',
        overallCondition: String(req.body?.overallCondition || 'Good'),
        photoCount: Number(req.body?.photoCount || 6),
        videoCount: Number(req.body?.videoCount || 1),
        summary: String(req.body?.summary || ''),
        findings: Array.isArray(req.body?.findings) ? req.body.findings.map(String) : [],
        leaseId: req.body?.leaseId ? String(req.body.leaseId) : null,
      });
      return res.status(201).json({ inspection });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/properties/:id/inventory', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const item = repo.addInventoryItem(req.securityContext!, String(req.params.id), {
        itemName: String(req.body?.itemName || ''),
        category: String(req.body?.category || 'Appliance'),
        quantity: Number(req.body?.quantity || 1),
        condition: String(req.body?.condition || 'Working'),
        notes: String(req.body?.notes || ''),
      });
      return res.status(201).json({ item });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/properties/:id/expenses', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const expense = repo.addPropertyExpense(req.securityContext!, String(req.params.id), {
        category: req.body?.category || 'maintenance',
        description: String(req.body?.description || ''),
        amountInr: Number(req.body?.amountInr || 0),
        incurredOn: String(req.body?.incurredOn || new Date().toISOString().slice(0, 10)),
      });
      return res.status(201).json({ expense });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/leases/:id/renew', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const lease = repo.renewLease(
        req.securityContext!,
        String(req.params.id),
        Number(req.body?.escalationPct ?? 5),
        Number(req.body?.additionalMonths ?? 11)
      );
      return res.json({ lease });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/intelligence/summary', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const intelligence = repo.getRentalIntelligence(req.securityContext!);
      return res.json({ intelligence });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/services/bookings', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const bookings = repo.listServiceBookings(req.securityContext!);
      return res.json({ bookings, catalog: HOME_SERVICES_CATALOG });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/services/bookings', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const booking = repo.createServiceBooking(req.securityContext!, {
        serviceSlug: String(req.body?.serviceSlug || ''),
        propertyId: req.body?.propertyId ? String(req.body.propertyId) : null,
        leaseId: req.body?.leaseId ? String(req.body.leaseId) : null,
        scheduledDate: String(req.body?.scheduledDate || '2027-01-05'),
        notes: req.body?.notes ? String(req.body.notes) : '',
      });
      return res.status(201).json({ booking });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.patch('/services/bookings/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const status = String(req.body?.status || 'completed') as
        | 'confirmed'
        | 'completed'
        | 'cancelled';
      const booking = repo.updateServiceBookingStatus(
        req.securityContext!,
        String(req.params.id),
        status
      );
      return res.json({ booking });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/support/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const tickets = repo.listSupportTickets(req.securityContext!);
      return res.json({ tickets });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/support/tickets', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const ticket = repo.createSupportTicket(req.securityContext!, {
        category: req.body?.category || 'rent_billing',
        subject: String(req.body?.subject || ''),
        message: String(req.body?.message || ''),
        priority: req.body?.priority ? String(req.body.priority) : 'normal',
        leaseId: req.body?.leaseId ? String(req.body.leaseId) : null,
      });
      return res.status(201).json({ ticket });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.patch('/support/tickets/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const ticket = repo.updateSupportTicket(req.securityContext!, String(req.params.id), {
        status: req.body?.status || 'resolved',
        adminResponse: req.body?.adminResponse ? String(req.body.adminResponse) : undefined,
      });
      return res.json({ ticket });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.get('/admin/overview', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const overview = repo.getAdminOverview(req.securityContext!);
      return res.json(overview);
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/admin/fraud-alerts/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const status = String(req.body?.status || 'cleared') as 'open' | 'investigating' | 'cleared';
      const alert = repo.updateFraudAlertStatus(
        req.securityContext!,
        String(req.params.id),
        status
      );
      return res.json({ alert });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/ai/smart-agreement-draft', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const analysis = buildSmartAgreementAnalysis({
        city: String(req.body?.city || 'Bengaluru'),
        propertyTitle: String(req.body?.propertyTitle || 'Residential Property'),
        monthlyRentInr: Math.max(5000, Number(req.body?.monthlyRentInr || 35000)),
        depositOption: String(req.body?.depositOption || 'zero_deposit'),
        guaranteeLimitInr: Math.max(10000, Number(req.body?.guaranteeLimitInr || 180000)),
        termMonths: Math.max(3, Math.min(36, Number(req.body?.termMonths || 11))),
        noticeDays: Math.max(15, Math.min(90, Number(req.body?.noticeDays || 30))),
        lockInMonths: Math.max(0, Math.min(12, Number(req.body?.lockInMonths ?? 6))),
        escalationPct: Math.max(0, Math.min(15, Number(req.body?.escalationPct ?? 5))),
      });
      return res.json({ analysis });
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/ai/assistant', requireAuth, async (req: AuthenticatedRequest, res) => {
    try {
      const prompt = String(req.body?.prompt || '').trim();
      if (!prompt || prompt.length < 3) {
        return res.status(400).json({ error: 'Please enter a question for the assistant.' });
      }
      const mode =
        req.body?.mode === 'smart_agreement' ? 'smart_agreement' : 'rental_assistant';
      const contextSummary = repo.buildAiContextSummary(req.securityContext!);
      const result = await runRentalOsAiAssistant({
        mode,
        prompt,
        contextSummary,
        role: req.securityContext!.activeRole,
      });
      return res.json(result);
    } catch (err) {
      return handleRouteError(err, res);
    }
  });

  router.post('/ai/workspace-brief', requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      const mode =
        req.body?.mode === 'smart_agreement' ? 'smart_agreement' : 'rental_assistant';
      const prompt = String(req.body?.prompt || '').trim();
      const contextSummary = repo.buildAiContextSummary(req.securityContext!);
      const result = buildGroundedWorkspaceBrief({
        mode,
        prompt,
        contextSummary,
        role: req.securityContext!.activeRole,
      });
      return res.json(result);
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
