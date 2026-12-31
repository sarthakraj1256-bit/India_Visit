import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/src/lib/firebase', () => ({
  auth: { currentUser: null },
  db: {},
}));

import {
  buildPersonalisedGuidance,
  buildSafeFirestorePayload,
  draftToProfile,
  findForbiddenSensitiveKey,
  sanitizeStringList,
  validatePreparationProfile,
  validatePreparationStep,
} from '../../src/lib/preparationApi';
import {
  EMPTY_PREPARATION_DRAFT,
  PREP_ALLOWED_KEYS,
  type PreparationDraft,
} from '../../src/types/preparation';

function makeValidDraft(overrides: Partial<PreparationDraft> = {}): PreparationDraft {
  return {
    ...EMPTY_PREPARATION_DRAFT,
    currentStep: 4,
    nationalityCode: 'GB',
    residenceCountryCode: 'GB',
    preferredLanguage: 'en-GB',
    purposeOfVisit: 'tourism',
    arrivalDate: '2027-02-10',
    departureDate: '2027-02-24',
    travellerCount: 2,
    isFirstVisit: true,
    arrivalEntryPoint: 'DEL',
    intendedCities: ['New Delhi', 'Jaipur', 'Udaipur'],
    arrangementsStatus: 'flights_booked',
    accessibilityNeeds: 'Step-free hotel entrance where possible',
    dietaryNeeds: 'Vegetarian',
    preparationNotes: 'Bring comfortable walking shoes for forts.',
    consentAccepted: true,
    ...overrides,
  };
}

describe('Traveller Information Centre 2.0 — Phase 1 Onboarding & Rules', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('validates Step 1 basic travel information strictly', () => {
    expect(Object.keys(validatePreparationStep(1, EMPTY_PREPARATION_DRAFT))).toEqual(
      expect.arrayContaining(['nationalityCode', 'residenceCountryCode'])
    );
    expect(
      validatePreparationStep(
        1,
        makeValidDraft({ nationalityCode: 'US', residenceCountryCode: 'FR', preferredLanguage: 'fr-FR' })
      )
    ).toEqual({});
    expect(validatePreparationStep(1, makeValidDraft({ nationalityCode: 'USA' }))).toHaveProperty(
      'nationalityCode'
    );
  });

  it('validates Step 2 real calendar dates, ordering, traveller bounds, and first-visit flag', () => {
    const valid = validatePreparationStep(2, makeValidDraft());
    expect(valid).toEqual({});

    const fakeLeapDate = validatePreparationStep(2, makeValidDraft({ arrivalDate: '2026-02-31' }));
    expect(fakeLeapDate).toHaveProperty('arrivalDate');

    const invertedDates = validatePreparationStep(
      2,
      makeValidDraft({ arrivalDate: '2027-03-10', departureDate: '2027-03-01' })
    );
    expect(invertedDates).toHaveProperty('departureDate');

    expect(validatePreparationStep(2, makeValidDraft({ travellerCount: 0 }))).toHaveProperty(
      'travellerCount'
    );
    expect(validatePreparationStep(2, makeValidDraft({ travellerCount: 21 }))).toHaveProperty(
      'travellerCount'
    );
    expect(validatePreparationStep(2, makeValidDraft({ isFirstVisit: null }))).toHaveProperty(
      'isFirstVisit'
    );
  });

  it('allows skipping optional Step 3 and Step 4 fields while requiring consent', () => {
    const minimal = makeValidDraft({
      arrivalEntryPoint: 'UNDECIDED',
      intendedCities: [],
      arrangementsStatus: '',
      accessibilityNeeds: '',
      dietaryNeeds: '',
      preparationNotes: '',
      consentAccepted: true,
    });
    expect(validatePreparationProfile(minimal)).toEqual({});

    const noConsent = validatePreparationStep(4, { ...minimal, consentAccepted: false });
    expect(noConsent).toHaveProperty('consentAccepted');

    const tooManyCities = validatePreparationStep(
      3,
      makeValidDraft({
        intendedCities: Array.from({ length: 16 }, (_, i) => `City ${i + 1}`),
      })
    );
    expect(tooManyCities).toHaveProperty('intendedCities');
  });

  it('sanitizes city lists and blocks passport numbers or credential keys', () => {
    expect(sanitizeStringList(['Jaipur', ' jaipur ', 'A', 'Kochi'], 15, 60)).toEqual([
      'Jaipur',
      'Kochi',
    ]);

    expect(findForbiddenSensitiveKey({ passportNumber: 'X1234567' })).toBe('passportNumber');
    expect(findForbiddenSensitiveKey({ passport_no: 'AB99' })).toBe('passport_no');
    expect(findForbiddenSensitiveKey({ visaPassword: 'secret' })).toBe('visaPassword');
    expect(findForbiddenSensitiveKey({ nationalityCode: 'GB', arrivalDate: '2027-01-10' })).toBeNull();

    const profile = draftToProfile(makeValidDraft(), 'uid_test_123');
    expect(() =>
      buildSafeFirestorePayload(
        {
          ...(profile as unknown as Record<string, unknown>),
          passportNumber: '123',
        } as unknown as typeof profile,
        'uid_test_123',
        false
      )
    ).toThrow(/never allowed/i);

    const safePayload = buildSafeFirestorePayload(profile, 'uid_test_123', false);
    const allowedSet = new Set<string>(PREP_ALLOWED_KEYS);
    for (const key of Object.keys(safePayload)) {
      expect(allowedSet.has(key)).toBe(true);
    }
  });

  it('builds neutral personalised guidance without eligibility decisions or fabricated guarantees', () => {
    const profile = draftToProfile(
      makeValidDraft({
        purposeOfVisit: 'medical',
        arrivalEntryPoint: 'LAND_ICP',
        isFirstVisit: true,
        accessibilityNeeds: 'Wheelchair assistance',
        dietaryNeeds: 'Vegetarian',
      }),
      'guest'
    );

    const guidance = buildPersonalisedGuidance(profile, undefined, '2027-01-31');
    expect(guidance.daysUntilArrival).toBe(10);
    expect(guidance.tripLengthDays).toBe(15);
    expect(guidance.relevantVisaEntries.some((e) => e.id === 'visa_cat_emedical')).toBe(true);
    expect(guidance.checklist.some((i) => i.id === 'entry_land_icp')).toBe(true);
    expect(guidance.checklist.some((i) => i.id === 'first_visit_airport')).toBe(true);
    expect(guidance.checklist.some((i) => i.id === 'pref_accessibility')).toBe(true);
    expect(guidance.checklist.some((i) => i.id === 'pref_dietary')).toBe(true);
    expect(guidance.emergencyEntries.some((e) => e.contactNumber === '112')).toBe(true);

    // Ensure no eligibility determination / approval guarantee phrases exist in checklist items
    const combinedText = guidance.checklist.map((i) => i.label).join(' ').toLowerCase();
    expect(combinedText).not.toMatch(/you are eligible|guaranteed approval|we approve/i);
  });

  it('enforces strict owner isolation and mirrored schema in firestore.rules', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const mirroredRules = fs.readFileSync(
      path.resolve(process.cwd(), 'firebase/firestore.rules'),
      'utf8'
    );
    expect(rules).toEqual(mirroredRules);

    const block =
      rules.match(/match \/travellerPreparationProfiles\/\{uid\}[\s\S]*?\n    \}/)?.[0] ?? '';
    expect(block).toContain('allow get: if isValidId(uid) && isSignedIn() && request.auth.uid == uid;');
    expect(block).toContain('allow list: if isAdmin();');
    expect(block).toContain('allow create: if isValidId(uid) && isVerified() && request.auth.uid == uid');
    expect(block).toContain('allow update: if isValidId(uid) && isVerified() && request.auth.uid == uid');
    expect(block).toContain('allow delete: if isValidId(uid) && isVerified() && request.auth.uid == uid;');
    expect(rules).toContain('function isValidTravellerPreparationProfile(data, uid)');
    expect(rules).toContain('data.departureDate >= data.arrivalDate');
    expect(rules).not.toMatch(/isValidTravellerPreparationProfile[\s\S]*?passportNumber/);
  });
});
