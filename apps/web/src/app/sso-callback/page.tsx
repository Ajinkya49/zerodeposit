'use client';

import { AuthenticateWithRedirectCallback } from '@clerk/nextjs';

export default function SsoCallbackPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-background text-on-surface p-6 font-body text-sm">
      <AuthenticateWithRedirectCallback
        signInFallbackRedirectUrl="/"
        signUpFallbackRedirectUrl="/"
      />
      <p className="text-xs text-on-surface-muted">Completing Clerk Google sign-in...</p>
    </div>
  );
}
