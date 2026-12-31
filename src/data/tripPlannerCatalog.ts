import type {
  DestinationCategoryMeta,
  EditorialCityOption,
  PlannerStopType,
} from '@/src/types/tripPlanner';

export const EDITORIAL_DIRECTORY_UPDATED_AT = '2026-12-30';
export const EDITORIAL_DIRECTORY_SOURCE = 'India Visit Editorial Directory';

/**
 * All 9 India Visit destination categories mapped to official Places API (New)
 * primary types for live nearby discovery. No fake place data, prices, ratings,
 * or invented travel durations are stored here.
 */
export const DESTINATION_CATEGORIES: DestinationCategoryMeta[] = [
  {
    id: 'heritage',
    label: 'Heritage and culture',
    shortLabel: 'Heritage',
    description: 'Forts, palaces, stepwells, museums, and living craft quarters.',
    placeTypes: ['historical_landmark', 'museum', 'cultural_landmark'],
    searchKeyword: 'heritage fort palace museum',
  },
  {
    id: 'spiritual',
    label: 'Spiritual tourism',
    shortLabel: 'Spiritual',
    description: 'Temples, river ghats, monasteries, mosques, and pilgrimage towns.',
    placeTypes: ['hindu_temple', 'place_of_worship'],
    searchKeyword: 'temple monastery shrine spiritual',
  },
  {
    id: 'adventure',
    label: 'Adventure',
    shortLabel: 'Adventure',
    description: 'High-altitude passes, trekking valleys, rafting rivers, and dunes.',
    placeTypes: ['hiking_area', 'tourist_attraction'],
    searchKeyword: 'trekking adventure viewpoint',
  },
  {
    id: 'wildlife',
    label: 'Wildlife',
    shortLabel: 'Wildlife',
    description: 'National parks, tiger reserves, bird sanctuaries, and wetlands.',
    placeTypes: ['national_park', 'wildlife_park'],
    searchKeyword: 'national park wildlife sanctuary',
  },
  {
    id: 'beaches',
    label: 'Beaches',
    shortLabel: 'Beaches',
    description: 'Quiet coves, Malabar coast towns, and island shorelines.',
    placeTypes: ['beach', 'tourist_attraction'],
    searchKeyword: 'beach coastal promenade',
  },
  {
    id: 'food',
    label: 'Food experiences',
    shortLabel: 'Food',
    description: 'Regional kitchens, spice trails, street markets, and tea houses.',
    placeTypes: ['restaurant', 'cafe'],
    searchKeyword: 'traditional regional restaurant cafe',
  },
  {
    id: 'shopping',
    label: 'Shopping',
    shortLabel: 'Shopping',
    description: 'Handloom ateliers, spice bazaars, brassware, and craft emporiums.',
    placeTypes: ['market', 'shopping_mall'],
    searchKeyword: 'handicraft bazaar market textiles',
  },
  {
    id: 'luxury',
    label: 'Luxury travel',
    shortLabel: 'Luxury',
    description: 'Heritage palace stays, private guides, and curated dining.',
    placeTypes: ['lodging', 'hotel'],
    searchKeyword: 'heritage palace luxury hotel',
  },
  {
    id: 'wellness',
    label: 'Nature and wellness',
    shortLabel: 'Wellness',
    description: 'Ayurveda retreats, yoga centres, hill stations, and calm lagoons.',
    placeTypes: ['spa', 'park'],
    searchKeyword: 'wellness retreat ayurveda yoga garden',
  },
];

export const CATEGORY_BY_ID: Record<string, DestinationCategoryMeta> =
  DESTINATION_CATEGORIES.reduce<Record<string, DestinationCategoryMeta>>((acc, item) => {
    acc[item.id] = item;
    return acc;
  }, {});

export const NEARBY_FILTER_OPTIONS: Array<{
  id: string;
  label: string;
  stopType: PlannerStopType;
  includedPrimaryTypes: string[];
  queryTerm: string;
}> = [
  {
    id: 'attractions',
    label: 'Attractions',
    stopType: 'attraction',
    includedPrimaryTypes: ['tourist_attraction', 'historical_landmark', 'museum'],
    queryTerm: 'top tourist attractions',
  },
  {
    id: 'hotels',
    label: 'Hotels & Stays',
    stopType: 'hotel',
    includedPrimaryTypes: ['hotel', 'resort_hotel', 'bed_and_breakfast'],
    queryTerm: 'hotels heritage stays',
  },
  {
    id: 'food',
    label: 'Food & Dining',
    stopType: 'dining',
    includedPrimaryTypes: ['restaurant', 'cafe'],
    queryTerm: 'local restaurants',
  },
  {
    id: 'spiritual',
    label: 'Spiritual Sites',
    stopType: 'attraction',
    includedPrimaryTypes: ['hindu_temple', 'place_of_worship'],
    queryTerm: 'temples spiritual landmarks',
  },
  {
    id: 'wildlife',
    label: 'Parks & Wildlife',
    stopType: 'experience',
    includedPrimaryTypes: ['national_park', 'park', 'wildlife_park'],
    queryTerm: 'parks nature wildlife',
  },
  {
    id: 'shopping',
    label: 'Shopping',
    stopType: 'experience',
    includedPrimaryTypes: ['market', 'shopping_mall'],
    queryTerm: 'traditional markets handicrafts',
  },
  {
    id: 'wellness',
    label: 'Wellness',
    stopType: 'experience',
    includedPrimaryTypes: ['spa', 'wellness_center'],
    queryTerm: 'ayurveda spa wellness',
  },
];

/**
 * Editorial Indian city directory for discovery & filtering.
 * Geographic coordinates, live nearby places, routes, distances, and durations
 * are resolved live from Google Maps Platform SDK calls at runtime.
 */
export const EDITORIAL_CITIES: EditorialCityOption[] = [
  {
    id: 'jaipur',
    name: 'Jaipur',
    state: 'Rajasthan',
    categories: ['heritage', 'shopping', 'luxury', 'food'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '3–4 days',
    editorialSummary:
      'Hilltop forts, astronomical observatories, block-print textile ateliers, and sandstone palace stays.',
    sourceLabel: 'Incredible India — Rajasthan',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'udaipur',
    name: 'Udaipur',
    state: 'Rajasthan',
    categories: ['heritage', 'luxury', 'food', 'wellness'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '2–4 days',
    editorialSummary:
      'Lake Pichola courtyards, miniature painting studios, and unhurried terrace evenings in the Aravalli hills.',
    sourceLabel: 'Incredible India — Rajasthan',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'varanasi',
    name: 'Varanasi',
    state: 'Uttar Pradesh',
    categories: ['spiritual', 'heritage', 'food', 'shopping'],
    bestSeason: 'Nov – Feb',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Ancient riverfront ghats, Banarasi silk handloom lanes, and nearby Buddhist heritage at Sarnath.',
    sourceLabel: 'Incredible India — Uttar Pradesh',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'new-delhi',
    name: 'New Delhi',
    state: 'Delhi',
    categories: ['heritage', 'food', 'shopping', 'luxury'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Mughal gardens, national museums, old-quarter culinary walks, and contemporary craft galleries.',
    sourceLabel: 'Incredible India — Delhi',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'agra',
    name: 'Agra',
    state: 'Uttar Pradesh',
    categories: ['heritage', 'luxury', 'food'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '1–2 days',
    editorialSummary:
      'Marble Mughal architecture best seen at sunrise, riverfront gardens, and inlay craftsmanship.',
    sourceLabel: 'Incredible India — Uttar Pradesh',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'kochi',
    name: 'Kochi',
    state: 'Kerala',
    categories: ['heritage', 'food', 'beaches', 'shopping', 'wellness'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Maritime harbour lanes, spice warehouses, coastal cafés, and classic Ayurvedic heritage.',
    sourceLabel: 'Incredible India — Kerala',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'alleppey',
    name: 'Alappuzha',
    state: 'Kerala',
    categories: ['wellness', 'beaches', 'food', 'luxury'],
    bestSeason: 'Sep – Mar',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Backwater lagoons, palm-lined canals, traditional kettuvallam stays, and coastal dining.',
    sourceLabel: 'Incredible India — Kerala',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'rishikesh',
    name: 'Rishikesh',
    state: 'Uttarakhand',
    categories: ['spiritual', 'wellness', 'adventure'],
    bestSeason: 'Sep – Apr',
    suggestedDays: '3–4 days',
    editorialSummary:
      'Himalayan foothills, yoga traditions, riverfront evening prayers, and seasonal rafting routes.',
    sourceLabel: 'Incredible India — Uttarakhand',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'leh',
    name: 'Leh',
    state: 'Ladakh',
    categories: ['adventure', 'spiritual', 'wellness', 'heritage'],
    bestSeason: 'May – Sep',
    suggestedDays: '5–7 days',
    editorialSummary:
      'High-altitude monasteries, dramatic mountain valleys, and journeys built around gradual acclimatization.',
    sourceLabel: 'Incredible India — Ladakh',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'goa',
    name: 'Panaji',
    state: 'Goa',
    categories: ['beaches', 'food', 'heritage', 'luxury', 'wellness'],
    bestSeason: 'Nov – Mar',
    suggestedDays: '3–5 days',
    editorialSummary:
      'Arabian Sea coastlines, Indo-Portuguese quarters, coastal seafood traditions, and quiet southern coves.',
    sourceLabel: 'Incredible India — Goa',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'ranthambore',
    name: 'Sawai Madhopur',
    state: 'Rajasthan',
    categories: ['wildlife', 'adventure', 'heritage', 'luxury'],
    bestSeason: 'Oct – Jun',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Gateway to Ranthambore National Park with dry deciduous forests, historic ramparts, and safari lodges.',
    sourceLabel: 'Incredible India — Rajasthan',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'kaziranga',
    name: 'Kaziranga',
    state: 'Assam',
    categories: ['wildlife', 'wellness', 'adventure'],
    bestSeason: 'Nov – Apr',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Brahmaputra floodplain grasslands renowned for conservation zones and adjacent tea gardens.',
    sourceLabel: 'Incredible India — Assam',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'amritsar',
    name: 'Amritsar',
    state: 'Punjab',
    categories: ['spiritual', 'food', 'heritage', 'shopping'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '2 days',
    editorialSummary:
      'Sacred marble shrine grounds, celebrated community kitchen hospitality, and vibrant old-city lanes.',
    sourceLabel: 'Incredible India — Punjab',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'jodhpur',
    name: 'Jodhpur',
    state: 'Rajasthan',
    categories: ['heritage', 'shopping', 'luxury', 'food'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Indigo-washed old town lanes, cliffside sandstone architecture, and desert-edge textile markets.',
    sourceLabel: 'Incredible India — Rajasthan',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'munnar',
    name: 'Munnar',
    state: 'Kerala',
    categories: ['wellness', 'adventure', 'wildlife'],
    bestSeason: 'Sep – Mar',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Rolling Western Ghats tea estates, misty ridgelines, and cool plantation walks.',
    sourceLabel: 'Incredible India — Kerala',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'mumbai',
    name: 'Mumbai',
    state: 'Maharashtra',
    categories: ['food', 'shopping', 'luxury', 'heritage', 'beaches'],
    bestSeason: 'Nov – Feb',
    suggestedDays: '2–4 days',
    editorialSummary:
      'Art Deco seafront boulevards, design studios, diverse regional dining, and historic port quarters.',
    sourceLabel: 'Incredible India — Maharashtra',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'hampi',
    name: 'Hampi',
    state: 'Karnataka',
    categories: ['heritage', 'adventure', 'spiritual'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Boulder-strewn river valley holding sprawling carved stone ruins and serene sunrise vistas.',
    sourceLabel: 'Incredible India — Karnataka',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
  {
    id: 'pondicherry',
    name: 'Puducherry',
    state: 'Puducherry',
    categories: ['beaches', 'wellness', 'food', 'spiritual'],
    bestSeason: 'Oct – Mar',
    suggestedDays: '2–3 days',
    editorialSummary:
      'Quiet bougainvillea streets, coastal promenades, bakeries, and reflective community centres.',
    sourceLabel: 'Incredible India — Puducherry',
    sourceUrl: 'https://www.incredibleindia.gov.in/',
    lastUpdated: EDITORIAL_DIRECTORY_UPDATED_AT,
  },
];

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(meters >= 10000 ? 0 : 1)} km`;
}

export function formatDuration(millis: number): string {
  if (!Number.isFinite(millis) || millis <= 0) return '—';
  const totalMinutes = Math.round(millis / 60000);
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins === 0 ? `${hours} hr` : `${hours} hr ${mins} min`;
}

export function generateDateRange(startDate: string, endDate: string): string[] {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  const endMs = Date.parse(`${endDate}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) return [];
  const dates: string[] = [];
  const maxDays = 30;
  for (let ms = startMs, count = 0; ms <= endMs && count < maxDays; ms += 86_400_000, count += 1) {
    dates.push(new Date(ms).toISOString().slice(0, 10));
  }
  return dates;
}

export function isValidRealCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function createClientId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}
