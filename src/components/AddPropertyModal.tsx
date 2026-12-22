import { FormEvent, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import { apiRequest } from '../lib/apiClient';
import { SMOOTH_EASE } from './AppDrawer';

interface AddPropertyModalProps {
  isOpen: boolean;
  token: string;
  onClose: () => void;
  onCreated: () => void;
}

export function AddPropertyModal({
  isOpen,
  token,
  onClose,
  onCreated,
}: AddPropertyModalProps) {
  const [title, setTitle] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [locality, setLocality] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [pincode, setPincode] = useState('560034');
  const [unitLabel, setUnitLabel] = useState('Apt 204');
  const [bhkType, setBhkType] = useState('2BHK');
  const [monthlyRentInr, setMonthlyRentInr] = useState('35000');
  const [coverageMonths, setCoverageMonths] = useState('6');
  const [listingType, setListingType] = useState<'apartment' | 'flat' | 'pg' | 'shared'>('apartment');
  const [depositOption, setDepositOption] = useState<'zero_deposit' | 'reduced_deposit' | 'installment' | 'standard'>('zero_deposit');
  const [furnishing, setFurnishing] = useState('Semi-Furnished');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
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
    setError(null);
    setSubmitting(true);
    try {
      await apiRequest('/api/properties', {
        method: 'POST',
        token,
        body: {
          title,
          addressLine,
          locality,
          city,
          pincode,
          unitLabel,
          bhkType,
          monthlyRentInr: Number(monthlyRentInr),
          coverageMonths: Number(coverageMonths),
          listingType,
          depositOption,
          furnishing,
        },
      });
      setTitle('');
      setAddressLine('');
      setLocality('');
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create property.');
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
          aria-labelledby="add-property-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={{ duration: 0.22, ease: SMOOTH_EASE }}
            className="bg-surface border border-outline rounded-lg max-w-lg w-full p-6 shadow-xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between mb-4">
              <h3 id="add-property-title" className="font-headline text-lg font-semibold text-on-surface">
                Add property &amp; rental unit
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

            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div>
                <label htmlFor="prop-title" className="block font-label text-xs font-medium text-on-surface mb-1">
                  Property title
                </label>
                <input
                  id="prop-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Koramangala 4th Block · 2BHK"
                  className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label htmlFor="prop-address" className="block font-label text-xs font-medium text-on-surface mb-1">
                  Street address
                </label>
                <input
                  id="prop-address"
                  type="text"
                  required
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  placeholder="14, 80 Feet Road, 4th Block"
                  className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="prop-locality" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Locality
                  </label>
                  <input
                    id="prop-locality"
                    type="text"
                    required
                    value={locality}
                    onChange={(e) => setLocality(e.target.value)}
                    placeholder="Koramangala"
                    className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label htmlFor="prop-city" className="block font-label text-xs font-medium text-on-surface mb-1">
                    City
                  </label>
                  <select
                    id="prop-city"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option>Bengaluru</option>
                    <option>Mumbai</option>
                    <option>Delhi NCR</option>
                    <option>Pune</option>
                    <option>Hyderabad</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="prop-pin" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Pincode
                  </label>
                  <input
                    id="prop-pin"
                    type="text"
                    required
                    maxLength={6}
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-outline">
                <div>
                  <label htmlFor="unit-label" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Unit
                  </label>
                  <input
                    id="unit-label"
                    type="text"
                    required
                    value={unitLabel}
                    onChange={(e) => setUnitLabel(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label htmlFor="unit-bhk" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Config
                  </label>
                  <select
                    id="unit-bhk"
                    value={bhkType}
                    onChange={(e) => setBhkType(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline bg-surface text-sm text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option>1BHK</option>
                    <option>2BHK</option>
                    <option>3BHK</option>
                    <option>Studio</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="unit-rent" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Rent (₹/mo)
                  </label>
                  <input
                    id="unit-rent"
                    type="number"
                    min={5000}
                    required
                    value={monthlyRentInr}
                    onChange={(e) => setMonthlyRentInr(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label htmlFor="unit-cov" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Cover (mo)
                  </label>
                  <input
                    id="unit-cov"
                    type="number"
                    min={2}
                    max={10}
                    required
                    value={coverageMonths}
                    onChange={(e) => setCoverageMonths(e.target.value)}
                    className="w-full h-10 px-3 rounded border border-outline bg-surface font-mono text-sm text-on-surface focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-outline">
                <div>
                  <label htmlFor="prop-listing-type" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Property type
                  </label>
                  <select
                    id="prop-listing-type"
                    value={listingType}
                    onChange={(e) => setListingType(e.target.value as typeof listingType)}
                    className="w-full h-10 px-2.5 rounded border border-outline bg-surface text-xs text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="apartment">Apartment</option>
                    <option value="flat">Builder / Indep. Flat</option>
                    <option value="pg">PG / Co-Living</option>
                    <option value="shared">Shared Accommodation</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="prop-deposit-opt" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Deposit option
                  </label>
                  <select
                    id="prop-deposit-opt"
                    value={depositOption}
                    onChange={(e) => setDepositOption(e.target.value as typeof depositOption)}
                    className="w-full h-10 px-2.5 rounded border border-outline bg-surface text-xs text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option value="zero_deposit">Zero Deposit Guarantee</option>
                    <option value="reduced_deposit">Reduced Deposit</option>
                    <option value="installment">Deposit EMI</option>
                    <option value="standard">Standard Cash</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="prop-furnishing" className="block font-label text-xs font-medium text-on-surface mb-1">
                    Furnishing
                  </label>
                  <select
                    id="prop-furnishing"
                    value={furnishing}
                    onChange={(e) => setFurnishing(e.target.value)}
                    className="w-full h-10 px-2.5 rounded border border-outline bg-surface text-xs text-on-surface focus:outline-none focus:border-primary"
                  >
                    <option>Semi-Furnished</option>
                    <option>Fully Furnished</option>
                    <option>Unfurnished</option>
                  </select>
                </div>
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
                {submitting ? 'Saving property...' : 'Create property & unit'}
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
