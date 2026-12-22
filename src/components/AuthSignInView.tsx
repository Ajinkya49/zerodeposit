import { FormEvent, useState } from 'react';
import { ArrowLeft, Info, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from './BrandLogo';
import { ClerkContinueWithGoogleButton } from './ClerkGoogleAuth';

interface AuthSignInViewProps {
  onSuccess: () => void;
  onBackToLanding: () => void;
  inviteBannerTitle?: string | null;
}

export function AuthSignInView({
  onSuccess,
  onBackToLanding,
  inviteBannerTitle,
}: AuthSignInViewProps) {
  const { signInWithGoogle } = useAuth();

  const [emailInput, setEmailInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleEmailContinue = async (e: FormEvent) => {
    e.preventDefault();
    const cleanEmail = emailInput.trim();
    if (!cleanEmail) {
      setError('Please enter your email address to continue.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle({
        email: cleanEmail,
      });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in with email.');
    } finally {
      setLoading(false);
    }
  };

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
            Google &amp; Email Auth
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
            Enter your email address or continue with Google to access your workspace.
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
              disabled={loading}
              onError={(msg) => setError(msg)}
              onSuccess={onSuccess}
            />

            <div className="relative flex items-center py-1" aria-hidden="true">
              <div className="flex-grow border-t border-outline" />
              <span className="shrink mx-3 font-label text-xs text-on-surface-muted">or</span>
              <div className="flex-grow border-t border-outline" />
            </div>

            <form onSubmit={handleEmailContinue} className="flex flex-col gap-3.5">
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
                    placeholder="name@example.com"
                    className="w-full h-11 pl-9 pr-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press"
              >
                {loading ? 'Continuing...' : 'Continue with Email'}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
