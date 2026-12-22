import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Calendar,
  CheckCircle2,
  CreditCard,
  IndianRupee,
  Landmark,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { formatInr, type HomeServiceCatalogItem } from '../data/rentalOsCatalog';
import { EligibilityFlowView } from './EligibilityFlowView';

interface FinanceApplicationRow {
  id: string;
  user_id: string;
  property_id: string | null;
  property_title: string | null;
  applicant_name: string | null;
  application_type: 'zero_deposit_guarantee' | 'reduced_deposit' | 'deposit_installment';
  partner_name: string;
  partner_verified: number;
  requested_deposit_inr: number;
  financed_amount_inr: number;
  monthly_fee_or_emi_inr: number;
  tenure_months: number;
  status: string;
  terms_summary: string;
  created_at: string;
}

interface ServiceBookingRow {
  id: string;
  user_id: string;
  property_id: string | null;
  property_title: string | null;
  booked_by_name: string | null;
  service_slug: string;
  service_name: string;
  provider_name: string;
  scheduled_date: string;
  base_price_inr: number;
  commission_inr: number;
  status: 'confirmed' | 'completed' | 'cancelled';
  notes: string;
  created_at: string;
}

interface RentalFinanceAndServicesProps {
  token: string;
  mode: 'finance' | 'services' | 'eligibility';
  properties: { id: string; title: string; city: string }[];
  leases: { id: string; certificate_no: string; property_title: string }[];
  onToast: (msg: string) => void;
  onDataChanged: () => void;
}

const FINANCE_TYPE_LABELS: Record<string, string> = {
  zero_deposit_guarantee: 'Zero-Deposit Partner Guarantee',
  reduced_deposit: 'Reduced Deposit (20% Cash + 80% Surety)',
  deposit_installment: 'Deposit EMI Installment Line',
};

export function RentalFinanceAndServices({
  token,
  mode,
  properties,
  leases,
  onToast,
  onDataChanged,
}: RentalFinanceAndServicesProps) {
  const [financeTab, setFinanceTab] = useState<'hub' | 'eligibility'>(
    mode === 'eligibility' ? 'eligibility' : 'hub'
  );
  const [loading, setLoading] = useState(true);

  // Finance Hub State
  const [financeApps, setFinanceApps] = useState<FinanceApplicationRow[]>([]);
  const [appType, setAppType] = useState<
    'zero_deposit_guarantee' | 'reduced_deposit' | 'deposit_installment'
  >('zero_deposit_guarantee');
  const [finPropertyId, setFinPropertyId] = useState<string>(properties[0]?.id || '');
  const [requestedDeposit, setRequestedDeposit] = useState('150000');
  const [tenureMonths, setTenureMonths] = useState('11');
  const [submittingFinance, setSubmittingFinance] = useState(false);

  // Services Marketplace State
  const [catalog, setCatalog] = useState<HomeServiceCatalogItem[]>([]);
  const [bookings, setBookings] = useState<ServiceBookingRow[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [selectedService, setSelectedService] = useState<HomeServiceCatalogItem | null>(null);
  const [bookingPropId, setBookingPropId] = useState<string>(properties[0]?.id || '');
  const [bookingLeaseId, setBookingLeaseId] = useState<string>(leases[0]?.id || '');
  const [scheduledDate, setScheduledDate] = useState('2027-01-08');
  const [bookingNotes, setBookingNotes] = useState('');
  const [submittingBooking, setSubmittingBooking] = useState(false);

  useEffect(() => {
    setFinanceTab(mode === 'eligibility' ? 'eligibility' : 'hub');
  }, [mode]);

  useEffect(() => {
    if (!finPropertyId && properties[0]) setFinPropertyId(properties[0].id);
    if (!bookingPropId && properties[0]) setBookingPropId(properties[0].id);
    if (!bookingLeaseId && leases[0]) setBookingLeaseId(leases[0].id);
  }, [properties, leases, finPropertyId, bookingPropId, bookingLeaseId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'finance' || mode === 'eligibility') {
        const res = await apiRequest<{ applications: FinanceApplicationRow[] }>(
          '/api/finance/applications',
          { token }
        );
        setFinanceApps(res.applications);
      } else {
        const res = await apiRequest<{
          bookings: ServiceBookingRow[];
          catalog: HomeServiceCatalogItem[];
        }>('/api/services/bookings', { token });
        setBookings(res.bookings);
        setCatalog(res.catalog);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load module data.');
    } finally {
      setLoading(false);
    }
  }, [mode, token, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleFinanceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingFinance(true);
    try {
      await apiRequest('/api/finance/applications', {
        method: 'POST',
        token,
        body: {
          applicationType: appType,
          propertyId: finPropertyId || null,
          requestedDepositInr: Number(requestedDeposit || 150000),
          tenureMonths: Number(tenureMonths || 11),
        },
      });
      onToast('Deposit finance application routed to regulated partner desk.');
      await loadData();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit finance application.');
    } finally {
      setSubmittingFinance(false);
    }
  };

  const handleServiceBookSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedService) return;
    setSubmittingBooking(true);
    try {
      await apiRequest('/api/services/bookings', {
        method: 'POST',
        token,
        body: {
          serviceSlug: selectedService.slug,
          propertyId: bookingPropId || null,
          leaseId: bookingLeaseId || null,
          scheduledDate,
          notes: bookingNotes,
        },
      });
      onToast(`${selectedService.name} booked with ${selectedService.providerName}.`);
      setSelectedService(null);
      setBookingNotes('');
      await loadData();
      onDataChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to confirm service booking.');
    } finally {
      setSubmittingBooking(false);
    }
  };

  const handleBookingStatus = async (bookingId: string, status: 'completed' | 'cancelled') => {
    try {
      await apiRequest(`/api/services/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'PATCH',
        token,
        body: { status },
      });
      onToast(`Service booking marked ${status}.`);
      await loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update booking status.');
    }
  };

  // ================= DEPOSIT FINANCE & PARTNER ELIGIBILITY =================
  if (mode === 'finance' || mode === 'eligibility') {
    const reqAmt = Math.max(10000, Number(requestedDeposit || 0));
    const tenure = Math.max(3, Math.min(24, Number(tenureMonths || 11)));
    const estimatedMonthly =
      appType === 'zero_deposit_guarantee'
        ? Math.max(450, Math.round(reqAmt * 0.0069))
        : appType === 'reduced_deposit'
          ? Math.max(390, Math.round(reqAmt * 0.0052))
          : Math.round((reqAmt * 1.075) / tenure);

    return (
      <div className="divide-y divide-outline">
        {/* Sub-Navigation Toggle + Regulatory Disclosure */}
        <section className="p-6 bg-surface-subtle/60 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFinanceTab('hub')}
              className={`h-9 px-3.5 rounded font-label text-xs font-medium transition-colors cursor-pointer ${
                financeTab === 'hub'
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface hover:bg-surface-subtle'
              }`}
            >
              Deposit Finance & Partner Desk
            </button>
            <button
              type="button"
              onClick={() => setFinanceTab('eligibility')}
              className={`h-9 px-3.5 rounded font-label text-xs font-medium transition-colors cursor-pointer ${
                financeTab === 'eligibility'
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface hover:bg-surface-subtle'
              }`}
            >
              90-Sec DPDP Eligibility Check
            </button>
          </div>

          <p className="font-mono text-[11px] text-on-surface-muted flex items-center gap-1.5">
            <Landmark className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
            <span>
              All guarantees, surety bonds & deposit EMIs are underwritten exclusively by RBI-registered NBFC / regulated insurance partners.
            </span>
          </p>
        </section>

        {financeTab === 'eligibility' ? (
          <EligibilityFlowView
            token={token}
            onDataMutated={() => {
              loadData();
              onDataChanged();
            }}
            onToast={onToast}
          />
        ) : (
          <>
            {/* 3 Regulated Deposit Structures + Application Form */}
            <section className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-4">
                <div>
                  <p className="font-label text-xs font-semibold text-primary mb-1">
                    Category 3 · Rental Finance & Deposit Alternatives
                  </p>
                  <h2 className="font-headline text-xl font-semibold text-on-surface">
                    Apply with authorised NBFC & surety partners
                  </h2>
                  <p className="font-body text-sm text-on-surface-muted mt-1">
                    Replace stagnant 6-month cash security deposits with transparent partner guarantees, 20/80 surety splits, or monthly EMI lines.
                  </p>
                </div>

                <form
                  onSubmit={handleFinanceSubmit}
                  className="border border-outline rounded-lg bg-surface p-5 space-y-4"
                >
                  <div>
                    <label className="block font-label text-xs font-medium text-on-surface mb-1">
                      Finance Product
                    </label>
                    <select
                      value={appType}
                      onChange={(e) =>
                        setAppType(
                          e.target.value as
                            | 'zero_deposit_guarantee'
                            | 'reduced_deposit'
                            | 'deposit_installment'
                        )
                      }
                      className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface"
                    >
                      <option value="zero_deposit_guarantee">
                        Zero-Deposit Partner Guarantee (KredSafe NBFC)
                      </option>
                      <option value="reduced_deposit">
                        Reduced Deposit 20% + 80% Surety (Kotak Surety Desk)
                      </option>
                      <option value="deposit_installment">
                        Deposit EMI Installment Loan (Fibe / Liquiloans NBFC)
                      </option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-label text-xs font-medium text-on-surface mb-1">
                        Target Deposit (INR)
                      </label>
                      <input
                        type="number"
                        min={10000}
                        step={5000}
                        value={requestedDeposit}
                        onChange={(e) => setRequestedDeposit(e.target.value)}
                        className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm tabular-nums"
                        required
                      />
                    </div>
                    <div>
                      <label className="block font-label text-xs font-medium text-on-surface mb-1">
                        Tenure (Months)
                      </label>
                      <input
                        type="number"
                        min={3}
                        max={24}
                        value={tenureMonths}
                        onChange={(e) => setTenureMonths(e.target.value)}
                        className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm tabular-nums"
                        required
                      />
                    </div>
                  </div>

                  {properties.length > 0 && (
                    <div>
                      <label className="block font-label text-xs font-medium text-on-surface mb-1">
                        Property Reference (Optional)
                      </label>
                      <select
                        value={finPropertyId}
                        onChange={(e) => setFinPropertyId(e.target.value)}
                        className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface"
                      >
                        <option value="">General Portable Pre-Approval</option>
                        {properties.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title} ({p.city})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="p-3.5 rounded bg-surface-subtle border border-outline flex items-center justify-between">
                    <div>
                      <span className="font-label text-xs text-on-surface-muted block">
                        Transparent Monthly {appType === 'deposit_installment' ? 'EMI' : 'Partner Fee'}
                      </span>
                      <span className="font-mono text-lg font-semibold text-primary tabular-nums">
                        {formatInr(estimatedMonthly)} / mo
                      </span>
                    </div>
                    <span className="font-mono text-xs text-on-surface-muted">
                      {appType === 'zero_deposit_guarantee'
                        ? '₹0 Cash Upfront'
                        : appType === 'reduced_deposit'
                          ? `${formatInr(reqAmt * 0.2)} Cash Upfront`
                          : '7.5% Partner APR'}
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingFinance}
                    className="w-full h-10 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {submittingFinance
                      ? 'Submitting to partner desk...'
                      : 'Submit Finance Application'}
                  </button>
                </form>
              </div>

              <div className="lg:col-span-7 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-headline text-lg font-semibold text-on-surface">
                    Regulated finance & digital deposit records
                  </h3>
                  <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                    {financeApps.length} application{financeApps.length === 1 ? '' : 's'}
                  </span>
                </div>

                {loading ? (
                  <p className="font-body text-sm text-on-surface-muted">
                    Loading partner records...
                  </p>
                ) : financeApps.length === 0 ? (
                  <div className="border border-outline rounded-lg bg-surface-subtle p-6 text-sm text-on-surface-muted">
                    No deposit finance applications submitted yet. Submit an application on the left or run the 90-second DPDP eligibility check.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {financeApps.map((app) => (
                      <article
                        key={app.id}
                        className="border border-outline rounded-lg bg-surface p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-semibold text-primary">
                                {app.id}
                              </span>
                              <span className="font-label text-xs text-on-surface-muted">
                                · {FINANCE_TYPE_LABELS[app.application_type] || app.application_type}
                              </span>
                            </div>
                            <h4 className="font-title text-sm font-semibold text-on-surface mt-0.5">
                              {app.partner_name}{' '}
                              {app.partner_verified === 1 && (
                                <BadgeCheck
                                  className="inline w-4 h-4 text-primary ml-1"
                                  aria-label="Verified Regulated Partner"
                                />
                              )}
                            </h4>
                            {app.property_title && (
                              <p className="font-body text-xs text-on-surface-muted">
                                Property: {app.property_title}
                              </p>
                            )}
                          </div>

                          <span
                            className={`px-2.5 py-1 rounded font-label text-xs font-medium capitalize ${
                              app.status === 'active' || app.status === 'approved'
                                ? 'bg-success-container text-on-success-container'
                                : app.status === 'declined'
                                  ? 'bg-error-container text-error'
                                  : 'bg-warning-container text-on-warning-container'
                            }`}
                          >
                            {app.status.replace(/_/g, ' ')}
                          </span>
                        </div>

                        <div className="grid grid-cols-3 gap-3 pt-2 border-t border-outline font-mono text-xs tabular-nums">
                          <div>
                            <span className="text-on-surface-muted block">Deposit Limit</span>
                            <span className="font-semibold text-on-surface">
                              {formatInr(app.requested_deposit_inr)}
                            </span>
                          </div>
                          <div>
                            <span className="text-on-surface-muted block">Partner Financed</span>
                            <span className="font-semibold text-primary">
                              {formatInr(app.financed_amount_inr)}
                            </span>
                          </div>
                          <div>
                            <span className="text-on-surface-muted block">Monthly Fee / EMI</span>
                            <span className="font-semibold text-on-surface">
                              {formatInr(app.monthly_fee_or_emi_inr)} ({app.tenure_months}m)
                            </span>
                          </div>
                        </div>

                        <p className="font-body text-xs text-on-surface-muted bg-surface-subtle border border-outline rounded p-2.5">
                          {app.terms_summary}
                        </p>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    );
  }

  // ================= HOME SERVICES MARKETPLACE (11 CATEGORIES) =================
  const categories = ['All', ...Array.from(new Set(catalog.map((c) => c.category)))];
  const filteredCatalog =
    categoryFilter === 'All' ? catalog : catalog.filter((c) => c.category === categoryFilter);

  return (
    <div className="divide-y divide-outline">
      {/* Header & Category Filter */}
      <section className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-label text-xs font-semibold text-primary mb-1">
              Category 5 · Verified Home Services Marketplace
            </p>
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Book verified move-in, repair & rental add-on services
            </h2>
          </div>
          <span className="font-mono text-xs text-on-surface-muted tabular-nums">
            {catalog.length} vetted categories · Transparent SLAs
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`h-8 px-3 rounded font-label text-xs font-medium capitalize transition-colors cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface border border-outline text-on-surface-muted hover:text-on-surface'
              }`}
            >
              {cat.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
      </section>

      {/* Booking Drawer / Inline Panel when a service is clicked */}
      {selectedService && (
        <section className="p-6 bg-primary-soft/40 border-b border-outline">
          <form
            onSubmit={handleServiceBookSubmit}
            className="bg-surface border border-primary/40 rounded-lg p-5 space-y-4 max-w-3xl"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-label text-xs font-semibold text-primary">
                  Confirm Service Booking · {selectedService.providerName}
                </p>
                <h3 className="font-headline text-lg font-semibold text-on-surface">
                  {selectedService.name} — {formatInr(selectedService.basePriceInr)}
                </h3>
                <p className="font-body text-xs text-on-surface-muted mt-0.5">
                  {selectedService.description} (Turnaround: {selectedService.turnaround})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedService(null)}
                className="font-label text-xs text-on-surface-muted hover:text-on-surface cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block font-label text-xs font-medium text-on-surface mb-1">
                  Property
                </label>
                <select
                  value={bookingPropId}
                  onChange={(e) => setBookingPropId(e.target.value)}
                  className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface"
                >
                  <option value="">Select property...</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-label text-xs font-medium text-on-surface mb-1">
                  Scheduled Date
                </label>
                <input
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm"
                  required
                />
              </div>
              <div>
                <label className="block font-label text-xs font-medium text-on-surface mb-1">
                  Instructions / Access Slot
                </label>
                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="e.g., Gate pass approved, 10 AM slot"
                  className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="font-mono text-xs text-on-surface-muted">
                Platform commission ({selectedService.platformCommissionPct}%):{' '}
                {formatInr(
                  (selectedService.basePriceInr * selectedService.platformCommissionPct) / 100
                )}{' '}
                included in partner rate
              </span>
              <button
                type="submit"
                disabled={submittingBooking}
                className="h-10 px-5 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer disabled:opacity-60"
              >
                {submittingBooking ? 'Booking...' : 'Confirm Booking'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* 11 Services Grid */}
      <section className="p-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredCatalog.map((item) => (
            <article
              key={item.slug}
              className="border border-outline rounded-lg bg-surface p-4 flex flex-col justify-between gap-3 hover:border-primary/40 transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-wide text-primary font-semibold">
                    {item.category.replace(/_/g, ' ')}
                  </span>
                  <span className="font-mono text-xs font-semibold text-on-surface tabular-nums">
                    {formatInr(item.basePriceInr)}
                  </span>
                </div>
                <h3 className="font-title text-base font-semibold text-on-surface">{item.name}</h3>
                <p className="font-body text-xs text-on-surface-muted leading-relaxed">
                  {item.description}
                </p>
              </div>

              <div className="pt-3 border-t border-outline flex items-center justify-between gap-2">
                <div className="font-mono text-[11px] text-on-surface-muted">
                  <span className="block text-on-surface font-medium">{item.providerName}</span>
                  <span>{item.turnaround}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedService(item)}
                  className="h-8 px-3 rounded bg-primary-soft text-primary font-label text-xs font-medium hover:bg-primary hover:text-on-primary transition-colors cursor-pointer shrink-0"
                >
                  Book
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Active & Past Service Bookings */}
      <section className="p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-headline text-lg font-semibold text-on-surface flex items-center gap-2">
            <Wrench className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Your scheduled & completed service bookings</span>
          </h3>
          <span className="font-mono text-xs text-on-surface-muted tabular-nums">
            {bookings.length} booking{bookings.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading ? (
          <p className="font-body text-sm text-on-surface-muted">Loading bookings...</p>
        ) : bookings.length === 0 ? (
          <div className="border border-outline rounded bg-surface-subtle p-5 text-sm text-on-surface-muted">
            No home services booked yet. Pick a category above to schedule verified move-in or maintenance services.
          </div>
        ) : (
          <div className="border border-outline rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                  <th className="py-2.5 px-4">Service</th>
                  <th className="py-2.5 px-4">Provider</th>
                  <th className="py-2.5 px-4">Property</th>
                  <th className="py-2.5 px-4">Date</th>
                  <th className="py-2.5 px-4">Price</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline font-mono text-xs tabular-nums">
                {bookings.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 px-4 font-sans font-semibold text-on-surface">
                      {b.service_name}
                    </td>
                    <td className="py-3 px-4 font-sans text-on-surface-muted">{b.provider_name}</td>
                    <td className="py-3 px-4 font-sans text-on-surface-muted">
                      {b.property_title || 'General Booking'}
                    </td>
                    <td className="py-3 px-4">{b.scheduled_date}</td>
                    <td className="py-3 px-4 font-semibold text-on-surface">
                      {formatInr(b.base_price_inr)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded font-label text-xs font-medium capitalize ${
                          b.status === 'completed'
                            ? 'bg-success-container text-on-success-container'
                            : b.status === 'cancelled'
                              ? 'bg-surface-subtle border border-outline text-on-surface-muted'
                              : 'bg-primary-soft text-primary'
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {b.status === 'confirmed' && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleBookingStatus(b.id, 'completed')}
                            className="px-2 py-1 rounded bg-success-container text-on-success-container font-label text-[11px] font-medium cursor-pointer"
                          >
                            Mark Done
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBookingStatus(b.id, 'cancelled')}
                            className="px-2 py-1 rounded border border-outline text-on-surface-muted font-label text-[11px] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
