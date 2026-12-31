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
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '@/src/lib/firebase';
import { BASELINE_INFO_ENTRIES } from '@/src/data/infoCenterBaseline';
import {
  FIELD_LIMITS,
  INFO_SECTION_BY_ID,
  type InfoCollectionName,
  type InfoPublishStatus,
  type InfoSectionId,
  type TravellerInfoEntry,
  type TravellerInfoInput,
} from '@/src/types/infoCenter';

const MAX_ITEMS = 50;
const ISO_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const HTTPS_URL_RE = /^https:\/\/[^\s]+$/;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export type EditorRoleState = {
  canEdit: boolean;
  canDelete: boolean;
  role: string | null;
  status: string | null;
  emailVerified: boolean;
};

function isValidRealDate(iso: string): boolean {
  if (!ISO_DATE_RE.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function toIsoDateOrUndefined(val: unknown): string | undefined {
  if (val instanceof Timestamp) return val.toDate().toISOString().slice(0, 10);
  if (typeof val === 'string' && val.trim().length > 0) return val.trim().slice(0, 10);
  if (
    val &&
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
  }
  return undefined;
}

function inferSection(col: InfoCollectionName, keyValue: string, rawSection?: unknown): InfoSectionId {
  if (typeof rawSection === 'string' && rawSection in INFO_SECTION_BY_ID) {
    return rawSection as InfoSectionId;
  }
  const lower = keyValue.toLowerCase();
  if (col === 'visaContent') {
    if (lower.includes('doc')) return 'documents';
    if (lower.includes('entry') || lower.includes('exit')) return 'entry_exit';
    if (lower.includes('gov-') || lower.includes('link')) return 'official_links';
    if (lower.includes('overview')) return 'visa_overview';
    return 'visa_categories';
  }
  if (lower.includes('currency') || lower.includes('fema')) return 'currency';
  if (lower.includes('prep')) return 'preparation';
  if (lower.includes('arrival') || lower.includes('airport')) return 'airport_arrival';
  if (lower.includes('emergency') || lower.includes('helpline')) return 'emergency';
  return 'customs';
}

function mapInfoDoc(
  col: InfoCollectionName,
  id: string,
  raw: Record<string, unknown>
): TravellerInfoEntry {
  const keyField = col === 'visaContent' ? 'countryCode' : 'category';
  const keyValue = String(raw[keyField] ?? '');
  const section = inferSection(col, keyValue, raw.section);
  const status = (raw.status as InfoPublishStatus) ?? 'draft';
  const checklist = Array.isArray(raw.checklistItems)
    ? raw.checklistItems.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : undefined;

  return {
    id,
    collection: col,
    keyValue,
    section,
    title: String(raw.title ?? 'Untitled Entry'),
    summary: String(raw.summary ?? ''),
    details: typeof raw.details === 'string' ? raw.details : undefined,
    officialSourceUrl: String(raw.officialSourceUrl ?? 'https://indianvisaonline.gov.in/'),
    sourceName: typeof raw.sourceName === 'string' ? raw.sourceName : undefined,
    lastReviewedDate:
      typeof raw.lastReviewedDate === 'string' && ISO_DATE_RE.test(raw.lastReviewedDate)
        ? raw.lastReviewedDate
        : toIsoDateOrUndefined(raw.updatedAt),
    checklistItems: checklist && checklist.length > 0 ? checklist : undefined,
    contactNumber: typeof raw.contactNumber === 'string' ? raw.contactNumber : undefined,
    sortOrder: typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder) ? raw.sortOrder : 500,
    disclaimer: typeof raw.disclaimer === 'string' ? raw.disclaimer : undefined,
    status: status === 'published' || status === 'archived' ? status : 'draft',
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
    updatedAt: toIsoDateOrUndefined(raw.updatedAt),
    isBaseline: false,
  };
}

function makeDocId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${cleanPrefix}_${rand}`;
}

export function validateInfoInput(input: TravellerInfoInput): string | null {
  const key = input.keyValue.trim();
  const title = input.title.trim();
  const summary = input.summary.trim();
  const url = input.officialSourceUrl.trim();
  const details = input.details?.trim() ?? '';
  const sourceName = input.sourceName?.trim() ?? '';
  const reviewed = input.lastReviewedDate?.trim() ?? '';
  const contactNumber = input.contactNumber?.trim() ?? '';
  const disclaimer = input.disclaimer?.trim() ?? '';

  if (key.length < FIELD_LIMITS.keyMin || key.length > FIELD_LIMITS.keyMax) {
    return `Category/Country key must be between ${FIELD_LIMITS.keyMin} and ${FIELD_LIMITS.keyMax} characters.`;
  }
  if (title.length < FIELD_LIMITS.titleMin || title.length > FIELD_LIMITS.titleMax) {
    return `Title must be between ${FIELD_LIMITS.titleMin} and ${FIELD_LIMITS.titleMax} characters.`;
  }
  if (summary.length < FIELD_LIMITS.summaryMin || summary.length > FIELD_LIMITS.summaryMax) {
    return `Summary must be between ${FIELD_LIMITS.summaryMin} and ${FIELD_LIMITS.summaryMax} characters.`;
  }
  if (details.length > FIELD_LIMITS.detailsMax) {
    return `Details must be ${FIELD_LIMITS.detailsMax} characters or fewer.`;
  }
  if (
    url.length < FIELD_LIMITS.urlMin ||
    url.length > FIELD_LIMITS.urlMax ||
    !HTTPS_URL_RE.test(url)
  ) {
    return 'Official Source URL must be a valid https:// address.';
  }
  if (
    sourceName.length > 0 &&
    (sourceName.length < FIELD_LIMITS.sourceNameMin || sourceName.length > FIELD_LIMITS.sourceNameMax)
  ) {
    return `Source name must be between ${FIELD_LIMITS.sourceNameMin} and ${FIELD_LIMITS.sourceNameMax} characters.`;
  }
  if (reviewed.length > 0 && !isValidRealDate(reviewed)) {
    return 'Last reviewed date must be a valid calendar date (YYYY-MM-DD).';
  }
  if (
    contactNumber.length > 0 &&
    (contactNumber.length < FIELD_LIMITS.contactNumberMin ||
      contactNumber.length > FIELD_LIMITS.contactNumberMax)
  ) {
    return `Contact number must be between ${FIELD_LIMITS.contactNumberMin} and ${FIELD_LIMITS.contactNumberMax} characters.`;
  }
  if (disclaimer.length > FIELD_LIMITS.disclaimerMax) {
    return `Disclaimer must be ${FIELD_LIMITS.disclaimerMax} characters or fewer.`;
  }
  if (
    !Number.isInteger(input.sortOrder) ||
    input.sortOrder < FIELD_LIMITS.sortOrderMin ||
    input.sortOrder > FIELD_LIMITS.sortOrderMax
  ) {
    return `Sort order must be a whole number between ${FIELD_LIMITS.sortOrderMin} and ${FIELD_LIMITS.sortOrderMax}.`;
  }
  const items = (input.checklistItems ?? []).map((s) => s.trim()).filter(Boolean);
  if (items.length > FIELD_LIMITS.checklistMaxItems) {
    return `Checklist cannot exceed ${FIELD_LIMITS.checklistMaxItems} items.`;
  }
  if (items.some((s) => s.length > FIELD_LIMITS.checklistItemMaxLen)) {
    return `Each checklist item must be ${FIELD_LIMITS.checklistItemMaxLen} characters or fewer.`;
  }
  if (input.id && !SAFE_ID_RE.test(input.id)) {
    return 'Document ID contains invalid characters.';
  }
  return null;
}

/**
 * Checks authoritative editor/admin role from userRoles/{uid} with fallback to users/{uid}
 * to mirror firestore.rules RBAC precedence.
 */
export async function checkEditorAccess(): Promise<EditorRoleState> {
  const user = auth.currentUser;
  if (!user) {
    return { canEdit: false, canDelete: false, role: null, status: null, emailVerified: false };
  }
  try {
    const userSnap = await getDoc(doc(db, 'users', user.uid));
    if (!userSnap.exists()) {
      return {
        canEdit: false,
        canDelete: false,
        role: null,
        status: null,
        emailVerified: Boolean(user.emailVerified),
      };
    }
    const userData = userSnap.data() as Record<string, unknown>;
    const status = typeof userData.status === 'string' ? userData.status : 'active';
    let role = typeof userData.role === 'string' ? userData.role : 'traveller';

    try {
      const roleSnap = await getDoc(doc(db, 'userRoles', user.uid));
      if (roleSnap.exists()) {
        const roleData = roleSnap.data() as Record<string, unknown>;
        if (typeof roleData.role === 'string') {
          role = roleData.role;
        }
      }
    } catch {
      // Fallback to users/{uid}.role if separated userRoles doc is absent
    }

    const isActive = status === 'active';
    const isVerified = Boolean(user.emailVerified);
    const canEdit =
      isActive && isVerified && ['content_editor', 'admin', 'super_admin'].includes(role);
    const canDelete = isActive && isVerified && role === 'super_admin';

    return { canEdit, canDelete, role, status, emailVerified: isVerified };
  } catch {
    return {
      canEdit: false,
      canDelete: false,
      role: null,
      status: null,
      emailVerified: Boolean(user.emailVerified),
    };
  }
}

function sortEntries(entries: TravellerInfoEntry[]): TravellerInfoEntry[] {
  return [...entries].sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.title.localeCompare(b.title);
  });
}

/**
 * Fetches published public entries from Firestore using single-field equality queries
 * bounded with limit(50) — zero composite index dependency, zero unbounded reads.
 * Gracefully falls back to verified official .gov.in baseline entries when Firestore
 * returns empty or is temporarily unreachable.
 */
export async function listPublishedInfoEntries(): Promise<{
  entries: TravellerInfoEntry[];
  source: 'firestore' | 'baseline';
}> {
  try {
    const [visaSnap, customsSnap] = await Promise.all([
      getDocs(query(collection(db, 'visaContent'), where('status', '==', 'published'), limit(MAX_ITEMS))),
      getDocs(query(collection(db, 'customsContent'), where('status', '==', 'published'), limit(MAX_ITEMS))),
    ]);

    const live: TravellerInfoEntry[] = [
      ...visaSnap.docs.map((d) => mapInfoDoc('visaContent', d.id, d.data() as Record<string, unknown>)),
      ...customsSnap.docs.map((d) => mapInfoDoc('customsContent', d.id, d.data() as Record<string, unknown>)),
    ];

    if (live.length === 0) {
      return { entries: sortEntries(BASELINE_INFO_ENTRIES), source: 'baseline' };
    }
    return { entries: sortEntries(live), source: 'firestore' };
  } catch {
    // Public read fallback keeps official travel guidance accessible offline/unauthenticated
    return { entries: sortEntries(BASELINE_INFO_ENTRIES), source: 'baseline' };
  }
}

/**
 * Admin CMS read: loads draft, published, and archived documents (max 50 per collection).
 * Strictly requires content_editor, admin, or super_admin per firestore.rules.
 */
export async function listAllInfoEntriesForAdmin(): Promise<TravellerInfoEntry[]> {
  try {
    const [visaSnap, customsSnap] = await Promise.all([
      getDocs(query(collection(db, 'visaContent'), limit(MAX_ITEMS))),
      getDocs(query(collection(db, 'customsContent'), limit(MAX_ITEMS))),
    ]);
    return sortEntries([
      ...visaSnap.docs.map((d) => mapInfoDoc('visaContent', d.id, d.data() as Record<string, unknown>)),
      ...customsSnap.docs.map((d) => mapInfoDoc('customsContent', d.id, d.data() as Record<string, unknown>)),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'visaContent/customsContent');
  }
}

function buildPayload(
  input: TravellerInfoInput,
  uid: string
): Record<string, unknown> {
  const keyField = input.collection === 'visaContent' ? 'countryCode' : 'category';
  const payload: Record<string, unknown> = {
    [keyField]: input.keyValue.trim(),
    title: input.title.trim(),
    summary: input.summary.trim(),
    officialSourceUrl: input.officialSourceUrl.trim(),
    section: input.section,
    sortOrder: Math.round(input.sortOrder),
    status: input.status,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  };

  const details = input.details?.trim();
  if (details) payload.details = details;

  const sourceName = input.sourceName?.trim();
  if (sourceName) payload.sourceName = sourceName;

  const lastReviewedDate = input.lastReviewedDate?.trim();
  if (lastReviewedDate) payload.lastReviewedDate = lastReviewedDate;

  const items = (input.checklistItems ?? []).map((s) => s.trim()).filter(Boolean).slice(0, FIELD_LIMITS.checklistMaxItems);
  if (items.length > 0) payload.checklistItems = items;

  const contactNumber = input.contactNumber?.trim();
  if (contactNumber) payload.contactNumber = contactNumber;

  const disclaimer = input.disclaimer?.trim();
  if (disclaimer) payload.disclaimer = disclaimer;

  return payload;
}

export async function saveInfoEntry(input: TravellerInfoInput): Promise<TravellerInfoEntry> {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');
  if (!user.emailVerified) throw new Error('Please verify your email address before updating information.');

  const validationError = validateInfoInput(input);
  if (validationError) throw new Error(validationError);

  const docId = input.id && SAFE_ID_RE.test(input.id) ? input.id : makeDocId(input.section);
  const path = `${input.collection}/${docId}`;
  try {
    const payload = buildPayload(input, user.uid);
    await setDoc(doc(db, input.collection, docId), payload);
    return {
      id: docId,
      collection: input.collection,
      keyValue: input.keyValue.trim(),
      section: input.section,
      title: input.title.trim(),
      summary: input.summary.trim(),
      details: input.details?.trim() || undefined,
      officialSourceUrl: input.officialSourceUrl.trim(),
      sourceName: input.sourceName?.trim() || undefined,
      lastReviewedDate: input.lastReviewedDate?.trim() || new Date().toISOString().slice(0, 10),
      checklistItems: (input.checklistItems ?? []).map((s) => s.trim()).filter(Boolean),
      contactNumber: input.contactNumber?.trim() || undefined,
      sortOrder: Math.round(input.sortOrder),
      disclaimer: input.disclaimer?.trim() || undefined,
      status: input.status,
      updatedBy: user.uid,
      updatedAt: new Date().toISOString().slice(0, 10),
      isBaseline: false,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteInfoEntry(col: InfoCollectionName, id: string): Promise<void> {
  if (!SAFE_ID_RE.test(id)) throw new Error('Invalid document ID.');
  try {
    await deleteDoc(doc(db, col, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${col}/${id}`);
  }
}

/**
 * Explicit admin action ONLY (never called automatically on mount).
 * Seeds missing baseline official .gov.in records in Firestore up to the current list.
 */
export async function seedBaselineInfoEntries(): Promise<number> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified editor or admin session required.');
  }

  const existing = await listAllInfoEntriesForAdmin();
  const existingKeys = new Set(existing.map((e) => `${e.collection}:${e.id}`));
  let created = 0;

  for (const item of BASELINE_INFO_ENTRIES) {
    if (existingKeys.has(`${item.collection}:${item.id}`)) continue;
    await saveInfoEntry({
      id: item.id,
      collection: item.collection,
      keyValue: item.keyValue,
      section: item.section,
      title: item.title,
      summary: item.summary,
      details: item.details,
      officialSourceUrl: item.officialSourceUrl,
      sourceName: item.sourceName,
      lastReviewedDate: item.lastReviewedDate,
      checklistItems: item.checklistItems,
      contactNumber: item.contactNumber,
      sortOrder: item.sortOrder,
      disclaimer: item.disclaimer,
      status: item.status,
    });
    created += 1;
  }

  return created;
}
