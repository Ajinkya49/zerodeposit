import { createContext, ReactNode, useContext, useEffect, useRef, useState } from 'react';
import {
  ClerkProvider,
  HandleSSOCallback,
  Show,
  useAuth as useClerkAuth,
  useClerk,
  UserButton,
  useSignIn,
  useSignUp,
} from '@clerk/react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildClerkSsoUrls,
  classifyClerkPostPopupState,
  detectEmbeddedIframe,
  isValidClerkPublishableKey,
} from '../utils/clerkOAuthFlow';
import { BrandLogo } from './BrandLogo';

interface ClerkAvailabilityContextValue {
  clerkEnabled: boolean;
  clerkLoading: boolean;
}

const ClerkAvailabilityContext = createContext<ClerkAvailabilityContextValue>({
  clerkEnabled: false,
  clerkLoading: false,
});

function getBuildTimePublishableKey(): string {
  const viteKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
  const nextKey = (import.meta.env as Record<string, unknown>).NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (isValidClerkPublishableKey(viteKey)) return viteKey.trim();
  if (isValidClerkPublishableKey(nextKey)) return nextKey.trim();
  return '';
}

function ClerkSessionSync({ onExchanged }: { onExchanged?: () => void }) {
  const { isLoaded, isSignedIn, getToken } = useClerkAuth();
  const { signOut: clerkSignOut } = useClerk();
  const { session, exchangeClerkSession, registerClerkSignOut } = useAuth();
  const [exchanging, setExchanging] = useState(false);

  useEffect(() => {
    registerClerkSignOut(() => clerkSignOut());
    return () => registerClerkSignOut(null);
  }, [clerkSignOut, registerClerkSignOut]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || session || exchanging) return;
    let active = true;
    setExchanging(true);
    getToken()
      .then((token) => {
        if (!token || !active) return null;
        return exchangeClerkSession(token);
      })
      .then((exchanged) => {
        if (exchanged && active) {
          onExchanged?.();
        }
      })
      .catch(() => {
        // Keep user on sign-in view if Clerk exchange fails
      })
      .finally(() => {
        if (active) setExchanging(false);
      });
    return () => {
      active = false;
    };
  }, [isLoaded, isSignedIn, session, exchanging, getToken, exchangeClerkSession, onExchanged]);

  return null;
}

export function ClerkAppWrapper({
  children,
  onClerkExchanged,
}: {
  children: ReactNode;
  onClerkExchanged?: () => void;
}) {
  const [publishableKey, setPublishableKey] = useState<string>(() =>
    getBuildTimePublishableKey()
  );
  const [clerkLoading, setClerkLoading] = useState<boolean>(() => !getBuildTimePublishableKey());

  useEffect(() => {
    if (publishableKey) {
      setClerkLoading(false);
      return;
    }
    let mounted = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { clerkPublishableKey?: string | null } | null) => {
        if (!mounted) return;
        if (data?.clerkPublishableKey && isValidClerkPublishableKey(data.clerkPublishableKey)) {
          setPublishableKey(data.clerkPublishableKey.trim());
        }
      })
      .catch(() => {
        // Non-fatal if health check unavailable during static render
      })
      .finally(() => {
        if (mounted) setClerkLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [publishableKey]);

  const clerkEnabled = Boolean(publishableKey);

  if (!clerkEnabled) {
    return (
      <ClerkAvailabilityContext.Provider value={{ clerkEnabled: false, clerkLoading }}>
        {children}
      </ClerkAvailabilityContext.Provider>
    );
  }

  return (
    <ClerkAvailabilityContext.Provider value={{ clerkEnabled: true, clerkLoading: false }}>
      <ClerkProvider publishableKey={publishableKey} afterSignOutUrl="/">
        <ClerkSessionSync onExchanged={onClerkExchanged} />
        {children}
      </ClerkProvider>
    </ClerkAvailabilityContext.Provider>
  );
}

function GoogleLogoSvg() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.19 14.97 0 12 0 7.39 0 3.41 2.67 1.48 6.55l3.68 2.84C6.02 6.84 8.76 5 12 5z"
      />
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.71 2.88c2.16-2 3.71-4.94 3.71-8.7z"
      />
      <path
        fill="#FBBC05"
        d="M5.16 14.61c-.22-.66-.35-1.36-.35-2.11s.13-1.45.35-2.11L1.48 7.55C.54 9.42 0 11.4 0 13.5c0 2.1.54 4.08 1.48 5.95l3.68-2.84z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.71-2.88c-1.07.72-2.44 1.16-4.22 1.16-3.24 0-5.98-1.84-6.84-4.39l-3.68 2.84C3.41 21.33 7.39 24 12 24z"
      />
    </svg>
  );
}

function ClerkGoogleOAuthInnerButton({
  disabled,
  onError,
  onSuccess,
}: {
  disabled?: boolean;
  onError: (msg: string) => void;
  onSuccess: () => void;
}) {
  const clerk = useClerk();
  const { signIn, fetchStatus } = useSignIn();
  const { signUp } = useSignUp();
  const { isSignedIn, getToken } = useClerkAuth();
  const { exchangeClerkSession } = useAuth();
  const [busy, setBusy] = useState(false);
  const [popupOpenWaiting, setPopupOpenWaiting] = useState(false);
  const [awaitingPopupFinalize, setAwaitingPopupFinalize] = useState(false);
  const finalizingRef = useRef(false);
  const reloadedOnceRef = useRef(false);
  const attemptIdRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      attemptIdRef.current += 1;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!awaitingPopupFinalize || finalizingRef.current) return;

    const clientSessionIds =
      clerk.client?.sessions?.map((s) => s.id).filter(Boolean) ?? [];
    const resolution = classifyClerkPostPopupState({
      isSignedIn: Boolean(isSignedIn),
      signInStatus: signIn?.status ?? null,
      signInTransferable: Boolean(signIn?.isTransferable),
      signInExistingSessionId: signIn?.existingSession?.sessionId ?? null,
      signUpStatus: signUp?.status ?? null,
      signUpTransferable: Boolean(signUp?.isTransferable),
      signUpExistingSessionId: signUp?.existingSession?.sessionId ?? null,
      clientSessionIds,
    });

    if (resolution === 'pending') {
      if (!reloadedOnceRef.current && clerk.client) {
        reloadedOnceRef.current = true;
        clerk.client.reload().catch(() => {
          // Non-fatal; safety timeout below recovers UI if session wasn't established
        });
      }
      return;
    }

    let cancelled = false;
    finalizingRef.current = true;

    (async () => {
      try {
        if (resolution === 'exchange_active_session') {
          const token = await getToken();
          if (!token) {
            throw new Error('Unable to retrieve Clerk session token after Google sign-in.');
          }
          await exchangeClerkSession(token);
          if (!cancelled) {
            setAwaitingPopupFinalize(false);
            setPopupOpenWaiting(false);
            setBusy(false);
            onSuccess();
          }
          return;
        }

        if (resolution === 'finalize_sign_in' && signIn) {
          const { error } = await signIn.finalize();
          if (error) {
            throw new Error(error.message || 'Unable to finalize Google sign-in.');
          }
          return;
        }

        if (resolution === 'transfer_to_sign_up' && signUp) {
          const { error } = await signUp.create({ transfer: true });
          if (error) {
            throw new Error(error.message || 'Unable to create Zero Deposit account via Google.');
          }
          return;
        }

        if (resolution === 'finalize_sign_up' && signUp) {
          const { error } = await signUp.finalize();
          if (error) {
            throw new Error(error.message || 'Unable to complete Google sign-up.');
          }
          return;
        }

        if (resolution === 'activate_existing_session') {
          const sessionId =
            signIn?.existingSession?.sessionId ||
            signUp?.existingSession?.sessionId ||
            clientSessionIds[clientSessionIds.length - 1];
          if (sessionId) {
            await clerk.setActive({ session: sessionId });
          }
          return;
        }

        if (resolution === 'needs_more_steps') {
          if (!cancelled) {
            setAwaitingPopupFinalize(false);
            setPopupOpenWaiting(false);
            setBusy(false);
            onError(
              'Additional verification is required on your Google/Clerk account to finish signing in.'
            );
          }
        }
      } catch (err) {
        if (!cancelled) {
          setAwaitingPopupFinalize(false);
          setPopupOpenWaiting(false);
          setBusy(false);
          onError(err instanceof Error ? err.message : 'Unable to finish Google Sign-In.');
        }
      } finally {
        finalizingRef.current = false;
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    awaitingPopupFinalize,
    clerk,
    signIn,
    signUp,
    isSignedIn,
    getToken,
    exchangeClerkSession,
    onSuccess,
    onError,
  ]);

  useEffect(() => {
    if (!awaitingPopupFinalize) return;
    const timeoutId = window.setTimeout(() => {
      if (!isSignedIn) {
        setAwaitingPopupFinalize(false);
        setPopupOpenWaiting(false);
        setBusy(false);
        onError('Google Sign-In did not return an active session. Please try again.');
      }
    }, 8000);
    return () => window.clearTimeout(timeoutId);
  }, [awaitingPopupFinalize, isSignedIn, onError]);

  const handleClick = async () => {
    if (disabled || fetchStatus === 'fetching') return;
    if (busy && !popupOpenWaiting) return;

    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }

    if (isSignedIn) {
      setBusy(true);
      setPopupOpenWaiting(false);
      try {
        const token = await getToken();
        if (token) {
          await exchangeClerkSession(token);
          onSuccess();
          return;
        }
      } catch (err) {
        onError(err instanceof Error ? err.message : 'Unable to verify Clerk session.');
        setBusy(false);
        return;
      }
    }

    if (!signIn) {
      onError('Clerk Google Sign-In is still initializing. Please try again in a moment.');
      return;
    }

    const inIframe = detectEmbeddedIframe();
    let popup: Window | null = null;

    if (inIframe) {
      // Google blocks OAuth pages inside cross-origin iframes (403 / X-Frame-Options).
      // Opening the popup synchronously inside the click handler lets Clerk Core 3 run
      // Google OAuth in a top-level window and post the result back via /popup-callback.
      popup = window.open(
        'about:blank',
        'zerodeposit_google_oauth',
        'width=540,height=680,menubar=no,toolbar=no,status=no,resizable=yes,scrollbars=yes'
      );
      if (!popup) {
        onError(
          'Pop-up blocked by your browser. Please allow pop-ups for Zero Deposit and click Continue with Google again.'
        );
        return;
      }
    }

    const thisAttempt = ++attemptIdRef.current;
    setBusy(true);
    setPopupOpenWaiting(false);
    setAwaitingPopupFinalize(false);
    reloadedOnceRef.current = false;

    if (popup) {
      retryTimerRef.current = window.setTimeout(() => {
        if (attemptIdRef.current === thisAttempt) {
          setPopupOpenWaiting(true);
        }
      }, 2000);
    }

    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const { redirectUrl, redirectCallbackUrl } = buildClerkSsoUrls(origin);

      if (!popup) {
        const { error } = await signIn.sso({
          strategy: 'oauth_google',
          redirectUrl,
          redirectCallbackUrl,
        });
        if (error) {
          onError(error.message || 'Unable to start Google Sign-In with Clerk.');
          setBusy(false);
        }
        return;
      }

      const { error } = await signIn.sso({
        popup,
        strategy: 'oauth_google',
        redirectUrl,
        redirectCallbackUrl,
      });

      if (attemptIdRef.current !== thisAttempt) {
        return;
      }

      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setPopupOpenWaiting(false);

      if (error) {
        onError(error.message || 'Unable to complete Google Sign-In with Clerk.');
        setBusy(false);
        return;
      }

      setAwaitingPopupFinalize(true);
    } catch (err) {
      if (attemptIdRef.current !== thisAttempt) {
        return;
      }
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setPopupOpenWaiting(false);
      onError(err instanceof Error ? err.message : 'Unable to start Google Sign-In with Clerk.');
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      disabled={disabled || (!popupOpenWaiting && (busy || fetchStatus === 'fetching'))}
      onClick={handleClick}
      className="w-full h-11 px-4 rounded border border-outline bg-surface hover:bg-surface-subtle text-on-surface font-label text-sm font-medium flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50 cursor-pointer interactive-press"
    >
      {busy && !popupOpenWaiting ? (
        <Loader2 className="w-4 h-4 animate-spin text-primary" aria-hidden="true" />
      ) : (
        <GoogleLogoSvg />
      )}
      <span>
        {popupOpenWaiting
          ? 'Continue with Google'
          : busy
            ? 'Signing in with Google...'
            : 'Continue with Google'}
      </span>
    </button>
  );
}

export function ClerkContinueWithGoogleButton({
  disabled,
  onError,
  onSuccess,
}: {
  disabled?: boolean;
  onError: (msg: string) => void;
  onSuccess: () => void;
}) {
  const { clerkEnabled, clerkLoading } = useContext(ClerkAvailabilityContext);

  if (clerkEnabled) {
    return (
      <ClerkGoogleOAuthInnerButton
        disabled={disabled}
        onError={onError}
        onSuccess={onSuccess}
      />
    );
  }

  return (
    <button
      type="button"
      disabled={disabled || clerkLoading}
      onClick={() =>
        onError(
          'Clerk Google Sign-In requires VITE_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY for Clerk app app_3NmvNqI9k5SMwC84A5b5Ru9iskL in your environment settings.'
        )
      }
      className="w-full h-11 px-4 rounded border border-outline bg-surface hover:bg-surface-subtle text-on-surface font-label text-sm font-medium flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50 cursor-pointer interactive-press"
    >
      <GoogleLogoSvg />
      <span>{clerkLoading ? 'Checking Clerk...' : 'Continue with Google'}</span>
    </button>
  );
}

export function ClerkSsoCallbackPage({
  onCompleted,
  onBackToSignIn,
}: {
  onCompleted: () => void;
  onBackToSignIn: () => void;
}) {
  const { clerkEnabled } = useContext(ClerkAvailabilityContext);
  const [exchangingSession, setExchangingSession] = useState(false);

  return (
    <div className="min-h-screen bg-background text-on-background flex flex-col items-center justify-center p-6">
      <div className="max-w-md w-full border border-outline rounded-lg bg-surface p-8 text-center space-y-4">
        <div className="flex justify-center">
          <BrandLogo variant="lockup" size="md" />
        </div>
        <h1 className="font-headline text-xl font-semibold text-on-surface">
          Completing Google Sign-In
        </h1>
        <p className="font-body text-sm text-on-surface-muted">
          {exchangingSession
            ? 'Finalizing your Zero Deposit workspace session...'
            : 'Verifying your Clerk session and loading your Zero Deposit workspace...'}
        </p>
        {clerkEnabled ? (
          <div className="py-2 flex flex-col items-center gap-3">
            <Loader2 className="w-5 h-5 animate-spin text-primary" aria-hidden="true" />
            <HandleSSOCallback
              navigateToApp={() => {
                setExchangingSession(true);
                onCompleted();
              }}
              navigateToSignIn={onBackToSignIn}
              navigateToSignUp={onBackToSignIn}
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={onBackToSignIn}
            className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep cursor-pointer"
          >
            Return to Sign-In
          </button>
        )}
      </div>
    </div>
  );
}

export function ClerkNavUserButton() {
  const { clerkEnabled } = useContext(ClerkAvailabilityContext);
  if (!clerkEnabled) return null;
  return (
    <Show when="signed-in">
      <UserButton />
    </Show>
  );
}
