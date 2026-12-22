"use client";

import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  FileDown,
  FileText,
  Gavel,
  Images,
  Info,
  ShieldCheck,
  Sofa,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { LeaseClaim, LeaseRecord } from '../data/leases';
import { downloadLeaseAgreementAndStampPdf } from '../lib/leasePdfExport';
import { SMOOTH_EASE } from './AppDrawer';
import {
  DetailArtifactModal,
  DetailArtifactType,
  FileClaimModal,
} from './DetailActionModals';
import { BrandLogo } from './BrandLogo';
import { ResilientImage } from './ResilientImage';

interface LeaseDetailViewProps {
  leases: LeaseRecord[];
  activeLease: LeaseRecord;
  canFileClaim?: boolean;
  onSelectLease: (leaseId: string) => void;
  onBackToLanding: () => void;
  onAddClaim: (leaseId: string, claim: Omit<LeaseClaim, 'id' | 'submittedAt' | 'status'>) => void | Promise<void>;
}

export function LeaseDetailView({
  leases,
  activeLease,
  canFileClaim = true,
  onSelectLease,
  onBackToLanding,
  onAddClaim,
}: LeaseDetailViewProps) {
  const [claimModalOpen, setClaimModalOpen] = useState(false);
  const [artifactModal, setArtifactModal] = useState<DetailArtifactType>(null);
  const [autopayActive, setAutopayActive] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleDownloadCertificate = () => {
    const content = [
      'ZERO DEPOSIT — NBFC GUARANTEE CERTIFICATE',
      `Certificate Number: #${activeLease.certificateNo}`,
      `Property: ${activeLease.propertyTitle}`,
      `City: ${activeLease.city}`,
      `Guarantee Limit: ${activeLease.guaranteeLimit} (${activeLease.coverageMonths})`,
      `Monthly Rent: ${activeLease.monthlyRent}`,
      `Monthly Guarantee Fee: ${activeLease.monthlyFee}`,
      `Lease Term: ${activeLease.leaseTerm} (${activeLease.leaseEnds})`,
      `Tenant: ${activeLease.tenantName}`,
      `Landlord: ${activeLease.landlordName}`,
      `Legal Instrument: ${activeLease.eStampState} (${activeLease.eStampAmount})`,
      'Status: Active Guarantee (Sample Record)',
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeLease.certificateNo}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Guarantee certificate #${activeLease.certificateNo} downloaded`);
  };

  const handleExportAgreementPdf = () => {
    const filename = downloadLeaseAgreementAndStampPdf(activeLease, { autopayActive });
    showToast(`Exported ${filename}`);
  };

  const roomIcon = (icon: 'sofa' | 'kitchen' | 'bed') => {
    if (icon === 'kitchen') return <UtensilsCrossed className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />;
    if (icon === 'bed') return <BedDouble className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />;
    return <Sofa className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />;
  };

  return (
    <div className="bg-background text-on-background min-h-screen flex flex-col">
      {/* Contextual Detail Header */}
      <header className="sticky top-0 z-40 bg-surface border-b border-outline">
        <div className="grid-shell border-x border-outline px-4 md:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={onBackToLanding}
              className="inline-flex items-center gap-1.5 px-2.5 h-9 rounded border border-outline bg-surface text-on-surface font-label text-sm font-medium hover:bg-surface-subtle transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Guarantees</span>
            </button>
            <div className="flex items-center gap-2.5 min-w-0">
              <BrandLogo variant="icon" size="sm" />
              <div className="min-w-0">
                <p className="font-label text-xs text-on-surface-muted truncate">
                  Certificate #{activeLease.certificateNo}
                </p>
                <h1 className="font-headline text-base font-semibold text-on-surface truncate">
                  {activeLease.propertyTitle}
                </h1>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline-block font-label text-xs font-medium text-success whitespace-nowrap">
              Active Guarantee
            </span>
            <button
              type="button"
              onClick={handleExportAgreementPdf}
              className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded border border-outline bg-surface text-on-surface font-label text-sm font-medium hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileDown className="w-4 h-4 text-primary" aria-hidden="true" />
              <span className="hidden sm:inline">Export PDF</span>
            </button>
            {canFileClaim && (
              <button
                type="button"
                onClick={() => setClaimModalOpen(true)}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Gavel className="w-4 h-4" aria-hidden="true" />
                <span>File claim</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        <div className="grid-shell border-x border-outline bg-surface">
          {/* Top Summary Band: 4 Key Attributes */}
          <section className="border-b border-outline">
            <div className="px-6 py-5 border-b border-outline flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="font-label text-xs font-semibold text-primary mb-1">
                  Lease &amp; Guarantee Detail
                </p>
                <h2 className="font-headline text-[28px] leading-[34px] md:text-[36px] md:leading-[42px] font-semibold tracking-tight text-on-surface">
                  Protected against <span className="dashed-keyword">unpaid rent &amp; damage</span>
                </h2>
              </div>

              <div className="flex items-center gap-1 p-1 bg-surface-subtle border border-outline rounded-lg">
                {leases.map((item) => {
                  const selected = item.id === activeLease.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectLease(item.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        selected
                          ? 'bg-surface text-on-surface shadow-xs'
                          : 'text-on-surface-muted hover:text-on-surface'
                      }`}
                    >
                      {item.city}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-outline">
              <div className="p-5">
                <p className="font-label text-xs text-on-surface-muted mb-1">Guarantee limit</p>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                    {activeLease.guaranteeLimit}
                  </span>
                  <span className="font-mono text-xs text-success font-medium">
                    {activeLease.coverageMonths}
                  </span>
                </div>
              </div>
              <div className="p-5">
                <p className="font-label text-xs text-on-surface-muted mb-1">Monthly fee</p>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                    {activeLease.monthlyFee}
                  </span>
                  <span className="font-label text-xs text-primary font-medium">
                    Tenant paid
                  </span>
                </div>
              </div>
              <div className="p-5">
                <p className="font-label text-xs text-on-surface-muted mb-1">Monthly rent</p>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                    {activeLease.monthlyRent}
                  </span>
                  <span className="font-label text-xs text-success font-medium">
                    {autopayActive ? 'UPI AutoPay' : 'Paused'}
                  </span>
                </div>
              </div>
              <div className="p-5">
                <p className="font-label text-xs text-on-surface-muted mb-1">Lease term</p>
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-2xl font-semibold text-on-surface tabular-nums">
                    {activeLease.leaseTerm}
                  </span>
                  <span className="font-label text-xs text-on-surface-muted">
                    {activeLease.leaseEnds}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* Main 2-Column Detail & Actions Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-outline">
            {/* Left 8 Columns */}
            <div className="lg:col-span-8 divide-y divide-outline">
              {/* Verification & Legal Artifacts */}
              <section className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-headline text-[20px] leading-[28px] font-semibold text-on-surface">
                    Verification &amp; agreement status
                  </h3>
                  <span className="font-label text-xs font-medium text-success">4 of 4 complete</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-4 border border-outline rounded bg-surface-subtle flex items-start justify-between gap-3">
                    <div>
                      <p className="font-title text-sm font-semibold text-on-surface">Aadhaar eKYC &amp; PAN</p>
                      <p className="font-body text-sm text-on-surface-muted mt-0.5">Verified via DigiLocker</p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium shrink-0">
                      Verified
                    </span>
                  </div>
                  <div className="p-4 border border-outline rounded bg-surface-subtle flex items-start justify-between gap-3">
                    <div>
                      <p className="font-title text-sm font-semibold text-on-surface">Account Aggregator</p>
                      <p className="font-body text-sm text-on-surface-muted mt-0.5">{activeLease.aaRatio}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium shrink-0">
                      Passed
                    </span>
                  </div>
                  <div className="p-4 border border-outline rounded bg-surface-subtle flex items-start justify-between gap-3">
                    <div>
                      <p className="font-title text-sm font-semibold text-on-surface">{activeLease.eStampState}</p>
                      <p className="font-body text-sm text-on-surface-muted mt-0.5">{activeLease.eStampAmount}</p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-primary-soft text-primary font-label text-xs font-medium shrink-0">
                      Executed
                    </span>
                  </div>
                  <div className="p-4 border border-outline rounded bg-surface-subtle flex items-start justify-between gap-3">
                    <div>
                      <p className="font-title text-sm font-semibold text-on-surface">NBFC Guarantee Bond</p>
                      <p className="font-body text-sm text-on-surface-muted mt-0.5">Underwritten by Partner NBFC</p>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium shrink-0">
                      Active
                    </span>
                  </div>
                </div>
              </section>

              {/* Move-In Photo Checklist */}
              <section className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="font-headline text-[20px] leading-[28px] font-semibold text-on-surface">
                      Move-in photo checklist
                    </h3>
                    <p className="font-body text-sm text-on-surface-muted">
                      {activeLease.totalPhotos} timestamped baseline photos signed off on {activeLease.photoSignoffDate}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setArtifactModal('photos')}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded border border-outline bg-surface font-label text-sm font-medium text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Images className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Inspect photos</span>
                  </button>
                </div>

                <div className="border border-outline rounded divide-y divide-outline">
                  {activeLease.checklistRooms.map((room) => (
                    <div key={room.id} className="px-4 py-3 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        {roomIcon(room.icon)}
                        <div className="min-w-0">
                          <p className="font-title text-sm font-semibold text-on-surface truncate">
                            {room.name}
                          </p>
                          <p className="font-label text-xs text-on-surface-muted truncate">
                            {room.summary}
                          </p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium shrink-0">
                        {room.condition}
                      </span>
                    </div>
                  ))}
                </div>
              </section>

              {/* Rent & Guarantee Fee Ledger */}
              <section className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-headline text-[20px] leading-[28px] font-semibold text-on-surface">
                    Rent &amp; fee ledger
                  </h3>
                  <span className="font-label text-xs text-on-surface-muted">
                    UPI AutoPay <span aria-hidden="true">·</span> Illustrative
                  </span>
                </div>
                <div className="border border-outline rounded overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-outline bg-surface-subtle font-label text-xs text-on-surface-muted">
                        <th className="py-2.5 px-4 font-medium">Date</th>
                        <th className="py-2.5 px-4 font-medium">Item</th>
                        <th className="py-2.5 px-4 font-medium">Amount</th>
                        <th className="py-2.5 px-4 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline font-mono text-[13px] tabular-nums">
                      {activeLease.ledger.map((row, idx) => (
                        <tr key={`${row.date}-${row.item}-${idx}`}>
                          <td className="py-2.5 px-4 text-on-surface-muted">{row.date}</td>
                          <td className="py-2.5 px-4 font-body text-on-surface">{row.item}</td>
                          <td className="py-2.5 px-4 text-on-surface">{row.amount}</td>
                          <td className="py-2.5 px-4">
                            <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium">
                              {row.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Claims History (Shows existing + newly filed claims) */}
              <section className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="font-headline text-[20px] leading-[28px] font-semibold text-on-surface">
                    Move-out claims
                  </h3>
                  <span className="font-mono text-xs text-on-surface-muted tabular-nums">
                    {activeLease.claims.length} record{activeLease.claims.length === 1 ? '' : 's'}
                  </span>
                </div>

                {activeLease.claims.length === 0 ? (
                  <div className="border border-outline rounded bg-surface-subtle p-5 flex flex-wrap items-center justify-between gap-3">
                    <p className="font-body text-sm text-on-surface-muted">
                      No move-out claims filed on this lease yet.
                    </p>
                    {canFileClaim && (
                      <button
                        type="button"
                        onClick={() => setClaimModalOpen(true)}
                        className="h-9 px-3 rounded border border-outline bg-surface font-label text-xs font-medium text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer"
                      >
                        File first claim
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {activeLease.claims.map((claim) => (
                      <div key={claim.id} className="border border-outline rounded p-4 bg-surface flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-title text-sm font-semibold text-on-surface">
                            #{claim.id} <span aria-hidden="true">·</span> {claim.title}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                              ₹{claim.amount.toLocaleString('en-IN')}
                            </span>
                            <span className="px-2 py-0.5 rounded bg-primary-soft text-primary font-label text-xs font-medium">
                              {claim.status}
                            </span>
                          </div>
                        </div>
                        <p className="font-body text-sm text-on-surface-muted">{claim.notes}</p>
                        <p className="font-label text-xs text-on-surface-muted">
                          {claim.category} <span aria-hidden="true">·</span> Submitted {claim.submittedAt}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right 4 Columns: Key Actions & Parties */}
            <aside className="lg:col-span-4 divide-y divide-outline bg-background">
              <section className="p-6 flex flex-col gap-3">
                <h3 className="font-headline text-[20px] leading-[28px] font-semibold text-on-surface mb-1">
                  Key actions
                </h3>

                {canFileClaim ? (
                  <button
                    type="button"
                    onClick={() => setClaimModalOpen(true)}
                    className="w-full h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium flex items-center justify-between hover:bg-primary-deep transition-colors cursor-pointer"
                  >
                    <span>File move-out claim</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                ) : (
                  <p className="p-3 rounded border border-outline bg-surface text-xs text-on-surface-muted">
                    Move-out claims can only be initiated by the verified Landlord or Ops team.
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleExportAgreementPdf}
                  className="w-full h-10 px-4 rounded bg-surface text-on-surface border border-outline font-label text-sm font-medium flex items-center justify-between hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <span>Export Agreement &amp; e-Stamp PDF</span>
                  <FileDown className="w-4 h-4 text-primary" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => setArtifactModal('agreement')}
                  className="w-full h-10 px-4 rounded bg-surface text-on-surface border border-outline font-label text-sm font-medium flex items-center justify-between hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <span>View e-signed agreement</span>
                  <FileText className="w-4 h-4 text-on-surface-muted" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => setArtifactModal('certificate')}
                  className="w-full h-10 px-4 rounded bg-surface text-on-surface border border-outline font-label text-sm font-medium flex items-center justify-between hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <span>Download guarantee certificate</span>
                  <ShieldCheck className="w-4 h-4 text-on-surface-muted" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => setArtifactModal('autopay')}
                  className="w-full h-10 px-4 rounded bg-surface text-on-surface border border-outline font-label text-sm font-medium flex items-center justify-between hover:bg-surface-subtle transition-colors cursor-pointer"
                >
                  <span>Manage UPI AutoPay</span>
                  <Wallet className="w-4 h-4 text-on-surface-muted" aria-hidden="true" />
                </button>
              </section>

              <section className="p-6 flex flex-col gap-4">
                <h3 className="font-headline text-[20px] leading-[28px] font-semibold text-on-surface">
                  Parties on lease
                </h3>

                <div className="p-4 rounded border border-outline bg-surface flex items-center gap-3">
                  <ResilientImage
                    src={activeLease.tenantAvatar}
                    alt={activeLease.tenantName}
                    className="w-10 h-10 rounded-full object-cover border border-outline shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-title text-sm font-semibold text-on-surface truncate">
                      {activeLease.tenantName}
                    </p>
                    <p className="font-label text-xs text-on-surface-muted">
                      Tenant <span aria-hidden="true">·</span> CIBIL {activeLease.cibilScore} (Sample)
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium shrink-0">
                    KYC
                  </span>
                </div>

                <div className="p-4 rounded border border-outline bg-surface flex items-center gap-3">
                  <ResilientImage
                    src={activeLease.landlordAvatar}
                    alt={activeLease.landlordName}
                    className="w-10 h-10 rounded-full object-cover border border-outline shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-title text-sm font-semibold text-on-surface truncate">
                      {activeLease.landlordName}
                    </p>
                    <p className="font-label text-xs text-on-surface-muted">
                      Landlord <span aria-hidden="true">·</span> Verified Owner
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-primary-soft text-primary font-label text-xs font-medium shrink-0">
                    Owner
                  </span>
                </div>
              </section>

              <section className="p-6">
                <div className="p-4 rounded border border-outline bg-surface">
                  <p className="font-title text-sm font-semibold text-on-surface">
                    Dispute escalation path
                  </p>
                  <p className="font-body text-sm text-on-surface-muted mt-1">
                    If a move-out claim is disputed, Zero Deposit mediates using the signed move-in checklist before any NBFC payout or tenant recovery.
                  </p>
                </div>
              </section>
            </aside>
          </div>
        </div>
      </main>

      <FileClaimModal
        isOpen={claimModalOpen}
        lease={activeLease}
        onClose={() => setClaimModalOpen(false)}
        onSubmitClaim={async (claim) => {
          await onAddClaim(activeLease.id, claim);
          showToast('Move-out claim logged for 5-day tenant review');
        }}
      />

      <DetailArtifactModal
        artifact={artifactModal}
        lease={activeLease}
        autopayActive={autopayActive}
        onToggleAutopay={() => {
          setAutopayActive((prev) => {
            const next = !prev;
            showToast(
              next
                ? 'UPI AutoPay mandate resumed for the 5th of every month'
                : 'UPI AutoPay mandate paused'
            );
            return next;
          });
        }}
        onDownloadCertificate={handleDownloadCertificate}
        onExportAgreementPdf={handleExportAgreementPdf}
        onClose={() => setArtifactModal(null)}
      />

      <AnimatePresence>
        {toastMsg && (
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
            <span>{toastMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
