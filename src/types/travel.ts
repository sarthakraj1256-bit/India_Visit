export type DestinationRegionCategory =
  | 'all'
  | 'heritage'
  | 'waterways'
  | 'cultural'
  | 'himalayas';

export interface DestinationItem {
  id: string;
  name: string;
  state: string;
  category: Exclude<DestinationRegionCategory, 'all'>;
  categoryLabel: string;
  seasonWindow: string;
  suggestedDays: string;
  pace: string;
  summary: string;
  editorialNote: string;
  highlights: string[];
  practicalNote: string;
  imageUrl: string;
  imageAlt: string;
  coordinatesLabel: string;
}

export interface ExperienceItem {
  id: string;
  index: string;
  title: string;
  subtitle: string;
  description: string;
  includedDetails: string[];
  settingLabel: string;
  durationLabel: string;
  imageUrl?: string;
  imageAlt?: string;
  visualVariant: 'photo' | 'pattern-craft' | 'pattern-spice' | 'pattern-architecture';
}

export interface PlanningStep {
  number: string;
  title: string;
  duration: string;
  description: string;
  deliverable: string;
}

export interface TrustPassPillar {
  index: string;
  title: string;
  description: string;
}

export interface FaqEntry {
  id: string;
  question: string;
  answer: string;
}

export interface JourneyInquiryFormState {
  fullName: string;
  email: string;
  homeCountry: string;
  travelWindow: string;
  duration: string;
  selectedDestinations: string[];
  notes: string;
}
