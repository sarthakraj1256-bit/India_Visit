import crypto from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import type { DataStore, StoreFilter } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import type { UserRole } from '../../../shared/rbac/roles';
import type {
  CmsLinkCheckOutcome,
  CmsLinkMonitorItem,
  CmsLinkMonitorOverview,
  CmsMaintenancePolicy,
  CmsMaintenanceReviewStatus,
  CmsReminderItem,
  CmsRemindersOverview,
  CmsReportType,
  CmsReviewPriority,
  CmsSchedulerStatus,
  CmsTaskStatus,
  InformationArticleRecord,
  InformationAuditLogRecord,
  InformationLinkCheckRecord,
  InformationMaintenanceTaskRecord,
  OfficialSourceRecord,
  UrlHealthCheckResult,
} from '../../../shared/types/infoCms';
import type { NotificationRecord, UserRecord } from '../../../shared/types/api';
import {
  cmsLinkInvestigateSchema,
  cmsLinkMonitorQuerySchema,
  cmsLinkResolveSchema,
  cmsMaintenancePolicyUpdateSchema,
  cmsReminderScheduleUpdateSchema,
  cmsRemindersQuerySchema,
  cmsReportTypeParamSchema,
  cmsSchedulerRunSchema,
  cmsTaskAssignSchema,
  cmsTaskCompleteSchema,
  cmsTaskCreateSchema,
  cmsTaskUpdateSchema,
  cmsTasksQuerySchema,
} from '../../../shared/schemas/infoCms';
import { idParamSchema } from '../../../shared/schemas';
import { escapeCsvCell, redactAuditMap } from '../../../shared/utils/auditRedaction';
import {
  DEFAULT_MAINTENANCE_TIMEZONE,
  computeMaintenanceReviewStatus,
  computeRetryBackoffMs,
  getTodayInTimezone,
  matchReminderInterval,
  normalizeTimeZone,
} from '../../../shared/utils/reviewSchedule';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ServiceUnavailableError,
  RateLimitError,
  UnauthorizedError,
  ValidationError,
} from '../../config/errors';
import { getAuth } from '../../middleware/auth';
import { requirePermission, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { newId, sendSuccess } from '../../utils/sanitize';
import { createCheckRateLimiter } from './urlHealthCheck';
import { invalidatePublicCmsCache } from './publicCache';

const POLICY_CONFIG_ID = 'cms_maintenance_policy';
const SCHEDULER_STATE_CONFIG_ID = 'cms_scheduler_state';

const REPORT_EXPORT_ROLES: ReadonlyArray<UserRole> = ['admin', 'super_admin', 'read_only_admin'];
const POLICY_EDIT_ROLES: ReadonlyArray<UserRole> = ['admin', 'super_admin'];

export const DEFAULT_MAINTENANCE_POLICY: CmsMaintenancePolicy = {
  timezone: DEFAULT_MAINTENANCE_TIMEZONE,
  upcomingReminderIntervalsDays: [30, 14, 7, 0],
  overdueRepeatDays: 7,
  escalationOverdueDays: 14,
  dueSoonWindowDays: 30,
  linkCheckFrequencyHours: 24,
  linkCheckRateLimitPerMinute: 6,
  linkCheckMaxRetries: 3,
  linkCheckBackoffBaseSeconds: 60,
  linkFailureThreshold: 3,
  autoFlagAffectedArticles: true,
};

export interface NotificationDeliveryHookInput {
  recipientUid: string;
  title: string;
  body: string;
  eventType: string;
  resourceType: 'article' | 'source' | 'task' | 'system';
  resourceId: string;
  dueDate?: string | null;
  adminRoute: string;
  idempotencyKey: string;
}

export interface MaintenanceRouterDeps {
  runUrlHealthCheck: (url: string) => Promise<UrlHealthCheckResult>;
  schedulerSecret?: string;
  nowProvider?: () => Date;
  notificationSender?: (note: NotificationRecord) => Promise<void>;
}

function hashKey(prefix: string, raw: string): string {
  const digest = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 32);
  return `${prefix}_${digest}`;
}

function normalizeOutcome(res: UrlHealthCheckResult): CmsLinkCheckOutcome {
  if (res.outcome) return res.outcome;
  if (res.timedOut) return 'timeout';
  if (res.blockedBySsrfGuard) return 'invalid_url';
  if (res.reachable) return res.redirectChain.length > 0 ? 'redirected' : 'reachable';
  if (res.httpStatus && [401, 403, 405, 406, 429, 503].includes(res.httpStatus)) {
    return 'access_restricted';
  }
  if (!res.httpStatus) return 'connection_failed';
  return 'needs_manual_verification';
}

function isFailedOutcome(outcome: CmsLinkCheckOutcome | null | undefined): boolean {
  return (
    outcome === 'timeout' ||
    outcome === 'connection_failed' ||
    outcome === 'invalid_url' ||
    outcome === 'needs_manual_verification'
  );
}

function priorityFromReviewStatus(
  status: CmsMaintenanceReviewStatus,
  daysUntilDue: number | null,
  explicit?: CmsReviewPriority
): CmsReviewPriority {
  if (explicit) return explicit;
  if (status === 'overdue' && daysUntilDue !== null && Math.abs(daysUntilDue) >= 14) return 'urgent';
  if (status === 'overdue' || status === 'due_today') return 'high';
  if (status === 'needs_verification') return 'high';
  if (status === 'due_soon') return 'normal';
  return 'low';
}

export async function loadMaintenancePolicy(store: DataStore): Promise<CmsMaintenancePolicy> {
  if (store.kind === 'unconfigured') return { ...DEFAULT_MAINTENANCE_POLICY };
  const doc = await store.get('integrationConfigs', POLICY_CONFIG_ID);
  if (!doc || !doc.settings || typeof doc.settings !== 'object') {
    return { ...DEFAULT_MAINTENANCE_POLICY };
  }
  const s = doc.settings as Partial<CmsMaintenancePolicy>;
  return {
    timezone: normalizeTimeZone(s.timezone ?? DEFAULT_MAINTENANCE_POLICY.timezone),
    upcomingReminderIntervalsDays:
      Array.isArray(s.upcomingReminderIntervalsDays) && s.upcomingReminderIntervalsDays.length > 0
        ? s.upcomingReminderIntervalsDays
            .filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 180)
            .slice(0, 8)
        : DEFAULT_MAINTENANCE_POLICY.upcomingReminderIntervalsDays,
    overdueRepeatDays:
      typeof s.overdueRepeatDays === 'number' && s.overdueRepeatDays >= 1
        ? Math.min(90, Math.round(s.overdueRepeatDays))
        : DEFAULT_MAINTENANCE_POLICY.overdueRepeatDays,
    escalationOverdueDays:
      typeof s.escalationOverdueDays === 'number' && s.escalationOverdueDays >= 1
        ? Math.min(180, Math.round(s.escalationOverdueDays))
        : DEFAULT_MAINTENANCE_POLICY.escalationOverdueDays,
    dueSoonWindowDays:
      typeof s.dueSoonWindowDays === 'number' && s.dueSoonWindowDays >= 1
        ? Math.min(120, Math.round(s.dueSoonWindowDays))
        : DEFAULT_MAINTENANCE_POLICY.dueSoonWindowDays,
    linkCheckFrequencyHours:
      typeof s.linkCheckFrequencyHours === 'number' && s.linkCheckFrequencyHours >= 1
        ? Math.min(720, Math.round(s.linkCheckFrequencyHours))
        : DEFAULT_MAINTENANCE_POLICY.linkCheckFrequencyHours,
    linkCheckRateLimitPerMinute:
      typeof s.linkCheckRateLimitPerMinute === 'number' && s.linkCheckRateLimitPerMinute >= 1
        ? Math.min(30, Math.round(s.linkCheckRateLimitPerMinute))
        : DEFAULT_MAINTENANCE_POLICY.linkCheckRateLimitPerMinute,
    linkCheckMaxRetries:
      typeof s.linkCheckMaxRetries === 'number' && s.linkCheckMaxRetries >= 0
        ? Math.min(5, Math.round(s.linkCheckMaxRetries))
        : DEFAULT_MAINTENANCE_POLICY.linkCheckMaxRetries,
    linkCheckBackoffBaseSeconds:
      typeof s.linkCheckBackoffBaseSeconds === 'number' && s.linkCheckBackoffBaseSeconds >= 10
        ? Math.min(600, Math.round(s.linkCheckBackoffBaseSeconds))
        : DEFAULT_MAINTENANCE_POLICY.linkCheckBackoffBaseSeconds,
    linkFailureThreshold:
      typeof s.linkFailureThreshold === 'number' && s.linkFailureThreshold >= 1
        ? Math.min(10, Math.round(s.linkFailureThreshold))
        : DEFAULT_MAINTENANCE_POLICY.linkFailureThreshold,
    autoFlagAffectedArticles:
      typeof s.autoFlagAffectedArticles === 'boolean'
        ? s.autoFlagAffectedArticles
        : DEFAULT_MAINTENANCE_POLICY.autoFlagAffectedArticles,
    updatedByUid: doc.updatedByUid,
    updatedAt: doc.updatedAt,
  };
}

export async function loadSchedulerStatus(
  store: DataStore,
  schedulerSecret?: string
): Promise<CmsSchedulerStatus> {
  const secretConfigured = Boolean(schedulerSecret && schedulerSecret.length >= 16);
  const stateDoc =
    store.kind !== 'unconfigured'
      ? await store.get('integrationConfigs', SCHEDULER_STATE_CONFIG_ID)
      : null;
  const s = (stateDoc?.settings ?? {}) as Record<string, unknown>;
  return {
    mode: secretConfigured ? 'external_cron_configured' : 'manual_only_pending_deployment',
    isAutomatedRunning: false, // Honest: no unattended in-process cron loop runs in preview containers
    secretConfigured,
    lastReminderRunAt: typeof s.lastReminderRunAt === 'string' ? s.lastReminderRunAt : null,
    lastLinkMonitorRunAt: typeof s.lastLinkMonitorRunAt === 'string' ? s.lastLinkMonitorRunAt : null,
    lastReminderSummary: typeof s.lastReminderSummary === 'string' ? s.lastReminderSummary : null,
    lastLinkMonitorSummary:
      typeof s.lastLinkMonitorSummary === 'string' ? s.lastLinkMonitorSummary : null,
    deploymentNote: secretConfigured
      ? 'External scheduler trigger endpoint is enabled via CMS_SCHEDULER_SECRET. Attach Cloud Scheduler or cron to POST /api/v1/admin/information-centre/scheduler/trigger for unattended runs.'
      : 'No background scheduler is running in this environment. Set CMS_SCHEDULER_SECRET and attach Cloud Scheduler (or run sweeps manually here) to activate automated reminders and link monitoring.',
  };
}

async function fetchBoundedCollection<T extends keyof import('../../repositories/store').CollectionTypeMap>(
  store: DataStore,
  collection: T,
  filters: StoreFilter[] = [],
  maxPages = 5
): Promise<Array<import('../../repositories/store').CollectionTypeMap[T]>> {
  if (store.kind === 'unconfigured') return [];
  const collected: Array<import('../../repositories/store').CollectionTypeMap[T]> = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i += 1) {
    const page = await store.query(collection, {
      filters,
      limit: 50,
      cursor,
    });
    collected.push(...page.items);
    if (!page.hasMore || !page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return collected;
}

async function recordMaintenanceAudit(
  store: DataStore,
  audit: AuditService,
  input: {
    actorUid: string;
    actorRole: UserRole;
    action: string;
    resourceType: InformationAuditLogRecord['resourceType'];
    resourceId: string;
    resourceLabel?: string;
    outcome: 'success' | 'denied' | 'failure';
    summary: string;
    reason?: string;
    previousValues?: Record<string, unknown>;
    newValues?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    requestId: string;
  }
) {
  const nowIso = new Date().toISOString();
  const safePrev = redactAuditMap(input.previousValues);
  const safeNew = redactAuditMap(input.newValues);
  const safeMeta = redactAuditMap(input.metadata);
  const entry: InformationAuditLogRecord = {
    id: newId('cmsaud'),
    actorUid: input.actorUid,
    actorRole: input.actorRole,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    resourceLabel: input.resourceLabel,
    entityVersion: null,
    outcome: input.outcome,
    summary: redactAuditMap({ summary: input.summary })?.summary as string | undefined,
    reason: input.reason
      ? (redactAuditMap({ reason: input.reason })?.reason as string | undefined)
      : undefined,
    previousValues: safePrev,
    newValues: safeNew,
    metadata: safeMeta,
    requestId: input.requestId,
    createdAt: nowIso,
  };
  if (store.kind !== 'unconfigured') {
    await store.set('informationAuditLogs', entry.id, entry);
  }
  await audit.record({
    actorUid: input.actorUid,
    actorRole: input.actorRole,
    action: input.action,
    resourceType: `info_cms_${input.resourceType}`,
    resourceId: input.resourceId,
    outcome: input.outcome,
    requestId: input.requestId,
    metadata: safeMeta,
  });
}

async function deliverMaintenanceNotification(
  store: DataStore,
  audit: AuditService,
  input: NotificationDeliveryHookInput,
  deps: {
    actorUid: string;
    actorRole: UserRole;
    requestId: string;
    now: Date;
    notificationSender?: (note: NotificationRecord) => Promise<void>;
  }
): Promise<'delivered' | 'deduped' | 'skipped_preference' | 'failed'> {
  if (store.kind === 'unconfigured') return 'failed';

  // Only deliver internal CMS alerts to active staff/CMS users — never travellers
  const recipient = await store.get('users', input.recipientUid);
  if (
    !recipient ||
    recipient.status !== 'active' ||
    recipient.role === 'traveller' ||
    recipient.role === 'partner_owner' ||
    recipient.role === 'partner_staff'
  ) {
    return 'skipped_preference';
  }

  // Respect user notification preferences when opted out
  const isLinkAlert =
    input.eventType === 'broken_source_link' || input.eventType === 'source_inaccessible';
  if (isLinkAlert && recipient.notificationPreferences?.cmsLinkAlertsEnabled === false) {
    return 'skipped_preference';
  }
  if (!isLinkAlert && recipient.notificationPreferences?.cmsRemindersEnabled === false) {
    return 'skipped_preference';
  }

  const idemDocId = hashKey('cmsnotif', input.idempotencyKey);
  const existingKey = await store.get('idempotencyKeys', idemDocId);
  if (existingKey) {
    return 'deduped';
  }

  const note: NotificationRecord = {
    id: newId('ntf'),
    recipientUid: input.recipientUid,
    title: input.title,
    body: input.body,
    category: 'system',
    read: false,
    createdAt: deps.now.toISOString(),
    eventType: input.eventType,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    dueDate: input.dueDate ?? null,
    adminRoute: input.adminRoute,
    deliveryStatus: 'delivered',
    deliveryError: null,
    idempotencyKey: input.idempotencyKey,
    isInternalAdmin: true,
  };

  try {
    if (deps.notificationSender) {
      await deps.notificationSender(note);
    }
    await store.set('notifications', note.id, note);
    await store.set('idempotencyKeys', idemDocId, {
      key: idemDocId,
      actorUid: deps.actorUid,
      scope: `cms_notif:${input.eventType}`,
      statusCode: 200,
      responseBody: { notificationId: note.id },
      createdAt: deps.now.toISOString(),
      expiresAt: new Date(deps.now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString(),
    });
    return 'delivered';
  } catch (err) {
    const errMsg = err instanceof Error ? err.message.slice(0, 200) : 'Notification delivery failed';
    await store.set('notifications', note.id, {
      ...note,
      deliveryStatus: 'failed',
      deliveryError: errMsg,
    });
    await recordMaintenanceAudit(store, audit, {
      actorUid: deps.actorUid,
      actorRole: deps.actorRole,
      action: 'cms.reminder_delivery_failed',
      resourceType: input.resourceType === 'task' ? 'task' : input.resourceType === 'source' ? 'source' : 'article',
      resourceId: input.resourceId,
      outcome: 'failure',
      summary: `Failed to deliver ${input.eventType} notification to ${input.recipientUid}`,
      metadata: { eventType: input.eventType, error: errMsg },
      requestId: deps.requestId,
    });
    return 'failed';
  }
}

async function listActiveRoleUids(store: DataStore, roles: UserRole[]): Promise<string[]> {
  if (store.kind === 'unconfigured') return [];
  const page = await store.query('users', {
    filters: [
      { field: 'role', op: 'in', value: roles },
      { field: 'status', op: '==', value: 'active' },
    ],
    limit: 25,
  });
  return page.items.map((u) => u.uid);
}

export async function runReminderSweep(
  store: DataStore,
  audit: AuditService,
  options: {
    actorUid: string;
    actorRole: UserRole;
    requestId: string;
    now: Date;
    idempotencyKey?: string;
    notificationSender?: (note: NotificationRecord) => Promise<void>;
  }
) {
  const policy = await loadMaintenancePolicy(store);
  const todayYmd = getTodayInTimezone(options.now, policy.timezone);
  const articles = await fetchBoundedCollection(store, 'informationArticles', [
    { field: 'status', op: '==', value: 'published' },
  ]);
  const sources = await fetchBoundedCollection(store, 'officialSources');
  const activeSources = sources.filter((s) => s.verificationStatus !== 'archived');

  const adminUids = await listActiveRoleUids(store, ['admin', 'super_admin']);
  const superAdminUids = await listActiveRoleUids(store, ['super_admin']);

  let delivered = 0;
  let deduped = 0;
  let failed = 0;
  let escalated = 0;
  let missingAssignments = 0;
  let evaluated = 0;

  const notifyOne = async (input: NotificationDeliveryHookInput) => {
    const res = await deliverMaintenanceNotification(store, audit, input, options);
    if (res === 'delivered') delivered += 1;
    else if (res === 'deduped') deduped += 1;
    else if (res === 'failed') failed += 1;
  };

  for (const art of articles) {
    evaluated += 1;
    const calc = computeMaintenanceReviewStatus({
      nextReviewDate: art.nextReviewDate,
      lastVerifiedDate: art.lastVerifiedDate,
      articleStatus: art.status,
      requiresVerification: art.requiresVerification,
      flaggedForReview: art.flaggedForReview,
      dueSoonDays: policy.dueSoonWindowDays,
      now: options.now,
      timeZone: policy.timezone,
    });
    const match = matchReminderInterval(
      calc.daysUntilDue,
      policy.upcomingReminderIntervalsDays,
      policy.overdueRepeatDays
    );

    if (match.matched && match.kind && match.intervalTag) {
      const eventType =
        match.kind === 'overdue'
          ? 'review_overdue'
          : match.kind === 'due_today'
            ? 'review_due_today'
            : 'upcoming_review';
      const titlePrefix =
        match.kind === 'overdue'
          ? 'Overdue review'
          : match.kind === 'due_today'
            ? 'Review due today'
            : 'Upcoming review';
      const explanation =
        match.kind === 'overdue'
          ? `Article review is ${Math.abs(calc.daysUntilDue ?? 0)} day(s) overdue.`
          : match.kind === 'due_today'
            ? 'Article is scheduled for verification review today.'
            : `Article review is due in ${calc.daysUntilDue} day(s).`;

      const recipients = new Set<string>();
      if (art.reviewerId) {
        recipients.add(art.reviewerId);
      } else {
        missingAssignments += 1;
        for (const uid of adminUids) recipients.add(uid);
        for (const uid of adminUids) {
          await notifyOne({
            recipientUid: uid,
            title: `Missing reviewer assignment: ${art.title}`,
            body: `Article "${art.title}" (${calc.dueDateYmd ?? 'no date'}) needs a reviewer assigned.`,
            eventType: 'review_assignment_missing',
            resourceType: 'article',
            resourceId: art.id,
            dueDate: calc.dueDateYmd,
            adminRoute: `/admin/information-centre/reminders`,
            idempotencyKey: `missing:article:${art.id}:${todayYmd}:${uid}`,
          });
        }
      }
      for (const uid of adminUids) recipients.add(uid);

      if (
        match.kind === 'overdue' &&
        calc.daysUntilDue !== null &&
        Math.abs(calc.daysUntilDue) >= policy.escalationOverdueDays
      ) {
        escalated += 1;
        for (const uid of superAdminUids) recipients.add(uid);
      }

      for (const uid of recipients) {
        await notifyOne({
          recipientUid: uid,
          title: `${titlePrefix}: ${art.title}`,
          body: `${explanation} Due: ${calc.dueDateYmd ?? 'unset'}.`,
          eventType,
          resourceType: 'article',
          resourceId: art.id,
          dueDate: calc.dueDateYmd,
          adminRoute: `/admin/information-centre/reviews/${art.id}`,
          idempotencyKey: `rem:article:${art.id}:${match.intervalTag}:${todayYmd}:${uid}`,
        });
      }
    }
  }

  for (const src of activeSources) {
    evaluated += 1;
    const calc = computeMaintenanceReviewStatus({
      nextReviewDate: src.nextVerificationDate,
      lastVerifiedDate: src.lastVerifiedDate,
      verificationStatus: src.verificationStatus,
      dueSoonDays: policy.dueSoonWindowDays,
      now: options.now,
      timeZone: policy.timezone,
    });
    const match = matchReminderInterval(
      calc.daysUntilDue,
      policy.upcomingReminderIntervalsDays,
      policy.overdueRepeatDays
    );
    if (!match.matched || !match.kind || !match.intervalTag) continue;

    const eventType =
      match.kind === 'overdue'
        ? 'review_overdue'
        : match.kind === 'due_today'
          ? 'review_due_today'
          : 'upcoming_review';
    const recipients = new Set<string>(adminUids);
    if (src.assignedAdminUid) {
      recipients.add(src.assignedAdminUid);
    } else {
      missingAssignments += 1;
      for (const uid of adminUids) {
        await notifyOne({
          recipientUid: uid,
          title: `Missing source owner: ${src.resourceTitle}`,
          body: `Official source "${src.resourceTitle}" is due for verification without an assigned administrator.`,
          eventType: 'review_assignment_missing',
          resourceType: 'source',
          resourceId: src.id,
          dueDate: calc.dueDateYmd,
          adminRoute: `/admin/information-centre/sources/${src.id}`,
          idempotencyKey: `missing:source:${src.id}:${todayYmd}:${uid}`,
        });
      }
    }
    if (
      match.kind === 'overdue' &&
      calc.daysUntilDue !== null &&
      Math.abs(calc.daysUntilDue) >= policy.escalationOverdueDays
    ) {
      escalated += 1;
      for (const uid of superAdminUids) recipients.add(uid);
    }

    for (const uid of recipients) {
      await notifyOne({
        recipientUid: uid,
        title: `Source ${match.kind === 'overdue' ? 'overdue' : match.kind === 'due_today' ? 'due today' : 'review upcoming'}: ${src.resourceTitle}`,
        body: `Official source (${src.authorityName}) verification due ${calc.dueDateYmd ?? 'unset'}.`,
        eventType,
        resourceType: 'source',
        resourceId: src.id,
        dueDate: calc.dueDateYmd,
        adminRoute: `/admin/information-centre/sources/${src.id}`,
        idempotencyKey: `rem:source:${src.id}:${match.intervalTag}:${todayYmd}:${uid}`,
      });
    }
  }

  const summary = `Evaluated ${evaluated} record(s); delivered ${delivered}, deduped ${deduped}, failed ${failed}, escalated ${escalated}, missing assignments ${missingAssignments}.`;

  const prevState = await store.get('integrationConfigs', SCHEDULER_STATE_CONFIG_ID);
  await store.set('integrationConfigs', SCHEDULER_STATE_CONFIG_ID, {
    id: SCHEDULER_STATE_CONFIG_ID,
    provider: 'cms_scheduler',
    enabled: true,
    settings: {
      ...(prevState?.settings ?? {}),
      lastReminderRunAt: options.now.toISOString(),
      lastReminderSummary: summary,
    },
    updatedByUid: options.actorUid,
    updatedAt: options.now.toISOString(),
  });

  await recordMaintenanceAudit(store, audit, {
    actorUid: options.actorUid,
    actorRole: options.actorRole,
    action: 'cms.reminder_sweep_completed',
    resourceType: 'scheduler',
    resourceId: SCHEDULER_STATE_CONFIG_ID,
    outcome: failed > 0 ? 'failure' : 'success',
    summary,
    metadata: {
      todayYmd,
      timezone: policy.timezone,
      evaluated,
      delivered,
      deduped,
      failed,
      escalated,
      missingAssignments,
    },
    requestId: options.requestId,
  });

  return {
    todayYmd,
    timezone: policy.timezone,
    evaluated,
    delivered,
    deduped,
    failed,
    escalated,
    missingAssignments,
    summary,
  };
}

async function performSingleSourceLinkCheck(
  store: DataStore,
  audit: AuditService,
  source: OfficialSourceRecord,
  policy: CmsMaintenancePolicy,
  options: {
    actorUid: string;
    actorRole: UserRole;
    requestId: string;
    triggerMode: 'manual' | 'scheduled_sweep';
    runUrlHealthCheck: (url: string) => Promise<UrlHealthCheckResult>;
    now: Date;
    notificationSender?: (note: NotificationRecord) => Promise<void>;
  }
) {
  const result = await options.runUrlHealthCheck(source.officialUrl);
  const outcome = normalizeOutcome(result);
  const failed = isFailedOutcome(outcome);
  const prevConsecutive = source.consecutiveFailures ?? 0;
  const consecutiveFailures = failed ? prevConsecutive + 1 : 0;
  const retryCount = failed ? (source.retryCount ?? 0) + 1 : 0;
  const backoffMs = failed
    ? computeRetryBackoffMs(retryCount, policy.linkCheckBackoffBaseSeconds)
    : policy.linkCheckFrequencyHours * 3_600_000;
  const nextCheckEligibleAt = new Date(options.now.getTime() + backoffMs).toISOString();

  const checkRecord: InformationLinkCheckRecord = {
    id: newId('lnkchk'),
    sourceId: source.id,
    url: source.officialUrl,
    checkedAt: result.checkedAt || options.now.toISOString(),
    httpStatus: result.httpStatus,
    redirectUrl: result.finalUrl && result.finalUrl !== source.officialUrl ? result.finalUrl : null,
    responseTimeMs: result.responseTimeMs ?? null,
    outcome,
    errorDetails: failed || outcome === 'access_restricted' ? result.reason : null,
    retryCount,
    requiresManualVerification: result.requiresManualVerification,
    blockedBySsrfGuard: result.blockedBySsrfGuard,
    triggeredByUid: options.actorUid,
    triggerMode: options.triggerMode,
    createdAt: options.now.toISOString(),
  };

  await store.set('informationLinkChecks', checkRecord.id, checkRecord);

  // IMPORTANT: Automated checks NEVER mark a source verified, NEVER mark it broken automatically,
  // and NEVER change published article status.
  const updatedSource: OfficialSourceRecord = {
    ...source,
    lastCheckedDate: checkRecord.checkedAt,
    lastSuccessfulCheck: result.reachable ? checkRecord.checkedAt : source.lastSuccessfulCheck,
    lastFailedCheck: failed ? checkRecord.checkedAt : source.lastFailedCheck,
    lastHttpStatus: result.httpStatus,
    lastRedirectUrl: checkRecord.redirectUrl,
    lastResponseTimeMs: checkRecord.responseTimeMs,
    lastCheckOutcome: outcome,
    lastCheckError: checkRecord.errorDetails,
    consecutiveFailures,
    retryCount,
    nextCheckEligibleAt,
    requiresManualInvestigation:
      source.requiresManualInvestigation ||
      failed ||
      outcome === 'access_restricted' ||
      outcome === 'redirected',
    manualCheckReason:
      failed || outcome === 'access_restricted' ? result.reason : source.manualCheckReason,
    lockVersion: (source.lockVersion ?? 1) + 1,
    updatedAt: options.now.toISOString(),
  };
  await store.set('officialSources', source.id, updatedSource);

  // Flag linked articles for human review ONLY when failure threshold reached (never unpublish!)
  let flaggedArticles = 0;
  if (failed && policy.autoFlagAffectedArticles && consecutiveFailures >= policy.linkFailureThreshold) {
    const articles = await fetchBoundedCollection(store, 'informationArticles', [
      { field: 'sourceId', op: '==', value: source.id },
    ]);
    for (const art of articles) {
      if (art.status === 'published' && !art.flaggedForReview) {
        await store.set('informationArticles', art.id, {
          ...art,
          flaggedForReview: true,
          flagReason: `Source "${source.resourceTitle}" failed ${consecutiveFailures} consecutive automated check(s) (${outcome}). Manual review required — article remains published.`,
          flaggedAt: options.now.toISOString(),
          updatedAt: options.now.toISOString(),
        });
        flaggedArticles += 1;
      }
    }
    invalidatePublicCmsCache();

    const recipients = new Set<string>(await listActiveRoleUids(store, ['admin', 'super_admin']));
    if (source.assignedAdminUid) recipients.add(source.assignedAdminUid);
    const dayKey = getTodayInTimezone(options.now, policy.timezone);
    for (const uid of recipients) {
      await deliverMaintenanceNotification(
        store,
        audit,
        {
          recipientUid: uid,
          title: `Source link issue: ${source.resourceTitle}`,
          body: `${source.authorityName} URL returned "${outcome}" (${consecutiveFailures}x). Manual verification required before changing published content.`,
          eventType: outcome === 'access_restricted' ? 'source_inaccessible' : 'broken_source_link',
          resourceType: 'source',
          resourceId: source.id,
          dueDate: null,
          adminRoute: `/admin/information-centre/link-monitor`,
          idempotencyKey: `lnkalert:${source.id}:${outcome}:${dayKey}:${uid}`,
        },
        {
          actorUid: options.actorUid,
          actorRole: options.actorRole,
          requestId: options.requestId,
          now: options.now,
          notificationSender: options.notificationSender,
        }
      );
    }
  }

  await recordMaintenanceAudit(store, audit, {
    actorUid: options.actorUid,
    actorRole: options.actorRole,
    action: 'cms.link_check_executed',
    resourceType: 'source',
    resourceId: source.id,
    resourceLabel: source.resourceTitle,
    outcome: failed ? 'failure' : 'success',
    summary: `Checked "${source.resourceTitle}" → ${outcome} (HTTP ${result.httpStatus ?? 'n/a'}, consecutive failures: ${consecutiveFailures})`,
    metadata: {
      outcome,
      httpStatus: result.httpStatus,
      responseTimeMs: checkRecord.responseTimeMs,
      consecutiveFailures,
      retryCount,
      flaggedArticles,
      triggerMode: options.triggerMode,
      blockedBySsrfGuard: result.blockedBySsrfGuard,
    },
    requestId: options.requestId,
  });

  return { source: updatedSource, check: checkRecord, flaggedArticles };
}

export async function runLinkMonitorSweep(
  store: DataStore,
  audit: AuditService,
  options: {
    actorUid: string;
    actorRole: UserRole;
    requestId: string;
    now: Date;
    forceCheck?: boolean;
    rateLimiter: ReturnType<typeof createCheckRateLimiter>;
    runUrlHealthCheck: (url: string) => Promise<UrlHealthCheckResult>;
    notificationSender?: (note: NotificationRecord) => Promise<void>;
  }
) {
  const policy = await loadMaintenancePolicy(store);
  const sources = await fetchBoundedCollection(store, 'officialSources');
  const active = sources.filter((s) => s.verificationStatus !== 'archived');

  let checked = 0;
  let skippedCooldown = 0;
  let skippedRateLimit = 0;
  let failed = 0;
  let flaggedArticlesTotal = 0;

  const maxPerSweep = Math.min(policy.linkCheckRateLimitPerMinute, 15);
  for (const source of active) {
    if (checked >= maxPerSweep) {
      skippedRateLimit += 1;
      continue;
    }
    if (
      !options.forceCheck &&
      source.nextCheckEligibleAt &&
      new Date(source.nextCheckEligibleAt).getTime() > options.now.getTime()
    ) {
      skippedCooldown += 1;
      continue;
    }
    const token = options.rateLimiter.tryConsume(
      options.now.getTime(),
      policy.linkCheckRateLimitPerMinute
    );
    if (!token.allowed) {
      skippedRateLimit += 1;
      continue;
    }

    const res = await performSingleSourceLinkCheck(store, audit, source, policy, {
      actorUid: options.actorUid,
      actorRole: options.actorRole,
      requestId: options.requestId,
      triggerMode: 'scheduled_sweep',
      runUrlHealthCheck: options.runUrlHealthCheck,
      now: options.now,
      notificationSender: options.notificationSender,
    });
    checked += 1;
    if (isFailedOutcome(res.check.outcome)) failed += 1;
    flaggedArticlesTotal += res.flaggedArticles;
  }

  const summary = `Checked ${checked} source(s); ${failed} failed, ${skippedCooldown} in cooldown/backoff, ${skippedRateLimit} deferred by rate limit, ${flaggedArticlesTotal} article(s) flagged for review.`;

  const prevState = await store.get('integrationConfigs', SCHEDULER_STATE_CONFIG_ID);
  await store.set('integrationConfigs', SCHEDULER_STATE_CONFIG_ID, {
    id: SCHEDULER_STATE_CONFIG_ID,
    provider: 'cms_scheduler',
    enabled: true,
    settings: {
      ...(prevState?.settings ?? {}),
      lastLinkMonitorRunAt: options.now.toISOString(),
      lastLinkMonitorSummary: summary,
    },
    updatedByUid: options.actorUid,
    updatedAt: options.now.toISOString(),
  });

  await recordMaintenanceAudit(store, audit, {
    actorUid: options.actorUid,
    actorRole: options.actorRole,
    action: 'cms.link_monitor_sweep_completed',
    resourceType: 'scheduler',
    resourceId: SCHEDULER_STATE_CONFIG_ID,
    outcome: 'success',
    summary,
    metadata: { checked, failed, skippedCooldown, skippedRateLimit, flaggedArticlesTotal },
    requestId: options.requestId,
  });

  return { checked, failed, skippedCooldown, skippedRateLimit, flaggedArticlesTotal, summary };
}

/**
 * Constant-time secret check for external cron scheduler trigger endpoint
 * mounted BEFORE requireAuth in server/app.ts.
 */
export function createSchedulerTriggerHandler(
  store: DataStore,
  audit: AuditService,
  deps: MaintenanceRouterDeps
): RequestHandler {
  const rateLimiter = createCheckRateLimiter(6);
  return async (req, res, next) => {
    try {
      const configured = deps.schedulerSecret;
      if (!configured || configured.length < 16) {
        throw new ServiceUnavailableError(
          'External scheduler trigger is not configured. Set CMS_SCHEDULER_SECRET on the server.'
        );
      }
      const provided = String(req.headers['x-scheduler-secret'] ?? '');
      const configuredDigest = crypto.createHash('sha256').update(configured, 'utf8').digest();
      const providedDigest = crypto.createHash('sha256').update(provided, 'utf8').digest();
      if (!provided || !crypto.timingSafeEqual(configuredDigest, providedDigest)) {
        throw new UnauthorizedError('Invalid scheduler authentication credential.');
      }

      const parsed = cmsSchedulerRunSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new ValidationError('Invalid scheduler run payload.');
      }
      const now = deps.nowProvider ? deps.nowProvider() : new Date();
      const requestId = String(res.locals.requestId ?? newId('sched'));
      const mode = parsed.data.mode;

      const reminderResult =
        mode === 'reminders' || mode === 'all'
          ? await runReminderSweep(store, audit, {
              actorUid: 'system_scheduler',
              actorRole: 'super_admin',
              requestId,
              now,
              idempotencyKey: parsed.data.idempotencyKey,
              notificationSender: deps.notificationSender,
            })
          : null;

      const linkResult =
        mode === 'link_monitor' || mode === 'all'
          ? await runLinkMonitorSweep(store, audit, {
              actorUid: 'system_scheduler',
              actorRole: 'super_admin',
              requestId,
              now,
              forceCheck: false,
              rateLimiter,
              runUrlHealthCheck: deps.runUrlHealthCheck,
              notificationSender: deps.notificationSender,
            })
          : null;

      sendSuccess(res, 200, {
        mode,
        executedAt: now.toISOString(),
        reminders: reminderResult,
        linkMonitor: linkResult,
      });
    } catch (err) {
      next(err);
    }
  };
}

export function createInfoCmsMaintenanceRouter(
  store: DataStore,
  audit: AuditService,
  deps: MaintenanceRouterDeps
): Router {
  const router = Router();
  const rateLimiter = createCheckRateLimiter(6);
  const nowFn = deps.nowProvider ?? (() => new Date());

  // =========================================================================
  // 1. Policy & Scheduler Status
  // =========================================================================
  router.get('/maintenance/policy', requirePermission('info_cms:view'), async (_req, res, next) => {
    try {
      const policy = await loadMaintenancePolicy(store);
      sendSuccess(res, 200, policy);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/maintenance/policy',
    requirePermission('info_cms:view'),
    requireVerifiedEmail(),
    validateBody(cmsMaintenancePolicyUpdateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        if (!POLICY_EDIT_ROLES.includes(auth.role)) {
          throw new ForbiddenError('Only Admins and Super Admins can configure maintenance intervals.');
        }
        const requestId = String(res.locals.requestId ?? 'unknown');
        const current = await loadMaintenancePolicy(store);
        const patch = req.body as Partial<CmsMaintenancePolicy>;
        const nextPolicy: CmsMaintenancePolicy = {
          ...current,
          ...patch,
          timezone: patch.timezone ? normalizeTimeZone(patch.timezone) : current.timezone,
          updatedByUid: auth.uid,
          updatedAt: nowFn().toISOString(),
        };

        await store.set('integrationConfigs', POLICY_CONFIG_ID, {
          id: POLICY_CONFIG_ID,
          provider: 'cms_maintenance',
          enabled: true,
          settings: nextPolicy as unknown as Record<string, unknown>,
          updatedByUid: auth.uid,
          updatedAt: nextPolicy.updatedAt!,
        });

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.maintenance_policy_updated',
          resourceType: 'settings',
          resourceId: POLICY_CONFIG_ID,
          outcome: 'success',
          summary: 'Updated CMS maintenance reminder and link-monitoring intervals',
          previousValues: {
            timezone: current.timezone,
            overdueRepeatDays: current.overdueRepeatDays,
            linkCheckFrequencyHours: current.linkCheckFrequencyHours,
            linkFailureThreshold: current.linkFailureThreshold,
          },
          newValues: {
            timezone: nextPolicy.timezone,
            overdueRepeatDays: nextPolicy.overdueRepeatDays,
            linkCheckFrequencyHours: nextPolicy.linkCheckFrequencyHours,
            linkFailureThreshold: nextPolicy.linkFailureThreshold,
          },
          requestId,
        });

        sendSuccess(res, 200, nextPolicy);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/maintenance/scheduler-status',
    requirePermission('info_cms:view'),
    async (_req, res, next) => {
      try {
        const status = await loadSchedulerStatus(store, deps.schedulerSecret);
        sendSuccess(res, 200, status);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/scheduler/run',
    requirePermission('info_cms:view'),
    requireVerifiedEmail(),
    validateBody(cmsSchedulerRunSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        if (!POLICY_EDIT_ROLES.includes(auth.role)) {
          throw new ForbiddenError('Only Admins and Super Admins can run maintenance sweeps.');
        }
        const body = req.body as {
          mode: 'reminders' | 'link_monitor' | 'all';
          idempotencyKey?: string;
          forceCheck?: boolean;
        };
        const now = nowFn();
        const requestId = String(res.locals.requestId ?? 'unknown');

        const reminders =
          body.mode === 'reminders' || body.mode === 'all'
            ? await runReminderSweep(store, audit, {
                actorUid: auth.uid,
                actorRole: auth.role,
                requestId,
                now,
                idempotencyKey: body.idempotencyKey,
                notificationSender: deps.notificationSender,
              })
            : null;
        const linkMonitor =
          body.mode === 'link_monitor' || body.mode === 'all'
            ? await runLinkMonitorSweep(store, audit, {
                actorUid: auth.uid,
                actorRole: auth.role,
                requestId,
                now,
                forceCheck: Boolean(body.forceCheck),
                rateLimiter,
                runUrlHealthCheck: deps.runUrlHealthCheck,
                notificationSender: deps.notificationSender,
              })
            : null;

        sendSuccess(res, 200, { mode: body.mode, executedAt: now.toISOString(), reminders, linkMonitor });
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // 2. Review Reminders Dashboard & Schedule Controls
  // =========================================================================
  router.get('/reminders/overview', requirePermission('info_cms:view'), async (_req, res, next) => {
    try {
      const policy = await loadMaintenancePolicy(store);
      const now = nowFn();
      const todayYmd = getTodayInTimezone(now, policy.timezone);
      const [articles, sources, tasks, failedAudits, scheduler] = await Promise.all([
        fetchBoundedCollection(store, 'informationArticles', [
          { field: 'status', op: '==', value: 'published' },
        ]),
        fetchBoundedCollection(store, 'officialSources'),
        fetchBoundedCollection(store, 'informationMaintenanceTasks'),
        store.query('informationAuditLogs', {
          filters: [
            { field: 'outcome', op: '==', value: 'failure' },
          ],
          limit: 50,
        }),
        loadSchedulerStatus(store, deps.schedulerSecret),
      ]);

      let totalUpcoming = 0;
      let dueToday = 0;
      let overdueArticles = 0;
      let overdueSources = 0;

      for (const art of articles) {
        const calc = computeMaintenanceReviewStatus({
          nextReviewDate: art.nextReviewDate,
          lastVerifiedDate: art.lastVerifiedDate,
          articleStatus: art.status,
          requiresVerification: art.requiresVerification,
          flaggedForReview: art.flaggedForReview,
          dueSoonDays: policy.dueSoonWindowDays,
          now,
          timeZone: policy.timezone,
        });
        if (calc.status === 'due_soon') totalUpcoming += 1;
        if (calc.status === 'due_today') dueToday += 1;
        if (calc.status === 'overdue') overdueArticles += 1;
      }

      for (const src of sources.filter((s) => s.verificationStatus !== 'archived')) {
        const calc = computeMaintenanceReviewStatus({
          nextReviewDate: src.nextVerificationDate,
          lastVerifiedDate: src.lastVerifiedDate,
          verificationStatus: src.verificationStatus,
          dueSoonDays: policy.dueSoonWindowDays,
          now,
          timeZone: policy.timezone,
        });
        if (calc.status === 'due_soon') totalUpcoming += 1;
        if (calc.status === 'due_today') dueToday += 1;
        if (calc.status === 'overdue') overdueSources += 1;
      }

      const unassignedTasks = tasks.filter(
        (t) =>
          (t.status === 'open' || t.status === 'assigned' || t.status === 'in_progress') &&
          !t.assignedReviewerUid
      ).length;
      const completedReviews = tasks.filter((t) => t.status === 'completed').length;
      const failedDeliveries = failedAudits.items.filter(
        (e) => e.action === 'cms.reminder_delivery_failed'
      ).length;

      const overview: CmsRemindersOverview = {
        totalUpcoming,
        dueToday,
        overdueArticles,
        overdueSources,
        unassignedTasks,
        completedReviews,
        failedDeliveries,
        timezone: policy.timezone,
        todayYmd,
        scheduler,
      };
      sendSuccess(res, 200, overview);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/reminders',
    requirePermission('info_cms:view'),
    validateQuery(cmsRemindersQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          q?: string;
          recordType?: 'article' | 'source';
          reviewStatus?: CmsMaintenanceReviewStatus;
          priority?: CmsReviewPriority;
          assignedTo?: string;
          unassignedOnly?: boolean;
        };
        const policy = await loadMaintenancePolicy(store);
        const now = nowFn();
        const [articles, sources, tasks] = await Promise.all([
          q.recordType === 'source'
            ? Promise.resolve([] as InformationArticleRecord[])
            : fetchBoundedCollection(store, 'informationArticles', [
                { field: 'status', op: '==', value: 'published' },
              ]),
          q.recordType === 'article'
            ? Promise.resolve([] as OfficialSourceRecord[])
            : fetchBoundedCollection(store, 'officialSources'),
          fetchBoundedCollection(store, 'informationMaintenanceTasks'),
        ]);

        const activeTaskByKey = new Map<string, InformationMaintenanceTaskRecord>();
        for (const t of tasks) {
          if (t.status !== 'completed' && t.status !== 'cancelled') {
            activeTaskByKey.set(`${t.recordType}:${t.recordId}`, t);
          }
        }

        const items: CmsReminderItem[] = [];
        for (const art of articles) {
          const calc = computeMaintenanceReviewStatus({
            nextReviewDate: art.nextReviewDate,
            lastVerifiedDate: art.lastVerifiedDate,
            articleStatus: art.status,
            requiresVerification: art.requiresVerification,
            flaggedForReview: art.flaggedForReview,
            dueSoonDays: policy.dueSoonWindowDays,
            now,
            timeZone: policy.timezone,
          });
          const task = activeTaskByKey.get(`article:${art.id}`);
          items.push({
            id: art.id,
            recordType: 'article',
            title: art.title,
            category: art.category,
            authorityName: art.officialSourceAuthority,
            lastVerifiedDate: art.lastVerifiedDate ?? null,
            nextReviewDate: art.nextReviewDate ?? null,
            reviewFrequency: art.reviewFrequency,
            assignedReviewerUid: task?.assignedReviewerUid ?? art.reviewerId ?? null,
            reviewStatus: calc.status,
            daysUntilDue: calc.daysUntilDue,
            priority: priorityFromReviewStatus(calc.status, calc.daysUntilDue, task?.priority ?? art.reviewPriority),
            lastReviewOutcome: art.lastReviewOutcome ?? null,
            activeTaskId: task?.id ?? null,
            activeTaskStatus: task?.status ?? null,
            flaggedForReview: Boolean(art.flaggedForReview),
            adminRoute: `/admin/information-centre/reviews/${art.id}`,
          });
        }

        for (const src of sources.filter((s) => s.verificationStatus !== 'archived')) {
          const calc = computeMaintenanceReviewStatus({
            nextReviewDate: src.nextVerificationDate,
            lastVerifiedDate: src.lastVerifiedDate,
            verificationStatus: src.verificationStatus,
            dueSoonDays: policy.dueSoonWindowDays,
            now,
            timeZone: policy.timezone,
          });
          const task = activeTaskByKey.get(`source:${src.id}`);
          items.push({
            id: src.id,
            recordType: 'source',
            title: src.resourceTitle,
            category: src.category,
            authorityName: src.authorityName,
            lastVerifiedDate: src.lastVerifiedDate ?? null,
            nextReviewDate: src.nextVerificationDate ?? null,
            reviewFrequency: src.reviewFrequency ?? 'quarterly',
            assignedReviewerUid: task?.assignedReviewerUid ?? src.assignedAdminUid ?? null,
            reviewStatus: calc.status,
            daysUntilDue: calc.daysUntilDue,
            priority: priorityFromReviewStatus(calc.status, calc.daysUntilDue, task?.priority),
            lastReviewOutcome: src.lastReviewOutcome ?? null,
            activeTaskId: task?.id ?? null,
            activeTaskStatus: task?.status ?? null,
            flaggedForReview: Boolean(src.requiresManualInvestigation),
            adminRoute: `/admin/information-centre/sources/${src.id}`,
          });
        }

        const needle = q.q?.toLowerCase();
        const filtered = items
          .filter((item) => {
            if (q.reviewStatus && item.reviewStatus !== q.reviewStatus) return false;
            if (q.priority && item.priority !== q.priority) return false;
            if (q.assignedTo && item.assignedReviewerUid !== q.assignedTo) return false;
            if (q.unassignedOnly && item.assignedReviewerUid) return false;
            if (needle) {
              const hay = `${item.title} ${item.authorityName ?? ''} ${item.category}`.toLowerCase();
              if (!hay.includes(needle)) return false;
            }
            return true;
          })
          .sort((a, b) => {
            const rank: Record<CmsMaintenanceReviewStatus, number> = {
              overdue: 0,
              due_today: 1,
              needs_verification: 2,
              due_soon: 3,
              under_review: 4,
              up_to_date: 5,
            };
            const diff = rank[a.reviewStatus] - rank[b.reviewStatus];
            if (diff !== 0) return diff;
            return (a.daysUntilDue ?? 9999) - (b.daysUntilDue ?? 9999);
          });

        const startIdx = q.cursor ? Math.max(0, Number.parseInt(q.cursor, 10) || 0) : 0;
        const slice = filtered.slice(startIdx, startIdx + q.limit);
        const hasMore = startIdx + q.limit < filtered.length;

        sendSuccess(res, 200, slice, {
          limit: q.limit,
          nextCursor: hasMore ? String(startIdx + q.limit) : null,
          hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Update review schedule date WITHOUT marking content verified!
  router.patch(
    '/reminders/articles/:id/schedule',
    requirePermission('info_cms:review'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsReminderScheduleUpdateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const body = req.body as {
          nextReviewDate: string;
          reviewFrequency?: InformationArticleRecord['reviewFrequency'];
          reviewPriority?: CmsReviewPriority;
          reason: string;
        };
        const article = await store.get('informationArticles', req.params.id);
        if (!article) throw new NotFoundError('Article not found.');

        const updated: InformationArticleRecord = {
          ...article,
          nextReviewDate: body.nextReviewDate,
          reviewFrequency: body.reviewFrequency ?? article.reviewFrequency,
          reviewPriority: body.reviewPriority ?? article.reviewPriority,
          // CRITICAL: Never alter lastVerifiedDate, approvalStatus, or requiresVerification!
          lockVersion: (article.lockVersion ?? article.version ?? 1) + 1,
          updatedAt: nowFn().toISOString(),
        };
        await store.set('informationArticles', updated.id, updated);

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.article_review_schedule_updated',
          resourceType: 'article',
          resourceId: updated.id,
          resourceLabel: updated.title,
          outcome: 'success',
          summary: `Updated review schedule for "${updated.title}" to ${body.nextReviewDate} (verification status unchanged)`,
          reason: body.reason,
          previousValues: {
            nextReviewDate: article.nextReviewDate ?? null,
            reviewFrequency: article.reviewFrequency,
          },
          newValues: {
            nextReviewDate: updated.nextReviewDate ?? null,
            reviewFrequency: updated.reviewFrequency,
          },
          requestId: String(res.locals.requestId ?? 'unknown'),
        });

        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/reminders/sweep',
    requirePermission('info_cms:view'),
    requireVerifiedEmail(),
    async (_req, res, next) => {
      try {
        const auth = getAuth(res);
        if (!POLICY_EDIT_ROLES.includes(auth.role)) {
          throw new ForbiddenError('Only Admins and Super Admins can run reminder sweeps.');
        }
        const summary = await runReminderSweep(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          requestId: String(res.locals.requestId ?? 'unknown'),
          now: nowFn(),
          notificationSender: deps.notificationSender,
        });
        sendSuccess(res, 200, summary);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // 3. Review Task Management
  // =========================================================================
  router.get(
    '/tasks',
    requirePermission('info_cms:view'),
    validateQuery(cmsTasksQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          q?: string;
          status?: CmsTaskStatus;
          recordType?: 'article' | 'source';
          priority?: CmsReviewPriority;
          assigneeUid?: string;
          unassignedOnly?: boolean;
        };
        const filters: StoreFilter[] = [];
        if (q.status) filters.push({ field: 'status', op: '==', value: q.status });
        if (q.recordType) filters.push({ field: 'recordType', op: '==', value: q.recordType });
        if (q.priority) filters.push({ field: 'priority', op: '==', value: q.priority });
        if (q.assigneeUid) filters.push({ field: 'assignedReviewerUid', op: '==', value: q.assigneeUid });

        const page = await store.query('informationMaintenanceTasks', {
          filters,
          orderBy: [{ field: 'updatedAt', direction: 'desc' }],
          limit: q.limit,
          cursor: q.cursor,
        });

        const needle = q.q?.toLowerCase();
        const items = page.items.filter((t) => {
          if (q.unassignedOnly && t.assignedReviewerUid) return false;
          if (needle) {
            const hay = `${t.recordTitle} ${t.taskType} ${t.internalNotes}`.toLowerCase();
            if (!hay.includes(needle)) return false;
          }
          return true;
        });

        sendSuccess(res, 200, items, {
          limit: q.limit,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/tasks',
    requirePermission('info_cms:review'),
    requireVerifiedEmail(),
    validateBody(cmsTaskCreateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const body = req.body as {
          recordType: 'article' | 'source';
          recordId: string;
          taskType: InformationMaintenanceTaskRecord['taskType'];
          priority: CmsReviewPriority;
          assignedReviewerUid?: string | null;
          dueDate?: string | null;
          internalNotes?: string;
        };

        let recordTitle = '';
        let defaultDueDate: string | null = null;
        if (body.recordType === 'article') {
          const art = await store.get('informationArticles', body.recordId);
          if (!art) throw new NotFoundError('Referenced article not found.');
          recordTitle = art.title;
          defaultDueDate = art.nextReviewDate ?? null;
        } else {
          const src = await store.get('officialSources', body.recordId);
          if (!src) throw new NotFoundError('Referenced official source not found.');
          recordTitle = src.resourceTitle;
          defaultDueDate = src.nextVerificationDate ?? null;
        }

        const nowIso = nowFn().toISOString();
        const status: CmsTaskStatus = body.assignedReviewerUid ? 'assigned' : 'open';
        const task: InformationMaintenanceTaskRecord = {
          id: newId('task'),
          recordType: body.recordType,
          recordId: body.recordId,
          recordTitle,
          taskType: body.taskType,
          status,
          priority: body.priority,
          dueDate: body.dueDate ?? defaultDueDate,
          assignedReviewerUid: body.assignedReviewerUid ?? null,
          createdByUid: auth.uid,
          verificationOutcome: null,
          outcomeNotes: null,
          internalNotes: body.internalNotes ?? '',
          history: [
            {
              at: nowIso,
              actorUid: auth.uid,
              action: 'created',
              note: body.assignedReviewerUid
                ? `Task created and assigned to ${body.assignedReviewerUid}`
                : 'Open review task created',
              newStatus: status,
              newAssigneeUid: body.assignedReviewerUid ?? null,
            },
          ],
          lockVersion: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        await store.set('informationMaintenanceTasks', task.id, task);

        if (task.assignedReviewerUid) {
          await deliverMaintenanceNotification(
            store,
            audit,
            {
              recipientUid: task.assignedReviewerUid,
              title: `Review task assigned: ${recordTitle}`,
              body: `You were assigned a ${task.priority}-priority ${task.taskType.replace(/_/g, ' ')} task.`,
              eventType: 'task_assigned',
              resourceType: 'task',
              resourceId: task.id,
              dueDate: task.dueDate,
              adminRoute: '/admin/information-centre/reminders',
              idempotencyKey: `task_assign:${task.id}:${task.assignedReviewerUid}:1`,
            },
            {
              actorUid: auth.uid,
              actorRole: auth.role,
              requestId: String(res.locals.requestId ?? 'unknown'),
              now: nowFn(),
              notificationSender: deps.notificationSender,
            }
          );
        }

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.review_task_created',
          resourceType: 'task',
          resourceId: task.id,
          resourceLabel: task.recordTitle,
          outcome: 'success',
          summary: `Created ${task.taskType} task for "${task.recordTitle}"`,
          newValues: { status: task.status, priority: task.priority, assignedReviewerUid: task.assignedReviewerUid },
          requestId: String(res.locals.requestId ?? 'unknown'),
        });

        sendSuccess(res, 201, task);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/tasks/:id',
    requirePermission('info_cms:view'),
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const task = await store.get('informationMaintenanceTasks', req.params.id);
        if (!task) throw new NotFoundError('Review task not found.');
        sendSuccess(res, 200, task);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/tasks/:id/assign',
    requirePermission('info_cms:approve'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsTaskAssignSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const body = req.body as {
          assignedReviewerUid: string;
          priority?: CmsReviewPriority;
          note?: string;
          expectedLockVersion?: number;
        };

        const targetUser = await store.get('users', body.assignedReviewerUid);
        if (
          !targetUser ||
          targetUser.status !== 'active' ||
          !['content_reviewer', 'admin', 'super_admin'].includes(targetUser.role)
        ) {
          throw new ValidationError(
            'Assigned reviewer must be an active Content Reviewer, Admin, or Super Admin.'
          );
        }

        const nowIso = nowFn().toISOString();
        const txResult = await store.runTransaction(async (tx) => {
          const existing = await tx.get('informationMaintenanceTasks', req.params.id);
          if (!existing) throw new NotFoundError('Review task not found.');
          if (existing.status === 'completed' || existing.status === 'cancelled') {
            throw new ConflictError('Cannot reassign a completed or cancelled task.');
          }
          if (
            body.expectedLockVersion !== undefined &&
            body.expectedLockVersion !== existing.lockVersion
          ) {
            throw new ConflictError('Task was modified concurrently. Reload before reassigning.');
          }

          const isReassign = Boolean(existing.assignedReviewerUid);
          const nextStatus: CmsTaskStatus =
            existing.status === 'open' ? 'assigned' : existing.status;
          const updated: InformationMaintenanceTaskRecord = {
            ...existing,
            assignedReviewerUid: body.assignedReviewerUid,
            priority: body.priority ?? existing.priority,
            status: nextStatus,
            history: [
              ...existing.history.slice(-29),
              {
                at: nowIso,
                actorUid: auth.uid,
                action: isReassign ? 'reassigned' : 'assigned',
                note: body.note ?? `Assigned to ${targetUser.displayName}`,
                previousStatus: existing.status,
                newStatus: nextStatus,
                previousAssigneeUid: existing.assignedReviewerUid ?? null,
                newAssigneeUid: body.assignedReviewerUid,
              },
            ],
            lockVersion: existing.lockVersion + 1,
            updatedAt: nowIso,
          };
          await tx.set('informationMaintenanceTasks', updated.id, updated);
          return { existing, updated, isReassign };
        });

        await deliverMaintenanceNotification(
          store,
          audit,
          {
            recipientUid: body.assignedReviewerUid,
            title: `${txResult.isReassign ? 'Task reassigned' : 'Task assigned'}: ${txResult.updated.recordTitle}`,
            body: body.note ?? 'Please inspect this maintenance review task in the admin portal.',
            eventType: 'task_assigned',
            resourceType: 'task',
            resourceId: txResult.updated.id,
            dueDate: txResult.updated.dueDate,
            adminRoute: '/admin/information-centre/reminders',
            idempotencyKey: `task_assign:${txResult.updated.id}:${body.assignedReviewerUid}:${txResult.updated.lockVersion}`,
          },
          {
            actorUid: auth.uid,
            actorRole: auth.role,
            requestId: String(res.locals.requestId ?? 'unknown'),
            now: nowFn(),
            notificationSender: deps.notificationSender,
          }
        );

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: txResult.isReassign ? 'cms.review_task_reassigned' : 'cms.review_task_assigned',
          resourceType: 'task',
          resourceId: txResult.updated.id,
          resourceLabel: txResult.updated.recordTitle,
          outcome: 'success',
          summary: `${txResult.isReassign ? 'Reassigned' : 'Assigned'} task "${txResult.updated.recordTitle}" to ${body.assignedReviewerUid}`,
          previousValues: { assignedReviewerUid: txResult.existing.assignedReviewerUid ?? null },
          newValues: { assignedReviewerUid: body.assignedReviewerUid, priority: txResult.updated.priority },
          requestId: String(res.locals.requestId ?? 'unknown'),
        });

        sendSuccess(res, 200, txResult.updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/tasks/:id',
    requirePermission('info_cms:review'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsTaskUpdateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const body = req.body as {
          status?: 'in_progress' | 'cancelled';
          priority?: CmsReviewPriority;
          internalNotes?: string;
          note?: string;
          expectedLockVersion?: number;
        };

        const nowIso = nowFn().toISOString();
        const updated = await store.runTransaction(async (tx) => {
          const existing = await tx.get('informationMaintenanceTasks', req.params.id);
          if (!existing) throw new NotFoundError('Review task not found.');
          if (existing.status === 'completed' || existing.status === 'cancelled') {
            throw new ConflictError('Completed or cancelled tasks are immutable.');
          }
          if (
            body.expectedLockVersion !== undefined &&
            body.expectedLockVersion !== existing.lockVersion
          ) {
            throw new ConflictError('Task was modified concurrently.');
          }

          const nextStatus: CmsTaskStatus = body.status ?? existing.status;
          const nextTask: InformationMaintenanceTaskRecord = {
            ...existing,
            status: nextStatus,
            priority: body.priority ?? existing.priority,
            internalNotes:
              body.internalNotes !== undefined
                ? [existing.internalNotes, body.internalNotes].filter(Boolean).join('\n').slice(0, 3000)
                : existing.internalNotes,
            cancelledAt: nextStatus === 'cancelled' ? nowIso : existing.cancelledAt,
            cancelledByUid: nextStatus === 'cancelled' ? auth.uid : existing.cancelledByUid,
            history: [
              ...existing.history.slice(-29),
              {
                at: nowIso,
                actorUid: auth.uid,
                action: body.status ? `status_${body.status}` : 'updated',
                note: body.note ?? body.internalNotes ?? 'Updated task details',
                previousStatus: existing.status,
                newStatus: nextStatus,
              },
            ],
            lockVersion: existing.lockVersion + 1,
            updatedAt: nowIso,
          };
          await tx.set('informationMaintenanceTasks', nextTask.id, nextTask);
          return nextTask;
        });

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.review_task_updated',
          resourceType: 'task',
          resourceId: updated.id,
          resourceLabel: updated.recordTitle,
          outcome: 'success',
          summary: `Updated task "${updated.recordTitle}" (status: ${updated.status})`,
          requestId: String(res.locals.requestId ?? 'unknown'),
        });

        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  // Completing a task REQUIRES explicit verification outcome + notes
  router.post(
    '/tasks/:id/complete',
    requirePermission('info_cms:review'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsTaskCompleteSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const body = req.body as {
          verificationOutcome: NonNullable<InformationMaintenanceTaskRecord['verificationOutcome']>;
          outcomeNotes: string;
          expectedLockVersion?: number;
        };

        const nowIso = nowFn().toISOString();
        const updated = await store.runTransaction(async (tx) => {
          const existing = await tx.get('informationMaintenanceTasks', req.params.id);
          if (!existing) throw new NotFoundError('Review task not found.');
          if (existing.status === 'completed' || existing.status === 'cancelled') {
            throw new ConflictError('This review task is already closed.');
          }
          if (
            body.expectedLockVersion !== undefined &&
            body.expectedLockVersion !== existing.lockVersion
          ) {
            throw new ConflictError('Task was modified concurrently.');
          }

          const closed: InformationMaintenanceTaskRecord = {
            ...existing,
            status: 'completed',
            verificationOutcome: body.verificationOutcome,
            outcomeNotes: body.outcomeNotes,
            completedAt: nowIso,
            completedByUid: auth.uid,
            history: [
              ...existing.history.slice(-29),
              {
                at: nowIso,
                actorUid: auth.uid,
                action: 'completed',
                note: `Outcome: ${body.verificationOutcome} — ${body.outcomeNotes}`,
                previousStatus: existing.status,
                newStatus: 'completed',
              },
            ],
            lockVersion: existing.lockVersion + 1,
            updatedAt: nowIso,
          };
          await tx.set('informationMaintenanceTasks', closed.id, closed);
          return closed;
        });

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.review_task_completed',
          resourceType: 'task',
          resourceId: updated.id,
          resourceLabel: updated.recordTitle,
          outcome: 'success',
          summary: `Completed task "${updated.recordTitle}" with outcome ${body.verificationOutcome}`,
          newValues: {
            status: 'completed',
            verificationOutcome: body.verificationOutcome,
          },
          requestId: String(res.locals.requestId ?? 'unknown'),
        });

        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // 4. Broken-Link Monitoring
  // =========================================================================
  router.get(
    '/link-monitor/overview',
    requirePermission('info_cms:view'),
    async (_req, res, next) => {
      try {
        const [sources, policy, scheduler] = await Promise.all([
          fetchBoundedCollection(store, 'officialSources'),
          loadMaintenancePolicy(store),
          loadSchedulerStatus(store, deps.schedulerSecret),
        ]);
        const active = sources.filter((s) => s.verificationStatus !== 'archived');

        let reachable = 0;
        let redirected = 0;
        let failedChecks = 0;
        let requiringManualReview = 0;
        let repeatedFailures = 0;
        let lastSuccessfulCheck: string | null = null;
        let lastFailedCheck: string | null = null;

        for (const s of active) {
          if (s.lastCheckOutcome === 'reachable') reachable += 1;
          else if (s.lastCheckOutcome === 'redirected') redirected += 1;
          else if (isFailedOutcome(s.lastCheckOutcome)) failedChecks += 1;
          if (
            s.requiresManualInvestigation ||
            s.lastCheckOutcome === 'access_restricted' ||
            s.lastCheckOutcome === 'needs_manual_verification'
          ) {
            requiringManualReview += 1;
          }
          if ((s.consecutiveFailures ?? 0) >= policy.linkFailureThreshold) {
            repeatedFailures += 1;
          }
          if (
            s.lastSuccessfulCheck &&
            (!lastSuccessfulCheck || s.lastSuccessfulCheck > lastSuccessfulCheck)
          ) {
            lastSuccessfulCheck = s.lastSuccessfulCheck;
          }
          if (s.lastFailedCheck && (!lastFailedCheck || s.lastFailedCheck > lastFailedCheck)) {
            lastFailedCheck = s.lastFailedCheck;
          }
        }

        const overview: CmsLinkMonitorOverview = {
          totalMonitored: active.length,
          reachable,
          redirected,
          failedChecks,
          requiringManualReview,
          repeatedFailures,
          lastSuccessfulCheck,
          lastFailedCheck,
          scheduler,
        };
        sendSuccess(res, 200, overview);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/link-monitor',
    requirePermission('info_cms:view'),
    validateQuery(cmsLinkMonitorQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          q?: string;
          authorityName?: string;
          category?: OfficialSourceRecord['category'];
          checkOutcome?: CmsLinkCheckOutcome;
          assignedAdminUid?: string;
          dateFrom?: string;
          dateTo?: string;
          repeatedOnly?: boolean;
        };
        const [sources, articles, policy] = await Promise.all([
          fetchBoundedCollection(store, 'officialSources'),
          fetchBoundedCollection(store, 'informationArticles'),
          loadMaintenancePolicy(store),
        ]);

        const articleCounts = new Map<string, number>();
        for (const a of articles) {
          if (a.sourceId) articleCounts.set(a.sourceId, (articleCounts.get(a.sourceId) ?? 0) + 1);
          for (const sid of a.linkedSourceIds ?? []) {
            if (sid !== a.sourceId) articleCounts.set(sid, (articleCounts.get(sid) ?? 0) + 1);
          }
        }

        const needle = q.q?.toLowerCase();
        const items: CmsLinkMonitorItem[] = sources
          .filter((s) => s.verificationStatus !== 'archived')
          .filter((s) => {
            if (q.authorityName && s.authorityName !== q.authorityName) return false;
            if (q.category && s.category !== q.category) return false;
            if (q.checkOutcome && (s.lastCheckOutcome ?? null) !== q.checkOutcome) return false;
            if (q.assignedAdminUid && s.assignedAdminUid !== q.assignedAdminUid) return false;
            if (q.repeatedOnly && (s.consecutiveFailures ?? 0) < policy.linkFailureThreshold) {
              return false;
            }
            if (q.dateFrom && (!s.lastFailedCheck || s.lastFailedCheck.slice(0, 10) < q.dateFrom)) {
              return false;
            }
            if (q.dateTo && (!s.lastFailedCheck || s.lastFailedCheck.slice(0, 10) > q.dateTo)) {
              return false;
            }
            if (needle) {
              const hay = `${s.resourceTitle} ${s.authorityName} ${s.officialUrl} ${s.sourceDomain}`.toLowerCase();
              if (!hay.includes(needle)) return false;
            }
            return true;
          })
          .map((s) => ({
            sourceId: s.id,
            authorityName: s.authorityName,
            resourceTitle: s.resourceTitle,
            officialUrl: s.officialUrl,
            sourceDomain: s.sourceDomain,
            category: s.category,
            verificationStatus: s.verificationStatus,
            assignedAdminUid: s.assignedAdminUid ?? null,
            lastCheckedDate: s.lastCheckedDate ?? null,
            lastSuccessfulCheck: s.lastSuccessfulCheck ?? null,
            lastFailedCheck: s.lastFailedCheck ?? null,
            lastHttpStatus: s.lastHttpStatus ?? null,
            lastRedirectUrl: s.lastRedirectUrl ?? null,
            lastResponseTimeMs: s.lastResponseTimeMs ?? null,
            lastCheckOutcome: s.lastCheckOutcome ?? null,
            lastCheckError: s.lastCheckError ?? null,
            consecutiveFailures: s.consecutiveFailures ?? 0,
            retryCount: s.retryCount ?? 0,
            requiresManualInvestigation: Boolean(s.requiresManualInvestigation),
            nextCheckEligibleAt: s.nextCheckEligibleAt ?? null,
            linkIssueResolvedAt: s.linkIssueResolvedAt ?? null,
            linkIssueResolutionNote: s.linkIssueResolutionNote ?? null,
            linkedArticleCount: articleCounts.get(s.id) ?? 0,
            updatedAt: s.updatedAt,
          }))
          .sort((a, b) => b.consecutiveFailures - a.consecutiveFailures);

        const startIdx = q.cursor ? Math.max(0, Number.parseInt(q.cursor, 10) || 0) : 0;
        const slice = items.slice(startIdx, startIdx + q.limit);
        const hasMore = startIdx + q.limit < items.length;
        sendSuccess(res, 200, slice, {
          limit: q.limit,
          nextCursor: hasMore ? String(startIdx + q.limit) : null,
          hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get(
    '/link-monitor/:sourceId/history',
    requirePermission('info_cms:view'),
    async (req, res, next) => {
      try {
        const sourceId = req.params.sourceId;
        const page = await store.query('informationLinkChecks', {
          filters: [{ field: 'sourceId', op: '==', value: sourceId }],
          orderBy: [{ field: 'checkedAt', direction: 'desc' }],
          limit: 30,
        });
        sendSuccess(res, 200, page.items);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/link-monitor/:sourceId/check',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const source = await store.get('officialSources', req.params.sourceId);
        if (!source) throw new NotFoundError('Official source not found.');
        const policy = await loadMaintenancePolicy(store);
        const token = rateLimiter.tryConsume(nowFn().getTime(), policy.linkCheckRateLimitPerMinute);
        if (!token.allowed) {
          throw new RateLimitError(
            `Rate limit reached for automated URL checks. Retry in ${Math.ceil(token.retryAfterMs / 1000)}s.`
          );
        }

        const out = await performSingleSourceLinkCheck(store, audit, source, policy, {
          actorUid: auth.uid,
          actorRole: auth.role,
          requestId: String(res.locals.requestId ?? 'unknown'),
          triggerMode: 'manual',
          runUrlHealthCheck: deps.runUrlHealthCheck,
          now: nowFn(),
          notificationSender: deps.notificationSender,
        });
        sendSuccess(res, 200, out);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/link-monitor/:sourceId/investigate',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateBody(cmsLinkInvestigateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const body = req.body as { assignedAdminUid?: string | null; note?: string };
        const source = await store.get('officialSources', req.params.sourceId);
        if (!source) throw new NotFoundError('Official source not found.');

        const updated: OfficialSourceRecord = {
          ...source,
          assignedAdminUid:
            body.assignedAdminUid !== undefined ? body.assignedAdminUid : source.assignedAdminUid,
          investigationNotes: body.note
            ? [source.investigationNotes, `[${nowFn().toISOString().slice(0, 10)}] ${body.note}`]
                .filter(Boolean)
                .join('\n')
                .slice(0, 3000)
            : source.investigationNotes,
          lastMonitoringNote: body.note ?? source.lastMonitoringNote,
          requiresManualInvestigation: true,
          lockVersion: (source.lockVersion ?? 1) + 1,
          updatedAt: nowFn().toISOString(),
        };
        await store.set('officialSources', updated.id, updated);

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.link_investigation_updated',
          resourceType: 'source',
          resourceId: updated.id,
          resourceLabel: updated.resourceTitle,
          outcome: 'success',
          summary: `Updated investigation for "${updated.resourceTitle}"`,
          newValues: { assignedAdminUid: updated.assignedAdminUid ?? null },
          requestId: String(res.locals.requestId ?? 'unknown'),
        });

        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/link-monitor/:sourceId/resolve',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateBody(cmsLinkResolveSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const body = req.body as { resolutionNote: string; flagLinkedArticlesCleared?: boolean };
        const source = await store.get('officialSources', req.params.sourceId);
        if (!source) throw new NotFoundError('Official source not found.');

        const nowIso = nowFn().toISOString();
        const updated: OfficialSourceRecord = {
          ...source,
          requiresManualInvestigation: false,
          consecutiveFailures: 0,
          retryCount: 0,
          linkIssueResolvedAt: nowIso,
          linkIssueResolvedByUid: auth.uid,
          linkIssueResolutionNote: body.resolutionNote,
          // NEVER silently replaces officialUrl or marks source verified without the verification workflow
          lockVersion: (source.lockVersion ?? 1) + 1,
          updatedAt: nowIso,
        };
        await store.set('officialSources', updated.id, updated);

        if (body.flagLinkedArticlesCleared) {
          const articles = await fetchBoundedCollection(store, 'informationArticles', [
            { field: 'sourceId', op: '==', value: source.id },
          ]);
          for (const art of articles) {
            if (art.flaggedForReview) {
              await store.set('informationArticles', art.id, {
                ...art,
                flaggedForReview: false,
                flagReason: null,
                flaggedAt: null,
                updatedAt: nowIso,
              });
            }
          }
        }
        invalidatePublicCmsCache();

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.link_issue_resolved',
          resourceType: 'source',
          resourceId: updated.id,
          resourceLabel: updated.resourceTitle,
          outcome: 'success',
          summary: `Resolved link-monitoring issue on "${updated.resourceTitle}"`,
          reason: body.resolutionNote,
          requestId: String(res.locals.requestId ?? 'unknown'),
        });

        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.post(
    '/link-monitor/sweep',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const forceCheck = Boolean((req.body as { forceCheck?: boolean } | undefined)?.forceCheck);
        const result = await runLinkMonitorSweep(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          requestId: String(res.locals.requestId ?? 'unknown'),
          now: nowFn(),
          forceCheck,
          rateLimiter,
          runUrlHealthCheck: deps.runUrlHealthCheck,
          notificationSender: deps.notificationSender,
        });
        sendSuccess(res, 200, result);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // 5. Administrative CSV Reports & Exports
  // =========================================================================
  router.get(
    '/reports/:reportType/export',
    requirePermission('info_cms:audit_read'),
    validateParams(cmsReportTypeParamSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const reportType = req.params.reportType as CmsReportType;
        const requestId = String(res.locals.requestId ?? 'unknown');

        if (!REPORT_EXPORT_ROLES.includes(auth.role)) {
          await recordMaintenanceAudit(store, audit, {
            actorUid: auth.uid,
            actorRole: auth.role,
            action: 'cms.report_export_denied',
            resourceType: 'report',
            resourceId: reportType,
            outcome: 'denied',
            summary: `Denied CSV report export (${reportType}) for role ${auth.role}`,
            requestId,
          });
          throw new ForbiddenError(
            'Only Admins, Super Admins, and Read-Only Admins can export administrative reports.'
          );
        }

        const policy = await loadMaintenancePolicy(store);
        const now = nowFn();
        let headers: string[] = [];
        let rows: Array<Array<string | number | null | undefined>> = [];

        if (reportType === 'upcoming_reviews' || reportType === 'overdue_reviews') {
          const [articles, sources] = await Promise.all([
            fetchBoundedCollection(store, 'informationArticles', [
              { field: 'status', op: '==', value: 'published' },
            ]),
            fetchBoundedCollection(store, 'officialSources'),
          ]);
          headers = [
            'recordType',
            'id',
            'title',
            'authority',
            'reviewStatus',
            'lastVerifiedDate',
            'nextReviewDate',
            'daysUntilDue',
            'assignedUid',
          ];
          const allRows: Array<Array<string | number | null | undefined>> = [];
          for (const a of articles) {
            const c = computeMaintenanceReviewStatus({
              nextReviewDate: a.nextReviewDate,
              lastVerifiedDate: a.lastVerifiedDate,
              articleStatus: a.status,
              requiresVerification: a.requiresVerification,
              flaggedForReview: a.flaggedForReview,
              dueSoonDays: policy.dueSoonWindowDays,
              now,
              timeZone: policy.timezone,
            });
            const match =
              reportType === 'overdue_reviews'
                ? c.status === 'overdue'
                : c.status === 'due_soon' || c.status === 'due_today';
            if (match) {
              allRows.push([
                'article',
                a.id,
                a.title,
                a.officialSourceAuthority,
                c.status,
                a.lastVerifiedDate ?? '',
                a.nextReviewDate ?? '',
                c.daysUntilDue,
                a.reviewerId ?? '',
              ]);
            }
          }
          for (const s of sources.filter((x) => x.verificationStatus !== 'archived')) {
            const c = computeMaintenanceReviewStatus({
              nextReviewDate: s.nextVerificationDate,
              lastVerifiedDate: s.lastVerifiedDate,
              verificationStatus: s.verificationStatus,
              dueSoonDays: policy.dueSoonWindowDays,
              now,
              timeZone: policy.timezone,
            });
            const match =
              reportType === 'overdue_reviews'
                ? c.status === 'overdue'
                : c.status === 'due_soon' || c.status === 'due_today';
            if (match) {
              allRows.push([
                'source',
                s.id,
                s.resourceTitle,
                s.authorityName,
                c.status,
                s.lastVerifiedDate ?? '',
                s.nextVerificationDate ?? '',
                c.daysUntilDue,
                s.assignedAdminUid ?? '',
              ]);
            }
          }
          rows = allRows.slice(0, 250);
        } else if (reportType === 'source_verification' || reportType === 'broken_links') {
          const sources = await fetchBoundedCollection(store, 'officialSources');
          headers = [
            'sourceId',
            'authorityName',
            'resourceTitle',
            'officialUrl',
            'verificationStatus',
            'lastCheckOutcome',
            'lastHttpStatus',
            'consecutiveFailures',
            'lastVerifiedDate',
            'nextVerificationDate',
            'lastCheckedDate',
            'requiresManualInvestigation',
          ];
          rows = sources
            .filter((s) => s.verificationStatus !== 'archived')
            .filter((s) =>
              reportType === 'broken_links'
                ? isFailedOutcome(s.lastCheckOutcome) || s.lastCheckOutcome === 'access_restricted'
                : true
            )
            .slice(0, 250)
            .map((s) => [
              s.id,
              s.authorityName,
              s.resourceTitle,
              s.officialUrl,
              s.verificationStatus,
              s.lastCheckOutcome ?? '',
              s.lastHttpStatus,
              s.consecutiveFailures ?? 0,
              s.lastVerifiedDate ?? '',
              s.nextVerificationDate ?? '',
              s.lastCheckedDate ?? '',
              s.requiresManualInvestigation ? 'yes' : 'no',
            ]);
        } else {
          const tasks = await fetchBoundedCollection(store, 'informationMaintenanceTasks');
          headers = [
            'taskId',
            'recordType',
            'recordId',
            'recordTitle',
            'taskType',
            'status',
            'priority',
            'dueDate',
            'assignedReviewerUid',
            'verificationOutcome',
            'completedAt',
          ];
          rows = tasks
            .filter((t) =>
              reportType === 'unassigned_tasks'
                ? !t.assignedReviewerUid && t.status !== 'completed' && t.status !== 'cancelled'
                : t.status === 'completed'
            )
            .slice(0, 250)
            .map((t) => [
              t.id,
              t.recordType,
              t.recordId,
              t.recordTitle,
              t.taskType,
              t.status,
              t.priority,
              t.dueDate ?? '',
              t.assignedReviewerUid ?? '',
              t.verificationOutcome ?? '',
              t.completedAt ?? '',
            ]);
        }

        const csvBody = [
          headers.join(','),
          ...rows.map((r) => r.map((cell) => escapeCsvCell(cell)).join(',')),
        ].join('\r\n');

        await recordMaintenanceAudit(store, audit, {
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.report_exported',
          resourceType: 'report',
          resourceId: reportType,
          outcome: 'success',
          summary: `Exported ${reportType} CSV report (${rows.length} rows)`,
          metadata: { reportType, rowCount: rows.length },
          requestId,
        });

        const dateTag = now.toISOString().slice(0, 10);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="india-visit-${reportType}-${dateTag}.csv"`
        );
        res.status(200).send(csvBody);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
