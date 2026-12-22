"use client";

import { FormEvent, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, X } from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { SMOOTH_EASE } from './AppDrawer';

export type WaitlistModalMode = 'waitlist' | 'talk' | 'partner';

interface WaitlistModalProps {
  isOpen: boolean;
  mode: WaitlistModalMode;
  onClose: () => void;
}

export function WaitlistModal({ isOpen, mode, onClose }: WaitlistModalProps) {
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [role, setRole] = useState('Tenant');
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSubmitted(false);
      setSubmitting(false);
      setError('');
    }
  }, [isOpen, mode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const heading =
    mode === 'talk'
      ? 'Talk to the Zero Deposit team'
      : mode === 'partner'
        ? 'Partner with Zero Deposit'
        : 'Join the Zero Deposit waitlist';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await apiRequest('/api/waitlist', {
        method: 'POST',
        body: {
          email: trimmed,
          city,
          role,
          mode,
        },
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit right now. Please try again.');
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
          aria-labelledby="waitlist-modal-title"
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
            <div className="flex items-center justify-between mb-4 gap-3">
              <h3 id="waitlist-modal-title" className="font-headline text-[20px] leading-7 font-semibold tracking-tight text-on-surface">
                {heading}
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

            {!submitted ? (
              <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
                <div>
                  <label htmlFor="wl-email" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                    Work or personal email
                  </label>
                  <input
                    id="wl-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ananya@example.in"
                    className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary"
                  />
                  {error && (
                    <p className="mt-1 text-xs text-error" role="alert">
                      {error}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="wl-city" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                      City
                    </label>
                    <select
                      id="wl-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                    >
                      <option>Bengaluru</option>
                      <option>Mumbai</option>
                      <option>Delhi NCR</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="wl-role" className="block font-label text-xs font-medium text-on-surface mb-1.5">
                      I am a
                    </label>
                    <select
                      id="wl-role"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                      className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                    >
                      <option>Tenant</option>
                      <option>Landlord</option>
                      <option>Broker</option>
                      <option>NBFC / Insurer</option>
                    </select>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-4 rounded bg-primary text-on-primary font-label text-sm font-medium hover:bg-primary-deep disabled:opacity-50 transition-colors cursor-pointer interactive-press"
                >
                  {submitting
                    ? 'Saving...'
                    : mode === 'talk'
                      ? 'Request callback'
                      : 'Request early access'}
                </button>
              </form>
            ) : (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: SMOOTH_EASE }}
                className="py-4 text-center flex flex-col items-center"
              >
                <CheckCircle2 className="w-9 h-9 text-success mb-2" aria-hidden="true" />
                <p className="font-title text-base font-semibold text-on-surface">
                  {mode === 'talk' ? 'Callback scheduled' : "You're on the Zero Deposit waitlist"}
                </p>
                <p className="font-body text-sm text-on-surface-muted mt-1 max-w-xs">
                  Confirmation saved for <span className="text-on-surface font-medium">{email}</span> in {city} ({role}).
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-5 h-9 px-4 rounded border border-outline bg-surface text-sm font-medium text-on-surface hover:bg-surface-subtle transition-colors cursor-pointer interactive-press"
                >
                  Done
                </button>
              </motion.div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
