import { ArrowRight, Calendar, Compass, Heart, Inbox, MessageSquare } from 'lucide-react';
import { SafeImage } from '@/src/components/ui/SafeImage';
import { DESTINATIONS } from '@/src/data/content';
import { countryNameByCode } from '@/src/data/countries';
import type { PortalSectionId, PortalSnapshot } from '@/src/components/portal/types';

interface OverviewSectionProps {
  displayName: string;
  emailVerified: boolean;
  snapshot: PortalSnapshot;
  onNavigate: (section: PortalSectionId) => void;
  onCreateTrip: () => void;
  onOpenPlanner?: () => void;
}

const PORTAL_HERO_ILLUSTRATION = '/src/assets/images/portal_hero_compass_1798671854129.jpg';
const PORTAL_FOLIO_ILLUSTRATION = '/src/assets/images/portal_empty_trips_1798671853268.jpg';

export function OverviewSection({
  displayName,
  emailVerified,
  snapshot,
  onNavigate,
  onCreateTrip,
  onOpenPlanner,
}: OverviewSectionProps) {
  const firstName = displayName.split(' ')[0] || 'Traveller';
  const savedDestIds = snapshot.profile?.savedDestinationIds ?? [];
  const savedExpIds = snapshot.profile?.savedExperienceIds ?? [];
  const activeTrips = snapshot.trips.filter(
    (t) => t.status !== 'completed' && t.status !== 'cancelled'
  );
  const nextTrip = activeTrips[0] ?? null;
  const unreadNotifications = snapshot.notifications.filter((n) => !n.read).length;
  const openTickets = snapshot.tickets.filter(
    (t) => t.status !== 'resolved' && t.status !== 'closed'
  ).length;
  const savedDestinations = DESTINATIONS.filter((d) => savedDestIds.includes(d.id));

  return (
    <div className="space-y-8">
      {/* Welcome Banner with subtle 3D sandstone archway & brass compass illustration */}
      <section className="rounded-2xl bg-cream-light border border-line overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs font-medium text-terracotta tracking-wide">
              Personal Traveller Portal
            </p>
            <h1 className="mt-2 font-editorial text-[clamp(2rem,3.4vw,3rem)] leading-[1.08] font-medium text-burgundy">
              Welcome back, {firstName}.
            </h1>
            <p className="mt-3 text-sm sm:text-base text-ink-muted leading-relaxed max-w-[52ch]">
              Manage your travel profile, saved places, itineraries, booking requests,
              and private concierge messages in one calm space.
            </p>

            {snapshot.profile ? (
              <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted tabular-nums">
                <span>Nationality: {countryNameByCode(snapshot.profile.nationalityCode)}</span>
                {snapshot.profile.passportCountryCode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Passport: {countryNameByCode(snapshot.profile.passportCountryCode)}
                    </span>
                  </>
                )}
                {snapshot.profile.defaultTravellerCount && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {snapshot.profile.defaultTravellerCount}{' '}
                      {snapshot.profile.defaultTravellerCount === 1 ? 'traveller' : 'travellers'}
                    </span>
                  </>
                )}
              </div>
            ) : (
              <p className="mt-4 text-xs text-terracotta font-medium">
                Complete your traveller profile to save destinations and prepare trip briefs.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenPlanner ?? onCreateTrip}
              className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer whitespace-nowrap"
            >
              {onOpenPlanner ? 'Open Trip Planner' : 'Plan a Trip'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('profile')}
              className="min-h-[44px] px-5 py-2.5 rounded-lg border border-line text-ink text-sm font-medium hover:bg-cream-warm transition-colors cursor-pointer whitespace-nowrap"
            >
              {snapshot.profile ? 'Edit Profile' : 'Complete Profile'}
            </button>
          </div>
        </div>

        <div className="lg:col-span-5 bg-cream min-h-[200px] lg:min-h-0 flex items-center justify-center overflow-hidden border-t lg:border-t-0 lg:border-l border-line">
          <SafeImage
            src={PORTAL_HERO_ILLUSTRATION}
            alt="Subtle 3D illustration of a carved sandstone archway, burgundy travel map, and antique brass compass"
            fallbackTitle="India Visit"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      {!emailVerified && (
        <section className="rounded-xl bg-cream-warm border border-gold/50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-ink">
            <span className="font-semibold text-burgundy">Email verification pending.</span>{' '}
            Verify your address to edit your profile, save trips, or send support messages.
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-burgundy/30 text-burgundy text-xs font-medium hover:bg-cream transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Account Settings
          </button>
        </section>
      )}

      {/* Clean Single-Level Summary Strip (no fake telemetry or scores) */}
      <section aria-label="Portal summary" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('trips')}
          className="text-left p-5 rounded-xl bg-cream-light border border-line hover:bg-cream-warm/60 transition-colors cursor-pointer min-h-[104px]"
        >
          <span className="flex items-center justify-between text-xs text-ink-muted">
            <span>Trips</span>
            <Compass className="w-4 h-4 text-terracotta" aria-hidden="true" />
          </span>
          <p className="mt-3 font-editorial text-3xl font-medium text-burgundy tabular-nums">
            {snapshot.trips.length}
          </p>
          <p className="mt-1 text-xs text-ink-muted tabular-nums">
            {activeTrips.length} active
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('bookings')}
          className="text-left p-5 rounded-xl bg-cream-light border border-line hover:bg-cream-warm/60 transition-colors cursor-pointer min-h-[104px]"
        >
          <span className="flex items-center justify-between text-xs text-ink-muted">
            <span>Booking Requests</span>
            <Calendar className="w-4 h-4 text-terracotta" aria-hidden="true" />
          </span>
          <p className="mt-3 font-editorial text-3xl font-medium text-burgundy tabular-nums">
            {snapshot.bookings.length}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {snapshot.bookings.length === 0 ? 'None submitted' : 'View statuses'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('saved')}
          className="text-left p-5 rounded-xl bg-cream-light border border-line hover:bg-cream-warm/60 transition-colors cursor-pointer min-h-[104px]"
        >
          <span className="flex items-center justify-between text-xs text-ink-muted">
            <span>Saved Items</span>
            <Heart className="w-4 h-4 text-terracotta" aria-hidden="true" />
          </span>
          <p className="mt-3 font-editorial text-3xl font-medium text-burgundy tabular-nums">
            {savedDestIds.length + savedExpIds.length}
          </p>
          <p className="mt-1 text-xs text-ink-muted tabular-nums">
            {savedDestIds.length} places · {savedExpIds.length} chapters
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(unreadNotifications > 0 ? 'notifications' : 'support')}
          className="text-left p-5 rounded-xl bg-cream-light border border-line hover:bg-cream-warm/60 transition-colors cursor-pointer min-h-[104px]"
        >
          <span className="flex items-center justify-between text-xs text-ink-muted">
            <span>Messages & Alerts</span>
            {unreadNotifications > 0 ? (
              <Inbox className="w-4 h-4 text-terracotta" aria-hidden="true" />
            ) : (
              <MessageSquare className="w-4 h-4 text-terracotta" aria-hidden="true" />
            )}
          </span>
          <p className="mt-3 font-editorial text-3xl font-medium text-burgundy tabular-nums">
            {unreadNotifications + openTickets}
          </p>
          <p className="mt-1 text-xs text-ink-muted tabular-nums">
            {openTickets} open tickets · {unreadNotifications} unread
          </p>
        </button>
      </section>

      {/* Two-Column Body: Next Journey + Saved Places */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-2xl bg-cream-light border border-line p-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-line">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              Current Journey
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('trips')}
              className="inline-flex items-center gap-1 text-xs font-medium text-burgundy hover:text-terracotta transition-colors cursor-pointer min-h-[36px] whitespace-nowrap"
            >
              View all trips
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {nextTrip ? (
            <div className="mt-5 space-y-4">
              <div>
                <p className="text-xs text-ink-muted capitalize tabular-nums">
                  {nextTrip.status.replace('_', ' ')} · {nextTrip.startDate} to {nextTrip.endDate} ·{' '}
                  {nextTrip.travellerCount}{' '}
                  {nextTrip.travellerCount === 1 ? 'traveller' : 'travellers'}
                </p>
                <h3 className="mt-1.5 font-editorial text-2xl text-ink font-medium">
                  {nextTrip.title}
                </h3>
                {nextTrip.notes && (
                  <p className="mt-2 text-sm text-ink-muted leading-relaxed">{nextTrip.notes}</p>
                )}
              </div>
              <div className="pt-4 border-t border-line flex flex-wrap gap-3 text-xs text-ink-muted capitalize">
                <span>Pace: {nextTrip.pace}</span>
                <span aria-hidden="true">·</span>
                <span>Tier: {nextTrip.budgetTier.replace('_', ' ')}</span>
              </div>
            </div>
          ) : (
            <div className="mt-6 flex flex-col sm:flex-row items-center gap-6">
              <div className="w-32 h-32 rounded-xl overflow-hidden bg-cream shrink-0 border border-line/70">
                <SafeImage
                  src={PORTAL_FOLIO_ILLUSTRATION}
                  alt="Subtle 3D illustration of a burgundy leather travel folio and brass luggage tag"
                  fallbackTitle="Travel Folio"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="text-center sm:text-left">
                <h3 className="font-editorial text-xl font-medium text-burgundy">
                  No trips planned yet
                </h3>
                <p className="mt-1.5 text-sm text-ink-muted leading-relaxed max-w-[42ch]">
                  Draft your travel window, pace, and group size here. Your itinerary and
                  booking requests attach directly to your trip.
                </p>
                <button
                  type="button"
                  onClick={onCreateTrip}
                  className="mt-4 min-h-[44px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep transition-colors cursor-pointer"
                >
                  Create Draft Trip
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 rounded-2xl bg-cream-light border border-line p-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-line">
            <h2 className="font-editorial text-2xl font-medium text-burgundy">
              Saved Regions
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('saved')}
              className="inline-flex items-center gap-1 text-xs font-medium text-burgundy hover:text-terracotta transition-colors cursor-pointer min-h-[36px] whitespace-nowrap"
            >
              Manage
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {savedDestinations.length > 0 ? (
            <ul className="mt-4 divide-y divide-line">
              {savedDestinations.slice(0, 3).map((dest) => (
                <li key={dest.id} className="py-3 first:pt-1 last:pb-1 flex items-center gap-3">
                  <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0 bg-cream-warm">
                    <SafeImage
                      src={dest.imageUrl}
                      alt={dest.imageAlt}
                      fallbackTitle={dest.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink truncate">{dest.name}</p>
                    <p className="text-xs text-ink-muted">
                      {dest.state} · Best {dest.seasonWindow}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-5 text-sm text-ink-muted leading-relaxed">
              Bookmark destinations and cultural chapters from India Visit to keep them
              handy while shaping your route.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
