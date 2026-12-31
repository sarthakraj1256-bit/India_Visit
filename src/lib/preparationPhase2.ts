import { INFO_BASELINE_REVIEWED_DATE } from '@/src/data/infoCenterBaseline';
import { ARRIVAL_ENTRY_POINTS, PURPOSE_BY_ID, type TravellerPreparationProfile } from '@/src/types/preparation';

export const TIMELINE_STORAGE_KEY = 'india-visit:prep-timeline-ticks:v1';
export const ARRIVAL_STORAGE_KEY = 'india-visit:prep-arrival-ticks:v1';
export const SAVED_INFO_STORAGE_KEY = 'india-visit:saved-info-ids:v1';

export const TIMELINE_DISCLAIMER =
  'Planning reminders only — not official government visa processing timelines or approval guarantees. Always confirm exact filing windows and current entry rules on official .gov.in portals.';

export type TimelineStatus = 'upcoming' | 'due_soon' | 'active_window' | 'passed';

export interface TimelineTask {
  id: string;
  label: string;
  sourceName: string;
  sourceUrl: string;
}

export interface TimelineMilestone {
  id: string;
  windowLabel: string;
  title: string;
  description: string;
  offsetDays: number;
  targetDate: string | null;
  status: TimelineStatus;
  tasks: TimelineTask[];
}

function addDaysIso(baseIso: string, offsetDays: number): string | null {
  const ms = Date.parse(`${baseIso}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  const target = new Date(ms + offsetDays * 86_400_000);
  return target.toISOString().slice(0, 10);
}

function classifyOffsetStatus(
  targetDate: string | null,
  todayIso: string,
  offsetDays: number
): TimelineStatus {
  if (!targetDate) return 'upcoming';
  const refMs = Date.parse(`${todayIso}T00:00:00Z`);
  const tgtMs = Date.parse(`${targetDate}T00:00:00Z`);
  if (!Number.isFinite(refMs) || !Number.isFinite(tgtMs)) return 'upcoming';
  const diffDays = Math.round((tgtMs - refMs) / 86_400_000);

  if (diffDays < -7 && offsetDays < 0) return 'passed';
  if (diffDays <= 0) return 'active_window';
  if (diffDays <= 14) return 'due_soon';
  return 'upcoming';
}

/**
 * Generates neutral, date-anchored preparation milestones relative to arrivalDate.
 * Never claims or predicts government visa adjudication times.
 */
export function buildPreparationTimeline(
  profile: TravellerPreparationProfile,
  todayIso?: string
): {
  milestones: TimelineMilestone[];
  lastReviewedDate: string;
} {
  const refToday = todayIso ?? new Date().toISOString().slice(0, 10);
  const purposeMeta = PURPOSE_BY_ID[profile.purposeOfVisit] ?? PURPOSE_BY_ID.other;

  const entryPointMeta = ARRIVAL_ENTRY_POINTS.find((e) => e.id === profile.arrivalEntryPoint);
  const isNonAirport = entryPointMeta?.type === 'land_icp' || entryPointMeta?.type === 'seaport';

  const makeMilestone = (
    id: string,
    windowLabel: string,
    title: string,
    description: string,
    offsetDays: number,
    tasks: TimelineTask[]
  ): TimelineMilestone => {
    const targetDate = addDaysIso(profile.arrivalDate, offsetDays);
    return {
      id,
      windowLabel,
      title,
      description,
      offsetDays,
      targetDate,
      status: classifyOffsetStatus(targetDate, refToday, offsetDays),
      tasks,
    };
  };

  const milestoneEarlyTasks: TimelineTask[] = [
    {
      id: 'tl_passport_check',
      label: 'Self-check that your passport has 6+ months validity from arrival and 2 blank pages',
      sourceName: 'Indian e-Visa Portal (GoI)',
      sourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    },
    {
      id: 'tl_visa_review',
      label: `Review official requirements for ${purposeMeta.label} on the official portal (verify regular vs e-Visa)`,
      sourceName: 'Indian Visa Online (MHA)',
      sourceUrl: 'https://indianvisaonline.gov.in/',
    },
  ];
  if (isNonAirport) {
    milestoneEarlyTasks.push({
      id: 'tl_port_verify',
      label: `Confirm your planned ${entryPointMeta?.type === 'land_icp' ? 'land border ICP' : 'seaport'} is authorized for your visa type`,
      sourceName: 'Bureau of Immigration',
      sourceUrl: 'https://boi.gov.in/',
    });
  }

  const milestoneMidTasks: TimelineTask[] = [
    {
      id: 'tl_insurance',
      label: 'Arrange international travel and medical evacuation insurance covering all trip dates',
      sourceName: 'Incredible India (GoI)',
      sourceUrl: 'https://www.incredibleindia.gov.in/',
    },
    {
      id: 'tl_stays_record',
      label: 'Note your first accommodation name, street address, and contact number for arrival',
      sourceName: 'Bureau of Immigration',
      sourceUrl: 'https://boi.gov.in/',
    },
  ];
  if (profile.accessibilityNeeds) {
    milestoneMidTasks.push({
      id: 'tl_accessibility',
      label: 'Request wheelchair or step-free mobility assistance with airlines and stays in advance',
      sourceName: 'Personal Preference Reminder',
      sourceUrl: 'https://www.incredibleindia.gov.in/',
    });
  }
  if (profile.dietaryNeeds) {
    milestoneMidTasks.push({
      id: 'tl_dietary',
      label: 'Submit noted dietary requirements or allergy information to your airline and first hotel',
      sourceName: 'Personal Preference Reminder',
      sourceUrl: 'https://www.incredibleindia.gov.in/',
    });
  }

  const milestones: TimelineMilestone[] = [
    makeMilestone(
      'ms_early',
      '8–12 weeks before',
      'Verify official visa channel & documents',
      'Review official eligibility, authorized entry ports, and passport validity independently.',
      -70,
      milestoneEarlyTasks
    ),
    makeMilestone(
      'ms_mid',
      '4–6 weeks before',
      'Confirm stays, insurance & comfort arrangements',
      'Organize practical travel protections and first-night arrival details.',
      -35,
      milestoneMidTasks
    ),
    makeMilestone(
      'ms_prep',
      '1–2 weeks before',
      'Review customs, currency & medication rules',
      'Double-check CBIC baggage limits, FEMA currency thresholds, and restricted items before packing.',
      -10,
      [
        {
          id: 'tl_customs_check',
          label: 'Verify CBIC baggage allowance & restricted items (no undeclared satellite phones or drones)',
          sourceName: 'CBIC Customs Guide',
          sourceUrl: 'https://www.cbic.gov.in/',
        },
        {
          id: 'tl_currency_check',
          label: 'Plan INR notes (≤ ₹25,000) and check whether a Currency Declaration Form (CDF) applies',
          sourceName: 'Reserve Bank of India (FEMA)',
          sourceUrl: 'https://www.rbi.org.in/',
        },
        {
          id: 'tl_prescriptions',
          label: 'Pack prescriptions in original boxes and carry copies of doctor prescriptions',
          sourceName: 'CBIC Customs Guide',
          sourceUrl: 'https://www.cbic.gov.in/',
        },
        {
          id: 'tl_cards',
          label: 'Notify card issuers of India travel dates and pack plug adapters (Type C/D/M, 230V)',
          sourceName: 'Incredible India (GoI)',
          sourceUrl: 'https://www.incredibleindia.gov.in/',
        },
      ]
    ),
    makeMilestone(
      'ms_72h',
      '72 hours before landing',
      'Digital e-Arrival Card & offline copies',
      'Complete pre-arrival formalities and save key numbers for offline use.',
      -3,
      [
        {
          id: 'tl_earrival',
          label: 'Check and submit the digital e-Arrival Card within 72 hours prior to landing (when applicable)',
          sourceName: 'Indian Visa Online / BoI',
          sourceUrl: 'https://indianvisaonline.gov.in/evisa/',
        },
        {
          id: 'tl_print_eta',
          label: 'Print copies of your approved visa/ETA, return itinerary, and first hotel address',
          sourceName: 'Bureau of Immigration',
          sourceUrl: 'https://boi.gov.in/',
        },
        {
          id: 'tl_emergency_offline',
          label: 'Save 112 (Emergency), 1800-11-1363 (Tourist Helpline), 1930 (Cyber Crime), and embassy contact offline',
          sourceName: 'ERSS (112.gov.in)',
          sourceUrl: 'https://112.gov.in/',
        },
      ]
    ),
    makeMilestone(
      'ms_arrival',
      'Arrival day',
      'Immigration, customs & authorized transport',
      profile.isFirstVisit
        ? 'Follow the step-by-step arrival sequence inside the terminal before heading to your stay.'
        : 'Proceed through the appropriate immigration and customs channel and keep your entry stamp.',
      0,
      [
        {
          id: 'tl_stamp',
          label: 'Keep passport, printed ETA, and e-Arrival Card ready; check your entry endorsement stamp',
          sourceName: 'Bureau of Immigration',
          sourceUrl: 'https://boi.gov.in/',
        },
        {
          id: 'tl_channel',
          label: 'Exit via Green Channel (nothing to declare) or Red Channel (CDF / dutiable goods)',
          sourceName: 'CBIC Customs Guide',
          sourceUrl: 'https://www.cbic.gov.in/',
        },
        {
          id: 'tl_transport',
          label: 'Use official airport currency counters, SIM booths, and prepaid taxi desks inside the terminal',
          sourceName: 'Incredible India (GoI)',
          sourceUrl: 'https://www.incredibleindia.gov.in/',
        },
      ]
    ),
    makeMilestone(
      'ms_stay',
      'During stay',
      'Registration check & receipts',
      'Simple compliance reminders while travelling inside India and preparing for departure.',
      1,
      [
        {
          id: 'tl_efrro',
          label: 'Verify whether your visa category or duration requires e-FRRO registration after arrival',
          sourceName: 'e-FRRO (indianfrro.gov.in)',
          sourceUrl: 'https://indianfrro.gov.in/',
        },
        {
          id: 'tl_fx_receipts',
          label: 'Retain official bank/authorized dealer receipts if you plan to reconvert INR on exit',
          sourceName: 'Reserve Bank of India',
          sourceUrl: 'https://www.rbi.org.in/',
        },
      ]
    ),
  ];

  return {
    milestones,
    lastReviewedDate: INFO_BASELINE_REVIEWED_DATE,
  };
}

// ── Customs Baggage & Currency (FEMA / RBI) Self-Checks ─────────────────────

export type TravellerCustomsCategory =
  | 'tourist_foreign_origin'
  | 'resident_or_non_tourist'
  | 'land_border';

export interface CustomsCheckInput {
  category: TravellerCustomsCategory;
  dutiableGoodsInr: number;
  liquorLitres: number;
  cigarettesCount: number;
  cigarsCount: number;
  tobaccoGrams: number;
  hasSatellitePhone: boolean;
  hasUnregisteredDrone: boolean;
}

export interface CustomsCheckResult {
  allowanceInr: number;
  excessInr: number;
  indicativeDutyInr: number;
  alcoholOverLimit: boolean;
  tobaccoOverLimit: boolean;
  channel: 'green' | 'red';
  reasons: string[];
  disclaimer: string;
}

export function evaluateCustomsAllowance(input: CustomsCheckInput): CustomsCheckResult {
  const allowanceInr =
    input.category === 'tourist_foreign_origin'
      ? 25_000
      : input.category === 'resident_or_non_tourist'
        ? 75_000
        : 0;

  const goodsValue = Math.max(0, Number.isFinite(input.dutiableGoodsInr) ? input.dutiableGoodsInr : 0);
  const excessInr = Math.max(0, goodsValue - allowanceInr);
  // Typical CBIC baggage rate reference ~38.5% (indicative reference only)
  const indicativeDutyInr = Math.round(excessInr * 0.385);

  const alcoholOverLimit = Math.max(0, input.liquorLitres || 0) > 2;
  const tobaccoOverLimit =
    Math.max(0, input.cigarettesCount || 0) > 100 ||
    Math.max(0, input.cigarsCount || 0) > 25 ||
    Math.max(0, input.tobaccoGrams || 0) > 125;

  const reasons: string[] = [];
  if (input.category === 'land_border' && goodsValue > 0) {
    reasons.push('General duty-free baggage allowance generally does not apply at land border crossings.');
  } else if (excessInr > 0) {
    reasons.push(
      `Declared goods exceed the ₹${allowanceInr.toLocaleString('en-IN')} individual allowance by ₹${excessInr.toLocaleString('en-IN')}.`
    );
  }
  if (alcoholOverLimit) {
    reasons.push('Alcohol exceeds the 2-litre per adult duty-free threshold.');
  }
  if (tobaccoOverLimit) {
    reasons.push('Tobacco exceeds the duty-free limit (100 cigarettes, 25 cigars, or 125g tobacco).');
  }
  if (input.hasSatellitePhone) {
    reasons.push('Satellite phones (e.g., Garmin inReach, Iridium, Thuraya) require prior DoT permission and must be declared.');
  }
  if (input.hasUnregisteredDrone) {
    reasons.push('Unregistered drones (UAS) are restricted and should not be carried undeclared.');
  }

  return {
    allowanceInr,
    excessInr,
    indicativeDutyInr,
    alcoholOverLimit,
    tobaccoOverLimit,
    channel: reasons.length > 0 ? 'red' : 'green',
    reasons,
    disclaimer:
      'Self-check reference based on published CBIC Baggage Rules (allowances cannot be pooled). Indicative 38.5% estimate excludes special items like TVs, bullion, or commercial goods. Always verify directly at cbic.gov.in.',
  };
}

export interface CurrencyCheckInput {
  inrCashNotes: number;
  foreignCashUsd: number;
  totalForeignExchangeUsd: number;
}

export interface CurrencyCheckResult {
  inrExceedsLimit: boolean;
  cashExceedsCdfThreshold: boolean;
  aggregateExceedsCdfThreshold: boolean;
  cdfRequired: boolean;
  channel: 'green' | 'red';
  reasons: string[];
  disclaimer: string;
}

export function evaluateCurrencyDeclaration(input: CurrencyCheckInput): CurrencyCheckResult {
  const inr = Math.max(0, Number.isFinite(input.inrCashNotes) ? input.inrCashNotes : 0);
  const fxCash = Math.max(0, Number.isFinite(input.foreignCashUsd) ? input.foreignCashUsd : 0);
  const fxTotal = Math.max(
    fxCash,
    Number.isFinite(input.totalForeignExchangeUsd) ? input.totalForeignExchangeUsd : 0
  );

  const inrExceedsLimit = inr > 25_000;
  const cashExceedsCdfThreshold = fxCash > 5_000;
  const aggregateExceedsCdfThreshold = fxTotal > 10_000;

  const reasons: string[] = [];
  if (inrExceedsLimit) {
    reasons.push('Indian Rupee (INR) cash notes exceed the general ₹25,000 limit for incoming/outgoing passengers.');
  }
  if (cashExceedsCdfThreshold) {
    reasons.push('Foreign currency cash notes exceed US$ 5,000 equivalent — a Currency Declaration Form (CDF) is required.');
  }
  if (aggregateExceedsCdfThreshold) {
    reasons.push('Aggregate foreign exchange (cash + travellers cheques + notes) exceeds US$ 10,000 equivalent — a CDF is required.');
  }

  return {
    inrExceedsLimit,
    cashExceedsCdfThreshold,
    aggregateExceedsCdfThreshold,
    cdfRequired: cashExceedsCdfThreshold || aggregateExceedsCdfThreshold,
    channel: reasons.length > 0 ? 'red' : 'green',
    reasons,
    disclaimer:
      'Self-check reference based on RBI / FEMA Export & Import of Currency Regulations. Verify exact current thresholds and forms at rbi.org.in and cbic.gov.in.',
  };
}

// ── Personalized Airport Arrival Walkthrough ─────────────────────────────────

export interface ArrivalStep {
  id: string;
  stage: number;
  title: string;
  summary: string;
  tip: string;
}

const PORT_NOTES: Record<string, string> = {
  DEL: 'Indira Gandhi International Airport (Terminal 3 handles most international flights): follow overhead signs for e-Visa / Foreign Passport lanes and authorized prepaid taxi counters inside the terminal.',
  BOM: 'Chhatrapati Shivaji Maharaj International Airport (Terminal 2): dedicated e-Visa counters sit ahead of baggage carousels; official currency, SIM, and taxi desks are inside the arrivals hall.',
  BLR: 'Kempegowda International Airport (Terminal 2 handles international arrivals): use official airport taxi kiosks or the designated Vayu Vajra airport bus bays outside arrivals.',
  MAA: 'Chennai International Airport: follow international arrival signage straight to e-Visa / Foreign Passport booths and use prepaid taxi counters inside the hall.',
  CCU: 'Netaji Subhas Chandra Bose International Airport (Kolkata): follow International Arrivals to immigration desks and verify authorized taxi/app pickup zones outside.',
  HYD: 'Rajiv Gandhi International Airport (Hyderabad): dedicated foreign/e-Visa counters lead directly to baggage claim and the official Pushpak airport bus / prepaid taxi area.',
  COK: 'Cochin International Airport (Terminal 3): concise arrivals hall with official currency exchange and Kerala Tourism / prepaid taxi counters.',
  GOI: 'Goa (Dabolim GOI or Manohar MOPA/GOX): double-check your boarding pass for the exact airport code before booking pickup transfers.',
  LAND_ICP: 'Important: Initial e-Visa entry is generally NOT enabled at land border Immigration Check Posts. Verify on boi.gov.in that your visa type permits entry at your chosen land ICP.',
  SEAPORT: 'Important: Verify your exact seaport or cruise terminal appears on the official e-Visa authorized seaport list before sailing.',
};

export function buildArrivalWalkthrough(entryPointId: string): {
  portLabel: string;
  portNote: string | null;
  isSpecialPort: boolean;
  steps: ArrivalStep[];
} {
  const meta = ARRIVAL_ENTRY_POINTS.find((e) => e.id === entryPointId);
  const portLabel = meta?.label ?? entryPointId ?? 'Indian International Port of Entry';
  const portNote = PORT_NOTES[entryPointId] ?? meta?.note ?? null;
  const isSpecialPort = entryPointId === 'LAND_ICP' || entryPointId === 'SEAPORT';

  const steps: ArrivalStep[] = [
    {
      id: 'arr_step_1',
      stage: 1,
      title: 'Prepare documents before the desk',
      summary: 'Keep your passport, printed e-Visa ETA (or regular visa), digital e-Arrival Card confirmation, and first hotel address accessible.',
      tip: 'Airport Wi-Fi may require an OTP — keep offline copies or printed pages handy.',
    },
    {
      id: 'arr_step_2',
      stage: 2,
      title: isSpecialPort ? 'Use authorized Immigration Check Post desk' : 'Proceed to e-Visa / Foreign Passport lane',
      summary: 'Officers may verify biometric fingerprints and photograph before endorsing entry in your passport.',
      tip: 'Check the entry date and visa stamp carefully before walking away from the desk.',
    },
    {
      id: 'arr_step_3',
      stage: 3,
      title: 'Baggage reclaim',
      summary: 'Follow terminal monitors for your flight carousel number and keep checked-bag claim stubs until you exit the terminal.',
      tip: 'Use free airport baggage trolleys available around the carousel halls.',
    },
    {
      id: 'arr_step_4',
      stage: 4,
      title: 'Customs — Green or Red Channel',
      summary: 'Walk through the Green Channel if carrying nothing to declare within duty-free limits. Use the Red Channel for excess goods, restricted items, or CDF filings.',
      tip: 'You can also check advance customs declarations via the official CBIC ATITHI app.',
    },
    {
      id: 'arr_step_5',
      stage: 5,
      title: 'Currency & SIM inside the arrivals hall',
      summary: 'Use official bank/authorized money-exchange desks and licensed telecom kiosks inside the terminal.',
      tip: 'Retain official currency exchange receipts if you plan to reconvert leftover INR before exiting.',
    },
    {
      id: 'arr_step_6',
      stage: 6,
      title: 'Authorized ground transport',
      summary: 'Book onward rides exclusively through official prepaid taxi booths, airport shuttle buses, or signed app-cab pickup zones.',
      tip: 'Ignore unsolicited transport offers inside or immediately outside the terminal doors.',
    },
  ];

  return { portLabel, portNote, isSpecialPort, steps };
}

// ── Browser-only localStorage Helpers ────────────────────────────────────────

export function loadCheckedMap(storageKey: string): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function saveCheckedMap(storageKey: string, map: Record<string, boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedInfoIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_INFO_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    return [];
  }
}

export function toggleSavedInfoId(currentIds: string[], entryId: string): string[] {
  const next = currentIds.includes(entryId)
    ? currentIds.filter((id) => id !== entryId)
    : [...currentIds, entryId];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SAVED_INFO_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}
