import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  createBookingRequestSchema,
  createItinerarySchema,
  createTripSchema,
  updateTripSchema,
  upsertTravellerProfileSchema,
} from '../../shared/schemas';
import { auth, db, handleFirestoreError, OperationType } from '@/src/lib/firebase';

const MAX_LIST_LIMIT = 50;

function requireSignedInUid(): string {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Authentication required. Please sign in first.');
  }
  return uid;
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}_${rand}`;
}

/**
 * Public published destination reads (drafts remain unreadable under Firestore rules).
 */
export async function listPublishedDestinations(maxItems = 20) {
  const bounded = Math.min(Math.max(maxItems, 1), MAX_LIST_LIMIT);
  const path = 'destinations';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      limit(bounded)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/**
 * Traveller PII profile (strictly isolated to the signed-in owner).
 */
export async function getOwnTravellerProfile() {
  const uid = requireSignedInUid();
  const path = `travellerProfiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'travellerProfiles', uid));
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function upsertOwnTravellerProfile(input: unknown) {
  const uid = requireSignedInUid();
  const parsed = upsertTravellerProfileSchema.parse(input);
  const path = `travellerProfiles/${uid}`;
  try {
    const ref = doc(db, 'travellerProfiles', uid);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        uid,
        nationalityCode: parsed.nationalityCode,
        ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
        ...(parsed.emergencyContact !== undefined
          ? { emergencyContact: parsed.emergencyContact }
          : {}),
        ...(parsed.dietaryNotes !== undefined ? { dietaryNotes: parsed.dietaryNotes } : {}),
        ...(parsed.accessibilityNotes !== undefined
          ? { accessibilityNotes: parsed.accessibilityNotes }
          : {}),
        consentAcceptedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        uid,
        nationalityCode: parsed.nationalityCode,
        ...(parsed.phone !== undefined ? { phone: parsed.phone } : {}),
        ...(parsed.emergencyContact !== undefined
          ? { emergencyContact: parsed.emergencyContact }
          : {}),
        ...(parsed.dietaryNotes !== undefined ? { dietaryNotes: parsed.dietaryNotes } : {}),
        ...(parsed.accessibilityNotes !== undefined
          ? { accessibilityNotes: parsed.accessibilityNotes }
          : {}),
        updatedAt: serverTimestamp(),
      });
    }
    return { uid };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * User-owned trips.
 */
export async function listOwnTrips(maxItems = 20) {
  const uid = requireSignedInUid();
  const bounded = Math.min(Math.max(maxItems, 1), MAX_LIST_LIMIT);
  const path = 'trips';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(bounded));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createOwnTrip(input: unknown) {
  const uid = requireSignedInUid();
  const parsed = createTripSchema.parse(input);
  const id = makeDocId('trp');
  const path = `trips/${id}`;
  try {
    await setDoc(doc(db, 'trips', id), {
      ownerId: uid,
      title: parsed.title,
      startDate: parsed.startDate,
      endDate: parsed.endDate,
      travellerCount: parsed.travellerCount,
      pace: parsed.pace,
      budgetTier: parsed.budgetTier,
      status: 'draft',
      ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateOwnTrip(tripId: string, input: unknown) {
  requireSignedInUid();
  const parsed = updateTripSchema.parse(input);
  const path = `trips/${tripId}`;
  try {
    await updateDoc(doc(db, 'trips', tripId), {
      ...parsed,
      updatedAt: serverTimestamp(),
    });
    return { id: tripId };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * User-owned itineraries (rules verify parent trip ownership).
 */
export async function listOwnItineraries(maxItems = 20) {
  const uid = requireSignedInUid();
  const bounded = Math.min(Math.max(maxItems, 1), MAX_LIST_LIMIT);
  const path = 'itineraries';
  try {
    const q = query(collection(db, path), where('ownerId', '==', uid), limit(bounded));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createOwnItinerary(input: unknown) {
  const uid = requireSignedInUid();
  const parsed = createItinerarySchema.parse(input);
  const id = makeDocId('iti');
  const path = `itineraries/${id}`;
  try {
    await setDoc(doc(db, 'itineraries', id), {
      tripId: parsed.tripId,
      ownerId: uid,
      title: parsed.title,
      ...(parsed.summary !== undefined ? { summary: parsed.summary } : {}),
      dayCount: parsed.days.length,
      days: parsed.days,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

/**
 * User-owned booking requests (rules verify trip ownership & published experience provider match).
 */
export async function listOwnBookings(maxItems = 20) {
  const uid = requireSignedInUid();
  const bounded = Math.min(Math.max(maxItems, 1), MAX_LIST_LIMIT);
  const path = 'bookings';
  try {
    const q = query(collection(db, path), where('travellerId', '==', uid), limit(bounded));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createOwnBookingRequest(
  input: unknown,
  providerId: string,
  idempotencyKey: string
) {
  const uid = requireSignedInUid();
  const parsed = createBookingRequestSchema.parse(input);
  const id = makeDocId('bkg');
  const path = `bookings/${id}`;
  try {
    await setDoc(doc(db, 'bookings', id), {
      travellerId: uid,
      tripId: parsed.tripId,
      experienceId: parsed.experienceId,
      providerId,
      preferredDate: parsed.preferredDate,
      guestCount: parsed.guestCount,
      ...(parsed.notes !== undefined ? { notes: parsed.notes } : {}),
      status: 'requested',
      idempotencyKey,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cancelOwnBookingRequest(bookingId: string) {
  requireSignedInUid();
  const path = `bookings/${bookingId}`;
  try {
    await updateDoc(doc(db, 'bookings', bookingId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
    return { id: bookingId };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
