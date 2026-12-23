export type ClerkPopupResolution =
  | 'exchange_active_session'
  | 'finalize_sign_in'
  | 'transfer_to_sign_up'
  | 'transfer_to_sign_in'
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

export function isReturningFromClerkCallback(search?: string): boolean {
  const query =
    search ?? (typeof window !== 'undefined' ? window.location.search : '');
  if (!query) return false;
  const params = new URLSearchParams(query);
  return (
    params.get('auth') === 'clerk-callback' ||
    Boolean(params.get('__clerk_created_session')) ||
    params.get('__clerk_status') === 'verified'
  );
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
  if (snapshot.signUpTransferable) {
    return 'transfer_to_sign_in';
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
  long_message?: string;
  errors?: Array<{
    code?: string;
    message?: string;
    longMessage?: string;
    long_message?: string;
  }>;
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

export function parseMinPasswordLength(env: unknown): number {
  if (!env || typeof env !== 'object') return 8;
  const record = env as Record<string, unknown>;
  const userSettings = (record.userSettings ?? record.user_settings) as
    | Record<string, unknown>
    | undefined;
  if (!userSettings) return 8;
  const pwdSettings = (userSettings.passwordSettings ?? userSettings.password_settings) as
    | Record<string, unknown>
    | undefined;
  const raw = pwdSettings?.minLength ?? pwdSettings?.min_length;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 6) {
    return Math.min(Math.floor(raw), 128);
  }
  return 8;
}

export function formatClerkAuthError(err: unknown, fallback: string): string {
  const code = extractClerkErrorCode(err);
  const rawMessage = (() => {
    if (err && typeof err === 'object') {
      const c = err as ClerkLikeErrorShape;
      const first = Array.isArray(c.errors) ? c.errors[0] : undefined;
      const msg =
        first?.longMessage ||
        first?.long_message ||
        first?.message ||
        c.longMessage ||
        c.long_message ||
        c.message;
      if (typeof msg === 'string' && msg.trim()) {
        return msg.trim();
      }
    }
    if (err instanceof Error && err.message.trim()) {
      return err.message.trim();
    }
    return '';
  })();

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
      return rawMessage || 'Password does not meet the minimum character requirement.';
    case 'form_param_format_invalid':
      return rawMessage || 'Please enter a valid email address.';
    case 'oauth_access_denied':
      return 'Google Sign-In was cancelled before granting access. Please try again.';
    case 'external_account_exists':
      return 'That Google account is already linked. Please continue with Google Sign-In or Email OTP.';
    case 'captcha_unavailable':
    case 'captcha_invalid':
      return 'Security verification could not complete. Please refresh and try again.';
    default:
      break;
  }

  return rawMessage || fallback;
}

export function findStaleSignUpFields(
  env: unknown,
  missingFields?: string[] | null
): string[] {
  if (!env || typeof env !== 'object' || !Array.isArray(missingFields) || missingFields.length === 0) {
    return [];
  }
  const record = env as Record<string, unknown>;
  const userSettings = (record.userSettings ?? record.user_settings) as
    | Record<string, unknown>
    | undefined;
  const attributes = userSettings?.attributes as Record<string, unknown> | undefined;
  if (!attributes) return [];

  const stale: string[] = [];
  for (const field of missingFields) {
    if (field === 'protect_check') continue;
    const camelField = field.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
    const attr = (attributes[field] ?? attributes[camelField]) as
      | Record<string, unknown>
      | undefined;
    if (attr && attr.required === false && attr.enabled === false) {
      stale.push(field);
    }
  }
  return stale;
}

export function describeSignUpBlocker(opts: {
  missingFields?: string[] | null;
  unverifiedFields?: string[] | null;
  externalAccountError?: unknown;
  firstFactorError?: unknown;
  fallback?: string;
}): string {
  const {
    missingFields = [],
    unverifiedFields = [],
    externalAccountError,
    firstFactorError,
    fallback = 'Additional verification is required to complete sign-up.',
  } = opts;

  if (externalAccountError) {
    const formatted = formatClerkAuthError(externalAccountError, '');
    if (formatted) return formatted;
  }
  if (firstFactorError) {
    const formatted = formatClerkAuthError(firstFactorError, '');
    if (formatted) return formatted;
  }
  if (missingFields && missingFields.length > 0) {
    const readable = missingFields.map((field) => {
      if (field === 'protect_check') return 'security verification';
      if (field === 'email_address') return 'email address';
      if (field === 'first_name') return 'first name';
      if (field === 'last_name') return 'last name';
      return field.replace(/_/g, ' ');
    });
    return `Could not finish sign-up: missing ${readable.join(', ')}.`;
  }
  if (unverifiedFields && unverifiedFields.length > 0) {
    return `Verification still pending for ${unverifiedFields.map((f) => f.replace(/_/g, ' ')).join(', ')}.`;
  }
  return fallback;
}


