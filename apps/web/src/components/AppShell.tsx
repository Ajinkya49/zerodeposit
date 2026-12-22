"use client";

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Home,
  Info,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiRequest, AppRole } from '../lib/apiClient';
import { AddPropertyModal } from './AddPropertyModal';
import { AppDrawer, DrawerNavItem, SMOOTH_EASE } from './AppDrawer';
import { BrandLogo } from './BrandLogo';
import { EligibilityFlowView } from './EligibilityFlowView';
import { InviteLinkModal } from './InviteLinkModal';
import { LeaseDetailView } from './LeaseDetailView';
import { LeaseRecord, SAMPLE_LEASES } from '../data/leases';

interface DbUnit {
  id: string;
  property_id: string;
  unit_label: string;
  bhk_type: string;
  monthly_rent_inr: number;
  coverage_months: number;
  guarantee_limit_inr: number;
  monthly_fee_inr: number;
  status: string;
}

interface DbProperty {
  id: string;
  landlord_id: string;
  broker_id: string | null;
  title: string;
  address_line: string;
  locality: string;
  city: string;
  pincode: string;
  e_stamp_state: string;
  landlord_name?: string;
  units: DbUnit[];
}

interface DbLeaseSummary {
  id: string;
  unit_id: string;
  property_id: string;
  landlord_id: string;
  broker_id: string | null;
  certificate_no: string;
  monthly_rent_inr: number;
  guarantee_limit_inr: number;
  monthly_fee_inr: number;
  term_months: number;
  start_date: string | null;
  end_date: string | null;
  status: string;
  property_title: string;
  city: string;
  locality: string;
  e_stamp_state: string;
  unit_label: string;
  bhk_type: string;
}

interface DbAuditRow {
  id: number;
  actor_user_id: string;
  actor_role: string;
  table_name: string;
  record_id: string;
  action: string;
  after_state: string | null;
  created_at: string;
}

interface DbOutboxRow {
  id: string;
  aggregate_type: string;
  aggregate_id: string;
  event_type: string;
  payload: string;
  status: string;
  created_at: string;
}

interface DbConsentRow {
  id: string;
  user_id: string;
  lease_id: string | null;
  purpose_code?: string;
  purpose: string;
  dpdp_version: string;
  granted: boolean | number;
  granted_at: string;
  revoked_at?: string | null;
}

interface InvitePreview {
  id: string;
  certificate_no: string;
  monthly_rent_inr: number;
  guarantee_limit_inr: number;
  monthly_fee_inr: number;
  term_months: number;
  property_title: string;
  address_line: string;
  locality: string;
  city: string;
  e_stamp_state: string;
  unit_label: string;
  bhk_type: string;
  landlord_name: string | null;
}

export type ShellSection = 'overview' | 'eligibility' | 'properties' | 'leases' | 'consents' | 'ops_audit';

interface AppShellProps {
  initialSection?: ShellSection;
  onBackToLanding: () => void;
  onRequireSignInForInvite: (inviteToken: string, title: string) => void;
}

function formatInr(val: number): string {
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

export function AppShell({
  initialSection = 'overview',
  onBackToLanding,
  onRequireSignInForInvite,
}: AppShellProps) {
  const { session, pendingInviteToken, setPendingInviteToken, switchRole, signOut } = useAuth();
  const [section, setSection] = useState<ShellSection>(initialSection);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [properties, setProperties] = useState<DbProperty[]>([]);
  const [leases, setLeases] = useState<DbLeaseSummary[]>([]);
  const [consents, setConsents] = useState<DbConsentRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<DbAuditRow[]>([]);
  const [outboxEvents, setOutboxEvents] = useState<DbOutboxRow[]>([]);

  const [selectedLeaseDetail, setSelectedLeaseDetail] = useState<LeaseRecord | null>(null);
  const [addPropOpen, setAddPropOpen] = useState(false);
  const [inviteModalData, setInviteModalData] = useState<{
    certificateNo: string;
    propertyTitle: string;
    inviteToken: string;
    inviteExpiresAt: string;
  } | null>(null);

  const [invitePreview, setInvitePreview] = useState<InvitePreview | null>(null);
  const [inviteConsent, setInviteConsent] = useState(true);
  const [acceptingInvite, setAcceptingInvite] = useState(false);
  const [manualInviteInput, setManualInviteInput] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((p) => (p === msg ? null : p)), 3500);
  };

  const loadWorkspaceData = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError(null);
    try {
      const [propsRes, leasesRes, consentsRes] = await Promise.all([
        apiRequest<{ properties: DbProperty[] }>('/api/properties', { token: session.token }),
        apiRequest<{ leases: DbLeaseSummary[] }>('/api/leases', { token: session.token }),
        apiRequest<{ consents: DbConsentRow[] }>('/api/consents', { token: session.token }),
      ]);
      setProperties(propsRes.properties);
      setLeases(leasesRes.leases);
      setConsents(consentsRes.consents);

      if (session.activeRole === 'ops') {
        const [auditRes, outboxRes] = await Promise.all([
          apiRequest<{ auditLogs: DbAuditRow[] }>('/api/audit-logs', { token: session.token }),
          apiRequest<{ outboxEvents: DbOutboxRow[] }>('/api/outbox-events', { token: session.token }),
        ]);
        setAuditLogs(auditRes.auditLogs);
        setOutboxEvents(outboxRes.outboxEvents);
      } else {
        const auditRes = await apiRequest<{ auditLogs: DbAuditRow[] }>('/api/audit-logs', {
          token: session.token,
        });
        setAuditLogs(auditRes.auditLogs);
        setOutboxEvents([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load workspace data.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  useEffect(() => {
    if (!pendingInviteToken) {
      setInvitePreview(null);
      return;
    }
    apiRequest<{ invite: InvitePreview }>(`/api/invites/${encodeURIComponent(pendingInviteToken)}`)
      .then((res) => setInvitePreview(res.invite))
      .catch(() => {
        setInvitePreview(null);
      });
  }, [pendingInviteToken]);

  const openLeaseRecord = async (leaseId: string) => {
    if (!session) return;
    try {
      const res = await apiRequest<{
        lease: DbLeaseSummary & {
          address_line: string;
          pincode: string;
          coverage_months: number;
          parties: {
            party_role: string;
            full_name: string | null;
            cibil_score: number | null;
            avatar_url: string | null;
          }[];
          claims: {
            id: string;
            title: string;
            category: string;
            amount_inr: number;
            notes: string;
            created_at: string;
            status: string;
          }[];
        };
      }>(`/api/leases/${encodeURIComponent(leaseId)}`, { token: session.token });

      const d = res.lease;
      const tenantParty = d.parties.find((p) => p.party_role === 'tenant');
      const landlordParty = d.parties.find((p) => p.party_role === 'landlord');
      const template = SAMPLE_LEASES[0];

      const adapted: LeaseRecord = {
        id: d.id,
        certificateNo: d.certificate_no,
        city: d.city,
        corridor: `${d.city} · ${d.locality}`,
        propertyTitle: d.property_title,
        guaranteeLimit: formatInr(d.guarantee_limit_inr),
        guaranteeLimitNumeric: d.guarantee_limit_inr,
        coverageMonths: `${d.coverage_months || 6} mo`,
        monthlyFee: formatInr(d.monthly_fee_inr),
        feeRate: '0.69%',
        monthlyRent: formatInr(d.monthly_rent_inr),
        leaseTerm: `${d.term_months} mo`,
        leaseEnds: d.end_date ? `Ends ${d.end_date}` : 'Pending start',
        eStampState: d.e_stamp_state,
        eStampAmount: '₹500 stamp + dual e-Sign',
        cibilScore: tenantParty?.cibil_score || 782,
        aaRatio: '3.4x rent-to-income ratio',
        tenantName: tenantParty?.full_name || 'Invited Tenant (Pending)',
        tenantAvatar: tenantParty?.avatar_url || template.tenantAvatar,
        landlordName: landlordParty?.full_name || 'Verified Landlord',
        landlordAvatar: landlordParty?.avatar_url || template.landlordAvatar,
        photoSignoffDate: d.start_date || 'Pending move-in',
        totalPhotos: template.totalPhotos,
        checklistRooms: template.checklistRooms,
        ledger: [
          {
            date: '05 Dec 2026',
            item: 'Monthly Rent (UPI)',
            amount: formatInr(d.monthly_rent_inr),
            status: d.status === 'active' ? 'Settled' : 'Scheduled',
          },
          {
            date: '05 Dec 2026',
            item: 'Zero Deposit Guarantee Fee',
            amount: formatInr(d.monthly_fee_inr),
            status: d.status === 'active' ? 'Paid' : 'Scheduled',
          },
        ],
        claims: d.claims.map((c) => ({
          id: c.id,
          title: c.title,
          category: c.category,
          amount: c.amount_inr,
          notes: c.notes,
          submittedAt: c.created_at.slice(0, 10),
          status: c.status,
        })),
      };
      setSelectedLeaseDetail(adapted);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Access denied by RLS.');
    }
  };

  const handleGenerateInvite = async (property: DbProperty, unit: DbUnit) => {
    if (!session) return;
    try {
      const res = await apiRequest<{
        lease: { certificate_no: string };
        inviteToken: string;
        inviteExpiresAt: string;
      }>('/api/leases/invite', {
        method: 'POST',
        token: session.token,
        body: {
          propertyId: property.id,
          unitId: unit.id,
          termMonths: 11,
        },
      });
      setInviteModalData({
        certificateNo: res.lease.certificate_no,
        propertyTitle: `${property.title} (${unit.unit_label})`,
        inviteToken: res.inviteToken,
        inviteExpiresAt: res.inviteExpiresAt,
      });
      loadWorkspaceData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to create invite.');
    }
  };

  const handleAcceptInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingInviteToken) return;
    if (!session) {
      onRequireSignInForInvite(
        pendingInviteToken,
        invitePreview?.property_title || 'Rental Guarantee'
      );
      return;
    }
    setAcceptingInvite(true);
    try {
      const res = await apiRequest<{ lease: { id: string } }>(
        `/api/invites/${encodeURIComponent(pendingInviteToken)}/accept`,
        {
          method: 'POST',
          token: session.token,
          body: { dpdpConsentGranted: inviteConsent },
        }
      );
      setPendingInviteToken(null);
      setInvitePreview(null);
      if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
        window.history.replaceState({}, '', '/');
      }
      showToast('Lease invite accepted and guarantee activated.');
      await loadWorkspaceData();
      await openLeaseRecord(res.lease.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not accept invite.');
    } finally {
      setAcceptingInvite(false);
    }
  };

  const handleManualInviteOpen = (e: FormEvent) => {
    e.preventDefault();
    const raw = manualInviteInput.trim();
    if (!raw) return;
    const match = raw.match(/invite=([A-Za-z0-9_-]+)/);
    const token = match ? match[1] : raw;
    setPendingInviteToken(token);
    setManualInviteInput('');
  };

  // If user is inspecting a specific lease detail view inside the authenticated shell
  if (selectedLeaseDetail && session) {
    return (
      <LeaseDetailView
        leases={[selectedLeaseDetail]}
        activeLease={selectedLeaseDetail}
        canFileClaim={session.activeRole === 'landlord' || session.activeRole === 'ops'}
        onSelectLease={() => {}}
        onBackToLanding={() => setSelectedLeaseDetail(null)}
        onAddClaim={async (leaseId, claim) => {
          await apiRequest(`/api/leases/${encodeURIComponent(leaseId)}/claims`, {
            method: 'POST',
            token: session.token,
            body: {
              category: claim.category,
              amountInr: claim.amount,
              notes: claim.notes,
            },
          });
          await openLeaseRecord(leaseId);
          await loadWorkspaceData();
        }}
      />
    );
  }

  // If user arrived with an invite token while signed out
  if (!session && pendingInviteToken) {
    return (
      <div className="min-h-screen bg-background text-on-background flex flex-col">
        <header className="bg-surface border-b border-outline">
          <div className="grid-shell border-x border-outline px-4 md:px-6 h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => {
                setPendingInviteToken(null);
                onBackToLanding();
              }}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-on-surface-muted hover:text-on-surface cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span>Home</span>
            </button>
            <BrandLogo variant="lockup" size="sm" />
            <span className="font-label text-xs text-on-surface-muted">Lease Invite</span>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-surface border border-outline rounded-lg p-6 md:p-8">
            <p className="font-label text-xs font-semibold text-primary mb-1">Tenant Invitation</p>
            <h1 className="font-headline text-2xl font-semibold text-on-surface">
              {invitePreview ? invitePreview.property_title : 'Zero Deposit Lease Invite'}
            </h1>
            {invitePreview ? (
              <div className="mt-4 space-y-4">
                <p className="font-body text-sm text-on-surface-muted">
                  Invited by <strong className="text-on-surface">{invitePreview.landlord_name || 'Property Owner'}</strong> · {invitePreview.address_line}, {invitePreview.city}
                </p>
                <div className="grid grid-cols-3 gap-3 font-mono tabular-nums">
                  <div className="p-3 bg-surface-subtle border border-outline rounded">
                    <span className="font-label text-xs text-on-surface-muted block">Rent</span>
                    <span className="text-base font-semibold text-on-surface">{formatInr(invitePreview.monthly_rent_inr)}</span>
                  </div>
                  <div className="p-3 bg-surface-subtle border border-outline rounded">
                    <span className="font-label text-xs text-on-surface-muted block">Guarantee</span>
                    <span className="text-base font-semibold text-primary">{formatInr(invitePreview.guarantee_limit_inr)}</span>
                  </div>
                  <div className="p-3 bg-surface-subtle border border-outline rounded">
                    <span className="font-label text-xs text-on-surface-muted block">Monthly Fee</span>
                    <span className="text-base font-semibold text-on-surface">{formatInr(invitePreview.monthly_fee_inr)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onRequireSignInForInvite(pendingInviteToken, invitePreview.property_title)
                  }
                  className="w-full h-10 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer"
                >
                  Sign in with Phone OTP or Google to accept
                </button>
              </div>
            ) : (
              <p className="font-body text-sm text-on-surface-muted mt-2">
                This invite token is invalid or has already been claimed.
              </p>
            )}
          </div>
        </main>
      </div>
    );
  }

  if (!session) return null;

  const role: AppRole = session.activeRole;
  const navItems: { key: ShellSection; label: string }[] = [
    { key: 'overview', label: 'Overview' },
    ...(role === 'tenant' || role === 'ops'
      ? [{ key: 'eligibility' as ShellSection, label: '90s Eligibility' }]
      : []),
    { key: 'leases', label: 'Leases' },
    ...(role === 'landlord' || role === 'broker' || role === 'ops'
      ? [{ key: 'properties' as ShellSection, label: 'Properties' }]
      : []),
    ...(role === 'tenant' || role === 'ops'
      ? [{ key: 'consents' as ShellSection, label: 'Consents' }]
      : []),
    ...(role === 'ops'
      ? [{ key: 'ops_audit' as ShellSection, label: 'Audit & Outbox' }]
      : []),
  ];

  const sectionIcon = (key: ShellSection) => {
    switch (key) {
      case 'overview':
        return <LayoutDashboard className="w-4 h-4" aria-hidden="true" />;
      case 'eligibility':
        return <ShieldCheck className="w-4 h-4" aria-hidden="true" />;
      case 'leases':
        return <FileText className="w-4 h-4" aria-hidden="true" />;
      case 'properties':
        return <Building2 className="w-4 h-4" aria-hidden="true" />;
      case 'consents':
        return <CheckCircle2 className="w-4 h-4" aria-hidden="true" />;
      case 'ops_audit':
        return <ClipboardCheck className="w-4 h-4" aria-hidden="true" />;
    }
  };

  const drawerNavItems: DrawerNavItem[] = navItems.map((item) => ({
    id: `shell-${item.key}`,
    label: item.label,
    active: section === item.key,
    icon: sectionIcon(item.key),
    onClick: () => setSection(item.key),
  }));

  const drawerSecondaryItems: DrawerNavItem[] = [
    {
      id: 'shell-home',
      label: 'Public landing page',
      icon: <Home className="w-4 h-4 text-on-surface-muted" aria-hidden="true" />,
      onClick: onBackToLanding,
    },
    {
      id: 'shell-signout',
      label: 'Sign out',
      icon: <LogOut className="w-4 h-4 text-error" aria-hidden="true" />,
      onClick: () => {
        signOut();
        onBackToLanding();
      },
    },
  ];

  const totalProtected = leases.reduce((acc, l) => acc + l.guarantee_limit_inr, 0);
  const activeCount = leases.filter((l) => l.status === 'active').length;

  return (
    <div className="min-h-screen bg-background text-on-background flex flex-col">
      {/* Authenticated 3-Zone Sticky Header + App Drawer Toggle */}
      <header className="sticky top-0 z-40 bg-surface/95 backdrop-blur-xs border-b border-outline">
        <div className="grid-shell border-x border-outline px-4 md:px-6 h-16 flex items-center justify-between gap-4 md:gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open workspace drawer"
              className="w-9 h-9 rounded border border-outline bg-surface flex items-center justify-center text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer shrink-0 interactive-press"
            >
              <Menu className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onBackToLanding}
              className="flex items-center cursor-pointer whitespace-nowrap shrink-0"
              aria-label="zerodeposit landing page"
            >
              <BrandLogo variant="lockup" size="sm" />
            </button>
          </div>

          <nav aria-label="Workspace navigation" className="hidden md:flex items-center gap-6 h-full">
            {navItems.map((item) => {
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSection(item.key)}
                  className={`relative h-full inline-flex items-center font-label text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active ? 'text-primary' : 'text-on-surface-muted hover:text-on-surface'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <motion.span
                      layoutId="workspace-nav-underline"
                      transition={{ duration: 0.22, ease: SMOOTH_EASE }}
                      className="absolute bottom-0 inset-x-0 h-0.5 bg-primary"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden sm:inline font-label text-xs text-on-surface-muted whitespace-nowrap">
              {session.profile?.full_name || 'Member'} <span aria-hidden="true">·</span>{' '}
              <span className="text-on-surface font-medium capitalize">{role}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                signOut();
                onBackToLanding();
              }}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-outline bg-surface text-on-surface font-label text-xs font-medium hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <div className="grid-shell border-x border-outline bg-surface min-h-[calc(100vh-4rem)]">
          {/* Top Context Banner */}
          <section className="px-6 py-5 border-b border-outline flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-label text-xs font-semibold text-primary mb-1 capitalize">
                {role} Workspace <span aria-hidden="true">·</span> RLS Enforced
              </p>
              <h1 className="font-headline text-2xl md:text-3xl font-semibold tracking-tight text-on-surface">
                {role === 'landlord'
                  ? 'Properties, units & tenant invites'
                  : role === 'broker'
                    ? 'Assigned deals & guarantee links'
                    : role === 'ops'
                      ? 'Underwriting, audit log & outbox'
                      : 'My leases & deposit guarantees'}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {(role === 'tenant' || role === 'ops') && section !== 'eligibility' && (
                <button
                  type="button"
                  onClick={() => setSection('eligibility')}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded border border-primary/30 bg-primary-soft text-primary font-label text-sm font-medium hover:bg-primary hover:text-on-primary transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>90-sec Eligibility Check</span>
                </button>
              )}
              {(role === 'landlord' || role === 'ops') && (
                <button
                  type="button"
                  onClick={() => setAddPropOpen(true)}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  <span>Add property</span>
                </button>
              )}
            </div>
          </section>

          {/* Mobile Section Tabs */}
          <div className="md:hidden flex items-center gap-1 p-2 border-b border-outline bg-surface-subtle overflow-x-auto">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`px-3 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 ${
                  section === item.key ? 'bg-surface text-on-surface shadow-xs' : 'text-on-surface-muted'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Pending Invite Acceptance Card */}
          {pendingInviteToken && invitePreview && (
            <section className="p-6 border-b border-outline bg-primary-soft/50">
              <form onSubmit={handleAcceptInvite} className="max-w-3xl bg-surface border border-primary/30 rounded-lg p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-label text-xs font-semibold text-primary">
                      Pending Lease Invite <span aria-hidden="true">·</span> {invitePreview.certificate_no}
                    </p>
                    <h2 className="font-headline text-lg font-semibold text-on-surface mt-0.5">
                      {invitePreview.property_title} ({invitePreview.unit_label})
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingInviteToken(null)}
                    className="font-label text-xs text-on-surface-muted hover:text-on-surface cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3 font-mono tabular-nums text-sm">
                  <div className="p-3 bg-surface-subtle border border-outline rounded">
                    <span className="font-label text-xs text-on-surface-muted block">Monthly Rent</span>
                    <span className="font-semibold text-on-surface">{formatInr(invitePreview.monthly_rent_inr)}</span>
                  </div>
                  <div className="p-3 bg-surface-subtle border border-outline rounded">
                    <span className="font-label text-xs text-on-surface-muted block">Guarantee Cover</span>
                    <span className="font-semibold text-primary">{formatInr(invitePreview.guarantee_limit_inr)}</span>
                  </div>
                  <div className="p-3 bg-surface-subtle border border-outline rounded">
                    <span className="font-label text-xs text-on-surface-muted block">Monthly Fee</span>
                    <span className="font-semibold text-on-surface">{formatInr(invitePreview.monthly_fee_inr)}</span>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-on-surface-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={inviteConsent}
                    onChange={(e) => setInviteConsent(e.target.checked)}
                    className="mt-0.5 rounded border-outline-strong text-primary focus:ring-primary"
                  />
                  <span>
                    I grant explicit consent under the Digital Personal Data Protection (DPDP) Act 2023 for DigiLocker eKYC, Account Aggregator verification, and NBFC guarantee issuance.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={acceptingInvite}
                  className="h-10 px-5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {acceptingInvite ? 'Activating guarantee...' : 'Accept invite & activate guarantee'}
                </button>
              </form>
            </section>
          )}

          {/* Error Banner */}
          {error && (
            <div className="p-4 m-6 rounded border border-error/30 bg-error-container text-on-error-container text-sm">
              {error}
            </div>
          )}

          {/* Loading Skeleton State */}
          {loading ? (
            <div className="divide-y divide-outline" aria-busy="true" aria-label="Loading workspace">
              <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-outline">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="p-5 space-y-2 animate-pulse">
                    <div className="h-3 w-24 bg-outline rounded" />
                    <div className="h-7 w-28 bg-surface-subtle rounded" />
                  </div>
                ))}
              </div>
              <div className="p-6 space-y-3 animate-pulse">
                <div className="h-5 w-48 bg-outline rounded" />
                <div className="h-14 w-full bg-surface-subtle rounded" />
                <div className="h-14 w-full bg-surface-subtle rounded" />
              </div>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={section}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18, ease: SMOOTH_EASE }}
              >
              {/* Eligibility Tab View */}
              {section === 'eligibility' && (role === 'tenant' || role === 'ops') && (
                <EligibilityFlowView
                  token={session.token}
                  onDataMutated={() => loadWorkspaceData()}
                  onToast={(msg) => showToast(msg)}
                />
              )}

              {/* 4-Column KPI Strip */}
              {section !== 'eligibility' && (
                <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-outline border-b border-outline">
                  <div className="p-5">
                    <p className="font-label text-xs text-on-surface-muted mb-1">Visible properties</p>
                    <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                      {properties.length}
                    </p>
                  </div>
                  <div className="p-5">
                    <p className="font-label text-xs text-on-surface-muted mb-1">Scoped leases</p>
                    <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                      {leases.length}
                    </p>
                  </div>
                  <div className="p-5">
                    <p className="font-label text-xs text-on-surface-muted mb-1">Active guarantees</p>
                    <p className="font-mono text-2xl font-semibold text-success tabular-nums">
                      {activeCount}
                    </p>
                  </div>
                  <div className="p-5">
                    <p className="font-label text-xs text-on-surface-muted mb-1">Protected value</p>
                    <p className="font-mono text-2xl font-semibold text-primary tabular-nums">
                      {formatInr(totalProtected)}
                    </p>
                  </div>
                </section>
              )}

              {/* Overview & Properties Section */}
              {(section === 'overview' || section === 'properties') &&
                (role === 'landlord' || role === 'broker' || role === 'ops') && (
                  <section className="p-6 border-b border-outline">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                      <div>
                        <h2 className="font-headline text-xl font-semibold text-on-surface">
                          Properties &amp; units
                        </h2>
                        <p className="font-body text-sm text-on-surface-muted">
                          {role === 'landlord'
                            ? 'Add properties and invite incoming tenants via single-use link.'
                            : 'Properties scoped to your authenticated role.'}
                        </p>
                      </div>
                      {(role === 'landlord' || role === 'ops') && (
                        <button
                          type="button"
                          onClick={() => setAddPropOpen(true)}
                          className="h-9 px-3.5 rounded border border-outline bg-surface font-label text-xs font-medium text-on-surface hover:bg-surface-subtle cursor-pointer"
                        >
                          + Add property
                        </button>
                      )}
                    </div>

                    {properties.length === 0 ? (
                      <div className="border border-outline rounded-lg bg-surface-subtle p-8 text-center">
                        <Building2 className="w-8 h-8 text-on-surface-muted mx-auto mb-2" aria-hidden="true" />
                        <p className="font-title text-base font-semibold text-on-surface">
                          No properties in your scope yet
                        </p>
                        <p className="font-body text-sm text-on-surface-muted mt-1 mb-4">
                          Add your first residential unit to generate a zero-deposit tenant invite link.
                        </p>
                        {role === 'landlord' && (
                          <button
                            type="button"
                            onClick={() => setAddPropOpen(true)}
                            className="h-9 px-4 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
                          >
                            Add property
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {properties.map((prop) => (
                          <div key={prop.id} className="border border-outline rounded-lg p-5 bg-surface flex flex-col justify-between gap-4">
                            <div>
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <h3 className="font-title text-base font-semibold text-on-surface">
                                    {prop.title}
                                  </h3>
                                  <p className="font-body text-xs text-on-surface-muted mt-0.5">
                                    {prop.address_line}, {prop.locality} <span aria-hidden="true">·</span> {prop.city} {prop.pincode}
                                  </p>
                                </div>
                                <span className="font-label text-xs text-primary font-medium shrink-0">
                                  {prop.e_stamp_state}
                                </span>
                              </div>
                            </div>

                            <div className="divide-y divide-outline border border-outline rounded bg-surface-subtle">
                              {prop.units.map((unit) => (
                                <div key={unit.id} className="p-3 flex flex-wrap items-center justify-between gap-2">
                                  <div>
                                    <p className="font-title text-sm font-semibold text-on-surface">
                                      {unit.unit_label} <span aria-hidden="true">·</span> {unit.bhk_type}
                                    </p>
                                    <p className="font-mono text-xs text-on-surface-muted tabular-nums">
                                      Rent {formatInr(unit.monthly_rent_inr)} <span aria-hidden="true">·</span> Cover {formatInr(unit.guarantee_limit_inr)}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-label text-xs font-medium text-on-surface-muted capitalize">
                                      {unit.status}
                                    </span>
                                    {(role === 'landlord' || role === 'ops') && (
                                      <button
                                        type="button"
                                        onClick={() => handleGenerateInvite(prop, unit)}
                                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap"
                                      >
                                        <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Invite tenant</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                )}

              {/* Leases Section (All roles) */}
              {(section === 'overview' || section === 'leases') && (
                <section className="p-6 border-b border-outline">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                      <h2 className="font-headline text-xl font-semibold text-on-surface">
                        Leases &amp; guarantees
                      </h2>
                      <p className="font-body text-sm text-on-surface-muted">
                        Click any lease row to inspect agreement status, photo checklist, ledger, and claims.
                      </p>
                    </div>

                    {role === 'tenant' && (
                      <form onSubmit={handleManualInviteOpen} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={manualInviteInput}
                          onChange={(e) => setManualInviteInput(e.target.value)}
                          placeholder="Paste invite link or token..."
                          aria-label="Invite link or token"
                          className="h-9 px-3 rounded border border-outline bg-surface font-mono text-xs text-on-surface w-52 focus:outline-none focus:border-primary"
                        />
                        <button
                          type="submit"
                          className="h-9 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-on-surface hover:bg-surface-subtle cursor-pointer whitespace-nowrap"
                        >
                          Open invite
                        </button>
                      </form>
                    )}
                  </div>

                  {leases.length === 0 ? (
                    <div className="border border-outline rounded-lg bg-surface-subtle p-8 text-center">
                      <ShieldCheck className="w-8 h-8 text-on-surface-muted mx-auto mb-2" aria-hidden="true" />
                      <p className="font-title text-base font-semibold text-on-surface">
                        No leases found for this account
                      </p>
                      <p className="font-body text-sm text-on-surface-muted mt-1 max-w-md mx-auto">
                        {role === 'tenant'
                          ? 'Ask your landlord for a Zero Deposit invite link and paste it above to activate a deposit-free guarantee.'
                          : 'Create a lease invite from any property unit above to onboard a tenant.'}
                      </p>
                    </div>
                  ) : (
                    <div className="border border-outline rounded overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                            <th className="py-2.5 px-4 font-medium">Certificate</th>
                            <th className="py-2.5 px-4 font-medium">Property</th>
                            <th className="py-2.5 px-4 font-medium">Monthly Rent</th>
                            <th className="py-2.5 px-4 font-medium">Guarantee Limit</th>
                            <th className="py-2.5 px-4 font-medium">Status</th>
                            <th className="py-2.5 px-4 font-medium text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline font-mono text-[13px] tabular-nums">
                          {leases.map((lease) => (
                            <tr
                              key={lease.id}
                              onClick={() => openLeaseRecord(lease.id)}
                              className="hover:bg-surface-subtle/60 transition-colors cursor-pointer"
                            >
                              <td className="py-3 px-4 font-semibold text-on-surface">
                                #{lease.certificate_no}
                              </td>
                              <td className="py-3 px-4 font-body text-on-surface">
                                {lease.property_title} <span className="text-on-surface-muted">({lease.unit_label})</span>
                              </td>
                              <td className="py-3 px-4 text-on-surface">{formatInr(lease.monthly_rent_inr)}</td>
                              <td className="py-3 px-4 text-primary font-semibold">{formatInr(lease.guarantee_limit_inr)}</td>
                              <td className="py-3 px-4">
                                <span
                                  className={`px-2 py-0.5 rounded font-label text-xs font-medium capitalize ${
                                    lease.status === 'active'
                                      ? 'bg-success-container text-on-success-container'
                                      : 'bg-primary-soft text-primary'
                                  }`}
                                >
                                  {lease.status}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right">
                                <span className="inline-flex items-center gap-1 font-label text-xs font-medium text-primary">
                                  <span>Inspect</span>
                                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {/* Consents Section (Tenant & Ops) */}
              {(section === 'consents' || (section === 'overview' && role === 'tenant')) && (
                <section className="p-6 border-b border-outline">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-headline text-xl font-semibold text-on-surface">
                      DPDP Act 2023 consents
                    </h2>
                    <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                      {consents.length} record{consents.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  {consents.length === 0 ? (
                    <div className="border border-outline rounded bg-surface-subtle p-5 text-sm text-on-surface-muted">
                      No DPDP consent records yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-outline border border-outline rounded">
                      {consents.map((c) => {
                        const isActive = Boolean(c.granted) && !c.revoked_at;
                        return (
                          <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-start gap-3">
                              <CheckCircle2
                                className={`w-4 h-4 mt-0.5 shrink-0 ${
                                  isActive ? 'text-success' : 'text-on-surface-muted'
                                }`}
                                aria-hidden="true"
                              />
                              <div>
                                <p className="font-title text-sm font-semibold text-on-surface">{c.purpose}</p>
                                <p className="font-mono text-xs text-on-surface-muted mt-0.5">
                                  {c.dpdp_version} <span aria-hidden="true">·</span>{' '}
                                  {isActive ? `Granted ${c.granted_at}` : `Revoked ${c.revoked_at}`}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded font-label text-xs font-medium ${
                                isActive
                                  ? 'bg-success-container text-on-success-container'
                                  : 'bg-surface-subtle border border-outline text-on-surface-muted'
                              }`}
                            >
                              {isActive ? 'Granted' : 'Revoked'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              {/* Ops Audit Log & Outbox Events */}
              {(section === 'ops_audit' || (section === 'overview' && role === 'ops')) && (
                <section className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="font-headline text-lg font-semibold text-on-surface">
                        Immutable audit log
                      </h2>
                      <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                        {auditLogs.length} entries
                      </span>
                    </div>
                    <div className="border border-outline rounded overflow-x-auto max-h-96 overflow-y-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                            <th className="py-2 px-3">Action</th>
                            <th className="py-2 px-3">Table</th>
                            <th className="py-2 px-3">Role</th>
                            <th className="py-2 px-3">Record</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline font-mono text-xs tabular-nums">
                          {auditLogs.map((a) => (
                            <tr key={a.id}>
                              <td className="py-2 px-3 font-semibold text-primary">{a.action}</td>
                              <td className="py-2 px-3 text-on-surface">{a.table_name}</td>
                              <td className="py-2 px-3 text-on-surface-muted">{a.actor_role}</td>
                              <td className="py-2 px-3 text-on-surface-muted truncate max-w-[140px]">
                                {a.record_id}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="font-headline text-lg font-semibold text-on-surface">
                        Transactional outbox events
                      </h2>
                      <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                        {outboxEvents.length} events
                      </span>
                    </div>
                    <div className="border border-outline rounded divide-y divide-outline max-h-96 overflow-y-auto">
                      {outboxEvents.map((ev) => (
                        <div key={ev.id} className="p-3 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-xs font-semibold text-on-surface truncate">
                              {ev.event_type}
                            </p>
                            <p className="font-mono text-[11px] text-on-surface-muted truncate">
                              {ev.aggregate_type}:{ev.aggregate_id}
                            </p>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-surface-subtle border border-outline font-mono text-[11px] text-on-surface-muted shrink-0">
                            {ev.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {/* Actor's Own Recent Activity (non-ops) */}
              {role !== 'ops' && section === 'overview' && (
                <section className="p-6">
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="font-headline text-lg font-semibold text-on-surface flex items-center gap-2">
                      <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
                      <span>Recent activity log</span>
                    </h2>
                    <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                      Scoped to your account
                    </span>
                  </div>
                  {auditLogs.length === 0 ? (
                    <p className="font-body text-sm text-on-surface-muted">
                      Mutations you perform (properties, invites, consents, claims) are recorded here automatically.
                    </p>
                  ) : (
                    <div className="border border-outline rounded divide-y divide-outline">
                      {auditLogs.slice(0, 5).map((log) => (
                        <div key={log.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                          <span className="text-on-surface">
                            <strong className="text-primary">{log.action}</strong> on {log.table_name} ({log.record_id})
                          </span>
                          <span className="text-on-surface-muted">{log.created_at}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}
            </motion.div>
            </AnimatePresence>
          )}
        </div>
      </main>

      <AddPropertyModal
        isOpen={addPropOpen}
        token={session.token}
        onClose={() => setAddPropOpen(false)}
        onCreated={() => {
          showToast('Property and unit created with audit log.');
          loadWorkspaceData();
        }}
      />

      <InviteLinkModal
        inviteData={inviteModalData}
        onClose={() => setInviteModalData(null)}
        onTestInviteAsTenant={(token) => {
          setInviteModalData(null);
          setPendingInviteToken(token);
        }}
      />

      <AppDrawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title="Workspace App Drawer"
        subtitle={`${session.profile?.full_name || 'Member'} · ${role}`}
        items={drawerNavItems}
        secondaryItems={drawerSecondaryItems}
        footer={
          session.roles.length > 1 ? (
            <div className="space-y-2">
              <p className="font-label text-[11px] font-semibold text-on-surface-muted uppercase tracking-wider">
                Switch Role
              </p>
              <div className="flex flex-wrap gap-1.5">
                {session.roles.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      void switchRole(r);
                      setDrawerOpen(false);
                    }}
                    className={`px-2.5 py-1 rounded font-label text-xs font-medium capitalize cursor-pointer transition-colors ${
                      r === role
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface border border-outline text-on-surface hover:bg-surface-subtle'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="font-mono text-[11px] text-on-surface-muted">
              Session scoped via Clerk → Supabase RLS JWT
            </p>
          )
        }
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 bg-dark-card text-on-dark-card px-4 py-3 rounded-md shadow-lg border border-outline-strong font-label text-sm flex items-center gap-2"
          >
            <Info className="w-4 h-4 text-primary-mid shrink-0" aria-hidden="true" />
            <span>{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
