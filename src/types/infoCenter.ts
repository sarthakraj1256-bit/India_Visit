export type InfoCollectionName = 'visaContent' | 'customsContent';

export type InfoPublishStatus = 'draft' | 'published' | 'archived';

export type InfoSectionId =
  | 'visa_overview'
  | 'visa_categories'
  | 'official_links'
  | 'documents'
  | 'entry_exit'
  | 'customs'
  | 'currency'
  | 'preparation'
  | 'airport_arrival'
  | 'emergency';

export interface InfoSectionMeta {
  id: InfoSectionId;
  label: string;
  shortLabel: string;
  collection: InfoCollectionName;
  description: string;
}

export interface TravellerInfoEntry {
  id: string;
  collection: InfoCollectionName;
  /** countryCode for visaContent, category for customsContent */
  keyValue: string;
  section: InfoSectionId;
  title: string;
  summary: string;
  details?: string;
  officialSourceUrl: string;
  sourceName?: string;
  lastReviewedDate?: string;
  checklistItems?: string[];
  contactNumber?: string;
  sortOrder: number;
  disclaimer?: string;
  status: InfoPublishStatus;
  updatedBy?: string;
  updatedAt?: string;
  /** Indicates record comes from verified baseline fallback rather than live Firestore doc */
  isBaseline?: boolean;
}

export interface TravellerInfoInput {
  id?: string;
  collection: InfoCollectionName;
  keyValue: string;
  section: InfoSectionId;
  title: string;
  summary: string;
  details?: string;
  officialSourceUrl: string;
  sourceName?: string;
  lastReviewedDate?: string;
  checklistItems?: string[];
  contactNumber?: string;
  sortOrder: number;
  disclaimer?: string;
  status: InfoPublishStatus;
}

export const INFO_SECTIONS: InfoSectionMeta[] = [
  {
    id: 'visa_overview',
    label: 'Indian Visa Overview',
    shortLabel: 'Visa Overview',
    collection: 'visaContent',
    description: 'General orientation on how Indian visas work and where official guidance lives.',
  },
  {
    id: 'visa_categories',
    label: 'Visa Categories',
    shortLabel: 'Categories',
    collection: 'visaContent',
    description: 'Explanations of e-Tourist, e-Business, e-Medical, e-Conference, and regular visas.',
  },
  {
    id: 'official_links',
    label: 'Official Portals',
    shortLabel: 'Official Links',
    collection: 'visaContent',
    description: 'Direct Government of India (.gov.in) application and immigration portals.',
  },
  {
    id: 'documents',
    label: 'Required Documents',
    shortLabel: 'Documents',
    collection: 'visaContent',
    description: 'Reference checklists for standard and category-specific application documents.',
  },
  {
    id: 'entry_exit',
    label: 'Entry & Exit Rules',
    shortLabel: 'Entry & Exit',
    collection: 'visaContent',
    description: 'e-Arrival Card, authorized immigration check posts, ETA, and FRRO guidance.',
  },
  {
    id: 'customs',
    label: 'Customs & Baggage',
    shortLabel: 'Customs',
    collection: 'customsContent',
    description: 'Duty-free allowances, Green vs Red Channel, prohibited items, and ATITHI.',
  },
  {
    id: 'currency',
    label: 'Currency Declaration',
    shortLabel: 'Currency',
    collection: 'customsContent',
    description: 'FEMA/RBI limits for Indian Rupees, foreign currency notes, and CDF filing.',
  },
  {
    id: 'preparation',
    label: 'Travel Preparation',
    shortLabel: 'Prep Checklist',
    collection: 'customsContent',
    description: 'Practical pre-departure self-check items before boarding your flight to India.',
  },
  {
    id: 'airport_arrival',
    label: 'Airport Arrival Guide',
    shortLabel: 'Arrival Guide',
    collection: 'customsContent',
    description: 'Step-by-step walkthrough from landing through immigration, customs, and transit.',
  },
  {
    id: 'emergency',
    label: 'Emergency Contacts',
    shortLabel: 'Emergency',
    collection: 'customsContent',
    description: 'Pan-India unified emergency numbers, tourist helpline, and specialized services.',
  },
];

export const INFO_SECTION_BY_ID: Record<InfoSectionId, InfoSectionMeta> = INFO_SECTIONS.reduce(
  (acc, s) => {
    acc[s.id] = s;
    return acc;
  },
  {} as Record<InfoSectionId, InfoSectionMeta>
);

export const FIELD_LIMITS = {
  idMin: 1,
  idMax: 128,
  keyMin: 2,
  keyMax: 60,
  titleMin: 3,
  titleMax: 140,
  summaryMin: 10,
  summaryMax: 600,
  detailsMax: 4000,
  urlMin: 10,
  urlMax: 512,
  sourceNameMin: 2,
  sourceNameMax: 120,
  sectionMin: 2,
  sectionMax: 40,
  checklistMaxItems: 25,
  checklistItemMaxLen: 240,
  contactNumberMin: 2,
  contactNumberMax: 40,
  disclaimerMax: 400,
  sortOrderMin: 0,
  sortOrderMax: 999,
} as const;
