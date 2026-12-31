import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Copy, Link2, Shield, X } from 'lucide-react';
import {
  createOrUpdateSharedItinerary,
  getMyShareForPlan,
  setSharedItineraryActive,
} from '@/src/lib/tripPlannerApi';
import type { SharedItineraryRecord, TripPlanRecord } from '@/src/types/tripPlanner';

interface ShareItineraryModalProps {
  open: boolean;
  plan: TripPlanRecord | null;
  isVerified: boolean;
  onClose: () => void;
  onShareUpdated: (shareId: string | null) => void;
  onRequestSaveFirst: () => Promise<TripPlanRecord | null>;
}

export function ShareItineraryModal({
  open,
  plan,
  isVerified,
  onClose,
  onShareUpdated,
  onRequestSaveFirst,
}: ShareItineraryModalProps) {
  const [expiryDays, setExpiryDays] = useState<7 | 14 | 30>(14);
  const [includeNotes, setIncludeNotes] = useState(false);
  const [existingShare, setExistingShare] = useState<SharedItineraryRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !plan?.activeShareId) {
      setExistingShare(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    void getMyShareForPlan(plan.activeShareId)
      .then((share) => {
        if (cancelled) return;
        setExistingShare(share);
        if (share) {
          setIncludeNotes(share.includeNotes);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, plan?.activeShareId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const shareUrl =
    existingShare && typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}#planner/share/${existingShare.shareId}`
      : '';

  const handleGenerate = async () => {
    setError(null);
    if (!isVerified) {
      setError('Please sign in with a verified email address to create a sharing link.');
      return;
    }
    setLoading(true);
    try {
      const savedPlan = plan?.id ? plan : await onRequestSaveFirst();
      if (!savedPlan) {
        setError('Please save your trip plan before sharing.');
        return;
      }
      const share = await createOrUpdateSharedItinerary({
        plan: savedPlan,
        includeNotes,
        expiryDays,
        existingShareId: savedPlan.activeShareId ?? existingShare?.shareId ?? null,
      });
      setExistingShare(share);
      onShareUpdated(share.shareId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create share link.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleActive = async (active: boolean) => {
    if (!existingShare) return;
    setError(null);
    setLoading(true);
    try {
      const updated = await setSharedItineraryActive(existingShare.shareId, active);
      setExistingShare(updated);
      onShareUpdated(active ? updated.shareId : updated.shareId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update sharing status.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Copy failed — please select and copy the link manually.');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-ink/60"
            aria-hidden="true"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-modal-title"
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.2 }}
            className="relative w-full max-w-lg rounded-2xl bg-cream-light border border-line shadow-2xl p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-terracotta tracking-wide">
                  Controlled Sharing Link
                </p>
                <h2
                  id="share-modal-title"
                  className="mt-1 font-editorial text-2xl font-medium text-burgundy"
                >
                  Share Your Itinerary
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close share dialog"
                className="w-10 h-10 rounded-lg inline-flex items-center justify-center text-ink-muted hover:bg-cream-warm cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-cream border border-line text-xs text-ink-muted leading-relaxed">
              <Shield className="w-4 h-4 text-burgundy shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Only trip title, dates, destinations, interests, day-by-day stops, and
                optional trip notes are included. Your email, phone, passport details, and
                dietary preferences are never shared.
              </span>
            </div>

            {error && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900"
              >
                {error}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-2">
                  Link Expiration
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {([7, 14, 30] as const).map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setExpiryDays(days)}
                      className={`min-h-[42px] rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                        expiryDays === days
                          ? 'bg-burgundy text-cream border-burgundy'
                          : 'bg-white text-ink border-line hover:bg-cream-warm'
                      }`}
                    >
                      {days} days
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-3 p-3 rounded-lg border border-line bg-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeNotes}
                  onChange={(e) => setIncludeNotes(e.target.checked)}
                  className="w-4 h-4 accent-burgundy"
                />
                <span className="text-xs text-ink">
                  Include personal trip notes on the shared view
                </span>
              </label>

              {existingShare && (
                <div className="space-y-2.5 p-4 rounded-xl bg-cream border border-line">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-burgundy">
                      {existingShare.active ? 'Link Active' : 'Link Revoked'}
                    </span>
                    {existingShare.expiresAt && (
                      <span className="text-ink-muted tabular-nums">
                        Expires {new Date(existingShare.expiresAt).toLocaleDateString()}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      aria-label="Shareable itinerary link"
                      className="flex-1 min-w-0 min-h-[40px] px-3 py-2 rounded-lg border border-line bg-white text-xs text-ink"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopy()}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium inline-flex items-center gap-1.5 hover:bg-burgundy-deep cursor-pointer shrink-0"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
              {existingShare ? (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleToggleActive(!existingShare.active)}
                  className={`min-h-[42px] px-4 py-2 rounded-lg text-xs font-medium border cursor-pointer disabled:opacity-50 ${
                    existingShare.active
                      ? 'border-red-300 text-red-800 hover:bg-red-50'
                      : 'border-burgundy/40 text-burgundy hover:bg-cream-warm'
                  }`}
                >
                  {existingShare.active ? 'Revoke Link' : 'Reactivate Link'}
                </button>
              ) : (
                <span />
              )}

              <button
                type="button"
                disabled={loading || !isVerified}
                onClick={() => void handleGenerate()}
                className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium inline-flex items-center gap-2 hover:bg-burgundy-deep disabled:opacity-50 cursor-pointer"
              >
                <Link2 className="w-4 h-4" aria-hidden="true" />
                {loading
                  ? 'Updating…'
                  : existingShare
                    ? 'Update Shared Snapshot'
                    : 'Create Sharing Link'}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
