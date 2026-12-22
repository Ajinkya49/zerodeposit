import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { apiRequest, AppRole, AuthSession } from '../lib/apiClient';

interface AuthContextValue {
  session: AuthSession | null;
  isSigningOut: boolean;
  pendingInviteToken: string | null;
  setPendingInviteToken: (token: string | null) => void;
  signInWithGoogle: (params: { email: string; fullName?: string; role?: AppRole }) => Promise<AuthSession>;
  exchangeClerkSession: (clerkToken: string) => Promise<AuthSession>;
  registerClerkSignOut: (fn: (() => Promise<void>) | null) => void;
  switchRole: (role: AppRole) => Promise<void>;
  switchWorkspaceRole: (role: AppRole) => Promise<void>;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function extractInitialInviteToken(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const queryInvite = params.get('invite');
  if (queryInvite) return queryInvite;

  const match = window.location.pathname.match(/^\/invite\/([A-Za-z0-9_-]+)$/);
  return match ? match[1] : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Bearer JWT held strictly in React memory (never persisted in localStorage/sessionStorage)
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() =>
    extractInitialInviteToken()
  );
  const clerkSignOutRef = useRef<(() => Promise<void>) | null>(null);
  const inFlightExchangeRef = useRef<Promise<AuthSession> | null>(null);

  const registerClerkSignOut = useCallback((fn: (() => Promise<void>) | null) => {
    clerkSignOutRef.current = fn;
  }, []);

  const signInWithGoogle = useCallback(
    async (params: { email: string; fullName?: string; role?: AppRole }) => {
      const res = await apiRequest<AuthSession>('/api/auth/google', {
        method: 'POST',
        body: params,
      });
      setIsSigningOut(false);
      setSession(res);
      return res;
    },
    []
  );

  const exchangeClerkSession = useCallback(async (clerkToken: string) => {
    if (inFlightExchangeRef.current) {
      return inFlightExchangeRef.current;
    }
    const promise = apiRequest<AuthSession>('/api/auth/clerk-exchange', {
      method: 'POST',
      token: clerkToken,
      body: { clerkToken },
    })
      .then((res) => {
        setIsSigningOut(false);
        setSession(res);
        return res;
      })
      .finally(() => {
        inFlightExchangeRef.current = null;
      });
    inFlightExchangeRef.current = promise;
    return promise;
  }, []);

  const switchRole = useCallback(
    async (role: AppRole) => {
      if (!session) return;
      const res = await apiRequest<AuthSession>('/api/auth/switch-role', {
        method: 'POST',
        token: session.token,
        body: { role },
      });
      setSession(res);
    },
    [session]
  );

  const switchWorkspaceRole = useCallback(
    async (role: AppRole) => {
      if (!session) return;
      const endpoint = session.user.auth_provider.startsWith('clerk_')
        ? '/api/auth/workspace-role'
        : '/api/auth/switch-role';
      const res = await apiRequest<AuthSession>(endpoint, {
        method: 'POST',
        token: session.token,
        body: { role },
      });
      setSession(res);
    },
    [session]
  );

  const signOut = useCallback(() => {
    setIsSigningOut(true);
    setSession(null);
    const fn = clerkSignOutRef.current;
    if (fn) {
      fn()
        .catch(() => {
          // Ignore Clerk sign-out errors if session already expired
        })
        .finally(() => {
          setIsSigningOut(false);
        });
    } else {
      setIsSigningOut(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        isSigningOut,
        pendingInviteToken,
        setPendingInviteToken,
        signInWithGoogle,
        exchangeClerkSession,
        registerClerkSignOut,
        switchRole,
        switchWorkspaceRole,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
