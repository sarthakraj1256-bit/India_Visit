import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Loader2, X } from 'lucide-react';
import { DESTINATIONS } from '@/src/data/content';
import type { JourneyInquiryFormState } from '@/src/types/travel';

interface JourneyInquiryModalProps {
  isOpen: boolean;
  preselectedDestination: string | null;
  onClose: () => void;
}

const INITIAL_FORM: JourneyInquiryFormState = {
  fullName: '',
  email: '',
  homeCountry: '',
  travelWindow: 'Oct – Dec 2027',
  duration: '10–14 days',
  selectedDestinations: [],
  notes: '',
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function JourneyInquiryModal({
  isOpen,
  preselectedDestination,
  onClose,
}: JourneyInquiryModalProps) {
  const [form, setForm] = useState<JourneyInquiryFormState>(INITIAL_FORM);
  const [errors, setErrors] = useState<Partial<Record<keyof JourneyInquiryFormState, string>>>({});
  const [status, setStatus] = useState<'idle' | 'submitting' | 'confirmed'>('idle');

  useEffect(() => {
    if (isOpen && preselectedDestination) {
      setForm((prev) => ({
        ...prev,
        selectedDestinations: prev.selectedDestinations.includes(preselectedDestination)
          ? prev.selectedDestinations
          : [...prev.selectedDestinations, preselectedDestination],
      }));
    }
  }, [isOpen, preselectedDestination]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const toggleDestination = (name: string) => {
    setForm((prev) => {
      const exists = prev.selectedDestinations.includes(name);
      return {
        ...prev,
        selectedDestinations: exists
          ? prev.selectedDestinations.filter((d) => d !== name)
          : [...prev.selectedDestinations, name],
      };
    });
  };

  const validate = (): boolean => {
    const nextErrors: Partial<Record<keyof JourneyInquiryFormState, string>> = {};
    if (form.fullName.trim().length < 2) {
      nextErrors.fullName = 'Please enter your full name.';
    }
    if (!EMAIL_PATTERN.test(form.email.trim())) {
      nextErrors.email = 'Please enter a valid email address.';
    }
    if (form.homeCountry.trim().length < 2) {
      nextErrors.homeCountry = 'Please share your country of residence.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    setStatus('submitting');
    window.setTimeout(() => {
      setStatus('confirmed');
    }, 550);
  };

  const handleResetAndClose = () => {
    setStatus('idle');
    setErrors({});
    setForm(INITIAL_FORM);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0 bg-ink/60"
            aria-hidden="true"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="inquiry-modal-title"
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-2xl max-h-[90svh] overflow-y-auto bg-cream text-ink rounded-2xl shadow-2xl border border-line"
          >
            {/* Header */}
            <div className="sticky top-0 z-10 flex items-center justify-between px-6 sm:px-8 py-5 bg-cream/96 border-b border-line">
              <div>
                <p className="text-xs font-medium text-terracotta tracking-wide">
                  Journey Inquiry · Preview Form
                </p>
                <h2
                  id="inquiry-modal-title"
                  className="font-editorial text-2xl sm:text-3xl font-medium text-burgundy"
                >
                  Begin planning your India visit
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close inquiry modal"
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-ink hover:bg-cream-warm cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {status === 'confirmed' ? (
              <div className="p-8 sm:p-10 text-center">
                <div className="w-12 h-12 mx-auto rounded-full bg-burgundy text-cream flex items-center justify-center mb-5">
                  <Check className="w-6 h-6" aria-hidden="true" />
                </div>
                <h3 className="font-editorial text-3xl text-burgundy font-medium">
                  Draft brief prepared locally.
                </h3>
                <p className="mt-3 text-sm sm:text-base text-ink-muted leading-relaxed max-w-md mx-auto">
                  Thank you, {form.fullName}. Because this is the Phase 1 frontend
                  preview, your details were validated in your browser and have not
                  been transmitted or stored on a server yet. Live concierge submission
                  and Firebase account sync connect in Phase 2.
                </p>
                {form.selectedDestinations.length > 0 && (
                  <p className="mt-4 text-xs text-ink-muted">
                    Selected regions: {form.selectedDestinations.join(' · ')}
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleResetAndClose}
                  className="mt-8 min-h-[46px] px-7 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer"
                >
                  Return to India Visit
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate className="p-6 sm:p-8 space-y-6">
                <p className="text-sm text-ink-muted leading-relaxed">
                  Share a few details about the journey you have in mind. In this Phase 1
                  preview, form validation runs locally without storing personal data.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label
                      htmlFor="inquiry-name"
                      className="block text-xs font-semibold text-burgundy mb-1.5"
                    >
                      Full name
                    </label>
                    <input
                      id="inquiry-name"
                      type="text"
                      value={form.fullName}
                      onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))}
                      placeholder="Claire Henderson"
                      className="w-full min-h-[46px] px-3.5 rounded-lg bg-cream-light border border-line text-sm text-ink placeholder:text-ink-muted/60 focus:border-burgundy focus:outline-none"
                    />
                    {errors.fullName && (
                      <p className="mt-1 text-xs text-terracotta-dark">{errors.fullName}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="inquiry-email"
                      className="block text-xs font-semibold text-burgundy mb-1.5"
                    >
                      Email address
                    </label>
                    <input
                      id="inquiry-email"
                      type="email"
                      value={form.email}
                      onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="claire@example.com"
                      className="w-full min-h-[46px] px-3.5 rounded-lg bg-cream-light border border-line text-sm text-ink placeholder:text-ink-muted/60 focus:border-burgundy focus:outline-none"
                    />
                    {errors.email && (
                      <p className="mt-1 text-xs text-terracotta-dark">{errors.email}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                  <div>
                    <label
                      htmlFor="inquiry-country"
                      className="block text-xs font-semibold text-burgundy mb-1.5"
                    >
                      Home country
                    </label>
                    <input
                      id="inquiry-country"
                      type="text"
                      value={form.homeCountry}
                      onChange={(e) => setForm((p) => ({ ...p, homeCountry: e.target.value }))}
                      placeholder="United Kingdom"
                      className="w-full min-h-[46px] px-3.5 rounded-lg bg-cream-light border border-line text-sm text-ink placeholder:text-ink-muted/60 focus:border-burgundy focus:outline-none"
                    />
                    {errors.homeCountry && (
                      <p className="mt-1 text-xs text-terracotta-dark">{errors.homeCountry}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="inquiry-window"
                      className="block text-xs font-semibold text-burgundy mb-1.5"
                    >
                      Preferred window
                    </label>
                    <select
                      id="inquiry-window"
                      value={form.travelWindow}
                      onChange={(e) => setForm((p) => ({ ...p, travelWindow: e.target.value }))}
                      className="w-full min-h-[46px] px-3.5 rounded-lg bg-cream-light border border-line text-sm text-ink focus:border-burgundy focus:outline-none"
                    >
                      <option>Oct – Dec 2027</option>
                      <option>Jan – Mar 2027</option>
                      <option>May – Sep 2027 (Himalayas)</option>
                      <option>Flexible / Exploring</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="inquiry-duration"
                      className="block text-xs font-semibold text-burgundy mb-1.5"
                    >
                      Trip length
                    </label>
                    <select
                      id="inquiry-duration"
                      value={form.duration}
                      onChange={(e) => setForm((p) => ({ ...p, duration: e.target.value }))}
                      className="w-full min-h-[46px] px-3.5 rounded-lg bg-cream-light border border-line text-sm text-ink focus:border-burgundy focus:outline-none"
                    >
                      <option>7–9 days</option>
                      <option>10–14 days</option>
                      <option>15–21 days</option>
                      <option>3 weeks+</option>
                    </select>
                  </div>
                </div>

                <fieldset>
                  <legend className="text-xs font-semibold text-burgundy mb-2.5">
                    Regions of interest (optional)
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {DESTINATIONS.map((dest) => {
                      const active = form.selectedDestinations.includes(dest.name);
                      return (
                        <button
                          key={dest.id}
                          type="button"
                          onClick={() => toggleDestination(dest.name)}
                          aria-pressed={active}
                          className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-burgundy border-burgundy text-cream'
                              : 'bg-cream-light border-line text-ink hover:border-burgundy/60'
                          }`}
                        >
                          {dest.name}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <div>
                  <label
                    htmlFor="inquiry-notes"
                    className="block text-xs font-semibold text-burgundy mb-1.5"
                  >
                    Pace, interests, or dietary notes (optional)
                  </label>
                  <textarea
                    id="inquiry-notes"
                    rows={3}
                    value={form.notes}
                    onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="First time in India, interested in textiles, quiet heritage stays, vegetarian dining..."
                    className="w-full px-3.5 py-3 rounded-lg bg-cream-light border border-line text-sm text-ink placeholder:text-ink-muted/60 focus:border-burgundy focus:outline-none resize-none"
                  />
                </div>

                <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[48px] px-5 py-2.5 rounded-lg border border-line text-sm font-medium text-ink hover:bg-cream-warm transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={status === 'submitting'}
                    className="min-h-[48px] px-7 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-70"
                  >
                    {status === 'submitting' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>Validating brief...</span>
                      </>
                    ) : (
                      <span>Prepare Draft Inquiry</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
