import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import {
  AuthenticateWithRedirectCallback,
  ClerkProvider,
  useAuth as useClerkAuth,
  useSignIn,
} from '@clerk/clerk-react';
import { useAuth } from '../context/AuthContext';
import type { AppRole } from '../lib/apiClient';

function getEnvClerkPublishableKey(): string {
  const env = import.meta.env as Record<string, string | undefined>;
  const raw = env.VITE_CLERK_PUBLISHABLE_KEY || env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (typeof raw === 'string' && raw.trim().startsWith('pk_')) {
    return raw.trim();
  }
  return '';
}

const ClerkConfigContext = createContext<{
  publishableKey: string;
  resolved: boolean;
}>({
  publishableKey: getEnvClerkPublishableKey(),
  resolved: Boolean(getEnvClerkPublishableKey()),
});

export function useIsClerkLive(): boolean {
  const { publishableKey } = useContext(ClerkConfigContext);
  return publishableKey.startsWith('pk_');
}

export function ClerkRootWrapper({ children }: { children: ReactNode }) {
  const envKey = getEnvClerkPublishableKey();
  const [publishableKey, setPublishableKey] = useState<string>(envKey);
  const [resolved, setResolved] = useState<boolean>(Boolean(envKey));

  useEffect(() => {
    if (envKey) return;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { clerkPublishableKey?: string | null } | null) => {
        const runtimeKey = data?.clerkPublishableKey;
        if (typeof runtimeKey === 'string' && runtimeKey.startsWith('pk_')) {
          setPublishableKey(runtimeKey);
        }
      })
      .catch(() => {})
      .finally(() => setResolved(true));
  }, [envKey]);

  return (
    <ClerkConfigContext.Provider value={{ publishableKey, resolved }}>
      {publishableKey.startsWith('pk_') ? (
        <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
          {children}
        </ClerkProvider>
      ) : (
        children
      )}
    </ClerkConfigContext.Provider>
  );
}

export function ClerkSsoCallbackPage() {
  const isLive = useIsClerkLive();
  const { resolved } = useContext(ClerkConfigContext);

  if (!resolved) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-on-surface p-6 font-body text-sm">
        Completing Clerk Google sign-in...
      </div>
    );
  }
  if (!isLive) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-on-surface p-6 font-body text-sm">
        Clerk SSO callback requires VITE_CLERK_PUBLISHABLE_KEY to be configured.
      </div>
    );
  }
  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-on-surface p-6">
      <AuthenticateWithRedirectCallback
        signInFallbackRedirectUrl="/"
        signUpFallbackRedirectUrl="/"
      />
    </div>
  );
}

function ClerkSessionSyncInner({ onBridged }: { onBridged?: () => void }) {
  const { isLoaded, isSignedIn, getToken, signOut } = useClerkAuth();
  const { session, exchangeClerkSession, registerClerkSignOut } = useAuth();
  const exchangedRef = useRef(false);

  useEffect(() => {
    registerClerkSignOut(async () => {
      await signOut();
      exchangedRef.current = false;
    });
    return () => registerClerkSignOut(null);
  }, [registerClerkSignOut, signOut]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn) {
      exchangedRef.current = false;
      return;
    }
    if (session || exchangedRef.current) return;

    exchangedRef.current = true;
    const urlParams = new URLSearchParams(window.location.search);
    const roleParam = urlParams.get('clerk_role') as AppRole | null;

    getToken()
      .then(async (clerkToken) => {
        if (!clerkToken) {
          exchangedRef.current = false;
          return;
        }
        await exchangeClerkSession(clerkToken, roleParam || undefined);
        if (window.location.search.includes('clerk_role=')) {
          window.history.replaceState({}, '', '/');
        }
        onBridged?.();
      })
      .catch(() => {
        exchangedRef.current = false;
      });
  }, [isLoaded, isSignedIn, session, getToken, exchangeClerkSession, onBridged]);

  return null;
}

export function ClerkSessionSync({ onBridged }: { onBridged?: () => void }) {
  const isLive = useIsClerkLive();
  if (!isLive) return null;
  return <ClerkSessionSyncInner onBridged={onBridged} />;
}

export function ClerkGoogleSignInPanel({
  selectedRole,
  onChangeRole,
  onError,
}: {
  selectedRole: AppRole;
  onChangeRole: (role: AppRole) => void;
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
        <p className="font-semibold text-primary">Clerk Google OAuth Ready</p>
        <p className="text-on-surface-muted">
          Authenticates your Google account via Clerk, verifies the session token server-side, and bridges it to a row-level security JWT.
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
        className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer flex items-center justify-center gap-2.5"
      >
        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="currentColor"
            d="M21.35 11.1h-9.17v2.92h5.27c-.23 1.48-1.72 4.34-5.27 4.34-3.17 0-5.76-2.63-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 4.1 14.68 3.2 12.18 3.2 7.22 3.2 3.2 7.22 3.2 12.18s4.02 8.98 8.98 8.98c5.18 0 8.62-3.64 8.62-8.77 0-.59-.06-1.04-.15-1.29z"
          />
        </svg>
        <span>{busy ? 'Redirecting to Clerk Google...' : 'Continue with Google (Clerk)'}</span>
      </button>
    </div>
  );
}
