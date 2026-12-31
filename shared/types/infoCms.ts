export const CMS_CONTENT_STATUSES = [
  'draft',
  'submitted',
  'under_review',
  'approved',
  'rejected',
  'published',
  'archived',
] as const;

export type CmsArticleStatus = (typeof CMS_CONTENT_STATUSES)[number];

export const CMS_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
] as const;

export type CmsApprovalStatus = (typeof CMS_APPROVAL_STATUSES)[number];

export const CMS_REVIEW_FREQUENCIES = [
  'monthly',
  'quarterly',
  'semi_annual',
  'annual',
] as const;

export type CmsReviewFrequency = (typeof CMS_REVIEW_FREQUENCIES)[number];

export const CMS_SOURCE_VERIFICATION_STATUSES = [
  'unverified',
  'pending_verification',
  'verified',
  'needs_review',
  'inaccessible',
  'broken',
  'archived',
] as const;

export type CmsSourceVerificationStatus = (typeof CMS_SOURCE_VERIFICATION_STATUSES)[number];

export const CMS_SOURCE_REVIEW_STATES = [
  'up_to_date',
  'due_soon',
  'overdue',
  'needs_manual_verification',
  'archived',
] as const;

export type CmsSourceReviewState = (typeof CMS_SOURCE_REVIEW_STATES)[number];

export const CMS_SOURCE_APPLICABILITY_TAGS = [
  'general',
  'visa',
  'e-visa',
  'immigration',
  'entry_exit',
  'customs',
  'currency',
  'airport_arrival',
  'emergency',
  'tourism',
  'consular',
  'business',
  'medical',
  'conference',
] as const;

export type CmsSourceApplicabilityTag = (typeof CMS_SOURCE_APPLICABILITY_TAGS)[number];

export const CMS_CATEGORY_SLUGS = [
  'visa_overview',
  'visa_categories',
  'official_application_links',
  'document_requirements',
  'entry_and_exit',
  'customs_information',
  'currency_declaration',
  'airport_arrival',
  'travel_preparation',
  'emergency_contacts',
  'government_resources',
  'traveller_announcements',
] as const;

export type CmsCategorySlug = (typeof CMS_CATEGORY_SLUGS)[number];

export interface CmsCategoryMeta {
  slug: CmsCategorySlug;
  name: string;
  description: string;
  sortOrder: number;
  legacySectionId?: string;
}

export const CMS_CATEGORIES_TAXONOMY: ReadonlyArray<CmsCategoryMeta> = [
  {
    slug: 'visa_overview',
    name: 'Visa Overview',
    description: 'General orientation on how Indian visas work and where official guidance lives.',
    sortOrder: 10,
    legacySectionId: 'visa_overview',
  },
  {
    slug: 'visa_categories',
    name: 'Visa Categories',
    description: 'Explanations of e-Tourist, e-Business, e-Medical, e-Conference, and regular visas.',
    sortOrder: 20,
    legacySectionId: 'visa_categories',
  },
  {
    slug: 'official_application_links',
    name: 'Official Application Links',
    description: 'Direct Government of India (.gov.in) application and immigration portals.',
    sortOrder: 30,
    legacySectionId: 'official_links',
  },
  {
    slug: 'document_requirements',
    name: 'Document Requirements',
    description: 'Preparation checklists for standard and category-specific supporting documents.',
    sortOrder: 40,
    legacySectionId: 'documents',
  },
  {
    slug: 'entry_and_exit',
    name: 'Entry and Exit',
    description: 'e-Arrival Card, authorized immigration check posts, ETA, and FRRO guidance.',
    sortOrder: 50,
    legacySectionId: 'entry_exit',
  },
  {
    slug: 'customs_information',
    name: 'Customs Information',
    description: 'Duty-free baggage allowances, Green vs Red Channel, prohibited items, and ATITHI.',
    sortOrder: 60,
    legacySectionId: 'customs',
  },
  {
    slug: 'currency_declaration',
    name: 'Currency Declaration',
    description: 'FEMA/RBI rules for Indian Rupees, foreign currency notes, and CDF filing.',
    sortOrder: 70,
    legacySectionId: 'currency',
  },
  {
    slug: 'airport_arrival',
    name: 'Airport Arrival',
    description: 'Step-by-step walkthrough from landing through immigration, customs, and transit.',
    sortOrder: 80,
    legacySectionId: 'airport_arrival',
  },
  {
    slug: 'travel_preparation',
    name: 'Travel Preparation',
    description: 'Practical pre-departure guidance and timelines before flying to India.',
    sortOrder: 90,
    legacySectionId: 'preparation',
  },
  {
    slug: 'emergency_contacts',
    name: 'Emergency Contacts',
    description: 'Pan-India unified emergency numbers, tourist helpline, and specialized services.',
    sortOrder: 100,
    legacySectionId: 'emergency',
  },
  {
    slug: 'government_resources',
    name: 'Government Resources',
    description: 'Authoritative ministries, missions, consulates, CBIC, RBI, and official advisories.',
    sortOrder: 110,
  },
  {
    slug: 'traveller_announcements',
    name: 'Traveller Announcements',
    description: 'Time-sensitive official notices, policy updates, and operational advisories.',
    sortOrder: 120,
  },
];

export const CMS_SOURCE_AUTHORITIES = [
  'Ministry of Home Affairs',
  'Bureau of Immigration',
  'Ministry of External Affairs',
  'Official Indian e-Visa Portal',
  'Indian Embassies and Consulates',
  'Central Board of Indirect Taxes and Customs',
  'Reserve Bank of India',
  'Ministry of Tourism',
  'Airports Authority of India',
  'Other Indian Government Authority',
] as const;

export const CMS_PRIORITY_AUTHORITIES = CMS_SOURCE_AUTHORITIES;

export const CMS_REVIEW_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type CmsReviewPriority = (typeof CMS_REVIEW_PRIORITIES)[number];

export const CMS_REVIEW_DECISIONS = [
  'comment',
  'review_started',
  'assigned',
  'reassigned',
  'changes_requested',
  'approved',
  'rejected',
  'published',
  'archived',
] as const;
export type CmsReviewDecision = (typeof CMS_REVIEW_DECISIONS)[number];

export const CMS_REVIEW_CHECKLIST_ITEMS = [
  {
    key: 'supportedByAuthoritativeSources',
    label: 'Is the information supported by authoritative sources?',
  },
  {
    key: 'officialUrlsCorrectAndRelevant',
    label: 'Are official URLs correct and relevant?',
  },
  {
    key: 'datesAndRequirementsSupported',
    label: 'Are dates and requirements supported by sources?',
  },
  {
    key: 'clearAndUnderstandable',
    label: 'Is the article clear and understandable?',
  },
  {
    key: 'disclaimersIncluded',
    label: 'Are disclaimers included where appropriate?',
  },
  {
    key: 'avoidsUnsupportedPromises',
    label: 'Does the content avoid unsupported promises?',
  },
  {
    key: 'freeFromMisleadingClaims',
    label: 'Is the information free from misleading legal or visa claims?',
  },
  {
    key: 'verificationDatesRecorded',
    label: 'Are source verification dates recorded?',
  },
  {
    key: 'safeForPublicPublication',
    label: 'Is the content safe for public publication?',
  },
] as const;

export type CmsReviewChecklistKey = (typeof CMS_REVIEW_CHECKLIST_ITEMS)[number]['key'];
export type CmsReviewChecklist = Record<CmsReviewChecklistKey, boolean>;

export interface InformationArticleRecord {
  id: string;
  title: string;
  slug: string;
  summary: string;
  content: string;
  category: CmsCategorySlug;
  featuredImageUrl?: string | null;
  language?: string;
  travellerGroup?: string;
  nationalityApplicability?: string[];
  residenceApplicability?: string[];
  travelPurposeApplicability?: string[];
  officialSourceAuthority: string;
  officialSourceTitle?: string;
  officialSourceUrl: string;
  additionalReferenceUrls?: string[];
  sourceId?: string | null;
  linkedSourceIds?: string[];
  sourceVerificationStatus?: CmsSourceVerificationStatus;
  sourcePublicationDate?: string;
  lastVerifiedDate?: string;
  nextReviewDate?: string;
  reviewFrequency: CmsReviewFrequency;
  reviewPriority?: CmsReviewPriority;
  authorId: string;
  lastModifiedByUid?: string;
  reviewerId?: string | null;
  assignedByUid?: string | null;
  assignedAt?: string | null;
  status: CmsArticleStatus;
  approvalStatus: CmsApprovalStatus;
  approvedByUid?: string | null;
  approvedAt?: string | null;
  approvedVersion?: number | null;
  approvedContentHash?: string | null;
  approvalChecklist?: CmsReviewChecklist | null;
  rejectedByUid?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  requestedChanges?: string | null;
  publishedByUid?: string | null;
  lastReviewedAt?: string | null;
  reviewStartedAt?: string | null;
  internalNotes?: string;
  changeExplanation?: string;
  version: number;
  lockVersion?: number;
  disclaimer?: string;
  requiresVerification: boolean;
  isOverdue?: boolean;
  submittedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string | null;
  archivedAt?: string | null;
  archivedByUid?: string | null;
  restoredFromArticleId?: string | null;
  restoredFromVersionId?: string | null;
  restoredFromVersionNumber?: number | null;
  flaggedForReview?: boolean;
  flagReason?: string | null;
  flaggedAt?: string | null;
  lastReviewOutcome?: string | null;
}

export interface PublicSourceWarning {
  code: 'unverified' | 'needs_review' | 'inaccessible' | 'archived' | 'flagged';
  message: string;
}

export interface PublicArticleSourceReference {
  id: string;
  authorityName: string;
  resourceTitle: string;
  officialUrl: string;
  sourceDomain: string;
  category: CmsCategorySlug;
  lastVerifiedDate?: string;
  verificationStatus: CmsSourceVerificationStatus;
  warningMessage?: string | null;
}

/** Public / preview projection strictly omitting internal notes and private reviewer/author details. */
export interface PublicInformationArticleProjection {
  id: string;
  title: string;
  slug: string;
  summary: string;
  content: string;
  category: CmsCategorySlug;
  featuredImageUrl?: string | null;
  language: string;
  travellerGroup?: string;
  nationalityApplicability?: string[];
  residenceApplicability?: string[];
  travelPurposeApplicability?: string[];
  officialSourceAuthority: string;
  officialSourceTitle?: string;
  officialSourceUrl: string;
  additionalReferenceUrls?: string[];
  sourceVerificationStatus: CmsSourceVerificationStatus;
  sourcePublicationDate?: string;
  lastVerifiedDate?: string;
  disclaimer: string;
  status: CmsArticleStatus;
  approvalStatus: CmsApprovalStatus;
  publishedVersion?: number | null;
  sourceWarning?: PublicSourceWarning | null;
  linkedSources?: PublicArticleSourceReference[];
  publishedAt?: string | null;
  updatedAt: string;
}

export interface CmsArticleListFilters {
  q?: string;
  category?: CmsCategorySlug;
  status?: CmsArticleStatus;
  authorId?: string;
  dateFrom?: string;
  dateTo?: string;
  sortBy?: 'updatedAt' | 'title' | 'lastVerifiedDate' | 'createdAt';
  sortOrder?: 'asc' | 'desc';
  limit?: number;
  cursor?: string;
}

export interface OfficialSourceRecord {
  id: string;
  authorityName: string;
  resourceTitle: string;
  officialUrl: string;
  additionalReferenceUrls?: string[];
  sourceDomain: string;
  isGovernmentDomain: boolean;
  category: CmsCategorySlug;
  description: string;
  applicability?: string;
  applicabilityTags?: string[];
  reviewFrequency?: CmsReviewFrequency;
  lastCheckedDate?: string;
  lastSuccessfulCheck?: string;
  lastFailedCheck?: string;
  lastVerifiedDate?: string;
  lastVerifiedAt?: string;
  lastHttpStatus?: number | null;
  lastRedirectUrl?: string | null;
  lastCheckError?: string | null;
  requiresManualInvestigation?: boolean;
  manualCheckReason?: string | null;
  nextVerificationDate?: string;
  verificationStatus: CmsSourceVerificationStatus;
  assignedAdminUid?: string | null;
  verifiedByUid?: string | null;
  investigationNotes?: string;
  archivedAt?: string | null;
  archivedByUid?: string | null;
  lockVersion?: number;
  lastResponseTimeMs?: number | null;
  lastCheckOutcome?: CmsLinkCheckOutcome | null;
  consecutiveFailures?: number;
  retryCount?: number;
  nextCheckEligibleAt?: string | null;
  lastMonitoringNote?: string | null;
  linkIssueResolvedAt?: string | null;
  linkIssueResolvedByUid?: string | null;
  linkIssueResolutionNote?: string | null;
  lastReviewOutcome?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OfficialSourceListItem extends OfficialSourceRecord {
  reviewState: CmsSourceReviewState;
  linkedArticleCount: number;
}

/** Public projection strictly omitting internal notes, staff UIDs, and diagnostic errors. */
export interface PublicOfficialSourceProjection {
  id: string;
  authorityName: string;
  resourceTitle: string;
  officialUrl: string;
  additionalReferenceUrls?: string[];
  sourceDomain: string;
  category: CmsCategorySlug;
  description: string;
  applicability?: string;
  applicabilityTags?: string[];
  lastVerifiedDate?: string;
  verificationStatus: 'verified';
  updatedAt: string;
}

export interface CmsSourceDashboardCounts {
  totalSources: number;
  verifiedSources: number;
  pendingVerification: number;
  dueForReview: number;
  overdueReviews: number;
  brokenOrInaccessible: number;
  requiringManualInvestigation: number;
  archivedSources: number;
}

export interface CmsSourceListFilters {
  q?: string;
  authorityName?: string;
  category?: CmsCategorySlug;
  verificationStatus?: CmsSourceVerificationStatus;
  assignedAdminUid?: string;
  reviewState?: CmsSourceReviewState;
  sortBy?: 'updatedAt' | 'authorityName' | 'resourceTitle' | 'nextVerificationDate' | 'lastVerifiedDate';
  sortOrder?: 'asc' | 'desc';
  limit?: number;
  cursor?: string;
}

export interface UrlHealthCheckResult {
  checkedUrl: string;
  finalUrl: string | null;
  reachable: boolean;
  httpStatus: number | null;
  redirectChain: string[];
  requiresManualVerification: boolean;
  suggestedStatus: 'needs_review' | 'inaccessible' | null;
  reason: string;
  checkedAt: string;
  contentType: string | null;
  blockedBySsrfGuard: boolean;
  timedOut: boolean;
  responseTimeMs?: number;
  outcome?: CmsLinkCheckOutcome;
}

export interface InformationReviewRecord {
  id: string;
  articleId: string;
  articleVersion: number;
  authorId: string;
  reviewerId: string;
  decision: CmsReviewDecision;
  comments: string;
  internalComments?: string;
  requestedChanges?: string;
  rejectionReason?: string;
  previousStatus?: CmsArticleStatus;
  newStatus?: CmsArticleStatus;
  previousReviewerId?: string | null;
  newReviewerId?: string | null;
  checklist?: CmsReviewChecklist;
  sourcesVerified: boolean;
  lastVerifiedDateConfirmed?: string;
  createdAt: string;
}

export interface CmsReviewDashboardCounts {
  pendingSubmissions: number;
  assignedToMe: number;
  inProgressReviews: number;
  awaitingPublication: number;
  rejectedSubmissions: number;
  recentlyCompleted: number;
  overdueReviews: number;
}

export interface CmsReviewListFilters {
  q?: string;
  status?: CmsArticleStatus;
  category?: CmsCategorySlug;
  reviewerId?: string;
  dateFrom?: string;
  dateTo?: string;
  assignedToMe?: boolean;
  sortBy?: 'updatedAt' | 'submittedAt' | 'nextReviewDate' | 'title';
  sortOrder?: 'asc' | 'desc';
  limit?: number;
  cursor?: string;
}

export interface InformationVersionRecord {
  id: string;
  articleId: string;
  versionNumber: number;
  title?: string;
  slug?: string;
  summary?: string;
  category?: CmsCategorySlug;
  language?: string;
  travellerGroup?: string;
  nationalityApplicability?: string[];
  residenceApplicability?: string[];
  travelPurposeApplicability?: string[];
  officialSourceAuthority?: string;
  officialSourceTitle?: string;
  officialSourceUrl?: string;
  additionalReferenceUrls?: string[];
  sourceId?: string | null;
  linkedSourceIds?: string[];
  sourceVerificationStatus?: CmsSourceVerificationStatus;
  sourcePublicationDate?: string;
  lastVerifiedDate?: string;
  nextReviewDate?: string;
  reviewFrequency?: CmsReviewFrequency;
  disclaimer?: string;
  authorId?: string;
  editorId?: string;
  previousContent?: string;
  updatedContent: string;
  changedFields: string[];
  updatedByUid: string;
  reviewerUid?: string | null;
  approvalStatus: CmsApprovalStatus;
  articleStatus?: CmsArticleStatus;
  contentHash?: string;
  changeExplanation: string;
  restoredFromVersionId?: string | null;
  restoredFromVersionNumber?: number | null;
  approvedAt?: string | null;
  approvedByUid?: string | null;
  publishedAt?: string | null;
  publishedByUid?: string | null;
  createdAt: string;
}

export interface InformationAuditLogRecord {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  resourceType:
    | 'article'
    | 'source'
    | 'review'
    | 'version'
    | 'category'
    | 'role'
    | 'settings'
    | 'task'
    | 'scheduler'
    | 'report';
  resourceId: string;
  resourceLabel?: string;
  entityVersion?: number | null;
  outcome: 'success' | 'denied' | 'failure';
  summary?: string;
  reason?: string;
  previousValues?: Record<string, string | number | boolean | null>;
  newValues?: Record<string, string | number | boolean | null>;
  metadata?: Record<string, string | number | boolean | null>;
  requestId?: string;
  dedupKey?: string;
  createdAt: string;
}

export interface CmsAuditLogListFilters {
  q?: string;
  resourceType?: InformationAuditLogRecord['resourceType'];
  resourceId?: string;
  action?: string;
  outcome?: 'success' | 'denied' | 'failure';
  actorUid?: string;
  dateFrom?: string;
  dateTo?: string;
  sortOrder?: 'asc' | 'desc';
  limit?: number;
  cursor?: string;
}

export interface ContentCategoryRecord {
  id: string;
  slug: CmsCategorySlug;
  name: string;
  description: string;
  sortOrder: number;
  active: boolean;
  updatedByUid?: string;
  updatedAt: string;
}

export interface CmsDashboardCounts {
  publishedArticles: number;
  draftArticles: number;
  pendingReviews: number;
  rejectedSubmissions: number;
  requiringVerification: number;
  overdueReviews: number;
  brokenOfficialLinks: number;
}

export interface CmsRecentArticleSummary {
  id: string;
  title: string;
  category: CmsCategorySlug;
  status: CmsArticleStatus;
  approvalStatus: CmsApprovalStatus;
  authorId: string;
  reviewerId?: string | null;
  lastVerifiedDate?: string;
  nextReviewDate?: string;
  updatedAt: string;
}

export interface CmsOverviewResponse {
  counts: CmsDashboardCounts;
  recentArticles: CmsRecentArticleSummary[];
  recentActivity: InformationAuditLogRecord[];
  legacyCounts?: {
    visaContentPublished: number;
    customsContentPublished: number;
    baselineEntries: number;
  };
  dataSource: 'backend_api' | 'firestore_client';
  rulesStatus?: 'ready' | 'pending_deployment';
  generatedAt: string;
}

export interface CmsAdminUserSummary {
  uid: string;
  displayName: string;
  email: string;
  role: string;
  status: string;
  emailVerified: boolean;
  updatedAt: string;
}

// ============================================================================
// Phase 3.6 — Review Reminders, Maintenance Tasks & Broken-Link Monitoring
// ============================================================================

export const CMS_MAINTENANCE_REVIEW_STATUSES = [
  'up_to_date',
  'due_soon',
  'due_today',
  'overdue',
  'needs_verification',
  'under_review',
] as const;

export type CmsMaintenanceReviewStatus = (typeof CMS_MAINTENANCE_REVIEW_STATUSES)[number];

export const CMS_LINK_CHECK_OUTCOMES = [
  'reachable',
  'redirected',
  'timeout',
  'connection_failed',
  'access_restricted',
  'invalid_url',
  'needs_manual_verification',
] as const;

export type CmsLinkCheckOutcome = (typeof CMS_LINK_CHECK_OUTCOMES)[number];

export const CMS_TASK_STATUSES = [
  'open',
  'assigned',
  'in_progress',
  'completed',
  'cancelled',
] as const;

export type CmsTaskStatus = (typeof CMS_TASK_STATUSES)[number];

export const CMS_VERIFICATION_OUTCOMES = [
  'verified_accurate',
  'updated_and_verified',
  'changes_required',
  'source_replaced',
  'archived_or_retired',
  'manual_check_confirmed',
] as const;

export type CmsVerificationOutcome = (typeof CMS_VERIFICATION_OUTCOMES)[number];

export const CMS_REPORT_TYPES = [
  'upcoming_reviews',
  'overdue_reviews',
  'source_verification',
  'broken_links',
  'unassigned_tasks',
  'completed_reviews',
] as const;

export type CmsReportType = (typeof CMS_REPORT_TYPES)[number];

export interface CmsMaintenancePolicy {
  timezone: string;
  upcomingReminderIntervalsDays: number[];
  overdueRepeatDays: number;
  escalationOverdueDays: number;
  dueSoonWindowDays: number;
  linkCheckFrequencyHours: number;
  linkCheckRateLimitPerMinute: number;
  linkCheckMaxRetries: number;
  linkCheckBackoffBaseSeconds: number;
  linkFailureThreshold: number;
  autoFlagAffectedArticles: boolean;
  updatedByUid?: string;
  updatedAt?: string;
}

export interface CmsSchedulerStatus {
  mode: 'external_cron_configured' | 'manual_only_pending_deployment';
  isAutomatedRunning: boolean;
  secretConfigured: boolean;
  lastReminderRunAt: string | null;
  lastLinkMonitorRunAt: string | null;
  lastReminderSummary: string | null;
  lastLinkMonitorSummary: string | null;
  deploymentNote: string;
}

export interface CmsTaskHistoryEntry {
  at: string;
  actorUid: string;
  action: string;
  note: string;
  previousStatus?: CmsTaskStatus;
  newStatus?: CmsTaskStatus;
  previousAssigneeUid?: string | null;
  newAssigneeUid?: string | null;
}

export interface InformationMaintenanceTaskRecord {
  id: string;
  recordType: 'article' | 'source';
  recordId: string;
  recordTitle: string;
  taskType: 'scheduled_review' | 'overdue_review' | 'broken_link_investigation' | 'verification_needed';
  status: CmsTaskStatus;
  priority: CmsReviewPriority;
  dueDate?: string | null;
  assignedReviewerUid?: string | null;
  createdByUid: string;
  verificationOutcome?: CmsVerificationOutcome | null;
  outcomeNotes?: string | null;
  internalNotes: string;
  history: CmsTaskHistoryEntry[];
  completedAt?: string | null;
  completedByUid?: string | null;
  cancelledAt?: string | null;
  cancelledByUid?: string | null;
  lockVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface InformationLinkCheckRecord {
  id: string;
  sourceId: string;
  url: string;
  checkedAt: string;
  httpStatus: number | null;
  redirectUrl: string | null;
  responseTimeMs: number | null;
  outcome: CmsLinkCheckOutcome;
  errorDetails: string | null;
  retryCount: number;
  requiresManualVerification: boolean;
  blockedBySsrfGuard: boolean;
  triggeredByUid: string;
  triggerMode: 'manual' | 'scheduled_sweep';
  createdAt: string;
}

export interface CmsReminderItem {
  id: string;
  recordType: 'article' | 'source';
  title: string;
  category: CmsCategorySlug;
  authorityName?: string;
  lastVerifiedDate?: string | null;
  nextReviewDate?: string | null;
  reviewFrequency: CmsReviewFrequency;
  assignedReviewerUid?: string | null;
  reviewStatus: CmsMaintenanceReviewStatus;
  daysUntilDue: number | null;
  priority: CmsReviewPriority;
  lastReviewOutcome?: string | null;
  activeTaskId?: string | null;
  activeTaskStatus?: CmsTaskStatus | null;
  flaggedForReview?: boolean;
  adminRoute: string;
}

export interface CmsRemindersOverview {
  totalUpcoming: number;
  dueToday: number;
  overdueArticles: number;
  overdueSources: number;
  unassignedTasks: number;
  completedReviews: number;
  failedDeliveries: number;
  timezone: string;
  todayYmd: string;
  scheduler: CmsSchedulerStatus;
}

export interface CmsLinkMonitorOverview {
  totalMonitored: number;
  reachable: number;
  redirected: number;
  failedChecks: number;
  requiringManualReview: number;
  repeatedFailures: number;
  lastSuccessfulCheck: string | null;
  lastFailedCheck: string | null;
  scheduler: CmsSchedulerStatus;
}

export interface CmsLinkMonitorItem {
  sourceId: string;
  authorityName: string;
  resourceTitle: string;
  officialUrl: string;
  sourceDomain: string;
  category: CmsCategorySlug;
  verificationStatus: CmsSourceVerificationStatus;
  assignedAdminUid?: string | null;
  lastCheckedDate?: string | null;
  lastSuccessfulCheck?: string | null;
  lastFailedCheck?: string | null;
  lastHttpStatus?: number | null;
  lastRedirectUrl?: string | null;
  lastResponseTimeMs?: number | null;
  lastCheckOutcome: CmsLinkCheckOutcome | null;
  lastCheckError?: string | null;
  consecutiveFailures: number;
  retryCount: number;
  requiresManualInvestigation: boolean;
  nextCheckEligibleAt?: string | null;
  linkIssueResolvedAt?: string | null;
  linkIssueResolutionNote?: string | null;
  linkedArticleCount: number;
  updatedAt: string;
}

