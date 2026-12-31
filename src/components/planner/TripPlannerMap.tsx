import { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  InfoWindow,
  Map,
  Pin,
  useAdvancedMarkerRef,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, Loader2, MapPin, Navigation, Plus } from 'lucide-react';
import { formatDistance, formatDuration } from '@/src/data/tripPlannerCatalog';
import { notifyIfMapsQuotaExceeded } from '@/src/hooks/useGooglePlaces';
import type {
  ComputedRouteSummary,
  LatLngPoint,
  NearbyPlaceResult,
  PlannerCityRef,
  PlannerStop,
  PlannerTravelMode,
  RouteLegSummary,
} from '@/src/types/tripPlanner';

const INDIA_CENTER: LatLngPoint = { lat: 22.9734, lng: 78.6569 };
const DEFAULT_ZOOM = 5;

export interface TripPlannerMapProps {
  apiKeyPresent: boolean;
  cities: PlannerCityRef[];
  activeDayNumber: number;
  activeDayStops: PlannerStop[];
  nearbyPlaces: NearbyPlaceResult[];
  routeScope: 'cities' | 'day';
  travelMode: PlannerTravelMode;
  onRouteSummary?: (summary: ComputedRouteSummary | null) => void;
  onAddNearbyToDay?: (place: NearbyPlaceResult) => void;
  readOnly?: boolean;
  className?: string;
}

type ComputeRoutesPromise = ReturnType<
  typeof google.maps.routes.Route.computeRoutes
>;

interface RouteNode {
  label: string;
  location: LatLngPoint;
}

function serializePoint(pt: LatLngPoint): string {
  return `${pt.lat.toFixed(6)},${pt.lng.toFixed(6)}`;
}

function parseDurationMillis(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const match = /^([0-9.]+)s$/.exec(raw.trim());
    if (match) return Math.round(Number(match[1]) * 1000);
  }
  return 0;
}

interface RouteLayerProps {
  nodes: RouteNode[];
  scopeKey: string;
  travelMode: PlannerTravelMode;
  onRouteSummary?: (summary: ComputedRouteSummary | null) => void;
  onRouteStateChange?: (state: { loading: boolean; error: string | null }) => void;
}

function RouteLayer({
  nodes,
  scopeKey,
  travelMode,
  onRouteSummary,
  onRouteStateChange,
}: RouteLayerProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const nodesRef = useRef(nodes);
  const onRouteSummaryRef = useRef(onRouteSummary);
  const onRouteStateChangeRef = useRef(onRouteStateChange);

  useEffect(() => {
    nodesRef.current = nodes;
    onRouteSummaryRef.current = onRouteSummary;
    onRouteStateChangeRef.current = onRouteStateChange;
  });

  const nodesKey = nodes.map((n) => `${n.label}@${serializePoint(n.location)}`).join('|');

  useEffect(() => {
    if (nodes.length < 2) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onRouteSummaryRef.current?.(null);
      onRouteStateChangeRef.current?.({ loading: false, error: null });
      return;
    }

    if (!routesLib || !map) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      onRouteStateChangeRef.current?.({ loading: false, error: null });
      return;
    }

    const requestKey = `${scopeKey}::${travelMode}::${nodesKey}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      onRouteStateChangeRef.current?.({ loading: false, error: null });
      return;
    }

    let cancelled = false;
    const reusesInFlight = inFlightRef.current?.key === requestKey;
    let activePromise: ComputeRoutesPromise;

    if (reusesInFlight && inFlightRef.current) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;

      const currentNodes = nodesRef.current.slice(0, 12);
      const origin = currentNodes[0].location;
      const destination = currentNodes[currentNodes.length - 1].location;
      const intermediates = currentNodes
        .slice(1, -1)
        .map((n) => ({ location: n.location }));

      const request: google.maps.routes.ComputeRoutesRequest = {
        origin,
        destination,
        ...(intermediates.length > 0 ? { intermediates } : {}),
        travelMode,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onRouteStateChangeRef.current?.({ loading: true, error: null });

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        if (!routes || routes.length === 0) {
          onRouteSummaryRef.current?.(null);
          onRouteStateChangeRef.current?.({
            loading: false,
            error: 'No drivable or walkable route was returned for these stops.',
          });
          return;
        }

        const primaryRoute = routes[0];
        const newPolylines = primaryRoute.createPolylines();
        newPolylines.forEach((polyline: google.maps.Polyline) => {
          polyline.setOptions({
            strokeColor: '#5E1724',
            strokeOpacity: 0.9,
            strokeWeight: 5,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = newPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport, { top: 48, right: 48, bottom: 48, left: 48 });
        }

        const currentNodes = nodesRef.current.slice(0, 12);
        const rawLegs = Array.isArray(primaryRoute.legs) ? primaryRoute.legs : [];
        const legs: RouteLegSummary[] = rawLegs.map((leg, idx) => ({
          legIndex: idx,
          fromLabel: currentNodes[idx]?.label ?? `Stop ${idx + 1}`,
          toLabel: currentNodes[idx + 1]?.label ?? `Stop ${idx + 2}`,
          distanceMeters: Number(leg.distanceMeters ?? 0),
          durationMillis: parseDurationMillis(
            (leg as { durationMillis?: unknown; duration?: unknown }).durationMillis ??
              (leg as { duration?: unknown }).duration
          ),
        }));

        const summary: ComputedRouteSummary = {
          scopeKey,
          travelMode,
          totalDistanceMeters: Number(primaryRoute.distanceMeters ?? 0),
          totalDurationMillis: parseDurationMillis(
            (primaryRoute as { durationMillis?: unknown; duration?: unknown }).durationMillis ??
              (primaryRoute as { duration?: unknown }).duration
          ),
          legs,
          source: 'Google Maps Routes API',
          computedAt: new Date().toISOString(),
        };

        onRouteSummaryRef.current?.(summary);
        onRouteStateChangeRef.current?.({ loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        // Latch failed key so failed inputs never auto-retry
        lastFetchedKeyRef.current = requestKey;
        notifyIfMapsQuotaExceeded(err);
        onRouteSummaryRef.current?.(null);
        onRouteStateChangeRef.current?.({
          loading: false,
          error:
            'Unable to retrieve route estimate from Google Maps Routes API for the selected mode.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, scopeKey, travelMode, nodesKey, nodes.length]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

interface BoundsFitterProps {
  points: LatLngPoint[];
  hasRouteNodes: boolean;
}

function BoundsFitter({ points, hasRouteNodes }: BoundsFitterProps) {
  const map = useMap();
  const coreLib = useMapsLibrary('core');
  const lastFitKeyRef = useRef<string | null>(null);
  const pointsKey = points.map(serializePoint).join('|');

  useEffect(() => {
    if (!map || !coreLib || points.length === 0) return;
    if (hasRouteNodes && points.length >= 2) return;
    if (lastFitKeyRef.current === pointsKey) return;
    lastFitKeyRef.current = pointsKey;

    if (points.length === 1) {
      map.setCenter(points[0]);
      map.setZoom(11);
      return;
    }

    const bounds = new coreLib.LatLngBounds();
    points.forEach((pt) => bounds.extend(pt));
    map.fitBounds(bounds, { top: 48, right: 48, bottom: 48, left: 48 });
  }, [map, coreLib, points, pointsKey, hasRouteNodes]);

  return null;
}

interface AnchoredMarkerProps {
  position: LatLngPoint;
  title: string;
  background: string;
  borderColor: string;
  glyphColor: string;
  glyphText?: string;
  scale?: number;
  infoHeading: string;
  infoSubheading?: string;
  infoBody?: string;
  googleMapsURI?: string;
  actionLabel?: string;
  onAction?: () => void;
  isSelected: boolean;
  onSelect: () => void;
  onClose: () => void;
}

function AnchoredMarker({
  position,
  title,
  background,
  borderColor,
  glyphColor,
  glyphText,
  scale = 1,
  infoHeading,
  infoSubheading,
  infoBody,
  googleMapsURI,
  actionLabel,
  onAction,
  isSelected,
  onSelect,
  onClose,
}: AnchoredMarkerProps) {
  const [markerRef, marker] = useAdvancedMarkerRef();

  return (
    <>
      <AdvancedMarker
        ref={markerRef}
        position={position}
        title={title}
        onClick={onSelect}
      >
        <Pin
          background={background}
          borderColor={borderColor}
          glyphColor={glyphColor}
          scale={scale}
        >
          {glyphText ? (
            <span className="text-[11px] font-bold leading-none">{glyphText}</span>
          ) : undefined}
        </Pin>
      </AdvancedMarker>

      {isSelected && marker && (
        <InfoWindow anchor={marker} maxWidth={260} onCloseClick={onClose}>
          <div className="p-0.5 text-ink space-y-1.5 font-sans">
            {infoSubheading && (
              <p className="text-[10px] font-semibold uppercase tracking-wide text-terracotta">
                {infoSubheading}
              </p>
            )}
            <p className="text-sm font-semibold text-burgundy leading-snug">{infoHeading}</p>
            {infoBody && (
              <p className="text-xs text-ink-muted leading-relaxed">{infoBody}</p>
            )}
            <div className="pt-1.5 flex flex-wrap items-center gap-2">
              {onAction && actionLabel && (
                <button
                  type="button"
                  onClick={onAction}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-burgundy text-cream text-[11px] font-medium hover:bg-burgundy-deep cursor-pointer"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  {actionLabel}
                </button>
              )}
              {googleMapsURI && (
                <a
                  href={googleMapsURI}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-burgundy underline hover:text-terracotta"
                >
                  Open in Maps
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </InfoWindow>
      )}
    </>
  );
}

export function TripPlannerMap({
  apiKeyPresent,
  cities,
  activeDayNumber,
  activeDayStops,
  nearbyPlaces,
  routeScope,
  travelMode,
  onRouteSummary,
  onAddNearbyToDay,
  readOnly = false,
  className = '',
}: TripPlannerMapProps) {
  const [selectedMarkerKey, setSelectedMarkerKey] = useState<string | null>(null);
  const [routeSummaryLocal, setRouteSummaryLocal] = useState<ComputedRouteSummary | null>(null);
  const [routeState, setRouteState] = useState<{ loading: boolean; error: string | null }>({
    loading: false,
    error: null,
  });

  const handleSummary = (summary: ComputedRouteSummary | null) => {
    setRouteSummaryLocal(summary);
    onRouteSummary?.(summary);
  };

  const resolvedCities = cities.filter((c): c is PlannerCityRef & { location: LatLngPoint } =>
    Boolean(c.location && Number.isFinite(c.location.lat) && Number.isFinite(c.location.lng))
  );

  const resolvedStops = activeDayStops.filter((s): s is PlannerStop & { location: LatLngPoint } =>
    Boolean(s.location && Number.isFinite(s.location.lat) && Number.isFinite(s.location.lng))
  );

  const routeNodes: RouteNode[] =
    routeScope === 'day'
      ? resolvedStops.map((s) => ({ label: s.title, location: s.location }))
      : resolvedCities.map((c) => ({ label: c.name, location: c.location }));

  const scopeKey = routeScope === 'day' ? `day-${activeDayNumber}` : 'all-cities';

  const fitPoints: LatLngPoint[] = [
    ...(routeScope === 'day'
      ? resolvedStops.map((s) => s.location)
      : resolvedCities.map((c) => c.location)),
    ...nearbyPlaces.map((p) => p.location),
  ];

  if (!apiKeyPresent) {
    return (
      <div
        className={`h-[420px] sm:h-[520px] lg:h-[620px] rounded-2xl border border-line bg-cream-light flex flex-col items-center justify-center p-8 text-center ${className}`}
      >
        <MapPin className="w-8 h-8 text-burgundy/60 mb-3" aria-hidden="true" />
        <h3 className="font-editorial text-2xl font-medium text-burgundy">
          Interactive map unavailable
        </h3>
        <p className="mt-2 text-sm text-ink-muted max-w-sm leading-relaxed">
          Configure the Google Maps Platform API key to display interactive destination
          markers, nearby discovery, and live route estimates.
        </p>
      </div>
    );
  }

  return (
    <div
      className={`relative rounded-2xl overflow-hidden border border-line bg-cream-warm shadow-sm ${className}`}
    >
      <div className="h-[420px] sm:h-[520px] lg:h-[620px] w-full">
        <Map
          mapId="DEMO_MAP_ID"
          defaultCenter={INDIA_CENTER}
          defaultZoom={DEFAULT_ZOOM}
          gestureHandling="greedy"
          mapTypeControl={false}
          streetViewControl={false}
          fullscreenControl={true}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          onClick={() => setSelectedMarkerKey(null)}
        >
          <RouteLayer
            nodes={routeNodes}
            scopeKey={scopeKey}
            travelMode={travelMode}
            onRouteSummary={handleSummary}
            onRouteStateChange={setRouteState}
          />
          <BoundsFitter points={fitPoints} hasRouteNodes={routeNodes.length >= 2} />

          {/* Destination city markers */}
          {resolvedCities.map((city, idx) => {
            const key = `city-${city.id}`;
            return (
              <AnchoredMarker
                key={key}
                position={city.location}
                title={city.name}
                background="#5E1724"
                borderColor="#3D0E17"
                glyphColor="#FAF6EF"
                glyphText={routeScope === 'cities' ? String(idx + 1) : undefined}
                scale={routeScope === 'cities' ? 1.1 : 0.95}
                infoSubheading={city.state ? `Destination · ${city.state}` : 'Destination City'}
                infoHeading={city.name}
                infoBody={
                  city.formattedAddress ??
                  (city.resolvedAt
                    ? `Resolved via Google Maps (${new Date(city.resolvedAt).toLocaleDateString()})`
                    : undefined)
                }
                googleMapsURI={city.googleMapsURI}
                isSelected={selectedMarkerKey === key}
                onSelect={() => setSelectedMarkerKey(key)}
                onClose={() => setSelectedMarkerKey(null)}
              />
            );
          })}

          {/* Active day stop markers */}
          {resolvedStops.map((stop, idx) => {
            const key = `stop-${stop.id}`;
            return (
              <AnchoredMarker
                key={key}
                position={stop.location}
                title={stop.title}
                background="#B0563A"
                borderColor="#7F3923"
                glyphColor="#FAF6EF"
                glyphText={String(idx + 1)}
                scale={1.05}
                infoSubheading={`Day ${activeDayNumber} · ${stop.type}`}
                infoHeading={stop.title}
                infoBody={stop.formattedAddress ?? stop.notes}
                googleMapsURI={stop.googleMapsURI}
                isSelected={selectedMarkerKey === key}
                onSelect={() => setSelectedMarkerKey(key)}
                onClose={() => setSelectedMarkerKey(null)}
              />
            );
          })}

          {/* Nearby place discovery markers */}
          {!readOnly &&
            nearbyPlaces.map((place) => {
              const key = `nearby-${place.placeId}`;
              return (
                <AnchoredMarker
                  key={key}
                  position={place.location}
                  title={place.displayName}
                  background="#B58E46"
                  borderColor="#84642C"
                  glyphColor="#FFFFFF"
                  scale={0.9}
                  infoSubheading={`Nearby ${place.categoryType}`}
                  infoHeading={place.displayName}
                  infoBody={
                    place.formattedAddress
                      ? `${place.formattedAddress} · Availability & pricing not verified live.`
                      : 'Availability & pricing not verified live.'
                  }
                  googleMapsURI={place.googleMapsURI}
                  actionLabel={onAddNearbyToDay ? `Add to Day ${activeDayNumber}` : undefined}
                  onAction={
                    onAddNearbyToDay
                      ? () => {
                          onAddNearbyToDay(place);
                          setSelectedMarkerKey(null);
                        }
                      : undefined
                  }
                  isSelected={selectedMarkerKey === key}
                  onSelect={() => setSelectedMarkerKey(key)}
                  onClose={() => setSelectedMarkerKey(null)}
                />
              );
            })}
        </Map>
      </div>

      {/* Compact live route status overlay */}
      <div className="absolute top-3 left-3 right-14 sm:right-auto flex flex-col gap-2 pointer-events-none">
        {routeState.loading && (
          <div className="pointer-events-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-cream-light/95 border border-line text-xs text-burgundy shadow-sm">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
            Calculating route via Google Maps…
          </div>
        )}
        {!routeState.loading && routeState.error && (
          <div className="pointer-events-auto max-w-xs px-3 py-2 rounded-lg bg-amber-50/95 border border-amber-200 text-xs text-amber-900 shadow-sm">
            {routeState.error}
          </div>
        )}
        {!routeState.loading &&
          !routeState.error &&
          routeSummaryLocal &&
          routeSummaryLocal.totalDistanceMeters > 0 && (
            <div className="pointer-events-auto inline-flex items-center gap-2.5 px-3 py-2 rounded-lg bg-cream-light/95 border border-line text-xs text-ink shadow-sm">
              <Navigation className="w-3.5 h-3.5 text-burgundy shrink-0" aria-hidden="true" />
              <div className="leading-tight">
                <p className="font-semibold text-burgundy tabular-nums">
                  {formatDistance(routeSummaryLocal.totalDistanceMeters)} ·{' '}
                  {formatDuration(routeSummaryLocal.totalDurationMillis)}
                </p>
                <p className="text-[10px] text-ink-muted">
                  {routeScope === 'day' ? `Day ${activeDayNumber}` : 'Cities route'} ·{' '}
                  {travelMode.replace('_', ' ')}
                </p>
              </div>
            </div>
          )}
      </div>

      {/* Legend & attribution bar */}
      <div className="px-3.5 py-2.5 bg-cream-light border-t border-line flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#5E1724]" aria-hidden="true" />
            Cities ({resolvedCities.length})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#B0563A]" aria-hidden="true" />
            Day {activeDayNumber} stops ({resolvedStops.length})
          </span>
          {!readOnly && nearbyPlaces.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#B58E46]" aria-hidden="true" />
              Nearby ({nearbyPlaces.length})
            </span>
          )}
        </div>
        <span className="text-[10px]">Source: Google Maps Platform</span>
      </div>
    </div>
  );
}
