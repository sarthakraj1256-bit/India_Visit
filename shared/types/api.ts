import type { UserRole } from '../rbac/roles';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'BAD_REQUEST'
  | 'UNAUTHENTICATED'
  | 'MFA_REQUIRED'
  | 'APP_CHECK_REQUIRED'
  | 'FORBIDDEN'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_DEACTIVATED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'TERMINAL_STATE_LOCKED'
  | 'IDEMPOTENCY_KEY_REQUIRED'
  | 'IDEMPOTENCY_KEY_REUSED'
  | 'TICKET_MESSAGE_LIMIT_REACHED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNPROCESSABLE_ENTITY'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL_ERROR';

export interface ApiErrorDetail {
  field: string;
  issue: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: ApiErrorDetail[];
    requestId: string;
  };
}

export interface ApiSuccessEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
    timestamp: string;
    nextCursor?: string | null;
    limit?: number;
    hasMore?: boolean;
  };
}

export interface AuthenticatedContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  organisationId: string | null;
  status: 'active' | 'deactivated' | 'suspended';
  mfaVerified: boolean;
}

export interface UserRecord {
  uid: string;
  displayName: string;
  email: string;
  emailVerified: boolean;
  role: UserRole;
  organisationId: string | null;
  status: 'active' | 'deactivated' | 'suspended';
  preferredLanguage: string;
  notificationPreferences?: {
    cmsRemindersEnabled?: boolean;
    cmsLinkAlertsEnabled?: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface TravellerPreferences {
  pace?: 'relaxed' | 'balanced' | 'active';
  budgetTier?: 'boutique' | 'luxury' | 'ultra_luxury';
  interests?: string[];
  preferredMonths?: string[];
}

export interface TravellerProfileRecord {
  uid: string;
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
  travelPreferences?: TravellerPreferences;
  plannedTravelStart?: string;
  plannedTravelEnd?: string;
  defaultTravellerCount?: number;
  savedDestinationIds?: string[];
  savedExperienceIds?: string[];
  consentAcceptedAt: string;
  updatedAt: string;
}

export interface TripRecord {
  id: string;
  ownerId: string;
  title: string;
  startDate: string;
  endDate: string;
  travellerCount: number;
  status: 'draft' | 'planning' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
  pace: 'relaxed' | 'balanced' | 'active';
  budgetTier: 'boutique' | 'luxury' | 'ultra_luxury';
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ItineraryRecord {
  id: string;
  tripId: string;
  ownerId: string;
  title: string;
  dayCount: number;
  summary?: string;
  days: Array<{
    dayNumber: number;
    title: string;
    destinationId?: string;
    items: Array<{
      id: string;
      timeSlot?: string;
      title: string;
      type: 'stay' | 'experience' | 'transfer' | 'dining' | 'free_time' | 'orientation';
      notes?: string;
    }>;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface DestinationRecord {
  id: string;
  slug: string;
  name: string;
  state: string;
  category: 'heritage' | 'waterways' | 'cultural' | 'himalayas' | 'coastal';
  seasonWindow: string;
  suggestedDays: string;
  summary: string;
  status: 'draft' | 'review' | 'published' | 'archived';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderRecord {
  id: string;
  name: string;
  ownerUid: string;
  region: string;
  category: 'hospitality' | 'guide' | 'transport' | 'craft' | 'wellness';
  description: string;
  contactEmail: string;
  verificationStatus: 'pending' | 'approved' | 'rejected' | 'suspended';
  createdAt: string;
  updatedAt: string;
}

export interface ExperienceRecord {
  id: string;
  providerId: string;
  destinationId: string;
  title: string;
  category: 'heritage' | 'culinary' | 'wellness' | 'craft' | 'nature' | 'spiritual';
  durationMinutes: number;
  priceHintUsd: number;
  description: string;
  status: 'draft' | 'pending_review' | 'published' | 'suspended';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganisationMemberRecord {
  id: string;
  organisationId: string;
  userId: string;
  role: 'partner_owner' | 'partner_staff';
  status: 'active' | 'revoked';
  invitedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface BookingRequestRecord {
  id: string;
  travellerId: string;
  tripId: string;
  experienceId: string;
  providerId: string;
  preferredDate: string;
  guestCount: number;
  notes?: string;
  status: 'requested' | 'reviewing' | 'confirmed' | 'declined' | 'cancelled' | 'completed';
  idempotencyKey: string;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketRecord {
  id: string;
  ownerId: string;
  assignedAgentUid: string | null;
  subject: string;
  category: 'planning' | 'booking' | 'safety' | 'account' | 'technical';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'open' | 'in_progress' | 'waiting_user' | 'resolved' | 'closed';
  messages: Array<{
    id: string;
    senderUid: string;
    senderRole: UserRole;
    body: string;
    createdAt: string;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  title: string;
  body: string;
  category: 'booking' | 'support' | 'trip' | 'system' | 'security';
  read: boolean;
  createdAt: string;
  eventType?: string;
  resourceType?: 'article' | 'source' | 'task' | 'system';
  resourceId?: string;
  dueDate?: string | null;
  adminRoute?: string;
  deliveryStatus?: 'delivered' | 'failed';
  deliveryError?: string | null;
  idempotencyKey?: string;
  isInternalAdmin?: boolean;
}

export interface IntegrationConfigRecord {
  id: string;
  provider: string;
  enabled: boolean;
  settings: Record<string, unknown>;
  updatedByUid?: string;
  updatedAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  actorRole: UserRole;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: 'success' | 'denied' | 'failure';
  metadata?: Record<string, string | number | boolean | null>;
  requestId: string;
  createdAt: string;
}

export interface IdempotencyEntry {
  key: string;
  actorUid: string;
  scope: string;
  payloadHash?: string;
  statusCode: number;
  responseBody: unknown;
  createdAt: string;
  expiresAt: string;
}

export interface SupportPiiGrantRecord {
  id: string;
  travellerUid: string;
  agentUid: string;
  ticketId: string;
  active: boolean;
  grantedBy: string;
  createdAt: string;
  expiresAt: string;
}
