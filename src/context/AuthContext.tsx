import { createContext, ReactNode, useCallback, useContext, useRef, useState } from 'react';
import { apiRequest, AppRole, AuthSession } from '../lib/apiClient';

interface AuthContextValue {
  session: AuthSession | null;
  pendingInviteToken: string | null;
  setPendingInviteToken: (token: string | null) => void;
  signInWithGoogle: (params: { email: string; fullName?: string; role?: AppRole }) => Promise<AuthSession>;
  exchangeClerkSession: (clerkToken: string) => Promise<AuthSession>;
  registerClerkSignOut: (fn: (() => Promise<void>) | null) => void;
  switchRole: (role: AppRole) => Promise<void>;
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
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() =>
    extractInitialInviteToken()
  );
  const clerkSignOutRef = useRef<(() => Promise<void>) | null>(null);

  const registerClerkSignOut = useCallback((fn: (() => Promise<void>) | null) => {
    clerkSignOutRef.current = fn;
  }, []);

  const signInWithGoogle = useCallback(
    async (params: { email: string; fullName?: string; role?: AppRole }) => {
      const res = await apiRequest<AuthSession>('/api/auth/google', {
        method: 'POST',
        body: params,
      });
      setSession(res);
      return res;
    },
    []
  );

  const exchangeClerkSession = useCallback(async (clerkToken: string) => {
    const res = await apiRequest<AuthSession>('/api/auth/clerk-exchange', {
      method: 'POST',
      token: clerkToken,
      body: { clerkToken },
    });
    setSession(res);
    return res;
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

  const signOut = useCallback(() => {
    setSession(null);
    if (clerkSignOutRef.current) {
      clerkSignOutRef.current().catch(() => {
        // Ignore Clerk sign-out errors if session already expired
      });
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        session,
        pendingInviteToken,
        setPendingInviteToken,
        signInWithGoogle,
        exchangeClerkSession,
        registerClerkSignOut,
        switchRole,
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
