import { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  BadgeCheck,
  Building2,
  CheckCircle2,
  IndianRupee,
  LifeBuoy,
  ShieldAlert,
  Users,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { formatInr } from '../data/rentalOsCatalog';

interface AdminOverviewResponse {
  metrics: {
    totalUsers: number;
    totalProperties: number;
    activeLeases: number;
    monthlySubscriptionRevenueInr: number;
    serviceCommissionRevenueInr: number;
    gtvRentVolumeInr: number;
    openFraudAlerts: number;
  };
  users: {
    id: string;
    email: string | null;
    phone: string | null;
    full_name: string | null;
    city: string | null;
    kyc_status: string | null;
    cibil_score: number | null;
    roles_csv: string | null;
  }[];
  financeApplications: {
    id: string;
    applicant_name: string | null;
    application_type: string;
    partner_name: string;
    requested_deposit_inr: number;
    status: string;
    created_at: string;
  }[];
  serviceBookings: {
    id: string;
    service_name: string;
    provider_name: string;
    booked_by_name: string | null;
    base_price_inr: number;
    commission_inr: number;
    status: string;
    scheduled_date: string;
  }[];
  supportTickets: {
    id: string;
    user_name: string | null;
    category: string;
    subject: string;
    message: string;
    priority: string;
    status: string;
    admin_response: string | null;
  }[];
  fraudAlerts: {
    id: string;
    target_name: string | null;
    alert_type: string;
    severity: string;
    details: string;
    status: 'open' | 'investigating' | 'cleared';
    created_at: string;
  }[];
  claims: {
    id: string;
    title: string;
    category: string;
    amount_inr: number;
    status: string;
  }[];
}

interface AdminConsoleViewProps {
  token: string;
  onToast: (msg: string) => void;
  onDataChanged: () => void;
}

export function AdminConsoleView({ token, onToast, onDataChanged }: AdminConsoleViewProps) {
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeSubTab, setActiveSubTab] = useState<
    'desk' | 'users' | 'support' | 'fraud_claims'
  >('desk');
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({});

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AdminOverviewResponse>('/api/admin/overview', { token });
      setData(res);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, [token, onToast]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleFinanceDecision = async (id: string, status: 'approved' | 'active' | 'declined') => {
    try {
      await apiRequest(`/api/finance/applications/${encodeURIComponent(id)}/status`, {
        method: 'POST',
        token,
        body: { status },
      });
      onToast(`Finance application ${id} updated to ${status}.`);
      await loadOverview();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update finance status.');
    }
  };

  const handleTicketResolve = async (id: string, status: 'in_progress' | 'resolved') => {
    try {
      await apiRequest(`/api/support/tickets/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        token,
        body: {
          status,
          adminResponse:
            ticketReplies[id]?.trim() ||
            (status === 'resolved'
              ? 'Resolved by Zero Deposit Operations Desk.'
              : 'Assigned to Operations Specialist.'),
        },
      });
      onToast(`Ticket ${id} marked ${status}.`);
      await loadOverview();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to triage ticket.');
    }
  };

  const handleFraudTriage = async (id: string, status: 'investigating' | 'cleared') => {
    try {
      await apiRequest(`/api/admin/fraud-alerts/${encodeURIComponent(id)}/status`, {
        method: 'POST',
        token,
        body: { status },
      });
      onToast(`Fraud alert ${id} marked ${status}.`);
      await loadOverview();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update fraud alert.');
    }
  };

  if (loading || !data) {
    return (
      <div className="p-6 font-body text-sm text-on-surface-muted">
        Loading Zero Deposit Internal Business Console...
      </div>
    );
  }

  const m = data.metrics;

  return (
    <div className="divide-y divide-outline">
      {/* 6 Business KPI Strip */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 divide-y md:divide-y-0 divide-x divide-outline bg-surface-subtle/50 font-mono tabular-nums">
        <div className="p-4">
          <span className="font-label text-[11px] text-on-surface-muted block">Users (RBAC)</span>
          <span className="text-xl font-semibold text-on-surface">{m.totalUsers}</span>
        </div>
        <div className="p-4">
          <span className="font-label text-[11px] text-on-surface-muted block">
            Properties / Active Leases
          </span>
          <span className="text-xl font-semibold text-on-surface">
            {m.totalProperties} / {m.activeLeases}
          </span>
        </div>
        <div className="p-4">
          <span className="font-label text-[11px] text-on-surface-muted block">
            Guarantee Fee MRR
          </span>
          <span className="text-xl font-semibold text-primary">
            {formatInr(m.monthlySubscriptionRevenueInr)}
          </span>
        </div>
        <div className="p-4">
          <span className="font-label text-[11px] text-on-surface-muted block">
            Services Commission
          </span>
          <span className="text-xl font-semibold text-success">
            {formatInr(m.serviceCommissionRevenueInr)}
          </span>
        </div>
        <div className="p-4">
          <span className="font-label text-[11px] text-on-surface-muted block">Paid Rent GTV</span>
          <span className="text-xl font-semibold text-on-surface">
            {formatInr(m.gtvRentVolumeInr)}
          </span>
        </div>
        <div className="p-4">
          <span className="font-label text-[11px] text-on-surface-muted block">Open Fraud Alerts</span>
          <span
            className={`text-xl font-semibold ${
              m.openFraudAlerts > 0 ? 'text-error' : 'text-success'
            }`}
          >
            {m.openFraudAlerts}
          </span>
        </div>
      </section>

      {/* Console Sub-Tabs */}
      <section className="px-6 py-3 bg-surface-subtle flex flex-wrap items-center gap-2">
        {[
          { key: 'desk', label: 'Partner Finance & Bookings' },
          { key: 'users', label: `User & KYC Directory (${data.users.length})` },
          { key: 'support', label: `Support Desk (${data.supportTickets.length})` },
          { key: 'fraud_claims', label: `Fraud Alerts & Claims (${data.fraudAlerts.length})` },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() =>
              setActiveSubTab(tab.key as 'desk' | 'users' | 'support' | 'fraud_claims')
            }
            className={`h-8 px-3 rounded font-label text-xs font-medium cursor-pointer transition-colors ${
              activeSubTab === tab.key
                ? 'bg-primary text-on-primary'
                : 'bg-surface border border-outline text-on-surface-muted hover:text-on-surface'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </section>

      {/* Sub-Tab 1: Partner Finance Review + Service Commissions */}
      {activeSubTab === 'desk' && (
        <section className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="font-headline text-lg font-semibold text-on-surface flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-primary" aria-hidden="true" />
              <span>Financial Partner Applications Desk</span>
            </h3>
            <div className="space-y-3">
              {data.financeApplications.map((app) => (
                <div
                  key={app.id}
                  className="border border-outline rounded-lg p-4 bg-surface space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-title text-sm font-semibold text-on-surface">
                        {app.applicant_name || 'Member'} · {app.partner_name}
                      </p>
                      <p className="font-mono text-xs text-on-surface-muted tabular-nums">
                        {app.application_type.replace(/_/g, ' ')} ·{' '}
                        {formatInr(app.requested_deposit_inr)}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-surface-subtle border border-outline font-label text-xs capitalize">
                      {app.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleFinanceDecision(app.id, 'approved')}
                      className="h-7 px-2.5 rounded bg-primary-soft text-primary font-label text-xs font-medium hover:bg-primary hover:text-on-primary transition-colors cursor-pointer"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFinanceDecision(app.id, 'active')}
                      className="h-7 px-2.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium cursor-pointer"
                    >
                      Activate Cover
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFinanceDecision(app.id, 'declined')}
                      className="h-7 px-2.5 rounded border border-outline text-error font-label text-xs font-medium cursor-pointer"
                    >
                      Decline
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="font-headline text-lg font-semibold text-on-surface flex items-center gap-2">
              <Wrench className="w-4 h-4 text-primary" aria-hidden="true" />
              <span>Service Providers & Commissions Ledger</span>
            </h3>
            <div className="border border-outline rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                    <th className="py-2 px-3">Service / Provider</th>
                    <th className="py-2 px-3">Booked By</th>
                    <th className="py-2 px-3">GTV</th>
                    <th className="py-2 px-3">Commission</th>
                    <th className="py-2 px-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline font-mono text-xs tabular-nums">
                  {data.serviceBookings.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 px-3 font-sans">
                        <span className="font-semibold text-on-surface block">{b.service_name}</span>
                        <span className="text-[11px] text-on-surface-muted">{b.provider_name}</span>
                      </td>
                      <td className="py-2.5 px-3 font-sans text-on-surface-muted">
                        {b.booked_by_name || 'Member'}
                      </td>
                      <td className="py-2.5 px-3">{formatInr(b.base_price_inr)}</td>
                      <td className="py-2.5 px-3 text-success font-semibold">
                        {formatInr(b.commission_inr)}
                      </td>
                      <td className="py-2.5 px-3 capitalize">{b.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {/* Sub-Tab 2: Users & KYC Directory */}
      {activeSubTab === 'users' && (
        <section className="p-6 space-y-4">
          <h3 className="font-headline text-lg font-semibold text-on-surface flex items-center gap-2">
            <Users className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Tenant, Landlord, Property Manager & Ops Directory</span>
          </h3>
          <div className="border border-outline rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                  <th className="py-2.5 px-4">Member</th>
                  <th className="py-2.5 px-4">Contact</th>
                  <th className="py-2.5 px-4">City</th>
                  <th className="py-2.5 px-4">Assigned Roles</th>
                  <th className="py-2.5 px-4">KYC Status</th>
                  <th className="py-2.5 px-4">CIBIL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline font-mono text-xs tabular-nums">
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4 font-sans font-semibold text-on-surface">
                      {u.full_name || 'Zero Deposit Member'}
                    </td>
                    <td className="py-3 px-4 text-on-surface-muted">{u.email || u.phone || u.id}</td>
                    <td className="py-3 px-4 font-sans">{u.city || 'Bengaluru'}</td>
                    <td className="py-3 px-4 text-primary font-semibold">{u.roles_csv || 'tenant'}</td>
                    <td className="py-3 px-4 capitalize">{u.kyc_status || 'pending'}</td>
                    <td className="py-3 px-4">{u.cibil_score ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Sub-Tab 3: Support Tickets Triage */}
      {activeSubTab === 'support' && (
        <section className="p-6 space-y-4">
          <h3 className="font-headline text-lg font-semibold text-on-surface flex items-center gap-2">
            <LifeBuoy className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Support Tickets & Escalations Queue</span>
          </h3>
          <div className="space-y-3">
            {data.supportTickets.map((t) => (
              <div key={t.id} className="border border-outline rounded-lg p-4 bg-surface space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-semibold text-primary mr-2">
                      {t.id}
                    </span>
                    <span className="font-title text-sm font-semibold text-on-surface">
                      {t.subject}
                    </span>
                    <span className="font-label text-xs text-on-surface-muted ml-2">
                      · {t.user_name || 'Member'} ({t.category.replace(/_/g, ' ')})
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-label text-xs font-medium capitalize ${
                      t.status === 'resolved'
                        ? 'bg-success-container text-on-success-container'
                        : 'bg-warning-container text-on-warning-container'
                    }`}
                  >
                    {t.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <p className="font-body text-xs text-on-surface-muted">{t.message}</p>

                {t.status !== 'resolved' ? (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <input
                      type="text"
                      value={ticketReplies[t.id] || ''}
                      onChange={(e) =>
                        setTicketReplies((prev) => ({ ...prev, [t.id]: e.target.value }))
                      }
                      placeholder="Write official ops response..."
                      className="flex-1 min-w-[220px] h-8 px-2.5 rounded border border-outline bg-surface-subtle text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleTicketResolve(t.id, 'in_progress')}
                      className="h-8 px-3 rounded border border-outline font-label text-xs cursor-pointer"
                    >
                      In Progress
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTicketResolve(t.id, 'resolved')}
                      className="h-8 px-3 rounded bg-primary text-on-primary font-label text-xs font-medium cursor-pointer"
                    >
                      Resolve Ticket
                    </button>
                  </div>
                ) : (
                  t.admin_response && (
                    <p className="font-mono text-xs text-success bg-success-container/30 border border-outline rounded p-2">
                      Ops Response: {t.admin_response}
                    </p>
                  )
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Sub-Tab 4: Fraud Alerts & Claims */}
      {activeSubTab === 'fraud_claims' && (
        <section className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="font-headline text-lg font-semibold text-on-surface flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-error" aria-hidden="true" />
              <span>Fraud Detection & Risk Alerts</span>
            </h3>
            {data.fraudAlerts.map((f) => (
              <div key={f.id} className="border border-outline rounded-lg p-4 bg-surface space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-title text-sm font-semibold text-on-surface">
                    {f.alert_type} · {f.target_name || 'Account'}
                  </span>
                  <span className="font-mono text-xs uppercase px-2 py-0.5 rounded bg-surface-subtle border border-outline">
                    {f.severity} · {f.status}
                  </span>
                </div>
                <p className="font-body text-xs text-on-surface-muted">{f.details}</p>
                {f.status !== 'cleared' && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleFraudTriage(f.id, 'investigating')}
                      className="h-7 px-2.5 rounded border border-outline font-label text-xs cursor-pointer"
                    >
                      Mark Investigating
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFraudTriage(f.id, 'cleared')}
                      className="h-7 px-2.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium cursor-pointer"
                    >
                      Clear Alert
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-3">
            <h3 className="font-headline text-lg font-semibold text-on-surface flex items-center gap-2">
              <AlertOctagon className="w-4 h-4 text-primary" aria-hidden="true" />
              <span>Deposit Claims & Disputes Ledger</span>
            </h3>
            <div className="border border-outline rounded-lg divide-y divide-outline">
              {data.claims.map((c) => (
                <div key={c.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-title text-sm font-semibold text-on-surface">{c.title}</p>
                    <p className="font-label text-xs text-on-surface-muted">{c.category}</p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <span className="text-sm font-semibold text-on-surface block">
                      {formatInr(c.amount_inr)}
                    </span>
                    <span className="text-[11px] text-primary">{c.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
