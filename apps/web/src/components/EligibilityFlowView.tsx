"use client";

import { FormEvent, useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  Database,
  Landmark,
  Lock,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { SMOOTH_EASE } from './AppDrawer';

interface ConsentPurposeMeta {
  code: 'digilocker_ekyc' | 'account_aggregator_cashflow' | 'credit_bureau_soft_pull';
  label: string;
  retentionPolicy: string;
  providerType: string;
}

interface PresetOption {
  key: string;
  label: string;
  description: string;
}

interface ConsentRow {
  id: string;
  purpose_code: string;
  purpose: string;
  dpdp_version: string;
  granted: boolean | number;
  retention_policy?: string;
  granted_at: string;
  revoked_at?: string | null;
}

interface DataPullRow {
  id: string;
  consent_id: string;
  provider_type: string;
  adapter_name: string;
  status: string;
  pulled_at: string;
  deleted_at: string | null;
  payload: Record<string, unknown> | null;
}

interface AssessmentRow {
  id: string;
  profile_preset: string;
  monthly_rent_inr: number;
  coverage_months: number;
  decision: 'approved' | 'cosigner_required' | 'declined';
  guarantee_limit_inr: number;
  monthly_fee_inr: number;
  annual_fee_inr: number;
  effective_rate_pct: number;
  bureau_band: string;
  rent_to_income_ratio: number;
  reasons: string[];
  cosigner_used: number;
  status: 'active' | 'locked_consent_revoked';
  locked_reason: string | null;
  locked_at: string | null;
  created_at: string;
  provider_summary: {
    mode: string;
    externalNetworkCallsMade: number;
    engineSource: string;
    digilocker?: { adapterName: string; referenceId: string; kycVerified: boolean };
    accountAggregator?: {
      adapterName: string;
      netMonthlyIncomeInr: number;
      cashflowStabilityMonths: number;
      nachOrChequeBounces6m: number;
    };
    creditBureau?: {
      adapterName: string;
      bureauScore: number | null;
      thinFileFlag: boolean;
    };
  } | null;
}

interface EligibilityStateResponse {
  requiredPurposes: ConsentPurposeMeta[];
  presets: PresetOption[];
  consents: ConsentRow[];
  dataPulls: DataPullRow[];
  assessments: AssessmentRow[];
  fairnessPolicy: {
    usedInputs: string[];
    excludedProtectedProxies: string[];
    requiresCounselReview: boolean;
    counselFlags: string[];
  };
}

interface EligibilityFlowViewProps {
  token: string;
  onDataMutated?: () => void;
  onToast?: (msg: string) => void;
}

function formatInr(val: number): string {
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

export function EligibilityFlowView({
  token,
  onDataMutated,
  onToast,
}: EligibilityFlowViewProps) {
  const [state, setState] = useState<EligibilityStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedPurposes, setSelectedPurposes] = useState<string[]>([
    'digilocker_ekyc',
    'account_aggregator_cashflow',
    'credit_bureau_soft_pull',
  ]);
  const [grantingConsent, setGrantingConsent] = useState(false);

  const [monthlyRentInr, setMonthlyRentInr] = useState(30000);
  const [coverageMonths, setCoverageMonths] = useState(6);
  const [preset, setPreset] = useState('salaried_prime');

  const [includeCosigner, setIncludeCosigner] = useState(false);
  const [cosignerRelation, setCosignerRelation] = useState('parent');
  const [cosignerIncome, setCosignerIncome] = useState(75000);
  const [cosignerBureau, setCosignerBureau] = useState(768);
  const [cosignerKyc, setCosignerKyc] = useState(true);

  const [running, setRunning] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<EligibilityStateResponse>('/api/eligibility/state', {
        token,
      });
      setState(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load eligibility workspace.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  const activeConsentCodes = new Set(
    (state?.consents || [])
      .filter((c) => Boolean(c.granted) && !c.revoked_at)
      .map((c) => c.purpose_code)
  );
  const allThreeConsentsActive = Boolean(
    state?.requiredPurposes.every((p) => activeConsentCodes.has(p.code))
  );

  const handleGrantConsents = async () => {
    if (selectedPurposes.length === 0) {
      setError('Select at least one DPDP consent purpose to record.');
      return;
    }
    setGrantingConsent(true);
    setError(null);
    try {
      await apiRequest('/api/eligibility/consents', {
        method: 'POST',
        token,
        body: { purposes: selectedPurposes },
      });
      onToast?.('Purpose-bound DPDP consents recorded in ledger.');
      await loadState();
      onDataMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save consents.');
    } finally {
      setGrantingConsent(false);
    }
  };

  const handleRunEligibility = async (e: FormEvent) => {
    e.preventDefault();
    setRunning(true);
    setError(null);
    try {
      await apiRequest('/api/eligibility/run', {
        method: 'POST',
        token,
        body: {
          monthlyRentInr,
          coverageMonths,
          preset,
          cosigner: includeCosigner
            ? {
                kycVerified: cosignerKyc,
                netMonthlyIncomeInr: cosignerIncome,
                bureauScore: cosignerBureau,
                relation: cosignerRelation,
              }
            : null,
        },
      });
      onToast?.('90-second eligibility evaluation completed via mock adapters.');
      await loadState();
      onDataMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eligibility run blocked.');
    } finally {
      setRunning(false);
    }
  };

  const handleRevokeConsent = async (consentId: string) => {
    setRevokingId(consentId);
    setError(null);
    try {
      const res = await apiRequest<{
        scrubbedPullsCount: number;
        lockedAssessmentsCount: number;
      }>(`/api/eligibility/consents/${encodeURIComponent(consentId)}/revoke`, {
        method: 'POST',
        token,
      });
      onToast?.(
        `Consent revoked: ${res.scrubbedPullsCount} data pull(s) deleted, ${res.lockedAssessmentsCount} assessment(s) locked.`
      );
      await loadState();
      onDataMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke consent.');
    } finally {
      setRevokingId(null);
    }
  };

  const togglePurpose = (code: string) => {
    setSelectedPurposes((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  };

  if (loading && !state) {
    return (
      <div className="p-6 space-y-4 animate-pulse" aria-busy="true">
        <div className="h-6 w-64 bg-outline rounded" />
        <div className="h-40 w-full bg-surface-subtle rounded" />
        <div className="h-56 w-full bg-surface-subtle rounded" />
      </div>
    );
  }

  if (!state) {
    return (
      <div className="p-6">
        <div className="p-4 rounded border border-error/30 bg-error-container text-on-error-container text-sm">
          {error || 'Unable to load eligibility state.'}
        </div>
      </div>
    );
  }

  const latestAssessment = state.assessments[0] || null;
  const eligibilityConsents = state.consents.filter((c) =>
    ['digilocker_ekyc', 'account_aggregator_cashflow', 'credit_bureau_soft_pull'].includes(
      c.purpose_code
    )
  );

  return (
    <div className="divide-y divide-outline">
      {/* Header Banner */}
      <section className="p-6 flex flex-wrap items-start justify-between gap-4 bg-surface">
        <div>
          <p className="font-label text-xs font-semibold text-primary mb-1">
            90-Second Eligibility Underwriting <span aria-hidden="true">·</span> Rule-Based v1
          </p>
          <h2 className="font-headline text-2xl font-semibold text-on-surface">
            Consent-first guarantee assessment &amp; pricing
          </h2>
          <p className="font-body text-sm text-on-surface-muted mt-1 max-w-2xl">
            Every data pull runs strictly behind explicit, purpose-bound DPDP Act 2023 consent. Mock adapters simulate DigiLocker eKYC, Account Aggregator cashflow, and soft bureau checks with zero external network calls.
          </p>
        </div>
        <div className="border border-outline rounded bg-surface-subtle px-3.5 py-2.5 text-xs font-mono text-on-surface-muted">
          <div className="font-semibold text-on-surface">Adapter Status: MOCK</div>
          <div>No external provider called</div>
        </div>
      </section>

      {error && (
        <div className="px-6 py-4 bg-error-container/60 border-b border-error/30 flex flex-wrap items-center justify-between gap-3 text-sm text-on-error-container">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <span className="font-semibold">Action blocked: </span>
              <span>{error}</span>
            </div>
          </div>
          {!allThreeConsentsActive && (
            <button
              type="button"
              onClick={() => {
                setSelectedPurposes(['digilocker_ekyc', 'account_aggregator_cashflow', 'credit_bureau_soft_pull']);
                void handleGrantConsents();
              }}
              className="h-8 px-3 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer whitespace-nowrap interactive-press"
            >
              Grant 3 DPDP consents now
            </button>
          )}
        </div>
      )}

      {/* Main 2-Column Interactive Flow */}
      <section className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-outline">
        {/* Left Column: Consent Gate + Inputs + Co-Signer */}
        <div className="lg:col-span-6 p-6 space-y-6">
          {/* Step 1: Consent Ledger */}
          <div className="border border-outline rounded-lg p-5 bg-surface-subtle space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="font-label text-xs font-semibold text-primary">
                  Step 01 · Consent Ledger First
                </span>
                <h3 className="font-title text-base font-semibold text-on-surface">
                  Purpose-bound DPDP consents
                </h3>
              </div>
              <span
                className={`px-2 py-0.5 rounded font-label text-xs font-medium ${
                  allThreeConsentsActive
                    ? 'bg-success-container text-on-success-container'
                    : 'bg-warning-container text-on-warning-container'
                }`}
              >
                {allThreeConsentsActive ? '3 / 3 Active' : 'Consent Required'}
              </span>
            </div>

            <div className="space-y-2.5">
              {state.requiredPurposes.map((purpose) => {
                const isActive = activeConsentCodes.has(purpose.code);
                const checked = selectedPurposes.includes(purpose.code);
                return (
                  <label
                    key={purpose.code}
                    className="flex items-start gap-3 p-3 rounded border border-outline bg-surface cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePurpose(purpose.code)}
                      className="mt-1 rounded border-outline-strong text-primary focus:ring-primary"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-label text-xs font-semibold text-on-surface">
                          {purpose.label}
                        </span>
                        {isActive && (
                          <span className="font-mono text-[11px] text-success font-medium shrink-0">
                            Active in ledger
                          </span>
                        )}
                      </div>
                      <p className="font-body text-xs text-on-surface-muted mt-0.5">
                        Policy: {purpose.retentionPolicy}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="font-body text-xs text-on-surface-muted">
                You may test consent-gate blocking by revoking any consent below before running.
              </p>
              <button
                type="button"
                disabled={grantingConsent}
                onClick={handleGrantConsents}
                className="h-9 px-4 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                {grantingConsent ? 'Recording consent...' : 'Sign & record DPDP consents'}
              </button>
            </div>
          </div>

          {/* Step 2: Lease Parameters, Preset & Co-Signer */}
          <form onSubmit={handleRunEligibility} className="border border-outline rounded-lg p-5 bg-surface space-y-4">
            <div>
              <span className="font-label text-xs font-semibold text-primary">
                Step 02 · Lease &amp; Mock Applicant Inputs
              </span>
              <h3 className="font-title text-base font-semibold text-on-surface">
                Configure rent, coverage &amp; mock profile
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="elig-rent" className="block font-label text-xs font-medium text-on-surface mb-1">
                  Monthly Rent (₹)
                </label>
                <input
                  id="elig-rent"
                  type="number"
                  min={1000}
                  step={500}
                  value={monthlyRentInr}
                  onChange={(e) => setMonthlyRentInr(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label htmlFor="elig-months" className="block font-label text-xs font-medium text-on-surface mb-1">
                  Deposit Coverage (Months)
                </label>
                <select
                  id="elig-months"
                  value={coverageMonths}
                  onChange={(e) => setCoverageMonths(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm text-on-surface focus:outline-none focus:border-primary"
                >
                  {[2, 3, 4, 5, 6, 8, 10].map((m) => (
                    <option key={m} value={m}>
                      {m} months
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="elig-preset" className="block font-label text-xs font-medium text-on-surface mb-1">
                Mock Provider Scenario (DigiLocker + Finvu AA + Soft CIBIL)
              </label>
              <select
                id="elig-preset"
                value={preset}
                onChange={(e) => {
                  const next = e.target.value;
                  setPreset(next);
                  if (next === 'student_thin_file' || next === 'new_migrant_low_history') {
                    setIncludeCosigner(false);
                  }
                }}
                className="w-full h-10 px-3 rounded border border-outline bg-surface font-body text-sm text-on-surface focus:outline-none focus:border-primary"
              >
                {state.presets.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="font-body text-xs text-on-surface-muted mt-1">
                {state.presets.find((p) => p.key === preset)?.description}
              </p>
            </div>

            {/* Co-Signer Path */}
            <div className="border border-outline rounded bg-surface-subtle p-4 space-y-3">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="inline-flex items-center gap-2 font-label text-xs font-semibold text-on-surface">
                  <UserPlus className="w-4 h-4 text-primary" aria-hidden="true" />
                  <span>Include verified co-signer (students / new migrants)</span>
                </span>
                <input
                  type="checkbox"
                  checked={includeCosigner}
                  onChange={(e) => setIncludeCosigner(e.target.checked)}
                  className="rounded border-outline-strong text-primary focus:ring-primary"
                />
              </label>

              <AnimatePresence initial={false}>
              {includeCosigner && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.22, ease: SMOOTH_EASE }}
                  className="overflow-hidden"
                >
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-outline">
                  <div>
                    <label htmlFor="cosigner-rel" className="block font-label text-[11px] text-on-surface-muted mb-1">
                      Relation
                    </label>
                    <select
                      id="cosigner-rel"
                      value={cosignerRelation}
                      onChange={(e) => setCosignerRelation(e.target.value)}
                      className="w-full h-9 px-2.5 rounded border border-outline bg-surface text-xs"
                    >
                      <option value="parent">Parent</option>
                      <option value="guardian">Legal Guardian</option>
                      <option value="spouse">Spouse</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cosigner-inc" className="block font-label text-[11px] text-on-surface-muted mb-1">
                      Co-signer Income (₹/mo)
                    </label>
                    <input
                      id="cosigner-inc"
                      type="number"
                      min={0}
                      step={5000}
                      value={cosignerIncome}
                      onChange={(e) => setCosignerIncome(Number(e.target.value))}
                      className="w-full h-9 px-2.5 rounded border border-outline bg-surface font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="cosigner-bureau" className="block font-label text-[11px] text-on-surface-muted mb-1">
                      Co-signer Bureau
                    </label>
                    <input
                      id="cosigner-bureau"
                      type="number"
                      min={300}
                      max={900}
                      value={cosignerBureau}
                      onChange={(e) => setCosignerBureau(Number(e.target.value))}
                      className="w-full h-9 px-2.5 rounded border border-outline bg-surface font-mono text-xs"
                    />
                  </div>
                  <label className="sm:col-span-3 flex items-center gap-2 text-xs text-on-surface-muted cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cosignerKyc}
                      onChange={(e) => setCosignerKyc(e.target.checked)}
                      className="rounded border-outline-strong text-primary"
                    />
                    <span>Co-signer DigiLocker eKYC verified</span>
                  </label>
                </div>
                </motion.div>
              )}
              </AnimatePresence>
            </div>

            <button
              type="submit"
              disabled={running}
              className="w-full h-11 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer"
            >
              {running ? 'Running mock verification & scoring...' : 'Run 90-second eligibility check'}
            </button>
          </form>
        </div>

        {/* Right Column: Decision Output & Mock Pull Breakdown */}
        <div className="lg:col-span-6 p-6 space-y-6">
          <div>
            <span className="font-label text-xs font-semibold text-primary">
              Step 03 · Underwriting Output &amp; Explainability
            </span>
            <h3 className="font-title text-base font-semibold text-on-surface">
              Latest guarantee decision &amp; pricing
            </h3>
          </div>

          {!latestAssessment ? (
            <div className="border border-outline rounded-lg bg-surface-subtle p-8 text-center">
              <ShieldCheck className="w-8 h-8 text-on-surface-muted mx-auto mb-2" aria-hidden="true" />
              <p className="font-title text-base font-semibold text-on-surface">
                No eligibility check run yet
              </p>
              <p className="font-body text-sm text-on-surface-muted mt-1 max-w-md mx-auto">
                Record your 3 DPDP consents on the left and run an eligibility check to inspect mock DigiLocker/AA pulls, pricing, and explainable decision reasons.
              </p>
            </div>
          ) : (
            <motion.div
              key={`${latestAssessment.id}-${latestAssessment.status}`}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: SMOOTH_EASE }}
              className="space-y-5"
            >
              {/* Decision Status Card */}
              <div
                className={`border rounded-lg p-5 ${
                  latestAssessment.status === 'locked_consent_revoked'
                    ? 'border-outline-strong bg-surface-subtle'
                    : latestAssessment.decision === 'approved'
                      ? 'border-success/30 bg-success-container/25'
                      : latestAssessment.decision === 'cosigner_required'
                        ? 'border-warning/40 bg-warning-container/30'
                        : 'border-error/30 bg-error-container/30'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    {latestAssessment.status === 'locked_consent_revoked' ? (
                      <Lock className="w-5 h-5 text-on-surface-muted" aria-hidden="true" />
                    ) : latestAssessment.decision === 'approved' ? (
                      <CheckCircle2 className="w-5 h-5 text-success" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="w-5 h-5 text-error" aria-hidden="true" />
                    )}
                    <span className="font-headline text-lg font-semibold text-on-surface capitalize">
                      {latestAssessment.status === 'locked_consent_revoked'
                        ? 'Locked · Consent Revoked'
                        : latestAssessment.decision === 'approved'
                          ? 'Eligible · Instant Guarantee Quote'
                          : latestAssessment.decision === 'cosigner_required'
                            ? 'Co-Signer Required'
                            : 'Declined · See Reasons Below'}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-on-surface-muted">
                    #{latestAssessment.id}
                  </span>
                </div>

                {latestAssessment.status === 'locked_consent_revoked' && (
                  <p className="font-body text-sm text-on-surface mb-4 p-3 rounded border border-outline bg-surface">
                    {latestAssessment.locked_reason ||
                      'Assessment locked and downstream provider snapshots purged following DPDP consent revocation.'}
                  </p>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums">
                  <div className="p-3 bg-surface border border-outline rounded">
                    <span className="font-label text-[11px] text-on-surface-muted block">Guarantee Limit</span>
                    <span className="text-base font-semibold text-primary">
                      {formatInr(latestAssessment.guarantee_limit_inr)}
                    </span>
                  </div>
                  <div className="p-3 bg-surface border border-outline rounded">
                    <span className="font-label text-[11px] text-on-surface-muted block">Monthly Fee</span>
                    <span className="text-base font-semibold text-on-surface">
                      {formatInr(latestAssessment.monthly_fee_inr)}
                    </span>
                  </div>
                  <div className="p-3 bg-surface border border-outline rounded">
                    <span className="font-label text-[11px] text-on-surface-muted block">Rent / Income</span>
                    <span className="text-base font-semibold text-on-surface">
                      {Math.round(latestAssessment.rent_to_income_ratio * 100)}%
                    </span>
                  </div>
                  <div className="p-3 bg-surface border border-outline rounded">
                    <span className="font-label text-[11px] text-on-surface-muted block">Bureau Band</span>
                    <span className="text-sm font-semibold text-on-surface uppercase">
                      {latestAssessment.bureau_band}
                    </span>
                  </div>
                </div>

                {/* Explainable Reasons List */}
                <div className="mt-4 pt-4 border-t border-outline">
                  <p className="font-label text-xs font-semibold text-on-surface mb-2">
                    Human-readable rule reasons ({latestAssessment.reasons.length})
                  </p>
                  <ul className="space-y-1.5 font-body text-xs text-on-surface">
                    {latestAssessment.reasons.map((reason, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="font-mono text-primary font-semibold">•</span>
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                  {latestAssessment.status === 'active' &&
                    latestAssessment.decision === 'cosigner_required' &&
                    !includeCosigner && (
                      <button
                        type="button"
                        onClick={() => setIncludeCosigner(true)}
                        className="mt-3 h-8 px-3 rounded bg-primary text-on-primary font-label text-xs font-medium hover:bg-primary-deep cursor-pointer"
                      >
                        Attach verified co-signer &amp; retry
                      </button>
                    )}
                </div>
              </div>

              {/* 3 Mock Adapter Telemetry Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 border border-outline rounded bg-surface-subtle">
                  <div className="flex items-center gap-1.5 font-label text-xs font-semibold text-on-surface">
                    <BadgeCheck className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>DigiLocker (Mock)</span>
                  </div>
                  <p className="font-mono text-xs text-on-surface-muted mt-1.5">
                    {latestAssessment.provider_summary?.digilocker
                      ? latestAssessment.provider_summary.digilocker.kycVerified
                        ? 'Aadhaar + PAN Verified'
                        : 'eKYC Incomplete'
                      : 'Purged on revocation'}
                  </p>
                </div>

                <div className="p-3.5 border border-outline rounded bg-surface-subtle">
                  <div className="flex items-center gap-1.5 font-label text-xs font-semibold text-on-surface">
                    <Landmark className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Finvu AA (Mock)</span>
                  </div>
                  <p className="font-mono text-xs text-on-surface-muted mt-1.5 tabular-nums">
                    {latestAssessment.provider_summary?.accountAggregator
                      ? `${formatInr(
                          latestAssessment.provider_summary.accountAggregator.netMonthlyIncomeInr
                        )}/mo · ${
                          latestAssessment.provider_summary.accountAggregator.nachOrChequeBounces6m
                        } bounces`
                      : 'Purged on revocation'}
                  </p>
                </div>

                <div className="p-3.5 border border-outline rounded bg-surface-subtle">
                  <div className="flex items-center gap-1.5 font-label text-xs font-semibold text-on-surface">
                    <Database className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Soft Bureau (Mock)</span>
                  </div>
                  <p className="font-mono text-xs text-on-surface-muted mt-1.5 tabular-nums">
                    {latestAssessment.provider_summary?.creditBureau
                      ? latestAssessment.provider_summary.creditBureau.bureauScore !== null
                        ? `Score ${latestAssessment.provider_summary.creditBureau.bureauScore} (Soft)`
                        : 'Thin-file / No history'
                      : 'Purged on revocation'}
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </div>
      </section>

      {/* Bottom Grid: Revocable Consent Ledger + Fairness & NEEDS COUNSEL Review */}
      <section className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-outline">
        {/* Consent Revocation & Downstream Purge Controls */}
        <div className="lg:col-span-7 p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-headline text-lg font-semibold text-on-surface">
                Revocable consent &amp; data purge ledger
              </h3>
              <p className="font-body text-xs text-on-surface-muted">
                Revoking any consent deletes stored mock provider payloads and locks active assessments.
              </p>
            </div>
            <span className="font-mono text-xs text-on-surface-muted tabular-nums">
              {state.dataPulls.filter((p) => p.status === 'active').length} active pulls /{' '}
              {state.dataPulls.filter((p) => p.status === 'deleted_on_revocation').length} purged
            </span>
          </div>

          {eligibilityConsents.length === 0 ? (
            <div className="p-4 border border-outline rounded bg-surface-subtle text-xs text-on-surface-muted">
              No eligibility consents recorded yet. Grant DPDP consents in Step 01 above.
            </div>
          ) : (
            <div className="border border-outline rounded divide-y divide-outline">
              {eligibilityConsents.map((c) => {
                const isActive = Boolean(c.granted) && !c.revoked_at;
                return (
                  <div key={c.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-title text-xs font-semibold text-on-surface truncate">
                        {c.purpose}
                      </p>
                      <p className="font-mono text-[11px] text-on-surface-muted mt-0.5">
                        {c.purpose_code} <span aria-hidden="true">·</span> {c.dpdp_version}{' '}
                        <span aria-hidden="true">·</span>{' '}
                        {isActive ? `Granted ${c.granted_at}` : `Revoked ${c.revoked_at}`}
                      </p>
                    </div>
                    {isActive ? (
                      <button
                        type="button"
                        disabled={revokingId === c.id}
                        onClick={() => handleRevokeConsent(c.id)}
                        className="inline-flex items-center gap-1 h-8 px-3 rounded border border-error/40 bg-error-container/40 text-on-error-container font-label text-xs font-medium hover:bg-error-container transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{revokingId === c.id ? 'Revoking...' : 'Revoke & purge data'}</span>
                      </button>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-surface-subtle border border-outline font-label text-xs text-on-surface-muted">
                        Revoked
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Fairness & NEEDS COUNSEL */}
        <div className="lg:col-span-5 p-6 space-y-3 bg-surface-subtle">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-primary" aria-hidden="true" />
            <h3 className="font-headline text-base font-semibold text-on-surface">
              Fairness audit &amp; legal sign-off
            </h3>
          </div>
          <div className="text-xs space-y-2">
            <p className="font-body text-on-surface-muted">
              <strong className="text-on-surface">Allowlisted inputs only:</strong>{' '}
              <span className="font-mono">{state.fairnessPolicy.usedInputs.join(', ')}</span>
            </p>
            <p className="font-body text-on-surface-muted">
              <strong className="text-on-surface">Excluded protected/proxy attributes:</strong>{' '}
              <span className="font-mono">
                {state.fairnessPolicy.excludedProtectedProxies.join(', ')}
              </span>
            </p>
          </div>
          <div className="space-y-1.5 pt-2 border-t border-outline">
            {state.fairnessPolicy.counselFlags.map((flag, i) => (
              <p key={i} className="font-mono text-[11px] text-on-surface leading-relaxed">
                {flag}
              </p>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
