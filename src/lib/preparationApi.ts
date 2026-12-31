import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import { BASELINE_INFO_ENTRIES, INFO_BASELINE_REVIEWED_DATE } from '@/src/data/infoCenterBaseline';
import { isValidRealCalendarDate } from '@/src/data/tripPlannerCatalog';
import type { TravellerInfoEntry } from '@/src/types/infoCenter';
import {
  ARRANGEMENTS_STATUS_OPTIONS,
  EMPTY_PREPARATION_DRAFT,
  FORBIDDEN_SENSITIVE_KEYS,
  PREP_ALLOWED_KEYS,
  PREP_FIELD_LIMITS,
  PURPOSE_BY_ID,
  PURPOSE_OF_VISIT_OPTIONS,
  type ArrangementsStatus,
  type PreparationDraft,
  type PurposeOfVisit,
  type TravellerPreparationProfile,
} from '@/src/types/preparation';

export const PREP_PROFILE_STORAGE_KEY = 'india-visit:prep-profile:v1';
export const PREP_DRAFT_STORAGE_KEY = 'india-visit:prep-draft:v1';

const COUNTRY_CODE_RE = /^[A-Z]{2}$/;
const VALID_PURPOSES = new Set<string>(PURPOSE_OF_VISIT_OPTIONS.map((p) => p.id));
const VALID_ARRANGEMENTS = new Set<string>(ARRANGEMENTS_STATUS_OPTIONS.map((a) => a.id));

function toIsoString(val: unknown, fallback = ''): string {
  if (!val) return fallback;
  if (typeof val === 'string') return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (
    typeof val === 'object' &&
    'toDate' in val &&
    typeof (val as { toDate?: () => Date }).toDate === 'function'
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return fallback;
}

/**
 * Rejects any payload containing keys resembling passport numbers, scans,
 * payment cards, bank accounts, or government portal credentials.
 */
export function findForbiddenSensitiveKey(obj: Record<string, unknown>): string | null {
  const keys = Object.keys(obj);
  for (const key of keys) {
    const normalized = key.toLowerCase();
    for (const forbidden of FORBIDDEN_SENSITIVE_KEYS) {
      if (normalized === forbidden.toLowerCase()) {
        return key;
      }
    }
    if (
      normalized.includes('passportnumber') ||
      normalized.includes('passport_no') ||
      normalized.includes('passportscan') ||
      normalized.includes('visapassword')
    ) {
      return key;
    }
  }
  return null;
}

export function sanitizeStringList(values: string[], maxItems: number, maxLen: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const clean = raw.trim().slice(0, maxLen);
    if (clean.length < PREP_FIELD_LIMITS.cityNameMin) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export type StepValidationErrors = Record<string, string>;

export function validatePreparationStep(
  step: 1 | 2 | 3 | 4,
  draft: PreparationDraft
): StepValidationErrors {
  const errors: StepValidationErrors = {};

  if (step === 1) {
    const nat = draft.nationalityCode.trim().toUpperCase();
    const res = draft.residenceCountryCode.trim().toUpperCase();
    const lang = draft.preferredLanguage.trim();

    if (!COUNTRY_CODE_RE.test(nat)) {
      errors.nationalityCode = 'Please select your nationality.';
    }
    if (!COUNTRY_CODE_RE.test(res)) {
      errors.residenceCountryCode = 'Please select your country of residence.';
    }
    if (lang.length < PREP_FIELD_LIMITS.languageMin || lang.length > PREP_FIELD_LIMITS.languageMax) {
      errors.preferredLanguage = 'Please select your preferred language.';
    }
  }

  if (step === 2) {
    if (!VALID_PURPOSES.has(draft.purposeOfVisit)) {
      errors.purposeOfVisit = 'Please select your main purpose of visit.';
    }
    if (!draft.arrivalDate || !isValidRealCalendarDate(draft.arrivalDate)) {
      errors.arrivalDate = 'Please enter a valid arrival date (YYYY-MM-DD).';
    }
    if (!draft.departureDate || !isValidRealCalendarDate(draft.departureDate)) {
      errors.departureDate = 'Please enter a valid departure date (YYYY-MM-DD).';
    }
    if (
      draft.arrivalDate &&
      draft.departureDate &&
      isValidRealCalendarDate(draft.arrivalDate) &&
      isValidRealCalendarDate(draft.departureDate) &&
      draft.departureDate < draft.arrivalDate
    ) {
      errors.departureDate = 'Departure date must be on or after your arrival date.';
    }
    if (
      !Number.isInteger(draft.travellerCount) ||
      draft.travellerCount < PREP_FIELD_LIMITS.travellerMin ||
      draft.travellerCount > PREP_FIELD_LIMITS.travellerMax
    ) {
      errors.travellerCount = `Enter a whole number between ${PREP_FIELD_LIMITS.travellerMin} and ${PREP_FIELD_LIMITS.travellerMax}.`;
    }
    if (draft.isFirstVisit === null) {
      errors.isFirstVisit = 'Please indicate whether this is your first visit to India.';
    }
  }

  if (step === 3) {
    const entry = draft.arrivalEntryPoint.trim();
    if (entry.length < PREP_FIELD_LIMITS.entryPointMin || entry.length > PREP_FIELD_LIMITS.entryPointMax) {
      errors.arrivalEntryPoint = 'Please select an expected arrival point (or choose "Not decided yet").';
    }
    if (draft.intendedCities.length > PREP_FIELD_LIMITS.maxIntendedCities) {
      errors.intendedCities = `Select up to ${PREP_FIELD_LIMITS.maxIntendedCities} intended destination cities.`;
    }
    if (draft.arrangementsStatus && !VALID_ARRANGEMENTS.has(draft.arrangementsStatus)) {
      errors.arrangementsStatus = 'Please select a valid travel arrangements option.';
    }
  }

  if (step === 4) {
    if (draft.accessibilityNeeds.length > PREP_FIELD_LIMITS.accessibilityMax) {
      errors.accessibilityNeeds = `Keep accessibility notes to ${PREP_FIELD_LIMITS.accessibilityMax} characters or fewer.`;
    }
    if (draft.dietaryNeeds.length > PREP_FIELD_LIMITS.dietaryMax) {
      errors.dietaryNeeds = `Keep dietary notes to ${PREP_FIELD_LIMITS.dietaryMax} characters or fewer.`;
    }
    if (draft.preparationNotes.length > PREP_FIELD_LIMITS.notesMax) {
      errors.preparationNotes = `Keep additional notes to ${PREP_FIELD_LIMITS.notesMax} characters or fewer.`;
    }
    if (!draft.consentAccepted) {
      errors.consentAccepted =
        'Please acknowledge how your preparation preferences are stored before completing setup.';
    }
  }

  return errors;
}

export function validatePreparationProfile(draft: PreparationDraft): StepValidationErrors {
  return {
    ...validatePreparationStep(1, draft),
    ...validatePreparationStep(2, draft),
    ...validatePreparationStep(3, draft),
    ...validatePreparationStep(4, draft),
  };
}

export function draftToProfile(
  draft: PreparationDraft,
  uid: string,
  existingConsentAt?: string
): TravellerPreparationProfile {
  const nowIso = new Date().toISOString();
  const profile: TravellerPreparationProfile = {
    uid,
    nationalityCode: draft.nationalityCode.trim().toUpperCase(),
    residenceCountryCode: draft.residenceCountryCode.trim().toUpperCase(),
    preferredLanguage: draft.preferredLanguage.trim(),
    purposeOfVisit: draft.purposeOfVisit,
    arrivalDate: draft.arrivalDate.trim(),
    departureDate: draft.departureDate.trim(),
    travellerCount: Math.round(draft.travellerCount),
    isFirstVisit: Boolean(draft.isFirstVisit),
    arrivalEntryPoint: draft.arrivalEntryPoint.trim(),
    intendedCities: sanitizeStringList(
      draft.intendedCities,
      PREP_FIELD_LIMITS.maxIntendedCities,
      PREP_FIELD_LIMITS.cityNameMax
    ),
    consentAcceptedAt: existingConsentAt || nowIso,
    updatedAt: nowIso,
  };

  if (draft.arrangementsStatus && VALID_ARRANGEMENTS.has(draft.arrangementsStatus)) {
    profile.arrangementsStatus = draft.arrangementsStatus as ArrangementsStatus;
  }
  const accessibility = draft.accessibilityNeeds.trim().slice(0, PREP_FIELD_LIMITS.accessibilityMax);
  if (accessibility) profile.accessibilityNeeds = accessibility;

  const dietary = draft.dietaryNeeds.trim().slice(0, PREP_FIELD_LIMITS.dietaryMax);
  if (dietary) profile.dietaryNeeds = dietary;

  const notes = draft.preparationNotes.trim().slice(0, PREP_FIELD_LIMITS.notesMax);
  if (notes) profile.preparationNotes = notes;

  return profile;
}

export function profileToDraft(profile: TravellerPreparationProfile): PreparationDraft {
  return {
    currentStep: 1,
    nationalityCode: profile.nationalityCode,
    residenceCountryCode: profile.residenceCountryCode,
    preferredLanguage: profile.preferredLanguage,
    purposeOfVisit: profile.purposeOfVisit,
    arrivalDate: profile.arrivalDate,
    departureDate: profile.departureDate,
    travellerCount: profile.travellerCount,
    isFirstVisit: profile.isFirstVisit,
    arrivalEntryPoint: profile.arrivalEntryPoint,
    intendedCities: [...profile.intendedCities],
    arrangementsStatus: profile.arrangementsStatus ?? '',
    accessibilityNeeds: profile.accessibilityNeeds ?? '',
    dietaryNeeds: profile.dietaryNeeds ?? '',
    preparationNotes: profile.preparationNotes ?? '',
    consentAccepted: true,
    savedAt: profile.updatedAt,
  };
}

/**
 * Ensures only allowed non-sensitive keys are sent to Firestore or persisted locally.
 */
export function buildSafeFirestorePayload(
  profile: TravellerPreparationProfile,
  uid: string,
  isUpdate: boolean,
  existingConsentAt?: unknown
): Record<string, unknown> {
  const forbidden = findForbiddenSensitiveKey(profile as unknown as Record<string, unknown>);
  if (forbidden) {
    throw new Error(`Sensitive field "${forbidden}" is never allowed in preparation profiles.`);
  }

  const allowed = new Set<string>(PREP_ALLOWED_KEYS);
  const payload: Record<string, unknown> = {
    uid,
    nationalityCode: profile.nationalityCode,
    residenceCountryCode: profile.residenceCountryCode,
    preferredLanguage: profile.preferredLanguage,
    purposeOfVisit: profile.purposeOfVisit,
    arrivalDate: profile.arrivalDate,
    departureDate: profile.departureDate,
    travellerCount: profile.travellerCount,
    isFirstVisit: profile.isFirstVisit,
    arrivalEntryPoint: profile.arrivalEntryPoint,
    intendedCities: profile.intendedCities,
    consentAcceptedAt: isUpdate && existingConsentAt ? existingConsentAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (profile.arrangementsStatus) payload.arrangementsStatus = profile.arrangementsStatus;
  if (profile.accessibilityNeeds) payload.accessibilityNeeds = profile.accessibilityNeeds;
  if (profile.dietaryNeeds) payload.dietaryNeeds = profile.dietaryNeeds;
  if (profile.preparationNotes) payload.preparationNotes = profile.preparationNotes;

  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) {
      delete payload[key];
    }
  }
  return payload;
}

// ── Local Storage (Guest & Resume Draft) ───────────────────────────────────

export function loadLocalDraft(): PreparationDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PREP_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PreparationDraft>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (findForbiddenSensitiveKey(parsed as Record<string, unknown>)) return null;
    const step = parsed.currentStep;
    return {
      ...EMPTY_PREPARATION_DRAFT,
      ...parsed,
      currentStep: step === 1 || step === 2 || step === 3 || step === 4 ? step : 1,
      travellerCount:
        typeof parsed.travellerCount === 'number' && Number.isFinite(parsed.travellerCount)
          ? Math.min(PREP_FIELD_LIMITS.travellerMax, Math.max(PREP_FIELD_LIMITS.travellerMin, Math.round(parsed.travellerCount)))
          : 1,
      intendedCities: Array.isArray(parsed.intendedCities)
        ? sanitizeStringList(
            parsed.intendedCities.filter((c): c is string => typeof c === 'string'),
            PREP_FIELD_LIMITS.maxIntendedCities,
            PREP_FIELD_LIMITS.cityNameMax
          )
        : [],
    };
  } catch {
    return null;
  }
}

export function saveLocalDraft(draft: PreparationDraft): void {
  if (typeof window === 'undefined') return;
  try {
    const safe: PreparationDraft = {
      ...draft,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(PREP_DRAFT_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // Ignore storage quota / private-browsing errors
  }
}

export function clearLocalDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PREP_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadLocalPreparationProfile(): TravellerPreparationProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PREP_PROFILE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (findForbiddenSensitiveKey(parsed)) return null;
    return mapPreparationDoc(String(parsed.uid ?? 'guest'), parsed);
  } catch {
    return null;
  }
}

export function saveLocalPreparationProfile(profile: TravellerPreparationProfile): void {
  if (typeof window === 'undefined') return;
  try {
    const forbidden = findForbiddenSensitiveKey(profile as unknown as Record<string, unknown>);
    if (forbidden) return;
    window.localStorage.setItem(PREP_PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors
  }
}

export function clearLocalPreparationProfile(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(PREP_PROFILE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function mapPreparationDoc(uid: string, raw: Record<string, unknown>): TravellerPreparationProfile {
  const purposeRaw = String(raw.purposeOfVisit ?? 'other');
  const purposeOfVisit: PurposeOfVisit = VALID_PURPOSES.has(purposeRaw)
    ? (purposeRaw as PurposeOfVisit)
    : 'other';

  const arrRaw = typeof raw.arrangementsStatus === 'string' ? raw.arrangementsStatus : '';
  const arrangementsStatus = VALID_ARRANGEMENTS.has(arrRaw)
    ? (arrRaw as ArrangementsStatus)
    : undefined;

  return {
    uid,
    nationalityCode: String(raw.nationalityCode ?? '').toUpperCase().slice(0, 2),
    residenceCountryCode: String(raw.residenceCountryCode ?? '').toUpperCase().slice(0, 2),
    preferredLanguage: String(raw.preferredLanguage ?? 'en-US').slice(0, PREP_FIELD_LIMITS.languageMax),
    purposeOfVisit,
    arrivalDate: String(raw.arrivalDate ?? ''),
    departureDate: String(raw.departureDate ?? ''),
    travellerCount:
      typeof raw.travellerCount === 'number' && Number.isInteger(raw.travellerCount)
        ? Math.min(PREP_FIELD_LIMITS.travellerMax, Math.max(PREP_FIELD_LIMITS.travellerMin, raw.travellerCount))
        : 1,
    isFirstVisit: Boolean(raw.isFirstVisit),
    arrivalEntryPoint: String(raw.arrivalEntryPoint ?? 'UNDECIDED').slice(0, PREP_FIELD_LIMITS.entryPointMax),
    intendedCities: Array.isArray(raw.intendedCities)
      ? sanitizeStringList(
          raw.intendedCities.filter((c): c is string => typeof c === 'string'),
          PREP_FIELD_LIMITS.maxIntendedCities,
          PREP_FIELD_LIMITS.cityNameMax
        )
      : [],
    arrangementsStatus,
    accessibilityNeeds:
      typeof raw.accessibilityNeeds === 'string' && raw.accessibilityNeeds.trim()
        ? raw.accessibilityNeeds.trim().slice(0, PREP_FIELD_LIMITS.accessibilityMax)
        : undefined,
    dietaryNeeds:
      typeof raw.dietaryNeeds === 'string' && raw.dietaryNeeds.trim()
        ? raw.dietaryNeeds.trim().slice(0, PREP_FIELD_LIMITS.dietaryMax)
        : undefined,
    preparationNotes:
      typeof raw.preparationNotes === 'string' && raw.preparationNotes.trim()
        ? raw.preparationNotes.trim().slice(0, PREP_FIELD_LIMITS.notesMax)
        : undefined,
    consentAcceptedAt: toIsoString(raw.consentAcceptedAt),
    updatedAt: toIsoString(raw.updatedAt),
  };
}

// ── Authenticated Cloud Persistence (with graceful local fallback) ─────────

export type PersistenceSource = 'firestore' | 'local';

export interface LoadPreparationResult {
  profile: TravellerPreparationProfile | null;
  source: PersistenceSource;
  syncNotice?: string;
}

/**
 * Loads the signed-in user's preparation profile from Firestore (owner-only).
 * Gracefully falls back to localStorage for guests or when Firestore rules for
 * travellerPreparationProfiles have not yet been deployed.
 */
export async function loadPreparationProfile(): Promise<LoadPreparationResult> {
  const current = auth.currentUser;
  const localProfile = loadLocalPreparationProfile();

  if (!current) {
    return { profile: localProfile, source: 'local' };
  }

  try {
    const snap = await getDoc(doc(db, 'travellerPreparationProfiles', current.uid));
    if (snap.exists()) {
      const remote = mapPreparationDoc(current.uid, snap.data() as Record<string, unknown>);
      saveLocalPreparationProfile(remote);
      return { profile: remote, source: 'firestore' };
    }
    return { profile: localProfile, source: localProfile ? 'local' : 'firestore' };
  } catch {
    return {
      profile: localProfile,
      source: 'local',
      syncNotice:
        'Cloud sync is pending security-rule deployment. Your preparation profile is saved privately in this browser.',
    };
  }
}

/**
 * Non-destructive prefill reader from existing /travellerProfiles/{uid}
 * (does NOT duplicate phone, emergency contact, passport country, or saved IDs).
 */
export async function loadPortalPrefillForOnboarding(): Promise<Partial<PreparationDraft> | null> {
  const current = auth.currentUser;
  if (!current) return null;
  try {
    const snap = await getDoc(doc(db, 'travellerProfiles', current.uid));
    if (!snap.exists()) return null;
    const raw = snap.data() as Record<string, unknown>;
    const prefill: Partial<PreparationDraft> = {};
    if (typeof raw.nationalityCode === 'string' && COUNTRY_CODE_RE.test(raw.nationalityCode)) {
      prefill.nationalityCode = raw.nationalityCode;
    }
    if (typeof raw.plannedTravelStart === 'string' && isValidRealCalendarDate(raw.plannedTravelStart)) {
      prefill.arrivalDate = raw.plannedTravelStart;
    }
    if (typeof raw.plannedTravelEnd === 'string' && isValidRealCalendarDate(raw.plannedTravelEnd)) {
      prefill.departureDate = raw.plannedTravelEnd;
    }
    if (
      typeof raw.defaultTravellerCount === 'number' &&
      Number.isInteger(raw.defaultTravellerCount) &&
      raw.defaultTravellerCount >= PREP_FIELD_LIMITS.travellerMin &&
      raw.defaultTravellerCount <= PREP_FIELD_LIMITS.travellerMax
    ) {
      prefill.travellerCount = raw.defaultTravellerCount;
    }
    if (typeof raw.dietaryNotes === 'string' && raw.dietaryNotes.trim()) {
      prefill.dietaryNeeds = raw.dietaryNotes.trim().slice(0, PREP_FIELD_LIMITS.dietaryMax);
    }
    if (typeof raw.accessibilityNotes === 'string' && raw.accessibilityNotes.trim()) {
      prefill.accessibilityNeeds = raw.accessibilityNotes.trim().slice(0, PREP_FIELD_LIMITS.accessibilityMax);
    }
    return Object.keys(prefill).length > 0 ? prefill : null;
  } catch {
    return null;
  }
}

export interface SavePreparationResult {
  profile: TravellerPreparationProfile;
  source: PersistenceSource;
  syncNotice?: string;
}

export async function savePreparationProfile(
  draft: PreparationDraft,
  existingProfile: TravellerPreparationProfile | null
): Promise<SavePreparationResult> {
  const errors = validatePreparationProfile(draft);
  const firstError = Object.values(errors)[0];
  if (firstError) {
    throw new Error(firstError);
  }

  const current = auth.currentUser;
  const uid = current?.uid ?? 'guest';
  const profile = draftToProfile(draft, uid, existingProfile?.consentAcceptedAt);

  // Always keep local copy updated and clear in-progress draft
  saveLocalPreparationProfile(profile);
  clearLocalDraft();

  if (!current || !current.emailVerified) {
    return {
      profile,
      source: 'local',
      syncNotice: current
        ? 'Verify your email address to sync this preparation profile to your account. Saved privately in this browser.'
        : 'Saved privately in this browser. Sign in with a verified account anytime to sync across devices.',
    };
  }

  try {
    const ref = doc(db, 'travellerPreparationProfiles', current.uid);
    const snap = await getDoc(ref);
    const payload = buildSafeFirestorePayload(
      profile,
      current.uid,
      snap.exists(),
      snap.exists() ? snap.data().consentAcceptedAt : undefined
    );
    await setDoc(ref, payload);
    return { profile, source: 'firestore' };
  } catch {
    return {
      profile,
      source: 'local',
      syncNotice:
        'Saved privately in this browser. Account cloud sync will activate once updated security rules are deployed.',
    };
  }
}

export async function deletePreparationProfile(): Promise<{ clearedCloud: boolean }> {
  clearLocalPreparationProfile();
  clearLocalDraft();

  const current = auth.currentUser;
  if (!current || !current.emailVerified) {
    return { clearedCloud: false };
  }

  try {
    await deleteDoc(doc(db, 'travellerPreparationProfiles', current.uid));
    return { clearedCloud: true };
  } catch {
    return { clearedCloud: false };
  }
}

// ── Neutral Personalised Guidance Mapping (NO Eligibility Decisions!) ──────

export interface PersonalisedChecklistItem {
  id: string;
  label: string;
  group: 'Documents & Entry' | 'Health & Safety' | 'Logistics & Customs' | 'Accessibility & Comfort';
  sourceName: string;
  sourceUrl: string;
}

export interface PersonalisedGuidanceBundle {
  purposeLabel: string;
  relevantVisaEntries: TravellerInfoEntry[];
  officialLinks: TravellerInfoEntry[];
  emergencyEntries: TravellerInfoEntry[];
  checklist: PersonalisedChecklistItem[];
  daysUntilArrival: number | null;
  tripLengthDays: number | null;
  lastReviewedDate: string;
}

export function buildPersonalisedGuidance(
  profile: TravellerPreparationProfile,
  allEntries: TravellerInfoEntry[] = BASELINE_INFO_ENTRIES,
  todayIso?: string
): PersonalisedGuidanceBundle {
  const pool = allEntries.length > 0 ? allEntries : BASELINE_INFO_ENTRIES;
  const purposeMeta = PURPOSE_BY_ID[profile.purposeOfVisit] ?? PURPOSE_BY_ID.other;

  // Select relevant informational visa & entry entries strictly for orientation (never eligibility)
  const preferredIds = new Set(purposeMeta.relatedBaselineIds);
  let relevantVisaEntries = pool.filter((e) => preferredIds.has(e.id));
  if (relevantVisaEntries.length === 0) {
    relevantVisaEntries = pool
      .filter((e) => e.section === 'visa_overview' || e.section === 'visa_categories')
      .slice(0, 3);
  }

  const officialLinks = pool.filter((e) => e.section === 'official_links');
  const emergencyEntries = pool.filter((e) => e.section === 'emergency');

  // Dynamic preparation checklist built strictly from verified official guidance & traveller preferences
  const checklist: PersonalisedChecklistItem[] = [
    {
      id: 'core_passport_selfcheck',
      label:
        'Self-check that your passport has at least 6 months validity from arrival and 2 blank pages (do not enter passport numbers online unnecessarily)',
      group: 'Documents & Entry',
      sourceName: 'Indian e-Visa Portal (GoI)',
      sourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    },
    {
      id: 'core_verify_category',
      label: `Review official requirements for "${purposeMeta.label}" on indianvisaonline.gov.in for your nationality`,
      group: 'Documents & Entry',
      sourceName: 'Indian Visa Online (MHA)',
      sourceUrl: 'https://indianvisaonline.gov.in/',
    },
    {
      id: 'core_eta_print',
      label: 'Keep printed copies of your approved visa / ETA and first accommodation address ready for arrival',
      group: 'Documents & Entry',
      sourceName: 'Bureau of Immigration',
      sourceUrl: 'https://boi.gov.in/',
    },
    {
      id: 'core_earrival',
      label: 'Check whether you need to submit the digital e-Arrival Card within 72 hours prior to landing',
      group: 'Documents & Entry',
      sourceName: 'Indian Visa Online / BoI',
      sourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    },
  ];

  if (profile.arrivalEntryPoint === 'LAND_ICP') {
    checklist.push({
      id: 'entry_land_icp',
      label:
        'Verify your planned land border crossing is an authorized Immigration Check Post (ICP) for your specific visa type',
      group: 'Documents & Entry',
      sourceName: 'Bureau of Immigration',
      sourceUrl: 'https://boi.gov.in/',
    });
  } else if (profile.arrivalEntryPoint === 'SEAPORT') {
    checklist.push({
      id: 'entry_seaport',
      label: 'Confirm your cruise terminal or seaport is listed on the official authorized e-Visa entry port list',
      group: 'Documents & Entry',
      sourceName: 'Indian e-Visa Portal (GoI)',
      sourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    });
  }

  if (profile.isFirstVisit) {
    checklist.push({
      id: 'first_visit_airport',
      label: 'Review the Airport Arrival Step-by-Step Guide (immigration counters, Green/Red Channel, authorized taxis)',
      group: 'Logistics & Customs',
      sourceName: 'Bureau of Immigration & CBIC',
      sourceUrl: 'https://boi.gov.in/',
    });
  }

  checklist.push(
    {
      id: 'logistics_customs',
      label:
        'Review CBIC baggage allowances (₹25,000 tourist of foreign origin / ₹75,000 resident & non-tourist; no pooling) and restricted items',
      group: 'Logistics & Customs',
      sourceName: 'CBIC Customs Guide',
      sourceUrl: 'https://www.cbic.gov.in/',
    },
    {
      id: 'logistics_currency',
      label:
        'Check RBI / FEMA currency limits (INR notes ≤ ₹25,000; CDF required over US$ 10,000 aggregate or US$ 5,000 cash notes alone)',
      group: 'Logistics & Customs',
      sourceName: 'Reserve Bank of India',
      sourceUrl: 'https://www.rbi.org.in/',
    },
    {
      id: 'safety_insurance',
      label: 'Arrange international travel and medical insurance covering your full trip dates',
      group: 'Health & Safety',
      sourceName: 'Incredible India Visitor Guidance',
      sourceUrl: 'https://www.incredibleindia.gov.in/',
    },
    {
      id: 'safety_prescriptions',
      label: 'Carry personal medications in original packaging with prescriptions; check restricted substance rules',
      group: 'Health & Safety',
      sourceName: 'CBIC Customs Guide',
      sourceUrl: 'https://www.cbic.gov.in/',
    },
    {
      id: 'safety_contacts',
      label: 'Save offline copies of emergency numbers (112, 1800-11-1363 / 1363, 1930) and your home embassy contact',
      group: 'Health & Safety',
      sourceName: 'ERSS (112.gov.in)',
      sourceUrl: 'https://112.gov.in/',
    }
  );

  if (profile.accessibilityNeeds) {
    checklist.push({
      id: 'pref_accessibility',
      label: 'Confirm step-free airport assistance, airline mobility support, and hotel accessibility ahead of arrival',
      group: 'Accessibility & Comfort',
      sourceName: 'Traveller Preparation Note',
      sourceUrl: 'https://www.incredibleindia.gov.in/',
    });
  }

  if (profile.dietaryNeeds) {
    checklist.push({
      id: 'pref_dietary',
      label: 'Share your noted dietary preferences/allergies with your airline and confirmed stays before travel',
      group: 'Accessibility & Comfort',
      sourceName: 'Traveller Preparation Note',
      sourceUrl: 'https://www.incredibleindia.gov.in/',
    });
  }

  // Neutral day calculations (never implies processing guarantees)
  const refDateStr = todayIso ?? new Date().toISOString().slice(0, 10);
  const refMs = Date.parse(`${refDateStr}T00:00:00Z`);
  const arrMs = Date.parse(`${profile.arrivalDate}T00:00:00Z`);
  const depMs = Date.parse(`${profile.departureDate}T00:00:00Z`);

  const daysUntilArrival = Number.isFinite(arrMs) && Number.isFinite(refMs)
    ? Math.round((arrMs - refMs) / 86_400_000)
    : null;
  const tripLengthDays = Number.isFinite(arrMs) && Number.isFinite(depMs) && depMs >= arrMs
    ? Math.round((depMs - arrMs) / 86_400_000) + 1
    : null;

  const dates = pool
    .map((e) => e.lastReviewedDate)
    .filter((d): d is string => Boolean(d))
    .sort();
  const lastReviewedDate = dates.length > 0 ? dates[dates.length - 1] : INFO_BASELINE_REVIEWED_DATE;

  return {
    purposeLabel: purposeMeta.label,
    relevantVisaEntries,
    officialLinks,
    emergencyEntries,
    checklist,
    daysUntilArrival,
    tripLengthDays,
    lastReviewedDate,
  };
}
