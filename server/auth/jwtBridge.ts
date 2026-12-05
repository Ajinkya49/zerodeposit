import crypto from 'node:crypto';

export type AppRole = 'tenant' | 'landlord' | 'broker' | 'ops';

export interface SupabaseJwtClaims {
  sub: string;
  app_user_id: string;
  role: 'authenticated';
  aud: 'authenticated';
  iss: string;
  app_role: AppRole;
  app_roles: AppRole[];
  email: string | null;
  phone: string | null;
  auth_provider: string;
  iat: number;
  exp: number;
}

// Ephemeral fallback signing secret if neither SUPABASE_JWT_SECRET nor CLERK_SECRET_KEY is configured
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const configured = process.env.SUPABASE_JWT_SECRET;
  if (configured && configured.trim().length >= 16) {
    return configured.trim();
  }
  const clerkSecret = process.env.CLERK_SECRET_KEY;
  if (clerkSecret && clerkSecret.trim().length >= 16) {
    return crypto
      .createHmac('sha256', clerkSecret.trim())
      .update('zerodeposit-supabase-bridge-v1')
      .digest('hex');
  }
  return EPHEMERAL_DEV_SECRET;
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

export function mintSupabaseJwt(params: {
  clerkUserId: string;
  appUserId: string;
  appRole: AppRole;
  appRoles: AppRole[];
  email?: string | null;
  phone?: string | null;
  authProvider: string;
  ttlSeconds?: number;
}): string {
  const now = Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 3600;

  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: SupabaseJwtClaims = {
    sub: params.clerkUserId,
    app_user_id: params.appUserId,
    role: 'authenticated',
    aud: 'authenticated',
    iss: 'https://clerk.zerodeposit.in/supabase-bridge',
    app_role: params.appRole,
    app_roles: params.appRoles,
    email: params.email ?? null,
    phone: params.phone ?? null,
    auth_provider: params.authProvider,
    iat: now,
    exp: now + ttl,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(signingInput)
    .digest();

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

export function verifySupabaseJwt(token: string): SupabaseJwtClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [encodedHeader, encodedPayload, encodedSig] = parts;
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const expectedSig = crypto
    .createHmac('sha256', getJwtSecret())
    .update(signingInput)
    .digest();

  let providedSig: Buffer;
  try {
    providedSig = Buffer.from(encodedSig, 'base64url');
  } catch {
    return null;
  }

  if (providedSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(providedSig, expectedSig)) return null;

  try {
    const header = JSON.parse(base64UrlDecode(encodedHeader)) as { alg?: string };
    if (header.alg !== 'HS256') return null;

    const claims = JSON.parse(base64UrlDecode(encodedPayload)) as SupabaseJwtClaims;
    const now = Math.floor(Date.now() / 1000);
    if (!claims.sub || !claims.app_user_id || typeof claims.exp !== 'number') return null;
    if (claims.exp < now) return null;
    if (claims.role !== 'authenticated' || claims.aud !== 'authenticated') return null;
    return claims;
  } catch {
    return null;
  }
}
