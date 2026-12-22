"use client";

import { FormEvent, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, FileDown, FileText, X } from 'lucide-react';
import { LeaseClaim, LeaseRecord } from '../data/leases';
import { SMOOTH_EASE } from './AppDrawer';
import { ZeroDepositSymbol } from './BrandLogo';

interface FileClaimModalProps {
  isOpen: boolean;
  lease: LeaseRecord;
  onClose: () => void;
  onSubmitClaim: (claim: Omit<LeaseClaim, 'id' | 'submittedAt' | 'status'>) => void | Promise<void>;
}

export function FileClaimModal({
  isOpen,
  lease,
  onClose,
  onSubmitClaim,
}: FileClaimModalProps) {
  const [category, setCategory] = useState('Physical damage beyond wear & tear');
  const [amount, setAmount] = useState('8500');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSubmittedId(null);
      setError('');
      setSubmitting(false);
      setAmount('8500');
      setNotes('');
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const numeric = Number(amount);
    if (!Number.isFinite(numeric) || numeric < 500 || numeric > lease.guaranteeLimitNumeric) {
      setError(`Enter a claim amount between ₹500 and ${lease.guaranteeLimit}.`);
      return;
    }
    if (!notes.trim() || notes.trim().length < 6) {
      setError('Please describe the room, damage, or invoice details.');
      return;
    }
    setError('');
    setSubmitting(true);
    const nextNum = 409 + lease.claims.length;
    try {
      await onSubmitClaim({
        title: category.split(' ').slice(0, 3).join(' '),
        category,
        amount: numeric,
        notes: notes.trim(),
      });
      setSubmittedId(`CLM-${nextNum}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit move-out claim.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-50 bg-dark-card/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="claim-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="bg-surface border border-outline rounded-lg max-w-md w-full p-6 shadow-xl"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 id="claim-modal-title" className="font-headline text-[20px] leading-7 font-semibold text-on-surface">
                File move-out claim
              </h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="w-9 h-9 rounded border border-outline flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer interactive-press"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {!submittedId ? (
              <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
                <div>
                  <label htmlFor="claim-category" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Claim category
                  </label>
                  <select
                    id="claim-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option>Physical damage beyond wear &amp; tear</option>
                    <option>Unpaid rent arrears</option>
                    <option>Pending utility / maintenance dues</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="claim-amount" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Claim amount (₹)
                  </label>
                  <input
                    id="claim-amount"
                    type="number"
                    required
                    min={500}
                    max={lease.guaranteeLimitNumeric}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm text-on-surface tabular-nums focus:outline-none focus:border-primary"
                  />
                </div>

                <div>
                  <label htmlFor="claim-notes" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Evidence notes
                  </label>
                  <textarea
                    id="claim-notes"
                    rows={3}
                    required
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Describe room, damage, or invoice details..."
                    className="w-full p-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>

                {error && (
                  <p className="text-xs text-error" role="alert">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press"
                >
                  {submitting ? 'Submitting claim...' : 'Submit claim for review'}
                </button>
              </form>
            ) : (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: SMOOTH_EASE }}
                className="py-4 text-center flex flex-col items-center"
              >
                <CheckCircle2 className="w-9 h-9 text-success mb-2" aria-hidden="true" />
                <p className="font-title text-base font-semibold text-on-surface">
                  Claim #{submittedId} submitted
                </p>
                <p className="font-body text-sm text-on-surface-muted mt-1">
                  Tenant has 5 business days to review the evidence.
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-5 h-9 px-4 rounded border border-outline bg-surface text-sm font-medium text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer interactive-press"
                >
                  View on ledger
                </button>
              </motion.div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export type DetailArtifactType = 'photos' | 'agreement' | 'certificate' | 'autopay' | null;

interface DetailArtifactModalProps {
  artifact: DetailArtifactType;
  lease: LeaseRecord;
  autopayActive: boolean;
  onToggleAutopay: () => void;
  onClose: () => void;
  onDownloadCertificate: () => void;
  onExportAgreementPdf: () => void;
}

export function DetailArtifactModal({
  artifact,
  lease,
  autopayActive,
  onToggleAutopay,
  onClose,
  onDownloadCertificate,
  onExportAgreementPdf,
}: DetailArtifactModalProps) {
  useEffect(() => {
    if (!artifact) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [artifact, onClose]);

  const titles: Record<Exclude<DetailArtifactType, null>, string> = {
    photos: `Move-in Photo Checklist · ${lease.totalPhotos} Baseline Photos`,
    agreement: `e-Signed Leave & License Agreement · ${lease.eStampState}`,
    certificate: `NBFC Guarantee Certificate #${lease.certificateNo}`,
    autopay: 'UPI AutoPay Rent & Fee Mandate',
  };

  return (
    <AnimatePresence>
      {artifact && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-50 bg-dark-card/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="artifact-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="bg-surface border border-outline rounded-lg max-w-xl w-full p-6 shadow-xl max-h-[85vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-outline">
              <h3 id="artifact-modal-title" className="font-headline text-lg font-semibold text-on-surface">
                {titles[artifact]}
              </h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="w-9 h-9 rounded border border-outline flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer shrink-0 interactive-press"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {artifact === 'photos' && (
              <div className="flex flex-col gap-4">
                <p className="font-body text-sm text-on-surface-muted">
                  Timestamped baseline inspection signed off by {lease.tenantName} and {lease.landlordName} on {lease.photoSignoffDate}.
                </p>
                <div className="divide-y divide-outline border border-outline rounded">
                  {lease.checklistRooms.map((room) => (
                    <div key={room.id} className="p-4">
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="font-title text-sm font-semibold text-on-surface">{room.name}</span>
                        <span className="font-mono text-xs text-success font-medium">
                          {room.photoCount} photos · {room.condition}
                        </span>
                      </div>
                      <ul className="space-y-1 text-xs text-on-surface-muted">
                        {room.notes.map((n) => (
                          <li key={n}>• {n}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {artifact === 'agreement' && (
              <div className="flex flex-col gap-4">
                <div className="p-4 rounded border border-outline bg-surface-subtle space-y-2 text-sm">
                  <div className="flex items-center gap-2 font-semibold text-on-surface">
                    <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>{lease.propertyTitle}</span>
                  </div>
                  <p className="text-on-surface-muted">
                    Executed via {lease.eStampState} ({lease.eStampAmount}) for a {lease.leaseTerm} term ({lease.leaseEnds}).
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div className="p-3 border border-outline rounded">
                    <p className="text-xs text-on-surface-muted">Tenant Aadhaar e-Sign</p>
                    <p className="font-medium text-on-surface mt-0.5">{lease.tenantName}</p>
                    <p className="text-xs text-success mt-1">Signed · eSign Ref #UID-9941</p>
                  </div>
                  <div className="p-3 border border-outline rounded">
                    <p className="text-xs text-on-surface-muted">Landlord Aadhaar e-Sign</p>
                    <p className="font-medium text-on-surface mt-0.5">{lease.landlordName}</p>
                    <p className="text-xs text-success mt-1">Signed · eSign Ref #UID-9948</p>
                  </div>
                </div>
                <div className="p-3 border border-outline rounded text-xs text-on-surface-muted leading-relaxed">
                  Clause 8.2 (Zero Deposit Substitution): In lieu of a traditional cash security deposit, Landlord accepts NBFC Guarantee Certificate #{lease.certificateNo} up to {lease.guaranteeLimit} covering unpaid rent arrears and verified move-out physical damage.
                </div>
                <button
                  type="button"
                  onClick={onExportAgreementPdf}
                  className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-primary-deep transition-colors cursor-pointer interactive-press"
                >
                  <FileDown className="w-4 h-4" aria-hidden="true" />
                  <span>Export Agreement &amp; e-Stamp (PDF)</span>
                </button>
              </div>
            )}

            {artifact === 'certificate' && (
              <div className="flex flex-col gap-4">
                <div className="p-4 border border-outline rounded bg-surface-subtle space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ZeroDepositSymbol className="w-5 h-5 text-primary shrink-0" />
                      <span className="font-mono text-sm font-semibold text-on-surface">
                        #{lease.certificateNo}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-success-container text-on-success-container font-label text-xs font-medium">
                      Active Guarantee
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 font-mono text-xs tabular-nums pt-2 border-t border-outline">
                    <div>
                      <span className="text-on-surface-muted block">Beneficiary (Landlord)</span>
                      <span className="font-body font-medium text-on-surface">{lease.landlordName}</span>
                    </div>
                    <div>
                      <span className="text-on-surface-muted block">Protected Limit</span>
                      <span className="font-semibold text-primary">{lease.guaranteeLimit}</span>
                    </div>
                    <div>
                      <span className="text-on-surface-muted block">Tenant</span>
                      <span className="font-body font-medium text-on-surface">{lease.tenantName}</span>
                    </div>
                    <div>
                      <span className="text-on-surface-muted block">Term</span>
                      <span className="font-body font-medium text-on-surface">{lease.leaseTerm} ({lease.leaseEnds})</span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    onClick={onExportAgreementPdf}
                    className="flex-1 h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium inline-flex items-center justify-center gap-2 hover:bg-primary-deep transition-colors cursor-pointer interactive-press"
                  >
                    <FileDown className="w-4 h-4" aria-hidden="true" />
                    <span>Download Agreement &amp; e-Stamp PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={onDownloadCertificate}
                    className="h-10 px-4 rounded border border-outline bg-surface text-on-surface font-label text-sm font-medium hover:bg-surface-subtle transition-colors cursor-pointer interactive-press"
                  >
                    Summary (.txt)
                  </button>
                </div>
              </div>
            )}

            {artifact === 'autopay' && (
              <div className="flex flex-col gap-4">
                <div className="p-4 border border-outline rounded bg-surface-subtle flex items-center justify-between gap-4">
                  <div>
                    <p className="font-title text-sm font-semibold text-on-surface">
                      Monthly Debit on the 5th
                    </p>
                    <p className="font-mono text-xs text-on-surface-muted mt-1 tabular-nums">
                      {lease.monthlyRent} Rent + {lease.monthlyFee} Guarantee Fee
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleAutopay}
                    className={`h-9 px-3 rounded font-label text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 interactive-press ${
                      autopayActive
                        ? 'bg-success-container text-on-success-container'
                        : 'bg-surface border border-outline text-on-surface'
                    }`}
                  >
                    {autopayActive ? 'Mandate Active (Pause)' : 'Mandate Paused (Resume)'}
                  </button>
                </div>
                <p className="font-body text-xs text-on-surface-muted">
                  Mandate linked via NPCI UPI AutoPay. Changes apply from the next scheduled billing cycle.
                </p>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
