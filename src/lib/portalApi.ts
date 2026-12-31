import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { updateProfile } from 'firebase/auth';
import { auth, db } from '@/src/lib/firebase';
import {
  upsertTravellerProfileSchema,
  createTripSchema,
  createTicketSchema,
  addTicketMessageSchema,
  createItinerarySchema,
} from '../../shared/schemas';
import type {
  BookingRequestRecord,
  ItineraryRecord,
  NotificationRecord,
  SupportTicketRecord,
  TravellerProfileRecord,
  TripRecord,
  UserRecord,
} from '@/shared/types/api';
import type {
  CreateItineraryPayload,
  CreateTicketPayload,
  CreateTripPayload,
  DataSourceMode,
  PortalSnapshot,
  UpsertProfilePayload,
} from '@/src/components/portal/types';

let cachedModePromise: Promise<DataSourceMode> | null = null;

function toIso(value: unknown, fallback = ''): string {
  if (!value) return fallback;
  if (typeof value === 'string') return value;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

function generateId(prefix: string): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${random}`;
}

export function resetPortalModeCache(): void {
  cachedModePromise = null;
}

export async function detectPortalDataMode(): Promise<DataSourceMode> {
  if (!cachedModePromise) {
    cachedModePromise = fetch('/api/v1/health/ready')
      .then(async (res) => {
        if (!res.ok) return 'firestore_client' as DataSourceMode;
        const json = (await res.json()) as { data?: { adminFirestoreEnabled?: boolean } };
        return json.data?.adminFirestoreEnabled ? 'api' : 'firestore_client';
      })
      .catch(() => 'firestore_client' as DataSourceMode);
  }
  return cachedModePromise;
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Please sign in to continue.');
  }
  const token = await current.getIdToken();
  const res = await fetch(`/api/v1${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });
  const payload = (await res.json().catch(() => null)) as {
    data?: T;
    error?: { code?: string; message?: string };
  } | null;

  if (!res.ok) {
    throw new Error(payload?.error?.message || `Request failed (${res.status}).`);
  }
  return payload?.data as T;
}

function mapUserDoc(uid: string, raw: Record<string, unknown>, email: string, emailVerified: boolean): UserRecord {
  return {
    uid,
    displayName: typeof raw.displayName === 'string' ? raw.displayName : 'Traveller',
    email,
    emailVerified,
    role: (typeof raw.role === 'string' ? raw.role : 'traveller') as UserRecord['role'],
    organisationId: typeof raw.organisationId === 'string' ? raw.organisationId : null,
    status: (typeof raw.status === 'string' ? raw.status : 'active') as UserRecord['status'],
    preferredLanguage: typeof raw.preferredLanguage === 'string' ? raw.preferredLanguage : 'en-US',
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

function mapProfileDoc(uid: string, raw: Record<string, unknown>): TravellerProfileRecord {
  return {
    uid,
    nationalityCode: typeof raw.nationalityCode === 'string' ? raw.nationalityCode : '',
    passportCountryCode: typeof raw.passportCountryCode === 'string' ? raw.passportCountryCode : undefined,
    phone: typeof raw.phone === 'string' ? raw.phone : undefined,
    emergencyContact: raw.emergencyContact as TravellerProfileRecord['emergencyContact'] | undefined,
    dietaryNotes: typeof raw.dietaryNotes === 'string' ? raw.dietaryNotes : undefined,
    accessibilityNotes: typeof raw.accessibilityNotes === 'string' ? raw.accessibilityNotes : undefined,
    travelPreferences: raw.travelPreferences as TravellerProfileRecord['travelPreferences'] | undefined,
    plannedTravelStart: typeof raw.plannedTravelStart === 'string' ? raw.plannedTravelStart : undefined,
    plannedTravelEnd: typeof raw.plannedTravelEnd === 'string' ? raw.plannedTravelEnd : undefined,
    defaultTravellerCount:
      typeof raw.defaultTravellerCount === 'number' ? raw.defaultTravellerCount : undefined,
    savedDestinationIds: Array.isArray(raw.savedDestinationIds)
      ? (raw.savedDestinationIds.filter((v): v is string => typeof v === 'string'))
      : [],
    savedExperienceIds: Array.isArray(raw.savedExperienceIds)
      ? (raw.savedExperienceIds.filter((v): v is string => typeof v === 'string'))
      : [],
    consentAcceptedAt: toIso(raw.consentAcceptedAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

function mapTripDoc(id: string, raw: Record<string, unknown>): TripRecord {
  return {
    id,
    ownerId: String(raw.ownerId ?? ''),
    title: String(raw.title ?? ''),
    startDate: String(raw.startDate ?? ''),
    endDate: String(raw.endDate ?? ''),
    travellerCount: typeof raw.travellerCount === 'number' ? raw.travellerCount : 1,
    status: (raw.status ?? 'draft') as TripRecord['status'],
    pace: (raw.pace ?? 'balanced') as TripRecord['pace'],
    budgetTier: (raw.budgetTier ?? 'boutique') as TripRecord['budgetTier'],
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

function mapItineraryDoc(id: string, raw: Record<string, unknown>): ItineraryRecord {
  const days = Array.isArray(raw.days) ? (raw.days as ItineraryRecord['days']) : [];
  return {
    id,
    tripId: String(raw.tripId ?? ''),
    ownerId: String(raw.ownerId ?? ''),
    title: String(raw.title ?? ''),
    summary: typeof raw.summary === 'string' ? raw.summary : undefined,
    dayCount: typeof raw.dayCount === 'number' ? raw.dayCount : days.length,
    days,
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

function mapBookingDoc(id: string, raw: Record<string, unknown>): BookingRequestRecord {
  return {
    id,
    travellerId: String(raw.travellerId ?? ''),
    tripId: String(raw.tripId ?? ''),
    experienceId: String(raw.experienceId ?? ''),
    providerId: String(raw.providerId ?? ''),
    preferredDate: String(raw.preferredDate ?? ''),
    guestCount: typeof raw.guestCount === 'number' ? raw.guestCount : 1,
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    status: (raw.status ?? 'requested') as BookingRequestRecord['status'],
    idempotencyKey: String(raw.idempotencyKey ?? ''),
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

function mapTicketDoc(id: string, raw: Record<string, unknown>): SupportTicketRecord {
  const rawMsgs = Array.isArray(raw.messages) ? raw.messages : [];
  const messages = rawMsgs.map((m, idx) => {
    const obj = (m ?? {}) as Record<string, unknown>;
    return {
      id: typeof obj.id === 'string' ? obj.id : `msg_${idx}`,
      senderUid: String(obj.senderUid ?? ''),
      senderRole: (typeof obj.senderRole === 'string'
        ? obj.senderRole
        : 'traveller') as SupportTicketRecord['messages'][number]['senderRole'],
      body: String(obj.body ?? ''),
      createdAt: toIso(obj.createdAt ?? obj.sentAt),
    };
  });
  return {
    id,
    ownerId: String(raw.ownerId ?? ''),
    assignedAgentUid: typeof raw.assignedAgentUid === 'string' ? raw.assignedAgentUid : null,
    subject: String(raw.subject ?? ''),
    category: (raw.category ?? 'planning') as SupportTicketRecord['category'],
    priority: (raw.priority ?? 'normal') as SupportTicketRecord['priority'],
    status: (raw.status ?? 'open') as SupportTicketRecord['status'],
    messages,
    createdAt: toIso(raw.createdAt),
    updatedAt: toIso(raw.updatedAt),
  };
}

function mapNotificationDoc(id: string, raw: Record<string, unknown>): NotificationRecord {
  return {
    id,
    recipientUid: String(raw.recipientUid ?? ''),
    title: String(raw.title ?? ''),
    body: String(raw.body ?? ''),
    category: (raw.category ?? 'system') as NotificationRecord['category'],
    read: Boolean(raw.read),
    createdAt: toIso(raw.createdAt),
  };
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

function requireVerifiedCurrentUser() {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Please sign in first.');
  }
  if (!current.emailVerified) {
    throw new Error('Please verify your email address before making changes.');
  }
  return current;
}

export async function loadPortalSnapshot(): Promise<PortalSnapshot> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Authentication required.');
  }

  const mode = await detectPortalDataMode();
  if (mode === 'api') {
    const [account, profile, trips, itineraries, bookings, tickets, notifications] =
      await Promise.all([
        apiFetch<UserRecord>('/users/me').catch(() => null),
        apiFetch<TravellerProfileRecord>('/traveller-profiles/me').catch(() => null),
        apiFetch<TripRecord[]>('/trips?limit=50').catch(() => []),
        apiFetch<ItineraryRecord[]>('/itineraries?limit=50').catch(() => []),
        apiFetch<BookingRequestRecord[]>('/bookings?limit=50').catch(() => []),
        apiFetch<SupportTicketRecord[]>('/support/tickets?limit=50').catch(() => []),
        apiFetch<NotificationRecord[]>('/notifications?limit=50').catch(() => []),
      ]);

    return {
      mode,
      account,
      profile,
      trips: trips ?? [],
      itineraries: itineraries ?? [],
      bookings: bookings ?? [],
      tickets: tickets ?? [],
      notifications: notifications ?? [],
    };
  }

  // Client-SDK mode (governed strictly by owner-only firestore.rules)
  const uid = current.uid;
  const [userSnap, profileSnap, tripsSnap, itinSnap, bookingsSnap, ticketsSnap, notifSnap] =
    await Promise.all([
      getDoc(doc(db, 'users', uid)).catch(() => null),
      getDoc(doc(db, 'travellerProfiles', uid)).catch(() => null),
      getDocs(query(collection(db, 'trips'), where('ownerId', '==', uid), limit(50))).catch(() => null),
      getDocs(query(collection(db, 'itineraries'), where('ownerId', '==', uid), limit(50))).catch(() => null),
      getDocs(query(collection(db, 'bookingRequests'), where('travellerId', '==', uid), limit(50))).catch(
        () => null
      ),
      getDocs(query(collection(db, 'supportTickets'), where('ownerId', '==', uid), limit(50))).catch(() => null),
      getDocs(query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(50))).catch(
        () => null
      ),
    ]);

  const trips = (tripsSnap?.docs ?? [])
    .map((d) => mapTripDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const itineraries = (itinSnap?.docs ?? [])
    .map((d) => mapItineraryDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const bookings = (bookingsSnap?.docs ?? [])
    .map((d) => mapBookingDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const tickets = (ticketsSnap?.docs ?? [])
    .map((d) => mapTicketDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const notifications = (notifSnap?.docs ?? [])
    .map((d) => mapNotificationDoc(d.id, d.data() as Record<string, unknown>))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    mode,
    account:
      userSnap && userSnap.exists()
        ? mapUserDoc(uid, userSnap.data() as Record<string, unknown>, current.email ?? '', current.emailVerified)
        : null,
    profile:
      profileSnap && profileSnap.exists()
        ? mapProfileDoc(uid, profileSnap.data() as Record<string, unknown>)
        : null,
    trips,
    itineraries,
    bookings,
    tickets,
    notifications,
  };
}

export async function saveTravellerProfile(
  payload: UpsertProfilePayload,
  existingProfile: TravellerProfileRecord | null
): Promise<{ account: UserRecord | null; profile: TravellerProfileRecord }> {
  const current = requireVerifiedCurrentUser();

  const profileInput = stripUndefined({
    nationalityCode: payload.nationalityCode.toUpperCase(),
    passportCountryCode: payload.passportCountryCode
      ? payload.passportCountryCode.toUpperCase()
      : undefined,
    phone: payload.phone?.trim() || undefined,
    emergencyContact: payload.emergencyContact,
    dietaryNotes: payload.dietaryNotes?.trim() || undefined,
    accessibilityNotes: payload.accessibilityNotes?.trim() || undefined,
    travelPreferences: payload.travelPreferences,
    plannedTravelStart: payload.plannedTravelStart || undefined,
    plannedTravelEnd: payload.plannedTravelEnd || undefined,
    defaultTravellerCount: payload.defaultTravellerCount,
    savedDestinationIds: existingProfile?.savedDestinationIds ?? [],
    savedExperienceIds: existingProfile?.savedExperienceIds ?? [],
    consentAccepted: true as const,
  });

  const parsed = upsertTravellerProfileSchema.safeParse(profileInput);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Please check your profile fields.');
  }

  const cleanDisplayName = payload.displayName?.trim();
  const cleanLanguage = payload.preferredLanguage?.trim();
  const mode = await detectPortalDataMode();

  if (mode === 'api') {
    let account: UserRecord | null = null;
    if (cleanDisplayName || cleanLanguage) {
      account = await apiFetch<UserRecord>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(
          stripUndefined({
            displayName: cleanDisplayName,
            preferredLanguage: cleanLanguage,
          })
        ),
      });
    }
    const profile = await apiFetch<TravellerProfileRecord>('/traveller-profiles/me', {
      method: 'PUT',
      body: JSON.stringify(parsed.data),
    });
    if (cleanDisplayName && cleanDisplayName !== current.displayName) {
      await updateProfile(current, { displayName: cleanDisplayName }).catch(() => {});
    }
    return { account, profile };
  }

  // Client-SDK mode strictly obeying firestore.rules
  const uid = current.uid;
  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef);

  let updatedAccount: UserRecord | null = null;
  if (userSnap.exists()) {
    if (cleanDisplayName || cleanLanguage) {
      await updateDoc(
        userRef,
        stripUndefined({
          displayName: cleanDisplayName && cleanDisplayName.length >= 2 ? cleanDisplayName : undefined,
          preferredLanguage: cleanLanguage || undefined,
          updatedAt: serverTimestamp(),
        })
      );
    }
    const afterUser = await getDoc(userRef);
    if (afterUser.exists()) {
      updatedAccount = mapUserDoc(
        uid,
        afterUser.data() as Record<string, unknown>,
        current.email ?? '',
        current.emailVerified
      );
    }
  } else {
    const safeName = (cleanDisplayName || current.displayName || 'Traveller').slice(0, 80);
    await setDoc(userRef, {
      uid,
      displayName: safeName.length >= 2 ? safeName : 'Traveller',
      preferredLanguage: cleanLanguage || 'en-US',
      role: 'traveller',
      organisationId: null,
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const afterUser = await getDoc(userRef);
    if (afterUser.exists()) {
      updatedAccount = mapUserDoc(
        uid,
        afterUser.data() as Record<string, unknown>,
        current.email ?? '',
        current.emailVerified
      );
    }
  }

  if (cleanDisplayName && cleanDisplayName !== current.displayName) {
    await updateProfile(current, { displayName: cleanDisplayName }).catch(() => {});
  }

  const profileRef = doc(db, 'travellerProfiles', uid);
  const existingSnap = await getDoc(profileRef);

  const firestoreData = stripUndefined({
    uid,
    nationalityCode: parsed.data.nationalityCode,
    passportCountryCode: parsed.data.passportCountryCode,
    phone: parsed.data.phone,
    emergencyContact: parsed.data.emergencyContact,
    dietaryNotes: parsed.data.dietaryNotes,
    accessibilityNotes: parsed.data.accessibilityNotes,
    travelPreferences: parsed.data.travelPreferences,
    plannedTravelStart: parsed.data.plannedTravelStart,
    plannedTravelEnd: parsed.data.plannedTravelEnd,
    defaultTravellerCount: parsed.data.defaultTravellerCount,
    savedDestinationIds: parsed.data.savedDestinationIds,
    savedExperienceIds: parsed.data.savedExperienceIds,
    consentAcceptedAt: existingSnap.exists()
      ? existingSnap.data().consentAcceptedAt
      : serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await setDoc(profileRef, firestoreData);

  if (!existingSnap.exists()) {
    await addDoc(collection(db, 'consentRecords'), {
      ownerId: uid,
      consentType: 'pii_processing',
      version: '2026-01',
      granted: true,
      recordedAt: serverTimestamp(),
    }).catch(() => {});
  }

  const savedSnap = await getDoc(profileRef);
  const savedProfile = savedSnap.exists()
    ? mapProfileDoc(uid, savedSnap.data() as Record<string, unknown>)
    : mapProfileDoc(uid, firestoreData);

  return { account: updatedAccount, profile: savedProfile };
}

export async function toggleSavedPortalItem(
  kind: 'destination' | 'experience',
  itemId: string,
  action: 'add' | 'remove',
  existingProfile: TravellerProfileRecord | null
): Promise<TravellerProfileRecord> {
  const current = requireVerifiedCurrentUser();
  const mode = await detectPortalDataMode();

  if (mode === 'api') {
    return apiFetch<TravellerProfileRecord>('/traveller-profiles/me/saved', {
      method: 'PATCH',
      body: JSON.stringify({ kind, itemId, action }),
    });
  }

  if (!existingProfile) {
    throw new Error('Save your traveller profile (nationality & privacy consent) before bookmarking items.');
  }

  const field = kind === 'destination' ? 'savedDestinationIds' : 'savedExperienceIds';
  const nextSet = new Set(existingProfile[field] ?? []);
  if (action === 'add') {
    if (nextSet.size >= 50 && !nextSet.has(itemId)) {
      throw new Error('You can save up to 50 items in this list.');
    }
    nextSet.add(itemId);
  } else {
    nextSet.delete(itemId);
  }

  const profileRef = doc(db, 'travellerProfiles', current.uid);
  const snap = await getDoc(profileRef);
  if (!snap.exists()) {
    throw new Error('Save your traveller profile before bookmarking items.');
  }

  await updateDoc(profileRef, {
    [field]: Array.from(nextSet),
    updatedAt: serverTimestamp(),
  });

  const after = await getDoc(profileRef);
  return mapProfileDoc(current.uid, after.data() as Record<string, unknown>);
}

export async function createPortalTrip(payload: CreateTripPayload): Promise<TripRecord> {
  const current = requireVerifiedCurrentUser();
  const parsed = createTripSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Please check your trip details.');
  }

  const mode = await detectPortalDataMode();
  if (mode === 'api') {
    return apiFetch<TripRecord>('/trips', {
      method: 'POST',
      body: JSON.stringify(parsed.data),
    });
  }

  const tripId = generateId('trp');
  const tripRef = doc(db, 'trips', tripId);
  await setDoc(
    tripRef,
    stripUndefined({
      ownerId: current.uid,
      title: parsed.data.title,
      startDate: parsed.data.startDate,
      endDate: parsed.data.endDate,
      travellerCount: parsed.data.travellerCount,
      pace: parsed.data.pace,
      budgetTier: parsed.data.budgetTier,
      status: 'draft',
      notes: parsed.data.notes,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  const snap = await getDoc(tripRef);
  return mapTripDoc(tripId, snap.data() as Record<string, unknown>);
}

export async function transitionPortalTripStatus(
  tripId: string,
  nextStatus: 'planning' | 'cancelled'
): Promise<TripRecord> {
  requireVerifiedCurrentUser();
  const mode = await detectPortalDataMode();
  if (mode === 'api') {
    return apiFetch<TripRecord>(`/trips/${encodeURIComponent(tripId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: nextStatus }),
    });
  }

  const tripRef = doc(db, 'trips', tripId);
  await updateDoc(tripRef, {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  const snap = await getDoc(tripRef);
  return mapTripDoc(tripId, snap.data() as Record<string, unknown>);
}

export async function createPortalItinerary(payload: CreateItineraryPayload): Promise<ItineraryRecord> {
  const current = requireVerifiedCurrentUser();
  const parsed = createItinerarySchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Please check your itinerary details.');
  }

  const mode = await detectPortalDataMode();
  if (mode === 'api') {
    return apiFetch<ItineraryRecord>('/itineraries', {
      method: 'POST',
      body: JSON.stringify(parsed.data),
    });
  }

  const itineraryId = generateId('iti');
  const ref = doc(db, 'itineraries', itineraryId);
  await setDoc(
    ref,
    stripUndefined({
      tripId: parsed.data.tripId,
      ownerId: current.uid,
      title: parsed.data.title,
      summary: parsed.data.summary,
      dayCount: parsed.data.days.length,
      days: parsed.data.days,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  );
  const snap = await getDoc(ref);
  return mapItineraryDoc(itineraryId, snap.data() as Record<string, unknown>);
}

export async function cancelPortalBooking(bookingId: string): Promise<BookingRequestRecord> {
  requireVerifiedCurrentUser();
  const mode = await detectPortalDataMode();
  if (mode === 'api') {
    return apiFetch<BookingRequestRecord>(`/bookings/${encodeURIComponent(bookingId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'cancelled' }),
    });
  }

  const ref = doc(db, 'bookingRequests', bookingId);
  await updateDoc(ref, {
    status: 'cancelled',
    updatedAt: serverTimestamp(),
  });
  const snap = await getDoc(ref);
  return mapBookingDoc(bookingId, snap.data() as Record<string, unknown>);
}

export async function createPortalTicket(payload: CreateTicketPayload): Promise<SupportTicketRecord> {
  const current = requireVerifiedCurrentUser();
  const parsed = createTicketSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Please check your support request fields.');
  }

  const mode = await detectPortalDataMode();
  if (mode === 'api') {
    return apiFetch<SupportTicketRecord>('/support/tickets', {
      method: 'POST',
      body: JSON.stringify(parsed.data),
    });
  }

  const ticketId = generateId('tkt');
  const ticketRef = doc(db, 'supportTickets', ticketId);
  await setDoc(ticketRef, {
    ownerId: current.uid,
    assignedAgentUid: null,
    subject: parsed.data.subject,
    category: parsed.data.category,
    priority: parsed.data.priority,
    status: 'open',
    messages: [
      {
        senderUid: current.uid,
        body: parsed.data.message,
        sentAt: Timestamp.now(),
      },
    ],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  const snap = await getDoc(ticketRef);
  return mapTicketDoc(ticketId, snap.data() as Record<string, unknown>);
}

export async function replyPortalTicket(
  ticketId: string,
  body: string
): Promise<SupportTicketRecord> {
  const current = requireVerifiedCurrentUser();
  const parsed = addTicketMessageSchema.safeParse({ body });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message || 'Message must be between 1 and 2000 characters.');
  }

  const mode = await detectPortalDataMode();
  if (mode === 'api') {
    return apiFetch<SupportTicketRecord>(`/support/tickets/${encodeURIComponent(ticketId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(parsed.data),
    });
  }

  const ticketRef = doc(db, 'supportTickets', ticketId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ticketRef);
    if (!snap.exists()) {
      throw new Error('Support ticket not found.');
    }
    const existing = snap.data() as Record<string, unknown>;
    const status = String(existing.status ?? '');
    if (status === 'resolved' || status === 'closed') {
      throw new Error('Resolved or closed tickets cannot receive new replies.');
    }
    const existingMessages = Array.isArray(existing.messages) ? existing.messages : [];
    if (existingMessages.length >= 50) {
      throw new Error('Maximum message limit reached for this ticket.');
    }

    tx.update(ticketRef, {
      messages: [
        ...existingMessages,
        {
          senderUid: current.uid,
          body: parsed.data.body,
          sentAt: Timestamp.now(),
        },
      ],
      updatedAt: serverTimestamp(),
    });
  });
  const after = await getDoc(ticketRef);
  return mapTicketDoc(ticketId, after.data() as Record<string, unknown>);
}

export async function markPortalNotificationRead(notificationId: string): Promise<NotificationRecord> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Authentication required.');
  }
  const mode = await detectPortalDataMode();
  if (mode === 'api') {
    return apiFetch<NotificationRecord>(`/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PATCH',
    });
  }

  const ref = doc(db, 'notifications', notificationId);
  await updateDoc(ref, { read: true });
  const snap = await getDoc(ref);
  return mapNotificationDoc(notificationId, snap.data() as Record<string, unknown>);
}
