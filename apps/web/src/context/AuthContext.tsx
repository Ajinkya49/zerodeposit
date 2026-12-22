"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiRequest, AppRole, AuthSession } from '../lib/apiClient';

interface AuthContextValue {
  session: AuthSession | null;
  isSigningOut: boolean;
  pendingInviteToken: string | null;
  setPendingInviteToken: (token: string | null) => void;
  signInAsPersona: (clerkUserId: string) => Promise<AuthSession>;
  signInWithGoogle: (params: { email: string; fullName?: string; role?: AppRole }) => Promise<AuthSession>;
  exchangeClerkSession: (clerkToken: string, role?: AppRole) => Promise<AuthSession>;
  registerClerkSignOut: (fn: (() => Promise<void>) | null) => void;
  verifyOtpAndSignIn: (params: {
    challengeId: string;
    phone: string;
    code: string;
    role?: AppRole;
    fullName?: string;
  }) => Promise<AuthSession>;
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
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(null);
  const clerkSignOutRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    const token = extractInitialInviteToken();
    if (token) {
      setPendingInviteToken((prev) => prev || token);
    }
  }, []);

  const registerClerkSignOut = useCallback((fn: (() => Promise<void>) | null) => {
    clerkSignOutRef.current = fn;
  }, []);

  const signInAsPersona = useCallback(async (clerkUserId: string) => {
    const res = await apiRequest<AuthSession>('/api/auth/clerk-bridge', {
      method: 'POST',
      body: { clerkUserId },
    });
    setSession(res);
    return res;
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

  const exchangeClerkSession = useCallback(async (clerkToken: string, role?: AppRole) => {
    const res = await apiRequest<AuthSession>('/api/auth/clerk-exchange', {
      method: 'POST',
      token: clerkToken,
      body: role ? { role } : {},
    });
    setSession(res);
    return res;
  }, []);

  const verifyOtpAndSignIn = useCallback(
    async (params: {
      challengeId: string;
      phone: string;
      code: string;
      role?: AppRole;
      fullName?: string;
    }) => {
      const res = await apiRequest<AuthSession>('/api/auth/otp/verify', {
        method: 'POST',
        body: params,
      });
      setSession(res);
      return res;
    },
    []
  );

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
    setIsSigningOut(true);
    setSession(null);
    const fn = clerkSignOutRef.current;
    if (fn) {
      void fn()
        .catch(() => {})
        .finally(() => setIsSigningOut(false));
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
        signInAsPersona,
        signInWithGoogle,
        exchangeClerkSession,
        registerClerkSignOut,
        verifyOtpAndSignIn,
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
