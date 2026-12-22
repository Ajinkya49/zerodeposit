import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Download,
  FileCheck2,
  Home,
  IndianRupee,
  LifeBuoy,
  Lock,
  Receipt,
  Search,
  Share2,
  Users,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import {
  DEPOSIT_OPTION_LABELS,
  formatInr,
  LISTING_TYPE_LABELS,
  type MarketplaceListing,
} from '../data/rentalOsCatalog';

interface PassportData {
  id: string;
  employment_type: string;
  employer_name: string;
  monthly_income_inr: number;
  pan_verified: number;
  aadhaar_verified: number;
  income_verified: number;
  rental_history_summary: string;
  previous_landlord_rating: number;
  share_code: string;
  sharedWithUserIds: string[];
  profile: {
    full_name: string;
    city: string;
    pan_masked: string | null;
    cibil_score: number | null;
    kyc_status: string;
  } | null;
  landlordDirectory: { id: string; full_name: string; city: string }[];
}

interface VaultDoc {
  id: string;
  category: string;
  title: string;
  issuer: string;
  status: string;
  checksum_sha256: string;
  created_at: string;
}

interface RentalApplicationRow {
  id: string;
  property_title: string;
  city: string;
  unit_label: string;
  monthly_rent_inr: number;
  deposit_option: string;
  preferred_move_in: string;
  status: string;
  created_at: string;
}

interface RentPaymentRow {
  id: string;
  lease_id: string;
  property_title: string;
  unit_label: string;
  billing_month: string;
  amount_inr: number;
  due_date: string;
  paid_at: string | null;
  payment_method: string;
  receipt_no: string;
  status: string;
}

interface SettlementRow {
  id: string;
  certificate_no: string;
  property_title: string;
  deposit_mode: string;
  total_protected_inr: number;
  claimed_deductions_inr: number;
  refundable_inr: number;
  dispute_status: string;
  breakdown: { item: string; claimedInr: number; status: string }[];
}

interface RoommateSplitRow {
  id: string;
  title: string;
  category: string;
  total_amount_inr: number;
  split_count: number;
  share_per_person_inr: number;
  roommateNames: string[];
  settled_count: number;
  due_date: string;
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

interface SupportTicketRow {
  id: string;
  category: string;
  subject: string;
  status: string;
  admin_response: string | null;
  created_at: string;
}

interface TenantPortalModulesProps {
  token: string;
  mode: 'search_apps' | 'passport_vault' | 'payments_splits' | 'care_support';
  properties: { id: string; title: string }[];
  leases: { id: string; certificate_no: string; property_title: string }[];
  preselectedUnitId?: string | null;
  onToast: (msg: string) => void;
  onDataChanged: () => void;
}

function downloadRentReceipt(payment: RentPaymentRow) {
  const lines = [
    'ZERO DEPOSIT — OFFICIAL RENT RECEIPT (HRA COMPLIANT)',
    '--------------------------------------------------------',
    `Receipt No:    ${payment.receipt_no}`,
    `Property:      ${payment.property_title} (${payment.unit_label})`,
    `Billing Month: ${payment.billing_month}`,
    `Amount Paid:   INR ${payment.amount_inr.toLocaleString('en-IN')}`,
    `Payment Mode:  ${payment.payment_method}`,
    `Status:        ${payment.status.toUpperCase()}`,
    `Paid Timestamp:${payment.paid_at || 'Pending'}`,
  ].join('\n');
  const blob = new Blob([lines], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${payment.receipt_no}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function TenantPortalModules({
  token,
  mode,
  properties,
  leases,
  preselectedUnitId,
  onToast,
  onDataChanged,
}: TenantPortalModulesProps) {
  const [loading, setLoading] = useState(true);

  // Search & Applications
  const [listings, setListings] = useState<MarketplaceListing[]>([]);
  const [applications, setApplications] = useState<RentalApplicationRow[]>([]);
  const [searchText, setSearchText] = useState('');
  const [cityFilter, setCityFilter] = useState('All');
  const [applyTarget, setApplyTarget] = useState<MarketplaceListing | null>(null);
  const [applyDepositOpt, setApplyDepositOpt] = useState<'zero_deposit' | 'reduced_deposit' | 'installment' | 'standard'>('zero_deposit');
  const [applyMoveIn, setApplyMoveIn] = useState('2027-01-15');
  const [applyMsg, setApplyMsg] = useState('Relocating for work; attaching my verified Zero Deposit Passport.');
  const [applyConsent, setApplyConsent] = useState(true);

  // Passport & Vault
  const [passport, setPassport] = useState<PassportData | null>(null);
  const [vaultDocs, setVaultDocs] = useState<VaultDoc[]>([]);
  const [empType, setEmpType] = useState('');
  const [empName, setEmpName] = useState('');
  const [empIncome, setEmpIncome] = useState('');
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<'identity' | 'income' | 'rental' | 'agreement'>('income');
  const [docIssuer, setDocIssuer] = useState('Account Aggregator / Employer');

  // Payments, Settlements, Roommates
  const [payments, setPayments] = useState<RentPaymentRow[]>([]);
  const [settlements, setSettlements] = useState<SettlementRow[]>([]);
  const [splits, setSplits] = useState<RoommateSplitRow[]>([]);
  const [splitTitle, setSplitTitle] = useState('');
  const [splitAmount, setSplitAmount] = useState('2800');
  const [splitRoommates, setSplitRoommates] = useState('Rohan Kulkarni, Siddharth Menon');
  const [disputeNote, setDisputeNote] = useState('');

  // Maintenance & Support
  const [maintenance, setMaintenance] = useState<MaintenanceRow[]>([]);
  const [supportTickets, setSupportTickets] = useState<SupportTicketRow[]>([]);
  const [mntTitle, setMntTitle] = useState('');
  const [mntCategory, setMntCategory] = useState<'plumbing' | 'electrical' | 'appliance' | 'painting' | 'structural'>('plumbing');
  const [mntPriority, setMntPriority] = useState<'low' | 'medium' | 'urgent'>('medium');
  const [supSubject, setSupSubject] = useState('');
  const [supCategory, setSupCategory] = useState<'rent_billing' | 'agreement' | 'deposit_claim' | 'service_partner' | 'account_kyc'>('rent_billing');
  const [supMessage, setSupMessage] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'search_apps') {
        const [listRes, appsRes] = await Promise.all([
          apiRequest<{ listings: MarketplaceListing[] }>('/api/marketplace/listings'),
          apiRequest<{ applications: RentalApplicationRow[] }>('/api/applications', { token }),
        ]);
        setListings(listRes.listings);
        setApplications(appsRes.applications);
        if (preselectedUnitId) {
          const matched = listRes.listings.find((l) => l.unit_id === preselectedUnitId);
          if (matched) setApplyTarget(matched);
        }
      } else if (mode === 'passport_vault') {
        const [pspRes, vaultRes] = await Promise.all([
          apiRequest<{ passport: PassportData }>('/api/tenant/passport', { token }),
          apiRequest<{ documents: VaultDoc[] }>('/api/tenant/vault', { token }),
        ]);
        setPassport(pspRes.passport);
        setEmpType(pspRes.passport.employment_type);
        setEmpName(pspRes.passport.employer_name);
        setEmpIncome(String(pspRes.passport.monthly_income_inr));
        setVaultDocs(vaultRes.documents);
      } else if (mode === 'payments_splits') {
        const [payRes, stlRes, splRes] = await Promise.all([
          apiRequest<{ payments: RentPaymentRow[] }>('/api/rent/payments', { token }),
          apiRequest<{ settlements: SettlementRow[] }>('/api/settlements', { token }),
          apiRequest<{ splits: RoommateSplitRow[] }>('/api/roommates/splits', { token }),
        ]);
        setPayments(payRes.payments);
        setSettlements(stlRes.settlements);
        setSplits(splRes.splits);
      } else if (mode === 'care_support') {
        const [mntRes, supRes] = await Promise.all([
          apiRequest<{ tickets: MaintenanceRow[] }>('/api/maintenance', { token }),
          apiRequest<{ tickets: SupportTicketRow[] }>('/api/support/tickets', { token }),
        ]);
        setMaintenance(mntRes.tickets);
        setSupportTickets(supRes.tickets);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to load tenant module.');
    } finally {
      setLoading(false);
    }
  }, [mode, token, preselectedUnitId, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  if (loading) {
    return (
      <div className="p-6 space-y-4 animate-pulse">
        <div className="h-6 w-56 bg-outline rounded" />
        <div className="h-28 w-full bg-surface-subtle rounded" />
      </div>
    );
  }

  if (mode === 'search_apps') {
    const filtered = listings.filter((l) => {
      if (cityFilter !== 'All' && l.city !== cityFilter) return false;
      if (searchText.trim()) {
        const q = searchText.toLowerCase();
        return (
          l.title.toLowerCase().includes(q) ||
          l.locality.toLowerCase().includes(q) ||
          l.bhk_type.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const handleSubmitApp = async (e: FormEvent) => {
      e.preventDefault();
      if (!applyTarget) return;
      try {
        await apiRequest('/api/applications', {
          method: 'POST',
          token,
          body: {
            unitId: applyTarget.unit_id,
            depositOption: applyDepositOpt,
            preferredMoveIn: applyMoveIn,
            message: applyMsg,
            sharePassportConsent: applyConsent,
          },
        });
        onToast(`Application submitted for ${applyTarget.title}`);
        setApplyTarget(null);
        loadData();
        onDataChanged();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Could not submit application.');
      }
    };

    return (
      <div className="divide-y divide-outline">
        <section className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="font-headline text-xl font-semibold text-on-surface">
                Search verified flats, PGs &amp; shared accommodations
              </h2>
              <p className="font-body text-sm text-on-surface-muted">
                Apply digitally in one click by sharing your Portable Rental Passport.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-4 h-4 text-on-surface-muted absolute left-3 top-2.5" aria-hidden="true" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Search HSR, Whitefield, 2BHK..."
                  className="h-9 pl-9 pr-3 rounded border border-outline bg-surface text-xs text-on-surface focus:outline-none focus:border-primary"
                />
              </div>
              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value)}
                className="h-9 px-2.5 rounded border border-outline bg-surface text-xs text-on-surface focus:outline-none focus:border-primary"
              >
                <option value="All">All Cities</option>
                <option value="Bengaluru">Bengaluru</option>
                <option value="Mumbai">Mumbai</option>
                <option value="Delhi NCR">Delhi NCR</option>
              </select>
            </div>
          </div>

          {applyTarget && (
            <form
              onSubmit={handleSubmitApp}
              className="mb-6 p-5 rounded-lg border border-primary/40 bg-primary-soft/40 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-label text-xs font-semibold text-primary">Digital Rental Application</p>
                  <h3 className="font-title text-base font-semibold text-on-surface">
                    {applyTarget.title} · {applyTarget.unit_label} ({formatInr(applyTarget.monthly_rent_inr)}/mo)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setApplyTarget(null)}
                  className="font-label text-xs text-on-surface-muted hover:text-on-surface cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-label text-xs font-medium text-on-surface mb-1">
                    Deposit preference
                  </label>
                  <select
                    value={applyDepositOpt}
                    onChange={(e) => setApplyDepositOpt(e.target.value as typeof applyDepositOpt)}
                    className="w-full h-9 px-2.5 rounded border border-outline bg-surface text-xs text-on-surface"
                  >
                    <option value="zero_deposit">Zero Deposit Guarantee</option>
                    <option value="reduced_deposit">Reduced Deposit + Surety</option>
                    <option value="installment">Deposit EMI Installments</option>
                    <option value="standard">Standard Cash Deposit</option>
                  </select>
                </div>
                <div>
                  <label className="block font-label text-xs font-medium text-on-surface mb-1">
                    Preferred move-in date
                  </label>
                  <input
                    type="date"
                    value={applyMoveIn}
                    onChange={(e) => setApplyMoveIn(e.target.value)}
                    className="w-full h-9 px-2.5 rounded border border-outline bg-surface font-mono text-xs text-on-surface"
                  />
                </div>
                <div>
                  <label className="block font-label text-xs font-medium text-on-surface mb-1">
                    Intro message to owner
                  </label>
                  <input
                    type="text"
                    value={applyMsg}
                    onChange={(e) => setApplyMsg(e.target.value)}
                    className="w-full h-9 px-2.5 rounded border border-outline bg-surface text-xs text-on-surface"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-on-surface cursor-pointer">
                <input
                  type="checkbox"
                  checked={applyConsent}
                  onChange={(e) => setApplyConsent(e.target.checked)}
                />
                <span>Grant consent to share my Portable Rental Passport &amp; Document Vault with {applyTarget.landlord_name || 'the landlord'}.</span>
              </label>
              <button
                type="submit"
                className="h-9 px-4 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
              >
                Submit digital application
              </button>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((item) => (
              <div key={item.unit_id} className="border border-outline rounded-lg p-4 bg-surface flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs font-label text-primary mb-1">
                    <span>{LISTING_TYPE_LABELS[item.listing_type] || item.listing_type}</span>
                    <span className="text-on-surface-muted">{item.unit_status}</span>
                  </div>
                  <h3 className="font-title text-sm font-semibold text-on-surface">{item.title}</h3>
                  <p className="font-body text-xs text-on-surface-muted mt-0.5">
                    {item.locality}, {item.city} · {item.bhk_type} · {item.furnishing}
                  </p>
                  <div className="mt-3 flex items-baseline justify-between font-mono text-xs tabular-nums">
                    <span className="text-sm font-semibold text-on-surface">{formatInr(item.monthly_rent_inr)}/mo</span>
                    <span className="text-success font-medium">{DEPOSIT_OPTION_LABELS[item.deposit_option]}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setApplyTarget(item);
                    setApplyDepositOpt(item.deposit_option);
                  }}
                  className="h-9 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
                >
                  Apply with Rental Passport
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="p-6">
          <h3 className="font-headline text-lg font-semibold text-on-surface mb-3">
            My submitted rental applications ({applications.length})
          </h3>
          {applications.length === 0 ? (
            <p className="font-body text-sm text-on-surface-muted">No active applications submitted yet.</p>
          ) : (
            <div className="border border-outline rounded overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                    <th className="py-2.5 px-4 font-medium">Property</th>
                    <th className="py-2.5 px-4 font-medium">Monthly Rent</th>
                    <th className="py-2.5 px-4 font-medium">Deposit Option</th>
                    <th className="py-2.5 px-4 font-medium">Move-In</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline font-mono text-xs tabular-nums">
                  {applications.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2.5 px-4 font-body font-medium text-on-surface">
                        {a.property_title} ({a.unit_label})
                      </td>
                      <td className="py-2.5 px-4">{formatInr(a.monthly_rent_inr)}</td>
                      <td className="py-2.5 px-4 font-body">{DEPOSIT_OPTION_LABELS[a.deposit_option] || a.deposit_option}</td>
                      <td className="py-2.5 px-4">{a.preferred_move_in}</td>
                      <td className="py-2.5 px-4 font-label font-semibold capitalize text-primary">
                        {a.status}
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

  if (mode === 'passport_vault' && passport) {
    const handleSavePassport = async (e: FormEvent) => {
      e.preventDefault();
      try {
        const res = await apiRequest<{ passport: PassportData }>('/api/tenant/passport', {
          method: 'PUT',
          token,
          body: {
            employmentType: empType,
            employerName: empName,
            monthlyIncomeInr: Number(empIncome),
          },
        });
        setPassport(res.passport);
        onToast('Portable Rental Passport updated.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Unable to save passport.');
      }
    };

    const handleToggleShare = async (targetUserId: string, currentlyShared: boolean) => {
      try {
        const res = await apiRequest<{ passport: PassportData }>('/api/tenant/passport/share', {
          method: 'POST',
          token,
          body: { targetUserId, grantConsent: !currentlyShared },
        });
        setPassport(res.passport);
        onToast(!currentlyShared ? 'Consent granted to landlord.' : 'Passport access revoked.');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to update sharing consent.');
      }
    };

    const handleAddVaultDoc = async (e: FormEvent) => {
      e.preventDefault();
      try {
        await apiRequest('/api/tenant/vault', {
          method: 'POST',
          token,
          body: { category: docCategory, title: docTitle, issuer: docIssuer },
        });
        setDocTitle('');
        onToast('Document added to encrypted Document Vault.');
        loadData();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Upload failed.');
      }
    };

    return (
      <div className="divide-y divide-outline">
        <section className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 border border-outline rounded-lg p-5 bg-surface space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-outline">
              <div>
                <p className="font-label text-xs font-semibold text-primary">Portable Rental Passport</p>
                <h2 className="font-headline text-xl font-semibold text-on-surface">
                  {passport.profile?.full_name || 'Verified Tenant'} · {passport.share_code}
                </h2>
              </div>
              <div className="text-right font-mono text-xs tabular-nums">
                <span className="text-on-surface-muted block">CIBIL / Rating</span>
                <span className="text-base font-semibold text-success">
                  {passport.profile?.cibil_score || 780} · ★ {passport.previous_landlord_rating}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs font-label">
              <div className="p-2.5 rounded bg-success-container text-on-success-container flex items-center gap-1.5">
                <BadgeCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>PAN &amp; Aadhaar KYC</span>
              </div>
              <div className="p-2.5 rounded bg-success-container text-on-success-container flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>AA Income Verified</span>
              </div>
              <div className="p-2.5 rounded bg-primary-soft text-primary flex items-center gap-1.5">
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Consent-Gated Share</span>
              </div>
            </div>

            <form onSubmit={handleSavePassport} className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <div>
                <label className="block font-label text-xs font-medium text-on-surface mb-1">Employment Type</label>
                <input
                  type="text"
                  value={empType}
                  onChange={(e) => setEmpType(e.target.value)}
                  className="w-full h-9 px-3 rounded border border-outline bg-surface text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="block font-label text-xs font-medium text-on-surface mb-1">Employer Name</label>
                <input
                  type="text"
                  value={empName}
                  onChange={(e) => setEmpName(e.target.value)}
                  className="w-full h-9 px-3 rounded border border-outline bg-surface text-xs text-on-surface"
                />
              </div>
              <div>
                <label className="block font-label text-xs font-medium text-on-surface mb-1">Net Monthly Income (₹)</label>
                <input
                  type="number"
                  min={10000}
                  value={empIncome}
                  onChange={(e) => setEmpIncome(e.target.value)}
                  className="w-full h-9 px-3 rounded border border-outline bg-surface font-mono text-xs text-on-surface"
                />
              </div>
              <div className="sm:col-span-3 flex items-center justify-between gap-2 pt-1">
                <p className="font-body text-xs text-on-surface-muted">{passport.rental_history_summary}</p>
                <button
                  type="submit"
                  className="h-9 px-4 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer shrink-0"
                >
                  Update Passport
                </button>
              </div>
            </form>
          </div>

          <div className="lg:col-span-5 border border-outline rounded-lg p-5 bg-surface-subtle space-y-3">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-primary" aria-hidden="true" />
              <h3 className="font-title text-base font-semibold text-on-surface">
                Consent-Gated Landlord Access
              </h3>
            </div>
            <p className="font-body text-xs text-on-surface-muted">
              Only authorized landlords/managers toggled below can view your income, KYC &amp; Vault docs.
            </p>
            <div className="divide-y divide-outline border border-outline rounded bg-surface">
              {passport.landlordDirectory.map((owner) => {
                const isShared = passport.sharedWithUserIds.includes(owner.id);
                return (
                  <div key={owner.id} className="p-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-title text-xs font-semibold text-on-surface">{owner.full_name}</p>
                      <p className="font-label text-[11px] text-on-surface-muted">{owner.city}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleShare(owner.id, isShared)}
                      className={`h-8 px-3 rounded font-label text-xs font-medium cursor-pointer ${
                        isShared
                          ? 'bg-error-container text-on-error-container'
                          : 'bg-primary text-on-primary'
                      }`}
                    >
                      {isShared ? 'Revoke Access' : 'Share Passport'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-headline text-lg font-semibold text-on-surface">
                Secure Document Vault ({vaultDocs.length})
              </h3>
              <p className="font-body text-xs text-on-surface-muted">
                Store identity, salary slips, references &amp; agreements with SHA-256 verification.
              </p>
            </div>
            <form onSubmit={handleAddVaultDoc} className="flex flex-wrap items-center gap-2">
              <select
                value={docCategory}
                onChange={(e) => setDocCategory(e.target.value as typeof docCategory)}
                className="h-9 px-2.5 rounded border border-outline bg-surface text-xs"
              >
                <option value="identity">Identity</option>
                <option value="income">Income</option>
                <option value="rental">Rental History</option>
                <option value="agreement">Agreement</option>
              </select>
              <input
                type="text"
                required
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="e.g. Form 16 FY26 or Payslip"
                className="h-9 px-3 rounded border border-outline bg-surface text-xs w-52"
              />
              <input
                type="text"
                value={docIssuer}
                onChange={(e) => setDocIssuer(e.target.value)}
                placeholder="Issuer"
                className="h-9 px-3 rounded border border-outline bg-surface text-xs w-36"
              />
              <button
                type="submit"
                className="h-9 px-3.5 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
              >
                + Add to Vault
              </button>
            </form>
          </div>

          <div className="divide-y divide-outline border border-outline rounded bg-surface">
            {vaultDocs.map((doc) => (
              <div key={doc.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <FileCheck2 className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-title text-sm font-semibold text-on-surface">{doc.title}</p>
                    <p className="font-mono text-[11px] text-on-surface-muted">
                      {doc.category.toUpperCase()} · {doc.issuer} · SHA256: {doc.checksum_sha256}
                    </p>
                  </div>
                </div>
                <span className="font-label text-xs font-semibold text-success capitalize">{doc.status}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (mode === 'payments_splits') {
    const handlePayRent = async (paymentId: string) => {
      try {
        await apiRequest(`/api/rent/payments/${encodeURIComponent(paymentId)}/pay`, {
          method: 'POST',
          token,
          body: { paymentMethod: 'UPI AutoPay' },
        });
        onToast('Rent paid & official receipt generated.');
        loadData();
        onDataChanged();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Payment failed.');
      }
    };

    const handleCreateSplit = async (e: FormEvent) => {
      e.preventDefault();
      if (!leases[0]) {
        onToast('No active lease found for roommate split.');
        return;
      }
      try {
        await apiRequest('/api/roommates/splits', {
          method: 'POST',
          token,
          body: {
            leaseId: leases[0].id,
            title: splitTitle,
            category: 'utilities',
            totalAmountInr: Number(splitAmount),
            roommateNames: splitRoommates.split(','),
            dueDate: '2027-01-10',
          },
        });
        setSplitTitle('');
        onToast('Shared roommate expense created.');
        loadData();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to create split.');
      }
    };

    const handleDisputeSettlement = async (settlementId: string) => {
      try {
        await apiRequest(`/api/settlements/${encodeURIComponent(settlementId)}/dispute`, {
          method: 'POST',
          token,
          body: { note: disputeNote || 'Submitting timestamped move-in comparison counter-evidence.' },
        });
        setDisputeNote('');
        onToast('Counter-evidence dispute submitted for neutral review.');
        loadData();
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Failed to dispute.');
      }
    };

    return (
      <div className="divide-y divide-outline">
        <section className="p-6">
          <div className="flex items-center gap-2 mb-3">
            <IndianRupee className="w-5 h-5 text-primary" aria-hidden="true" />
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Rent Payments, Reminders &amp; HRA Receipts
            </h2>
          </div>
          <div className="border border-outline rounded overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                  <th className="py-2.5 px-4 font-medium">Month &amp; Unit</th>
                  <th className="py-2.5 px-4 font-medium">Due Date</th>
                  <th className="py-2.5 px-4 font-medium">Amount</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline font-mono text-xs tabular-nums">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-body text-on-surface">
                      <span className="font-semibold">{p.billing_month}</span> · {p.property_title} ({p.unit_label})
                    </td>
                    <td className="py-3 px-4 text-on-surface-muted">{p.due_date}</td>
                    <td className="py-3 px-4 font-semibold text-on-surface">{formatInr(p.amount_inr)}</td>
                    <td className="py-3 px-4">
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
                    <td className="py-3 px-4 text-right space-x-2">
                      {p.status === 'paid' ? (
                        <button
                          type="button"
                          onClick={() => downloadRentReceipt(p)}
                          className="inline-flex items-center gap-1 h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Receipt</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handlePayRent(p.id)}
                          className="h-8 px-3 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
                        >
                          Pay via UPI
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Roommate Management */}
        <section className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-primary" aria-hidden="true" />
              <h3 className="font-headline text-lg font-semibold text-on-surface">
                Roommate Expense &amp; Rent Splitter
              </h3>
            </div>
            <div className="divide-y divide-outline border border-outline rounded bg-surface">
              {splits.length === 0 ? (
                <p className="p-4 text-xs text-on-surface-muted">No roommate splits recorded yet.</p>
              ) : (
                splits.map((s) => (
                  <div key={s.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-title text-sm font-semibold text-on-surface">{s.title}</p>
                      <p className="font-body text-xs text-on-surface-muted">
                        {s.roommateNames.join(', ')} · {formatInr(s.share_per_person_inr)} / person
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                        {s.settled_count}/{s.split_count} paid
                      </span>
                      {s.settled_count < s.split_count && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/roommates/splits/${encodeURIComponent(s.id)}/settle`, {
                              method: 'POST',
                              token,
                            });
                            onToast('Roommate share marked settled.');
                            loadData();
                          }}
                          className="h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft cursor-pointer"
                        >
                          Mark share paid
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <form onSubmit={handleCreateSplit} className="lg:col-span-5 border border-outline rounded-lg p-4 bg-surface-subtle space-y-3">
            <h4 className="font-title text-sm font-semibold text-on-surface">Add shared bill or split</h4>
            <input
              type="text"
              required
              value={splitTitle}
              onChange={(e) => setSplitTitle(e.target.value)}
              placeholder="e.g. January BESCOM + Wi-Fi Bill"
              className="w-full h-9 px-3 rounded border border-outline bg-surface text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                required
                min={100}
                value={splitAmount}
                onChange={(e) => setSplitAmount(e.target.value)}
                placeholder="Total ₹"
                className="h-9 px-3 rounded border border-outline bg-surface font-mono text-xs"
              />
              <input
                type="text"
                value={splitRoommates}
                onChange={(e) => setSplitRoommates(e.target.value)}
                placeholder="Comma separated names"
                className="h-9 px-3 rounded border border-outline bg-surface text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full h-9 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
            >
              Split equally across roommates
            </button>
          </form>
        </section>

        {/* Deposit Settlement Tracker */}
        <section className="p-6">
          <div className="flex items-center gap-2 mb-3">
            <Receipt className="w-5 h-5 text-primary" aria-hidden="true" />
            <h3 className="font-headline text-lg font-semibold text-on-surface">
              Deposit &amp; Exit Settlement Tracker
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {settlements.map((s) => (
              <div key={s.id} className="border border-outline rounded-lg p-4 bg-surface space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-label text-xs font-semibold text-primary">#{s.certificate_no}</p>
                    <p className="font-title text-sm font-semibold text-on-surface">{s.property_title}</p>
                  </div>
                  <span className="font-label text-xs font-semibold capitalize text-primary">
                    {s.dispute_status.replace('_', ' ')}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums bg-surface-subtle p-2.5 rounded border border-outline">
                  <div>
                    <span className="font-label text-[11px] text-on-surface-muted block">Protected</span>
                    <span className="font-semibold">{formatInr(s.total_protected_inr)}</span>
                  </div>
                  <div>
                    <span className="font-label text-[11px] text-on-surface-muted block">Claimed</span>
                    <span className="font-semibold text-error">{formatInr(s.claimed_deductions_inr)}</span>
                  </div>
                  <div>
                    <span className="font-label text-[11px] text-on-surface-muted block">Refundable</span>
                    <span className="font-semibold text-success">{formatInr(s.refundable_inr)}</span>
                  </div>
                </div>
                {s.breakdown.length > 0 && (
                  <div className="text-xs text-on-surface-muted space-y-1">
                    {s.breakdown.map((b, idx) => (
                      <p key={idx}>• {b.item}: {b.status}</p>
                    ))}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={disputeNote}
                    onChange={(e) => setDisputeNote(e.target.value)}
                    placeholder="Add dispute note / photo ref..."
                    className="flex-1 h-8 px-2.5 rounded border border-outline bg-surface text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => handleDisputeSettlement(s.id)}
                    className="h-8 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-primary hover:bg-primary-soft cursor-pointer"
                  >
                    Dispute / Counter
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  // care_support (Maintenance Requests + Support Centre)
  const handleCreateMaintenance = async (e: FormEvent) => {
    e.preventDefault();
    if (!properties[0]) {
      onToast('No property associated with this account yet.');
      return;
    }
    try {
      await apiRequest('/api/maintenance', {
        method: 'POST',
        token,
        body: {
          propertyId: properties[0].id,
          leaseId: leases[0]?.id || null,
          category: mntCategory,
          priority: mntPriority,
          title: mntTitle,
          description: `Submitted via Tenant Maintenance Desk (${mntCategory})`,
        },
      });
      setMntTitle('');
      onToast('Maintenance request logged and sent to landlord/manager.');
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to submit maintenance request.');
    }
  };

  const handleCreateSupport = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/support/tickets', {
        method: 'POST',
        token,
        body: {
          category: supCategory,
          subject: supSubject,
          message: supMessage,
          leaseId: leases[0]?.id || null,
        },
      });
      setSupSubject('');
      setSupMessage('');
      onToast('Support ticket raised with Zero Deposit Helpdesk.');
      loadData();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to create ticket.');
    }
  };

  return (
    <div className="divide-y divide-outline">
      <section className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center gap-2">
            <Wrench className="w-5 h-5 text-primary" aria-hidden="true" />
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Maintenance Requests ({maintenance.length})
            </h2>
          </div>
          <div className="divide-y divide-outline border border-outline rounded bg-surface">
            {maintenance.map((m) => (
              <div key={m.id} className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-title text-sm font-semibold text-on-surface">
                    {m.id} · {m.title}
                  </p>
                  <p className="font-body text-xs text-on-surface-muted">
                    {m.property_title} · {m.category} · Priority: {m.priority}
                    {m.assigned_vendor ? ` · Vendor: ${m.assigned_vendor}` : ''}
                  </p>
                </div>
                <span className="font-label text-xs font-semibold capitalize text-primary">{m.status}</span>
              </div>
            ))}
          </div>
        </div>

        <form onSubmit={handleCreateMaintenance} className="lg:col-span-5 border border-outline rounded-lg p-4 bg-surface-subtle space-y-3">
          <h3 className="font-title text-sm font-semibold text-on-surface">Report plumbing, electrical or appliance issue</h3>
          <input
            type="text"
            required
            value={mntTitle}
            onChange={(e) => setMntTitle(e.target.value)}
            placeholder="e.g. Geyser thermostat tripping MCB"
            className="w-full h-9 px-3 rounded border border-outline bg-surface text-xs"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={mntCategory}
              onChange={(e) => setMntCategory(e.target.value as typeof mntCategory)}
              className="h-9 px-2.5 rounded border border-outline bg-surface text-xs"
            >
              <option value="plumbing">Plumbing</option>
              <option value="electrical">Electrical</option>
              <option value="appliance">Appliance</option>
              <option value="painting">Painting</option>
              <option value="structural">Structural</option>
            </select>
            <select
              value={mntPriority}
              onChange={(e) => setMntPriority(e.target.value as typeof mntPriority)}
              className="h-9 px-2.5 rounded border border-outline bg-surface text-xs"
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>
          <button
            type="submit"
            className="w-full h-9 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
          >
            Submit maintenance ticket
          </button>
        </form>
      </section>

      <section className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-primary" aria-hidden="true" />
            <h2 className="font-headline text-xl font-semibold text-on-surface">
              Support Centre &amp; Complaints ({supportTickets.length})
            </h2>
          </div>
          <div className="divide-y divide-outline border border-outline rounded bg-surface">
            {supportTickets.map((t) => (
              <div key={t.id} className="p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-title text-sm font-semibold text-on-surface">
                    {t.id} · {t.subject}
                  </p>
                  <span className="font-label text-xs font-semibold capitalize text-primary">{t.status.replace('_', ' ')}</span>
                </div>
                {t.admin_response && (
                  <p className="font-body text-xs text-success bg-surface-subtle p-2 rounded border border-outline">
                    {t.admin_response}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>

        <form onSubmit={handleCreateSupport} className="lg:col-span-5 border border-outline rounded-lg p-4 bg-surface-subtle space-y-3">
          <h3 className="font-title text-sm font-semibold text-on-surface">Raise complaint or get assistance</h3>
          <select
            value={supCategory}
            onChange={(e) => setSupCategory(e.target.value as typeof supCategory)}
            className="w-full h-9 px-2.5 rounded border border-outline bg-surface text-xs"
          >
            <option value="rent_billing">Rent &amp; Receipts</option>
            <option value="deposit_claim">Deposit / Guarantee Claim</option>
            <option value="agreement">Rental Agreement &amp; e-Sign</option>
            <option value="service_partner">Home Services Partner</option>
            <option value="account_kyc">Account &amp; KYC</option>
          </select>
          <input
            type="text"
            required
            value={supSubject}
            onChange={(e) => setSupSubject(e.target.value)}
            placeholder="Ticket subject"
            className="w-full h-9 px-3 rounded border border-outline bg-surface text-xs"
          />
          <textarea
            required
            rows={2}
            value={supMessage}
            onChange={(e) => setSupMessage(e.target.value)}
            placeholder="Describe your issue..."
            className="w-full p-2.5 rounded border border-outline bg-surface text-xs"
          />
          <button
            type="submit"
            className="w-full h-9 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
          >
            Raise Support Ticket
          </button>
        </form>
      </section>
    </div>
  );
}
