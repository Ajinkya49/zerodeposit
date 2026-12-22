import {
  createContext,
  FormEvent,
  ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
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
import { KeyRound, Loader2, Lock, Mail, RotateCcw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  buildClerkSsoUrls,
  classifyClerkPostPopupState,
  detectEmbeddedIframe,
  extractClerkParamsFromReturnUrl,
  formatClerkAuthError,
  isClerkIdentifierNotFound,
  isClerkPortalOrigin,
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
  const { session, isSigningOut, exchangeClerkSession, registerClerkSignOut } = useAuth();
  const [exchanging, setExchanging] = useState(false);

  useEffect(() => {
    registerClerkSignOut(() => clerkSignOut());
    return () => registerClerkSignOut(null);
  }, [clerkSignOut, registerClerkSignOut]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || session || isSigningOut || exchanging) return;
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
  }, [
    isLoaded,
    isSignedIn,
    session,
    isSigningOut,
    exchanging,
    getToken,
    exchangeClerkSession,
    onExchanged,
  ]);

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

interface CapturedPopupPayload {
  session?: string;
  return_url?: string;
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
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
  const attemptIdRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);
  const activeListenerRef = useRef<((e: MessageEvent) => void) | null>(null);

  useEffect(() => {
    return () => {
      attemptIdRef.current += 1;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (activeListenerRef.current) {
        window.removeEventListener('message', activeListenerRef.current);
        activeListenerRef.current = null;
      }
    };
  }, []);

  const exchangeCurrentSession = async (): Promise<boolean> => {
    const token = (await clerk.session?.getToken()) || (await getToken());
    if (!token) return false;
    await exchangeClerkSession(token);
    return true;
  };

  const resolvePopupCompletion = async (
    captured: CapturedPopupPayload | null,
    thisAttempt: number
  ) => {
    // 1. Direct session handed back by /popup-callback on Clerk Account Portal
    if (captured?.session) {
      await clerk.client?.reload().catch(() => {});
      await clerk.setActive({ session: captured.session });
      if (await exchangeCurrentSession()) return true;
    }

    // 2. return_url carrying created_session_id fallback
    const urlParams = extractClerkParamsFromReturnUrl(captured?.return_url);
    if (urlParams.createdSessionId) {
      await clerk.client?.reload().catch(() => {});
      await clerk.setActive({ session: urlParams.createdSessionId });
      if (await exchangeCurrentSession()) return true;
    }

    // 3. Deterministic sequential state resolution (no React useEffect race conditions)
    for (let cycle = 0; cycle < 5; cycle += 1) {
      if (attemptIdRef.current !== thisAttempt) return false;

      if (clerk.session) {
        if (await exchangeCurrentSession()) return true;
      }

      if (cycle === 0 || !clerk.session) {
        await clerk.client?.reload().catch(() => {});
      }

      const clientSignIn = clerk.client?.signIn;
      const clientSignUp = clerk.client?.signUp;
      const clientSessionIds =
        clerk.client?.sessions?.map((s) => s.id).filter(Boolean) ?? [];

      const effectiveSignInStatus = signIn?.status ?? clientSignIn?.status ?? null;
      const effectiveSignUpStatus = signUp?.status ?? clientSignUp?.status ?? null;
      const signInTransferable =
        Boolean(signIn?.isTransferable) ||
        clientSignIn?.firstFactorVerification?.status === 'transferable';
      const signUpTransferable =
        Boolean(signUp?.isTransferable) ||
        clientSignUp?.verifications?.externalAccount?.status === 'transferable';

      const resolution = classifyClerkPostPopupState({
        isSignedIn: Boolean(clerk.session),
        signInStatus: effectiveSignInStatus,
        signInTransferable,
        signInExistingSessionId: signIn?.existingSession?.sessionId ?? null,
        signUpStatus: effectiveSignUpStatus,
        signUpTransferable,
        signUpExistingSessionId: signUp?.existingSession?.sessionId ?? null,
        clientSessionIds,
      });

      if (resolution === 'exchange_active_session') {
        if (await exchangeCurrentSession()) return true;
      }

      if (resolution === 'finalize_sign_in') {
        if (signIn?.status === 'complete') {
          const { error } = await signIn.finalize();
          if (error) {
            throw new Error(formatClerkAuthError(error, 'Unable to finalize Google sign-in.'));
          }
        } else if (clientSignIn?.createdSessionId) {
          await clerk.setActive({ session: clientSignIn.createdSessionId });
        }
        if (await exchangeCurrentSession()) return true;
        await delay(150);
        continue;
      }

      if (resolution === 'transfer_to_sign_up' && signUp) {
        const { error: transferErr } = await signUp.create({ transfer: true });
        if (transferErr) {
          throw new Error(
            formatClerkAuthError(
              transferErr,
              'Unable to create your Zero Deposit account with Google.'
            )
          );
        }
        // Immediately reload and finalize within the exact same async chain!
        await clerk.client?.reload().catch(() => {});
        const createdId =
          signUp.createdSessionId || clerk.client?.signUp?.createdSessionId || null;
        if (signUp.status === 'complete') {
          const { error: finErr } = await signUp.finalize();
          if (finErr) {
            throw new Error(formatClerkAuthError(finErr, 'Unable to complete Google sign-up.'));
          }
        } else if (createdId) {
          await clerk.setActive({ session: createdId });
        } else if (clerk.client?.signUp?.status === 'missing_requirements') {
          const missing = clerk.client.signUp.missingFields || [];
          throw new Error(
            `Additional account details required (${missing.join(', ')}) to complete Google sign-up.`
          );
        }
        if (await exchangeCurrentSession()) return true;
        await delay(150);
        continue;
      }

      if (signUpTransferable && signIn) {
        const { error: transferErr } = await signIn.create({ transfer: true });
        if (transferErr) {
          throw new Error(
            formatClerkAuthError(transferErr, 'Unable to link your existing Google account.')
          );
        }
        await clerk.client?.reload().catch(() => {});
        if (signIn.status === 'complete') {
          const { error: finErr } = await signIn.finalize();
          if (finErr) {
            throw new Error(formatClerkAuthError(finErr, 'Unable to finalize Google sign-in.'));
          }
        }
        if (await exchangeCurrentSession()) return true;
        await delay(150);
        continue;
      }

      if (resolution === 'finalize_sign_up') {
        if (signUp?.status === 'complete') {
          const { error } = await signUp.finalize();
          if (error) {
            throw new Error(formatClerkAuthError(error, 'Unable to complete Google sign-up.'));
          }
        } else if (clientSignUp?.createdSessionId) {
          await clerk.setActive({ session: clientSignUp.createdSessionId });
        }
        if (await exchangeCurrentSession()) return true;
        await delay(150);
        continue;
      }

      if (resolution === 'activate_existing_session') {
        const sessionId =
          signIn?.existingSession?.sessionId ||
          signUp?.existingSession?.sessionId ||
          clientSessionIds[clientSessionIds.length - 1];
        if (sessionId) {
          await clerk.setActive({ session: sessionId });
          if (await exchangeCurrentSession()) return true;
        }
      }

      if (resolution === 'needs_more_steps') {
        const missing = clientSignUp?.missingFields?.join(', ');
        throw new Error(
          missing
            ? `Your Clerk sign-up requires additional fields (${missing}) after Google authentication.`
            : 'Additional verification is required on your Google/Clerk account to finish signing in.'
        );
      }

      await delay(250);
    }

    return false;
  };

  const handleClick = async () => {
    if (disabled || fetchStatus === 'fetching') return;
    if (busy && !popupOpenWaiting) return;

    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (activeListenerRef.current) {
      window.removeEventListener('message', activeListenerRef.current);
      activeListenerRef.current = null;
    }

    if (isSignedIn || clerk.session) {
      setBusy(true);
      setPopupOpenWaiting(false);
      try {
        if (await exchangeCurrentSession()) {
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

    let capturedPopup: CapturedPopupPayload | null = null;
    const messageHandler = (event: MessageEvent) => {
      if (attemptIdRef.current !== thisAttempt) return;
      if (!isClerkPortalOrigin(event.origin, clerk.frontendApi)) return;
      if (event.data && typeof event.data === 'object') {
        const data = event.data as Record<string, unknown>;
        if (typeof data.session === 'string' || typeof data.return_url === 'string') {
          capturedPopup = {
            session: typeof data.session === 'string' ? data.session : undefined,
            return_url: typeof data.return_url === 'string' ? data.return_url : undefined,
          };
        }
      }
    };
    activeListenerRef.current = messageHandler;
    window.addEventListener('message', messageHandler);

    if (popup) {
      retryTimerRef.current = window.setTimeout(() => {
        if (attemptIdRef.current === thisAttempt) {
          setPopupOpenWaiting(true);
        }
      }, 1800);
    }

    try {
      // Wipe any stale signIn/signUp attempt (e.g. a prior email OTP attempt) so signIn.sso always starts fresh
      await signIn.reset().catch(() => {});
      await signUp?.reset().catch(() => {});

      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const { redirectUrl, redirectCallbackUrl } = buildClerkSsoUrls(origin);

      if (!popup) {
        const { error } = await signIn.sso({
          strategy: 'oauth_google',
          redirectUrl,
          redirectCallbackUrl,
        });
        if (error) {
          onError(formatClerkAuthError(error, 'Unable to start Google Sign-In with Clerk.'));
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
        onError(formatClerkAuthError(error, 'Unable to complete Google Sign-In with Clerk.'));
        setBusy(false);
        return;
      }

      const completed = await resolvePopupCompletion(capturedPopup, thisAttempt);
      if (attemptIdRef.current !== thisAttempt) return;

      if (completed) {
        setBusy(false);
        onSuccess();
      } else {
        setBusy(false);
        onError('Google Sign-In did not return an active session. Please click Continue with Google to try again.');
      }
    } catch (err) {
      if (attemptIdRef.current !== thisAttempt) {
        return;
      }
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      setPopupOpenWaiting(false);
      onError(formatClerkAuthError(err, 'Unable to start Google Sign-In with Clerk.'));
      setBusy(false);
    } finally {
      if (activeListenerRef.current === messageHandler) {
        window.removeEventListener('message', messageHandler);
        activeListenerRef.current = null;
      }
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
          'Clerk Google Sign-In requires VITE_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY in your environment settings.'
        )
      }
      className="w-full h-11 px-4 rounded border border-outline bg-surface hover:bg-surface-subtle text-on-surface font-label text-sm font-medium flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50 cursor-pointer interactive-press"
    >
      <GoogleLogoSvg />
      <span>{clerkLoading ? 'Checking Clerk...' : 'Continue with Google'}</span>
    </button>
  );
}

type EmailOtpStage = 'email' | 'otp' | 'set_password';
type EmailOtpMode = 'sign_in' | 'sign_up';

function ClerkEmailOtpInnerForm({
  disabled,
  onError,
  onClearError,
  onSuccess,
}: {
  disabled?: boolean;
  onError: (msg: string) => void;
  onClearError: () => void;
  onSuccess: () => void;
}) {
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { isSignedIn, getToken } = useClerkAuth();
  const { exchangeClerkSession } = useAuth();

  const [stage, setStage] = useState<EmailOtpStage>('email');
  const [mode, setMode] = useState<EmailOtpMode>('sign_in');
  const [emailInput, setEmailInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  const finishExchange = async () => {
    await clerk.client?.reload().catch(() => {});
    const token = (await clerk.session?.getToken()) || (await getToken());
    if (!token) {
      throw new Error('Clerk verified your email but did not issue a session token. Please try again.');
    }
    await exchangeClerkSession(token);
    onSuccess();
  };

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    onClearError();

    const cleanEmail = emailInput.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      onError('Please enter a valid email address.');
      return;
    }

    if (isSignedIn || clerk.session) {
      setSubmitting(true);
      try {
        await finishExchange();
        return;
      } catch (err) {
        onError(formatClerkAuthError(err, 'Unable to resume your session.'));
        setSubmitting(false);
        return;
      }
    }

    if (!signIn || !signUp) {
      onError('Email verification service is still loading. Please try again in a moment.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn.reset().catch(() => {});
      await signUp.reset().catch(() => {});

      const createSignInRes = await signIn.create({ identifier: cleanEmail });

      if (!createSignInRes.error) {
        if (signIn.status === 'complete') {
          await signIn.finalize();
          await finishExchange();
          return;
        }

        const sendRes = await signIn.emailCode.sendCode();
        if (sendRes.error) {
          onError(formatClerkAuthError(sendRes.error, 'Unable to send OTP to your email address.'));
          return;
        }
        setMode('sign_in');
        setOtpInput('');
        setResendCooldown(30);
        setStage('otp');
        return;
      }

      if (isClerkIdentifierNotFound(createSignInRes.error)) {
        const createSignUpRes = await signUp.create({ emailAddress: cleanEmail });
        if (createSignUpRes.error) {
          onError(
            formatClerkAuthError(
              createSignUpRes.error,
              'Unable to register this email address for verification.'
            )
          );
          return;
        }

        const sendSignUpRes = await signUp.verifications.sendEmailCode();
        if (sendSignUpRes.error) {
          onError(
            formatClerkAuthError(
              sendSignUpRes.error,
              'Unable to send OTP to your email address.'
            )
          );
          return;
        }

        setMode('sign_up');
        setOtpInput('');
        setResendCooldown(30);
        setStage('otp');
        return;
      }

      onError(formatClerkAuthError(createSignInRes.error, 'Unable to start email verification.'));
    } catch (err) {
      onError(formatClerkAuthError(err, 'Unable to send verification code.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    onClearError();

    const code = otpInput.replace(/\s+/g, '').trim();
    if (!/^\d{6}$/.test(code)) {
      onError('Enter the 6-digit verification code sent to your email.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'sign_in' && signIn) {
        const verifyRes = await signIn.emailCode.verifyCode({ code });
        if (verifyRes.error) {
          onError(formatClerkAuthError(verifyRes.error, 'Invalid verification code.'));
          return;
        }
        await clerk.client?.reload().catch(() => {});
        if (signIn.status === 'complete' || clerk.client?.signIn?.status === 'complete') {
          const finRes = await signIn.finalize();
          if (finRes.error) {
            onError(formatClerkAuthError(finRes.error, 'Unable to finalize sign-in.'));
            return;
          }
          await finishExchange();
          return;
        }
        if (signIn.createdSessionId || clerk.client?.signIn?.createdSessionId) {
          const sid = signIn.createdSessionId || clerk.client?.signIn?.createdSessionId;
          if (sid) await clerk.setActive({ session: sid });
          await finishExchange();
          return;
        }
        onError('Additional verification is required to sign in to this account.');
        return;
      }

      if (mode === 'sign_up' && signUp) {
        const verifyRes = await signUp.verifications.verifyEmailCode({ code });
        if (verifyRes.error) {
          onError(formatClerkAuthError(verifyRes.error, 'Invalid verification code.'));
          return;
        }
        await clerk.client?.reload().catch(() => {});

        const currentStatus = signUp.status || clerk.client?.signUp?.status;
        if (currentStatus === 'complete') {
          const finRes = await signUp.finalize();
          if (finRes.error) {
            onError(formatClerkAuthError(finRes.error, 'Unable to finalize account setup.'));
            return;
          }
          await finishExchange();
          return;
        }

        const missingFields = signUp.missingFields || clerk.client?.signUp?.missingFields || [];
        if (currentStatus === 'missing_requirements' && missingFields.includes('password')) {
          setPasswordInput('');
          setStage('set_password');
          return;
        }

        const createdId = signUp.createdSessionId || clerk.client?.signUp?.createdSessionId;
        if (createdId) {
          await clerk.setActive({ session: createdId });
          await finishExchange();
          return;
        }

        onError(
          missingFields.length > 0
            ? `Email verified, but additional required fields are needed (${missingFields.join(', ')}).`
            : 'Unable to complete sign-up after email verification.'
        );
      }
    } catch (err) {
      onError(formatClerkAuthError(err, 'Unable to verify code.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetPassword = async (e: FormEvent) => {
    e.preventDefault();
    onClearError();

    if (passwordInput.length < 8) {
      onError('Password must be at least 8 characters long.');
      return;
    }
    if (!signUp) {
      onError('Sign-up session expired. Please restart with your email address.');
      setStage('email');
      return;
    }

    setSubmitting(true);
    try {
      const updateRes = await signUp.update({ password: passwordInput });
      if (updateRes.error) {
        onError(formatClerkAuthError(updateRes.error, 'Unable to save account password.'));
        return;
      }
      await clerk.client?.reload().catch(() => {});
      if (signUp.status === 'complete' || clerk.client?.signUp?.status === 'complete') {
        const finRes = await signUp.finalize();
        if (finRes.error) {
          onError(formatClerkAuthError(finRes.error, 'Unable to finalize account setup.'));
          return;
        }
        await finishExchange();
        return;
      }
      onError('Unable to finish account setup. Please try again.');
    } catch (err) {
      onError(formatClerkAuthError(err, 'Unable to save account password.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendCode = async () => {
    if (submitting || resendCooldown > 0) return;
    onClearError();
    setSubmitting(true);
    try {
      const res =
        mode === 'sign_in'
          ? await signIn?.emailCode.sendCode()
          : await signUp?.verifications.sendEmailCode();
      if (res?.error) {
        onError(formatClerkAuthError(res.error, 'Unable to resend verification code.'));
        return;
      }
      setResendCooldown(30);
    } catch (err) {
      onError(formatClerkAuthError(err, 'Unable to resend verification code.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (stage === 'otp') {
    return (
      <form onSubmit={handleVerifyOtp} className="flex flex-col gap-3.5">
        <div className="p-3 rounded border border-primary/25 bg-primary-soft/60 text-xs text-on-surface">
          <p className="font-medium">Verification code sent to your inbox</p>
          <p className="text-on-surface-muted mt-0.5 break-all">{emailInput.trim().toLowerCase()}</p>
        </div>

        <div>
          <label
            htmlFor="email-otp-code"
            className="block font-label text-xs font-medium text-on-surface mb-1.5"
          >
            6-digit email OTP
          </label>
          <div className="relative">
            <KeyRound
              className="w-4 h-4 text-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="email-otp-code"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              required
              autoFocus
              autoComplete="one-time-code"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full h-11 pl-9 pr-3 rounded border border-outline bg-surface font-mono tracking-[0.25em] text-base text-on-surface focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={disabled || submitting}
          className="w-full h-11 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press flex items-center justify-center gap-2"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>{submitting ? 'Verifying OTP...' : 'Verify OTP & Continue'}</span>
        </button>

        <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
          <button
            type="button"
            disabled={submitting || resendCooldown > 0}
            onClick={handleResendCode}
            className="inline-flex items-center gap-1.5 text-primary hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : 'Resend code'}
            </span>
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              onClearError();
              setOtpInput('');
              setStage('email');
            }}
            className="text-on-surface-muted hover:text-on-surface cursor-pointer"
          >
            Change email
          </button>
        </div>
      </form>
    );
  }

  if (stage === 'set_password') {
    return (
      <form onSubmit={handleSetPassword} className="flex flex-col gap-3.5">
        <div className="p-3 rounded border border-primary/25 bg-primary-soft/60 text-xs text-on-surface">
          <p className="font-medium">Email verified</p>
          <p className="text-on-surface-muted mt-0.5">
            Set a password for your new Zero Deposit account to finish signing in.
          </p>
        </div>

        <div>
          <label
            htmlFor="new-account-password"
            className="block font-label text-xs font-medium text-on-surface mb-1.5"
          >
            Create password (min 8 characters)
          </label>
          <div className="relative">
            <Lock
              className="w-4 h-4 text-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="new-account-password"
              type="password"
              minLength={8}
              required
              autoFocus
              autoComplete="new-password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="••••••••"
              className="w-full h-11 pl-9 pr-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={disabled || submitting}
          className="w-full h-11 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press flex items-center justify-center gap-2"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>{submitting ? 'Creating account...' : 'Finish Sign-In'}</span>
        </button>
      </form>
    );
  }

  return (
    <form onSubmit={handleSendOtp} className="flex flex-col gap-3.5">
      <div>
        <label
          htmlFor="email-address"
          className="block font-label text-xs font-medium text-on-surface mb-1.5"
        >
          Email address
        </label>
        <div className="relative">
          <Mail
            className="w-4 h-4 text-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="email-address"
            type="email"
            required
            autoComplete="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="name@gmail.com"
            className="w-full h-11 pl-9 pr-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
          />
        </div>
        <p className="mt-1.5 text-xs text-on-surface-muted">
          We&apos;ll send a 6-digit OTP to your email address via Clerk.
        </p>
      </div>

      <div id="clerk-captcha" className="min-h-1" />

      <button
        type="submit"
        disabled={disabled || submitting}
        className="w-full h-11 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press flex items-center justify-center gap-2"
      >
        {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
        <span>{submitting ? 'Sending OTP...' : 'Continue with Email'}</span>
      </button>
    </form>
  );
}

export function ClerkEmailOtpForm({
  disabled,
  onError,
  onClearError,
  onSuccess,
}: {
  disabled?: boolean;
  onError: (msg: string) => void;
  onClearError: () => void;
  onSuccess: () => void;
}) {
  const { clerkEnabled, clerkLoading } = useContext(ClerkAvailabilityContext);

  if (clerkEnabled) {
    return (
      <ClerkEmailOtpInnerForm
        disabled={disabled}
        onError={onError}
        onClearError={onClearError}
        onSuccess={onSuccess}
      />
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onError(
          'Clerk Email OTP requires VITE_CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY in your environment settings.'
        );
      }}
      className="flex flex-col gap-3.5"
    >
      <div>
        <label
          htmlFor="email-address"
          className="block font-label text-xs font-medium text-on-surface mb-1.5"
        >
          Email address
        </label>
        <div className="relative">
          <Mail
            className="w-4 h-4 text-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="email-address"
            type="email"
            required
            placeholder="name@gmail.com"
            className="w-full h-11 pl-9 pr-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
          />
        </div>
      </div>
      <button
        type="submit"
        disabled={disabled || clerkLoading}
        className="w-full h-11 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press"
      >
        {clerkLoading ? 'Checking Clerk...' : 'Continue with Email'}
      </button>
    </form>
  );
}

export function ClerkSsoCallbackPage({
  onCompleted,
  onBackToSignIn,
}: {
  onCompleted: () => void;
  onBackToSignIn: (reason?: string) => void;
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
              navigateToSignIn={() =>
                onBackToSignIn(
                  'Additional verification was needed to complete Google Sign-In. Please try again.'
                )
              }
              navigateToSignUp={() =>
                onBackToSignIn(
                  'Could not finalize Google Sign-Up automatically. Please try signing in with Email OTP or Google again.'
                )
              }
            />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => onBackToSignIn()}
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
