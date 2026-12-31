import type {
  BookingRequestRecord,
  ItineraryRecord,
  NotificationRecord,
  SupportTicketRecord,
  TravellerProfileRecord,
  TripRecord,
  UserRecord,
} from '@/shared/types/api';

export type PortalSectionId =
  | 'overview'
  | 'profile'
  | 'saved'
  | 'trips'
  | 'bookings'
  | 'support'
  | 'notifications'
  | 'settings';

export type DataSourceMode = 'api' | 'firestore_client';

export interface PortalSnapshot {
  mode: DataSourceMode;
  account: UserRecord | null;
  profile: TravellerProfileRecord | null;
  trips: TripRecord[];
  itineraries: ItineraryRecord[];
  bookings: BookingRequestRecord[];
  tickets: SupportTicketRecord[];
  notifications: NotificationRecord[];
}

export interface UpsertProfilePayload {
  displayName?: string;
  preferredLanguage?: string;
  nationalityCode: string;
  passportCountryCode?: string;
  phone?: string;
  emergencyContact?: {
    name: string;
    relation: string;
    phone: string;
  };
  dietaryNotes?: string;
  accessibilityNotes?: string;
  travelPreferences?: {
    pace?: 'relaxed' | 'balanced' | 'active';
    budgetTier?: 'boutique' | 'luxury' | 'ultra_luxury';
    interests?: string[];
    preferredMonths?: string[];
  };
  plannedTravelStart?: string;
  plannedTravelEnd?: string;
  defaultTravellerCount?: number;
  consentAccepted: true;
}

export interface CreateTripPayload {
  title: string;
  startDate: string;
  endDate: string;
  travellerCount: number;
  pace: 'relaxed' | 'balanced' | 'active';
  budgetTier: 'boutique' | 'luxury' | 'ultra_luxury';
  notes?: string;
}

export interface CreateTicketPayload {
  subject: string;
  category: 'planning' | 'booking' | 'safety' | 'account' | 'technical';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  message: string;
}

export interface CreateItineraryPayload {
  tripId: string;
  title: string;
  summary?: string;
  days: ItineraryRecord['days'];
}
