'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth as useClerkAuth, useSignIn } from '@clerk/nextjs';
import { useAuth } from '../context/AuthContext';
import type { AppRole } from '../lib/apiClient';

function hasClerkKey(): boolean {
  const key = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || '';
  return key.startsWith('pk_');
}

export function useClerkStatus(): { isLive: boolean; resolved: boolean } {
  return { isLive: hasClerkKey(), resolved: true };
}

export function useIsClerkLive(): boolean {
  return hasClerkKey();
}

function ClerkSessionSyncInner({ onBridged }: { onBridged?: () => void }) {
  const { isLoaded, isSignedIn, getToken, signOut } = useClerkAuth();
  const { session, isSigningOut, exchangeClerkSession, registerClerkSignOut } = useAuth();
  const exchangedRef = useRef(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    registerClerkSignOut(async () => {
      exchangedRef.current = false;
      setSyncError(null);
      await signOut();
    });
    return () => registerClerkSignOut(null);
  }, [registerClerkSignOut, signOut]);

  useEffect(() => {
    if (!isLoaded || isSigningOut) return;
    if (!isSignedIn) {
      exchangedRef.current = false;
      setSyncError(null);
      return;
    }
    if (session || exchangedRef.current) return;

    exchangedRef.current = true;
    const urlParams = new URLSearchParams(window.location.search);
    const roleParam = urlParams.get('clerk_role') as AppRole | null;

    getToken({ skipCache: retryTick > 0 })
      .then(async (clerkToken) => {
        if (!clerkToken) {
          exchangedRef.current = false;
          setSyncError('Clerk session token was empty. Click Retry to sync your session.');
          return;
        }
        await exchangeClerkSession(clerkToken, roleParam || undefined);
        setSyncError(null);
        if (window.location.search.includes('clerk_role=')) {
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('clerk_role');
          window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}`);
        }
        onBridged?.();
      })
      .catch((err) => {
        setSyncError(
          err instanceof Error ? err.message : 'Unable to bridge Clerk session with FastAPI backend.'
        );
      });
  }, [isLoaded, isSignedIn, isSigningOut, session, getToken, exchangeClerkSession, onBridged, retryTick]);

  if (!syncError) return null;

  return (
    <div
      role="alert"
      className="fixed bottom-4 right-4 z-50 max-w-md rounded-lg border border-error/40 bg-surface p-4 shadow-lg text-xs text-on-surface space-y-2"
    >
      <p className="font-semibold text-error">Clerk Session Sync Failed</p>
      <p className="text-on-surface-muted">{syncError}</p>
      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            exchangedRef.current = false;
            setSyncError(null);
            setRetryTick((t) => t + 1);
          }}
          className="h-8 px-3 rounded bg-primary text-on-primary font-medium hover:bg-primary-deep cursor-pointer"
        >
          Retry
        </button>
        <button
          type="button"
          onClick={() => {
            exchangedRef.current = false;
            setSyncError(null);
            void signOut().catch(() => {});
          }}
          className="h-8 px-3 rounded border border-outline bg-surface text-on-surface hover:bg-surface-subtle cursor-pointer"
        >
          Sign out of Clerk
        </button>
      </div>
    </div>
  );
}

export function ClerkSessionSync({ onBridged }: { onBridged?: () => void }) {
  if (!hasClerkKey()) return null;
  return <ClerkSessionSyncInner onBridged={onBridged} />;
}

export function ClerkGoogleSignInPanel({
  selectedRole,
  onChangeRole,
  onSuccess,
  onError,
}: {
  selectedRole: AppRole;
  onChangeRole: (role: AppRole) => void;
  onSuccess?: () => void;
  onError: (msg: string) => void;
}) {
  const { isLoaded, signIn } = useSignIn();
  const { isSignedIn, getToken } = useClerkAuth();
  const { exchangeClerkSession } = useAuth();
  const [busy, setBusy] = useState(false);

  const handleContinueWithGoogle = async () => {
    if (!isLoaded) return;
    setBusy(true);
    try {
      if (isSignedIn) {
        const token = await getToken();
        if (token) {
          await exchangeClerkSession(token, selectedRole);
          onSuccess?.();
          return;
        }
      }
      if (!signIn) {
        onError('Clerk sign-in client is not ready yet.');
        setBusy(false);
        return;
      }
      await signIn.authenticateWithRedirect({
        strategy: 'oauth_google',
        redirectUrl: `${window.location.origin}/sso-callback`,
        redirectUrlComplete: `${window.location.origin}/?clerk_role=${encodeURIComponent(selectedRole)}`,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to start Clerk Google OAuth.');
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="p-3.5 rounded border border-primary/30 bg-primary-soft/50 text-xs text-on-surface space-y-1">
        <p className="font-semibold text-primary">Continue with Google (@clerk/nextjs Active)</p>
        <p className="text-on-surface-muted">
          Authenticates your Google account via Clerk, verifies the session token on FastAPI, and bridges it to a role-scoped JWT.
        </p>
      </div>

      <div>
        <label htmlFor="clerk-google-role" className="block font-label text-xs font-medium text-on-surface mb-1.5">
          Account role (for first-time sign-in)
        </label>
        <select
          id="clerk-google-role"
          value={selectedRole}
          onChange={(e) => onChangeRole(e.target.value as AppRole)}
          className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
        >
          <option value="tenant">Tenant</option>
          <option value="landlord">Landlord</option>
          <option value="broker">Broker</option>
        </select>
      </div>

      <button
        type="button"
        disabled={!isLoaded || busy}
        onClick={handleContinueWithGoogle}
        className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-2.5 interactive-press"
      >
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M21.35 11.1h-9.17v2.92h5.27c-.23 1.48-1.72 4.34-5.27 4.34-3.17 0-5.76-2.63-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.68 3.2 12.18 3.2 7.22 3.2 3.2 7.22 3.2 12.18s4.02 8.98 8.98 8.98c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.15-1.29z"
          />
        </svg>
        <span>
          {!isLoaded
            ? 'Loading Clerk Google...'
            : busy
              ? 'Redirecting to Google...'
              : 'Continue with Google'}
        </span>
      </button>
    </div>
  );
}
