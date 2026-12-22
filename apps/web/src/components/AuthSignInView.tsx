"use client";

import { FormEvent, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, CheckCircle2, Info, KeyRound, ShieldAlert, Smartphone } from 'lucide-react';
import { apiRequest, AppRole, DltComplianceReport } from '../lib/apiClient';
import { useAuth } from '../context/AuthContext';
import { SMOOTH_EASE } from './AppDrawer';
import { BrandLogo } from './BrandLogo';
import { ClerkGoogleSignInPanel, useClerkStatus } from './ClerkAuthWidgets';

interface AuthSignInViewProps {
  onSuccess: () => void;
  onBackToLanding: () => void;
  inviteBannerTitle?: string | null;
}

const DEMO_PERSONAS: {
  clerkUserId: string;
  name: string;
  roleLabel: string;
  detail: string;
}[] = [
  {
    clerkUserId: 'user_clerk_rohan',
    name: 'Rohan Kulkarni',
    roleLabel: 'Tenant',
    detail: 'Indiranagar 2BHK · +91 98450 11111',
  },
  {
    clerkUserId: 'user_clerk_vikram',
    name: 'Vikram Mehta',
    roleLabel: 'Landlord',
    detail: '2 Properties · vikram@example.in',
  },
  {
    clerkUserId: 'user_clerk_kabir',
    name: 'Kabir Sharma',
    roleLabel: 'Broker',
    detail: 'Bengaluru Deals · kabir.broker@example.in',
  },
  {
    clerkUserId: 'user_clerk_meera_ops',
    name: 'Meera Nair',
    roleLabel: 'Ops',
    detail: 'Audit & Underwriting · ops@zerodeposit.in',
  },
];

export function AuthSignInView({
  onSuccess,
  onBackToLanding,
  inviteBannerTitle,
}: AuthSignInViewProps) {
  const { signInAsPersona, signInWithGoogle, verifyOtpAndSignIn } = useAuth();
  const { isLive: clerkLive, resolved: clerkResolved } = useClerkStatus();

  const [authMethod, setAuthMethod] = useState<'phone' | 'google'>('google');
  const [phone, setPhone] = useState('+919845011111');
  const [fullName, setFullName] = useState('');
  const [selectedRole, setSelectedRole] = useState<AppRole>('tenant');
  const [otpCode, setOtpCode] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [dltInfo, setDltInfo] = useState<{
    clerkDefaultReport: DltComplianceReport;
    dltReport: DltComplianceReport;
  } | null>(null);

  const [googleEmail, setGoogleEmail] = useState('');
  const [googleName, setGoogleName] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSendOtp = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        challengeId: string;
        dltReport: DltComplianceReport;
        clerkDefaultReport: DltComplianceReport;
        previewOtp?: string;
      }>('/api/auth/otp/send', {
        method: 'POST',
        body: { phone },
      });
      setChallengeId(res.challengeId);
      setDltInfo({
        clerkDefaultReport: res.clerkDefaultReport,
        dltReport: res.dltReport,
      });
      setPreviewOtp(res.previewOtp || null);
      if (res.previewOtp) {
        setOtpCode(res.previewOtp);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: FormEvent) => {
    e.preventDefault();
    if (!challengeId) return;
    setError(null);
    setLoading(true);
    try {
      await verifyOtpAndSignIn({
        challengeId,
        phone,
        code: otpCode,
        role: selectedRole,
        fullName: fullName.trim() || undefined,
      });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP code.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle({
        email: googleEmail.trim() || 'vikram@example.in',
        fullName: googleName.trim() || undefined,
        role: selectedRole,
      });
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handlePersonaLogin = async (clerkUserId: string) => {
    setError(null);
    setLoading(true);
    try {
      await signInAsPersona(clerkUserId);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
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
            Clerk → Supabase JWT Bridge
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 md:p-8">
        <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-12 border border-outline rounded-lg bg-surface overflow-hidden">
          {/* Left 7 Cols: Phone OTP + Google Sign-In */}
          <div className="lg:col-span-7 p-6 md:p-8 border-b lg:border-b-0 lg:border-r border-outline">
            {inviteBannerTitle && (
              <div className="mb-5 p-3.5 rounded border border-primary/30 bg-primary-soft text-sm text-on-surface flex items-start gap-2.5">
                <Info className="w-4 h-4 text-primary mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-on-surface">Lease invite ready to accept</p>
                  <p className="text-xs text-on-surface-muted mt-0.5">
                    Sign in to review and accept the invite for {inviteBannerTitle}.
                  </p>
                </div>
              </div>
            )}

            <p className="font-label text-xs font-semibold text-primary mb-1">Account Sign-In</p>
            <h1 className="font-headline text-2xl font-semibold tracking-tight text-on-surface">
              Access your Zero Deposit workspace
            </h1>
            <p className="font-body text-sm text-on-surface-muted mt-1 mb-6">
              Sign in with Indian mobile OTP or Google to bridge your authenticated session.
            </p>

            {/* Auth method segmented switcher */}
            <div className="flex items-center gap-1 p-1 bg-surface-subtle border border-outline rounded-lg mb-5">
              <button
                type="button"
                onClick={() => {
                  setAuthMethod('google');
                  setError(null);
                }}
                className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  authMethod === 'google'
                    ? 'bg-surface text-on-surface shadow-xs'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
                <span>Continue with Google</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMethod('phone');
                  setError(null);
                }}
                className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  authMethod === 'phone'
                    ? 'bg-surface text-on-surface shadow-xs'
                    : 'text-on-surface-muted hover:text-on-surface'
                }`}
              >
                <Smartphone className="w-4 h-4" aria-hidden="true" />
                <span>Phone OTP (+91)</span>
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="mb-4 p-3 rounded border border-error/30 bg-error-container text-on-error-container text-xs font-medium"
              >
                {error}
              </div>
            )}

            <AnimatePresence mode="wait">
            {authMethod === 'phone' ? (
              !challengeId ? (
                <motion.form
                  key="otp-send"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: SMOOTH_EASE }}
                  onSubmit={handleSendOtp}
                  className="flex flex-col gap-4"
                >
                  <div>
                    <label htmlFor="auth-phone" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                      Indian mobile number
                    </label>
                    <input
                      id="auth-phone"
                      type="tel"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98450 11111"
                      className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="auth-name" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                        Full name (new account)
                      </label>
                      <input
                        id="auth-name"
                        type="text"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Aarav Sharma"
                        className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label htmlFor="auth-role" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                        Role (new account)
                      </label>
                      <select
                        id="auth-role"
                        value={selectedRole}
                        onChange={(e) => setSelectedRole(e.target.value as AppRole)}
                        className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                      >
                        <option value="tenant">Tenant</option>
                        <option value="landlord">Landlord</option>
                        <option value="broker">Broker</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press"
                  >
                    {loading ? 'Sending OTP...' : 'Send 6-digit OTP'}
                  </button>
                </motion.form>
              ) : (
                <motion.form
                  key="otp-verify"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18, ease: SMOOTH_EASE }}
                  onSubmit={handleVerifyOtp}
                  className="flex flex-col gap-4"
                >
                  <div className="p-3 rounded border border-outline bg-surface-subtle text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-on-surface">OTP sent to {phone}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setChallengeId(null);
                          setPreviewOtp(null);
                        }}
                        className="text-primary hover:underline cursor-pointer"
                      >
                        Change number
                      </button>
                    </div>
                    {previewOtp && (
                      <p className="font-mono text-primary">
                        Preview OTP code: <strong>{previewOtp}</strong>
                      </p>
                    )}
                  </div>

                  {dltInfo && !dltInfo.clerkDefaultReport.compliant && (
                    <div className="p-3 rounded border border-outline bg-surface text-xs text-on-surface-muted flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-medium text-on-surface">Indian TRAI DLT Routing Notice</p>
                        <p className="mt-0.5">{dltInfo.clerkDefaultReport.reason}</p>
                        <p className="mt-1 text-on-surface">
                          Active interface: <span className="font-mono">{dltInfo.dltReport.provider}</span> — built-in OTP adapter active with zero external SMS secrets needed.
                        </p>
                      </div>
                    </div>
                  )}

                  <div>
                    <label htmlFor="auth-otp-code" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                      Enter 6-digit OTP
                    </label>
                    <input
                      id="auth-otp-code"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-base tracking-widest text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press"
                  >
                    {loading ? 'Verifying...' : 'Verify & bridge session'}
                  </button>
                </motion.form>
              )
            ) : !clerkResolved ? (
              <motion.div
                key="clerk-loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="p-4 rounded border border-outline bg-surface-subtle text-xs text-on-surface-muted"
              >
                Initializing Clerk Google Sign-In...
              </motion.div>
            ) : clerkLive ? (
              <motion.div
                key="clerk-google"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: SMOOTH_EASE }}
              >
                <ClerkGoogleSignInPanel
                  selectedRole={selectedRole}
                  onChangeRole={setSelectedRole}
                  onSuccess={onSuccess}
                  onError={(msg) => setError(msg)}
                />
              </motion.div>
            ) : (
              <motion.div
                key="google-preview"
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18, ease: SMOOTH_EASE }}
                className="space-y-4"
              >
                <div className="p-3 rounded border border-outline bg-surface-subtle text-xs text-on-surface-muted">
                  <p className="font-medium text-on-surface">Clerk Google OAuth (Preview Bridge Mode)</p>
                  <p className="mt-0.5">
                    Add <span className="font-mono">NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</span> (or{' '}
                    <span className="font-mono">VITE_CLERK_PUBLISHABLE_KEY</span>) and{' '}
                    <span className="font-mono">CLERK_SECRET_KEY</span> in Secrets/Vercel to enable live Clerk Google OAuth, or continue with a Google email below.
                  </p>
                </div>
                <form onSubmit={handleGoogleSignIn} className="flex flex-col gap-4">
                  <div>
                    <label htmlFor="google-email" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                      Google email
                    </label>
                    <input
                      id="google-email"
                      type="email"
                      required
                      value={googleEmail}
                      onChange={(e) => setGoogleEmail(e.target.value)}
                      placeholder="vikram@example.in"
                      className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="google-name" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                        Display name (optional)
                      </label>
                      <input
                        id="google-name"
                        type="text"
                        value={googleName}
                        onChange={(e) => setGoogleName(e.target.value)}
                        placeholder="Vikram Mehta"
                        className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                      />
                    </div>
                    <div>
                      <label htmlFor="google-role" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                        Role (new account)
                      </label>
                      <select
                        id="google-role"
                        value={selectedRole}
                        onChange={(e) => setSelectedRole(e.target.value as AppRole)}
                        className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                      >
                        <option value="landlord">Landlord</option>
                        <option value="tenant">Tenant</option>
                        <option value="broker">Broker</option>
                      </select>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    {loading ? 'Signing in...' : 'Continue with Google'}
                  </button>
                </form>
              </motion.div>
            )}
            </AnimatePresence>
          </div>

          {/* Right 5 Cols: Role Persona Quick Sign-In */}
          <aside className="lg:col-span-5 p-6 md:p-8 bg-background flex flex-col justify-between gap-6">
            <div>
              <p className="font-label text-xs font-semibold text-on-surface-muted mb-1">
                Seeded Role Personas
              </p>
              <h2 className="font-title text-base font-semibold text-on-surface mb-3">
                Test role-based RLS routing
              </h2>
              <div className="flex flex-col gap-2.5">
                {DEMO_PERSONAS.map((p) => (
                  <button
                    key={p.clerkUserId}
                    type="button"
                    disabled={loading}
                    onClick={() => handlePersonaLogin(p.clerkUserId)}
                    className="w-full text-left p-3.5 rounded border border-outline bg-surface hover:border-primary/50 hover:bg-surface-subtle transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-title text-sm font-semibold text-on-surface">{p.name}</span>
                      <span className="font-label text-xs font-medium text-primary">{p.roleLabel}</span>
                    </div>
                    <p className="font-mono text-xs text-on-surface-muted mt-0.5">{p.detail}</p>
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded border border-outline bg-surface text-xs text-on-surface-muted flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                Every sign-in issues a short-lived HS256 JWT bridged for row-level security checks across all 11 tables.
              </p>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
