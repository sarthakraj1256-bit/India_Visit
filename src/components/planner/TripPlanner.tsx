import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { APIProvider, useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Calendar,
  Compass,
  Download,
  ExternalLink,
  FolderOpen,
  Info,
  Loader2,
  Map as MapIcon,
  MapPin,
  Navigation,
  Plus,
  Save,
  Search,
  Share2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { AuthModal } from '@/src/components/auth/AuthModal';
import { TripPlannerMap } from '@/src/components/planner/TripPlannerMap';
import { ShareItineraryModal } from '@/src/components/planner/ShareItineraryModal';
import {
  createClientId,
  DESTINATION_CATEGORIES,
  EDITORIAL_CITIES,
  EDITORIAL_DIRECTORY_SOURCE,
  EDITORIAL_DIRECTORY_UPDATED_AT,
  formatDistance,
  formatDuration,
  generateDateRange,
  isValidRealCalendarDate,
  NEARBY_FILTER_OPTIONS,
} from '@/src/data/tripPlannerCatalog';
import {
  resolveCityViaPlaces,
  searchNearbyPlacesViaSdk,
  useAutocompleteSuggestions,
} from '@/src/hooks/useGooglePlaces';
import { exportItineraryToPdf } from '@/src/lib/pdfExport';
import { deleteTripPlan, listMyTripPlans, saveTripPlan } from '@/src/lib/tripPlannerApi';
import type {
  ComputedRouteSummary,
  DestinationCategoryId,
  EditorialCityOption,
  NearbyPlaceResult,
  PlannerCityRef,
  PlannerDay,
  PlannerStop,
  PlannerStopType,
  PlannerTravelMode,
  PlannerTraveller,
  TripPlanRecord,
} from '@/src/types/tripPlanner';

interface TripPlannerProps {
  onExit: () => void;
  onOpenPortal: () => void;
}

type PlannerTab = 'details' | 'destinations' | 'itinerary';

const STOP_TYPE_LABELS: Record<PlannerStopType, string> = {
  attraction: 'Attraction',
  hotel: 'Hotel / Stay',
  experience: 'Experience',
  dining: 'Dining',
  transfer: 'Transfer',
  free_time: 'Free Time',
};

const SOURCE_ATTRIBUTION = `${EDITORIAL_DIRECTORY_SOURCE} & Google Maps Platform`;

function defaultFutureDates(): { startDate: string; endDate: string } {
  const start = new Date(Date.now() + 30 * 86_400_000);
  const end = new Date(Date.now() + 34 * 86_400_000);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

function buildInitialDays(startDate: string, endDate: string): PlannerDay[] {
  const dates = generateDateRange(startDate, endDate);
  if (dates.length === 0) {
    return [{ dayNumber: 1, title: 'Arrival & Orientation', stops: [] }];
  }
  return dates.map((date, idx) => ({
    dayNumber: idx + 1,
    date,
    title: idx === 0 ? 'Arrival & Orientation' : idx === dates.length - 1 ? 'Departure Day' : `Explore Day ${idx + 1}`,
    stops: [],
  }));
}

function syncDaysWithDates(existing: PlannerDay[], startDate: string, endDate: string): PlannerDay[] {
  const dates = generateDateRange(startDate, endDate);
  if (dates.length === 0) return existing;
  return dates.map((date, idx) => {
    const prev = existing[idx];
    if (prev) {
      return { ...prev, dayNumber: idx + 1, date };
    }
    return {
      dayNumber: idx + 1,
      date,
      title: idx === dates.length - 1 ? 'Departure Day' : `Explore Day ${idx + 1}`,
      stops: [],
    };
  });
}

function TripPlannerInner({ onExit, onOpenPortal }: TripPlannerProps) {
  const { user } = useAuth();
  const placesLib = useMapsLibrary('places');
  const apiKeyPresent = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

  const initialDates = useState(defaultFutureDates)[0];

  // Saved plan metadata
  const [planId, setPlanId] = useState<string | undefined>(undefined);
  const [activeShareId, setActiveShareId] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string>(() => new Date().toISOString());

  // Editable trip state
  const [title, setTitle] = useState('India Cultural Journey');
  const [startDate, setStartDate] = useState(initialDates.startDate);
  const [endDate, setEndDate] = useState(initialDates.endDate);
  const [pace, setPace] = useState<'relaxed' | 'balanced' | 'active'>('balanced');
  const [travelMode, setTravelMode] = useState<PlannerTravelMode>('DRIVING');
  const [travellerCount, setTravellerCount] = useState(2);
  const [travellers, setTravellers] = useState<PlannerTraveller[]>([
    { id: 'trv_1', label: 'Traveller 1', group: 'adult' },
    { id: 'trv_2', label: 'Traveller 2', group: 'adult' },
  ]);
  const [interests, setInterests] = useState<DestinationCategoryId[]>(['heritage', 'food']);
  const [cities, setCities] = useState<PlannerCityRef[]>([]);
  const [days, setDays] = useState<PlannerDay[]>(() =>
    buildInitialDays(initialDates.startDate, initialDates.endDate)
  );
  const [notes, setNotes] = useState('');

  // UI state
  const [activeTab, setActiveTab] = useState<PlannerTab>('details');
  const [mobileView, setMobileView] = useState<'plan' | 'map'>('plan');
  const [selectedDayNum, setSelectedDayNum] = useState(1);
  const [routeScope, setRouteScope] = useState<'cities' | 'day'>('cities');
  const [routeSummary, setRouteSummary] = useState<ComputedRouteSummary | null>(null);

  // Saved plans drawer
  const [savedPlansOpen, setSavedPlansOpen] = useState(false);
  const [savedPlans, setSavedPlans] = useState<TripPlanRecord[]>([]);
  const [loadingPlans, setLoadingPlans] = useState(false);

  // Destination discovery state
  const [citySearchInput, setCitySearchInput] = useState('');
  const [editorialCategoryFilter, setEditorialCategoryFilter] = useState<
    DestinationCategoryId | 'all'
  >('all');
  const [resolvingCityId, setResolvingCityId] = useState<string | null>(null);

  // Nearby places discovery state
  const [nearbyFilterId, setNearbyFilterId] = useState(NEARBY_FILTER_OPTIONS[0].id);
  const [nearbyCityId, setNearbyCityId] = useState<string>('');
  const [nearbyResults, setNearbyResults] = useState<NearbyPlaceResult[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [nearbyFetchedAt, setNearbyFetchedAt] = useState<string | null>(null);

  // Manual custom stop form
  const [customStopTitle, setCustomStopTitle] = useState('');
  const [customStopType, setCustomStopType] = useState<PlannerStopType>('attraction');
  const [customStopTime, setCustomStopTime] = useState('');
  const [customStopMinutes, setCustomStopMinutes] = useState('');
  const [customStopNotes, setCustomStopNotes] = useState('');

  // Feedback & modals
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  const {
    suggestions: citySuggestions,
    isLoading: suggestionsLoading,
    error: suggestionsError,
    retry: retrySuggestions,
    resetSession: resetCitySession,
  } = useAutocompleteSuggestions(citySearchInput, 'IN');

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  }, []);

  // Keep nearbyCityId pointed at a valid resolved city
  useEffect(() => {
    const resolved = cities.filter((c) => Boolean(c.location));
    if (resolved.length === 0) {
      setNearbyCityId('');
      return;
    }
    if (!resolved.some((c) => c.id === nearbyCityId)) {
      setNearbyCityId(resolved[0].id);
    }
  }, [cities, nearbyCityId]);

  const activeDay = days.find((d) => d.dayNumber === selectedDayNum) ?? days[0];

  // Auto-sync days when valid date range changes
  const handleDateChange = (kind: 'start' | 'end', nextVal: string) => {
    const nextStart = kind === 'start' ? nextVal : startDate;
    const nextEnd = kind === 'end' ? nextVal : endDate;
    if (kind === 'start') setStartDate(nextVal);
    if (kind === 'end') setEndDate(nextVal);

    if (
      isValidRealCalendarDate(nextStart) &&
      isValidRealCalendarDate(nextEnd) &&
      nextEnd >= nextStart
    ) {
      const synced = syncDaysWithDates(days, nextStart, nextEnd);
      setDays(synced);
      if (selectedDayNum > synced.length) {
        setSelectedDayNum(synced.length);
      }
    }
  };

  const handleTravellerCountChange = (nextCount: number) => {
    const clamped = Math.min(20, Math.max(1, Math.round(nextCount) || 1));
    setTravellerCount(clamped);
    setTravellers((prev) => {
      if (clamped <= prev.length) return prev.slice(0, clamped);
      const next = [...prev];
      while (next.length < clamped) {
        next.push({
          id: createClientId('trv'),
          label: `Traveller ${next.length + 1}`,
          group: 'adult',
        });
      }
      return next;
    });
  };

  const toggleInterest = (id: DestinationCategoryId) => {
    setInterests((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const loadSavedPlans = useCallback(async () => {
    if (!user) return;
    setLoadingPlans(true);
    try {
      const list = await listMyTripPlans();
      setSavedPlans(list);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to load saved plans.');
    } finally {
      setLoadingPlans(false);
    }
  }, [user, showToast]);

  const handleOpenSavedPlans = () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setSavedPlansOpen(true);
    void loadSavedPlans();
  };

  const handleLoadPlan = (plan: TripPlanRecord) => {
    setPlanId(plan.id);
    setActiveShareId(plan.activeShareId ?? null);
    setTitle(plan.title);
    setStartDate(plan.startDate);
    setEndDate(plan.endDate);
    setPace(plan.pace);
    setTravelMode(plan.travelMode);
    setTravellerCount(plan.travellerCount);
    setTravellers(
      plan.travellers.length > 0
        ? plan.travellers
        : Array.from({ length: plan.travellerCount }, (_, idx) => ({
            id: `trv_${idx + 1}`,
            label: `Traveller ${idx + 1}`,
            group: 'adult' as const,
          }))
    );
    setInterests(plan.interests);
    setCities(plan.cities);
    setDays(
      plan.days.length > 0 ? plan.days : buildInitialDays(plan.startDate, plan.endDate)
    );
    setNotes(plan.notes ?? '');
    setRouteSummary(plan.lastRouteSummary ?? null);
    setLastUpdatedAt(plan.updatedAt);
    setSelectedDayNum(plan.days[0]?.dayNumber ?? 1);
    setNearbyResults([]);
    setSavedPlansOpen(false);
    showToast('success', `Loaded "${plan.title}".`);
  };

  const handleNewTrip = () => {
    const freshDates = defaultFutureDates();
    setPlanId(undefined);
    setActiveShareId(null);
    setTitle('New India Journey');
    setStartDate(freshDates.startDate);
    setEndDate(freshDates.endDate);
    setPace('balanced');
    setTravelMode('DRIVING');
    setTravellerCount(2);
    setTravellers([
      { id: createClientId('trv'), label: 'Traveller 1', group: 'adult' },
      { id: createClientId('trv'), label: 'Traveller 2', group: 'adult' },
    ]);
    setInterests(['heritage']);
    setCities([]);
    setDays(buildInitialDays(freshDates.startDate, freshDates.endDate));
    setNotes('');
    setRouteSummary(null);
    setNearbyResults([]);
    setSelectedDayNum(1);
    setSavedPlansOpen(false);
    showToast('success', 'Started a fresh trip draft.');
  };

  const handleDeleteSavedPlan = async (targetId: string) => {
    try {
      await deleteTripPlan(targetId);
      setSavedPlans((prev) => prev.filter((p) => p.id !== targetId));
      if (planId === targetId) {
        setPlanId(undefined);
        setActiveShareId(null);
      }
      showToast('success', 'Trip plan deleted.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to delete trip plan.');
    }
  };

  const persistCurrentPlan = async (): Promise<TripPlanRecord | null> => {
    if (!user) {
      setAuthModalOpen(true);
      return null;
    }
    if (!user.emailVerified) {
      showToast('error', 'Please verify your email address before saving trip plans.');
      return null;
    }
    if (!isValidRealCalendarDate(startDate) || !isValidRealCalendarDate(endDate) || endDate < startDate) {
      showToast('error', 'Please select a valid arrival and departure date range.');
      return null;
    }
    setSaving(true);
    try {
      const saved = await saveTripPlan({
        id: planId,
        title,
        startDate,
        endDate,
        travellerCount,
        travellers,
        interests,
        cities,
        days,
        pace,
        travelMode,
        notes: notes.trim() || undefined,
        lastRouteSummary: routeSummary,
        activeShareId,
        sourceAttribution: SOURCE_ATTRIBUTION,
      });
      setPlanId(saved.id);
      setActiveShareId(saved.activeShareId ?? null);
      setLastUpdatedAt(saved.updatedAt);
      showToast('success', 'Trip plan saved to your private account.');
      return saved;
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to save trip plan.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleAddAutocompleteSuggestion = async (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    const prediction = suggestion.placePrediction;
    if (!prediction) return;
    setResolvingCityId(prediction.placeId);
    try {
      const place = prediction.toPlace();
      await place.fetchFields({
        fields: ['id', 'displayName', 'formattedAddress', 'location', 'googleMapsURI'],
      });
      const displayName = place.displayName ?? prediction.text.text;
      if (cities.some((c) => c.placeId === place.id || c.name.toLowerCase() === displayName.toLowerCase())) {
        showToast('error', `${displayName} is already in your destinations.`);
        return;
      }
      const nextCity: PlannerCityRef = {
        id: createClientId('city'),
        name: displayName,
        placeId: place.id,
        formattedAddress: place.formattedAddress ?? undefined,
        location: place.location
          ? { lat: place.location.lat(), lng: place.location.lng() }
          : undefined,
        googleMapsURI: place.googleMapsURI ?? undefined,
        source: 'google_maps',
        resolvedAt: new Date().toISOString(),
      };
      setCities((prev) => [...prev, nextCity]);
      setCitySearchInput('');
      resetCitySession();
      showToast('success', `Added ${displayName}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to load place details.');
    } finally {
      setResolvingCityId(null);
    }
  };

  const handleToggleEditorialCity = async (city: EditorialCityOption) => {
    const existing = cities.find(
      (c) => c.id === city.id || c.name.toLowerCase() === city.name.toLowerCase()
    );
    if (existing) {
      setCities((prev) => prev.filter((c) => c.id !== existing.id));
      return;
    }

    const baseCity: PlannerCityRef = {
      id: city.id,
      name: city.name,
      state: city.state,
      source: 'editorial',
    };
    setCities((prev) => [...prev, baseCity]);

    if (!placesLib) return;
    setResolvingCityId(city.id);
    try {
      const resolved = await resolveCityViaPlaces(placesLib, city.name, city.state);
      if (resolved) {
        setCities((prev) =>
          prev.map((c) =>
            c.id === city.id
              ? {
                  ...c,
                  placeId: resolved.placeId,
                  formattedAddress: resolved.formattedAddress,
                  location: resolved.location,
                  googleMapsURI: resolved.googleMapsURI,
                  source: 'google_maps',
                  resolvedAt: resolved.resolvedAt,
                }
              : c
          )
        );
      }
    } catch {
      showToast(
        'error',
        `Added ${city.name}, but live map coordinates could not be loaded right now.`
      );
    } finally {
      setResolvingCityId(null);
    }
  };

  const moveCity = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= cities.length) return;
    setCities((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const handleAddStopToDay = (stop: PlannerStop) => {
    setDays((prev) =>
      prev.map((day) =>
        day.dayNumber === activeDay.dayNumber
          ? { ...day, stops: [...day.stops, stop] }
          : day
      )
    );
    setRouteScope('day');
    setLastUpdatedAt(new Date().toISOString());
    showToast('success', `Added "${stop.title}" to Day ${activeDay.dayNumber}.`);
  };

  const handleAddNearbyToDay = (place: NearbyPlaceResult) => {
    handleAddStopToDay({
      id: createClientId('stp'),
      title: place.displayName,
      type: place.categoryType,
      placeId: place.placeId,
      formattedAddress: place.formattedAddress,
      location: place.location,
      googleMapsURI: place.googleMapsURI,
      sourceAttribution: 'Google Maps Platform (Places API)',
      lastUpdatedAt: place.fetchedAt,
    });
  };

  const handleAddCustomStop = (e: FormEvent) => {
    e.preventDefault();
    if (customStopTitle.trim().length < 2) return;
    const mins = customStopMinutes ? Number(customStopMinutes) : undefined;
    handleAddStopToDay({
      id: createClientId('stp'),
      title: customStopTitle.trim(),
      type: customStopType,
      timeSlot: customStopTime.trim() || undefined,
      durationMinutes: mins && Number.isFinite(mins) && mins > 0 ? Math.min(mins, 1440) : undefined,
      notes: customStopNotes.trim() || undefined,
      sourceAttribution: 'Added by traveller',
      lastUpdatedAt: new Date().toISOString(),
    });
    setCustomStopTitle('');
    setCustomStopTime('');
    setCustomStopMinutes('');
    setCustomStopNotes('');
  };

  const moveStop = (stopIndex: number, direction: -1 | 1) => {
    setDays((prev) =>
      prev.map((day) => {
        if (day.dayNumber !== activeDay.dayNumber) return day;
        const target = stopIndex + direction;
        if (target < 0 || target >= day.stops.length) return day;
        const nextStops = [...day.stops];
        const [item] = nextStops.splice(stopIndex, 1);
        nextStops.splice(target, 0, item);
        return { ...day, stops: nextStops };
      })
    );
  };

  const removeStop = (stopId: string) => {
    setDays((prev) =>
      prev.map((day) =>
        day.dayNumber === activeDay.dayNumber
          ? { ...day, stops: day.stops.filter((s) => s.id !== stopId) }
          : day
      )
    );
  };

  const handleSearchNearby = async () => {
    setNearbyError(null);
    if (!placesLib) {
      setNearbyError('Google Maps Places library is still loading. Please try again shortly.');
      return;
    }
    const targetCity = cities.find((c) => c.id === nearbyCityId && c.location);
    if (!targetCity || !targetCity.location) {
      setNearbyError('Add a destination city first to discover nearby places.');
      return;
    }
    const filter =
      NEARBY_FILTER_OPTIONS.find((f) => f.id === nearbyFilterId) ?? NEARBY_FILTER_OPTIONS[0];
    setNearbyLoading(true);
    try {
      const results = await searchNearbyPlacesViaSdk(placesLib, {
        center: targetCity.location,
        radiusMeters: 12000,
        includedPrimaryTypes: filter.includedPrimaryTypes,
        fallbackQuery: filter.queryTerm,
        cityName: targetCity.name,
        stopType: filter.stopType,
      });
      setNearbyResults(results);
      setNearbyFetchedAt(new Date().toISOString());
      if (results.length === 0) {
        setNearbyError(`No ${filter.label.toLowerCase()} returned near ${targetCity.name}.`);
      }
    } catch {
      setNearbyError(
        'Unable to search nearby places from Google Maps Platform right now.'
      );
      setNearbyResults([]);
    } finally {
      setNearbyLoading(false);
    }
  };

  const handleExportPdf = () => {
    exportItineraryToPdf({
      title,
      startDate,
      endDate,
      travellerCount,
      pace,
      interests,
      cities,
      days,
      notes: notes.trim() || undefined,
      routeSummary,
      sourceAttribution: SOURCE_ATTRIBUTION,
      updatedAt: lastUpdatedAt,
    });
    showToast('success', 'PDF itinerary downloaded.');
  };

  const filteredEditorialCities =
    editorialCategoryFilter === 'all'
      ? EDITORIAL_CITIES
      : EDITORIAL_CITIES.filter((c) => c.categories.includes(editorialCategoryFilter));

  const currentPlanSnapshot: TripPlanRecord | null = planId
    ? {
        id: planId,
        ownerId: user?.uid ?? '',
        title,
        startDate,
        endDate,
        travellerCount,
        travellers,
        interests,
        cities,
        days,
        pace,
        travelMode,
        notes: notes.trim() || undefined,
        lastRouteSummary: routeSummary,
        activeShareId,
        sourceAttribution: SOURCE_ATTRIBUTION,
        createdAt: lastUpdatedAt,
        updatedAt: lastUpdatedAt,
      }
    : null;

  return (
    <div className="min-h-screen bg-cream text-ink flex flex-col">
      {/* Top Planner Header */}
      <header className="sticky top-0 z-30 h-16 bg-cream-light/95 backdrop-blur-md border-b border-line px-3 sm:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onExit}
            aria-label="Back to India Visit"
            className="min-h-[44px] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-burgundy hover:bg-cream-warm cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden md:inline">Explore</span>
          </button>
          <div className="min-w-0">
            <h1 className="font-editorial text-lg sm:text-xl font-semibold text-burgundy truncate">
              Trip Planner
            </h1>
            <p className="hidden sm:block text-[11px] text-ink-muted truncate">
              {title} · {days.length} {days.length === 1 ? 'day' : 'days'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={handleOpenSavedPlans}
            className="min-h-[40px] px-3 py-2 rounded-lg border border-line bg-white text-xs font-medium text-ink hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5 text-burgundy" aria-hidden="true" />
            <span className="hidden lg:inline">Saved</span>
          </button>

          <button
            type="button"
            onClick={() => void persistCurrentPlan()}
            disabled={saving}
            className="min-h-[40px] px-3 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{planId ? 'Save' : 'Save Plan'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!user) {
                setAuthModalOpen(true);
                return;
              }
              setShareModalOpen(true);
            }}
            aria-label="Share itinerary"
            className="min-h-[40px] px-3 py-2 rounded-lg border border-burgundy/30 text-burgundy text-xs font-medium hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden md:inline">Share</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            aria-label="Export itinerary as PDF"
            className="min-h-[40px] px-3 py-2 rounded-lg border border-line bg-white text-ink text-xs font-medium hover:bg-cream-warm inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-terracotta" aria-hidden="true" />
            <span className="hidden md:inline">PDF</span>
          </button>
        </div>
      </header>

      {/* Inline Toast */}
      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          className={`mx-auto mt-3 px-4 py-2.5 rounded-lg border text-xs font-medium max-w-xl text-center shadow-sm ${
            toast.kind === 'error'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-cream-light border-burgundy/25 text-burgundy'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Mobile View Switcher (Plan vs Live Map) */}
      <div className="lg:hidden px-4 pt-3">
        <div className="grid grid-cols-2 rounded-xl bg-cream-warm border border-line p-1">
          <button
            type="button"
            onClick={() => setMobileView('plan')}
            className={`min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mobileView === 'plan' ? 'bg-burgundy text-cream' : 'text-ink-muted'
            }`}
          >
            <Compass className="w-4 h-4" aria-hidden="true" />
            Plan Itinerary
          </button>
          <button
            type="button"
            onClick={() => setMobileView('map')}
            className={`min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              mobileView === 'map' ? 'bg-burgundy text-cream' : 'text-ink-muted'
            }`}
          >
            <MapIcon className="w-4 h-4" aria-hidden="true" />
            Live Map
          </button>
        </div>
      </div>

      {/* Main Split-Pane Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Planning Controls */}
        <section
          className={`lg:col-span-6 xl:col-span-6 space-y-5 ${
            mobileView === 'map' ? 'hidden lg:block' : 'block'
          }`}
        >
          {/* Step Tabs */}
          <nav
            aria-label="Trip planner steps"
            className="grid grid-cols-3 rounded-xl bg-cream-warm border border-line p-1 gap-1"
          >
            {(
              [
                { id: 'details', label: 'Details & Style' },
                { id: 'destinations', label: `Cities (${cities.length})` },
                { id: 'itinerary', label: `Itinerary (${days.length}d)` },
              ] as Array<{ id: PlannerTab; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-current={activeTab === tab.id ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[42px] px-2 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap truncate ${
                  activeTab === tab.id
                    ? 'bg-burgundy text-cream'
                    : 'text-ink-muted hover:text-burgundy'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          {/* TAB 1: Details, Travellers & 9 Categories */}
          {activeTab === 'details' && (
            <div className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-6">
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tp-title">
                    Trip Name
                  </label>
                  <input
                    id="tp-title"
                    type="text"
                    maxLength={120}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                    placeholder="Autumn Rajasthan & Kerala"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tp-start">
                      <Calendar className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
                      Arrival Date
                    </label>
                    <input
                      id="tp-start"
                      type="date"
                      value={startDate}
                      onChange={(e) => handleDateChange('start', e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tp-end">
                      <Calendar className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
                      Departure Date
                    </label>
                    <input
                      id="tp-end"
                      type="date"
                      min={startDate}
                      value={endDate}
                      onChange={(e) => handleDateChange('end', e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                    />
                  </div>
                </div>

                {(!isValidRealCalendarDate(startDate) ||
                  !isValidRealCalendarDate(endDate) ||
                  endDate < startDate) && (
                  <p className="text-xs text-red-700">
                    Departure date must be on or after the arrival date (up to 30 days per itinerary).
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tp-count">
                      <Users className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
                      Travellers
                    </label>
                    <input
                      id="tp-count"
                      type="number"
                      min={1}
                      max={20}
                      value={travellerCount}
                      onChange={(e) => handleTravellerCountChange(Number(e.target.value))}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tp-pace">
                      Travel Pace
                    </label>
                    <select
                      id="tp-pace"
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
                    <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tp-mode">
                      Route Mode
                    </label>
                    <select
                      id="tp-mode"
                      value={travelMode}
                      onChange={(e) => setTravelMode(e.target.value as PlannerTravelMode)}
                      className="w-full min-h-[44px] px-3 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                    >
                      <option value="DRIVING">Driving</option>
                      <option value="TRANSIT">Transit</option>
                      <option value="WALKING">Walking</option>
                      <option value="TWO_WHEELER">Two-Wheeler</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Traveller labels (no passport numbers or sensitive PII) */}
              <div className="space-y-2.5 pt-4 border-t border-line">
                <p className="text-xs font-medium text-burgundy">
                  Traveller Party ({travellers.length})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {travellers.map((trv, idx) => (
                    <div
                      key={trv.id}
                      className="flex items-center gap-2 p-2 rounded-lg border border-line bg-white"
                    >
                      <input
                        type="text"
                        aria-label={`Traveller ${idx + 1} label`}
                        maxLength={40}
                        value={trv.label}
                        onChange={(e) =>
                          setTravellers((prev) =>
                            prev.map((item) =>
                              item.id === trv.id ? { ...item, label: e.target.value } : item
                            )
                          )
                        }
                        className="flex-1 min-w-0 text-xs text-ink px-2 py-1.5 rounded border border-transparent focus:border-line"
                      />
                      <select
                        aria-label={`Traveller ${idx + 1} age group`}
                        value={trv.group}
                        onChange={(e) =>
                          setTravellers((prev) =>
                            prev.map((item) =>
                              item.id === trv.id
                                ? { ...item, group: e.target.value as PlannerTraveller['group'] }
                                : item
                            )
                          )
                        }
                        className="text-xs text-ink-muted bg-cream border border-line rounded px-2 py-1.5"
                      >
                        <option value="adult">Adult</option>
                        <option value="child">Child</option>
                        <option value="senior">Senior</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* All 9 Destination Categories */}
              <div className="space-y-3 pt-4 border-t border-line">
                <div>
                  <p className="text-xs font-medium text-burgundy">Travel Interests</p>
                  <p className="text-[11px] text-ink-muted">
                    Select one or more themes to guide destination discovery.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {DESTINATION_CATEGORIES.map((cat) => {
                    const active = interests.includes(cat.id);
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleInterest(cat.id)}
                        className={`min-h-[44px] px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-burgundy text-cream border-burgundy'
                            : 'bg-white text-ink border-line hover:bg-cream-warm'
                        }`}
                      >
                        <span className="block text-xs font-medium leading-tight">
                          {cat.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Notes */}
              <div className="pt-4 border-t border-line">
                <label className="block text-xs font-medium text-ink-muted mb-1.5" htmlFor="tp-notes">
                  Trip Notes (optional)
                </label>
                <textarea
                  id="tp-notes"
                  rows={3}
                  maxLength={1500}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Preferred arrival windows, pace reminders, or celebrations."
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setActiveTab('destinations')}
                  className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
                >
                  Next: Select Cities →
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: Destinations (Google Maps Autocomplete + 18 Curated Cities) */}
          {activeTab === 'destinations' && (
            <div className="rounded-2xl bg-cream-light border border-line p-5 sm:p-6 space-y-6">
              {/* Live Google Maps Place Autocomplete */}
              <div className="space-y-2.5">
                <label
                  htmlFor="city-search"
                  className="block text-xs font-medium text-burgundy"
                >
                  Search Any City in India (Live Google Maps Autocomplete)
                </label>
                <div className="relative">
                  <Search
                    className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    id="city-search"
                    type="text"
                    value={citySearchInput}
                    onChange={(e) => setCitySearchInput(e.target.value)}
                    placeholder="Type a city name (e.g. Mysore, Darjeeling, Shimla)…"
                    className="w-full min-h-[44px] pl-10 pr-10 py-2.5 text-sm rounded-lg border border-line bg-white text-ink"
                  />
                  {suggestionsLoading && (
                    <Loader2
                      className="w-4 h-4 animate-spin text-burgundy absolute right-3.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                  )}
                </div>

                {suggestionsError && (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    <span>Unable to load city suggestions right now.</span>
                    <button
                      type="button"
                      onClick={retrySuggestions}
                      className="font-semibold underline cursor-pointer shrink-0"
                    >
                      Retry
                    </button>
                  </div>
                )}

                {citySuggestions.length > 0 && (
                  <ul className="rounded-xl border border-line bg-white divide-y divide-line overflow-hidden shadow-sm">
                    {citySuggestions.map((s) => {
                      const pred = s.placePrediction;
                      if (!pred) return null;
                      return (
                        <li key={pred.placeId}>
                          <button
                            type="button"
                            onClick={() => void handleAddAutocompleteSuggestion(s)}
                            disabled={resolvingCityId === pred.placeId}
                            className="w-full min-h-[44px] px-4 py-2.5 text-left hover:bg-cream-warm flex items-center justify-between gap-3 cursor-pointer"
                          >
                            <span className="text-sm text-ink truncate">{pred.text.text}</span>
                            {resolvingCityId === pred.placeId ? (
                              <Loader2 className="w-4 h-4 animate-spin text-burgundy shrink-0" />
                            ) : (
                              <Plus className="w-4 h-4 text-burgundy shrink-0" aria-hidden="true" />
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Selected Cities Order */}
              <div className="space-y-2.5 pt-4 border-t border-line">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-burgundy">
                    Your Route ({cities.length} {cities.length === 1 ? 'city' : 'cities'})
                  </p>
                  {cities.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => setRouteScope('cities')}
                      className="text-xs text-terracotta underline cursor-pointer"
                    >
                      Show full route on map
                    </button>
                  )}
                </div>

                {cities.length === 0 ? (
                  <p className="text-xs text-ink-muted py-3">
                    No cities selected yet. Search above or pick from the editorial directory below.
                  </p>
                ) : (
                  <ol className="space-y-2">
                    {cities.map((city, idx) => (
                      <li
                        key={city.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white border border-line"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-6 h-6 rounded-full bg-burgundy text-cream text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-ink truncate">
                              {city.name}
                              {city.state ? `, ${city.state}` : ''}
                            </p>
                            <p className="text-[11px] text-ink-muted">
                              {resolvingCityId === city.id
                                ? 'Resolving coordinates…'
                                : city.location
                                  ? 'Mapped via Google Maps'
                                  : 'Editorial entry'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            aria-label={`Move ${city.name} up`}
                            disabled={idx === 0}
                            onClick={() => moveCity(idx, -1)}
                            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-muted hover:bg-cream-warm disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${city.name} down`}
                            disabled={idx === cities.length - 1}
                            onClick={() => moveCity(idx, 1)}
                            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-muted hover:bg-cream-warm disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove ${city.name}`}
                            onClick={() => setCities((prev) => prev.filter((c) => c.id !== city.id))}
                            className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {/* Curated Editorial Directory filtered by 9 categories */}
              <div className="space-y-3 pt-4 border-t border-line">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-burgundy">
                      Curated Destinations Directory
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      Source: {EDITORIAL_DIRECTORY_SOURCE} · Updated {EDITORIAL_DIRECTORY_UPDATED_AT} ·{' '}
                      <a
                        href="https://www.incredibleindia.gov.in/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline hover:text-burgundy"
                      >
                        incredibleindia.gov.in
                      </a>
                    </p>
                  </div>
                </div>

                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  <button
                    type="button"
                    onClick={() => setEditorialCategoryFilter('all')}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                      editorialCategoryFilter === 'all'
                        ? 'bg-burgundy text-cream border-burgundy'
                        : 'bg-white text-ink-muted border-line'
                    }`}
                  >
                    All ({EDITORIAL_CITIES.length})
                  </button>
                  {DESTINATION_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setEditorialCategoryFilter(cat.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs whitespace-nowrap shrink-0 cursor-pointer ${
                        editorialCategoryFilter === cat.id
                          ? 'bg-burgundy text-cream border-burgundy'
                          : 'bg-white text-ink-muted border-line'
                      }`}
                    >
                      {cat.shortLabel}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {filteredEditorialCities.map((city) => {
                    const selected = cities.some(
                      (c) => c.id === city.id || c.name.toLowerCase() === city.name.toLowerCase()
                    );
                    return (
                      <div
                        key={city.id}
                        className={`p-3.5 rounded-xl border transition-colors ${
                          selected ? 'bg-cream-warm border-burgundy' : 'bg-white border-line'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-editorial text-lg font-medium text-burgundy leading-tight">
                              {city.name}
                            </h3>
                            <p className="text-[11px] text-ink-muted">
                              {city.state} · {city.bestSeason} · {city.suggestedDays}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleToggleEditorialCity(city)}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-medium shrink-0 cursor-pointer ${
                              selected
                                ? 'bg-burgundy text-cream'
                                : 'border border-burgundy/40 text-burgundy hover:bg-cream-warm'
                            }`}
                          >
                            {selected ? 'Added' : 'Add'}
                          </button>
                        </div>
                        <p className="mt-2 text-xs text-ink-muted leading-relaxed">
                          {city.editorialSummary}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab('details')}
                  className="min-h-[44px] px-4 py-2.5 rounded-lg border border-line text-xs font-medium text-ink hover:bg-cream-warm cursor-pointer"
                >
                  ← Details
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('itinerary')}
                  className="min-h-[44px] px-5 py-2.5 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
                >
                  Next: Build Itinerary →
                </button>
              </div>
            </div>
          )}

          {/* TAB 3: Day-by-Day Itinerary, Route Summary & Nearby Places */}
          {activeTab === 'itinerary' && (
            <div className="space-y-5">
              {/* Day Selector + Route Scope */}
              <div className="rounded-2xl bg-cream-light border border-line p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {days.map((day) => (
                      <button
                        key={day.dayNumber}
                        type="button"
                        onClick={() => setSelectedDayNum(day.dayNumber)}
                        className={`min-h-[40px] px-3.5 py-2 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                          day.dayNumber === activeDay.dayNumber
                            ? 'bg-burgundy text-cream border-burgundy'
                            : 'bg-white text-ink-muted border-line hover:bg-cream-warm'
                        }`}
                      >
                        Day {day.dayNumber} ({day.stops.length})
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex rounded-lg border border-line bg-cream-warm p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setRouteScope('cities')}
                      className={`px-2.5 py-1.5 rounded-md cursor-pointer ${
                        routeScope === 'cities' ? 'bg-burgundy text-cream' : 'text-ink-muted'
                      }`}
                    >
                      All Cities
                    </button>
                    <button
                      type="button"
                      onClick={() => setRouteScope('day')}
                      className={`px-2.5 py-1.5 rounded-md cursor-pointer ${
                        routeScope === 'day' ? 'bg-burgundy text-cream' : 'text-ink-muted'
                      }`}
                    >
                      Day {activeDay.dayNumber}
                    </button>
                  </div>
                </div>

                {/* Live Google Maps Route Summary Card */}
                {routeSummary && routeSummary.totalDistanceMeters > 0 ? (
                  <div className="rounded-xl bg-cream border border-line p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-burgundy">
                        <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                        {routeScope === 'day' ? `Day ${activeDay.dayNumber}` : 'Multi-city'} route
                        ({routeSummary.travelMode.replace('_', ' ')})
                      </span>
                      <span className="text-xs font-semibold text-terracotta tabular-nums">
                        {formatDistance(routeSummary.totalDistanceMeters)} ·{' '}
                        {formatDuration(routeSummary.totalDurationMillis)}
                      </span>
                    </div>
                    {routeSummary.legs.length > 1 && (
                      <ul className="space-y-1 text-[11px] text-ink-muted border-t border-line pt-2">
                        {routeSummary.legs.map((leg) => (
                          <li key={leg.legIndex} className="flex items-center justify-between gap-2">
                            <span className="truncate">
                              {leg.fromLabel} → {leg.toLabel}
                            </span>
                            <span className="tabular-nums shrink-0">
                              {formatDistance(leg.distanceMeters)} ·{' '}
                              {formatDuration(leg.durationMillis)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="text-[10px] text-ink-muted">
                      Source: {routeSummary.source} · Computed{' '}
                      {new Date(routeSummary.computedAt).toLocaleString()}
                    </p>
                  </div>
                ) : (
                  <div className="flex items-start gap-2 rounded-xl bg-cream border border-line px-3.5 py-2.5 text-[11px] text-ink-muted">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-burgundy" aria-hidden="true" />
                    <span>
                      Add at least two mapped {routeScope === 'day' ? 'stops in this day' : 'cities'}{' '}
                      to calculate live route distance and travel time via Google Maps Routes API.
                    </span>
                  </div>
                )}

                {/* Active Day Title & Stops */}
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="day-title"
                      className="block text-[11px] font-medium text-ink-muted mb-1 tabular-nums"
                    >
                      Day {activeDay.dayNumber}
                      {activeDay.date ? ` (${activeDay.date})` : ''} heading
                    </label>
                    <input
                      id="day-title"
                      type="text"
                      maxLength={120}
                      value={activeDay.title}
                      onChange={(e) =>
                        setDays((prev) =>
                          prev.map((d) =>
                            d.dayNumber === activeDay.dayNumber
                              ? { ...d, title: e.target.value }
                              : d
                          )
                        )
                      }
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-medium rounded-lg border border-line bg-white text-burgundy"
                    />
                  </div>

                  {activeDay.stops.length === 0 ? (
                    <p className="text-xs text-ink-muted py-4 text-center border border-dashed border-line rounded-xl">
                      No stops yet for Day {activeDay.dayNumber}. Add from Nearby Places below or
                      create a custom stop.
                    </p>
                  ) : (
                    <ol className="space-y-2.5">
                      {activeDay.stops.map((stop, idx) => (
                        <li
                          key={stop.id}
                          className="p-3.5 rounded-xl bg-white border border-line flex items-start justify-between gap-3"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <span className="w-6 h-6 rounded-full bg-terracotta text-cream text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                              {idx + 1}
                            </span>
                            <div className="min-w-0 space-y-1">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-terracotta">
                                {STOP_TYPE_LABELS[stop.type]}
                                {stop.timeSlot ? ` · ${stop.timeSlot}` : ''}
                                {stop.durationMinutes ? ` · ${stop.durationMinutes} min planned` : ''}
                              </p>
                              <p className="text-sm font-medium text-ink">{stop.title}</p>
                              {stop.formattedAddress && (
                                <p className="text-xs text-ink-muted">{stop.formattedAddress}</p>
                              )}
                              {stop.notes && (
                                <p className="text-xs text-ink-muted leading-relaxed">
                                  {stop.notes}
                                </p>
                              )}
                              <div className="flex flex-wrap items-center gap-3 text-[10px] text-ink-muted pt-0.5">
                                {stop.sourceAttribution && <span>{stop.sourceAttribution}</span>}
                                {stop.googleMapsURI && (
                                  <a
                                    href={stop.googleMapsURI}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-burgundy underline"
                                  >
                                    Maps <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                                  </a>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              aria-label="Move stop up"
                              disabled={idx === 0}
                              onClick={() => moveStop(idx, -1)}
                              className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-muted hover:bg-cream-warm disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Move stop down"
                              disabled={idx === activeDay.stops.length - 1}
                              onClick={() => moveStop(idx, 1)}
                              className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-ink-muted hover:bg-cream-warm disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label="Remove stop"
                              onClick={() => removeStop(stop.id)}
                              className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>

              {/* Live Nearby Discovery (Hotels, Attractions, Food, Experiences) */}
              <div className="rounded-2xl bg-cream-light border border-line p-5 space-y-4">
                <div>
                  <h2 className="font-editorial text-2xl font-medium text-burgundy">
                    Discover Nearby Places
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    Live suggestions from Google Maps Platform (Places API). Live hotel
                    availability and prices are not displayed or invented.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <select
                    aria-label="City for nearby search"
                    value={nearbyCityId}
                    onChange={(e) => setNearbyCityId(e.target.value)}
                    className="sm:col-span-5 min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                  >
                    {cities.filter((c) => c.location).length === 0 ? (
                      <option value="">Add a destination city first</option>
                    ) : (
                      cities
                        .filter((c) => c.location)
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))
                    )}
                  </select>

                  <select
                    aria-label="Category for nearby search"
                    value={nearbyFilterId}
                    onChange={(e) => setNearbyFilterId(e.target.value)}
                    className="sm:col-span-4 min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                  >
                    {NEARBY_FILTER_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={nearbyLoading || !nearbyCityId}
                    onClick={() => void handleSearchNearby()}
                    className="sm:col-span-3 min-h-[42px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {nearbyLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Search className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    Search
                  </button>
                </div>

                {nearbyError && (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
                    {nearbyError}
                  </p>
                )}

                {nearbyResults.length > 0 && (
                  <div className="space-y-2.5">
                    {nearbyFetchedAt && (
                      <p className="text-[10px] text-ink-muted">
                        Source: Google Maps Platform · Updated{' '}
                        {new Date(nearbyFetchedAt).toLocaleTimeString()} · Availability & pricing
                        not verified live.
                      </p>
                    )}
                    <ul className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                      {nearbyResults.map((place) => (
                        <li
                          key={place.placeId}
                          className="p-3 rounded-xl bg-white border border-line flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-burgundy">
                              {place.displayName}
                            </p>
                            {place.formattedAddress && (
                              <p className="text-[11px] text-ink-muted truncate">
                                {place.formattedAddress}
                              </p>
                            )}
                            {place.googleMapsURI && (
                              <a
                                href={place.googleMapsURI}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[10px] text-terracotta underline"
                              >
                                View on Google Maps
                                <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddNearbyToDay(place)}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg border border-burgundy/40 text-burgundy text-[11px] font-medium hover:bg-cream-warm shrink-0 cursor-pointer"
                          >
                            + Day {activeDay.dayNumber}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Add Custom Stop Form */}
              <form
                onSubmit={handleAddCustomStop}
                className="rounded-2xl bg-cream-light border border-line p-5 space-y-3"
              >
                <h3 className="font-editorial text-xl font-medium text-burgundy">
                  Add Custom Stop to Day {activeDay.dayNumber}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={140}
                    value={customStopTitle}
                    onChange={(e) => setCustomStopTitle(e.target.value)}
                    placeholder="Stop name (e.g. Sunset boat ride)"
                    className="sm:col-span-2 min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                  />
                  <select
                    aria-label="Stop type"
                    value={customStopType}
                    onChange={(e) => setCustomStopType(e.target.value as PlannerStopType)}
                    className="min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                  >
                    {Object.entries(STOP_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      maxLength={30}
                      value={customStopTime}
                      onChange={(e) => setCustomStopTime(e.target.value)}
                      placeholder="Time (e.g. 09:30)"
                      className="min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                    />
                    <input
                      type="number"
                      min={5}
                      max={1440}
                      value={customStopMinutes}
                      onChange={(e) => setCustomStopMinutes(e.target.value)}
                      placeholder="Mins"
                      className="min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink tabular-nums"
                    />
                  </div>
                  <input
                    type="text"
                    maxLength={300}
                    value={customStopNotes}
                    onChange={(e) => setCustomStopNotes(e.target.value)}
                    placeholder="Optional notes"
                    className="sm:col-span-2 min-h-[42px] px-3 py-2 text-xs rounded-lg border border-line bg-white text-ink"
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[42px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add Stop
                </button>
              </form>
            </div>
          )}

          {/* Attribution Footer */}
          <div className="text-[11px] text-ink-muted flex flex-wrap items-center justify-between gap-2 px-1">
            <span>
              Sources: {SOURCE_ATTRIBUTION}. Last updated{' '}
              {new Date(lastUpdatedAt).toLocaleString()}.
            </span>
            <span>No live hotel availability or pricing is shown or invented.</span>
          </div>
        </section>

        {/* Right Column: Sticky Interactive Google Map */}
        <aside
          className={`lg:col-span-6 xl:col-span-6 lg:sticky lg:top-20 ${
            mobileView === 'plan' ? 'hidden lg:block' : 'block'
          }`}
        >
          <TripPlannerMap
            apiKeyPresent={apiKeyPresent}
            cities={cities}
            activeDayNumber={activeDay.dayNumber}
            activeDayStops={activeDay.stops}
            nearbyPlaces={nearbyResults}
            routeScope={routeScope}
            travelMode={travelMode}
            onRouteSummary={setRouteSummary}
            onAddNearbyToDay={handleAddNearbyToDay}
          />
        </aside>
      </main>

      {/* Saved Trip Plans Drawer */}
      {savedPlansOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            onClick={() => setSavedPlansOpen(false)}
            className="absolute inset-0 bg-ink/55"
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Saved trip plans"
            className="relative w-full max-w-md bg-cream-light h-full shadow-2xl border-l border-line flex flex-col p-6"
          >
            <div className="flex items-center justify-between pb-4 border-b border-line">
              <h2 className="font-editorial text-2xl font-medium text-burgundy">
                Saved Trip Plans
              </h2>
              <button
                type="button"
                onClick={() => setSavedPlansOpen(false)}
                aria-label="Close saved plans"
                className="w-10 h-10 rounded-lg inline-flex items-center justify-center hover:bg-cream-warm cursor-pointer"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="py-4 flex gap-2">
              <button
                type="button"
                onClick={handleNewTrip}
                className="flex-1 min-h-[42px] px-4 py-2 rounded-lg bg-burgundy text-cream text-xs font-medium hover:bg-burgundy-deep cursor-pointer"
              >
                + New Trip Draft
              </button>
              <button
                type="button"
                onClick={() => {
                  setSavedPlansOpen(false);
                  onOpenPortal();
                }}
                className="min-h-[42px] px-4 py-2 rounded-lg border border-line text-xs font-medium text-ink hover:bg-cream-warm cursor-pointer"
              >
                Traveller Portal
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3">
              {loadingPlans ? (
                <div className="py-12 flex justify-center">
                  <Loader2 className="w-6 h-6 animate-spin text-burgundy" aria-hidden="true" />
                </div>
              ) : savedPlans.length === 0 ? (
                <p className="text-sm text-ink-muted py-8 text-center">
                  No saved trip plans yet. Save your current plan to access it from any device.
                </p>
              ) : (
                savedPlans.map((plan) => (
                  <div
                    key={plan.id}
                    className={`p-4 rounded-xl border ${
                      plan.id === planId ? 'bg-cream-warm border-burgundy' : 'bg-white border-line'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-editorial text-lg font-medium text-burgundy truncate">
                          {plan.title}
                        </p>
                        <p className="text-[11px] text-ink-muted tabular-nums">
                          {plan.startDate} – {plan.endDate} · {plan.cities.length} cities
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`Delete ${plan.title}`}
                        onClick={() => void handleDeleteSavedPlan(plan.id)}
                        className="w-8 h-8 rounded-lg inline-flex items-center justify-center text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLoadPlan(plan)}
                      className="mt-3 w-full min-h-[38px] rounded-lg border border-burgundy/40 text-burgundy text-xs font-medium hover:bg-cream-warm cursor-pointer"
                    >
                      Open Plan
                    </button>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      <ShareItineraryModal
        open={shareModalOpen}
        plan={currentPlanSnapshot}
        isVerified={Boolean(user?.emailVerified)}
        onClose={() => setShareModalOpen(false)}
        onShareUpdated={(shareId) => setActiveShareId(shareId)}
        onRequestSaveFirst={persistCurrentPlan}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onOpenPortal={onOpenPortal}
      />
    </div>
  );
}

export function TripPlanner(props: TripPlannerProps) {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

  if (!apiKey) {
    return <TripPlannerInner {...props} />;
  }

  return (
    <APIProvider apiKey={apiKey} language="en" region="IN">
      <TripPlannerInner {...props} />
    </APIProvider>
  );
}
