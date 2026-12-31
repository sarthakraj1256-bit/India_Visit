import type {
  CmsArticleStatus,
  CmsMaintenanceReviewStatus,
  CmsReviewFrequency,
  CmsSourceVerificationStatus,
} from '../types/infoCms';

export const DEFAULT_MAINTENANCE_TIMEZONE = 'Asia/Kolkata';

const YMD_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Validates and normalizes an IANA timezone string, falling back safely to Asia/Kolkata.
 */
export function normalizeTimeZone(timeZone?: string): string {
  const candidate = (timeZone ?? '').trim() || DEFAULT_MAINTENANCE_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_MAINTENANCE_TIMEZONE;
  }
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in the specified server-side IANA timezone.
 */
export function getTodayInTimezone(now: Date = new Date(), timeZone?: string): string {
  const tz = normalizeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Extracts a YYYY-MM-DD calendar date string from an ISO date/datetime value in the given timezone.
 */
export function toDateYmdInTimezone(rawDate?: string | null, timeZone?: string): string | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();
  if (YMD_PATTERN.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return getTodayInTimezone(parsed, timeZone);
}

/**
 * Computes signed calendar-day difference: (targetYmd - baseYmd).
 * Positive = target is in the future; 0 = today; Negative = overdue by N days.
 */
export function diffCalendarDays(baseYmd: string, targetYmd: string): number {
  const b = YMD_PATTERN.exec(baseYmd);
  const t = YMD_PATTERN.exec(targetYmd);
  if (!b || !t) return 0;
  const baseUtc = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  const targetUtc = Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3]));
  return Math.round((targetUtc - baseUtc) / 86_400_000);
}

/**
 * Adds a review frequency interval to a YYYY-MM-DD date (server suggestion only — never auto-verifies).
 */
export function computeNextReviewDateFromFrequency(
  baseDateYmd: string,
  frequency: CmsReviewFrequency
): string {
  const match = YMD_PATTERN.exec(baseDateYmd);
  const base = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date();
  const months =
    frequency === 'monthly' ? 1 : frequency === 'quarterly' ? 3 : frequency === 'semi_annual' ? 6 : 12;
  base.setUTCMonth(base.getUTCMonth() + months);
  return base.toISOString().slice(0, 10);
}

export interface ReviewStatusInput {
  nextReviewDate?: string | null;
  lastVerifiedDate?: string | null;
  articleStatus?: CmsArticleStatus;
  verificationStatus?: CmsSourceVerificationStatus;
  requiresVerification?: boolean;
  flaggedForReview?: boolean;
  dueSoonDays?: number;
  now?: Date;
  timeZone?: string;
}

export interface ComputedReviewStatus {
  status: CmsMaintenanceReviewStatus;
  daysUntilDue: number | null;
  todayYmd: string;
  dueDateYmd: string | null;
  timeZone: string;
}

/**
 * Server-side deterministic calculation of review status using a consistent timezone.
 *
 * IMPORTANT:
 * - Changing nextReviewDate NEVER marks content verified; missing lastVerifiedDate or
 *   explicit verification flags still evaluate as `needs_verification`.
 */
export function computeMaintenanceReviewStatus(input: ReviewStatusInput): ComputedReviewStatus {
  const timeZone = normalizeTimeZone(input.timeZone);
  const todayYmd = getTodayInTimezone(input.now ?? new Date(), timeZone);
  const dueDateYmd = toDateYmdInTimezone(input.nextReviewDate, timeZone);
  const dueSoonDays = Math.max(1, Math.min(input.dueSoonDays ?? 30, 120));
  const daysUntilDue = dueDateYmd ? diffCalendarDays(todayYmd, dueDateYmd) : null;

  if (input.articleStatus === 'under_review' || input.articleStatus === 'submitted') {
    return { status: 'under_review', daysUntilDue, todayYmd, dueDateYmd, timeZone };
  }

  if (
    input.flaggedForReview ||
    input.verificationStatus === 'needs_review' ||
    input.verificationStatus === 'inaccessible' ||
    input.verificationStatus === 'broken' ||
    input.verificationStatus === 'unverified' ||
    input.verificationStatus === 'pending_verification'
  ) {
    return { status: 'needs_verification', daysUntilDue, todayYmd, dueDateYmd, timeZone };
  }

  if (!input.lastVerifiedDate || input.requiresVerification) {
    return { status: 'needs_verification', daysUntilDue, todayYmd, dueDateYmd, timeZone };
  }

  if (daysUntilDue === null) {
    return { status: 'needs_verification', daysUntilDue: null, todayYmd, dueDateYmd: null, timeZone };
  }

  if (daysUntilDue < 0) {
    return { status: 'overdue', daysUntilDue, todayYmd, dueDateYmd, timeZone };
  }

  if (daysUntilDue === 0) {
    return { status: 'due_today', daysUntilDue, todayYmd, dueDateYmd, timeZone };
  }

  if (daysUntilDue <= dueSoonDays) {
    return { status: 'due_soon', daysUntilDue, todayYmd, dueDateYmd, timeZone };
  }

  return { status: 'up_to_date', daysUntilDue, todayYmd, dueDateYmd, timeZone };
}

export interface ReminderIntervalMatch {
  matched: boolean;
  kind: 'upcoming' | 'due_today' | 'overdue' | null;
  intervalTag: string | null;
}

/**
 * Checks whether a given daysUntilDue value triggers one of the configured reminder intervals
 * or periodic overdue reminders.
 */
export function matchReminderInterval(
  daysUntilDue: number | null,
  upcomingIntervalsDays: ReadonlyArray<number>,
  overdueRepeatDays: number
): ReminderIntervalMatch {
  if (daysUntilDue === null) {
    return { matched: false, kind: null, intervalTag: null };
  }
  const safeIntervals = Array.from(
    new Set(upcomingIntervalsDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 180))
  ).sort((a, b) => b - a);

  if (daysUntilDue === 0 && safeIntervals.includes(0)) {
    return { matched: true, kind: 'due_today', intervalTag: 'due_today' };
  }

  if (daysUntilDue > 0 && safeIntervals.includes(daysUntilDue)) {
    return { matched: true, kind: 'upcoming', intervalTag: `d-${daysUntilDue}` };
  }

  if (daysUntilDue < 0) {
    const overdueDays = Math.abs(daysUntilDue);
    const repeat = Math.max(1, Math.min(Math.round(overdueRepeatDays || 7), 90));
    if (overdueDays === 1 || overdueDays % repeat === 0) {
      return { matched: true, kind: 'overdue', intervalTag: `overdue-${overdueDays}` };
    }
  }

  return { matched: false, kind: null, intervalTag: null };
}

/**
 * Computes exponential backoff duration in milliseconds for link-monitor retries.
 */
export function computeRetryBackoffMs(retryCount: number, baseSeconds = 60, maxSeconds = 3600): number {
  const safeRetry = Math.max(1, Math.min(Math.round(retryCount), 10));
  const safeBase = Math.max(10, Math.min(Math.round(baseSeconds), 600));
  const seconds = Math.min(safeBase * Math.pow(2, safeRetry - 1), maxSeconds);
  return seconds * 1000;
}
