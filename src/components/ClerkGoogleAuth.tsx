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
  describeSignUpBlocker,
  detectEmbeddedIframe,
  extractClerkParamsFromReturnUrl,
  findStaleSignUpFields,
  formatClerkAuthError,
  isClerkIdentifierNotFound,
  isClerkPortalOrigin,
  isValidClerkPublishableKey,
  parseMinPasswordLength,
} from '../utils/clerkOAuthFlow';
import { BrandLogo } from './BrandLogo';

const CLERK_OAUTH_BROADCAST_CHANNEL = 'zerodeposit_clerk_oauth';

interface ClerkAvailabilityContextValue {
  clerkEnabled: boolean;
  clerkLoading: boolean;
}

const ClerkAvailabilityContext = createContext<ClerkAvailabilityContextValue>({
  clerkEnabled: false,
  clerkLoading: false,
});

interface ClerkInternalClientSurface {
  frontendApi?: string;
  session?: { id: string; getToken: () => Promise<string | null> } | null;
  __internal_environment?: unknown;
  __internal_resolvePendingProtectCheck?: (flow?: 'signIn' | 'signUp') => Promise<void>;
  client?: {
    reload: () => Promise<unknown>;
    sessions?: Array<{ id: string }>;
    signIn?: {
      status?: string | null;
      createdSessionId?: string | null;
      firstFactorVerification?: { status?: string | null; error?: unknown } | null;
      __internal_future?: ReturnType<typeof useSignIn>['signIn'];
    };
    signUp?: {
      id?: string;
      status?: string | null;
      createdSessionId?: string | null;
      missingFields?: string[];
      unverifiedFields?: string[];
      verifications?: {
        externalAccount?: { status?: string | null; error?: unknown } | null;
      } | null;
      __internal_future?: ReturnType<typeof useSignUp>['signUp'];
    };
  };
  setActive: (params: { session: string | null }) => Promise<void>;
}

function getBuildTimePublishableKey(): string {
  const viteKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
  const nextKey = (import.meta.env as Record<string, unknown>).NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  if (isValidClerkPublishableKey(viteKey)) return viteKey.trim();
  if (isValidClerkPublishableKey(nextKey)) return nextKey.trim();
  return '';
}

function getLiveFutureSignIn(
  clerk: unknown,
  fallback: ReturnType<typeof useSignIn>['signIn']
) {
  const c = clerk as ClerkInternalClientSurface | null | undefined;
  return c?.client?.signIn?.__internal_future ?? fallback;
}

function getLiveFutureSignUp(
  clerk: unknown,
  fallback: ReturnType<typeof useSignUp>['signUp']
) {
  const c = clerk as ClerkInternalClientSurface | null | undefined;
  return c?.client?.signUp?.__internal_future ?? fallback;
}

function getClerkEnvironment(clerk: unknown): unknown {
  return (clerk as ClerkInternalClientSurface | null | undefined)?.__internal_environment;
}

function formatStaleSignUpRecoveryMessage(staleFields: string[], actionLabel: string): string {
  const readable = staleFields.map((f) => f.replace(/_/g, ' ')).join(', ');
  return `Cleared an older incomplete sign-up that referenced disabled fields (${readable}). Please ${actionLabel} again.`;
}

async function resolvePendingProtectCheckSafe(
  clerk: unknown,
  flow?: 'signIn' | 'signUp'
): Promise<void> {
  const c = clerk as ClerkInternalClientSurface | null | undefined;
  if (typeof c?.__internal_resolvePendingProtectCheck === 'function') {
    await c.__internal_resolvePendingProtectCheck(flow);
  }
}

function isPopupOAuthWindow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.opener && window.opener !== window);
  } catch {
    return false;
  }
}

function postOAuthResultToOpener(payload: {
  type: 'zerodeposit:clerk-sso-result';
  status: 'complete' | 'error';
  sessionId?: string | null;
  error?: string;
}) {
  if (typeof window === 'undefined') return;
  try {
    if (window.opener && window.opener !== window) {
      window.opener.postMessage(payload, window.location.origin);
    }
  } catch {
    // Opener may be closed or cross-origin
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CLERK_OAUTH_BROADCAST_CHANNEL);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // BroadcastChannel unavailable
  }
}

function ClerkSessionSync({ onExchanged }: { onExchanged?: () => void }) {
  const { isLoaded, isSignedIn, getToken } = useClerkAuth();
  const clerk = useClerk();
  const { signOut: clerkSignOut } = clerk;
  const { session, isSigningOut, exchangeClerkSession, registerClerkSignOut } = useAuth();
  const exchangingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    registerClerkSignOut(() => clerkSignOut());
    return () => registerClerkSignOut(null);
  }, [clerkSignOut, registerClerkSignOut]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || session || isSigningOut || exchangingRef.current) return;
    // Never exchange sessions inside an auxiliary SSO popup window
    if (isPopupOAuthWindow() && window.location.pathname === '/sso-callback') return;

    exchangingRef.current = true;
    (async () => {
      try {
        const token = (await clerk.session?.getToken()) || (await getToken());
        if (!token || !mountedRef.current) return;
        const exchanged = await exchangeClerkSession(token);
        if (exchanged && mountedRef.current) {
          onExchanged?.();
        }
      } catch {
        // Keep user on sign-in view if Clerk exchange fails
      } finally {
        exchangingRef.current = false;
      }
    })();
  }, [
    isLoaded,
    isSignedIn,
    session,
    isSigningOut,
    clerk,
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
  ssoResult?: {
    status: 'complete' | 'error';
    sessionId?: string | null;
    error?: string;
  };
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function ClerkGoogleOAuthInnerButton({
  disabled,
  onError,
  onClearError,
  onSuccess,
}: {
  disabled?: boolean;
  onError: (msg: string) => void;
  onClearError?: () => void;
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
  const activePopupRef = useRef<Window | null>(null);

  useEffect(() => {
    return () => {
      attemptIdRef.current += 1;
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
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
    thisAttempt: number,
    preAttemptSignUpId: string | null
  ): Promise<boolean> => {
    if (captured?.ssoResult?.status === 'error' && captured.ssoResult.error) {
      throw new Error(captured.ssoResult.error);
    }

    const explicitSession = captured?.session || captured?.ssoResult?.sessionId || null;
    if (explicitSession) {
      await clerk.client?.reload().catch(() => {});
      await clerk.setActive({ session: explicitSession });
      if (await exchangeCurrentSession()) return true;
    }

    const urlParams = extractClerkParamsFromReturnUrl(captured?.return_url);
    if (urlParams.createdSessionId) {
      await clerk.client?.reload().catch(() => {});
      await clerk.setActive({ session: urlParams.createdSessionId });
      if (await exchangeCurrentSession()) return true;
    }

    let lastObservedStaleFields: string[] = [];

    for (let cycle = 0; cycle < 6; cycle += 1) {
      if (attemptIdRef.current !== thisAttempt) return false;

      if (clerk.session) {
        if (await exchangeCurrentSession()) return true;
      }

      if (cycle === 0 || !clerk.session) {
        await clerk.client?.reload().catch(() => {});
      }

      const liveSignIn = getLiveFutureSignIn(clerk, signIn);
      const liveSignUp = getLiveFutureSignUp(clerk, signUp);
      const clientSignIn = clerk.client?.signIn;
      const clientSignUp = clerk.client?.signUp;
      const clientSessionIds =
        clerk.client?.sessions?.map((s) => s.id).filter(Boolean) ?? [];
      const clerkEnv = getClerkEnvironment(clerk);

      const currentSignUpId = liveSignUp?.id ?? clientSignUp?.id ?? null;
      const signUpMissingFields = liveSignUp?.missingFields ?? clientSignUp?.missingFields ?? [];
      const staleFields = findStaleSignUpFields(clerkEnv, signUpMissingFields);
      if (staleFields.length > 0) {
        lastObservedStaleFields = staleFields;
      }

      const hasActiveSignUp = Boolean(currentSignUpId);
      const signInTransferable =
        Boolean(liveSignIn?.isTransferable) ||
        clientSignIn?.firstFactorVerification?.status === 'transferable';
      const rawSignUpTransferable =
        Boolean(liveSignUp?.isTransferable) ||
        clientSignUp?.verifications?.externalAccount?.status === 'transferable';
      const isLeftoverPreAttemptSignUp = Boolean(
        preAttemptSignUpId &&
          currentSignUpId === preAttemptSignUpId &&
          liveSignUp?.status !== 'complete' &&
          clientSignUp?.status !== 'complete'
      );
      const isStaleSignUp =
        (staleFields.length > 0 || isLeftoverPreAttemptSignUp) &&
        liveSignUp?.status !== 'complete' &&
        clientSignUp?.status !== 'complete';

      const effectiveSignInStatus = liveSignIn?.status ?? clientSignIn?.status ?? null;
      const effectiveSignUpStatus =
        hasActiveSignUp && !isStaleSignUp
          ? (liveSignUp?.status ?? clientSignUp?.status ?? null)
          : null;
      const signUpTransferable =
        isStaleSignUp && (signInTransferable || isLeftoverPreAttemptSignUp)
          ? false
          : rawSignUpTransferable;

      const resolution = classifyClerkPostPopupState({
        isSignedIn: Boolean(clerk.session),
        signInStatus: effectiveSignInStatus,
        signInTransferable,
        signInExistingSessionId: liveSignIn?.existingSession?.sessionId ?? null,
        signUpStatus: effectiveSignUpStatus,
        signUpTransferable,
        signUpExistingSessionId: liveSignUp?.existingSession?.sessionId ?? null,
        clientSessionIds,
      });

      if (resolution === 'exchange_active_session') {
        if (await exchangeCurrentSession()) return true;
      }

      if (resolution === 'finalize_sign_in') {
        if (liveSignIn?.status === 'complete') {
          const { error } = await liveSignIn.finalize();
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

      if (resolution === 'transfer_to_sign_up') {
        const targetSignUp = liveSignUp ?? signUp;
        if (!targetSignUp) {
          await delay(150);
          continue;
        }
        const { error: transferErr } = await targetSignUp.create({ transfer: true });
        if (transferErr) {
          throw new Error(
            formatClerkAuthError(
              transferErr,
              'Unable to create your Zero Deposit account with Google.'
            )
          );
        }
        await clerk.client?.reload().catch(() => {});
        let freshSignUp = getLiveFutureSignUp(clerk, signUp);
        if (freshSignUp?.protectCheck || freshSignUp?.missingFields?.includes('protect_check')) {
          await resolvePendingProtectCheckSafe(clerk, 'signUp').catch(() => {});
          await clerk.client?.reload().catch(() => {});
          freshSignUp = getLiveFutureSignUp(clerk, signUp);
        }

        const createdId =
          freshSignUp?.createdSessionId || clerk.client?.signUp?.createdSessionId || null;
        if (freshSignUp?.status === 'complete') {
          const { error: finErr } = await freshSignUp.finalize();
          if (finErr) {
            throw new Error(formatClerkAuthError(finErr, 'Unable to complete Google sign-up.'));
          }
        } else if (createdId) {
          await clerk.setActive({ session: createdId });
        } else if (
          freshSignUp?.status === 'missing_requirements' ||
          clerk.client?.signUp?.status === 'missing_requirements'
        ) {
          const freshMissing =
            freshSignUp?.missingFields ?? clerk.client?.signUp?.missingFields ?? [];
          const freshStale = findStaleSignUpFields(getClerkEnvironment(clerk), freshMissing);
          if (freshStale.length > 0) {
            await (freshSignUp ?? signUp)?.reset().catch(() => {});
            throw new Error(
              formatStaleSignUpRecoveryMessage(freshStale, 'click Continue with Google')
            );
          }
          throw new Error(
            describeSignUpBlocker({
              missingFields: freshMissing,
              unverifiedFields:
                freshSignUp?.unverifiedFields ?? clerk.client?.signUp?.unverifiedFields,
              externalAccountError:
                freshSignUp?.verifications?.externalAccount?.error ??
                clerk.client?.signUp?.verifications?.externalAccount?.error,
              firstFactorError: clientSignIn?.firstFactorVerification?.error,
              fallback: 'Additional account details are required to complete Google sign-up.',
            })
          );
        }
        if (await exchangeCurrentSession()) return true;
        await delay(150);
        continue;
      }

      if (resolution === 'transfer_to_sign_in' && liveSignIn) {
        const { error: transferErr } = await liveSignIn.create({ transfer: true });
        if (transferErr) {
          throw new Error(
            formatClerkAuthError(transferErr, 'Unable to link your existing Google account.')
          );
        }
        await clerk.client?.reload().catch(() => {});
        const freshSignIn = getLiveFutureSignIn(clerk, signIn);
        if (freshSignIn?.status === 'complete') {
          const { error: finErr } = await freshSignIn.finalize();
          if (finErr) {
            throw new Error(formatClerkAuthError(finErr, 'Unable to finalize Google sign-in.'));
          }
        } else if (freshSignIn?.createdSessionId || clerk.client?.signIn?.createdSessionId) {
          const sid = freshSignIn?.createdSessionId || clerk.client?.signIn?.createdSessionId;
          if (sid) await clerk.setActive({ session: sid });
        }
        if (await exchangeCurrentSession()) return true;
        await delay(150);
        continue;
      }

      if (resolution === 'finalize_sign_up') {
        if (liveSignUp?.status === 'complete') {
          const { error } = await liveSignUp.finalize();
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
          liveSignIn?.existingSession?.sessionId ||
          liveSignUp?.existingSession?.sessionId ||
          clientSessionIds[clientSessionIds.length - 1];
        if (sessionId) {
          await clerk.setActive({ session: sessionId });
          if (await exchangeCurrentSession()) return true;
        }
      }

      if (resolution === 'needs_more_steps') {
        throw new Error(
          describeSignUpBlocker({
            missingFields: signUpMissingFields,
            unverifiedFields: liveSignUp?.unverifiedFields ?? clientSignUp?.unverifiedFields,
            externalAccountError:
              liveSignUp?.verifications?.externalAccount?.error ??
              clientSignUp?.verifications?.externalAccount?.error,
            firstFactorError: clientSignIn?.firstFactorVerification?.error,
            fallback: 'Additional verification is required on your Google/Clerk account to finish signing in.',
          })
        );
      }

      await delay(250);
    }

    if (lastObservedStaleFields.length > 0) {
      await signUp?.reset().catch(() => {});
      throw new Error(
        formatStaleSignUpRecoveryMessage(lastObservedStaleFields, 'click Continue with Google')
      );
    }

    return false;
  };

  const handleClick = async () => {
    if (disabled || fetchStatus === 'fetching') return;
    if (busy && popupOpenWaiting && activePopupRef.current && !activePopupRef.current.closed) {
      try {
        activePopupRef.current.focus();
        return;
      } catch {
        // Proceed to reopen if focusing fails
      }
    }
    if (busy && !popupOpenWaiting) return;

    onClearError?.();

    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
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
      try {
        popup.document.title = 'Continue with Google — Zero Deposit';
        popup.document.body.innerHTML =
          '<div style="font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;height:90vh;color:#1b2a1e;text-align:center;padding:24px;"><div><p style="font-weight:600;margin:0 0 8px">Connecting to Google Sign-In…</p><p style="font-size:13px;color:#556358;margin:0">Please keep this window open while Clerk prepares Google authentication.</p></div></div>';
      } catch {
        // Ignore cross-origin write failure if browser disallows it
      }
      activePopupRef.current = popup;
    }

    const thisAttempt = ++attemptIdRef.current;
    setBusy(true);
    setPopupOpenWaiting(false);

    const capturedPopupBox: { current: CapturedPopupPayload | null } = { current: null };
    let bc: BroadcastChannel | null = null;
    let pollId: number | null = null;

    const cleanupListeners = () => {
      window.removeEventListener('message', messageHandler);
      if (bc) {
        bc.close();
        bc = null;
      }
      if (pollId !== null) {
        window.clearInterval(pollId);
        pollId = null;
      }
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };

    const messageHandler = (event: MessageEvent) => {
      if (attemptIdRef.current !== thisAttempt) return;
      if (event.data && typeof event.data === 'object') {
        const data = event.data as Record<string, unknown>;
        if (
          event.origin === window.location.origin &&
          data.type === 'zerodeposit:clerk-sso-result'
        ) {
          capturedPopupBox.current = {
            ...(capturedPopupBox.current ?? {}),
            ssoResult: {
              status: data.status === 'complete' ? 'complete' : 'error',
              sessionId: typeof data.sessionId === 'string' ? data.sessionId : null,
              error: typeof data.error === 'string' ? data.error : undefined,
            },
          };
          return;
        }
        if (
          isClerkPortalOrigin(event.origin, clerk.frontendApi) &&
          (typeof data.session === 'string' || typeof data.return_url === 'string')
        ) {
          capturedPopupBox.current = {
            ...(capturedPopupBox.current ?? {}),
            session: typeof data.session === 'string' ? data.session : undefined,
            return_url: typeof data.return_url === 'string' ? data.return_url : undefined,
          };
        }
      }
    };

    window.addEventListener('message', messageHandler);
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(CLERK_OAUTH_BROADCAST_CHANNEL);
        bc.onmessage = (event: MessageEvent) => {
          if (attemptIdRef.current !== thisAttempt) return;
          const data = event.data as Record<string, unknown> | null;
          if (data && data.type === 'zerodeposit:clerk-sso-result') {
            capturedPopupBox.current = {
              ...(capturedPopupBox.current ?? {}),
              ssoResult: {
                status: data.status === 'complete' ? 'complete' : 'error',
                sessionId: typeof data.sessionId === 'string' ? data.sessionId : null,
                error: typeof data.error === 'string' ? data.error : undefined,
              },
            };
          }
        };
      }
    } catch {
      bc = null;
    }

    if (popup) {
      retryTimerRef.current = window.setTimeout(() => {
        if (attemptIdRef.current === thisAttempt) {
          setPopupOpenWaiting(true);
        }
      }, 1500);
    }

    try {
      const preAttemptSignUpId =
        (clerk as unknown as ClerkInternalClientSurface | null | undefined)?.client?.signUp?.id ??
        null;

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

      const ssoPromise = signIn.sso({
        popup,
        strategy: 'oauth_google',
        redirectUrl,
        redirectCallbackUrl,
      });

      let popupClosedAt: number | null = null;
      const popupClosedOrResultPromise = new Promise<{ source: 'closed' | 'sso_result' }>(
        (resolve) => {
          pollId = window.setInterval(() => {
            if (attemptIdRef.current !== thisAttempt) {
              resolve({ source: 'closed' });
              return;
            }
            if (capturedPopupBox.current?.ssoResult) {
              resolve({ source: 'sso_result' });
              return;
            }
            if (popup && popup.closed) {
              if (popupClosedAt === null) {
                popupClosedAt = Date.now();
              }
              const hasPortalPayload = Boolean(
                capturedPopupBox.current?.session || capturedPopupBox.current?.return_url
              );
              const graceMs = hasPortalPayload ? 2500 : 900;
              if (Date.now() - popupClosedAt >= graceMs) {
                resolve({ source: 'closed' });
              }
            } else {
              popupClosedAt = null;
            }
          }, 200);
        }
      );

      const raceResult = await Promise.race([
        ssoPromise.then((res) => ({ kind: 'sso' as const, error: res.error })),
        popupClosedOrResultPromise.then((res) => ({ kind: res.source, error: null })),
      ]);

      if (attemptIdRef.current !== thisAttempt) return;

      setPopupOpenWaiting(false);
      activePopupRef.current = null;

      if (raceResult.kind === 'sso' && raceResult.error) {
        onError(formatClerkAuthError(raceResult.error, 'Unable to complete Google Sign-In with Clerk.'));
        setBusy(false);
        return;
      }

      const completed = await resolvePopupCompletion(
        capturedPopupBox.current,
        thisAttempt,
        preAttemptSignUpId
      );
      if (attemptIdRef.current !== thisAttempt) return;

      if (completed) {
        setBusy(false);
        onSuccess();
      } else {
        setBusy(false);
        const sawPortalCallback = Boolean(
          capturedPopupBox.current?.session ||
            capturedPopupBox.current?.return_url ||
            capturedPopupBox.current?.ssoResult
        );
        onError(
          raceResult.kind === 'closed' && !sawPortalCallback
            ? 'Google Sign-In popup was closed before completing sign-in. Click Continue with Google to try again.'
            : 'Google Sign-In did not return an active session. Please click Continue with Google again.'
        );
      }
    } catch (err) {
      if (attemptIdRef.current !== thisAttempt) return;
      setPopupOpenWaiting(false);
      activePopupRef.current = null;
      onError(formatClerkAuthError(err, 'Unable to start Google Sign-In with Clerk.'));
      setBusy(false);
    } finally {
      cleanupListeners();
    }
  };

  return (
    <button
      type="button"
      disabled={disabled || (!popupOpenWaiting && (busy || fetchStatus === 'fetching'))}
      onClick={handleClick}
      className="w-full h-11 px-4 rounded border border-outline bg-surface hover:bg-surface-subtle text-on-surface font-label text-sm font-medium flex items-center justify-center gap-2.5 transition-colors disabled:opacity-50 cursor-pointer interactive-press"
    >
      {busy ? (
        <Loader2 className="w-4 h-4 animate-spin text-primary" aria-hidden="true" />
      ) : (
        <GoogleLogoSvg />
      )}
      <span>
        {popupOpenWaiting
          ? 'Waiting for Google popup… (click to focus)'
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
  onClearError,
  onSuccess,
}: {
  disabled?: boolean;
  onError: (msg: string) => void;
  onClearError?: () => void;
  onSuccess: () => void;
}) {
  const { clerkEnabled, clerkLoading } = useContext(ClerkAvailabilityContext);

  if (clerkEnabled) {
    return (
      <ClerkGoogleOAuthInnerButton
        disabled={disabled}
        onError={onError}
        onClearError={onClearError}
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
  const { signIn, errors: signInErrors } = useSignIn();
  const { signUp, errors: signUpErrors } = useSignUp();
  const { isSignedIn, getToken } = useClerkAuth();
  const { exchangeClerkSession } = useAuth();

  const [stage, setStage] = useState<EmailOtpStage>('email');
  const [mode, setMode] = useState<EmailOtpMode>('sign_in');
  const [emailInput, setEmailInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const minPasswordLength = parseMinPasswordLength(getClerkEnvironment(clerk));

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

  const recoverStaleEmailSignUp = async (
    cleanEmail: string,
    staleFields: string[]
  ): Promise<void> => {
    if (!signUp || !cleanEmail) {
      await signUp?.reset().catch(() => {});
      setStage('email');
      onError(formatStaleSignUpRecoveryMessage(staleFields, 'continue with your email'));
      return;
    }

    await signUp.reset().catch(() => {});
    const createRes = await signUp.create({ emailAddress: cleanEmail });
    if (createRes.error) {
      setStage('email');
      onError(
        formatClerkAuthError(createRes.error, formatStaleSignUpRecoveryMessage(staleFields, 'continue with your email'))
      );
      return;
    }

    await clerk.client?.reload().catch(() => {});
    let freshUp = getLiveFutureSignUp(clerk, signUp);
    if (freshUp?.protectCheck || freshUp?.missingFields?.includes('protect_check')) {
      await resolvePendingProtectCheckSafe(clerk, 'signUp').catch(() => {});
      await clerk.client?.reload().catch(() => {});
      freshUp = getLiveFutureSignUp(clerk, signUp);
    }

    if (freshUp?.isTransferable && signIn) {
      const trRes = await signIn.create({ transfer: true });
      if (!trRes.error) {
        const sendRes = await getLiveFutureSignIn(clerk, signIn).emailCode.sendCode();
        if (!sendRes.error) {
          setMode('sign_in');
          setOtpInput('');
          setResendCooldown(30);
          setStage('otp');
          onError(
            'Refreshed your account verification settings and sent a fresh 6-digit OTP to your email.'
          );
          return;
        }
      }
    }

    const sendRes = await (freshUp ?? signUp).verifications.sendEmailCode();
    if (sendRes.error) {
      setStage('email');
      onError(formatClerkAuthError(sendRes.error, 'Please enter your email again for a new OTP.'));
      return;
    }

    setMode('sign_up');
    setOtpInput('');
    setResendCooldown(30);
    setStage('otp');
    onError(
      'Your previous sign-up session had outdated requirements and was refreshed. Enter the new 6-digit OTP sent to your email.'
    );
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
        await clerk.client?.reload().catch(() => {});
        const liveSignIn = getLiveFutureSignIn(clerk, signIn);

        if (liveSignIn?.protectCheck) {
          await resolvePendingProtectCheckSafe(clerk, 'signIn').catch(() => {});
          await clerk.client?.reload().catch(() => {});
        }

        const refreshedSignIn = getLiveFutureSignIn(clerk, signIn);
        if (refreshedSignIn?.existingSession?.sessionId) {
          await clerk.setActive({ session: refreshedSignIn.existingSession.sessionId });
          await finishExchange();
          return;
        }
        if (refreshedSignIn?.status === 'complete') {
          const finRes = await refreshedSignIn.finalize();
          if (finRes.error) {
            onError(formatClerkAuthError(finRes.error, 'Unable to sign in.'));
            return;
          }
          await finishExchange();
          return;
        }

        const sendRes = await (refreshedSignIn ?? signIn).emailCode.sendCode();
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

        await clerk.client?.reload().catch(() => {});
        let liveSignUp = getLiveFutureSignUp(clerk, signUp);
        if (liveSignUp?.protectCheck || liveSignUp?.missingFields?.includes('protect_check')) {
          try {
            await resolvePendingProtectCheckSafe(clerk, 'signUp');
          } catch (protectErr) {
            onError(
              formatClerkAuthError(
                protectErr,
                'Security verification did not complete. Please click Continue with Email again.'
              )
            );
            return;
          }
          await clerk.client?.reload().catch(() => {});
          liveSignUp = getLiveFutureSignUp(clerk, signUp);
        }

        if (liveSignUp?.isTransferable) {
          const transferRes = await signIn.create({ transfer: true });
          if (!transferRes.error) {
            const sendRes = await getLiveFutureSignIn(clerk, signIn).emailCode.sendCode();
            if (!sendRes.error) {
              setMode('sign_in');
              setOtpInput('');
              setResendCooldown(30);
              setStage('otp');
              return;
            }
          }
        }

        const sendSignUpRes = await (liveSignUp ?? signUp).verifications.sendEmailCode();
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

  const completeSignUpAfterUpdate = async (): Promise<boolean> => {
    await clerk.client?.reload().catch(() => {});
    let liveSignUp = getLiveFutureSignUp(clerk, signUp);

    if (liveSignUp?.protectCheck || liveSignUp?.missingFields?.includes('protect_check')) {
      try {
        await resolvePendingProtectCheckSafe(clerk, 'signUp');
      } catch (protectErr) {
        onError(
          formatClerkAuthError(
            protectErr,
            'Security verification did not complete. Please try again.'
          )
        );
        return false;
      }
      await clerk.client?.reload().catch(() => {});
      liveSignUp = getLiveFutureSignUp(clerk, signUp);
    }

    if (liveSignUp?.isTransferable && signIn) {
      const tr = await signIn.create({ transfer: true });
      if (tr.error) {
        onError(formatClerkAuthError(tr.error, 'Unable to complete sign-in transfer.'));
        return false;
      }
      await clerk.client?.reload().catch(() => {});
      const liveSignIn = getLiveFutureSignIn(clerk, signIn);
      if (liveSignIn?.status === 'complete') {
        const fin = await liveSignIn.finalize();
        if (fin.error) {
          onError(formatClerkAuthError(fin.error, 'Unable to finalize account sign-in.'));
          return false;
        }
        await finishExchange();
        return true;
      }
    }

    const currentStatus = liveSignUp?.status || clerk.client?.signUp?.status;
    if (currentStatus === 'complete' && liveSignUp) {
      const finRes = await liveSignUp.finalize();
      if (finRes.error) {
        onError(formatClerkAuthError(finRes.error, 'Unable to finalize account setup.'));
        return false;
      }
      await finishExchange();
      return true;
    }

    const createdId =
      liveSignUp?.createdSessionId || clerk.client?.signUp?.createdSessionId || null;
    if (createdId) {
      await clerk.setActive({ session: createdId });
      await finishExchange();
      return true;
    }

    const existingSid =
      liveSignUp?.existingSession?.sessionId || clerk.client?.sessions?.[0]?.id || null;
    if (existingSid) {
      await clerk.setActive({ session: existingSid });
      await finishExchange();
      return true;
    }

    return false;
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
        const liveIn = getLiveFutureSignIn(clerk, signIn);
        const verifyRes = await liveIn.emailCode.verifyCode({ code });
        if (verifyRes.error) {
          onError(
            formatClerkAuthError(
              verifyRes.error || signInErrors?.fields?.code || signInErrors?.global?.[0],
              'Invalid verification code.'
            )
          );
          return;
        }

        await clerk.client?.reload().catch(() => {});
        let refreshedIn = getLiveFutureSignIn(clerk, signIn);
        if (refreshedIn?.protectCheck) {
          await resolvePendingProtectCheckSafe(clerk, 'signIn').catch(() => {});
          await clerk.client?.reload().catch(() => {});
          refreshedIn = getLiveFutureSignIn(clerk, signIn);
        }

        if (refreshedIn?.isTransferable && signUp) {
          const tr = await signUp.create({ transfer: true });
          if (tr.error) {
            onError(formatClerkAuthError(tr.error, 'Unable to finalize sign-up transfer.'));
            return;
          }
          if (await completeSignUpAfterUpdate()) return;
        }

        if (refreshedIn?.status === 'complete' || clerk.client?.signIn?.status === 'complete') {
          const finRes = await refreshedIn.finalize();
          if (finRes.error) {
            onError(formatClerkAuthError(finRes.error, 'Unable to finalize sign-in.'));
            return;
          }
          await finishExchange();
          return;
        }

        const sid =
          refreshedIn?.createdSessionId ||
          clerk.client?.signIn?.createdSessionId ||
          refreshedIn?.existingSession?.sessionId ||
          clerk.client?.sessions?.[0]?.id;
        if (sid) {
          await clerk.setActive({ session: sid });
          await finishExchange();
          return;
        }

        onError(
          formatClerkAuthError(
            signInErrors?.global?.[0] || clerk.client?.signIn?.firstFactorVerification?.error,
            'Additional verification is required to sign in to this account.'
          )
        );
        return;
      }

      if (mode === 'sign_up' && signUp) {
        const liveUp = getLiveFutureSignUp(clerk, signUp);
        const verifyRes = await liveUp.verifications.verifyEmailCode({ code });
        if (verifyRes.error) {
          onError(
            formatClerkAuthError(
              verifyRes.error || signUpErrors?.fields?.code || signUpErrors?.global?.[0],
              'Invalid verification code.'
            )
          );
          return;
        }

        if (await completeSignUpAfterUpdate()) return;

        const refreshedUp = getLiveFutureSignUp(clerk, signUp);
        const missingFields =
          refreshedUp?.missingFields || clerk.client?.signUp?.missingFields || [];
        const unverifiedFields =
          refreshedUp?.unverifiedFields || clerk.client?.signUp?.unverifiedFields || [];
        const staleFields = findStaleSignUpFields(getClerkEnvironment(clerk), missingFields);

        if (staleFields.length > 0) {
          await recoverStaleEmailSignUp(emailInput.trim().toLowerCase(), staleFields);
          return;
        }

        if (
          (refreshedUp?.status === 'missing_requirements' ||
            clerk.client?.signUp?.status === 'missing_requirements') &&
          missingFields.includes('password')
        ) {
          setPasswordInput('');
          setStage('set_password');
          return;
        }

        onError(
          describeSignUpBlocker({
            missingFields,
            unverifiedFields,
            fallback: 'Unable to complete sign-up after email verification.',
          })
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

    if (passwordInput.length < minPasswordLength) {
      onError(`Password must be at least ${minPasswordLength} characters long.`);
      return;
    }

    const liveSignUp = getLiveFutureSignUp(clerk, signUp);
    if (!liveSignUp) {
      onError('Sign-up session expired. Please restart with your email address.');
      setStage('email');
      return;
    }

    setSubmitting(true);
    try {
      const updateRes = await liveSignUp.update({ password: passwordInput });
      if (updateRes.error) {
        onError(
          formatClerkAuthError(
            updateRes.error || signUpErrors?.fields?.password || signUpErrors?.global?.[0],
            'Unable to save account password.'
          )
        );
        return;
      }

      if (await completeSignUpAfterUpdate()) return;

      const refreshedUp = getLiveFutureSignUp(clerk, signUp);
      const missingFields =
        refreshedUp?.missingFields ?? clerk.client?.signUp?.missingFields ?? [];
      const staleFields = findStaleSignUpFields(getClerkEnvironment(clerk), missingFields);
      if (staleFields.length > 0) {
        await recoverStaleEmailSignUp(emailInput.trim().toLowerCase(), staleFields);
        return;
      }

      onError(
        describeSignUpBlocker({
          missingFields,
          unverifiedFields:
            refreshedUp?.unverifiedFields ?? clerk.client?.signUp?.unverifiedFields,
          fallback: 'Unable to finish account setup. Please try again.',
        })
      );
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
          ? await getLiveFutureSignIn(clerk, signIn)?.emailCode.sendCode()
          : await getLiveFutureSignUp(clerk, signUp)?.verifications.sendEmailCode();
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

        <div id="clerk-captcha" className="min-h-1" />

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
            Set a password (minimum {minPasswordLength} characters) for your new Zero Deposit account.
          </p>
        </div>

        <div>
          <label
            htmlFor="new-account-password"
            className="block font-label text-xs font-medium text-on-surface mb-1.5"
          >
            Create password (min {minPasswordLength} characters)
          </label>
          <div className="relative">
            <Lock
              className="w-4 h-4 text-on-surface-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="new-account-password"
              type="password"
              minLength={minPasswordLength}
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

        <div id="clerk-captcha" className="min-h-1" />

        <button
          type="submit"
          disabled={disabled || submitting}
          className="w-full h-11 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press flex items-center justify-center gap-2"
        >
          {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
          <span>{submitting ? 'Creating account...' : 'Finish Sign-In'}</span>
        </button>

        <div className="flex justify-end text-xs">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              onClearError();
              setPasswordInput('');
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

function ClerkSsoCallbackInner({
  onCompleted,
  onBackToSignIn,
}: {
  onCompleted: () => void;
  onBackToSignIn: (reason?: string) => void;
}) {
  const clerk = useClerk();
  const { getToken } = useClerkAuth();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { exchangeClerkSession } = useAuth();
  const [statusMessage, setStatusMessage] = useState(
    'Verifying your Clerk session and loading your Zero Deposit workspace...'
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const hasRunRef = useRef(false);
  const inPopup = isPopupOAuthWindow();

  useEffect(() => {
    if (!clerk.loaded || hasRunRef.current) return;
    hasRunRef.current = true;

    const failCallback = (message: string) => {
      if (inPopup) {
        postOAuthResultToOpener({
          type: 'zerodeposit:clerk-sso-result',
          status: 'error',
          error: message,
        });
        setErrorMessage(message);
        window.setTimeout(() => {
          try {
            window.close();
          } catch {
            // Keep manual close button visible if browser blocks close
          }
        }, 300);
        return;
      }
      onBackToSignIn(message);
    };

    const succeedCallback = async () => {
      setStatusMessage('Finalizing your Zero Deposit workspace session...');
      await clerk.client?.reload().catch(() => {});
      const sessionId = clerk.session?.id || clerk.client?.sessions?.[0]?.id || null;

      if (inPopup) {
        postOAuthResultToOpener({
          type: 'zerodeposit:clerk-sso-result',
          status: 'complete',
          sessionId,
        });
        window.setTimeout(() => {
          try {
            window.close();
          } catch {
            // Keep visible fallback
          }
        }, 150);
        return;
      }

      const token = (await clerk.session?.getToken()) || (await getToken());
      if (token) {
        await exchangeClerkSession(token).catch(() => {});
      }
      onCompleted();
    };

    (async () => {
      try {
        await clerk.client?.reload().catch(() => {});

        if (clerk.session) {
          await succeedCallback();
          return;
        }

        const params = new URLSearchParams(window.location.search);
        const intentParam = params.get('intent');
        const flow =
          intentParam === 'signIn' || intentParam === 'signUp' ? intentParam : undefined;

        const createdFromUrl =
          params.get('created_session_id') || params.get('__clerk_created_session');
        if (createdFromUrl) {
          await clerk.setActive({ session: createdFromUrl });
          await succeedCallback();
          return;
        }

        try {
          await resolvePendingProtectCheckSafe(clerk, flow);
        } catch (protectErr) {
          failCallback(
            formatClerkAuthError(
              protectErr,
              'Security verification could not complete after Google Sign-In.'
            )
          );
          return;
        }

        await clerk.client?.reload().catch(() => {});
        let liveSignIn = getLiveFutureSignIn(clerk, signIn);
        let liveSignUp = getLiveFutureSignUp(clerk, signUp);
        const clerkEnv = getClerkEnvironment(clerk);

        if (liveSignIn?.status === 'complete') {
          const { error } = await liveSignIn.finalize();
          if (error) {
            failCallback(formatClerkAuthError(error, 'Unable to finalize Google sign-in.'));
            return;
          }
          await succeedCallback();
          return;
        }

        if (
          liveSignIn?.isTransferable ||
          clerk.client?.signIn?.firstFactorVerification?.status === 'transferable'
        ) {
          setStatusMessage('Setting up your Zero Deposit account with Google...');
          const targetSignUp = liveSignUp ?? signUp;
          const { error: trErr } = await targetSignUp.create({ transfer: true });
          if (trErr) {
            failCallback(
              formatClerkAuthError(
                trErr,
                'Unable to create your Zero Deposit account from Google Sign-In.'
              )
            );
            return;
          }

          await clerk.client?.reload().catch(() => {});
          liveSignUp = getLiveFutureSignUp(clerk, signUp);

          if (
            liveSignUp?.protectCheck ||
            liveSignUp?.missingFields?.includes('protect_check')
          ) {
            try {
              await resolvePendingProtectCheckSafe(clerk, 'signUp');
            } catch (protectErr) {
              failCallback(
                formatClerkAuthError(
                  protectErr,
                  'Security verification was cancelled before creating your Google account.'
                )
              );
              return;
            }
            await clerk.client?.reload().catch(() => {});
            liveSignUp = getLiveFutureSignUp(clerk, signUp);
          }

          if (liveSignUp?.status === 'complete') {
            const { error } = await liveSignUp.finalize();
            if (error) {
              failCallback(formatClerkAuthError(error, 'Unable to complete Google sign-up.'));
              return;
            }
            await succeedCallback();
            return;
          }

          const createdId =
            liveSignUp?.createdSessionId || clerk.client?.signUp?.createdSessionId;
          if (createdId) {
            await clerk.setActive({ session: createdId });
            await succeedCallback();
            return;
          }

          const transferredMissing =
            liveSignUp?.missingFields ?? clerk.client?.signUp?.missingFields ?? [];
          const transferredStale = findStaleSignUpFields(clerkEnv, transferredMissing);
          if (transferredStale.length > 0) {
            await (liveSignUp ?? signUp)?.reset().catch(() => {});
            failCallback(
              formatStaleSignUpRecoveryMessage(transferredStale, 'click Continue with Google')
            );
            return;
          }
        }

        if (liveSignUp?.status === 'complete') {
          const { error } = await liveSignUp.finalize();
          if (error) {
            failCallback(formatClerkAuthError(error, 'Unable to complete Google sign-up.'));
            return;
          }
          await succeedCallback();
          return;
        }

        if (
          liveSignUp?.isTransferable ||
          clerk.client?.signUp?.verifications?.externalAccount?.status === 'transferable'
        ) {
          const { error: trErr } = await liveSignIn.create({ transfer: true });
          if (trErr) {
            failCallback(
              formatClerkAuthError(trErr, 'Unable to complete Google sign-in transfer.')
            );
            return;
          }
          await clerk.client?.reload().catch(() => {});
          liveSignIn = getLiveFutureSignIn(clerk, signIn);
          if (liveSignIn?.protectCheck) {
            await resolvePendingProtectCheckSafe(clerk, 'signIn').catch(() => {});
            await clerk.client?.reload().catch(() => {});
            liveSignIn = getLiveFutureSignIn(clerk, signIn);
          }
          if (liveSignIn?.status === 'complete') {
            const { error } = await liveSignIn.finalize();
            if (error) {
              failCallback(formatClerkAuthError(error, 'Unable to finalize Google sign-in.'));
              return;
            }
            await succeedCallback();
            return;
          }
        }

        const existingSessionId =
          liveSignIn?.existingSession?.sessionId ||
          liveSignUp?.existingSession?.sessionId ||
          clerk.client?.sessions?.[0]?.id ||
          null;
        if (existingSessionId) {
          await clerk.setActive({ session: existingSessionId });
          await succeedCallback();
          return;
        }

        const fallbackMissing =
          liveSignUp?.missingFields ?? clerk.client?.signUp?.missingFields ?? [];
        const fallbackStale = findStaleSignUpFields(clerkEnv, fallbackMissing);
        if (fallbackStale.length > 0) {
          await (liveSignUp ?? signUp)?.reset().catch(() => {});
          failCallback(
            formatStaleSignUpRecoveryMessage(fallbackStale, 'click Continue with Google')
          );
          return;
        }

        failCallback(
          describeSignUpBlocker({
            missingFields: fallbackMissing,
            unverifiedFields:
              liveSignUp?.unverifiedFields ?? clerk.client?.signUp?.unverifiedFields,
            externalAccountError:
              liveSignUp?.verifications?.externalAccount?.error ??
              clerk.client?.signUp?.verifications?.externalAccount?.error,
            firstFactorError: clerk.client?.signIn?.firstFactorVerification?.error,
            fallback:
              'Could not complete Google Sign-In automatically. Please try signing in with Google or Email OTP again.',
          })
        );
      } catch (err) {
        failCallback(
          formatClerkAuthError(
            err,
            'Could not complete Google Sign-In automatically. Please try again.'
          )
        );
      }
    })();
  }, [clerk, clerk.loaded, exchangeClerkSession, getToken, inPopup, onBackToSignIn, onCompleted, signIn, signUp]);

  return (
    <div className="py-2 flex flex-col items-center gap-3">
      {!errorMessage ? (
        <Loader2 className="w-5 h-5 animate-spin text-primary" aria-hidden="true" />
      ) : (
        <div
          role="alert"
          className="w-full p-3 rounded border border-error/30 bg-error-container text-on-error-container text-xs font-medium text-left"
        >
          {errorMessage}
        </div>
      )}
      <p className="font-body text-sm text-on-surface-muted">{statusMessage}</p>
      <div id="clerk-captcha" />
      {errorMessage && (
        <button
          type="button"
          onClick={() => {
            if (inPopup) {
              window.close();
            } else {
              onBackToSignIn(errorMessage);
            }
          }}
          className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep cursor-pointer"
        >
          {inPopup ? 'Close Window' : 'Return to Sign-In'}
        </button>
      )}
    </div>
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

  return (
    <div className="min-h-screen bg-background text-on-background flex flex-col items-center justify-center p-6">
      <div className="max-w-md w-full border border-outline rounded-lg bg-surface p-8 text-center space-y-4">
        <div className="flex justify-center">
          <BrandLogo variant="lockup" size="md" />
        </div>
        <h1 className="font-headline text-xl font-semibold text-on-surface">
          Completing Google Sign-In
        </h1>
        {clerkEnabled ? (
          <ClerkSsoCallbackInner
            onCompleted={onCompleted}
            onBackToSignIn={onBackToSignIn}
          />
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
