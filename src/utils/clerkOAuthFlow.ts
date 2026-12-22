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
