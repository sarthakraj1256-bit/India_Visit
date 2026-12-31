import { useCallback, useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import type {
  LatLngPoint,
  NearbyPlaceResult,
  PlannerStopType,
} from '@/src/types/tripPlanner';

export function isMapsQuotaError(err: unknown): boolean {
  const msg = String(
    err && typeof err === 'object' && 'message' in err
      ? (err as { message?: unknown }).message
      : err
  );
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('429')
  );
}

export function notifyIfMapsQuotaExceeded(err: unknown): void {
  if (isMapsQuotaError(err)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

export interface UseAutocompleteSuggestionsReturn {
  suggestions: google.maps.places.AutocompleteSuggestion[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  resetSession: () => void;
}

/**
 * Zero-legacy Places API (New) autocomplete hook with AutocompleteSessionToken reuse,
 * 300ms debounce, request-key deduplication, and explicit retry (never auto-retries errors).
 */
export function useAutocompleteSuggestions(
  inputString: string,
  regionCodes = 'IN'
): UseAutocompleteSuggestionsReturn {
  const placesLib = useMapsLibrary('places');

  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);

  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();

  useEffect(() => {
    if (!placesLib) return;

    if (trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const requestKey = `${trimmed}::${regionCodes}::${retryCount}`;
    if (lastFetchedKeyRef.current === requestKey) return;

    let cancelled = false;
    let completed = false;

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;

      const { AutocompleteSessionToken, AutocompleteSuggestion } = placesLib;
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new AutocompleteSessionToken();
      }

      setIsLoading(true);
      setError(null);

      AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: trimmed,
        includedRegionCodes: [regionCodes],
        includedPrimaryTypes: ['locality', 'administrative_area_level_3', 'tourist_attraction'],
        language: 'en',
        sessionToken: sessionTokenRef.current,
      })
        .then((res) => {
          if (cancelled) return;
          completed = true;
          setSuggestions(res.suggestions ?? []);
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          completed = true;
          notifyIfMapsQuotaExceeded(err);
          setSuggestions([]);
          setIsLoading(false);
          setError(
            err instanceof Error
              ? err
              : new Error('Unable to fetch place suggestions right now.')
          );
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      if (!completed) {
        if (lastFetchedKeyRef.current === requestKey) {
          lastFetchedKeyRef.current = null;
        }
        setIsLoading(false);
      }
    };
  }, [placesLib, trimmed, regionCodes, retryCount]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    sessionTokenRef.current = null;
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return { suggestions, isLoading, error, retry, resetSession };
}

export interface ResolvedCityResult {
  placeId: string;
  displayName: string;
  formattedAddress?: string;
  location: LatLngPoint;
  googleMapsURI?: string;
  resolvedAt: string;
}

export async function resolveCityViaPlaces(
  placesLib: google.maps.PlacesLibrary,
  cityName: string,
  state?: string
): Promise<ResolvedCityResult | null> {
  try {
    const queryText = state ? `${cityName}, ${state}, India` : `${cityName}, India`;
    const { places } = await placesLib.Place.searchByText({
      textQuery: queryText,
      fields: ['id', 'displayName', 'formattedAddress', 'location', 'googleMapsURI'],
      language: 'en',
      region: 'IN',
      maxResultCount: 1,
    });
    const first = places?.[0];
    if (!first || !first.location) return null;
    return {
      placeId: first.id,
      displayName: first.displayName ?? cityName,
      formattedAddress: first.formattedAddress ?? undefined,
      location: {
        lat: first.location.lat(),
        lng: first.location.lng(),
      },
      googleMapsURI: first.googleMapsURI ?? undefined,
      resolvedAt: new Date().toISOString(),
    };
  } catch (err) {
    notifyIfMapsQuotaExceeded(err);
    throw err;
  }
}

export async function searchNearbyPlacesViaSdk(
  placesLib: google.maps.PlacesLibrary,
  params: {
    center: LatLngPoint;
    radiusMeters: number;
    includedPrimaryTypes: string[];
    fallbackQuery: string;
    cityName: string;
    stopType: PlannerStopType;
  }
): Promise<NearbyPlaceResult[]> {
  try {
    const clampedRadius = Math.min(Math.max(params.radiusMeters, 500), 50000);
    const { places } = await placesLib.Place.searchNearby({
      fields: ['id', 'displayName', 'formattedAddress', 'location', 'primaryType', 'googleMapsURI'],
      locationRestriction: {
        center: params.center,
        radius: clampedRadius,
      },
      includedPrimaryTypes: params.includedPrimaryTypes,
      maxResultCount: 10,
      rankPreference: placesLib.SearchNearbyRankPreference.POPULARITY,
      language: 'en',
      region: 'IN',
    });

    const fetchedAt = new Date().toISOString();
    const mapped = (places ?? [])
      .filter((p) => p.location != null)
      .map((p) => ({
        placeId: p.id,
        displayName: p.displayName ?? 'Unnamed Place',
        formattedAddress: p.formattedAddress ?? undefined,
        location: {
          lat: p.location!.lat(),
          lng: p.location!.lng(),
        },
        primaryType: p.primaryType ?? undefined,
        googleMapsURI: p.googleMapsURI ?? undefined,
        fetchedAt,
        categoryType: params.stopType,
      }));

    if (mapped.length > 0) return mapped;

    // Fallback to text search inside the city when strict primary type returns 0
    const textRes = await placesLib.Place.searchByText({
      textQuery: `${params.fallbackQuery} in ${params.cityName}, India`,
      fields: ['id', 'displayName', 'formattedAddress', 'location', 'primaryType', 'googleMapsURI'],
      language: 'en',
      region: 'IN',
      maxResultCount: 8,
    });
    const textFetchedAt = new Date().toISOString();
    return (textRes.places ?? [])
      .filter((p) => p.location != null)
      .map((p) => ({
        placeId: p.id,
        displayName: p.displayName ?? 'Unnamed Place',
        formattedAddress: p.formattedAddress ?? undefined,
        location: {
          lat: p.location!.lat(),
          lng: p.location!.lng(),
        },
        primaryType: p.primaryType ?? undefined,
        googleMapsURI: p.googleMapsURI ?? undefined,
        fetchedAt: textFetchedAt,
        categoryType: params.stopType,
      }));
  } catch (err) {
    notifyIfMapsQuotaExceeded(err);
    throw err;
  }
}
