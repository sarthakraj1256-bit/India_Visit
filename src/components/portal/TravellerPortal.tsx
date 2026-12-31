import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Bell,
  Bookmark,
  Calendar,
  Compass,
  LayoutDashboard,
  MessageSquare,
  Settings,
  User,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { AuthModal } from '@/src/components/auth/AuthModal';
import { SafeImage } from '@/src/components/ui/SafeImage';
import {
  cancelPortalBooking,
  createPortalItinerary,
  createPortalTicket,
  createPortalTrip,
  loadPortalSnapshot,
  markPortalNotificationRead,
  replyPortalTicket,
  saveTravellerProfile,
  toggleSavedPortalItem,
  transitionPortalTripStatus,
} from '@/src/lib/portalApi';
import { OverviewSection } from '@/src/components/portal/OverviewSection';
import { ProfileSection } from '@/src/components/portal/ProfileSection';
import { SavedSection } from '@/src/components/portal/SavedSection';
import { TripsAndItinerariesSection } from '@/src/components/portal/TripsAndItinerariesSection';
import { BookingsSection } from '@/src/components/portal/BookingsSection';
import { SupportSection } from '@/src/components/portal/SupportSection';
import { NotificationsSection } from '@/src/components/portal/NotificationsSection';
import { AccountSettingsSection } from '@/src/components/portal/AccountSettingsSection';
import type {
  CreateItineraryPayload,
  CreateTicketPayload,
  CreateTripPayload,
  PortalSectionId,
  PortalSnapshot,
  UpsertProfilePayload,
} from '@/src/components/portal/types';

interface TravellerPortalProps {
  onExitPortal: () => void;
  onOpenPlanner?: () => void;
  onProfileChange?: (savedDestIds: string[], savedExpIds: string[]) => void;
}

const PORTAL_HERO_ILLUSTRATION = '/src/assets/images/portal_hero_compass_1798671854129.jpg';

const SIDEBAR_ITEMS: Array<{
  id: PortalSectionId;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'profile', label: 'Profile & Preferences', icon: User },
  { id: 'saved', label: 'Saved Items', icon: Bookmark },
  { id: 'trips', label: 'Trips & Itineraries', icon: Compass },
  { id: 'bookings', label: 'Booking Requests', icon: Calendar },
  { id: 'support', label: 'Support Tickets', icon: MessageSquare },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Account Settings', icon: Settings },
];

const MOBILE_BOTTOM_TABS: Array<{
  id: PortalSectionId;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Home', icon: LayoutDashboard },
  { id: 'trips', label: 'Trips', icon: Compass },
  { id: 'saved', label: 'Saved', icon: Bookmark },
  { id: 'support', label: 'Support', icon: MessageSquare },
  { id: 'profile', label: 'Profile', icon: User },
];

const EMPTY_SNAPSHOT: PortalSnapshot = {
  mode: 'firestore_client',
  account: null,
  profile: null,
  trips: [],
  itineraries: [],
  bookings: [],
  tickets: [],
  notifications: [],
};

export function TravellerPortal({
  onExitPortal,
  onOpenPlanner,
  onProfileChange,
}: TravellerPortalProps) {
  const { user, authReady } = useAuth();
  const [section, setSection] = useState<PortalSectionId>('overview');
  const [snapshot, setSnapshot] = useState<PortalSnapshot>(EMPTY_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [openTripCreate, setOpenTripCreate] = useState(false);

  const refreshSnapshot = useCallback(async () => {
    if (!user) {
      setSnapshot(EMPTY_SNAPSHOT);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const next = await loadPortalSnapshot();
      setSnapshot(next);
      onProfileChange?.(
        next.profile?.savedDestinationIds ?? [],
        next.profile?.savedExperienceIds ?? []
      );
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load your portal data right now.'
      );
    } finally {
      setLoading(false);
    }
  }, [user, onProfileChange]);

  useEffect(() => {
    if (!authReady) return;
    void refreshSnapshot();
  }, [authReady, refreshSnapshot]);

  const handleSaveProfile = async (payload: UpsertProfilePayload) => {
    const result = await saveTravellerProfile(payload, snapshot.profile);
    setSnapshot((prev) => ({
      ...prev,
      account: result.account ?? prev.account,
      profile: result.profile,
    }));
    onProfileChange?.(
      result.profile.savedDestinationIds ?? [],
      result.profile.savedExperienceIds ?? []
    );
  };

  const handleToggleSaved = async (kind: 'destination' | 'experience', id: string) => {
    const list =
      kind === 'destination'
        ? (snapshot.profile?.savedDestinationIds ?? [])
        : (snapshot.profile?.savedExperienceIds ?? []);
    const action = list.includes(id) ? 'remove' : 'add';
    const updated = await toggleSavedPortalItem(kind, id, action, snapshot.profile);
    setSnapshot((prev) => ({ ...prev, profile: updated }));
    onProfileChange?.(
      updated.savedDestinationIds ?? [],
      updated.savedExperienceIds ?? []
    );
  };

  const handleCreateTrip = async (payload: CreateTripPayload) => {
    const created = await createPortalTrip(payload);
    setSnapshot((prev) => ({ ...prev, trips: [created, ...prev.trips] }));
    return created;
  };

  const handleTransitionTrip = async (tripId: string, nextStatus: 'planning' | 'cancelled') => {
    const updated = await transitionPortalTripStatus(tripId, nextStatus);
    setSnapshot((prev) => ({
      ...prev,
      trips: prev.trips.map((t) => (t.id === updated.id ? updated : t)),
    }));
  };

  const handleCreateItinerary = async (payload: CreateItineraryPayload) => {
    const created = await createPortalItinerary(payload);
    setSnapshot((prev) => ({ ...prev, itineraries: [created, ...prev.itineraries] }));
  };

  const handleCancelBooking = async (bookingId: string) => {
    const updated = await cancelPortalBooking(bookingId);
    setSnapshot((prev) => ({
      ...prev,
      bookings: prev.bookings.map((b) => (b.id === updated.id ? updated : b)),
    }));
  };

  const handleCreateTicket = async (payload: CreateTicketPayload) => {
    const created = await createPortalTicket(payload);
    setSnapshot((prev) => ({ ...prev, tickets: [created, ...prev.tickets] }));
    return created;
  };

  const handleReplyTicket = async (ticketId: string, body: string) => {
    const updated = await replyPortalTicket(ticketId, body);
    setSnapshot((prev) => ({
      ...prev,
      tickets: prev.tickets.map((t) => (t.id === updated.id ? updated : t)),
    }));
  };

  const handleMarkNotificationRead = async (id: string) => {
    const updated = await markPortalNotificationRead(id);
    setSnapshot((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === updated.id ? updated : n)),
    }));
  };

  const unreadCount = snapshot.notifications.filter((n) => !n.read).length;

  // Unauthenticated gate
  if (authReady && !user) {
    return (
      <div className="min-h-screen bg-cream text-ink flex flex-col">
        <header className="h-14 border-b border-line bg-cream-light px-5 sm:px-8 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onExitPortal}
            className="inline-flex items-center gap-2 text-sm font-medium text-burgundy hover:text-terracotta cursor-pointer min-h-[44px]"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Explore India Visit
          </button>
          <span className="font-editorial text-xl font-semibold text-burgundy whitespace-nowrap">
            India Visit
          </span>
        </header>

        <main className="flex-1 flex items-center justify-center p-5 sm:p-10">
          <div className="w-full max-w-4xl rounded-2xl bg-cream-light border border-line overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
            <div className="md:col-span-6 p-7 sm:p-10 flex flex-col justify-center gap-5">
              <p className="text-xs font-medium text-terracotta tracking-wide">
                Private Traveller Portal
              </p>
              <h1 className="font-editorial text-3xl sm:text-4xl font-medium text-burgundy leading-tight">
                Sign in to access your journeys.
              </h1>
              <p className="text-sm text-ink-muted leading-relaxed">
                Your traveller profile, passport country preferences, saved destinations,
                itineraries, booking requests, and support threads remain strictly private
                to your verified account.
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="min-h-[48px] px-6 py-3 rounded-lg bg-burgundy text-cream text-sm font-medium hover:bg-burgundy-deep transition-colors cursor-pointer"
                >
                  Sign In / Register
                </button>
                <button
                  type="button"
                  onClick={onExitPortal}
                  className="min-h-[48px] px-5 py-3 rounded-lg border border-line text-ink text-sm font-medium hover:bg-cream-warm transition-colors cursor-pointer"
                >
                  Back to Guide
                </button>
              </div>
            </div>
            <div className="md:col-span-6 bg-cream min-h-[220px] border-t md:border-t-0 md:border-l border-line">
              <SafeImage
                src={PORTAL_HERO_ILLUSTRATION}
                alt="Subtle 3D architectural illustration of a sandstone archway, burgundy map, and brass compass"
                fallbackTitle="India Visit Portal"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </main>

        <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-cream text-ink flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[260px] lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-cream-light border-r border-line flex-col justify-between p-5">
        <div className="space-y-6">
          <div className="px-2">
            <button
              type="button"
              onClick={onExitPortal}
              className="font-editorial text-2xl font-semibold text-burgundy tracking-tight cursor-pointer"
            >
              India Visit
            </button>
            <p className="text-xs text-ink-muted mt-0.5">Traveller Portal</p>
          </div>

          <nav aria-label="Portal sections" className="space-y-1">
            {SIDEBAR_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setSection(item.id)}
                  className={`w-full min-h-[42px] flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-burgundy text-cream'
                      : 'text-ink-muted hover:text-burgundy hover:bg-cream-warm'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'notifications' && unreadCount > 0 && (
                    <span className="text-xs tabular-nums shrink-0">{unreadCount}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-line space-y-2">
          <button
            type="button"
            onClick={onExitPortal}
            className="w-full min-h-[42px] flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-ink-muted hover:text-burgundy hover:bg-cream-warm transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Return to Explore
          </button>
        </div>
      </aside>

      {/* Mobile Compact Top Bar (52px — keeps aggregate sticky height <= 15% with 56px bottom nav) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] bg-cream-light/95 backdrop-blur-md border-b border-line px-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExitPortal}
          aria-label="Back to India Visit"
          className="min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-lg text-burgundy cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" aria-hidden="true" />
        </button>
        <span className="font-editorial text-xl font-semibold text-burgundy truncate">
          {SIDEBAR_ITEMS.find((i) => i.id === section)?.label ?? 'Traveller Portal'}
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setSection('notifications')}
            aria-label="Open notifications"
            className="relative min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-ink cursor-pointer"
          >
            <Bell className="w-5 h-5" aria-hidden="true" />
            {unreadCount > 0 && (
              <span className="absolute top-2 right-2 text-[10px] font-bold text-terracotta tabular-nums">
                {unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSection('settings')}
            aria-label="Open account settings"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-ink cursor-pointer"
          >
            <Settings className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 min-w-0 px-4 sm:px-8 lg:px-10 py-6 sm:py-8 pb-24 lg:pb-12 max-w-[1160px] w-full mx-auto">
        {loadError && (
          <div
            role="alert"
            className="mb-6 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900 flex items-center justify-between gap-4"
          >
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void refreshSnapshot()}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {/* Quick secondary pill bar on mobile for Bookings */}
        <div className="lg:hidden mb-5 flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            aria-current={section === 'bookings' ? 'page' : undefined}
            onClick={() => setSection('bookings')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border cursor-pointer ${
              section === 'bookings'
                ? 'bg-burgundy text-cream border-burgundy'
                : 'bg-cream-light text-ink-muted border-line'
            }`}
          >
            Booking Requests
          </button>
          <button
            type="button"
            aria-current={section === 'notifications' ? 'page' : undefined}
            onClick={() => setSection('notifications')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border cursor-pointer ${
              section === 'notifications'
                ? 'bg-burgundy text-cream border-burgundy'
                : 'bg-cream-light text-ink-muted border-line'
            }`}
          >
            Notifications ({unreadCount})
          </button>
          <button
            type="button"
            aria-current={section === 'settings' ? 'page' : undefined}
            onClick={() => setSection('settings')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border cursor-pointer ${
              section === 'settings'
                ? 'bg-burgundy text-cream border-burgundy'
                : 'bg-cream-light text-ink-muted border-line'
            }`}
          >
            Settings
          </button>
        </div>

        {loading ? (
          <div className="space-y-5" aria-busy="true" aria-label="Loading traveller portal">
            <div className="h-48 rounded-2xl bg-cream-warm/80 animate-pulse" />
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="h-24 rounded-xl bg-cream-warm/80 animate-pulse" />
              ))}
            </div>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            >
              {section === 'overview' && (
                <OverviewSection
                  displayName={snapshot.account?.displayName ?? user?.displayName ?? 'Traveller'}
                  emailVerified={Boolean(user?.emailVerified)}
                  snapshot={snapshot}
                  onNavigate={setSection}
                  onOpenPlanner={onOpenPlanner}
                  onCreateTrip={() => {
                    setOpenTripCreate(true);
                    setSection('trips');
                  }}
                />
              )}
              {section === 'profile' && (
                <ProfileSection
                  account={snapshot.account}
                  profile={snapshot.profile}
                  fallbackDisplayName={user?.displayName ?? 'Traveller'}
                  emailVerified={Boolean(user?.emailVerified)}
                  onSave={handleSaveProfile}
                />
              )}
              {section === 'saved' && (
                <SavedSection
                  profile={snapshot.profile}
                  onToggleSaved={handleToggleSaved}
                  onGoToProfile={() => setSection('profile')}
                  onPlanTrip={() => {
                    setOpenTripCreate(true);
                    setSection('trips');
                  }}
                />
              )}
              {section === 'trips' && (
                <TripsAndItinerariesSection
                  trips={snapshot.trips}
                  itineraries={snapshot.itineraries}
                  defaultTravellerCount={snapshot.profile?.defaultTravellerCount}
                  defaultStartDate={snapshot.profile?.plannedTravelStart}
                  defaultEndDate={snapshot.profile?.plannedTravelEnd}
                  defaultPace={snapshot.profile?.travelPreferences?.pace}
                  defaultBudgetTier={snapshot.profile?.travelPreferences?.budgetTier}
                  emailVerified={Boolean(user?.emailVerified)}
                  openCreateInitially={openTripCreate}
                  onConsumeOpenCreate={() => setOpenTripCreate(false)}
                  onCreateTrip={handleCreateTrip}
                  onTransitionTrip={handleTransitionTrip}
                  onCreateItinerary={handleCreateItinerary}
                  onOpenPlanner={onOpenPlanner}
                />
              )}
              {section === 'bookings' && (
                <BookingsSection
                  bookings={snapshot.bookings}
                  trips={snapshot.trips}
                  emailVerified={Boolean(user?.emailVerified)}
                  onCancelBooking={handleCancelBooking}
                  onNavigateSupport={() => setSection('support')}
                />
              )}
              {section === 'support' && (
                <SupportSection
                  tickets={snapshot.tickets}
                  currentUid={user?.uid ?? ''}
                  emailVerified={Boolean(user?.emailVerified)}
                  onCreateTicket={handleCreateTicket}
                  onReplyTicket={handleReplyTicket}
                />
              )}
              {section === 'notifications' && (
                <NotificationsSection
                  notifications={snapshot.notifications}
                  onMarkRead={handleMarkNotificationRead}
                />
              )}
              {section === 'settings' && (
                <AccountSettingsSection
                  mode={snapshot.mode}
                  consentAcceptedAt={snapshot.profile?.consentAcceptedAt}
                  onSignedOut={onExitPortal}
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </main>

      {/* Mobile / Android Bottom Thumb-Zone Navigation Bar (56px) */}
      <nav
        aria-label="Portal mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-[56px] bg-cream-light/95 backdrop-blur-md border-t border-line grid grid-cols-5"
      >
        {MOBILE_BOTTOM_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setSection(tab.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer transition-colors ${
                active ? 'text-burgundy font-semibold' : 'text-ink-muted'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
              <span className="text-[10px] leading-tight whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
