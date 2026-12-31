import { useState } from 'react';
import { SafeImage } from '@/src/components/ui/SafeImage';
import type { BookingRequestRecord, TripRecord } from '@/shared/types/api';

interface BookingsSectionProps {
  bookings: BookingRequestRecord[];
  trips: TripRecord[];
  emailVerified: boolean;
  onCancelBooking: (bookingId: string) => Promise<void>;
  onNavigateSupport: () => void;
}

type BookingFilter = 'all' | 'requested' | 'reviewing' | 'confirmed' | 'completed' | 'cancelled';

const PORTAL_FOLIO_ILLUSTRATION = '/src/assets/images/portal_empty_trips_1798671853268.jpg';

const STATUS_LABELS: Record<BookingRequestRecord['status'], string> = {
  requested: 'Requested',
  reviewing: 'Under review',
  confirmed: 'Confirmed by partner',
  declined: 'Declined',
  cancelled: 'Cancelled',
  completed: 'Completed',
};

export function BookingsSection({
  bookings,
  trips,
  emailVerified,
  onCancelBooking,
  onNavigateSupport,
}: BookingsSectionProps) {
  const [filter, setFilter] = useState<BookingFilter>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const visible = bookings.filter((b) => filter === 'all' || b.status === filter);
  const tripTitle = (tripId: string) => trips.find((t) => t.id === tripId)?.title ?? tripId;

  const handleCancel = async (bookingId: string) => {
    setError(null);
    setBusyId(bookingId);
    try {
      await onCancelBooking(bookingId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel booking request.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-line">
        <div>
          <p className="text-xs font-medium text-terracotta tracking-wide">Request Ledger</p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
            Booking Requests
          </h1>
          <p className="mt-2 text-sm text-ink-muted max-w-[60ch]">
            Every reservation request shown here comes strictly from your verified account.
            No placeholder or unconfirmed bookings are ever displayed.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-1.5 p-1 bg-cream-warm rounded-lg border border-line overflow-x-auto max-w-full">
        {(['all', 'requested', 'reviewing', 'confirmed', 'completed', 'cancelled'] as BookingFilter[]).map(
          (item) => (
            <button
              key={item}
              type="button"
              onClick={() => setFilter(item)}
              className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filter === item ? 'bg-burgundy text-cream' : 'text-ink-muted hover:text-burgundy'
              }`}
            >
              {item}
            </button>
          )
        )}
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
          {error}
        </div>
      )}

      {visible.length === 0 ? (
        <div className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 flex flex-col sm:flex-row items-center gap-8">
          <div className="w-36 h-36 rounded-2xl overflow-hidden bg-cream shrink-0 border border-line/70">
            <SafeImage
              src={PORTAL_FOLIO_ILLUSTRATION}
              alt="Subtle 3D illustration of a burgundy leather travel folio and brass tag"
              fallbackTitle="Booking Requests"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="text-center sm:text-left">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              {bookings.length === 0
                ? 'No booking requests submitted'
                : 'No requests match this filter'}
            </h2>
            <p className="mt-2 text-sm text-ink-muted leading-relaxed max-w-[50ch]">
              India Visit only records genuine requests reviewed through verified partners.
              When you request an experience or itinerary item, its live status timeline will
              appear here.
            </p>
            <button
              type="button"
              onClick={onNavigateSupport}
              className="mt-5 min-h-[44px] px-5 py-2.5 rounded-lg border border-burgundy/30 text-burgundy text-xs font-medium hover:bg-cream-warm transition-colors cursor-pointer"
            >
              Ask Concierge About Availability
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl bg-cream-light border border-line divide-y divide-line overflow-hidden">
          {visible.map((booking) => {
            const canCancel =
              emailVerified &&
              (booking.status === 'requested' ||
                booking.status === 'reviewing' ||
                booking.status === 'confirmed');
            return (
              <div
                key={booking.id}
                className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted tabular-nums">
                    <span className="font-semibold text-burgundy">
                      {STATUS_LABELS[booking.status]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Preferred {booking.preferredDate}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {booking.guestCount} {booking.guestCount === 1 ? 'guest' : 'guests'}
                    </span>
                  </div>
                  <p className="font-editorial text-xl font-medium text-ink truncate">
                    Trip: {tripTitle(booking.tripId)}
                  </p>
                  <p className="text-xs text-ink-muted tabular-nums">
                    Experience ID: {booking.experienceId} · Ref: {booking.id}
                  </p>
                  {booking.notes && (
                    <p className="text-sm text-ink-muted pt-1">{booking.notes}</p>
                  )}
                </div>

                {canCancel && (
                  <button
                    type="button"
                    disabled={busyId === booking.id}
                    onClick={() => void handleCancel(booking.id)}
                    className="min-h-[42px] px-4 py-2 rounded-lg border border-red-300 text-red-800 text-xs font-medium hover:bg-red-50 transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    {busyId === booking.id ? 'Cancelling…' : 'Cancel Request'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
