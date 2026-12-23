import { useEffect, useState } from 'react';
import { ArrowLeft, Info } from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { ClerkContinueWithGoogleButton, ClerkEmailOtpForm } from './ClerkGoogleAuth';

interface AuthSignInViewProps {
  onSuccess: () => void;
  onBackToLanding: () => void;
  inviteBannerTitle?: string | null;
  initialError?: string | null;
}

export function AuthSignInView({
  onSuccess,
  onBackToLanding,
  inviteBannerTitle,
  initialError,
}: AuthSignInViewProps) {
  const [error, setError] = useState<string | null>(initialError ?? null);

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  return (
    <div className="min-h-screen bg-background text-on-background flex flex-col">
      <header className="bg-surface border-b border-outline">
        <div className="grid-shell border-x border-outline px-4 md:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBackToLanding}
            className="inline-flex items-center gap-2 text-sm font-medium text-on-surface-muted hover:text-on-surface cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to home</span>
          </button>
          <BrandLogo variant="lockup" size="sm" />
          <span className="font-mono text-xs text-on-surface-muted hidden sm:inline whitespace-nowrap">
            Google &amp; Email OTP
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 md:p-8">
        <div className="max-w-md w-full border border-outline rounded-lg bg-surface p-6 md:p-8 shadow-xs">
          {inviteBannerTitle && (
            <div className="mb-5 p-3.5 rounded border border-primary/30 bg-primary-soft text-sm text-on-surface flex items-start gap-2.5">
              <Info className="w-4 h-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold text-on-surface">Ready to continue</p>
                <p className="text-xs text-on-surface-muted mt-0.5">
                  Sign in to review and proceed with {inviteBannerTitle}.
                </p>
              </div>
            </div>
          )}

          <p className="font-label text-xs font-semibold text-primary mb-1">Account Sign-In</p>
          <h1 className="font-headline text-2xl font-semibold tracking-tight text-on-surface">
            Sign in to Zero Deposit
          </h1>
          <p className="font-body text-sm text-on-surface-muted mt-1 mb-6">
            Continue with Google or verify your email address with a one-time code.
          </p>

          {error && (
            <div
              role="alert"
              className="mb-4 p-3 rounded border border-error/30 bg-error-container text-on-error-container text-xs font-medium"
            >
              {error}
            </div>
          )}

          <div className="space-y-4">
            <ClerkContinueWithGoogleButton
              onError={(msg) => setError(msg)}
              onClearError={() => setError(null)}
              onSuccess={() => {
                setError(null);
                onSuccess();
              }}
            />

            <div className="relative flex items-center py-1" aria-hidden="true">
              <div className="flex-grow border-t border-outline" />
              <span className="shrink mx-3 font-label text-xs text-on-surface-muted">or</span>
              <div className="flex-grow border-t border-outline" />
            </div>

            <ClerkEmailOtpForm
              onError={(msg) => setError(msg)}
              onClearError={() => setError(null)}
              onSuccess={() => {
                setError(null);
                onSuccess();
              }}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
