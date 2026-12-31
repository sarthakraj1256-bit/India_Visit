import { z } from 'zod';
import {
  CMS_CATEGORY_SLUGS,
  CMS_CONTENT_STATUSES,
  CMS_REVIEW_FREQUENCIES,
  CMS_REVIEW_PRIORITIES,
  CMS_SOURCE_REVIEW_STATES,
  CMS_SOURCE_VERIFICATION_STATUSES,
} from '../types/infoCms';
import { USER_ROLES } from '../rbac/roles';
import {
  httpsUrlSchema,
  idString,
  isoDateSchema,
  paginationQuerySchema,
  safeText,
} from './index';
import {
  containsUnsafeRichTextPayload,
  extractPlainText,
  sanitizeRichTextHtml,
} from '../utils/richText';

export const ARTICLE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const CMS_LANGUAGE_CODES = ['en', 'en-IN', 'en-GB', 'en-US', 'hi', 'fr', 'de', 'es', 'ja'] as const;

export const cmsActivityQuerySchema = paginationQuerySchema.extend({
  resourceType: z
    .enum(['article', 'source', 'review', 'version', 'category', 'role', 'settings'])
    .optional(),
  outcome: z.enum(['success', 'denied', 'failure']).optional(),
  actorUid: idString.optional(),
});

export const cmsAssignRoleSchema = z
  .object({
    role: z.enum(USER_ROLES),
    reason: safeText(5, 300),
  })
  .strict();

export const cmsAdminUsersQuerySchema = paginationQuerySchema.extend({
  role: z.enum(USER_ROLES).optional(),
});

export const cmsCategoryListQuerySchema = paginationQuerySchema.extend({
  active: z.enum(['true', 'false']).optional(),
});

export const cmsCategoryUpdateSchema = z
  .object({
    name: safeText(2, 80).optional(),
    description: safeText(5, 400).optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    active: z.boolean().optional(),
  })
  .strict();

/**
 * Validates and sanitizes rich-text HTML bodies for Phase 3 CMS articles.
 * Rejects script/iframe/svg/object/event-handler payloads explicitly, then normalizes
 * remaining markup through the strict allowlist AST sanitizer.
 */
export const cmsRichTextSchema = z
  .string()
  .min(1)
  .max(40000)
  .refine(
    (v) => !containsUnsafeRichTextPayload(v),
    'Unsafe HTML, scripts, event handlers, or embedded objects are not allowed.'
  )
  .transform((v) => sanitizeRichTextHtml(v))
  .refine((sanitized) => sanitized.length >= 10 && sanitized.length <= 20000, {
    message: 'Sanitized article content must be between 10 and 20,000 characters.',
  })
  .refine((sanitized) => extractPlainText(sanitized).length >= 15, {
    message: 'Article body must contain at least 15 readable characters.',
  });

const optionalSafeUrl = z
  .union([httpsUrlSchema, z.literal(''), z.null()])
  .optional()
  .transform((v) => (v === '' || v === undefined ? null : v));

const optionalIsoDate = z
  .union([isoDateSchema, z.literal('')])
  .optional()
  .transform((v) => (v === '' ? undefined : v));

const stringTagList = (maxItems: number, maxItemLen: number) =>
  z.array(safeText(1, maxItemLen)).max(maxItems).optional();

export const cmsArticleListQuerySchema = paginationQuerySchema.extend({
  q: safeText(1, 100).optional(),
  category: z.enum(CMS_CATEGORY_SLUGS).optional(),
  status: z.enum(CMS_CONTENT_STATUSES).optional(),
  authorId: idString.optional(),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
  sortBy: z.enum(['updatedAt', 'title', 'lastVerifiedDate', 'createdAt']).default('updatedAt'),
});

export const cmsPublicArticleListQuerySchema = paginationQuerySchema.extend({
  q: safeText(1, 100).optional(),
  category: z.enum(CMS_CATEGORY_SLUGS).optional(),
  sortBy: z.enum(['updatedAt', 'publishedAt', 'lastVerifiedDate']).default('updatedAt'),
  featured: z.enum(['true', 'false']).optional(),
  nationality: safeText(2, 60).optional(),
  residence: safeText(2, 60).optional(),
  purpose: safeText(2, 60).optional(),
});

export const articleSlugParamSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(ARTICLE_SLUG_PATTERN, 'Invalid article slug format.'),
  })
  .strict();

export const cmsArticleCreateSchema = z
  .object({
    title: safeText(3, 160),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(ARTICLE_SLUG_PATTERN, 'Slug must contain lowercase letters, digits, and hyphens only.'),
    summary: safeText(10, 600),
    content: cmsRichTextSchema,
    category: z.enum(CMS_CATEGORY_SLUGS),
    featuredImageUrl: optionalSafeUrl,
    language: z.enum(CMS_LANGUAGE_CODES).default('en'),
    travellerGroup: safeText(0, 120).optional(),
    nationalityApplicability: stringTagList(25, 60),
    residenceApplicability: stringTagList(25, 60),
    travelPurposeApplicability: stringTagList(15, 60),
    officialSourceAuthority: safeText(2, 140),
    officialSourceTitle: safeText(2, 160).optional(),
    officialSourceUrl: httpsUrlSchema,
    additionalReferenceUrls: z.array(httpsUrlSchema).max(10).optional(),
    sourceId: z.union([idString, z.null()]).optional(),
    linkedSourceIds: z.array(idString).max(15).optional(),
    sourcePublicationDate: optionalIsoDate,
    lastVerifiedDate: optionalIsoDate,
    nextReviewDate: optionalIsoDate,
    reviewFrequency: z.enum(CMS_REVIEW_FREQUENCIES).default('quarterly'),
    reviewerId: z.union([idString, z.null()]).optional(),
    internalNotes: safeText(0, 2000).optional(),
    changeExplanation: safeText(0, 600).optional(),
    disclaimer: safeText(0, 400).optional(),
  })
  .strict();

export const cmsArticleUpdateSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    isAutosave: z.boolean().optional(),
    title: safeText(3, 160).optional(),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(ARTICLE_SLUG_PATTERN, 'Slug must contain lowercase letters, digits, and hyphens only.')
      .optional(),
    summary: safeText(10, 600).optional(),
    content: cmsRichTextSchema.optional(),
    category: z.enum(CMS_CATEGORY_SLUGS).optional(),
    featuredImageUrl: optionalSafeUrl,
    language: z.enum(CMS_LANGUAGE_CODES).optional(),
    travellerGroup: safeText(0, 120).optional(),
    nationalityApplicability: stringTagList(25, 60),
    residenceApplicability: stringTagList(25, 60),
    travelPurposeApplicability: stringTagList(15, 60),
    officialSourceAuthority: safeText(2, 140).optional(),
    officialSourceTitle: safeText(2, 160).optional(),
    officialSourceUrl: httpsUrlSchema.optional(),
    additionalReferenceUrls: z.array(httpsUrlSchema).max(10).optional(),
    sourceId: z.union([idString, z.null()]).optional(),
    linkedSourceIds: z.array(idString).max(15).optional(),
    sourcePublicationDate: optionalIsoDate,
    lastVerifiedDate: optionalIsoDate,
    nextReviewDate: optionalIsoDate,
    reviewFrequency: z.enum(CMS_REVIEW_FREQUENCIES).optional(),
    reviewerId: z.union([idString, z.null()]).optional(),
    internalNotes: safeText(0, 2000).optional(),
    changeExplanation: safeText(0, 600).optional(),
    disclaimer: safeText(0, 400).optional(),
    // Note: status cannot be set to approved/published via update — only draft/archived for privileged roles
    status: z.enum(['draft', 'archived']).optional(),
  })
  .strict();

export const cmsArticleSubmitSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    changeExplanation: safeText(3, 600).optional(),
  })
  .strict();

// Backwards-compatible export for Phase 3.1 callers
export const cmsArticleDraftSchema = z
  .object({
    title: safeText(3, 160),
    slug: z
      .string()
      .min(2)
      .max(120)
      .regex(ARTICLE_SLUG_PATTERN, 'Slug must be lowercase letters, digits, and hyphens.'),
    summary: safeText(10, 600),
    content: safeText(20, 20000),
    category: z.enum(CMS_CATEGORY_SLUGS),
    officialSourceAuthority: safeText(2, 140),
    officialSourceUrl: httpsUrlSchema,
    reviewFrequency: z.enum(CMS_REVIEW_FREQUENCIES).default('quarterly'),
    lastVerifiedDate: isoDateSchema.optional(),
    nextReviewDate: isoDateSchema.optional(),
    status: z.enum(CMS_CONTENT_STATUSES).default('draft'),
    sourceId: idString.optional(),
  })
  .strict();

// ============================================================================
// Phase 3.3 — Official Source Registry & Verification Schemas
// ============================================================================

export const cmsSourceListQuerySchema = paginationQuerySchema.extend({
  q: safeText(1, 100).optional(),
  authorityName: safeText(1, 140).optional(),
  category: z.enum(CMS_CATEGORY_SLUGS).optional(),
  verificationStatus: z.enum(CMS_SOURCE_VERIFICATION_STATUSES).optional(),
  assignedAdminUid: idString.optional(),
  reviewState: z.enum(CMS_SOURCE_REVIEW_STATES).optional(),
  sortBy: z
    .enum([
      'updatedAt',
      'authorityName',
      'resourceTitle',
      'nextVerificationDate',
      'lastVerifiedDate',
    ])
    .default('updatedAt'),
});

export const cmsSourceCreateSchema = z
  .object({
    authorityName: safeText(2, 140),
    resourceTitle: safeText(2, 160),
    officialUrl: httpsUrlSchema,
    additionalReferenceUrls: z.array(httpsUrlSchema).max(10).optional(),
    category: z.enum(CMS_CATEGORY_SLUGS),
    description: safeText(5, 1000),
    applicability: safeText(0, 300).optional(),
    applicabilityTags: stringTagList(15, 50),
    reviewFrequency: z.enum(CMS_REVIEW_FREQUENCIES).default('quarterly'),
    nextVerificationDate: optionalIsoDate,
    assignedAdminUid: z.union([idString, z.null()]).optional(),
    investigationNotes: safeText(0, 2000).optional(),
  })
  .strict();

export const cmsSourceUpdateSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1).optional(),
    authorityName: safeText(2, 140).optional(),
    resourceTitle: safeText(2, 160).optional(),
    officialUrl: httpsUrlSchema.optional(),
    additionalReferenceUrls: z.array(httpsUrlSchema).max(10).optional(),
    category: z.enum(CMS_CATEGORY_SLUGS).optional(),
    description: safeText(5, 1000).optional(),
    applicability: safeText(0, 300).optional(),
    applicabilityTags: stringTagList(15, 50),
    reviewFrequency: z.enum(CMS_REVIEW_FREQUENCIES).optional(),
    nextVerificationDate: optionalIsoDate,
    assignedAdminUid: z.union([idString, z.null()]).optional(),
    investigationNotes: safeText(0, 2000).optional(),
    reason: safeText(3, 400).optional(),
  })
  .strict();

export const cmsSourceVerifySchema = z
  .object({
    verificationStatus: z.enum([
      'unverified',
      'pending_verification',
      'verified',
      'needs_review',
      'inaccessible',
    ]),
    verificationDate: isoDateSchema.optional(),
    nextVerificationDate: optionalIsoDate,
    investigationNotes: safeText(3, 2000),
    reason: safeText(3, 400).optional(),
  })
  .strict();

export const cmsSourceScheduleSchema = z
  .object({
    reviewFrequency: z.enum(CMS_REVIEW_FREQUENCIES),
    nextVerificationDate: optionalIsoDate,
    assignedAdminUid: z.union([idString, z.null()]).optional(),
    reason: safeText(3, 400).optional(),
  })
  .strict();

export const cmsSourceArchiveSchema = z
  .object({
    reason: safeText(3, 400),
  })
  .strict();

export const cmsSourceHealthCheckSchema = z
  .object({
    url: httpsUrlSchema,
  })
  .strict();

// ============================================================================
// Phase 3.4 — Content Review, Approval & Publication Workflow Schemas
// ============================================================================

export const cmsReviewChecklistSchema = z
  .object({
    supportedByAuthoritativeSources: z.boolean(),
    officialUrlsCorrectAndRelevant: z.boolean(),
    datesAndRequirementsSupported: z.boolean(),
    clearAndUnderstandable: z.boolean(),
    disclaimersIncluded: z.boolean(),
    avoidsUnsupportedPromises: z.boolean(),
    freeFromMisleadingClaims: z.boolean(),
    verificationDatesRecorded: z.boolean(),
    safeForPublicPublication: z.boolean(),
  })
  .strict();

export const cmsReviewListQuerySchema = paginationQuerySchema.extend({
  q: safeText(1, 100).optional(),
  status: z.enum(CMS_CONTENT_STATUSES).optional(),
  category: z.enum(CMS_CATEGORY_SLUGS).optional(),
  reviewerId: idString.optional(),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
  assignedToMe: z.enum(['true', 'false']).optional(),
  sortBy: z.enum(['updatedAt', 'submittedAt', 'nextReviewDate', 'title']).default('updatedAt'),
});

export const cmsReviewStartSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
  })
  .strict();

export const cmsReviewAssignSchema = z
  .object({
    reviewerId: idString,
    priority: z.enum(CMS_REVIEW_PRIORITIES).optional(),
    reason: safeText(3, 400).optional(),
    expectedLockVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const cmsReviewCommentSchema = z
  .object({
    comments: safeText(3, 2000),
    isInternal: z.boolean().default(true),
  })
  .strict();

export const cmsReviewApproveSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    expectedVersion: z.number().int().min(1),
    checklist: cmsReviewChecklistSchema,
    comments: safeText(0, 2000).optional(),
    internalComments: safeText(0, 2000).optional(),
    lastVerifiedDateConfirmed: optionalIsoDate,
  })
  .strict();

export const cmsReviewRejectSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    rejectionReason: safeText(5, 1000),
    comments: safeText(0, 2000).optional(),
    internalComments: safeText(0, 2000).optional(),
  })
  .strict();

export const cmsReviewRequestChangesSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    requestedChanges: safeText(5, 2000),
    comments: safeText(0, 2000).optional(),
    internalComments: safeText(0, 2000).optional(),
  })
  .strict();

export const cmsReviewReturnToEditorSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    reason: safeText(5, 600),
  })
  .strict();

export const cmsArticlePublishSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    expectedVersion: z.number().int().min(1),
    changeExplanation: safeText(0, 600).optional(),
  })
  .strict();

export const cmsArticleArchiveSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    reason: safeText(5, 600),
  })
  .strict();

// ============================================================================
// Phase 3.5 — Content Version History & Administrative Audit Logging Schemas
// ============================================================================

export const cmsVersionCompareQuerySchema = z.object({
  from: idString,
  to: z.union([idString, z.literal('current')]),
});

export const cmsVersionRestoreSchema = z
  .object({
    expectedLockVersion: z.number().int().min(1),
    changeExplanation: safeText(5, 600),
    idempotencyKey: safeText(8, 128).optional(),
  })
  .strict();

export const cmsAuditLogsQuerySchema = paginationQuerySchema.extend({
  q: safeText(1, 100).optional(),
  resourceType: z
    .enum(['article', 'source', 'review', 'version', 'category', 'role', 'settings'])
    .optional(),
  resourceId: idString.optional(),
  action: safeText(2, 100).optional(),
  outcome: z.enum(['success', 'denied', 'failure']).optional(),
  actorUid: idString.optional(),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
});

export const cmsAuditExportQuerySchema = z.object({
  format: z.enum(['json', 'csv']).default('csv'),
  q: safeText(1, 100).optional(),
  resourceType: z
    .enum(['article', 'source', 'review', 'version', 'category', 'role', 'settings'])
    .optional(),
  resourceId: idString.optional(),
  action: safeText(2, 100).optional(),
  outcome: z.enum(['success', 'denied', 'failure']).optional(),
  actorUid: idString.optional(),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
});

// ============================================================================
// Phase 3.6 — Review Reminders, Tasks, Scheduler Policy & Link Monitoring
// ============================================================================

export const cmsRemindersQuerySchema = paginationQuerySchema.extend({
  q: safeText(1, 100).optional(),
  recordType: z.enum(['article', 'source']).optional(),
  reviewStatus: z
    .enum([
      'up_to_date',
      'due_soon',
      'due_today',
      'overdue',
      'needs_verification',
      'under_review',
    ])
    .optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  assignedTo: idString.optional(),
  unassignedOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const cmsReminderScheduleUpdateSchema = z
  .object({
    nextReviewDate: isoDateSchema,
    reviewFrequency: z.enum(CMS_REVIEW_FREQUENCIES).optional(),
    reviewPriority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    reason: safeText(5, 500),
  })
  .strict();

export const cmsMaintenancePolicyUpdateSchema = z
  .object({
    timezone: safeText(3, 64).optional(),
    upcomingReminderIntervalsDays: z
      .array(z.number().int().min(0).max(180))
      .min(1)
      .max(8)
      .optional(),
    overdueRepeatDays: z.number().int().min(1).max(90).optional(),
    escalationOverdueDays: z.number().int().min(1).max(180).optional(),
    dueSoonWindowDays: z.number().int().min(1).max(120).optional(),
    linkCheckFrequencyHours: z.number().int().min(1).max(720).optional(),
    linkCheckRateLimitPerMinute: z.number().int().min(1).max(30).optional(),
    linkCheckMaxRetries: z.number().int().min(0).max(5).optional(),
    linkCheckBackoffBaseSeconds: z.number().int().min(10).max(600).optional(),
    linkFailureThreshold: z.number().int().min(1).max(10).optional(),
    autoFlagAffectedArticles: z.boolean().optional(),
  })
  .strict();

export const cmsTaskCreateSchema = z
  .object({
    recordType: z.enum(['article', 'source']),
    recordId: idString,
    taskType: z
      .enum([
        'scheduled_review',
        'overdue_review',
        'broken_link_investigation',
        'verification_needed',
      ])
      .default('scheduled_review'),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    assignedReviewerUid: idString.nullable().optional(),
    dueDate: isoDateSchema.nullable().optional(),
    internalNotes: safeText(0, 1000).optional(),
  })
  .strict();

export const cmsTaskAssignSchema = z
  .object({
    assignedReviewerUid: idString,
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    note: safeText(3, 500).optional(),
    expectedLockVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const cmsTaskUpdateSchema = z
  .object({
    status: z.enum(['in_progress', 'cancelled']).optional(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
    internalNotes: safeText(1, 1000).optional(),
    note: safeText(3, 500).optional(),
    expectedLockVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const cmsTaskCompleteSchema = z
  .object({
    verificationOutcome: z.enum([
      'verified_accurate',
      'updated_and_verified',
      'changes_required',
      'source_replaced',
      'archived_or_retired',
      'manual_check_confirmed',
    ]),
    outcomeNotes: safeText(10, 1000),
    expectedLockVersion: z.number().int().min(1).optional(),
  })
  .strict();

export const cmsTasksQuerySchema = paginationQuerySchema.extend({
  q: safeText(1, 100).optional(),
  status: z.enum(['open', 'assigned', 'in_progress', 'completed', 'cancelled']).optional(),
  recordType: z.enum(['article', 'source']).optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
  assigneeUid: idString.optional(),
  unassignedOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const cmsLinkMonitorQuerySchema = paginationQuerySchema.extend({
  q: safeText(1, 100).optional(),
  authorityName: safeText(1, 120).optional(),
  category: z.enum(CMS_CATEGORY_SLUGS).optional(),
  checkOutcome: z
    .enum([
      'reachable',
      'redirected',
      'timeout',
      'connection_failed',
      'access_restricted',
      'invalid_url',
      'needs_manual_verification',
    ])
    .optional(),
  assignedAdminUid: idString.optional(),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
  repeatedOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export const cmsLinkInvestigateSchema = z
  .object({
    assignedAdminUid: idString.nullable().optional(),
    note: safeText(5, 1000).optional(),
  })
  .strict();

export const cmsLinkResolveSchema = z
  .object({
    resolutionNote: safeText(10, 1000),
    flagLinkedArticlesCleared: z.boolean().optional(),
  })
  .strict();

export const cmsSchedulerRunSchema = z
  .object({
    mode: z.enum(['reminders', 'link_monitor', 'all']).default('all'),
    idempotencyKey: safeText(6, 128).optional(),
    forceCheck: z.boolean().optional(),
  })
  .strict();

export const cmsReportTypeParamSchema = z.object({
  reportType: z.enum([
    'upcoming_reviews',
    'overdue_reviews',
    'source_verification',
    'broken_links',
    'unassigned_tasks',
    'completed_reviews',
  ]),
});


