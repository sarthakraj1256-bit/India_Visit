import { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { ArrowLeft, Calendar, Download, Loader2, MapPin, Navigation, Users } from 'lucide-react';
import { CATEGORY_BY_ID, formatDistance, formatDuration } from '@/src/data/tripPlannerCatalog';
import { exportItineraryToPdf } from '@/src/lib/pdfExport';
import { getSharedItineraryById } from '@/src/lib/tripPlannerApi';
import { TripPlannerMap } from '@/src/components/planner/TripPlannerMap';
import type { SharedItineraryRecord } from '@/src/types/tripPlanner';

interface SharedItineraryViewProps {
  shareId: string;
  onExit: () => void;
  onOpenPlanner: () => void;
}

export function SharedItineraryView({
  shareId,
  onExit,
  onOpenPlanner,
}: SharedItineraryViewProps) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';
  const [record, setRecord] = useState<SharedItineraryRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedDay, setSelectedDay] = useState(1);
  const [routeScope, setRouteScope] = useState<'cities' | 'day'>('cities');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void getSharedItineraryById(shareId)
      .then((res) => {
        if (!cancelled) {
          setRecord(res);
          setSelectedDay(res?.days[0]?.dayNumber ?? 1);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  const handleExportPdf = () => {
    if (!record) return;
    exportItineraryToPdf({
      title: record.title,
      startDate: record.startDate,
      endDate: record.endDate,
      travellerCount: record.travellerCount,
      pace: record.pace,
      interests: record.interests,
      cities: record.cities,
      days: record.days,
      notes: record.includeNotes ? record.notes : undefined,
      routeSummary: record.lastRouteSummary ?? null,
      sourceAttribution: record.sourceAttribution,
      updatedAt: record.updatedAt,
    });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-cream flex flex-col items-center justify-center p-8 text-burgundy">
        <Loader2 className="w-7 h-7 animate-spin mb-3" aria-hidden="true" />
        <p className="text-sm text-ink-muted">Loading shared itinerary…</p>
      </div>
    );
  }

  if (!record) {
    return (
      <div className="min-h-screen bg-cream text-ink flex flex-col items-center justify-center p-8 text-center">
        <div className="max-w-md rounded-2xl bg-cream-light border border-line p-8 space-y-4">
          <h1 className="font-editorial text-3xl font-medium text-burgundy">
            Link unavailable or expired
          </h1>
          <p className="text-sm text-ink-muted leading-relaxed">
            This shared itinerary link may have been revoked by its owner, reached its
            expiration date, or been mistyped.
          </p>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onOpenPlanner}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
            >
              Open Trip Planner
            </button>
            <button
              type="button"
              onClick={onExit}
              className="min-h-[44px] px-5 py-2.5 rounded-lg border border-line text-ink text-xs font-medium hover:bg-cream-warm cursor-pointer"
            >
              Back to India Visit
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeDay = record.days.find((d) => d.dayNumber === selectedDay) ?? record.days[0];

  const content = (
    <div className="min-h-screen bg-cream text-ink flex flex-col">
      <header className="sticky top-0 z-30 h-16 bg-cream-light/95 backdrop-blur-md border-b border-line px-4 sm:px-8 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 text-sm font-medium text-burgundy hover:text-terracotta cursor-pointer min-h-[44px]"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">India Visit</span>
        </button>

        <span className="font-editorial text-lg sm:text-xl font-semibold text-burgundy truncate">
          Shared Itinerary
        </span>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportPdf}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-burgundy/30 text-burgundy text-xs font-medium inline-flex items-center gap-1.5 hover:bg-cream-warm cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Export PDF</span>
          </button>
          <button
            type="button"
            onClick={onOpenPlanner}
            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
          >
            Plan Yours
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
        <section className="rounded-2xl bg-cream-light border border-line p-6 space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-terracotta tracking-wide">
              Read-Only Shared Snapshot
            </p>
            <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-burgundy leading-tight">
              {record.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-burgundy" aria-hidden="true" />
              {record.startDate} to {record.endDate}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="w-4 h-4 text-burgundy" aria-hidden="true" />
              {record.travellerCount} {record.travellerCount === 1 ? 'traveller' : 'travellers'}
            </span>
            <span className="capitalize">{record.pace} pace</span>
            <span className="inline-flex items-center gap-1.5">
              <Navigation className="w-4 h-4 text-burgundy" aria-hidden="true" />
              {record.travelMode.replace('_', ' ')}
            </span>
          </div>

          {record.interests.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {record.interests.map((id) => (
                <span
                  key={id}
                  className="px-2.5 py-1 rounded-md bg-cream border border-line text-xs text-burgundy"
                >
                  {CATEGORY_BY_ID[id]?.label ?? id}
                </span>
              ))}
            </div>
          )}

          {record.cities.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink">
              <MapPin className="w-4 h-4 text-terracotta shrink-0" aria-hidden="true" />
              {record.cities.map((c, idx) => (
                <span key={c.id} className="inline-flex items-center gap-2">
                  <span className="font-medium">
                    {c.name}
                    {c.state ? `, ${c.state}` : ''}
                  </span>
                  {idx < record.cities.length - 1 && (
                    <span className="text-ink-muted" aria-hidden="true">
                      →
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}

          {record.includeNotes && record.notes && (
            <p className="text-sm text-ink-muted leading-relaxed pt-2 border-t border-line">
              {record.notes}
            </p>
          )}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-editorial text-2xl font-medium text-burgundy">
                Day-by-Day Itinerary
              </h2>
              <div className="inline-flex rounded-lg border border-line bg-cream-warm p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setRouteScope('cities')}
                  className={`px-3 py-1.5 rounded-md cursor-pointer ${
                    routeScope === 'cities' ? 'bg-burgundy text-cream' : 'text-ink-muted'
                  }`}
                >
                  All Cities
                </button>
                <button
                  type="button"
                  onClick={() => setRouteScope('day')}
                  className={`px-3 py-1.5 rounded-md cursor-pointer ${
                    routeScope === 'day' ? 'bg-burgundy text-cream' : 'text-ink-muted'
                  }`}
                >
                  Day {activeDay?.dayNumber ?? 1} Route
                </button>
              </div>
            </div>

            <div className="flex gap-2 overflow-x-auto pb-1">
              {record.days.map((day) => (
                <button
                  key={day.dayNumber}
                  type="button"
                  onClick={() => setSelectedDay(day.dayNumber)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                    day.dayNumber === activeDay?.dayNumber
                      ? 'bg-burgundy text-cream border-burgundy'
                      : 'bg-cream-light text-ink-muted border-line hover:bg-cream-warm'
                  }`}
                >
                  Day {day.dayNumber}
                </button>
              ))}
            </div>

            {activeDay && (
              <div className="rounded-2xl bg-cream-light border border-line p-5 space-y-4">
                <div>
                  <p className="text-xs text-terracotta font-medium tabular-nums">
                    Day {activeDay.dayNumber}
                    {activeDay.date ? ` · ${activeDay.date}` : ''}
                  </p>
                  <h3 className="font-editorial text-2xl font-medium text-burgundy">
                    {activeDay.title}
                  </h3>
                </div>

                {activeDay.stops.length === 0 ? (
                  <p className="text-sm text-ink-muted">No stops scheduled for this day.</p>
                ) : (
                  <ol className="space-y-3">
                    {activeDay.stops.map((stop, idx) => (
                      <li
                        key={stop.id}
                        className="p-3.5 rounded-xl bg-cream border border-line flex gap-3"
                      >
                        <span className="w-6 h-6 rounded-full bg-terracotta text-cream text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 text-[11px] uppercase tracking-wide text-terracotta font-semibold">
                            <span>{stop.type.replace('_', ' ')}</span>
                            {stop.timeSlot && (
                              <span className="text-ink-muted normal-case font-normal">
                                · {stop.timeSlot}
                              </span>
                            )}
                            {stop.durationMinutes ? (
                              <span className="text-ink-muted normal-case font-normal tabular-nums">
                                · {stop.durationMinutes} min planned
                              </span>
                            ) : null}
                          </div>
                          <p className="text-sm font-medium text-ink">{stop.title}</p>
                          {stop.formattedAddress && (
                            <p className="text-xs text-ink-muted">{stop.formattedAddress}</p>
                          )}
                          {stop.notes && (
                            <p className="text-xs text-ink-muted leading-relaxed">{stop.notes}</p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}

            {record.lastRouteSummary && record.lastRouteSummary.totalDistanceMeters > 0 && (
              <div className="rounded-xl bg-cream-light border border-line p-4 text-xs text-ink-muted space-y-1">
                <p className="font-semibold text-burgundy">
                  Saved route snapshot: {formatDistance(record.lastRouteSummary.totalDistanceMeters)}{' '}
                  · {formatDuration(record.lastRouteSummary.totalDurationMillis)}
                </p>
                <p>
                  Source: {record.lastRouteSummary.source} · Computed{' '}
                  {new Date(record.lastRouteSummary.computedAt).toLocaleString()}
                </p>
              </div>
            )}
          </section>

          <aside className="lg:col-span-6 lg:sticky lg:top-24">
            <TripPlannerMap
              apiKeyPresent={Boolean(apiKey)}
              cities={record.cities}
              activeDayNumber={activeDay?.dayNumber ?? 1}
              activeDayStops={activeDay?.stops ?? []}
              nearbyPlaces={[]}
              routeScope={routeScope}
              travelMode={record.travelMode}
              readOnly
            />
          </aside>
        </div>

        <footer className="pt-4 border-t border-line text-xs text-ink-muted flex flex-wrap items-center justify-between gap-2">
          <span>
            Sources: {record.sourceAttribution}. Snapshot last updated{' '}
            {new Date(record.updatedAt).toLocaleString()}.
          </span>
          <span>No live hotel availability or pricing is included on this shared view.</span>
        </footer>
      </main>
    </div>
  );

  if (!apiKey) return content;

  return (
    <APIProvider apiKey={apiKey} language="en" region="IN">
      {content}
    </APIProvider>
  );
}
