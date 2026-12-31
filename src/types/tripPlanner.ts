export type DestinationCategoryId =
  | 'heritage'
  | 'spiritual'
  | 'adventure'
  | 'wildlife'
  | 'beaches'
  | 'food'
  | 'shopping'
  | 'luxury'
  | 'wellness';

export type PlannerStopType =
  | 'hotel'
  | 'attraction'
  | 'experience'
  | 'dining'
  | 'transfer'
  | 'free_time';

export type PlannerTravelMode = 'DRIVING' | 'WALKING' | 'TRANSIT' | 'TWO_WHEELER';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface DestinationCategoryMeta {
  id: DestinationCategoryId;
  label: string;
  shortLabel: string;
  description: string;
  placeTypes: string[];
  searchKeyword: string;
}

export interface EditorialCityOption {
  id: string;
  name: string;
  state: string;
  categories: DestinationCategoryId[];
  bestSeason: string;
  suggestedDays: string;
  editorialSummary: string;
  sourceLabel: string;
  sourceUrl: string;
  lastUpdated: string;
}

export interface PlannerCityRef {
  id: string;
  name: string;
  state?: string;
  placeId?: string;
  formattedAddress?: string;
  location?: LatLngPoint;
  googleMapsURI?: string;
  source: 'google_maps' | 'editorial';
  resolvedAt?: string;
}

export interface PlannerTraveller {
  id: string;
  label: string;
  group: 'adult' | 'child' | 'senior';
}

export interface PlannerStop {
  id: string;
  title: string;
  type: PlannerStopType;
  cityId?: string;
  cityName?: string;
  timeSlot?: string;
  durationMinutes?: number;
  notes?: string;
  placeId?: string;
  formattedAddress?: string;
  location?: LatLngPoint;
  googleMapsURI?: string;
  sourceAttribution?: string;
  lastUpdatedAt?: string;
}

export interface PlannerDay {
  dayNumber: number;
  date?: string;
  cityId?: string;
  title: string;
  stops: PlannerStop[];
}

export interface RouteLegSummary {
  legIndex: number;
  fromLabel: string;
  toLabel: string;
  distanceMeters: number;
  durationMillis: number;
}

export interface ComputedRouteSummary {
  scopeKey: string;
  travelMode: PlannerTravelMode;
  totalDistanceMeters: number;
  totalDurationMillis: number;
  legs: RouteLegSummary[];
  source: 'Google Maps Routes API';
  computedAt: string;
}

export interface NearbyPlaceResult {
  placeId: string;
  displayName: string;
  formattedAddress?: string;
  location: LatLngPoint;
  primaryType?: string;
  googleMapsURI?: string;
  fetchedAt: string;
  categoryType: PlannerStopType;
}

export interface TripPlanRecord {
  id: string;
  ownerId: string;
  title: string;
  startDate: string;
  endDate: string;
  travellerCount: number;
  travellers: PlannerTraveller[];
  interests: DestinationCategoryId[];
  cities: PlannerCityRef[];
  days: PlannerDay[];
  pace: 'relaxed' | 'balanced' | 'active';
  travelMode: PlannerTravelMode;
  notes?: string;
  lastRouteSummary?: ComputedRouteSummary | null;
  activeShareId?: string | null;
  sourceAttribution: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedItineraryRecord {
  shareId: string;
  ownerId: string;
  planId: string;
  title: string;
  startDate: string;
  endDate: string;
  travellerCount: number;
  interests: DestinationCategoryId[];
  cities: PlannerCityRef[];
  days: PlannerDay[];
  pace: 'relaxed' | 'balanced' | 'active';
  travelMode: PlannerTravelMode;
  includeNotes: boolean;
  notes?: string;
  lastRouteSummary?: ComputedRouteSummary | null;
  active: boolean;
  expiresAt?: string | null;
  sourceAttribution: string;
  createdAt: string;
  updatedAt: string;
}
