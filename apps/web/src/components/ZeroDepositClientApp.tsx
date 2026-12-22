'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { SMOOTH_EASE } from './AppDrawer';
import { AppShell, type ShellSection } from './AppShell';
import { AuthSignInView } from './AuthSignInView';
import { ClerkSessionSync } from './ClerkAuthWidgets';
import { LandingPage } from './LandingPage';
import { LeaseDetailView } from './LeaseDetailView';
import { WaitlistModal, WaitlistModalMode } from './WaitlistModal';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { LeaseClaim, LeaseRecord, SAMPLE_LEASES } from '../data/leases';

type ActiveRoute = 'landing' | 'sample-detail' | 'signin' | 'workspace';

function AppRoutes({ initialInviteToken }: { initialInviteToken?: string }) {
  const { session, pendingInviteToken, setPendingInviteToken } = useAuth();
  const [route, setRoute] = useState<ActiveRoute>(
    initialInviteToken ? 'workspace' : 'landing'
  );
  const [workspaceSection, setWorkspaceSection] = useState<ShellSection>('overview');
  const [leases, setLeases] = useState<LeaseRecord[]>(SAMPLE_LEASES);
  const [activeLeaseId, setActiveLeaseId] = useState<string>(SAMPLE_LEASES[0].id);
  const [inviteTitle, setInviteTitle] = useState<string | null>(null);

  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [waitlistMode, setWaitlistMode] = useState<WaitlistModalMode>('waitlist');

  useEffect(() => {
    if (initialInviteToken && !pendingInviteToken) {
      setPendingInviteToken(initialInviteToken);
    }
  }, [initialInviteToken, pendingInviteToken, setPendingInviteToken]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('auth') === 'signin') {
      setRoute('signin');
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('auth');
      window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}`);
    }
  }, []);

  useEffect(() => {
    if (pendingInviteToken && route === 'landing') {
      setWorkspaceSection('overview');
      setRoute('workspace');
    }
  }, [pendingInviteToken, route]);

  const activeLease = leases.find((l) => l.id === activeLeaseId) ?? leases[0];

  const handleOpenWaitlist = (mode: WaitlistModalMode) => {
    setWaitlistMode(mode);
    setWaitlistOpen(true);
  };

  const handleOpenLeaseDetail = (leaseId: string) => {
    setActiveLeaseId(leaseId);
    setRoute('sample-detail');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleBackToLanding = () => {
    setRoute('landing');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleAddClaim = (
    leaseId: string,
    claim: Omit<LeaseClaim, 'id' | 'submittedAt' | 'status'>
  ) => {
    setLeases((prev) =>
      prev.map((lease) => {
        if (lease.id !== leaseId) return lease;
        const nextId = `CLM-${409 + lease.claims.length}`;
        const newClaim: LeaseClaim = {
          ...claim,
          id: nextId,
          submittedAt: '04 Dec 2026',
          status: 'Under 5-Day Tenant Review',
        };
        return {
          ...lease,
          claims: [newClaim, ...lease.claims],
        };
      })
    );
  };

  const handleOpenAuth = () => {
    setWorkspaceSection('overview');
    setRoute(session ? 'workspace' : 'signin');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleOpenEligibility = () => {
    setWorkspaceSection('eligibility');
    if (session) {
      setRoute('workspace');
    } else {
      setInviteTitle('90-Second Rent Guarantee Eligibility Check');
      setRoute('signin');
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  return (
    <>
      <ClerkSessionSync
        onBridged={() => {
          setInviteTitle(null);
          setRoute('workspace');
        }}
      />

      <AnimatePresence mode="wait">
        {route === 'landing' && (
          <motion.div
            key="landing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16, ease: SMOOTH_EASE }}
          >
            <LandingPage
              leases={leases}
              isSignedIn={Boolean(session)}
              onOpenWaitlist={handleOpenWaitlist}
              onOpenLeaseDetail={handleOpenLeaseDetail}
              onOpenAuth={handleOpenAuth}
              onOpenEligibility={handleOpenEligibility}
            />
          </motion.div>
        )}

        {route === 'sample-detail' && (
          <motion.div
            key="sample-detail"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: SMOOTH_EASE }}
          >
            <LeaseDetailView
              leases={leases}
              activeLease={activeLease}
              onSelectLease={setActiveLeaseId}
              onBackToLanding={handleBackToLanding}
              onAddClaim={handleAddClaim}
            />
          </motion.div>
        )}

        {route === 'signin' && (
          <motion.div
            key="signin"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: SMOOTH_EASE }}
          >
            <AuthSignInView
              inviteBannerTitle={inviteTitle}
              onSuccess={() => {
                setInviteTitle(null);
                setRoute('workspace');
              }}
              onBackToLanding={handleBackToLanding}
            />
          </motion.div>
        )}

        {route === 'workspace' && (
          <motion.div
            key="workspace"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: SMOOTH_EASE }}
          >
            <AppShell
              key={workspaceSection}
              initialSection={workspaceSection}
              onBackToLanding={handleBackToLanding}
              onRequireSignInForInvite={(token, title) => {
                setPendingInviteToken(token);
                setInviteTitle(title);
                setRoute('signin');
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <WaitlistModal
        isOpen={waitlistOpen}
        mode={waitlistMode}
        onClose={() => setWaitlistOpen(false)}
      />
    </>
  );
}

export function ZeroDepositClientApp({
  initialInviteToken,
}: {
  initialInviteToken?: string;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <AppRoutes initialInviteToken={initialInviteToken} />
      </AuthProvider>
    </MotionConfig>
  );
}
