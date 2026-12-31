export type PurposeOfVisit =
  | 'tourism'
  | 'business'
  | 'medical'
  | 'conference'
  | 'study'
  | 'visiting_family'
  | 'other';

export type ArrangementsStatus =
  | 'exploring'
  | 'flights_booked'
  | 'accommodation_booked'
  | 'fully_planned';

export type EntryPointType = 'airport' | 'land_icp' | 'seaport' | 'undecided';

export interface TravellerPreparationProfile {
  uid: string;
  // Step 1 — Basic travel information
  nationalityCode: string;
  residenceCountryCode: string;
  preferredLanguage: string;
  // Step 2 — Trip information
  purposeOfVisit: PurposeOfVisit;
  arrivalDate: string;
  departureDate: string;
  travellerCount: number;
  isFirstVisit: boolean;
  // Step 3 — Arrival information
  arrivalEntryPoint: string;
  intendedCities: string[];
  arrangementsStatus?: ArrangementsStatus;
  // Step 4 — Preparation preferences (all optional)
  accessibilityNeeds?: string;
  dietaryNeeds?: string;
  preparationNotes?: string;
  // Metadata
  consentAcceptedAt: string;
  updatedAt: string;
}

export interface PreparationDraft {
  currentStep: 1 | 2 | 3 | 4;
  nationalityCode: string;
  residenceCountryCode: string;
  preferredLanguage: string;
  purposeOfVisit: PurposeOfVisit;
  arrivalDate: string;
  departureDate: string;
  travellerCount: number;
  isFirstVisit: boolean | null;
  arrivalEntryPoint: string;
  intendedCities: string[];
  arrangementsStatus: ArrangementsStatus | '';
  accessibilityNeeds: string;
  dietaryNeeds: string;
  preparationNotes: string;
  consentAccepted: boolean;
  savedAt: string;
}

/**
 * Exact volumetric limits synchronized verbatim with firestore.rules and
 * firebase-blueprint.json (TravellerPreparationProfile).
 */
export const PREP_FIELD_LIMITS = {
  countryCodeLen: 2,
  languageMin: 2,
  languageMax: 16,
  travellerMin: 1,
  travellerMax: 20,
  entryPointMin: 2,
  entryPointMax: 120,
  maxIntendedCities: 15,
  cityNameMin: 2,
  cityNameMax: 60,
  notesMax: 400,
  accessibilityMax: 300,
  dietaryMax: 300,
} as const;

export const PREP_ALLOWED_KEYS = [
  'uid',
  'nationalityCode',
  'residenceCountryCode',
  'preferredLanguage',
  'purposeOfVisit',
  'arrivalDate',
  'departureDate',
  'travellerCount',
  'isFirstVisit',
  'arrivalEntryPoint',
  'intendedCities',
  'arrangementsStatus',
  'accessibilityNeeds',
  'dietaryNeeds',
  'preparationNotes',
  'consentAcceptedAt',
  'updatedAt',
] as const;

/**
 * Guard against accidentally accepting or persisting sensitive credentials or
 * passport identifiers in the Traveller Preparation Profile.
 */
export const FORBIDDEN_SENSITIVE_KEYS = [
  'passportNumber',
  'passport_number',
  'passportNo',
  'passportScan',
  'passport_scan',
  'passportImage',
  'passportFile',
  'visaLogin',
  'visaPassword',
  'portalPassword',
  'cardNumber',
  'cvv',
  'bankAccount',
  'ssn',
  'nationalId',
] as const;

export const PURPOSE_OF_VISIT_OPTIONS: Array<{
  id: PurposeOfVisit;
  label: string;
  description: string;
  relatedInfoSectionIds: string[];
  relatedBaselineIds: string[];
}> = [
  {
    id: 'tourism',
    label: 'Tourism & Sightseeing',
    description: 'Leisure travel, heritage routes, cultural visits, or short yoga stays.',
    relatedInfoSectionIds: ['visa_categories', 'documents', 'entry_exit', 'customs'],
    relatedBaselineIds: ['visa_cat_etourist', 'docs_standard_evisa', 'entry_exit_earrival'],
  },
  {
    id: 'business',
    label: 'Business & Trade',
    description: 'Meetings, trade exhibitions, exploratory ventures, or commercial visits.',
    relatedInfoSectionIds: ['visa_categories', 'documents', 'currency', 'entry_exit'],
    relatedBaselineIds: ['visa_cat_ebusiness', 'docs_standard_evisa', 'currency_fema_rules'],
  },
  {
    id: 'medical',
    label: 'Medical Treatment',
    description: 'Short-term care at recognized Indian hospitals or accompanying a patient.',
    relatedInfoSectionIds: ['visa_categories', 'documents', 'official_links', 'emergency'],
    relatedBaselineIds: ['visa_cat_emedical', 'docs_standard_evisa', 'link_evisa_portal'],
  },
  {
    id: 'conference',
    label: 'Conference or Seminar',
    description: 'Events hosted by government ministries, public bodies, or approved organizers.',
    relatedInfoSectionIds: ['visa_categories', 'documents', 'official_links', 'entry_exit'],
    relatedBaselineIds: ['visa_cat_econference', 'docs_standard_evisa', 'link_evisa_portal'],
  },
  {
    id: 'study',
    label: 'Study or Research',
    description: 'Academic programs or long-term education requiring embassy review.',
    relatedInfoSectionIds: ['visa_categories', 'official_links', 'entry_exit'],
    relatedBaselineIds: ['visa_cat_regular', 'link_efrro', 'link_boi'],
  },
  {
    id: 'visiting_family',
    label: 'Visiting Family or Friends',
    description: 'Casual personal visits to relatives or acquaintances in India.',
    relatedInfoSectionIds: ['visa_categories', 'documents', 'customs', 'entry_exit'],
    relatedBaselineIds: ['visa_cat_etourist', 'docs_standard_evisa', 'entry_exit_earrival'],
  },
  {
    id: 'other',
    label: 'Other / Undecided',
    description: 'Explore general official guidance across visa and entry categories.',
    relatedInfoSectionIds: ['visa_overview', 'visa_categories', 'official_links'],
    relatedBaselineIds: ['visa_overview_official', 'visa_cat_regular', 'link_evisa_portal'],
  },
];

export const PURPOSE_BY_ID: Record<PurposeOfVisit, (typeof PURPOSE_OF_VISIT_OPTIONS)[number]> =
  PURPOSE_OF_VISIT_OPTIONS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<PurposeOfVisit, (typeof PURPOSE_OF_VISIT_OPTIONS)[number]>
  );

export const ARRANGEMENTS_STATUS_OPTIONS: Array<{
  id: ArrangementsStatus;
  label: string;
  description: string;
}> = [
  {
    id: 'exploring',
    label: 'Still exploring',
    description: 'Researching destinations, season, and official entry rules.',
  },
  {
    id: 'flights_booked',
    label: 'Flights booked',
    description: 'International flights reserved; accommodations or route still open.',
  },
  {
    id: 'accommodation_booked',
    label: 'Stays booked',
    description: 'Initial hotel or host address confirmed for arrival.',
  },
  {
    id: 'fully_planned',
    label: 'Mostly planned',
    description: 'Flights and main itinerary arranged; checking final readiness.',
  },
];

export interface EntryPointOption {
  id: string;
  label: string;
  type: EntryPointType;
  note?: string;
}

export const ARRIVAL_ENTRY_POINTS: EntryPointOption[] = [
  { id: 'DEL', label: 'New Delhi — Indira Gandhi Int’l Airport (DEL)', type: 'airport' },
  { id: 'BOM', label: 'Mumbai — Chhatrapati Shivaji Maharaj Int’l Airport (BOM)', type: 'airport' },
  { id: 'BLR', label: 'Bengaluru — Kempegowda Int’l Airport (BLR)', type: 'airport' },
  { id: 'MAA', label: 'Chennai — Chennai Int’l Airport (MAA)', type: 'airport' },
  { id: 'CCU', label: 'Kolkata — Netaji Subhas Chandra Bose Int’l Airport (CCU)', type: 'airport' },
  { id: 'HYD', label: 'Hyderabad — Rajiv Gandhi Int’l Airport (HYD)', type: 'airport' },
  { id: 'COK', label: 'Kochi — Cochin Int’l Airport (COK)', type: 'airport' },
  { id: 'GOI', label: 'Goa — Dabolim / Manohar Int’l Airport (GOI / GOX)', type: 'airport' },
  { id: 'AMD', label: 'Ahmedabad — Sardar Vallabhbhai Patel Int’l Airport (AMD)', type: 'airport' },
  { id: 'JAI', label: 'Jaipur — Jaipur Int’l Airport (JAI)', type: 'airport' },
  { id: 'ATQ', label: 'Amritsar — Sri Guru Ram Dass Jee Int’l Airport (ATQ)', type: 'airport' },
  { id: 'TRV', label: 'Thiruvananthapuram — Int’l Airport (TRV)', type: 'airport' },
  { id: 'VNS', label: 'Varanasi — Lal Bahadur Shastri Int’l Airport (VNS)', type: 'airport' },
  {
    id: 'LAND_ICP',
    label: 'Land Border Immigration Check Post (verify visa type)',
    type: 'land_icp',
    note: 'Check official BoI guidance: initial e-Visa entry is generally limited to designated airports and seaports.',
  },
  {
    id: 'SEAPORT',
    label: 'Authorized Seaport / Cruise Terminal',
    type: 'seaport',
    note: 'Confirm your specific port appears on the official e-Visa authorized port list.',
  },
  {
    id: 'UNDECIDED',
    label: 'Not decided yet',
    type: 'undecided',
  },
];

export const EMPTY_PREPARATION_DRAFT: PreparationDraft = {
  currentStep: 1,
  nationalityCode: '',
  residenceCountryCode: '',
  preferredLanguage: 'en-US',
  purposeOfVisit: 'tourism',
  arrivalDate: '',
  departureDate: '',
  travellerCount: 1,
  isFirstVisit: null,
  arrivalEntryPoint: 'UNDECIDED',
  intendedCities: [],
  arrangementsStatus: '',
  accessibilityNeeds: '',
  dietaryNeeds: '',
  preparationNotes: '',
  consentAccepted: false,
  savedAt: '',
};
