import { useEffect, useState, type FormEvent } from 'react';
import { Calendar, ChevronRight, Plus, X } from 'lucide-react';
import { SafeImage } from '@/src/components/ui/SafeImage';
import type { ItineraryRecord, TripRecord } from '@/shared/types/api';
import type { CreateItineraryPayload, CreateTripPayload } from '@/src/components/portal/types';

interface TripsAndItinerariesSectionProps {
  trips: TripRecord[];
  itineraries: ItineraryRecord[];
  defaultTravellerCount?: number;
  defaultStartDate?: string;
  defaultEndDate?: string;
  defaultPace?: 'relaxed' | 'balanced' | 'active';
  defaultBudgetTier?: 'boutique' | 'luxury' | 'ultra_luxury';
  emailVerified: boolean;
  openCreateInitially?: boolean;
  onConsumeOpenCreate?: () => void;
  onCreateTrip: (payload: CreateTripPayload) => Promise<TripRecord>;
  onTransitionTrip: (tripId: string, status: 'planning' | 'cancelled') => Promise<void>;
  onCreateItinerary: (payload: CreateItineraryPayload) => Promise<void>;
  onOpenPlanner?: () => void;
}

type TripFilter = 'all' | 'active' | 'completed' | 'cancelled';

const PORTAL_FOLIO_ILLUSTRATION = '/src/assets/images/portal_empty_trips_1798671853268.jpg';

export function TripsAndItinerariesSection({
  trips,
  itineraries,
  defaultTravellerCount = 2,
  defaultStartDate = '',
  defaultEndDate = '',
  defaultPace = 'balanced',
  defaultBudgetTier = 'boutique',
  emailVerified,
  openCreateInitially = false,
  onConsumeOpenCreate,
  onCreateTrip,
  onTransitionTrip,
  onCreateItinerary,
  onOpenPlanner,
}: TripsAndItinerariesSectionProps) {
  const [filter, setFilter] = useState<TripFilter>('all');
  const [createOpen, setCreateOpen] = useState(openCreateInitially);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create Trip Form
  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(defaultStartDate);
  const [endDate, setEndDate] = useState(defaultEndDate);
  const [travellerCount, setTravellerCount] = useState(defaultTravellerCount);
  const [pace, setPace] = useState<'relaxed' | 'balanced' | 'active'>(defaultPace);
  const [budgetTier, setBudgetTier] = useState<'boutique' | 'luxury' | 'ultra_luxury'>(
    defaultBudgetTier
  );
  const [notes, setNotes] = useState('');

  // Quick Itinerary Draft Form
  const [itinTitle, setItinTitle] = useState('');
  const [dayTitle, setDayTitle] = useState('');
  const [dayActivity, setDayActivity] = useState('');

  useEffect(() => {
    if (openCreateInitially) {
      setCreateOpen(true);
      onConsumeOpenCreate?.();
    }
  }, [openCreateInitially, onConsumeOpenCreate]);

  const visibleTrips = trips.filter((t) => {
    if (filter === 'all') return true;
    if (filter === 'completed') return t.status === 'completed';
    if (filter === 'cancelled') return t.status === 'cancelled';
    return t.status !== 'completed' && t.status !== 'cancelled';
  });

  const selectedTrip = trips.find((t) => t.id === selectedTripId) ?? null;
  const selectedTripItineraries = itineraries.filter((it) => it.tripId === selectedTripId);

  const handleCreateTrip = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!emailVerified) {
      setError('Verify your email address before creating a trip.');
      return;
    }
    if (endDate < startDate) {
      setError('End date must be on or after start date.');
      return;
    }
    setBusy(true);
    try {
      const created = await onCreateTrip({
        title: title.trim(),
        startDate,
        endDate,
        travellerCount,
        pace,
        budgetTier,
        notes: notes.trim() || undefined,
      });
      setTitle('');
      setNotes('');
      setCreateOpen(false);
      setSelectedTripId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create trip.');
    } finally {
      setBusy(false);
    }
  };

  const handleTransition = async (tripId: string, nextStatus: 'planning' | 'cancelled') => {
    setError(null);
    setBusy(true);
    try {
      await onTransitionTrip(tripId, nextStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update trip status.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateItinerary = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTrip) return;
    setError(null);
    setBusy(true);
    try {
      await onCreateItinerary({
        tripId: selectedTrip.id,
        title: itinTitle.trim(),
        days: [
          {
            dayNumber: 1,
            title: dayTitle.trim(),
            items: [
              {
                id: 'item_day1_01',
                timeSlot: 'Morning',
                title: dayActivity.trim(),
                type: 'orientation',
              },
            ],
          },
        ],
      });
      setItinTitle('');
      setDayTitle('');
      setDayActivity('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create itinerary.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-line">
        <div>
          <p className="text-xs font-medium text-terracotta tracking-wide">Private Journeys</p>
          <h1 className="mt-1 font-editorial text-3xl sm:text-4xl font-medium text-burgundy">
            Trip History & Itineraries
          </h1>
          <p className="mt-2 text-sm text-ink-muted max-w-[60ch]">
            Plan upcoming routes, review completed journeys, and open day-by-day itineraries
            attached to each trip.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onOpenPlanner && (
            <button
              type="button"
              onClick={onOpenPlanner}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-burgundy/35 text-burgundy text-xs font-medium hover:bg-cream-warm transition-colors cursor-pointer whitespace-nowrap"
            >
              Open Map Planner
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setError(null);
              setCreateOpen((v) => !v);
            }}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep transition-colors cursor-pointer whitespace-nowrap"
          >
            {createOpen ? (
              <>
                <X className="w-4 h-4" aria-hidden="true" />
                Close Form
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" aria-hidden="true" />
                New Trip
              </>
            )}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900">
          {error}
        </div>
      )}

      {createOpen && (
        <form
          onSubmit={handleCreateTrip}
          className="rounded-2xl bg-cream-light border border-line p-6 space-y-5"
        >
          <h2 className="font-editorial text-2xl font-medium text-burgundy">
            Create Draft Trip
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="t-title">
                Trip Title *
              </label>
              <input
                id="t-title"
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Autumn Rajasthan & Kerala Backwaters"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="t-start">
                Arrival Date *
              </label>
              <input
                id="t-start"
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="t-end">
                Departure Date *
              </label>
              <input
                id="t-end"
                type="date"
                required
                min={startDate || undefined}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="t-count">
                Number of Travellers *
              </label>
              <input
                id="t-count"
                type="number"
                required
                min={1}
                max={20}
                value={travellerCount}
                onChange={(e) =>
                  setTravellerCount(Math.min(20, Math.max(1, Number(e.target.value) || 1)))
                }
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="t-pace">
                  Pace
                </label>
                <select
                  id="t-pace"
                  value={pace}
                  onChange={(e) => setPace(e.target.value as 'relaxed' | 'balanced' | 'active')}
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                >
                  <option value="relaxed">Relaxed</option>
                  <option value="balanced">Balanced</option>
                  <option value="active">Active</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="t-tier">
                  Tier
                </label>
                <select
                  id="t-tier"
                  value={budgetTier}
                  onChange={(e) =>
                    setBudgetTier(e.target.value as 'boutique' | 'luxury' | 'ultra_luxury')
                  }
                  className="w-full min-h-[44px] px-3 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                >
                  <option value="boutique">Boutique</option>
                  <option value="luxury">Luxury</option>
                  <option value="ultra_luxury">Ultra Luxury</option>
                </select>
              </div>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="t-notes">
                Notes & Interests (optional)
              </label>
              <textarea
                id="t-notes"
                rows={3}
                maxLength={1000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Share regions you want to pair or special occasions."
                className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={busy || !emailVerified}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Saving…' : 'Save Draft Trip'}
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="min-h-[44px] px-4 py-2.5 rounded-lg border border-line text-sm text-ink hover:bg-cream-warm cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="flex items-center gap-1.5 p-1 bg-cream-warm rounded-lg border border-line self-start inline-flex max-w-full overflow-x-auto">
        {(['all', 'active', 'completed', 'cancelled'] as TripFilter[]).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setFilter(item)}
            className={`min-h-[38px] px-3.5 py-1.5 text-xs font-medium rounded-md capitalize whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              filter === item ? 'bg-burgundy text-cream' : 'text-ink-muted hover:text-burgundy'
            }`}
          >
            {item}
          </button>
        ))}
      </div>

      {visibleTrips.length === 0 ? (
        <div className="rounded-2xl bg-cream-light border border-line p-8 sm:p-10 flex flex-col sm:flex-row items-center gap-8">
          <div className="w-36 h-36 rounded-2xl overflow-hidden bg-cream shrink-0 border border-line/70">
            <SafeImage
              src={PORTAL_FOLIO_ILLUSTRATION}
              alt="Subtle 3D illustration of a burgundy leather travel folio and brass tag"
              fallbackTitle="Trips"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="text-center sm:text-left">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              {trips.length === 0 ? 'Your trip journal is empty' : 'No trips in this view'}
            </h2>
            <p className="mt-2 text-sm text-ink-muted leading-relaxed max-w-[48ch]">
              Start a private draft trip with your travel dates and number of travellers to
              attach custom itineraries and concierge notes.
            </p>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mt-5 min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
            >
              Create First Trip
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 rounded-2xl bg-cream-light border border-line divide-y divide-line overflow-hidden">
            {visibleTrips.map((trip) => {
              const selected = trip.id === selectedTripId;
              const itinCount = itineraries.filter((it) => it.tripId === trip.id).length;
              return (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => setSelectedTripId(trip.id)}
                  className={`w-full text-left p-5 flex items-center justify-between gap-4 transition-colors cursor-pointer ${
                    selected ? 'bg-cream-warm' : 'hover:bg-cream-warm/50'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted capitalize tabular-nums">
                      <span className="font-semibold text-burgundy">
                        {trip.status.replace('_', ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {trip.startDate} – {trip.endDate}
                      </span>
                    </div>
                    <h3 className="font-editorial text-xl font-medium text-ink truncate">
                      {trip.title}
                    </h3>
                    <p className="text-xs text-ink-muted tabular-nums">
                      {trip.travellerCount} {trip.travellerCount === 1 ? 'traveller' : 'travellers'} ·{' '}
                      {trip.pace} · {itinCount} {itinCount === 1 ? 'itinerary' : 'itineraries'}
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <section className="lg:col-span-6 rounded-2xl bg-cream-light border border-line p-6 space-y-5">
            {selectedTrip ? (
              <>
                <div className="pb-4 border-b border-line space-y-1.5">
                  <p className="text-xs text-terracotta font-medium capitalize tabular-nums">
                    {selectedTrip.status.replace('_', ' ')} · {selectedTrip.startDate} to{' '}
                    {selectedTrip.endDate}
                  </p>
                  <h2 className="font-editorial text-2xl font-medium text-burgundy">
                    {selectedTrip.title}
                  </h2>
                  {selectedTrip.notes && (
                    <p className="text-sm text-ink-muted leading-relaxed">{selectedTrip.notes}</p>
                  )}

                  {emailVerified &&
                    selectedTrip.status !== 'completed' &&
                    selectedTrip.status !== 'cancelled' && (
                      <div className="pt-3 flex flex-wrap gap-2">
                        {selectedTrip.status === 'draft' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleTransition(selectedTrip.id, 'planning')}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer disabled:opacity-50"
                          >
                            Move to Planning
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTransition(selectedTrip.id, 'cancelled')}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-lg border border-red-300 text-red-800 text-xs font-medium hover:bg-red-50 cursor-pointer disabled:opacity-50"
                        >
                          Cancel Trip
                        </button>
                      </div>
                    )}
                </div>

                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-burgundy">
                    <Calendar className="w-4 h-4" aria-hidden="true" />
                    <h3 className="font-editorial text-xl font-medium">Itinerary Access</h3>
                  </div>

                  {selectedTripItineraries.length > 0 ? (
                    <div className="space-y-4">
                      {selectedTripItineraries.map((it) => (
                        <div key={it.id} className="p-4 rounded-xl bg-cream border border-line space-y-3">
                          <div>
                            <h4 className="font-medium text-sm text-ink">{it.title}</h4>
                            {it.summary && (
                              <p className="text-xs text-ink-muted mt-1">{it.summary}</p>
                            )}
                          </div>
                          <ol className="space-y-2.5 border-t border-line pt-3">
                            {it.days.map((day) => (
                              <li key={day.dayNumber} className="text-xs">
                                <p className="font-semibold text-burgundy tabular-nums">
                                  Day {day.dayNumber} · {day.title}
                                </p>
                                <ul className="mt-1 space-y-1 text-ink-muted">
                                  {day.items.map((item) => (
                                    <li key={item.id}>
                                      {item.timeSlot ? `${item.timeSlot} — ` : ''}
                                      {item.title}
                                    </li>
                                  ))}
                                </ul>
                              </li>
                            ))}
                          </ol>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-ink-muted">
                      No itinerary attached yet. Add a Day 1 outline below to get started.
                    </p>
                  )}

                  {emailVerified &&
                    selectedTrip.status !== 'completed' &&
                    selectedTrip.status !== 'cancelled' && (
                      <form
                        onSubmit={handleCreateItinerary}
                        className="pt-4 border-t border-line space-y-3"
                      >
                        <p className="text-xs font-medium text-ink">Add Itinerary Outline</p>
                        <input
                          type="text"
                          required
                          minLength={3}
                          maxLength={120}
                          value={itinTitle}
                          onChange={(e) => setItinTitle(e.target.value)}
                          placeholder="Itinerary title (e.g. Rajasthan & Lakes Route)"
                          className="w-full min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={120}
                            value={dayTitle}
                            onChange={(e) => setDayTitle(e.target.value)}
                            placeholder="Day 1 title (e.g. Arrive Jaipur)"
                            className="w-full min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                          />
                          <input
                            type="text"
                            required
                            minLength={2}
                            maxLength={140}
                            value={dayActivity}
                            onChange={(e) => setDayActivity(e.target.value)}
                            placeholder="First activity (e.g. Quiet haveli check-in)"
                            className="w-full min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={busy}
                          className="min-h-[42px] px-4 py-2 rounded-lg border border-burgundy/30 text-burgundy text-xs font-medium hover:bg-cream-warm cursor-pointer disabled:opacity-50"
                        >
                          Save Itinerary
                        </button>
                      </form>
                    )}
                </div>
              </>
            ) : (
              <p className="text-sm text-ink-muted py-8 text-center">
                Select a trip on the left to inspect its status and itinerary.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
