import { useEffect, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { SMOOTH_EASE } from './components/AppDrawer';
import { AppShell, type ShellSection } from './components/AppShell';
import { AuthSignInView } from './components/AuthSignInView';
import { ClerkSsoCallbackPage } from './components/ClerkGoogleAuth';
import { LandingPage } from './components/LandingPage';
import { LeaseDetailView } from './components/LeaseDetailView';
import { useAuth } from './context/AuthContext';
import { LeaseClaim, LeaseRecord, SAMPLE_LEASES } from './data/leases';
import { isReturningFromClerkCallback } from './utils/clerkOAuthFlow';

type ActiveRoute = 'landing' | 'sample-detail' | 'signin' | 'workspace';

function AppRoutes() {
  const { session, pendingInviteToken, setPendingInviteToken } = useAuth();
  const [returningFromClerkCb, setReturningFromClerkCb] = useState<boolean>(() =>
    typeof window !== 'undefined' && isReturningFromClerkCallback(window.location.search)
  );
  const [route, setRoute] = useState<ActiveRoute>(() => {
    if (pendingInviteToken) return 'workspace';
    if (
      typeof window !== 'undefined' &&
      (new URLSearchParams(window.location.search).get('auth') === 'signin' ||
        isReturningFromClerkCallback(window.location.search))
    ) {
      return 'signin';
    }
    return 'landing';
  });
  const [workspaceSection, setWorkspaceSection] = useState<ShellSection>('overview');
  const [preselectedUnitId, setPreselectedUnitId] = useState<string | null>(null);
  const [leases, setLeases] = useState<LeaseRecord[]>(SAMPLE_LEASES);
  const [activeLeaseId, setActiveLeaseId] = useState<string>(SAMPLE_LEASES[0].id);
  const [inviteTitle, setInviteTitle] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const [isSsoCallback, setIsSsoCallback] = useState<boolean>(
    () => typeof window !== 'undefined' && window.location.pathname === '/sso-callback'
  );

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const hasSignin = window.location.search.includes('auth=signin');
      const hasClerkCb = window.location.search.includes('auth=clerk-callback');
      if (hasSignin || hasClerkCb) {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('auth');
        window.history.replaceState({}, '', `${cleanUrl.pathname}${cleanUrl.search}`);
      }
    }
  }, []);

  useEffect(() => {
    if (session && (route === 'signin' || isSsoCallback || returningFromClerkCb)) {
      setIsSsoCallback(false);
      setReturningFromClerkCb(false);
      setInviteTitle(null);
      setAuthError(null);
      setRoute('workspace');
    }
  }, [session, route, isSsoCallback, returningFromClerkCb]);

  useEffect(() => {
    if (pendingInviteToken && route === 'landing') {
      setWorkspaceSection('overview');
      setRoute('workspace');
    }
  }, [pendingInviteToken, route]);

  const activeLease = leases.find((l) => l.id === activeLeaseId) ?? leases[0];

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
    setPreselectedUnitId(null);
    setWorkspaceSection('overview');
    setAuthError(null);
    if (session) {
      setRoute('workspace');
    } else {
      setRoute('signin');
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleOpenEligibility = () => {
    setPreselectedUnitId(null);
    setWorkspaceSection('eligibility');
    setAuthError(null);
    if (session) {
      setRoute('workspace');
    } else {
      setInviteTitle('90-Second Rent Guarantee & Deposit Finance Check');
      setRoute('signin');
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const handleQuickApplyUnit = (unitId: string) => {
    setPreselectedUnitId(unitId);
    setWorkspaceSection('search_apps');
    setAuthError(null);
    if (session) {
      setRoute('workspace');
    } else {
      setInviteTitle('Sign in with Email or Google to apply with your Rental Passport');
      setRoute('signin');
    }
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const [completingSsoExchange, setCompletingSsoExchange] = useState(false);

  useEffect(() => {
    if (!completingSsoExchange || session) return;
    const timer = window.setTimeout(() => {
      setCompletingSsoExchange(false);
      setIsSsoCallback(false);
      setAuthError('Google Sign-In session took too long to verify. Please try again.');
      setRoute('signin');
    }, 8000);
    return () => window.clearTimeout(timer);
  }, [completingSsoExchange, session]);

  if (isSsoCallback) {
    return (
      <ClerkSsoCallbackPage
        onCompleted={() => {
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
          }
          if (session) {
            setCompletingSsoExchange(false);
            setIsSsoCallback(false);
            setAuthError(null);
            setRoute('workspace');
          } else {
            setCompletingSsoExchange(true);
          }
        }}
        onBackToSignIn={(reason) => {
          setCompletingSsoExchange(false);
          setIsSsoCallback(false);
          if (typeof window !== 'undefined') {
            window.history.replaceState({}, '', '/');
          }
          setAuthError(reason || null);
          setRoute('signin');
        }}
      />
    );
  }

  return (
    <>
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
              onOpenLeaseDetail={handleOpenLeaseDetail}
              onOpenAuth={handleOpenAuth}
              onOpenEligibility={handleOpenEligibility}
              onQuickApplyUnit={handleQuickApplyUnit}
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
              initialError={authError}
              onSuccess={() => {
                setInviteTitle(null);
                setAuthError(null);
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
              key={`${workspaceSection}-${preselectedUnitId || ''}`}
              initialSection={workspaceSection}
              preselectedUnitId={preselectedUnitId}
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
    </>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AppRoutes />
    </MotionConfig>
  );
}
