export type ClerkPopupResolution =
  | 'exchange_active_session'
  | 'finalize_sign_in'
  | 'transfer_to_sign_up'
  | 'finalize_sign_up'
  | 'activate_existing_session'
  | 'needs_more_steps'
  | 'pending';

export interface ClerkAuthSnapshot {
  isSignedIn: boolean;
  signInStatus?: string | null;
  signInTransferable?: boolean;
  signInExistingSessionId?: string | null;
  signUpStatus?: string | null;
  signUpTransferable?: boolean;
  signUpExistingSessionId?: string | null;
  clientSessionIds?: string[];
}

export interface ClerkReturnUrlParams {
  createdSessionId: string | null;
  status: string | null;
  hasDbJwt: boolean;
}

export function isValidClerkPublishableKey(key: unknown): key is string {
  return (
    typeof key === 'string' &&
    /^pk_(test|live)_[A-Za-z0-9+/=_-]{16,}$/.test(key.trim())
  );
}

export function detectEmbeddedIframe(win?: { self?: unknown; top?: unknown } | null): boolean {
  const target = win ?? (typeof window !== 'undefined' ? window : null);
  if (!target) return false;
  try {
    return target.self !== target.top;
  } catch {
    return true;
  }
}

export function buildClerkSsoUrls(origin: string): {
  redirectUrl: string;
  redirectCallbackUrl: string;
} {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  return {
    redirectUrl: `${normalizedOrigin}/?auth=clerk-callback`,
    redirectCallbackUrl: `${normalizedOrigin}/sso-callback`,
  };
}

export function isClerkPortalOrigin(origin: string, frontendApi?: string | null): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    if (frontendApi) {
      const expectedHost = frontendApi
        .trim()
        .replace(/^https?:\/\//, '')
        .replace(/\/+$/, '')
        .replace(/clerk\.accountsstage\./, 'accountsstage.')
        .replace(/clerk\.accounts\.|clerk\./, 'accounts.');
      if (parsed.host === expectedHost) return true;
    }
    return (
      parsed.hostname.endsWith('.accounts.dev') ||
      parsed.hostname.endsWith('.accountsstage.dev') ||
      parsed.hostname.startsWith('accounts.')
    );
  } catch {
    return false;
  }
}

export function extractClerkParamsFromReturnUrl(
  returnUrl?: string | null
): ClerkReturnUrlParams {
  if (!returnUrl || typeof returnUrl !== 'string') {
    return { createdSessionId: null, status: null, hasDbJwt: false };
  }
  try {
    const parsed = new URL(returnUrl, 'https://placeholder.local');
    const createdSessionId =
      parsed.searchParams.get('created_session_id') ||
      parsed.searchParams.get('__clerk_created_session') ||
      null;
    const status = parsed.searchParams.get('__clerk_status') || null;
    const hasDbJwt = parsed.searchParams.has('__clerk_db_jwt');
    return { createdSessionId, status, hasDbJwt };
  } catch {
    return { createdSessionId: null, status: null, hasDbJwt: false };
  }
}

export function classifyClerkPostPopupState(snapshot: ClerkAuthSnapshot): ClerkPopupResolution {
  if (snapshot.isSignedIn) {
    return 'exchange_active_session';
  }
  if (snapshot.signInStatus === 'complete') {
    return 'finalize_sign_in';
  }
  if (snapshot.signInTransferable) {
    return 'transfer_to_sign_up';
  }
  if (snapshot.signUpStatus === 'complete') {
    return 'finalize_sign_up';
  }
  if (
    snapshot.signInExistingSessionId ||
    snapshot.signUpExistingSessionId ||
    (snapshot.clientSessionIds && snapshot.clientSessionIds.length > 0)
  ) {
    return 'activate_existing_session';
  }
  if (
    snapshot.signInStatus === 'needs_second_factor' ||
    snapshot.signInStatus === 'needs_new_password' ||
    snapshot.signUpStatus === 'missing_requirements'
  ) {
    return 'needs_more_steps';
  }
  return 'pending';
}

interface ClerkLikeErrorShape {
  code?: string;
  message?: string;
  longMessage?: string;
  errors?: Array<{ code?: string; message?: string; longMessage?: string }>;
}

export function extractClerkErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const candidate = err as ClerkLikeErrorShape;
  if (Array.isArray(candidate.errors) && candidate.errors[0]?.code) {
    return String(candidate.errors[0].code);
  }
  if (candidate.code) return String(candidate.code);
  return null;
}

export function isClerkIdentifierNotFound(err: unknown): boolean {
  const code = extractClerkErrorCode(err);
  if (code === 'form_identifier_not_found' || code === 'identifier_not_found') {
    return true;
  }
  const msg =
    err && typeof err === 'object'
      ? String((err as ClerkLikeErrorShape).message || (err as ClerkLikeErrorShape).longMessage || '')
      : '';
  return /couldn't find your account|identifier not found/i.test(msg);
}

export function formatClerkAuthError(err: unknown, fallback: string): string {
  const code = extractClerkErrorCode(err);
  switch (code) {
    case 'form_code_incorrect':
      return 'Invalid 6-digit verification code. Please check your email inbox and try again.';
    case 'verification_expired':
      return 'That verification code has expired. Click Resend code to receive a fresh OTP.';
    case 'verification_failed':
      return 'Too many incorrect attempts. Please resend a new verification code.';
    case 'too_many_requests':
      return 'Too many requests in a short time. Please wait a minute before trying again.';
    case 'form_password_pwned':
      return 'Please choose a stronger unique password to finish creating your account.';
    case 'form_password_length_too_short':
      return 'Password must be at least 8 characters long.';
    case 'form_param_format_invalid':
      return 'Please enter a valid email address.';
    default:
      break;
  }

  if (err && typeof err === 'object') {
    const c = err as ClerkLikeErrorShape;
    const first = Array.isArray(c.errors) ? c.errors[0] : undefined;
    const msg = first?.longMessage || first?.message || c.longMessage || c.message;
    if (typeof msg === 'string' && msg.trim()) {
      return msg.trim();
    }
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return fallback;
}
