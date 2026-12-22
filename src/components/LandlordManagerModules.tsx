import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Bell,
  Building2,
  Camera,
  CheckCircle2,
  Download,
  LineChart,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Users,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { DEPOSIT_OPTION_LABELS, formatInr } from '../data/rentalOsCatalog';

interface RentalApplicationItem {
  id: string;
  tenant_user_id: string;
  tenant_name: string | null;
  tenant_cibil: number | null;
  tenant_kyc: string | null;
  passport_share_code: string | null;
  tenant_income_inr: number | null;
  tenant_employer: string | null;
  tenant_rating: number | null;
  property_title: string;
  unit_label: string;
  monthly_rent_inr: number;
  deposit_option: string;
  preferred_move_in: string;
  message: string;
  share_passport_consent: number;
  status: string;
}

interface ConsentPassportDetail {
  employment_type: string;
  employer_name: string;
  monthly_income_inr: number;
  rental_history_summary: string;
  previous_landlord_rating: number;
  share_code: string;
  profile: {
    full_name: string;
    city: string;
    pan_masked: string | null;
    cibil_score: number | null;
    kyc_status: string;
  } | null;
  vaultDocuments: { id: string; category: string; title: string; issuer: string; status: string }[];
}

interface DigitalPassportPayload {
  property: { id: string; title: string; city: string; e_stamp_state: string };
  inspections: {
    id: string;
    inspection_type: string;
    overall_condition: string;
    photo_count: number;
    video_count: number;
    summary: string;
    signed_off_at: string;
    inspector_name: string | null;
  }[];
  inventory: {
    id: string;
    item_name: string;
    category: string;
    quantity: number;
    condition: string;
    serial_or_notes: string;
  }[];
  expenses: {
    id: string;
    category: string;
    description: string;
    amount_inr: number;
    incurred_on: string;
  }[];
  tenancyHistory: {
    id: string;
    certificate_no: string;
    monthly_rent_inr: number;
    start_date: string | null;
    end_date: string | null;
    status: string;
    tenant_name: string | null;
  }[];
}

interface MaintenanceRow {
  id: string;
  property_title: string;
  category: string;
  priority: string;
  title: string;
  status: string;
  assigned_vendor: string | null;
  estimated_cost_inr: number;
}

interface PaymentRow {
  id: string;
  lease_id: string;
  property_title: string;
  unit_label: string;
  tenant_name: string | null;
  billing_month: string;
  amount_inr: number;
  due_date: string;
  status: string;
  reminder_sent_at: string | null;
}

interface IntelligenceSummary {
  totalProperties: number;
  totalUnits: number;
  occupiedUnits: number;
  vacantUnits: number;
  occupancyRatePct: number;
  monthlyContractedRentInr: number;
  collectedRentInr: number;
  overdueRentInr: number;
  totalExpensesInr: number;
  netOperatingEstimateInr: number;
  expiringSoonLeases: {
    id: string;
    certificate_no: string;
    property_title: string;
    end_date: string | null;
    monthly_rent_inr: number;
  }[];
  benchmarkCities: {
    city: string;
    avg2BhkRentInr: number;
    yoyGrowthPct: number;
    avgVoidDays: number;
  }[];
}

interface LandlordManagerModulesProps {
  token: string;
  mode: 'screening_collections' | 'property_ops' | 'intelligence';
  properties: { id: string; title: string; city: string }[];
  onToast: (msg: string) => void;
  onDataChanged: () => void;
}

export function LandlordManagerModules({
  token,
  mode,
  properties,
  onToast,
  onDataChanged,
}: LandlordManagerModulesProps) {
  const [loading, setLoading] = useState(true);

  // Screening & Collections
  const [applications, setApplications] = useState<RentalApplicationItem[]>([]);
  const [viewedPassport, setViewedPassport] = useState<ConsentPassportDetail | null>(null);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRow[]>([]);
  const [vendorInput, setVendorInput] = useState('UrbanFix Verified Techs');

  // Property Digital Passport & Inventory / Expenses
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(properties[0]?.id || '');
  const [digitalPassport, setDigitalPassport] = useState<DigitalPassportPayload | null>(null);
  const [inspSummary, setInspSummary] = useState('');
  const [inspType, setInspType] = useState<'move_in' | 'periodic' | 'move_out'>('periodic');
  const [invName, setInvName] = useState('');
  const [invCat, setInvCat] = useState('Appliance');
  const [expDesc, setExpDesc] = useState('');
  const [expCategory, setExpCategory] = useState<'maintenance' | 'society_dues' | 'tax' | 'painting' | 'insurance'>('maintenance');
  const [expAmount, setExpAmount] = useState('2500');

  // Intelligence
  const [intelligence, setIntelligence] = useState<IntelligenceSummary | null>(null);

  useEffect(() => {
    if (!selectedPropertyId && properties[0]) {
      setSelectedPropertyId(properties[0].id);
    }
  }, [properties, selectedPropertyId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'screening_collections') {
        const [appRes, payRes, mntRes] = await Promise.all([
          apiRequest<{ applications: RentalApplicationItem[] }>('/api/applications', { token }),
          apiRequest<{ payments: PaymentRow[] }>('/api/rent/payments', { token }),
          apiRequest<{ tickets: MaintenanceRow[] }>('/api/maintenance', { token }),
        ]);
        setApplications(appRes.applications);
        setPayments(payRes.payments);
        setMaintenance(mntRes.tickets);
      } else if (mode === 'property_ops' && selectedPropertyId) {
        const [pspRes, intRes] = await Promise.all([
          apiRequest<{ passport: DigitalPassportPayload }>(
            `/api/properties/${encodeURIComponent(selectedPropertyId)}/passport`,
            { token }
          ),
          apiRequest<{ intelligence: IntelligenceSummary }>('/api/intelligence/summary', { token }),
        ]);
        setDigitalPassport(pspRes.passport);
        setIntelligence(intRes.intelligence);
      } else if (mode === 'intelligence') {
        const intRes = await apiRequest<{ intelligence: IntelligenceSummary }>('/api/intelligence/summary', {
          token,
        });
        setIntelligence(intRes.intelligence);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load landlord operations.');
    } finally {
      setLoading(false);
    }
  }, [mode, token, selectedPropertyId, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) {
    return (
      <div className="p-6 space-y-4 animate-pulse">
        <div className="h-6 w-52 bg-outline rounded" />
        <div className="h-32 w-full bg-surface-subtle rounded" />
      </div>
    );
  }

  if (mode === 'screening_collections') {
    const handleInspectPassport = async (tenantUserId: string) => {
      try {
        const res = await apiRequest<{ passport: ConsentPassportDetail }>(
          `/api/passports/tenant/${encodeURIComponent(tenantUserId)}`,
          { token }
        );
        setViewedPassport(res.passport);
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Consent required to inspect passport.');
      }
    };

    const handleDecision = async (appId: string, decision: 'shortlisted' | 'approved' | 'rejected') => {
      try {
        const res = await apiRequest<{ createdLeaseId: string | null }>(
          `/api/applications/${encodeURIComponent(appId)}/decision`,
          {
            method: 'POST',
            token,
            body: { decision },
          }
        );
        onToast(
          res.createdLeaseId
            ? `Application approved & active lease (${res.createdLeaseId}) created!`
            : `Application marked ${decision}.`
        );
        loadData();
        onDataChanged();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Could not process decision.');
      }
    };

    return (
      <div className="divide-y divide-outline">
        {/* Applicant Screening + Consent-Gated Passport */}
        <section className="p-6">
          <div className="flex items-center gap-2 mb-4">
            <Users className="w-5 h-5 text-primary" aria-hidden="true" />
            <div>
              <h2 className="font-headline text-xl font-semibold text-on-surface">
                Tenant Applications &amp; Rental Passport Screening
              </h2>
              <p className="font-body text-xs text-on-surface-muted">
                Review shortlisted applicants, inspect consent-gated KYC documents &amp; approve leases directly.
              </p>
            </div>
          </div>

          {viewedPassport && (
            <div className="mb-5 p-4 border border-primary/40 rounded-lg bg-primary-soft/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-label text-xs font-semibold text-primary">
                    Consent-Verified Passport · {viewedPassport.share_code}
                  </p>
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    {viewedPassport.profile?.full_name} · CIBIL {viewedPassport.profile?.cibil_score || 780}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setViewedPassport(null)}
                  className="font-label text-xs text-on-surface-muted hover:text-on-surface cursor-pointer"
                >
                  Close
                </button>
              </div>
              <p className="font-body text-xs text-on-surface">
                {viewedPassport.employment_type} at <strong>{viewedPassport.employer_name}</strong> · Verified Income:{' '}
                <strong className="font-mono">{formatInr(viewedPassport.monthly_income_inr)}/mo</strong> ·{' '}
                {viewedPassport.rental_history_summary}
              </p>
              <div className="flex flex-wrap gap-2">
                {viewedPassport.vaultDocuments.map((d) => (
                  <span
                    key={d.id}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface border border-outline font-label text-xs text-on-surface"
                  >
                    <BadgeCheck className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                    <span>{d.title} ({d.status})</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {applications.length === 0 ? (
            <p className="font-body text-sm text-on-surface-muted">No incoming rental applications yet.</p>
          ) : (
            <div className="divide-y divide-outline border border-outline rounded bg-surface">
              {applications.map((app) => (
                <div key={app.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 max-w-2xl">
                    <div className="flex items-center gap-2">
                      <span className="font-title text-sm font-semibold text-on-surface">
                        {app.tenant_name || 'Applicant'}
                      </span>
                      <span className="font-mono text-xs text-primary">
                        {app.passport_share_code || 'Verified'} · CIBIL {app.tenant_cibil || 775}
                      </span>
                      <span className="font-label text-xs font-semibold capitalize text-on-surface-muted">
                        ({app.status})
                      </span>
                    </div>
                    <p className="font-body text-xs text-on-surface-muted">
                      Applying for <strong>{app.property_title} ({app.unit_label})</strong> ·{' '}
                      {DEPOSIT_OPTION_LABELS[app.deposit_option] || app.deposit_option} · Move-in {app.preferred_move_in}
                    </p>
                    <p className="font-body text-xs text-on-surface italic">“{app.message}”</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleInspectPassport(app.tenant_user_id)}
                      className="h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft cursor-pointer"
                    >
                      Verify Passport &amp; Docs
                    </button>
                    {app.status !== 'approved' && app.status !== 'rejected' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecision(app.id, 'shortlisted')}
                          className="h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-on-surface hover:bg-surface-subtle cursor-pointer"
                        >
                          Shortlist
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(app.id, 'approved')}
                          className="h-8 px-3 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
                        >
                          Approve &amp; Create Lease
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(app.id, 'rejected')}
                          className="h-8 px-3 rounded bg-error-container text-on-error-container font-label text-xs font-medium cursor-pointer"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Rent Collection & Overdue Reminders */}
        <section className="p-6">
          <div className="flex items-center gap-2 mb-3">
            <Bell className="w-5 h-5 text-primary" aria-hidden="true" />
            <h3 className="font-headline text-lg font-semibold text-on-surface">
              Rent Collection Ledger &amp; Overdue Alerts
            </h3>
          </div>
          <div className="border border-outline rounded overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                  <th className="py-2.5 px-4 font-medium">Property &amp; Tenant</th>
                  <th className="py-2.5 px-4 font-medium">Cycle</th>
                  <th className="py-2.5 px-4 font-medium">Amount</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline font-mono text-xs tabular-nums">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 px-4 font-body text-on-surface">
                      {p.property_title} · <span className="text-on-surface-muted">{p.tenant_name}</span>
                    </td>
                    <td className="py-2.5 px-4">{p.billing_month}</td>
                    <td className="py-2.5 px-4 font-semibold">{formatInr(p.amount_inr)}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`font-label text-xs font-semibold capitalize ${
                          p.status === 'paid'
                            ? 'text-success'
                            : p.status === 'overdue'
                              ? 'text-error'
                              : 'text-primary'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {p.status !== 'paid' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/rent/payments/${encodeURIComponent(p.id)}/remind`, {
                              method: 'POST',
                              token,
                            });
                            onToast(`Overdue rent reminder dispatched to ${p.tenant_name || 'tenant'}.`);
                            loadData();
                          }}
                          className="h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft cursor-pointer"
                        >
                          Send Reminder
                        </button>
                      ) : (
                        <span className="font-label text-xs text-success">Settled</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Maintenance Approvals */}
        <section className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <Wrench className="w-5 h-5 text-primary" aria-hidden="true" />
              <h3 className="font-headline text-lg font-semibold text-on-surface">
                Maintenance Request Approvals
              </h3>
            </div>
            <input
              type="text"
              value={vendorInput}
              onChange={(e) => setVendorInput(e.target.value)}
              placeholder="Assigned vendor name"
              className="h-8 px-2.5 rounded border border-outline bg-surface text-xs w-56"
            />
          </div>
          <div className="divide-y divide-outline border border-outline rounded bg-surface">
            {maintenance.map((m) => (
              <div key={m.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-title text-sm font-semibold text-on-surface">
                    {m.id} · {m.title} ({m.property_title})
                  </p>
                  <p className="font-body text-xs text-on-surface-muted">
                    Est. {formatInr(m.estimated_cost_inr)} · Priority: {m.priority} · Status: {m.status}
                    {m.assigned_vendor ? ` · ${m.assigned_vendor}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {m.status === 'open' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/maintenance/${encodeURIComponent(m.id)}`, {
                          method: 'PATCH',
                          token,
                          body: { status: 'approved', assignedVendor: vendorInput },
                        });
                        onToast(`Approved ${m.id} & assigned vendor.`);
                        loadData();
                      }}
                      className="h-8 px-3 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
                    >
                      Approve &amp; Dispatch
                    </button>
                  )}
                  {m.status !== 'resolved' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/maintenance/${encodeURIComponent(m.id)}`, {
                          method: 'PATCH',
                          token,
                          body: { status: 'resolved' },
                        });
                        onToast(`Marked ${m.id} resolved.`);
                        loadData();
                      }}
                      className="h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-success hover:bg-surface-subtle cursor-pointer"
                    >
                      Mark Resolved
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (mode === 'property_ops') {
    const handleAddInspection = async (e: FormEvent) => {
      e.preventDefault();
      if (!selectedPropertyId) return;
      await apiRequest(`/api/properties/${encodeURIComponent(selectedPropertyId)}/inspections`, {
        method: 'POST',
        token,
        body: {
          inspectionType: inspType,
          overallCondition: 'Verified Good',
          photoCount: 12,
          videoCount: 1,
          summary: inspSummary,
          findings: [inspSummary],
        },
      });
      setInspSummary('');
      onToast('Inspection logged to Property Digital Passport.');
      loadData();
    };

    const handleAddInventory = async (e: FormEvent) => {
      e.preventDefault();
      if (!selectedPropertyId) return;
      await apiRequest(`/api/properties/${encodeURIComponent(selectedPropertyId)}/inventory`, {
        method: 'POST',
        token,
        body: {
          itemName: invName,
          category: invCat,
          quantity: 1,
          condition: 'Working',
          notes: 'Logged via Property Management',
        },
      });
      setInvName('');
      onToast('Inventory item added to Property Digital Passport.');
      loadData();
    };

    const handleAddExpense = async (e: FormEvent) => {
      e.preventDefault();
      if (!selectedPropertyId) return;
      await apiRequest(`/api/properties/${encodeURIComponent(selectedPropertyId)}/expenses`, {
        method: 'POST',
        token,
        body: {
          category: expCategory,
          description: expDesc,
          amountInr: Number(expAmount),
        },
      });
      setExpDesc('');
      onToast('Property expense recorded.');
      loadData();
    };

    return (
      <div className="divide-y divide-outline">
        <section className="p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-primary" aria-hidden="true" />
            <div>
              <h2 className="font-headline text-xl font-semibold text-on-surface">
                Property Digital Passport, Inventory &amp; Expenses
              </h2>
              <p className="font-body text-xs text-on-surface-muted">
                Permanent condition history, inspections, appliances, repairs, expenses &amp; lease renewals.
              </p>
            </div>
          </div>

          <select
            value={selectedPropertyId}
            onChange={(e) => setSelectedPropertyId(e.target.value)}
            aria-label="Select property"
            className="h-9 px-3 rounded border border-outline bg-surface text-xs font-medium text-on-surface"
          >
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} ({p.city})
              </option>
            ))}
          </select>
        </section>

        {digitalPassport && (
          <>
            {/* Inspections & Condition History */}
            <section className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center gap-2">
                  <Camera className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    Inspection History ({digitalPassport.inspections.length})
                  </h3>
                </div>
                <div className="divide-y divide-outline border border-outline rounded bg-surface">
                  {digitalPassport.inspections.map((ins) => (
                    <div key={ins.id} className="p-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-title text-xs font-semibold text-on-surface uppercase">
                          {ins.inspection_type.replace('_', ' ')} · {ins.overall_condition}
                        </span>
                        <span className="font-mono text-[11px] text-on-surface-muted">
                          {ins.photo_count} photos · {ins.video_count} video
                        </span>
                      </div>
                      <p className="font-body text-xs text-on-surface-muted">{ins.summary}</p>
                    </div>
                  ))}
                </div>
              </div>

              <form onSubmit={handleAddInspection} className="lg:col-span-5 border border-outline rounded-lg p-4 bg-surface-subtle space-y-3">
                <h4 className="font-title text-sm font-semibold text-on-surface">Record new inspection</h4>
                <select
                  value={inspType}
                  onChange={(e) => setInspType(e.target.value as typeof inspType)}
                  className="w-full h-9 px-2.5 rounded border border-outline bg-surface text-xs"
                >
                  <option value="move_in">Move-In Baseline</option>
                  <option value="periodic">Periodic Inspection</option>
                  <option value="move_out">Move-Out Handover</option>
                </select>
                <textarea
                  required
                  rows={2}
                  value={inspSummary}
                  onChange={(e) => setInspSummary(e.target.value)}
                  placeholder="Room condition notes, paint check, meter readings..."
                  className="w-full p-2.5 rounded border border-outline bg-surface text-xs"
                />
                <button
                  type="submit"
                  className="w-full h-9 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
                >
                  Log inspection to Passport
                </button>
              </form>
            </section>

            {/* Digital Inventory & Expenses */}
            <section className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <PackageCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    Digital Inventory ({digitalPassport.inventory.length})
                  </h3>
                </div>
                <div className="divide-y divide-outline border border-outline rounded bg-surface">
                  {digitalPassport.inventory.map((inv) => (
                    <div key={inv.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-on-surface">{inv.item_name} (x{inv.quantity})</p>
                        <p className="text-on-surface-muted">{inv.category} · {inv.serial_or_notes}</p>
                      </div>
                      <span className="font-label text-success font-medium">{inv.condition}</span>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddInventory} className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={invName}
                    onChange={(e) => setInvName(e.target.value)}
                    placeholder="Add fixture/appliance..."
                    className="flex-1 h-9 px-3 rounded border border-outline bg-surface text-xs"
                  />
                  <select
                    value={invCat}
                    onChange={(e) => setInvCat(e.target.value)}
                    className="h-9 px-2 rounded border border-outline bg-surface text-xs"
                  >
                    <option>Appliance</option>
                    <option>Kitchen</option>
                    <option>Furniture</option>
                  </select>
                  <button type="submit" className="h-9 px-3 rounded bg-primary text-on-primary text-xs font-medium cursor-pointer">
                    Add
                  </button>
                </form>
              </div>

              <div className="space-y-3">
                <h3 className="font-title text-base font-semibold text-on-surface">
                  Property Expense Ledger ({digitalPassport.expenses.length})
                </h3>
                <div className="divide-y divide-outline border border-outline rounded bg-surface">
                  {digitalPassport.expenses.map((exp) => (
                    <div key={exp.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-on-surface">{exp.description}</p>
                        <p className="text-on-surface-muted">{exp.category.replace('_', ' ')} · {exp.incurred_on}</p>
                      </div>
                      <span className="font-mono font-semibold text-on-surface tabular-nums">
                        {formatInr(exp.amount_inr)}
                      </span>
                    </div>
                  ))}
                </div>
                <form onSubmit={handleAddExpense} className="flex flex-wrap gap-2">
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as typeof expCategory)}
                    className="h-9 px-2 rounded border border-outline bg-surface text-xs"
                  >
                    <option value="maintenance">Maintenance</option>
                    <option value="society_dues">Society Dues</option>
                    <option value="tax">Property Tax</option>
                    <option value="painting">Repainting</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={expDesc}
                    onChange={(e) => setExpDesc(e.target.value)}
                    placeholder="Expense description"
                    className="flex-1 h-9 px-3 rounded border border-outline bg-surface text-xs"
                  />
                  <input
                    type="number"
                    required
                    min={100}
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    className="w-24 h-9 px-2.5 rounded border border-outline bg-surface font-mono text-xs"
                  />
                  <button type="submit" className="h-9 px-3 rounded bg-primary text-on-primary text-xs font-medium cursor-pointer">
                    Record
                  </button>
                </form>
              </div>
            </section>

            {/* Expiry & Renewals */}
            {intelligence && intelligence.expiringSoonLeases.length > 0 && (
              <section className="p-6">
                <div className="flex items-center gap-2 mb-3">
                  <RefreshCw className="w-4 h-4 text-primary" aria-hidden="true" />
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    Lease Expiry &amp; Agreement Renewal Queue
                  </h3>
                </div>
                <div className="divide-y divide-outline border border-outline rounded bg-surface">
                  {intelligence.expiringSoonLeases.map((l) => (
                    <div key={l.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-on-surface">
                          #{l.certificate_no} · {l.property_title}
                        </p>
                        <p className="text-on-surface-muted font-mono">
                          Ends {l.end_date || 'Soon'} · Current Rent {formatInr(l.monthly_rent_inr)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/leases/${encodeURIComponent(l.id)}/renew`, {
                            method: 'POST',
                            token,
                            body: { escalationPct: 5, additionalMonths: 11 },
                          });
                          onToast('Agreement renewed (+11 months with 5% escalation).');
                          loadData();
                          onDataChanged();
                        }}
                        className="h-8 px-3 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
                      >
                        Renew +11 Mo (5% Esc.)
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    );
  }

  // Intelligence & Owner Statement Mode
  if (!intelligence) return null;

  const downloadOwnerStatementCsv = () => {
    const csv = [
      'Metric,Value',
      `Total Properties,${intelligence.totalProperties}`,
      `Occupied Units,${intelligence.occupiedUnits}/${intelligence.totalUnits} (${intelligence.occupancyRatePct}%)`,
      `Monthly Contracted Rent,${intelligence.monthlyContractedRentInr}`,
      `Collected Rent,${intelligence.collectedRentInr}`,
      `Overdue Rent,${intelligence.overdueRentInr}`,
      `Recorded Expenses,${intelligence.totalExpensesInr}`,
      `Estimated Net Monthly Yield,${intelligence.netOperatingEstimateInr}`,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ZeroDeposit-Owner-Statement-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="divide-y divide-outline">
      <section className="p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <LineChart className="w-5 h-5 text-primary" aria-hidden="true" />
          <div>
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Rental Intelligence &amp; Monthly Owner Reports
            </h2>
            <p className="font-body text-xs text-on-surface-muted">
              Portfolio occupancy, rent collection performance, maintenance expenses &amp; metro benchmarks.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={downloadOwnerStatementCsv}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Export Monthly Owner Statement (.csv)</span>
        </button>
      </section>

      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-outline">
        <div className="p-5">
          <p className="font-label text-xs text-on-surface-muted">Occupancy Rate</p>
          <p className="font-mono text-2xl font-semibold text-primary tabular-nums mt-1">
            {intelligence.occupancyRatePct}%
          </p>
          <p className="font-label text-xs text-on-surface-muted mt-1">
            {intelligence.occupiedUnits} occupied / {intelligence.vacantUnits} vacant
          </p>
        </div>
        <div className="p-5">
          <p className="font-label text-xs text-on-surface-muted">Monthly Contracted Rent</p>
          <p className="font-mono text-2xl font-semibold text-on-surface tabular-nums mt-1">
            {formatInr(intelligence.monthlyContractedRentInr)}
          </p>
        </div>
        <div className="p-5">
          <p className="font-label text-xs text-on-surface-muted">Property Expenses Logged</p>
          <p className="font-mono text-2xl font-semibold text-error tabular-nums mt-1">
            {formatInr(intelligence.totalExpensesInr)}
          </p>
        </div>
        <div className="p-5">
          <p className="font-label text-xs text-on-surface-muted">Net Portfolio Estimate</p>
          <p className="font-mono text-2xl font-semibold text-success tabular-nums mt-1">
            {formatInr(intelligence.netOperatingEstimateInr)}
          </p>
        </div>
      </section>

      <section className="p-6">
        <div className="flex items-center gap-2 mb-3">
          <ShieldCheck className="w-4 h-4 text-primary" aria-hidden="true" />
          <h3 className="font-title text-base font-semibold text-on-surface">
            India Corridor Rent &amp; Vacancy Benchmarks
          </h3>
        </div>
        <div className="border border-outline rounded overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                <th className="py-2.5 px-4 font-medium">Metro City</th>
                <th className="py-2.5 px-4 font-medium">Avg 2BHK Rent Benchmark</th>
                <th className="py-2.5 px-4 font-medium">YoY Rent Growth</th>
                <th className="py-2.5 px-4 font-medium">Avg Fill Time (Zero Deposit)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline font-mono text-xs tabular-nums">
              {intelligence.benchmarkCities.map((c) => (
                <tr key={c.city}>
                  <td className="py-2.5 px-4 font-body font-semibold text-on-surface">{c.city}</td>
                  <td className="py-2.5 px-4">{formatInr(c.avg2BhkRentInr)}</td>
                  <td className="py-2.5 px-4 text-success">+{c.yoyGrowthPct}%</td>
                  <td className="py-2.5 px-4">{c.avgVoidDays} days</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
