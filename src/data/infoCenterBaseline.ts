import type { TravellerInfoEntry } from '@/src/types/infoCenter';

export const INFO_BASELINE_REVIEWED_DATE = '2026-12-31';

export const CORE_DISCLAIMER =
  'Informational reference only. India Visit is an independent private platform — not affiliated with any government agency. We do not make visa eligibility decisions, process or issue visas, or guarantee visa approval. Always verify current rules, fees, and timelines directly on official .gov.in portals before travelling.';

/**
 * Verified baseline reference entries compiled from official Government of India
 * (.gov.in) and Reserve Bank of India (rbi.org.in) portals. Displayed whenever live
 * Firestore records are unavailable, and available for one-click admin publishing.
 * No passport numbers or personal data are ever collected or stored here.
 */
export const BASELINE_INFO_ENTRIES: TravellerInfoEntry[] = [
  // ── 1. Visa Overview ──────────────────────────────────────────────────
  {
    id: 'visa_overview_official',
    collection: 'visaContent',
    keyValue: 'ALL-overview',
    section: 'visa_overview',
    title: 'About Indian Visas & Official Application Channels',
    summary:
      'Foreign nationals visiting India generally require a valid visa obtained in advance through the official Government of India e-Visa portal or an Indian Mission / Embassy.',
    details:
      'Always verify that the website address ends in ".gov.in" before entering personal details or making payments. Unauthorized third-party websites may mimic official portals and charge additional service fees. India Visit does not evaluate your visa eligibility, issue visas, or guarantee approval outcomes.',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceName: 'Bureau of Immigration, Ministry of Home Affairs (GoI)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 10,
    disclaimer:
      'Eligibility, permitted nationalities, fees, and processing timelines are determined solely by the Government of India.',
    status: 'published',
    isBaseline: true,
  },

  // ── 2. Visa Categories ────────────────────────────────────────────────
  {
    id: 'visa_cat_etourist',
    collection: 'visaContent',
    keyValue: 'ALL-etourist',
    section: 'visa_categories',
    title: 'e-Tourist Visa (1-Month, 1-Year & 5-Year Options)',
    summary:
      'Intended for recreation, sightseeing, casual visits to meet friends or relatives, and short-term yoga programs. Available in multiple duration options subject to official rules.',
    details:
      'Permitted activities, stay durations per entry, and number of entries vary by sub-category (e.g., 30-day, 1-year, or 5-year e-Tourist Visa) and traveller nationality. Check current validity rules, eligible entry ports, and fee schedules directly on the official e-Visa portal before submitting an application.',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceName: 'Indian e-Visa Portal (Ministry of Home Affairs)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 20,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'visa_cat_ebusiness',
    collection: 'visaContent',
    keyValue: 'ALL-ebusiness',
    section: 'visa_categories',
    title: 'e-Business Visa',
    summary:
      'For short-term business visits such as setting up industrial or business ventures, purchasing/selling goods, attending technical meetings, or participating in trade exhibitions.',
    details:
      'Applicants typically upload a business card or formal invitation letter specifying the nature of business interaction with Indian organizations. Confirm whether your specific activity falls under e-Business or requires a regular Employment/Business visa through an Indian Mission.',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceName: 'Indian e-Visa Portal (Ministry of Home Affairs)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 30,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'visa_cat_emedical',
    collection: 'visaContent',
    keyValue: 'ALL-emedical',
    section: 'visa_categories',
    title: 'e-Medical & e-Medical Attendant Visas',
    summary:
      'e-Medical covers short-term medical treatment at recognized Indian hospitals. e-Medical Attendant supports companions accompanying an e-Medical visa holder (up to two attendants per patient).',
    details:
      'A formal letter from the concerned Indian hospital or medical facility on official letterhead outlining proposed treatment dates is required during application. Confirm all current requirements and duration rules on the official portal.',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceName: 'Indian e-Visa Portal (Ministry of Home Affairs)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 40,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'visa_cat_econference',
    collection: 'visaContent',
    keyValue: 'ALL-econference',
    section: 'visa_categories',
    title: 'e-Conference Visa',
    summary:
      'For foreign nationals attending international conferences, seminars, or workshops organized by a Ministry/Department of the Government of India, State Governments, or PSUs.',
    details:
      'Requires organizer invitation plus relevant political clearance from the Ministry of External Affairs (MEA) and event clearance from the Ministry of Home Affairs (MHA). Verify clearance requirements with your conference host ahead of applying.',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceName: 'Indian e-Visa Portal (Ministry of Home Affairs)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 50,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'visa_cat_regular',
    collection: 'visaContent',
    keyValue: 'ALL-regular',
    section: 'visa_categories',
    title: 'Regular / Paper Visa (via Indian Mission or Embassy)',
    summary:
      'Required for purposes not covered by e-Visa (such as long-term study, employment, journalism, research, or travellers whose nationality or entry port requires a sticker visa).',
    details:
      'Complete the official online regular visa form and submit your application through the relevant Indian Embassy, High Commission, Consulate, or authorized outsourced visa centre listed by the Ministry of External Affairs.',
    officialSourceUrl: 'https://indianvisaonline.gov.in/',
    sourceName: 'Indian Visa Online (Ministry of Home Affairs)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 60,
    status: 'published',
    isBaseline: true,
  },

  // ── 3. Official Links ─────────────────────────────────────────────────
  {
    id: 'link_evisa_portal',
    collection: 'visaContent',
    keyValue: 'GOV-evisa',
    section: 'official_links',
    title: 'Official Indian e-Visa Application Portal',
    summary:
      'Primary Government of India portal for submitting e-Visa applications, checking application status, and downloading your Electronic Travel Authorization (ETA).',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceName: 'indianvisaonline.gov.in/evisa/',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 70,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'link_boi',
    collection: 'visaContent',
    keyValue: 'GOV-boi',
    section: 'official_links',
    title: 'Bureau of Immigration (BoI)',
    summary:
      'Official authority for immigration rules, authorized Immigration Check Posts (ICPs), restricted/protected area advisories, and arrival requirements.',
    officialSourceUrl: 'https://boi.gov.in/',
    sourceName: 'boi.gov.in',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 80,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'link_efrro',
    collection: 'visaContent',
    keyValue: 'GOV-efrro',
    section: 'official_links',
    title: 'e-FRRO (Registration, Extensions & Exit Permits)',
    summary:
      'Digital Foreigners Regional Registration Office portal for visa registration (when required), extensions, conversions, and exit permits from inside India.',
    officialSourceUrl: 'https://indianfrro.gov.in/',
    sourceName: 'indianfrro.gov.in',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 90,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'link_incredible_india',
    collection: 'visaContent',
    keyValue: 'GOV-tourism',
    section: 'official_links',
    title: 'Incredible India — Ministry of Tourism',
    summary:
      'Official tourism guide published by the Ministry of Tourism, Government of India, covering destinations, heritage sites, and national visitor advisories.',
    officialSourceUrl: 'https://www.incredibleindia.gov.in/',
    sourceName: 'incredibleindia.gov.in',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 100,
    status: 'published',
    isBaseline: true,
  },

  // ── 4. Required Document Checklists ───────────────────────────────────
  {
    id: 'docs_standard_evisa',
    collection: 'visaContent',
    keyValue: 'DOCS-standard',
    section: 'documents',
    title: 'Standard e-Visa Application Document Checklist',
    summary:
      'Self-check reference of commonly requested items when applying directly on the official portal. Do not enter or upload your passport number here.',
    details:
      'Format specifications (image pixel dimensions, file sizes, PDF limits) are enforced by the official portal during upload. Always verify category-specific requirements for your nationality before applying.',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceName: 'Indian e-Visa Portal — Document Guidelines',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    checklistItems: [
      'Ordinary passport valid for at least 6 months from arrival date with at least 2 blank pages',
      'Digital scan of the passport bio-data page (PDF/clear image per portal specification)',
      'Recent digital front-facing photograph on a plain white/light background (square JPEG, 10 KB–300 KB)',
      'Return or onward travel itinerary details (where requested by the portal)',
      'Sufficient funds proof reference for your intended stay in India',
      'Category-specific letter (business card/invitation, hospital letter, or MEA/MHA conference clearances)',
    ],
    sortOrder: 110,
    status: 'published',
    isBaseline: true,
  },

  // ── 5. Entry & Exit Information ───────────────────────────────────────
  {
    id: 'entry_exit_earrival',
    collection: 'visaContent',
    keyValue: 'ENTRY-rules',
    section: 'entry_exit',
    title: 'Entry, Exit, ETA & Digital e-Arrival Card',
    summary:
      'Foreign travellers entering on an e-Visa must carry a printed copy of their Electronic Travel Authorization (ETA) and arrive through designated airports or seaports.',
    details:
      'Foreign travellers and OCI cardholders are encouraged to complete the digital e-Arrival Card online within 72 hours prior to boarding/arrival via the official Indian Visa portal or the Indian Visa Su-Swagatam mobile app. At immigration, officers endorse the visa in your passport. Check authorized Immigration Check Posts (ICPs) before booking land or secondary-port entry — land borders are generally not enabled for e-Visa initial entry.',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceName: 'Bureau of Immigration & Indian Visa Online',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    checklistItems: [
      'Carry a printed copy of your approved ETA throughout your journey',
      'Submit the digital e-Arrival Card within 72 hours prior to arrival (when applicable)',
      'Confirm your arrival airport or seaport is an authorized e-Visa Immigration Check Post (ICP)',
      'Check if your visa type/duration requires e-FRRO registration after arrival',
      'Keep your departure passport stamp/boarding record until you exit India',
    ],
    sortOrder: 120,
    status: 'published',
    isBaseline: true,
  },

  // ── 6. Customs Information ────────────────────────────────────────────
  {
    id: 'customs_baggage_allowances',
    collection: 'customsContent',
    keyValue: 'customs_baggage',
    section: 'customs',
    title: 'Customs Baggage Rules & Duty-Free Allowances',
    summary:
      'Updated CBIC Baggage Rules set duty-free allowances separately for tourists of foreign origin (₹25,000) and Indian residents/non-tourist visa holders (₹75,000). Allowances cannot be pooled.',
    details:
      'Passengers arriving by air or sea may use the Green Channel if carrying no dutiable, restricted, or prohibited goods and staying within allowance limits. Red Channel declaration is mandatory for excess goods, commercial items, restricted articles, or currency above thresholds. Passengers arriving via land borders generally do not qualify for general duty-free allowance. Goods above free allowance generally attract standard baggage customs duty (typically around 38.5% inclusive of applicable surcharge). You may also submit advance declarations via the official CBIC ATITHI mobile app.',
    officialSourceUrl: 'https://www.cbic.gov.in/',
    sourceName: 'Central Board of Indirect Taxes and Customs (CBIC)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    checklistItems: [
      'Tourists of foreign origin: ₹25,000 general duty-free allowance (personal effects used during trip separate)',
      'Indian residents / non-tourist visa holders (excl. Nepal, Bhutan, Myanmar): ₹75,000 general duty-free allowance',
      'Alcoholic liquor or wine: up to 2 litres duty-free per adult passenger',
      'Tobacco limits: up to 100 cigarettes OR 25 cigars OR 125g tobacco',
      'Flat-panel TVs, bullion/unworked gold, firearms & commercial quantities are excluded from free allowance',
      'Free allowances of multiple passengers cannot be combined or pooled together',
    ],
    sortOrder: 130,
    disclaimer:
      'Verify latest CBIC baggage notifications and duty rates before departure, as statutory limits may be revised by official gazette.',
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'customs_restricted_items',
    collection: 'customsContent',
    keyValue: 'prohibited_restricted',
    section: 'customs',
    title: 'Restricted & Prohibited Items (Important for Travellers)',
    summary:
      'Strict Indian laws govern satellite phones, drones, wildlife products, firearms, antiquities, and certain electronics or medicines.',
    details:
      'Satellite phones (e.g., Garmin inReach, Thuraya, Iridium) are restricted in India without prior authorization from the Department of Telecommunications — carrying one undeclared may result in seizure or legal action. Unregistered drones (UAS), ivory/coral/wildlife souvenirs, narcotics, and counterfeit currency are strictly prohibited. When exporting antiques or items over 100 years old, ASI certification is required.',
    officialSourceUrl: 'https://www.cbic.gov.in/',
    sourceName: 'CBIC Customs Traveller Guide',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 140,
    status: 'published',
    isBaseline: true,
  },

  // ── 7. Currency Declaration ───────────────────────────────────────────
  {
    id: 'currency_fema_rules',
    collection: 'customsContent',
    keyValue: 'currency_declaration',
    section: 'currency',
    title: 'Currency Declaration Rules (FEMA / RBI & CBIC)',
    summary:
      'Indian Rupee notes up to ₹25,000 may be brought in by incoming passengers. Foreign currency has no upper import limit, but a Currency Declaration Form (CDF) is required above specified thresholds.',
    details:
      'Under the Foreign Exchange Management (Export and Import of Currency) Regulations administered by the Reserve Bank of India (RBI) and enforced by CBIC Customs:\n• Foreign Currency Notes + Travellers Cheques + Bank Notes: File a Currency Declaration Form (CDF) at the Red Channel if aggregate value exceeds US$ 10,000 (or equivalent).\n• Foreign Currency Notes alone: File a CDF if cash notes exceed US$ 5,000 (or equivalent).\n• Indian Currency (INR): Importing or exporting INR notes above ₹25,000 is generally prohibited unless explicitly permitted and declared. Keep official encashment receipts when exchanging currency.',
    officialSourceUrl: 'https://www.rbi.org.in/',
    sourceName: 'Reserve Bank of India (FEMA Regulations) & CBIC',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    checklistItems: [
      'Foreign exchange aggregate over US$ 10,000 (or equivalent): mandatory CDF at Red Channel',
      'Foreign cash currency notes alone over US$ 5,000 (or equivalent): mandatory CDF at Red Channel',
      'Indian Rupees (INR): keep brought-in or carried-out cash notes at or below ₹25,000',
      'Retain official bank/authorized dealer receipts for currency conversion or reconversion on exit',
    ],
    sortOrder: 150,
    status: 'published',
    isBaseline: true,
  },

  // ── 8. Travel Preparation Checklist ───────────────────────────────────
  {
    id: 'prep_departure_checklist',
    collection: 'customsContent',
    keyValue: 'travel_prep',
    section: 'preparation',
    title: 'Pre-Departure Travel Preparation Checklist',
    summary:
      'Practical readiness steps before boarding your flight to India. Progress ticks stay privately in your own browser and are never uploaded.',
    officialSourceUrl: 'https://www.incredibleindia.gov.in/',
    sourceName: 'Incredible India & Bureau of Immigration Guidance',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    checklistItems: [
      'Confirm passport has at least 6 months validity and 2 blank pages (self-check only — never enter passport numbers online unnecessarily)',
      'Print copies of your visa/ETA, first hotel address, and onward/return flight confirmation',
      'Submit the digital e-Arrival Card online within 72 hours prior to landing (if applicable)',
      'Arrange comprehensive international travel and medical evacuation insurance',
      'Carry prescriptions in original packaging for personal medications (check restricted medicines)',
      'Save offline copies of emergency contacts (112, 1363) and your home embassy address in India',
      'Inform your card issuer of India travel dates and carry a backup payment method / small INR notes',
      'Check destination weather, monsoon season notes, and plug adapter compatibility (Type C/D/M, 230V)',
    ],
    sortOrder: 160,
    status: 'published',
    isBaseline: true,
  },

  // ── 9. Airport Arrival Guide ──────────────────────────────────────────
  {
    id: 'airport_arrival_steps',
    collection: 'customsContent',
    keyValue: 'airport_arrival',
    section: 'airport_arrival',
    title: 'International Airport Arrival Step-by-Step Guide',
    summary:
      'What to expect sequentially upon landing at major Indian international airports (DEL, BOM, BLR, MAA, HYD, CCU, COK, GOI/GOX).',
    details:
      '1. Deplane & Follow Signs: Follow signs toward "International Arrivals" and "Immigration". Keep your passport, printed ETA (for e-Visa), and e-Arrival Card confirmation ready.\n2. Immigration Desk: Use the dedicated e-Visa or Foreign Passport counters. Officers may verify fingerprints/photo and stamp your entry endorsement — verify the entry date stamp before stepping away.\n3. Baggage Reclaim: Check terminal overhead displays for your flight carousel number and retain baggage claim tags until you exit.\n4. Customs Channel: Walk through the Green Channel if carrying nothing to declare within allowance limits, or proceed to the Red Channel to submit a CDF or declare restricted/dutiable items.\n5. Arrivals Hall Services: Use official bank/authorized currency counters (avoid touts), official airport SIM kiosks (bring a passport copy/photo), and airport-authorized prepaid taxi booths or verified app pickup zones.\n6. Never accept unsolicited rides inside the terminal or hand documents to unauthorized individuals.',
    officialSourceUrl: 'https://boi.gov.in/',
    sourceName: 'Bureau of Immigration & CBIC Passenger Facilitation',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    checklistItems: [
      'Stage 1 — Follow Arrivals signs to the e-Visa / Foreign Passport immigration counters',
      'Stage 2 — Present passport, printed ETA, and e-Arrival Card; check entry stamp',
      'Stage 3 — Collect checked baggage and hold baggage claim tags',
      'Stage 4 — Clear Green Channel (nothing to declare) or Red Channel (CDF / dutiable items)',
      'Stage 5 — Use official authorized currency counters, SIM booths, and prepaid taxi desks inside the terminal',
    ],
    sortOrder: 170,
    status: 'published',
    isBaseline: true,
  },

  // ── 10. Emergency Contacts ────────────────────────────────────────────
  {
    id: 'emergency_112',
    collection: 'customsContent',
    keyValue: 'emergency_contacts',
    section: 'emergency',
    title: 'National Emergency Response Support System (ERSS)',
    summary:
      'Single unified pan-India emergency number for immediate Police, Fire, and Ambulance dispatch. Operates 24/7 even from locked phones or without an active SIM.',
    contactNumber: '112',
    officialSourceUrl: 'https://112.gov.in/',
    sourceName: 'Ministry of Home Affairs (112.gov.in)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 180,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'emergency_1363',
    collection: 'customsContent',
    keyValue: 'emergency_contacts',
    section: 'emergency',
    title: 'Ministry of Tourism — 24×7 Tourist Helpline',
    summary:
      'Toll-free multilingual support for travel information, guidance, and distress assistance in English, Hindi, and 10 international languages.',
    details:
      'Languages supported: Arabic, Chinese (Mandarin), English, French, German, Hindi, Italian, Japanese, Korean, Portuguese, Russian, and Spanish. Also reachable domestically via 1363.',
    contactNumber: '1800-11-1363',
    officialSourceUrl: 'https://www.incredibleindia.gov.in/',
    sourceName: 'Ministry of Tourism, Government of India',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 190,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'emergency_cyber_1930',
    collection: 'customsContent',
    keyValue: 'emergency_contacts',
    section: 'emergency',
    title: 'National Cyber Crime & Financial Fraud Helpline',
    summary:
      'Report online payment fraud, phishing, or unauthorized digital/UPI transactions immediately to increase chances of fund freeze.',
    contactNumber: '1930',
    officialSourceUrl: 'https://cybercrime.gov.in/',
    sourceName: 'Ministry of Home Affairs (cybercrime.gov.in)',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 200,
    status: 'published',
    isBaseline: true,
  },
  {
    id: 'emergency_legacy_direct',
    collection: 'customsContent',
    keyValue: 'emergency_contacts',
    section: 'emergency',
    title: 'Dedicated Legacy & Transit Helplines',
    summary:
      'While 112 serves all core emergencies, these specialized national lines remain active across India.',
    details:
      'Police: 100 · Fire: 101 · Ambulance / Medical: 102 or 108 (varies by state) · Women’s Helpline: 1091 (Police) / 181 · Child Helpline: 1098 · Indian Railways Assistance: 139 · National Highway Accident Helpline: 1033.',
    contactNumber: '100 / 101 / 108',
    officialSourceUrl: 'https://112.gov.in/',
    sourceName: 'Government of India Emergency Directory',
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
    sortOrder: 210,
    status: 'published',
    isBaseline: true,
  },
];
