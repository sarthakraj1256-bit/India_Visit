import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { createClientId, isValidRealCalendarDate } from '@/src/data/tripPlannerCatalog';
import type {
  SharedItineraryRecord,
  TripPlanRecord,
} from '@/src/types/tripPlanner';

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && !(value instanceof Timestamp)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        // Keep FieldValue sentinels (like serverTimestamp()) untouched
        if (
          v &&
          typeof v === 'object' &&
          !(v instanceof Timestamp) &&
          '_methodName' in (v as Record<string, unknown>)
        ) {
          out[k] = v;
        } else {
          out[k] = stripUndefined(v);
        }
      }
    }
    return out as T;
  }
  return value;
}

function requireVerifiedUser() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in to save or share trip plans.');
  }
  if (!user.emailVerified) {
    throw new Error('Please verify your email address before saving or sharing trip plans.');
  }
  return user;
}

function mapTripPlanDoc(id: string, raw: Record<string, unknown>): TripPlanRecord {
  return {
    id,
    ownerId: String(raw.ownerId ?? ''),
    title: String(raw.title ?? 'Untitled Trip'),
    startDate: String(raw.startDate ?? ''),
    endDate: String(raw.endDate ?? ''),
    travellerCount: Number(raw.travellerCount ?? 1),
    travellers: Array.isArray(raw.travellers) ? (raw.travellers as TripPlanRecord['travellers']) : [],
    interests: Array.isArray(raw.interests) ? (raw.interests as TripPlanRecord['interests']) : [],
    cities: Array.isArray(raw.cities) ? (raw.cities as TripPlanRecord['cities']) : [],
    days: Array.isArray(raw.days) ? (raw.days as TripPlanRecord['days']) : [],
    pace: (raw.pace as TripPlanRecord['pace']) ?? 'balanced',
    travelMode: (raw.travelMode as TripPlanRecord['travelMode']) ?? 'DRIVING',
    notes: typeof raw.notes === 'string' ? raw.notes : undefined,
    lastRouteSummary: (raw.lastRouteSummary as TripPlanRecord['lastRouteSummary']) ?? null,
    activeShareId: typeof raw.activeShareId === 'string' ? raw.activeShareId : null,
    sourceAttribution:
      typeof raw.sourceAttribution === 'string'
        ? raw.sourceAttribution
        : 'India Visit Editorial Directory & Google Maps Platform',
    createdAt: toIsoString(raw.createdAt),
    updatedAt: toIsoString(raw.updatedAt),
  };
}

function mapSharedDoc(shareId: string, raw: Record<string, unknown>): SharedItineraryRecord {
  return {
    shareId,
    ownerId: String(raw.ownerId ?? ''),
    planId: String(raw.planId ?? ''),
    title: String(raw.title ?? 'Shared India Itinerary'),
    startDate: String(raw.startDate ?? ''),
    endDate: String(raw.endDate ?? ''),
    travellerCount: Number(raw.travellerCount ?? 1),
    interests: Array.isArray(raw.interests) ? (raw.interests as SharedItineraryRecord['interests']) : [],
    cities: Array.isArray(raw.cities) ? (raw.cities as SharedItineraryRecord['cities']) : [],
    days: Array.isArray(raw.days) ? (raw.days as SharedItineraryRecord['days']) : [],
    pace: (raw.pace as SharedItineraryRecord['pace']) ?? 'balanced',
    travelMode: (raw.travelMode as SharedItineraryRecord['travelMode']) ?? 'DRIVING',
    includeNotes: Boolean(raw.includeNotes),
    notes: raw.includeNotes && typeof raw.notes === 'string' ? raw.notes : undefined,
    lastRouteSummary: (raw.lastRouteSummary as SharedItineraryRecord['lastRouteSummary']) ?? null,
    active: Boolean(raw.active),
    expiresAt: raw.expiresAt ? toIsoString(raw.expiresAt) : null,
    sourceAttribution:
      typeof raw.sourceAttribution === 'string'
        ? raw.sourceAttribution
        : 'India Visit Editorial Directory & Google Maps Platform',
    createdAt: toIsoString(raw.createdAt),
    updatedAt: toIsoString(raw.updatedAt),
  };
}

export async function listMyTripPlans(): Promise<TripPlanRecord[]> {
  const user = auth.currentUser;
  if (!user) return [];
  try {
    const q = query(collection(db, 'tripPlans'), where('ownerId', '==', user.uid), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapTripPlanDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'tripPlans');
  }
}

export async function saveTripPlan(
  plan: Omit<TripPlanRecord, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'> & { id?: string }
): Promise<TripPlanRecord> {
  const user = requireVerifiedUser();
  const title = plan.title.trim();
  if (title.length < 2 || title.length > 120) {
    throw new Error('Trip title must be between 2 and 120 characters.');
  }
  if (!isValidRealCalendarDate(plan.startDate) || !isValidRealCalendarDate(plan.endDate)) {
    throw new Error('Please choose valid arrival and departure calendar dates.');
  }
  if (plan.endDate < plan.startDate) {
    throw new Error('Departure date must be on or after arrival date.');
  }
  if (plan.travellerCount < 1 || plan.travellerCount > 20) {
    throw new Error('Traveller count must be between 1 and 20.');
  }

  const planId = plan.id && /^[a-zA-Z0-9_-]{3,128}$/.test(plan.id) ? plan.id : createClientId('pln');
  const ref = doc(db, 'tripPlans', planId);

  try {
    const existing = await getDoc(ref);
    const baseData = stripUndefined({
      ownerId: user.uid,
      title,
      startDate: plan.startDate,
      endDate: plan.endDate,
      travellerCount: Math.round(plan.travellerCount),
      travellers: plan.travellers.slice(0, 20),
      interests: plan.interests.slice(0, 9),
      cities: plan.cities.slice(0, 15),
      days: plan.days.slice(0, 30),
      pace: plan.pace,
      travelMode: plan.travelMode,
      notes: plan.notes ? plan.notes.trim().slice(0, 1500) : undefined,
      lastRouteSummary: plan.lastRouteSummary ?? null,
      activeShareId: plan.activeShareId ?? null,
      sourceAttribution: plan.sourceAttribution,
      updatedAt: serverTimestamp(),
    });

    if (existing.exists()) {
      await updateDoc(ref, baseData);
    } else {
      await setDoc(ref, {
        ...baseData,
        createdAt: serverTimestamp(),
      });
    }
    const after = await getDoc(ref);
    return mapTripPlanDoc(planId, after.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tripPlans/${planId}`);
  }
}

export async function deleteTripPlan(planId: string): Promise<void> {
  requireVerifiedUser();
  try {
    await deleteDoc(doc(db, 'tripPlans', planId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tripPlans/${planId}`);
  }
}

function generateShareToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${createClientId('sh')}${createClientId('tk')}`;
}

export async function createOrUpdateSharedItinerary(params: {
  plan: TripPlanRecord;
  includeNotes: boolean;
  expiryDays: 7 | 14 | 30;
  existingShareId?: string | null;
}): Promise<SharedItineraryRecord> {
  const user = requireVerifiedUser();
  const shareId =
    params.existingShareId && /^[a-zA-Z0-9_-]{16,128}$/.test(params.existingShareId)
      ? params.existingShareId
      : generateShareToken();
  const expiresAtTs = Timestamp.fromDate(
    new Date(Date.now() + params.expiryDays * 24 * 60 * 60 * 1000)
  );
  const shareRef = doc(db, 'sharedItineraries', shareId);

  try {
    const existing = await getDoc(shareRef);
    const snapshot = stripUndefined({
      ownerId: user.uid,
      planId: params.plan.id,
      title: params.plan.title,
      startDate: params.plan.startDate,
      endDate: params.plan.endDate,
      travellerCount: params.plan.travellerCount,
      interests: params.plan.interests.slice(0, 9),
      cities: params.plan.cities.slice(0, 15),
      days: params.plan.days.slice(0, 30),
      pace: params.plan.pace,
      travelMode: params.plan.travelMode,
      includeNotes: params.includeNotes,
      notes: params.includeNotes && params.plan.notes ? params.plan.notes.slice(0, 1500) : undefined,
      lastRouteSummary: params.plan.lastRouteSummary ?? null,
      active: true,
      expiresAt: expiresAtTs,
      sourceAttribution: params.plan.sourceAttribution,
      updatedAt: serverTimestamp(),
    });

    if (existing.exists()) {
      await updateDoc(shareRef, snapshot);
    } else {
      await setDoc(shareRef, {
        ...snapshot,
        createdAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, 'tripPlans', params.plan.id), {
      activeShareId: shareId,
      updatedAt: serverTimestamp(),
    });

    const after = await getDoc(shareRef);
    return mapSharedDoc(shareId, after.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `sharedItineraries/${shareId}`);
  }
}

export async function setSharedItineraryActive(
  shareId: string,
  active: boolean
): Promise<SharedItineraryRecord> {
  requireVerifiedUser();
  const shareRef = doc(db, 'sharedItineraries', shareId);
  try {
    await updateDoc(shareRef, {
      active,
      updatedAt: serverTimestamp(),
    });
    const after = await getDoc(shareRef);
    return mapSharedDoc(shareId, after.data() as Record<string, unknown>);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `sharedItineraries/${shareId}`);
  }
}

export async function getSharedItineraryById(
  shareId: string
): Promise<SharedItineraryRecord | null> {
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(shareId)) {
    return null;
  }
  try {
    const snap = await getDoc(doc(db, 'sharedItineraries', shareId));
    if (!snap.exists()) return null;
    const mapped = mapSharedDoc(snap.id, snap.data() as Record<string, unknown>);
    if (!mapped.active) return null;
    if (mapped.expiresAt && Date.parse(mapped.expiresAt) <= Date.now()) {
      return null;
    }
    return mapped;
  } catch {
    // Permission denied / revoked / missing share link returns null cleanly
    return null;
  }
}

export async function getMyShareForPlan(shareId: string): Promise<SharedItineraryRecord | null> {
  const user = auth.currentUser;
  if (!user || !shareId || !/^[a-zA-Z0-9_-]{16,128}$/.test(shareId)) return null;
  try {
    const snap = await getDoc(doc(db, 'sharedItineraries', shareId));
    if (!snap.exists()) return null;
    return mapSharedDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch {
    return null;
  }
}
