"use client";

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { SMOOTH_EASE } from './AppDrawer';

interface InviteLinkModalProps {
  inviteData: {
    certificateNo: string;
    propertyTitle: string;
    inviteToken: string;
    inviteExpiresAt: string;
  } | null;
  onClose: () => void;
  onTestInviteAsTenant: (token: string) => void;
}

export function InviteLinkModal({
  inviteData,
  onClose,
  onTestInviteAsTenant,
}: InviteLinkModalProps) {
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState('');

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (!inviteData) return;
    setCopied(false);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [inviteData, onClose]);

  const inviteUrl = inviteData
    ? `${origin}/?invite=${inviteData.inviteToken}`
    : '';

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <AnimatePresence>
      {inviteData && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-50 bg-dark-card/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-modal-title"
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
              <h3 id="invite-modal-title" className="font-headline text-lg font-semibold text-on-surface">
                Tenant lease invite link
              </h3>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="w-9 h-9 rounded border border-outline flex items-center justify-center text-on-surface-muted hover:text-on-surface hover:bg-surface-subtle cursor-pointer interactive-press"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <p className="font-body text-sm text-on-surface-muted mb-3">
              Share this single-use link with your incoming tenant for <strong className="text-on-surface">{inviteData.propertyTitle}</strong> ({inviteData.certificateNo}).
            </p>

            <div className="p-3 rounded border border-outline bg-surface-subtle font-mono text-xs text-on-surface break-all mb-4">
              {inviteUrl}
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={handleCopy}
                className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium flex items-center justify-center gap-2 hover:bg-primary-deep transition-colors cursor-pointer interactive-press"
              >
                {copied ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
                <span>{copied ? 'Invite link copied' : 'Copy invite link'}</span>
              </button>

              <button
                type="button"
                onClick={() => onTestInviteAsTenant(inviteData.inviteToken)}
                className="h-10 px-4 rounded border border-outline bg-surface text-on-surface font-label text-sm font-medium flex items-center justify-center gap-2 hover:bg-surface-subtle transition-colors cursor-pointer interactive-press"
              >
                <ExternalLink className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>Open invite acceptance flow</span>
              </button>
            </div>

            <p className="font-label text-xs text-on-surface-muted mt-3">
              Expires {new Date(inviteData.inviteExpiresAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}. Token stored as SHA-256 hash on the server.
            </p>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
