import crypto from 'node:crypto';
import { Router } from 'express';
import { createInfoCmsMaintenanceRouter } from './maintenanceRouter';
import {
  applyPublicCacheHeaders,
  getCachedPublicValue,
  invalidatePublicCmsCache,
  setCachedPublicValue,
} from './publicCache';
import {
  CMS_ROLES,
  canAssignRole,
  getCmsCapabilities,
  isPrivilegedRole,
  type UserRole,
} from '../../../shared/rbac/roles';
import {
  CMS_CATEGORIES_TAXONOMY,
  CMS_CATEGORY_SLUGS,
  CMS_REVIEW_CHECKLIST_ITEMS,
  type CmsOverviewResponse,
  type CmsReviewChecklist,
  type CmsReviewDashboardCounts,
  type CmsReviewDecision,
  type CmsReviewPriority,
  type CmsSourceDashboardCounts,
  type ContentCategoryRecord,
  type InformationArticleRecord,
  type InformationAuditLogRecord,
  type InformationReviewRecord,
  type InformationVersionRecord,
  type OfficialSourceListItem,
  type OfficialSourceRecord,
  type PublicArticleSourceReference,
  type PublicInformationArticleProjection,
  type PublicOfficialSourceProjection,
  type PublicSourceWarning,
  type UrlHealthCheckResult,
} from '../../../shared/types/infoCms';
import {
  articleSlugParamSchema,
  cmsActivityQuerySchema,
  cmsAdminUsersQuerySchema,
  cmsArticleArchiveSchema,
  cmsArticleCreateSchema,
  cmsArticleListQuerySchema,
  cmsArticlePublishSchema,
  cmsArticleSubmitSchema,
  cmsArticleUpdateSchema,
  cmsAssignRoleSchema,
  cmsAuditExportQuerySchema,
  cmsAuditLogsQuerySchema,
  cmsCategoryListQuerySchema,
  cmsCategoryUpdateSchema,
  cmsPublicArticleListQuerySchema,
  cmsReviewApproveSchema,
  cmsReviewAssignSchema,
  cmsReviewCommentSchema,
  cmsReviewListQuerySchema,
  cmsReviewRejectSchema,
  cmsReviewRequestChangesSchema,
  cmsReviewReturnToEditorSchema,
  cmsReviewStartSchema,
  cmsSourceArchiveSchema,
  cmsSourceCreateSchema,
  cmsSourceHealthCheckSchema,
  cmsSourceListQuerySchema,
  cmsSourceScheduleSchema,
  cmsSourceUpdateSchema,
  cmsSourceVerifySchema,
  cmsVersionCompareQuerySchema,
  cmsVersionRestoreSchema,
} from '../../../shared/schemas/infoCms';
import { idParamSchema, paginationQuerySchema, userIdParamSchema } from '../../../shared/schemas';
import {
  computeSourceReviewState,
  inspectSourceUrl,
  sanitizeRichTextHtml,
} from '../../../shared/utils/richText';
import { escapeCsvCell, redactAuditMap } from '../../../shared/utils/auditRedaction';
import {
  compareArticleSnapshots,
  type VersionComparableSnapshot,
} from '../../../shared/utils/contentDiff';
import { checkOfficialSourceUrl } from './urlHealthCheck';
import type { DataStore, StoreFilter } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import type { NotificationRecord } from '../../../shared/types/api';
import { getAuth } from '../../middleware/auth';
import { requirePermission, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../config/errors';
import { newId, sendSuccess } from '../../utils/sanitize';

const DEFAULT_PUBLIC_DISCLAIMER =
  'India Visit is an independent private platform and does not issue visas, guarantee approval, or provide legal advice. Always verify current requirements with official Government of India authorities.';

/**
 * Strips internal editorial notes, rejection reasons, and private staff identifiers
 * so preview and public projections never leak internal-only fields.
 */
export function toPublicArticleProjection(
  article: InformationArticleRecord
): PublicInformationArticleProjection {
  return {
    id: article.id,
    title: article.title,
    slug: article.slug,
    summary: article.summary,
    content: sanitizeRichTextHtml(article.content),
    category: article.category,
    featuredImageUrl: article.featuredImageUrl ?? null,
    language: article.language ?? 'en',
    travellerGroup: article.travellerGroup,
    nationalityApplicability: article.nationalityApplicability,
    residenceApplicability: article.residenceApplicability,
    travelPurposeApplicability: article.travelPurposeApplicability,
    officialSourceAuthority: article.officialSourceAuthority,
    officialSourceTitle: article.officialSourceTitle,
    officialSourceUrl: article.officialSourceUrl,
    additionalReferenceUrls: article.additionalReferenceUrls,
    sourceVerificationStatus: article.sourceVerificationStatus ?? 'unverified',
    sourcePublicationDate: article.sourcePublicationDate,
    lastVerifiedDate: article.lastVerifiedDate,
    disclaimer: article.disclaimer?.trim() || DEFAULT_PUBLIC_DISCLAIMER,
    status: article.status,
    approvalStatus: article.approvalStatus,
    publishedVersion: article.approvedVersion ?? article.version ?? null,
    sourceWarning: buildArticleSourceWarning(article, []),
    publishedAt: article.publishedAt ?? null,
    updatedAt: article.updatedAt,
  };
}

function stripTagsForSearch(rawHtml: string): string {
  return rawHtml
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function toPublicSourceRef(source: OfficialSourceRecord): PublicArticleSourceReference {
  const isBrokenOutcome =
    source.lastCheckOutcome === 'connection_failed' ||
    source.lastCheckOutcome === 'timeout' ||
    source.lastCheckOutcome === 'access_restricted' ||
    source.lastCheckOutcome === 'needs_manual_verification' ||
    source.lastCheckOutcome === 'invalid_url';
  let warningMessage: string | null = null;
  if (
    source.verificationStatus === 'inaccessible' ||
    source.lastCheckOutcome === 'connection_failed'
  ) {
    warningMessage =
      'This official source link was recently reported inaccessible. Verify directly via official government portals.';
  } else if (source.verificationStatus === 'archived') {
    warningMessage =
      'This official source record has been archived and may no longer reflect current guidance.';
  } else if (source.verificationStatus === 'needs_review' || isBrokenOutcome) {
    warningMessage =
      'This official source is pending re-verification. Please check the linked portal directly for the latest rules.';
  } else if (
    source.verificationStatus === 'unverified' ||
    source.verificationStatus === 'pending_verification'
  ) {
    warningMessage =
      'This source is awaiting verification by the editorial team.';
  } else if ((source.consecutiveFailures ?? 0) > 0) {
    warningMessage =
      'Recent automated checks could not confirm availability of this link. Manual verification is underway.';
  }
  return {
    id: source.id,
    authorityName: source.authorityName,
    resourceTitle: source.resourceTitle,
    officialUrl: source.officialUrl,
    sourceDomain: source.sourceDomain,
    category: source.category,
    lastVerifiedDate: source.lastVerifiedDate,
    verificationStatus: source.verificationStatus,
    warningMessage,
  };
}

function buildArticleSourceWarning(
  article: Pick<InformationArticleRecord, 'sourceVerificationStatus' | 'flaggedForReview'>,
  linkedSources: PublicArticleSourceReference[]
): PublicSourceWarning | null {
  const inaccessibleSource = linkedSources.find(
    (s) => s.verificationStatus === 'inaccessible'
  );
  if (inaccessibleSource) {
    return {
      code: 'inaccessible',
      message:
        'One or more linked official sources are currently inaccessible. Check directly with the issuing Government of India portal.',
    };
  }
  const flaggedWarningSource = linkedSources.find((s) => Boolean(s.warningMessage));
  if (article.flaggedForReview) {
    return {
      code: 'flagged',
      message:
        'One or more source links for this guide are undergoing re-verification. Please confirm current details on the official .gov.in portal.',
    };
  }
  if (flaggedWarningSource) {
    const code =
      flaggedWarningSource.verificationStatus === 'archived'
        ? 'archived'
        : flaggedWarningSource.verificationStatus === 'unverified' ||
            flaggedWarningSource.verificationStatus === 'pending_verification'
          ? 'unverified'
          : 'needs_review';
    return {
      code,
      message: flaggedWarningSource.warningMessage!,
    };
  }
  if (article.sourceVerificationStatus === 'inaccessible') {
    return {
      code: 'inaccessible',
      message:
        'The referenced official source was marked inaccessible. Verify current guidance directly with the government authority.',
    };
  }
  if (article.sourceVerificationStatus === 'needs_review') {
    return {
      code: 'needs_review',
      message:
        'This guide’s official source is awaiting re-verification. Confirm the latest rules directly on the official portal.',
    };
  }
  if (article.sourceVerificationStatus === 'archived') {
    return {
      code: 'archived',
      message:
        'This guide references an archived source record. Confirm current guidance directly with official authorities.',
    };
  }
  if (
    article.sourceVerificationStatus === 'unverified' ||
    article.sourceVerificationStatus === 'pending_verification'
  ) {
    return {
      code: 'unverified',
      message:
        'Source verification is currently pending. Confirm current details directly on the official portal.',
    };
  }
  return null;
}

/**
 * Resolves the exact active PUBLISHED & APPROVED version of an article for public readers.
 * If an unapproved revision was saved on top of a published article, returns the last
 * immutable published/approved version snapshot from `informationVersions` (never leaking
 * unapproved draft content). Fails closed (`null`) if no valid approved version exists.
 */
export async function resolveActivePublishedProjection(
  store: DataStore,
  article: InformationArticleRecord,
  sourceMap?: Map<string, OfficialSourceRecord>
): Promise<PublicInformationArticleProjection | null> {
  if (article.status !== 'published' || article.approvalStatus !== 'approved') {
    return null;
  }

  let baseProjection: PublicInformationArticleProjection = toPublicArticleProjection(article);
  let targetSourceIds: string[] = Array.from(
    new Set(
      [article.sourceId, ...(article.linkedSourceIds ?? [])].filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0
      )
    )
  );

  // Enforce version & content-hash consistency when approved metadata exists
  const versionMismatch =
    typeof article.approvedVersion === 'number' && article.version !== article.approvedVersion;
  const hashMismatch =
    Boolean(article.approvedContentHash) &&
    computeArticleContentHash(article) !== article.approvedContentHash;

  if (versionMismatch || hashMismatch) {
    const versionsPage = await store.query('informationVersions', {
      filters: [{ field: 'articleId', op: '==', value: article.id }],
      orderBy: [{ field: 'versionNumber', direction: 'desc' }],
      limit: 25,
    });
    const matchedSnapshot = versionsPage.items.find((v) => {
      const statusOk = v.articleStatus === 'published' && v.approvalStatus === 'approved';
      if (!statusOk) return false;
      if (typeof article.approvedVersion === 'number') {
        return v.versionNumber === article.approvedVersion;
      }
      return true;
    });
    if (!matchedSnapshot) {
      // Fail closed: never expose unapproved edits if no valid published snapshot exists
      return null;
    }
    baseProjection = {
      id: article.id,
      title: matchedSnapshot.title ?? article.title,
      slug: matchedSnapshot.slug ?? article.slug,
      summary: matchedSnapshot.summary ?? article.summary,
      content: sanitizeRichTextHtml(matchedSnapshot.updatedContent),
      category: matchedSnapshot.category ?? article.category,
      featuredImageUrl: article.featuredImageUrl ?? null,
      language: matchedSnapshot.language ?? article.language ?? 'en',
      travellerGroup: matchedSnapshot.travellerGroup,
      nationalityApplicability: matchedSnapshot.nationalityApplicability,
      residenceApplicability: matchedSnapshot.residenceApplicability,
      travelPurposeApplicability: matchedSnapshot.travelPurposeApplicability,
      officialSourceAuthority:
        matchedSnapshot.officialSourceAuthority ?? article.officialSourceAuthority,
      officialSourceTitle: matchedSnapshot.officialSourceTitle,
      officialSourceUrl: matchedSnapshot.officialSourceUrl ?? article.officialSourceUrl,
      additionalReferenceUrls: matchedSnapshot.additionalReferenceUrls,
      sourceVerificationStatus:
        matchedSnapshot.sourceVerificationStatus ?? article.sourceVerificationStatus ?? 'unverified',
      sourcePublicationDate: matchedSnapshot.sourcePublicationDate,
      lastVerifiedDate: matchedSnapshot.lastVerifiedDate,
      disclaimer: matchedSnapshot.disclaimer?.trim() || DEFAULT_PUBLIC_DISCLAIMER,
      status: 'published',
      approvalStatus: 'approved',
      publishedVersion: matchedSnapshot.versionNumber,
      publishedAt: article.publishedAt ?? null,
      updatedAt: matchedSnapshot.createdAt ?? article.updatedAt,
    };
    targetSourceIds = Array.from(
      new Set(
        [matchedSnapshot.sourceId, ...(matchedSnapshot.linkedSourceIds ?? [])].filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0
        )
      )
    );
  }

  // Attach public-only official source references & honest availability warnings
  const linkedSources: PublicArticleSourceReference[] = [];
  for (const sid of targetSourceIds.slice(0, 10)) {
    const src = sourceMap?.get(sid) ?? (await store.get('officialSources', sid));
    if (src) {
      linkedSources.push(toPublicSourceRef(src));
    }
  }

  return {
    ...baseProjection,
    linkedSources,
    sourceWarning: buildArticleSourceWarning(
      {
        sourceVerificationStatus: baseProjection.sourceVerificationStatus,
        flaggedForReview: article.flaggedForReview,
      },
      linkedSources
    ),
  };
}

/**
 * Public projection for Official Sources — strictly strips internal verification notes,
 * staff UIDs, diagnostic errors, and manual-check reasons.
 */
export function toPublicSourceProjection(
  source: OfficialSourceRecord
): PublicOfficialSourceProjection {
  return {
    id: source.id,
    authorityName: source.authorityName,
    resourceTitle: source.resourceTitle,
    officialUrl: source.officialUrl,
    additionalReferenceUrls: source.additionalReferenceUrls,
    sourceDomain: source.sourceDomain,
    category: source.category,
    description: source.description,
    applicability: source.applicability,
    applicabilityTags: source.applicabilityTags,
    lastVerifiedDate: source.lastVerifiedDate,
    verificationStatus: 'verified',
    updatedAt: source.updatedAt,
  };
}

function canEditorViewArticle(
  role: UserRole,
  uid: string,
  article: InformationArticleRecord
): boolean {
  if (role !== 'content_editor') return true;
  if (article.authorId === uid) return true;
  return article.status === 'published' && article.approvalStatus === 'approved';
}

function sanitizeArticleForRole(
  role: UserRole,
  uid: string,
  article: InformationArticleRecord
): InformationArticleRecord {
  // Content editors viewing another author's published article never see internal editorial notes
  if (role === 'content_editor' && article.authorId !== uid) {
    const { internalNotes: _omitted, ...safe } = article;
    return safe;
  }
  return article;
}

/**
 * Strips private reviewer-only comments so Content Editors never see internal discussion.
 */
function sanitizeReviewForRole(
  role: UserRole,
  review: InformationReviewRecord
): InformationReviewRecord {
  if (role === 'content_editor') {
    const { internalComments: _omitted, ...safe } = review;
    return safe;
  }
  return review;
}

/**
 * Canonical SHA-256 content-integrity hash covering substantive article content,
 * source citations, applicability metadata, and public disclaimers.
 * Used to detect post-approval edits or tampering before publication.
 */
export function computeArticleContentHash(article: InformationArticleRecord): string {
  const canonical = {
    title: article.title ?? '',
    slug: article.slug ?? '',
    summary: article.summary ?? '',
    content: sanitizeRichTextHtml(article.content ?? ''),
    category: article.category ?? '',
    officialSourceAuthority: article.officialSourceAuthority ?? '',
    officialSourceTitle: article.officialSourceTitle ?? '',
    officialSourceUrl: article.officialSourceUrl ?? '',
    additionalReferenceUrls: [...(article.additionalReferenceUrls ?? [])].sort(),
    linkedSourceIds: [...(article.linkedSourceIds ?? [])].sort(),
    nationalityApplicability: [...(article.nationalityApplicability ?? [])].sort(),
    residenceApplicability: [...(article.residenceApplicability ?? [])].sort(),
    travelPurposeApplicability: [...(article.travelPurposeApplicability ?? [])].sort(),
    disclaimer: article.disclaimer ?? '',
  };
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function getMissingChecklistItems(checklist: CmsReviewChecklist): string[] {
  return CMS_REVIEW_CHECKLIST_ITEMS.filter((item) => checklist[item.key] !== true).map(
    (item) => item.label
  );
}

/**
 * Public read-only router returning ONLY approved & published articles.
 * Drafts, rejected items, archived items, and internal notes are strictly excluded.
 */
export function createPublicInfoCmsRouter(store: DataStore): Router {
  const router = Router();

  const loadSourceMapForArticles = async (
    articles: InformationArticleRecord[]
  ): Promise<Map<string, OfficialSourceRecord>> => {
    const ids = new Set<string>();
    for (const art of articles) {
      if (art.sourceId) ids.add(art.sourceId);
      for (const sid of art.linkedSourceIds ?? []) {
        if (sid) ids.add(sid);
      }
    }
    const map = new Map<string, OfficialSourceRecord>();
    const list = Array.from(ids).slice(0, 100);
    await Promise.all(
      list.map(async (id) => {
        const src = await store.get('officialSources', id);
        if (src) map.set(id, src);
      })
    );
    return map;
  };

  router.get(
    '/published',
    validateQuery(cmsPublicArticleListQuerySchema),
    async (req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortBy: 'updatedAt' | 'publishedAt' | 'lastVerifiedDate';
          sortOrder: 'asc' | 'desc';
          category?: InformationArticleRecord['category'];
          q?: string;
          featured?: 'true' | 'false';
          nationality?: string;
          residence?: string;
          purpose?: string;
        };

        const cacheKey = `published:${JSON.stringify(q)}`;
        const cached = getCachedPublicValue<{
          items: PublicInformationArticleProjection[];
          meta: { limit: number; nextCursor: string | null; hasMore: boolean };
        }>(cacheKey);
        if (cached) {
          if (applyPublicCacheHeaders(req, res, cached.etag, 30)) return;
          sendSuccess(res, 200, cached.value.items, cached.value.meta);
          return;
        }

        const filters: StoreFilter[] = [
          { field: 'status', op: '==', value: 'published' },
          { field: 'approvalStatus', op: '==', value: 'approved' },
        ];
        if (q.category) {
          filters.push({ field: 'category', op: '==', value: q.category });
        }

        const page = await store.query('informationArticles', {
          filters,
          orderBy: [{ field: q.sortBy === 'publishedAt' ? 'publishedAt' : q.sortBy === 'lastVerifiedDate' ? 'lastVerifiedDate' : 'updatedAt', direction: q.sortOrder }],
          limit: Math.min(q.limit, 50),
          cursor: q.cursor,
        });

        const sourceMap = await loadSourceMapForArticles(page.items);
        const resolved = await Promise.all(
          page.items.map((a) => resolveActivePublishedProjection(store, a, sourceMap))
        );
        let items = resolved.filter(
          (item): item is PublicInformationArticleProjection => item !== null
        );

        if (q.featured === 'true') {
          items = items.filter((a) => a.sourceVerificationStatus === 'verified' && !a.sourceWarning);
        }

        if (q.nationality) {
          const nat = q.nationality.toLowerCase();
          items = items.filter(
            (a) =>
              !a.nationalityApplicability?.length ||
              a.nationalityApplicability.some(
                (t) => t.toLowerCase() === nat || t.toLowerCase() === 'all'
              )
          );
        }
        if (q.residence) {
          const resCode = q.residence.toLowerCase();
          items = items.filter(
            (a) =>
              !a.residenceApplicability?.length ||
              a.residenceApplicability.some(
                (t) => t.toLowerCase() === resCode || t.toLowerCase() === 'all'
              )
          );
        }
        if (q.purpose) {
          const pur = q.purpose.toLowerCase();
          items = items.filter(
            (a) =>
              !a.travelPurposeApplicability?.length ||
              a.travelPurposeApplicability.some(
                (t) => t.toLowerCase().includes(pur) || t.toLowerCase() === 'all'
              )
          );
        }

        if (q.q) {
          const tokens = q.q.toLowerCase().split(/\s+/).filter(Boolean);
          items = items.filter((a) => {
            const catMeta = CMS_CATEGORIES_TAXONOMY.find((c) => c.slug === a.category);
            const haystack = [
              a.title,
              a.summary,
              stripTagsForSearch(a.content),
              a.officialSourceAuthority,
              a.officialSourceTitle ?? '',
              catMeta?.name ?? a.category,
              catMeta?.description ?? '',
              ...(a.nationalityApplicability ?? []),
              ...(a.travelPurposeApplicability ?? []),
            ]
              .join(' ')
              .toLowerCase();
            return tokens.every((tok) => haystack.includes(tok));
          });
        }

        const payload = {
          items,
          meta: {
            limit: Math.min(q.limit, 50),
            nextCursor: page.nextCursor,
            hasMore: page.hasMore,
          },
        };
        const etag = setCachedPublicValue(cacheKey, payload, 60_000);
        if (applyPublicCacheHeaders(req, res, etag, 30)) return;
        sendSuccess(res, 200, payload.items, payload.meta);
      } catch (err) {
        next(err);
      }
    }
  );

  // Clean slug lookup — 410 for archived articles, 404 for drafts/pending/rejected
  router.get('/published/slug/:slug', validateParams(articleSlugParamSchema), async (req, res, next) => {
    try {
      const slug = req.params.slug;
      const cacheKey = `published-slug:${slug}`;
      const cached = getCachedPublicValue<PublicInformationArticleProjection>(cacheKey);
      if (cached) {
        if (applyPublicCacheHeaders(req, res, cached.etag, 30)) return;
        sendSuccess(res, 200, cached.value);
        return;
      }

      const found = await store.query('informationArticles', {
        filters: [{ field: 'slug', op: '==', value: slug }],
        limit: 5,
      });
      const published = found.items.find(
        (a) => a.status === 'published' && a.approvalStatus === 'approved'
      );
      if (published) {
        const sourceMap = await loadSourceMapForArticles([published]);
        const projection = await resolveActivePublishedProjection(store, published, sourceMap);
        if (!projection) {
          throw new NotFoundError('Published article not found.');
        }
        const etag = setCachedPublicValue(cacheKey, projection, 60_000);
        if (applyPublicCacheHeaders(req, res, etag, 30)) return;
        sendSuccess(res, 200, projection);
        return;
      }

      const archived = found.items.find((a) => a.status === 'archived');
      if (archived) {
        res.setHeader('Cache-Control', 'public, max-age=60');
        res.status(410).json({
          ok: false,
          error: {
            code: 'NOT_FOUND',
            message:
              'This official reference article has been archived and is no longer part of the active guide.',
            archived: true,
          },
          requestId: String(res.locals.requestId ?? 'unknown'),
        });
        return;
      }

      throw new NotFoundError('Published article not found.');
    } catch (err) {
      next(err);
    }
  });

  router.get('/published/:id', validateParams(idParamSchema), async (req, res, next) => {
    try {
      const cacheKey = `published-id:${req.params.id}`;
      const cached = getCachedPublicValue<PublicInformationArticleProjection>(cacheKey);
      if (cached) {
        if (applyPublicCacheHeaders(req, res, cached.etag, 30)) return;
        sendSuccess(res, 200, cached.value);
        return;
      }

      const article = await store.get('informationArticles', req.params.id);
      if (!article) {
        throw new NotFoundError('Published article not found.');
      }
      if (article.status === 'archived') {
        res.setHeader('Cache-Control', 'public, max-age=60');
        res.status(410).json({
          ok: false,
          error: {
            code: 'NOT_FOUND',
            message:
              'This official reference article has been archived and is no longer part of the active guide.',
            archived: true,
          },
          requestId: String(res.locals.requestId ?? 'unknown'),
        });
        return;
      }
      if (article.status !== 'published' || article.approvalStatus !== 'approved') {
        throw new NotFoundError('Published article not found.');
      }
      const sourceMap = await loadSourceMapForArticles([article]);
      const projection = await resolveActivePublishedProjection(store, article, sourceMap);
      if (!projection) {
        throw new NotFoundError('Published article not found.');
      }
      const etag = setCachedPublicValue(cacheKey, projection, 60_000);
      if (applyPublicCacheHeaders(req, res, etag, 30)) return;
      sendSuccess(res, 200, projection);
    } catch (err) {
      next(err);
    }
  });

  // Public category list with published-only counts
  router.get('/categories', async (req, res, next) => {
    try {
      const cacheKey = 'public-categories';
      const cached = getCachedPublicValue<
        Array<(typeof CMS_CATEGORIES_TAXONOMY)[number] & { publishedCount: number }>
      >(cacheKey);
      if (cached) {
        if (applyPublicCacheHeaders(req, res, cached.etag, 60)) return;
        sendSuccess(res, 200, cached.value);
        return;
      }

      const page = await store.query('informationArticles', {
        filters: [
          { field: 'status', op: '==', value: 'published' },
          { field: 'approvalStatus', op: '==', value: 'approved' },
        ],
        limit: 200,
      });
      const counts = new Map<string, number>();
      for (const art of page.items) {
        counts.set(art.category, (counts.get(art.category) ?? 0) + 1);
      }
      const categories = CMS_CATEGORIES_TAXONOMY.map((cat) => ({
        ...cat,
        publishedCount: counts.get(cat.slug) ?? 0,
      }));
      const etag = setCachedPublicValue(cacheKey, categories, 60_000);
      if (applyPublicCacheHeaders(req, res, etag, 60)) return;
      sendSuccess(res, 200, categories);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/sources',
    validateQuery(cmsSourceListQuerySchema),
    async (req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          category?: OfficialSourceRecord['category'];
          authorityName?: string;
          q?: string;
        };
        const cacheKey = `public-sources:${JSON.stringify(q)}`;
        const cached = getCachedPublicValue<{
          items: PublicOfficialSourceProjection[];
          meta: { limit: number; nextCursor: string | null; hasMore: boolean };
        }>(cacheKey);
        if (cached) {
          if (applyPublicCacheHeaders(req, res, cached.etag, 30)) return;
          sendSuccess(res, 200, cached.value.items, cached.value.meta);
          return;
        }

        const filters: StoreFilter[] = [
          { field: 'verificationStatus', op: '==', value: 'verified' },
        ];
        if (q.category) {
          filters.push({ field: 'category', op: '==', value: q.category });
        }
        if (q.authorityName) {
          filters.push({ field: 'authorityName', op: '==', value: q.authorityName });
        }

        const page = await store.query('officialSources', {
          filters,
          orderBy: [{ field: 'updatedAt', direction: q.sortOrder }],
          limit: Math.min(q.limit, 50),
          cursor: q.cursor,
        });

        let items = page.items.map(toPublicSourceProjection);
        if (q.q) {
          const term = q.q.toLowerCase();
          items = items.filter(
            (s) =>
              s.resourceTitle.toLowerCase().includes(term) ||
              s.authorityName.toLowerCase().includes(term) ||
              s.sourceDomain.toLowerCase().includes(term)
          );
        }

        const payload = {
          items,
          meta: {
            limit: Math.min(q.limit, 50),
            nextCursor: page.nextCursor,
            hasMore: page.hasMore,
          },
        };
        const etag = setCachedPublicValue(cacheKey, payload, 60_000);
        if (applyPublicCacheHeaders(req, res, etag, 30)) return;
        sendSuccess(res, 200, payload.items, payload.meta);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/sources/:id', validateParams(idParamSchema), async (req, res, next) => {
    try {
      const source = await store.get('officialSources', req.params.id);
      if (!source || source.verificationStatus !== 'verified') {
        throw new NotFoundError('Verified official source not found.');
      }
      const projection = toPublicSourceProjection(source);
      const etag = setCachedPublicValue(`public-source:${source.id}`, projection, 60_000);
      if (applyPublicCacheHeaders(req, res, etag, 30)) return;
      sendSuccess(res, 200, projection);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

export interface InfoCmsRouterDeps {
  urlHealthChecker?: (url: string) => Promise<UrlHealthCheckResult>;
  schedulerSecret?: string;
  nowProvider?: () => Date;
  notificationSender?: (note: NotificationRecord) => Promise<void>;
}

export function createInfoCmsRouter(
  store: DataStore,
  audit: AuditService,
  deps: InfoCmsRouterDeps = {}
): Router {
  const router = Router();
  const runUrlHealthCheck = deps.urlHealthChecker ?? ((url: string) => checkOfficialSourceUrl(url));
  router.use(
    createInfoCmsMaintenanceRouter(store, audit, {
      runUrlHealthCheck,
      schedulerSecret: deps.schedulerSecret,
      nowProvider: deps.nowProvider,
      notificationSender: deps.notificationSender,
    })
  );

  const hashIdempotencyKey = (prefix: string, rawKey: string): string => {
    const digest = crypto.createHash('sha256').update(rawKey).digest('hex').slice(0, 32);
    return `${prefix}_${digest}`;
  };

  const recordCmsAudit = async (input: {
    actorUid: string;
    actorRole: UserRole;
    action: string;
    resourceType: InformationAuditLogRecord['resourceType'];
    resourceId: string;
    resourceLabel?: string;
    entityVersion?: number | null;
    outcome: 'success' | 'denied' | 'failure';
    summary?: string;
    reason?: string;
    previousValues?: Record<string, unknown>;
    newValues?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    requestId: string;
    dedupKey?: string;
  }) => {
    const nowIso = new Date().toISOString();
    if (input.dedupKey && store.kind !== 'unconfigured') {
      const dedupDocId = hashIdempotencyKey('cmsaud_dedup', `${input.action}:${input.dedupKey}`);
      const existingMarker = await store.get('idempotencyKeys', dedupDocId);
      if (existingMarker) {
        return;
      }
      await store.set('idempotencyKeys', dedupDocId, {
        key: dedupDocId,
        actorUid: input.actorUid,
        scope: `audit:${input.action}`,
        statusCode: 200,
        responseBody: { resourceId: input.resourceId },
        createdAt: nowIso,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      });
    }

    const safePrevious = redactAuditMap(input.previousValues);
    const safeNew = redactAuditMap(input.newValues);
    const safeMeta = redactAuditMap(input.metadata);
    const safeReason =
      typeof input.reason === 'string'
        ? redactAuditMap({ reason: input.reason })?.reason
        : undefined;
    const safeSummary =
      typeof input.summary === 'string'
        ? redactAuditMap({ summary: input.summary })?.summary
        : undefined;

    const entry: InformationAuditLogRecord = {
      id: newId('cmsaud'),
      actorUid: input.actorUid,
      actorRole: input.actorRole,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      resourceLabel: input.resourceLabel,
      entityVersion: input.entityVersion ?? null,
      outcome: input.outcome,
      summary: safeSummary ? String(safeSummary) : undefined,
      reason: safeReason ? String(safeReason) : undefined,
      previousValues: safePrevious,
      newValues: safeNew,
      metadata: safeMeta,
      requestId: input.requestId,
      dedupKey: input.dedupKey,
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
  };

  const articleToComparableSnapshot = (article: InformationArticleRecord): VersionComparableSnapshot => ({
    versionNumber: article.version,
    title: article.title,
    slug: article.slug,
    summary: article.summary,
    category: article.category,
    language: article.language ?? 'en',
    content: article.content,
    travellerGroup: article.travellerGroup,
    nationalityApplicability: article.nationalityApplicability,
    residenceApplicability: article.residenceApplicability,
    travelPurposeApplicability: article.travelPurposeApplicability,
    officialSourceAuthority: article.officialSourceAuthority,
    officialSourceTitle: article.officialSourceTitle,
    officialSourceUrl: article.officialSourceUrl,
    additionalReferenceUrls: article.additionalReferenceUrls,
    linkedSourceIds: article.linkedSourceIds,
    sourceVerificationStatus: article.sourceVerificationStatus,
    lastVerifiedDate: article.lastVerifiedDate,
    nextReviewDate: article.nextReviewDate,
    reviewFrequency: article.reviewFrequency,
    disclaimer: article.disclaimer,
  });

  const versionToComparableSnapshot = (ver: InformationVersionRecord): VersionComparableSnapshot => ({
    versionNumber: ver.versionNumber,
    title: ver.title,
    slug: ver.slug,
    summary: ver.summary,
    category: ver.category,
    language: ver.language,
    content: ver.updatedContent,
    travellerGroup: ver.travellerGroup,
    nationalityApplicability: ver.nationalityApplicability,
    residenceApplicability: ver.residenceApplicability,
    travelPurposeApplicability: ver.travelPurposeApplicability,
    officialSourceAuthority: ver.officialSourceAuthority,
    officialSourceTitle: ver.officialSourceTitle,
    officialSourceUrl: ver.officialSourceUrl,
    additionalReferenceUrls: ver.additionalReferenceUrls,
    linkedSourceIds: ver.linkedSourceIds,
    sourceVerificationStatus: ver.sourceVerificationStatus,
    lastVerifiedDate: ver.lastVerifiedDate,
    nextReviewDate: ver.nextReviewDate,
    reviewFrequency: ver.reviewFrequency,
    disclaimer: ver.disclaimer,
  });

  const recordVersionSnapshot = async (
    input: {
      article?: InformationArticleRecord;
      articleId: string;
      versionNumber: number;
      title?: string;
      summary?: string;
      previousContent?: string;
      updatedContent: string;
      changedFields: string[];
      updatedByUid: string;
      reviewerUid?: string | null;
      approvalStatus: InformationArticleRecord['approvalStatus'];
      articleStatus?: InformationArticleRecord['status'];
      contentHash?: string;
      changeExplanation: string;
      restoredFromVersionId?: string | null;
      restoredFromVersionNumber?: number | null;
    },
    targetStore: DataStore = store
  ) => {
    const a = input.article;
    const snapshot: InformationVersionRecord = {
      id: newId('cmsver'),
      articleId: input.articleId,
      versionNumber: input.versionNumber,
      title: input.title ?? a?.title,
      slug: a?.slug,
      summary: input.summary ?? a?.summary,
      category: a?.category,
      language: a?.language ?? 'en',
      travellerGroup: a?.travellerGroup,
      nationalityApplicability: a?.nationalityApplicability ? [...a.nationalityApplicability] : undefined,
      residenceApplicability: a?.residenceApplicability ? [...a.residenceApplicability] : undefined,
      travelPurposeApplicability: a?.travelPurposeApplicability ? [...a.travelPurposeApplicability] : undefined,
      officialSourceAuthority: a?.officialSourceAuthority,
      officialSourceTitle: a?.officialSourceTitle,
      officialSourceUrl: a?.officialSourceUrl,
      additionalReferenceUrls: a?.additionalReferenceUrls ? [...a.additionalReferenceUrls] : undefined,
      sourceId: a?.sourceId ?? null,
      linkedSourceIds: a?.linkedSourceIds ? [...a.linkedSourceIds] : undefined,
      sourceVerificationStatus: a?.sourceVerificationStatus,
      sourcePublicationDate: a?.sourcePublicationDate,
      lastVerifiedDate: a?.lastVerifiedDate,
      nextReviewDate: a?.nextReviewDate,
      reviewFrequency: a?.reviewFrequency,
      disclaimer: a?.disclaimer,
      authorId: a?.authorId,
      editorId: input.updatedByUid,
      previousContent: input.previousContent,
      updatedContent: input.updatedContent,
      changedFields: input.changedFields,
      updatedByUid: input.updatedByUid,
      reviewerUid: input.reviewerUid ?? null,
      approvalStatus: input.approvalStatus,
      articleStatus: input.articleStatus,
      contentHash: input.contentHash,
      changeExplanation: input.changeExplanation,
      restoredFromVersionId: input.restoredFromVersionId ?? a?.restoredFromVersionId ?? null,
      restoredFromVersionNumber:
        input.restoredFromVersionNumber ?? a?.restoredFromVersionNumber ?? null,
      approvedAt: a?.approvedAt ?? null,
      approvedByUid: a?.approvedByUid ?? null,
      publishedAt: a?.publishedAt ?? null,
      publishedByUid: a?.publishedByUid ?? null,
      createdAt: new Date().toISOString(),
    };
    await targetStore.set('informationVersions', snapshot.id, snapshot);
    return snapshot;
  };

  const recordReviewDecision = async (input: {
    articleId: string;
    articleVersion: number;
    authorId: string;
    reviewerId: string;
    decision: CmsReviewDecision;
    comments: string;
    internalComments?: string;
    requestedChanges?: string;
    rejectionReason?: string;
    previousStatus?: InformationArticleRecord['status'];
    newStatus?: InformationArticleRecord['status'];
    previousReviewerId?: string | null;
    newReviewerId?: string | null;
    checklist?: CmsReviewChecklist;
    sourcesVerified: boolean;
    lastVerifiedDateConfirmed?: string;
  }) => {
    const entry: InformationReviewRecord = {
      id: newId('cmsrev'),
      articleId: input.articleId,
      articleVersion: input.articleVersion,
      authorId: input.authorId,
      reviewerId: input.reviewerId,
      decision: input.decision,
      comments: input.comments,
      internalComments: input.internalComments || undefined,
      requestedChanges: input.requestedChanges || undefined,
      rejectionReason: input.rejectionReason || undefined,
      previousStatus: input.previousStatus,
      newStatus: input.newStatus,
      previousReviewerId: input.previousReviewerId,
      newReviewerId: input.newReviewerId,
      checklist: input.checklist,
      sourcesVerified: input.sourcesVerified,
      lastVerifiedDateConfirmed: input.lastVerifiedDateConfirmed,
      createdAt: new Date().toISOString(),
    };
    await store.set('informationReviews', entry.id, entry);
    return entry;
  };

  const notifyUsers = async (
    recipientUids: Array<string | null | undefined>,
    title: string,
    body: string
  ) => {
    if (store.kind === 'unconfigured') return;
    const unique = Array.from(
      new Set(recipientUids.filter((id): id is string => typeof id === 'string' && id.length > 0))
    );
    const now = new Date().toISOString();
    await Promise.all(
      unique.map(async (recipientUid) => {
        const note: NotificationRecord = {
          id: newId('notif'),
          recipientUid,
          title: title.slice(0, 120),
          body: body.slice(0, 500),
          category: 'system',
          read: false,
          createdAt: now,
        };
        await store.set('notifications', note.id, note);
      })
    );
  };

  const notifyRoles = async (
    roles: UserRole[],
    title: string,
    body: string,
    excludeUid?: string
  ) => {
    if (store.kind === 'unconfigured') return;
    const page = await store.query('users', {
      filters: [
        { field: 'role', op: 'in', value: roles },
        { field: 'status', op: '==', value: 'active' },
      ],
      limit: 25,
    });
    const uids = page.items.map((u) => u.uid).filter((uid) => uid !== excludeUid);
    await notifyUsers(uids, title, body);
  };

  // Server-verified CMS role & capability matrix
  router.get('/permissions', requirePermission('info_cms:view'), (_req, res) => {
    const auth = getAuth(res);
    sendSuccess(res, 200, {
      uid: auth.uid,
      role: auth.role,
      emailVerified: auth.emailVerified,
      mfaVerified: auth.mfaVerified,
      capabilities: getCmsCapabilities(auth.role),
    });
  });

  // Real counts via aggregation queries (zero fabricated numbers, zero unbounded scans)
  router.get('/overview', requirePermission('info_cms:view'), async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const todayIso = new Date().toISOString().slice(0, 10);
      const caps = getCmsCapabilities(auth.role);

      const [
        publishedArticles,
        draftArticles,
        submittedCount,
        underReviewCount,
        rejectedSubmissions,
        requiringVerification,
        overdueReviews,
        brokenOfficialLinks,
        recentArticlesPage,
      ] = await Promise.all([
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'published' }]),
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'draft' }]),
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'submitted' }]),
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'under_review' }]),
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'rejected' }]),
        store.count('informationArticles', [{ field: 'requiresVerification', op: '==', value: true }]),
        store.count('informationArticles', [{ field: 'nextReviewDate', op: '<', value: todayIso }]),
        store.count('officialSources', [
          { field: 'verificationStatus', op: 'in', value: ['broken', 'inaccessible'] },
        ]),
        store.query('informationArticles', {
          orderBy: [{ field: 'updatedAt', direction: 'desc' }],
          limit: 8,
          filters:
            auth.role === 'content_editor'
              ? [{ field: 'authorId', op: '==', value: auth.uid }]
              : undefined,
        }),
      ]);

      // Only roles with info_cms:audit_read receive CMS audit activity entries
      const recentActivityPage = caps.canViewAuditLogs
        ? await store.query('informationAuditLogs', {
            orderBy: [{ field: 'createdAt', direction: 'desc' }],
            limit: 10,
          })
        : { items: [] as InformationAuditLogRecord[] };

      const payload: CmsOverviewResponse = {
        counts: {
          publishedArticles,
          draftArticles,
          pendingReviews: submittedCount + underReviewCount,
          rejectedSubmissions,
          requiringVerification,
          overdueReviews,
          brokenOfficialLinks,
        },
        recentArticles: recentArticlesPage.items.map((a) => ({
          id: a.id,
          title: a.title,
          category: a.category,
          status: a.status,
          approvalStatus: a.approvalStatus,
          authorId: a.authorId,
          reviewerId: a.reviewerId ?? null,
          lastVerifiedDate: a.lastVerifiedDate,
          nextReviewDate: a.nextReviewDate,
          updatedAt: a.updatedAt,
        })),
        recentActivity: recentActivityPage.items,
        dataSource: 'backend_api',
        rulesStatus: 'ready',
        generatedAt: new Date().toISOString(),
      };

      sendSuccess(res, 200, payload);
    } catch (err) {
      next(err);
    }
  });

  // =========================================================================
  // Phase 3.2 — Article Management & Editorial Lifecycle Endpoints
  // =========================================================================

  // Bounded paginated article list with filtering, search & sorting
  router.get(
    '/articles',
    requirePermission('info_cms:view'),
    validateQuery(cmsArticleListQuerySchema),
    async (_req, res, next) => {
      try {
        const auth = getAuth(res);
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          sortBy: 'updatedAt' | 'title' | 'lastVerifiedDate' | 'createdAt';
          q?: string;
          category?: InformationArticleRecord['category'];
          status?: InformationArticleRecord['status'];
          authorId?: string;
          dateFrom?: string;
          dateTo?: string;
        };

        const filters: StoreFilter[] = [];
        if (q.category) {
          filters.push({ field: 'category', op: '==', value: q.category });
        }
        if (q.status) {
          filters.push({ field: 'status', op: '==', value: q.status });
        }
        if (auth.role === 'content_editor') {
          // Content editors list their own articles unless querying strictly published items
          if (q.status === 'published') {
            filters.push({ field: 'approvalStatus', op: '==', value: 'approved' });
          } else {
            filters.push({ field: 'authorId', op: '==', value: auth.uid });
          }
        } else if (q.authorId) {
          filters.push({ field: 'authorId', op: '==', value: q.authorId });
        }

        const page = await store.query('informationArticles', {
          filters,
          orderBy: [{ field: q.sortBy, direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });

        let items = page.items.filter((a) => canEditorViewArticle(auth.role, auth.uid, a));

        if (q.dateFrom) {
          items = items.filter((a) => a.updatedAt.slice(0, 10) >= q.dateFrom!);
        }
        if (q.dateTo) {
          items = items.filter((a) => a.updatedAt.slice(0, 10) <= q.dateTo!);
        }
        if (q.q) {
          const term = q.q.toLowerCase();
          items = items.filter(
            (a) =>
              a.title.toLowerCase().includes(term) ||
              a.slug.toLowerCase().includes(term) ||
              a.summary.toLowerCase().includes(term) ||
              a.officialSourceAuthority.toLowerCase().includes(term)
          );
        }

        sendSuccess(
          res,
          200,
          items.map((a) => sanitizeArticleForRole(auth.role, auth.uid, a)),
          {
            limit: q.limit,
            nextCursor: page.nextCursor,
            hasMore: page.hasMore,
          }
        );
      } catch (err) {
        next(err);
      }
    }
  );

  // Single article fetch (enforces editor isolation on non-published drafts)
  router.get(
    '/articles/:id',
    requirePermission('info_cms:view'),
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const article = await store.get('informationArticles', req.params.id);
        if (!article) throw new NotFoundError('Article not found.');
        if (!canEditorViewArticle(auth.role, auth.uid, article)) {
          throw new ForbiddenError('You can only view your own unpublished drafts.');
        }
        sendSuccess(res, 200, sanitizeArticleForRole(auth.role, auth.uid, article));
      } catch (err) {
        next(err);
      }
    }
  );

  // Authenticated public-facing preview projection (never exposes drafts publicly or leaks internal notes)
  router.get(
    '/articles/:id/preview',
    requirePermission('info_cms:view'),
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const article = await store.get('informationArticles', req.params.id);
        if (!article) throw new NotFoundError('Article not found.');
        if (!canEditorViewArticle(auth.role, auth.uid, article)) {
          throw new ForbiddenError('You do not have permission to preview this draft.');
        }
        sendSuccess(res, 200, toPublicArticleProjection(article));
      } catch (err) {
        next(err);
      }
    }
  );

  // Bounded version history for an article
  router.get(
    '/articles/:id/versions',
    requirePermission('info_cms:view'),
    validateParams(idParamSchema),
    validateQuery(paginationQuerySchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
        };
        const article = await store.get('informationArticles', req.params.id);
        if (!article) throw new NotFoundError('Article not found.');
        if (!canEditorViewArticle(auth.role, auth.uid, article)) {
          throw new ForbiddenError('You do not have permission to view this version history.');
        }
        const page = await store.query('informationVersions', {
          filters: [{ field: 'articleId', op: '==', value: article.id }],
          orderBy: [{ field: 'versionNumber', direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });
        sendSuccess(res, 200, page.items, {
          limit: q.limit,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Full Phase 3.5 article history bundle (versions + linked reviews + audit events)
  router.get(
    '/articles/:id/history',
    requirePermission('info_cms:view'),
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const caps = getCmsCapabilities(auth.role);
        const article = await store.get('informationArticles', req.params.id);
        if (!article) throw new NotFoundError('Article not found.');
        if (!canEditorViewArticle(auth.role, auth.uid, article)) {
          throw new ForbiddenError('You do not have permission to view this article history.');
        }

        const [versionsPage, reviewsPage, auditPage] = await Promise.all([
          store.query('informationVersions', {
            filters: [{ field: 'articleId', op: '==', value: article.id }],
            orderBy: [{ field: 'versionNumber', direction: 'desc' }],
            limit: 50,
          }),
          store.query('informationReviews', {
            filters: [{ field: 'articleId', op: '==', value: article.id }],
            orderBy: [{ field: 'createdAt', direction: 'desc' }],
            limit: 50,
          }),
          caps.canViewAuditLogs
            ? store.query('informationAuditLogs', {
                filters: [{ field: 'resourceId', op: '==', value: article.id }],
                orderBy: [{ field: 'createdAt', direction: 'desc' }],
                limit: 50,
              })
            : Promise.resolve({ items: [] as InformationAuditLogRecord[] }),
        ]);

        sendSuccess(res, 200, {
          article: sanitizeArticleForRole(auth.role, auth.uid, article),
          versions: versionsPage.items,
          reviews: reviewsPage.items.map((r) => sanitizeReviewForRole(auth.role, r)),
          auditEvents: auditPage.items,
          canViewAuditLogs: caps.canViewAuditLogs,
          canRestoreVersions: caps.canEditAny,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Compare ANY two article versions (or historical vs current live article)
  // NOTE: Registered BEFORE /articles/:id/versions/:versionId so "compare" is never treated as a versionId.
  router.get(
    '/articles/:id/versions/compare',
    requirePermission('info_cms:view'),
    validateParams(idParamSchema),
    validateQuery(cmsVersionCompareQuerySchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const q = res.locals.validatedQuery as { from: string; to: string };
        const article = await store.get('informationArticles', req.params.id);
        if (!article) throw new NotFoundError('Article not found.');
        if (!canEditorViewArticle(auth.role, auth.uid, article)) {
          throw new ForbiddenError('You do not have permission to compare versions of this article.');
        }

        const fromVersion = await store.get('informationVersions', q.from);
        if (!fromVersion || fromVersion.articleId !== article.id) {
          throw new NotFoundError('Source version snapshot not found for this article.');
        }

        let toVersion: InformationVersionRecord | null = null;
        let toSnap: VersionComparableSnapshot;
        if (q.to === 'current') {
          toSnap = articleToComparableSnapshot(article);
        } else {
          toVersion = await store.get('informationVersions', q.to);
          if (!toVersion || toVersion.articleId !== article.id) {
            throw new NotFoundError('Target version snapshot not found for this article.');
          }
          toSnap = versionToComparableSnapshot(toVersion);
        }

        const diff = compareArticleSnapshots(versionToComparableSnapshot(fromVersion), toSnap);

        sendSuccess(res, 200, {
          articleId: article.id,
          fromVersion,
          toVersion: toVersion ?? {
            id: 'current',
            articleId: article.id,
            versionNumber: article.version,
            title: article.title,
            slug: article.slug,
            summary: article.summary,
            category: article.category,
            language: article.language ?? 'en',
            updatedContent: article.content,
            changedFields: [],
            updatedByUid: article.lastModifiedByUid ?? article.authorId,
            approvalStatus: article.approvalStatus,
            articleStatus: article.status,
            changeExplanation: article.changeExplanation ?? 'Current live state',
            createdAt: article.updatedAt,
          },
          isComparingWithCurrent: q.to === 'current',
          diff,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Single immutable version snapshot detail
  router.get(
    '/articles/:id/versions/:versionId',
    requirePermission('info_cms:view'),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const article = await store.get('informationArticles', req.params.id);
        if (!article) throw new NotFoundError('Article not found.');
        if (!canEditorViewArticle(auth.role, auth.uid, article)) {
          throw new ForbiddenError('You do not have permission to view this version.');
        }
        const version = await store.get('informationVersions', req.params.versionId);
        if (!version || version.articleId !== article.id) {
          throw new NotFoundError('Version snapshot not found for this article.');
        }
        sendSuccess(res, 200, version);
      } catch (err) {
        next(err);
      }
    }
  );

  // Controlled restore: NEVER silently replaces published content, NEVER auto-approves or auto-publishes
  router.post(
    '/articles/:id/versions/:versionId/restore',
    requirePermission('info_cms:edit_any'),
    requireVerifiedEmail(),
    validateBody(cmsVersionRestoreSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          expectedLockVersion: number;
          changeExplanation: string;
          idempotencyKey?: string;
        };

        const idemDocId = body.idempotencyKey
          ? hashIdempotencyKey('cms_restore', `${req.params.id}:${req.params.versionId}:${body.idempotencyKey}`)
          : null;

        if (idemDocId && store.kind !== 'unconfigured') {
          const prior = await store.get('idempotencyKeys', idemDocId);
          const priorResourceId =
            prior?.responseBody &&
            typeof prior.responseBody === 'object' &&
            'resourceId' in prior.responseBody &&
            typeof (prior.responseBody as { resourceId?: unknown }).resourceId === 'string'
              ? (prior.responseBody as { resourceId: string }).resourceId
              : null;
          if (priorResourceId) {
            const priorArticle = await store.get('informationArticles', priorResourceId);
            if (priorArticle) {
              sendSuccess(res, 200, {
                mode: priorArticle.id === req.params.id ? 'new_draft_version' : 'draft_copy',
                article: priorArticle,
                idempotentReplay: true,
              });
              return;
            }
          }
        }

        const targetVersion = await store.get('informationVersions', req.params.versionId);
        if (!targetVersion || targetVersion.articleId !== req.params.id) {
          throw new NotFoundError('Target version snapshot not found for this article.');
        }

        const txResult = await store.runTransaction(async (tx) => {
          const existing = await tx.get('informationArticles', req.params.id);
          if (!existing) throw new NotFoundError('Article not found.');

          const currentLock = existing.lockVersion ?? existing.version ?? 1;
          if (body.expectedLockVersion !== currentLock) {
            throw new ConflictError(
              'This article was updated by another session. Reload before restoring a historical version.'
            );
          }

          const now = new Date().toISOString();
          const safeContent = sanitizeRichTextHtml(targetVersion.updatedContent ?? existing.content);

          if (existing.status === 'published') {
            // Preserve live published article untouched — create a brand new draft copy awaiting independent review
            const suffix = `${Date.now().toString(36).slice(-4)}${Math.random().toString(36).slice(2, 4)}`;
            const baseSlug = (targetVersion.slug ?? existing.slug).slice(0, 90);
            const draftCopy: InformationArticleRecord = {
              id: newId('art'),
              title: targetVersion.title ?? existing.title,
              slug: `${baseSlug}-restored-v${targetVersion.versionNumber}-${suffix}`,
              summary: targetVersion.summary ?? existing.summary,
              content: safeContent,
              category: targetVersion.category ?? existing.category,
              featuredImageUrl: existing.featuredImageUrl ?? null,
              language: targetVersion.language ?? existing.language ?? 'en',
              travellerGroup: targetVersion.travellerGroup ?? existing.travellerGroup,
              nationalityApplicability:
                targetVersion.nationalityApplicability ?? existing.nationalityApplicability,
              residenceApplicability:
                targetVersion.residenceApplicability ?? existing.residenceApplicability,
              travelPurposeApplicability:
                targetVersion.travelPurposeApplicability ?? existing.travelPurposeApplicability,
              officialSourceAuthority:
                targetVersion.officialSourceAuthority ?? existing.officialSourceAuthority,
              officialSourceTitle:
                targetVersion.officialSourceTitle ?? existing.officialSourceTitle,
              officialSourceUrl:
                targetVersion.officialSourceUrl ?? existing.officialSourceUrl,
              additionalReferenceUrls:
                targetVersion.additionalReferenceUrls ?? existing.additionalReferenceUrls,
              sourceId: targetVersion.sourceId ?? existing.sourceId ?? null,
              linkedSourceIds: targetVersion.linkedSourceIds ?? existing.linkedSourceIds,
              sourceVerificationStatus: 'unverified',
              sourcePublicationDate:
                targetVersion.sourcePublicationDate ?? existing.sourcePublicationDate,
              lastVerifiedDate: targetVersion.lastVerifiedDate ?? existing.lastVerifiedDate,
              nextReviewDate: targetVersion.nextReviewDate ?? existing.nextReviewDate,
              reviewFrequency: targetVersion.reviewFrequency ?? existing.reviewFrequency,
              authorId: existing.authorId,
              lastModifiedByUid: auth.uid,
              reviewerId: null,
              status: 'draft',
              approvalStatus: 'pending',
              approvedByUid: null,
              approvedAt: null,
              approvedVersion: null,
              approvedContentHash: null,
              approvalChecklist: null,
              rejectedByUid: null,
              rejectedAt: null,
              rejectionReason: null,
              requestedChanges: null,
              publishedAt: null,
              publishedByUid: null,
              changeExplanation: body.changeExplanation.trim(),
              version: 1,
              lockVersion: 1,
              disclaimer: targetVersion.disclaimer ?? existing.disclaimer,
              requiresVerification: true,
              submittedAt: null,
              restoredFromArticleId: existing.id,
              restoredFromVersionId: targetVersion.id,
              restoredFromVersionNumber: targetVersion.versionNumber,
              createdAt: now,
              updatedAt: now,
            };

            await tx.set('informationArticles', draftCopy.id, draftCopy);

            const versionSnapshot = await recordVersionSnapshot(
              {
                article: draftCopy,
                articleId: draftCopy.id,
                versionNumber: 1,
                previousContent: existing.content,
                updatedContent: draftCopy.content,
                changedFields: ['restored_from_published'],
                updatedByUid: auth.uid,
                approvalStatus: 'pending',
                articleStatus: 'draft',
                contentHash: computeArticleContentHash(draftCopy),
                changeExplanation: `Restored from published "${existing.title}" v${targetVersion.versionNumber}: ${body.changeExplanation.trim()}`,
                restoredFromVersionId: targetVersion.id,
                restoredFromVersionNumber: targetVersion.versionNumber,
              },
              tx
            );

            if (idemDocId) {
              await tx.set('idempotencyKeys', idemDocId, {
                key: idemDocId,
                actorUid: auth.uid,
                scope: 'cms.article_version_restored',
                statusCode: 200,
                responseBody: { resourceId: draftCopy.id },
                createdAt: now,
                expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
              });
            }

            return {
              mode: 'draft_copy' as const,
              existing,
              restoredArticle: draftCopy,
              versionSnapshot,
            };
          }

          // Non-published article: create next sequential version as draft/pending awaiting re-review
          const restoredArticle: InformationArticleRecord = {
            ...existing,
            title: targetVersion.title ?? existing.title,
            summary: targetVersion.summary ?? existing.summary,
            content: safeContent,
            category: targetVersion.category ?? existing.category,
            language: targetVersion.language ?? existing.language ?? 'en',
            travellerGroup: targetVersion.travellerGroup ?? existing.travellerGroup,
            nationalityApplicability:
              targetVersion.nationalityApplicability ?? existing.nationalityApplicability,
            residenceApplicability:
              targetVersion.residenceApplicability ?? existing.residenceApplicability,
            travelPurposeApplicability:
              targetVersion.travelPurposeApplicability ?? existing.travelPurposeApplicability,
            officialSourceAuthority:
              targetVersion.officialSourceAuthority ?? existing.officialSourceAuthority,
            officialSourceTitle:
              targetVersion.officialSourceTitle ?? existing.officialSourceTitle,
            officialSourceUrl:
              targetVersion.officialSourceUrl ?? existing.officialSourceUrl,
            additionalReferenceUrls:
              targetVersion.additionalReferenceUrls ?? existing.additionalReferenceUrls,
            sourceId: targetVersion.sourceId ?? existing.sourceId ?? null,
            linkedSourceIds: targetVersion.linkedSourceIds ?? existing.linkedSourceIds,
            sourceVerificationStatus:
              targetVersion.officialSourceUrl &&
              targetVersion.officialSourceUrl !== existing.officialSourceUrl
                ? 'unverified'
                : existing.sourceVerificationStatus ?? 'unverified',
            sourcePublicationDate:
              targetVersion.sourcePublicationDate ?? existing.sourcePublicationDate,
            lastVerifiedDate: targetVersion.lastVerifiedDate ?? existing.lastVerifiedDate,
            nextReviewDate: targetVersion.nextReviewDate ?? existing.nextReviewDate,
            reviewFrequency: targetVersion.reviewFrequency ?? existing.reviewFrequency,
            disclaimer: targetVersion.disclaimer ?? existing.disclaimer,
            status: 'draft',
            approvalStatus: 'pending',
            approvedByUid: null,
            approvedAt: null,
            approvedVersion: null,
            approvedContentHash: null,
            approvalChecklist: null,
            requiresVerification: true,
            lastModifiedByUid: auth.uid,
            changeExplanation: body.changeExplanation.trim(),
            version: existing.version + 1,
            lockVersion: currentLock + 1,
            restoredFromArticleId: existing.id,
            restoredFromVersionId: targetVersion.id,
            restoredFromVersionNumber: targetVersion.versionNumber,
            updatedAt: now,
          };

          await tx.set('informationArticles', restoredArticle.id, restoredArticle);

          const versionSnapshot = await recordVersionSnapshot(
            {
              article: restoredArticle,
              articleId: restoredArticle.id,
              versionNumber: restoredArticle.version,
              previousContent: existing.content,
              updatedContent: restoredArticle.content,
              changedFields: ['restored_version'],
              updatedByUid: auth.uid,
              reviewerUid: restoredArticle.reviewerId ?? null,
              approvalStatus: 'pending',
              articleStatus: 'draft',
              contentHash: computeArticleContentHash(restoredArticle),
              changeExplanation: `Restored v${targetVersion.versionNumber} as draft v${restoredArticle.version}: ${body.changeExplanation.trim()}`,
              restoredFromVersionId: targetVersion.id,
              restoredFromVersionNumber: targetVersion.versionNumber,
            },
            tx
          );

          if (idemDocId) {
            await tx.set('idempotencyKeys', idemDocId, {
              key: idemDocId,
              actorUid: auth.uid,
              scope: 'cms.article_version_restored',
              statusCode: 200,
              responseBody: { resourceId: restoredArticle.id },
              createdAt: now,
              expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            });
          }

          return {
            mode: 'new_draft_version' as const,
            existing,
            restoredArticle,
            versionSnapshot,
          };
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.article_version_restored',
          resourceType: 'article',
          resourceId: txResult.existing.id,
          resourceLabel: txResult.existing.title,
          entityVersion: txResult.restoredArticle.version,
          outcome: 'success',
          summary:
            txResult.mode === 'draft_copy'
              ? `Created draft copy "${txResult.restoredArticle.title}" from published v${targetVersion.versionNumber} (live article untouched)`
              : `Restored "${txResult.existing.title}" from v${targetVersion.versionNumber} as draft v${txResult.restoredArticle.version}`,
          reason: body.changeExplanation.trim(),
          previousValues: {
            status: txResult.existing.status,
            version: txResult.existing.version,
          },
          newValues: {
            status: txResult.restoredArticle.status,
            version: txResult.restoredArticle.version,
            restoredFromVersionId: targetVersion.id,
            restoredFromVersionNumber: targetVersion.versionNumber,
            resultingArticleId: txResult.restoredArticle.id,
          },
          metadata: { mode: txResult.mode },
          requestId,
          dedupKey: body.idempotencyKey ? `restore:${body.idempotencyKey}` : undefined,
        });

        await notifyRoles(
          ['content_reviewer', 'admin', 'super_admin'],
          'Article version restored to draft',
          `"${txResult.existing.title}" was restored from v${targetVersion.versionNumber} as a draft awaiting review.`,
          auth.uid
        );

        sendSuccess(res, 200, {
          mode: txResult.mode,
          article: txResult.restoredArticle,
          sourcePublishedArticle:
            txResult.mode === 'draft_copy' ? txResult.existing : undefined,
          version: txResult.versionSnapshot,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Version snapshots are strictly immutable
  router.put('/articles/:id/versions/:versionId', (_req, _res, next) => {
    next(new ForbiddenError('Article version snapshots are immutable and cannot be modified.'));
  });
  router.patch('/articles/:id/versions/:versionId', (_req, _res, next) => {
    next(new ForbiddenError('Article version snapshots are immutable and cannot be modified.'));
  });
  router.delete('/articles/:id/versions/:versionId', (_req, _res, next) => {
    next(new ForbiddenError('Article version snapshots are immutable and cannot be deleted.'));
  });

  // Create article — ALWAYS creates as draft with approvalStatus='pending' and unverified source
  router.post(
    '/articles',
    requirePermission('info_cms:create_draft'),
    requireVerifiedEmail(),
    validateBody(cmsArticleCreateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          title: string;
          slug: string;
          summary: string;
          content: string;
          category: InformationArticleRecord['category'];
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
          sourceId?: string | null;
          linkedSourceIds?: string[];
          sourcePublicationDate?: string;
          lastVerifiedDate?: string;
          nextReviewDate?: string;
          reviewFrequency: InformationArticleRecord['reviewFrequency'];
          reviewerId?: string | null;
          internalNotes?: string;
          changeExplanation?: string;
          disclaimer?: string;
        };

        const sourceCheck = inspectSourceUrl(body.officialSourceUrl);
        if (!sourceCheck.valid || !sourceCheck.normalizedUrl) {
          throw new ValidationError(sourceCheck.error ?? 'Invalid official HTTPS source URL.');
        }

        // Enforce slug uniqueness using a bounded lookup
        const existingSlug = await store.query('informationArticles', {
          filters: [{ field: 'slug', op: '==', value: body.slug }],
          limit: 1,
        });
        if (existingSlug.items.length > 0) {
          throw new ConflictError('An article with this URL slug already exists.');
        }

        const now = new Date().toISOString();
        const article: InformationArticleRecord = {
          id: newId('art'),
          title: body.title,
          slug: body.slug,
          summary: body.summary,
          content: sanitizeRichTextHtml(body.content),
          category: body.category,
          featuredImageUrl: body.featuredImageUrl ?? null,
          language: body.language,
          travellerGroup: body.travellerGroup,
          nationalityApplicability: body.nationalityApplicability,
          residenceApplicability: body.residenceApplicability,
          travelPurposeApplicability: body.travelPurposeApplicability,
          officialSourceAuthority: body.officialSourceAuthority,
          officialSourceTitle: body.officialSourceTitle,
          officialSourceUrl: sourceCheck.normalizedUrl,
          additionalReferenceUrls: body.additionalReferenceUrls,
          sourceId: body.sourceId ?? null,
          linkedSourceIds: Array.isArray(body.linkedSourceIds)
            ? Array.from(new Set(body.linkedSourceIds)).slice(0, 15)
            : body.sourceId
              ? [body.sourceId]
              : [],
          // Never auto-verify sources from domain extension alone
          sourceVerificationStatus: 'unverified',
          sourcePublicationDate: body.sourcePublicationDate,
          lastVerifiedDate: body.lastVerifiedDate,
          nextReviewDate: body.nextReviewDate,
          reviewFrequency: body.reviewFrequency,
          authorId: auth.uid,
          lastModifiedByUid: auth.uid,
          reviewerId: body.reviewerId ?? null,
          status: 'draft',
          approvalStatus: 'pending',
          rejectionReason: null,
          internalNotes: body.internalNotes,
          changeExplanation: body.changeExplanation ?? 'Initial draft created',
          version: 1,
          lockVersion: 1,
          disclaimer: body.disclaimer,
          requiresVerification: true,
          submittedAt: null,
          createdAt: now,
          updatedAt: now,
          publishedAt: null,
        };

        await store.runTransaction(async (tx) => {
          await tx.set('informationArticles', article.id, article);
          await recordVersionSnapshot(
            {
              article,
              articleId: article.id,
              versionNumber: 1,
              title: article.title,
              summary: article.summary,
              updatedContent: article.content,
              changedFields: ['initial_draft'],
              updatedByUid: auth.uid,
              approvalStatus: 'pending',
              articleStatus: 'draft',
              contentHash: computeArticleContentHash(article),
              changeExplanation: article.changeExplanation ?? 'Initial draft created',
            },
            tx
          );
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.article_created',
          resourceType: 'article',
          resourceId: article.id,
          resourceLabel: article.title,
          entityVersion: 1,
          outcome: 'success',
          summary: `Created draft "${article.title}"`,
          metadata: { category: article.category, slug: article.slug },
          requestId,
        });

        sendSuccess(res, 201, article);
      } catch (err) {
        next(err);
      }
    }
  );

  // Edit article with ownership check, optimistic concurrency control, and published-article protection
  router.patch(
    '/articles/:id',
    requirePermission('info_cms:view'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsArticleUpdateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const caps = getCmsCapabilities(auth.role);
        const requestId = String(res.locals.requestId ?? 'unknown');

        if (!caps.canEditOwnDraft && !caps.canEditAny) {
          throw new ForbiddenError('Your role does not have permission to edit articles.');
        }

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');

        const body = req.body as Record<string, unknown> & {
          expectedLockVersion: number;
          isAutosave?: boolean;
          slug?: string;
          officialSourceUrl?: string;
          changeExplanation?: string;
          status?: 'draft' | 'archived';
        };

        // Optimistic concurrency check: prevents silent overwrite by another editor/tab
        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another session or editor. Reload the latest version before saving to avoid overwriting changes.'
          );
        }

        // Strict ownership & lifecycle checks for ordinary content editors
        if (!caps.canEditAny) {
          if (existing.authorId !== auth.uid) {
            throw new ForbiddenError('Content Editors can only modify their own draft articles.');
          }
          if (existing.status !== 'draft' && existing.status !== 'rejected') {
            throw new ForbiddenError(
              `Articles in "${existing.status}" status cannot be edited directly by a Content Editor.`
            );
          }
          if (body.status === 'archived') {
            throw new ForbiddenError('Only Admins or Super Admins can archive articles.');
          }
        }

        // Archiving requires info_cms:archive
        if (body.status === 'archived' && !caps.canArchive) {
          throw new ForbiddenError('Only Admins or Super Admins can archive articles.');
        }

        // Published content must NEVER be silently overwritten
        const substantiveFields = [
          'title',
          'slug',
          'summary',
          'content',
          'category',
          'officialSourceAuthority',
          'officialSourceTitle',
          'officialSourceUrl',
          'additionalReferenceUrls',
          'nationalityApplicability',
          'residenceApplicability',
          'travelPurposeApplicability',
        ];
        const hasSubstantiveChange = substantiveFields.some(
          (f) => body[f] !== undefined && JSON.stringify(body[f]) !== JSON.stringify((existing as unknown as Record<string, unknown>)[f])
        );

        if (existing.status === 'published' && hasSubstantiveChange) {
          if (body.isAutosave) {
            throw new ForbiddenError(
              'Published articles cannot be autosaved directly. Save changes with a change explanation to create a new tracked revision.'
            );
          }
          if (!body.changeExplanation || body.changeExplanation.trim().length < 5) {
            throw new ValidationError(
              'Updating a published article requires a change explanation of at least 5 characters.'
            );
          }
        }

        // Slug uniqueness check if changed
        if (body.slug && body.slug !== existing.slug) {
          const dup = await store.query('informationArticles', {
            filters: [{ field: 'slug', op: '==', value: body.slug }],
            limit: 1,
          });
          if (dup.items.some((item) => item.id !== existing.id)) {
            throw new ConflictError('Another article already uses this URL slug.');
          }
        }

        // Re-validate source URL when modified and reset verification status to needs_review
        let normalizedSourceUrl = existing.officialSourceUrl;
        let nextSourceVerification = existing.sourceVerificationStatus ?? 'unverified';
        if (typeof body.officialSourceUrl === 'string' && body.officialSourceUrl !== existing.officialSourceUrl) {
          const sourceCheck = inspectSourceUrl(body.officialSourceUrl);
          if (!sourceCheck.valid || !sourceCheck.normalizedUrl) {
            throw new ValidationError(sourceCheck.error ?? 'Invalid official HTTPS source URL.');
          }
          normalizedSourceUrl = sourceCheck.normalizedUrl;
          nextSourceVerification = 'unverified';
        }

        const changedFields: string[] = [];
        const trackedKeys = [
          'title',
          'slug',
          'summary',
          'content',
          'category',
          'featuredImageUrl',
          'language',
          'travellerGroup',
          'nationalityApplicability',
          'residenceApplicability',
          'travelPurposeApplicability',
          'officialSourceAuthority',
          'officialSourceTitle',
          'officialSourceUrl',
          'additionalReferenceUrls',
          'sourceId',
          'linkedSourceIds',
          'sourcePublicationDate',
          'lastVerifiedDate',
          'nextReviewDate',
          'reviewFrequency',
          'reviewerId',
          'internalNotes',
          'disclaimer',
          'status',
        ];
        for (const k of trackedKeys) {
          if (
            body[k] !== undefined &&
            JSON.stringify(body[k]) !== JSON.stringify((existing as unknown as Record<string, unknown>)[k])
          ) {
            changedFields.push(k);
          }
        }

        const nextContent =
          typeof body.content === 'string'
            ? sanitizeRichTextHtml(body.content)
            : existing.content;
        const now = new Date().toISOString();
        const invalidatedApproval =
          existing.status === 'approved' && hasSubstantiveChange;
        const shouldBumpVersion =
          (existing.status === 'published' && hasSubstantiveChange) || invalidatedApproval;

        // Retain rejectionReason when editing a rejected article so reviewer feedback stays visible.
        // Substantive edits to an approved article ALWAYS revoke approval and revert to draft for re-review.
        const nextStatus =
          body.status === 'archived'
            ? 'archived'
            : invalidatedApproval
              ? 'draft'
              : body.status === 'draft' && existing.status === 'rejected'
                ? 'draft'
                : existing.status;
        const nextApprovalStatus = invalidatedApproval ? 'pending' : existing.approvalStatus;

        const updated: InformationArticleRecord = {
          ...existing,
          title: (body.title as string | undefined) ?? existing.title,
          slug: body.slug ?? existing.slug,
          summary: (body.summary as string | undefined) ?? existing.summary,
          content: nextContent,
          category: (body.category as InformationArticleRecord['category'] | undefined) ?? existing.category,
          featuredImageUrl:
            body.featuredImageUrl !== undefined
              ? (body.featuredImageUrl as string | null)
              : existing.featuredImageUrl,
          language: (body.language as string | undefined) ?? existing.language ?? 'en',
          travellerGroup:
            body.travellerGroup !== undefined
              ? (body.travellerGroup as string)
              : existing.travellerGroup,
          nationalityApplicability:
            body.nationalityApplicability !== undefined
              ? (body.nationalityApplicability as string[])
              : existing.nationalityApplicability,
          residenceApplicability:
            body.residenceApplicability !== undefined
              ? (body.residenceApplicability as string[])
              : existing.residenceApplicability,
          travelPurposeApplicability:
            body.travelPurposeApplicability !== undefined
              ? (body.travelPurposeApplicability as string[])
              : existing.travelPurposeApplicability,
          officialSourceAuthority:
            (body.officialSourceAuthority as string | undefined) ?? existing.officialSourceAuthority,
          officialSourceTitle:
            body.officialSourceTitle !== undefined
              ? (body.officialSourceTitle as string)
              : existing.officialSourceTitle,
          officialSourceUrl: normalizedSourceUrl,
          additionalReferenceUrls:
            body.additionalReferenceUrls !== undefined
              ? (body.additionalReferenceUrls as string[])
              : existing.additionalReferenceUrls,
          sourceId: body.sourceId !== undefined ? (body.sourceId as string | null) : existing.sourceId,
          linkedSourceIds:
            body.linkedSourceIds !== undefined
              ? Array.from(new Set(body.linkedSourceIds as string[])).slice(0, 15)
              : existing.linkedSourceIds,
          sourceVerificationStatus: nextSourceVerification,
          sourcePublicationDate:
            body.sourcePublicationDate !== undefined
              ? (body.sourcePublicationDate as string)
              : existing.sourcePublicationDate,
          lastVerifiedDate:
            body.lastVerifiedDate !== undefined
              ? (body.lastVerifiedDate as string)
              : existing.lastVerifiedDate,
          nextReviewDate:
            body.nextReviewDate !== undefined
              ? (body.nextReviewDate as string)
              : existing.nextReviewDate,
          reviewFrequency:
            (body.reviewFrequency as InformationArticleRecord['reviewFrequency'] | undefined) ??
            existing.reviewFrequency,
          reviewerId:
            body.reviewerId !== undefined ? (body.reviewerId as string | null) : existing.reviewerId,
          internalNotes:
            body.internalNotes !== undefined
              ? (body.internalNotes as string)
              : existing.internalNotes,
          changeExplanation:
            body.changeExplanation !== undefined
              ? body.changeExplanation
              : existing.changeExplanation,
          disclaimer:
            body.disclaimer !== undefined ? (body.disclaimer as string) : existing.disclaimer,
          status: nextStatus,
          approvalStatus: nextApprovalStatus,
          approvedByUid: invalidatedApproval ? null : existing.approvedByUid,
          approvedAt: invalidatedApproval ? null : existing.approvedAt,
          approvedVersion: invalidatedApproval ? null : existing.approvedVersion,
          approvedContentHash: invalidatedApproval ? null : existing.approvedContentHash,
          approvalChecklist: invalidatedApproval ? null : existing.approvalChecklist,
          // Modifying a source or content on an unpublished article keeps verification flagged
          requiresVerification:
            (existing.status === 'published' && hasSubstantiveChange) || invalidatedApproval
              ? true
              : changedFields.includes('officialSourceUrl')
                ? true
                : existing.requiresVerification,
          lastModifiedByUid: auth.uid,
          version:
            shouldBumpVersion || (!body.isAutosave && changedFields.length > 0)
              ? existing.version + 1
              : existing.version,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };

        await store.runTransaction(async (tx) => {
          const latest = await tx.get('informationArticles', updated.id);
          if (!latest) throw new NotFoundError('Article not found.');
          const latestLock = latest.lockVersion ?? latest.version ?? 1;
          if (latestLock !== currentLock) {
            throw new ConflictError(
              'This article was updated concurrently by another session. Reload before saving.'
            );
          }
          await tx.set('informationArticles', updated.id, updated);

          if (shouldBumpVersion || (!body.isAutosave && changedFields.length > 0)) {
            await recordVersionSnapshot(
              {
                article: updated,
                articleId: updated.id,
                versionNumber: updated.version,
                title: updated.title,
                summary: updated.summary,
                previousContent: existing.content,
                updatedContent: updated.content,
                changedFields,
                updatedByUid: auth.uid,
                reviewerUid: updated.reviewerId ?? null,
                // Substantive edits to an already published article stay pending review
                // so the previously approved published snapshot keeps serving publicly.
                approvalStatus:
                  existing.status === 'published' && hasSubstantiveChange
                    ? 'pending'
                    : updated.approvalStatus,
                articleStatus:
                  existing.status === 'published' && hasSubstantiveChange
                    ? 'draft'
                    : updated.status,
                contentHash: computeArticleContentHash(updated),
                changeExplanation: invalidatedApproval
                  ? body.changeExplanation?.trim() ||
                    'Substantive edit after approval reverted article to draft for re-review'
                  : existing.status === 'published' && hasSubstantiveChange
                    ? body.changeExplanation?.trim() ||
                      'Draft revision saved while previous approved version remains published'
                    : body.changeExplanation?.trim() || 'Draft updated by editor',
              },
              tx
            );
          }
        });

        if (body.status === 'archived') {
          invalidatePublicCmsCache();
        }

        if (!body.isAutosave || changedFields.length > 0) {
          await recordCmsAudit({
            actorUid: auth.uid,
            actorRole: auth.role,
            action: body.isAutosave
              ? 'cms.article_autosaved'
              : body.status === 'archived'
                ? 'cms.article_archived'
                : invalidatedApproval
                  ? 'cms.article_approval_invalidated'
                  : 'cms.article_updated',
            resourceType: 'article',
            resourceId: updated.id,
            resourceLabel: updated.title,
            entityVersion: updated.version,
            outcome: 'success',
            summary: body.isAutosave
              ? `Auto-saved draft "${updated.title}"`
              : invalidatedApproval
                ? `Edited approved article "${updated.title}" — approval cleared and reverted to draft`
                : `Updated "${updated.title}" (${changedFields.join(', ') || 'metadata'})`,
            previousValues: {
              status: existing.status,
              version: existing.version,
            },
            newValues: {
              status: updated.status,
              version: updated.version,
            },
            metadata: {
              changedCount: changedFields.length,
              lockVersion: updated.lockVersion ?? 1,
              version: updated.version,
              invalidatedApproval,
            },
            requestId,
          });
        }

        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  // Submit draft/rejected article for independent review
  router.post(
    '/articles/:id/submit',
    requirePermission('info_cms:submit_review'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsArticleSubmitSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const caps = getCmsCapabilities(auth.role);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          expectedLockVersion: number;
          changeExplanation?: string;
        };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');

        if (!caps.canEditAny && existing.authorId !== auth.uid) {
          throw new ForbiddenError('You can only submit your own articles for review.');
        }

        if (existing.status !== 'draft' && existing.status !== 'rejected') {
          throw new ForbiddenError(
            `Only draft or rejected articles can be submitted for review (current status: ${existing.status}).`
          );
        }

        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was modified in another session. Reload before submitting for review.'
          );
        }

        // Strict official source validation before entering the review queue
        const sourceCheck = inspectSourceUrl(existing.officialSourceUrl);
        if (!sourceCheck.valid || !sourceCheck.normalizedUrl) {
          throw new ValidationError(
            sourceCheck.error ?? 'A valid HTTPS official source URL is required before submission.'
          );
        }
        if (!existing.officialSourceAuthority || existing.officialSourceAuthority.trim().length < 2) {
          throw new ValidationError('Official source authority is required before submission.');
        }

        const now = new Date().toISOString();
        const updated: InformationArticleRecord = {
          ...existing,
          officialSourceUrl: sourceCheck.normalizedUrl,
          status: 'submitted',
          approvalStatus: 'pending',
          requiresVerification: true,
          lastModifiedByUid: auth.uid,
          changeExplanation:
            body.changeExplanation?.trim() || existing.changeExplanation || 'Submitted for review',
          submittedAt: now,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };

        await store.set('informationArticles', updated.id, updated);

        await recordVersionSnapshot({
          article: updated,
          articleId: updated.id,
          versionNumber: updated.version,
          title: updated.title,
          summary: updated.summary,
          previousContent: existing.content,
          updatedContent: updated.content,
          changedFields: ['status', 'submittedAt'],
          updatedByUid: auth.uid,
          approvalStatus: 'pending',
          articleStatus: 'submitted',
          contentHash: computeArticleContentHash(updated),
          changeExplanation: updated.changeExplanation ?? 'Submitted for review',
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.article_submitted',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Submitted "${updated.title}" for review`,
          previousValues: { status: existing.status, version: existing.version },
          newValues: { status: 'submitted', version: updated.version },
          metadata: {
            category: updated.category,
            sourceDomain: sourceCheck.domain ?? '',
            sourceVerificationStatus: updated.sourceVerificationStatus ?? 'unverified',
          },
          requestId,
        });

        await notifyRoles(
          ['content_reviewer', 'admin', 'super_admin'],
          'Article submitted for review',
          `"${updated.title}" (v${updated.version}) has been submitted for editorial review.`,
          auth.uid
        );

        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Phase 3.3 — Official Source Registry & Verification Management Endpoints
  // =========================================================================

  const addDaysToIso = (isoDate: string, days: number): string => {
    const ms = Date.parse(`${isoDate}T00:00:00Z`);
    if (Number.isNaN(ms)) return isoDate;
    return new Date(ms + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  };

  const countLinkedArticlesForSource = async (sourceId: string): Promise<number> => {
    const [primaryCount, linkedCount] = await Promise.all([
      store.count('informationArticles', [{ field: 'sourceId', op: '==', value: sourceId }]),
      store.count('informationArticles', [
        { field: 'linkedSourceIds', op: 'array-contains', value: sourceId },
      ]),
    ]);
    return Math.max(primaryCount, linkedCount);
  };

  const sanitizeSourceForRole = (
    role: UserRole,
    source: OfficialSourceRecord
  ): OfficialSourceRecord => {
    // Ordinary content editors see verification metadata & URLs, never private investigation notes
    if (role === 'content_editor') {
      const { investigationNotes: _n, manualCheckReason: _m, ...safe } = source;
      return safe;
    }
    return source;
  };

  // Source Registry dashboard KPIs using index-only counts (zero unbounded scans)
  router.get('/sources/overview', requirePermission('info_cms:view'), async (_req, res, next) => {
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const dueSoonIso = addDaysToIso(todayIso, 14);

      const [
        totalSources,
        verifiedSources,
        unverifiedCount,
        pendingCount,
        needsReviewCount,
        brokenCount,
        inaccessibleCount,
        archivedSources,
        manualFlagCount,
        overdueReviews,
        dueSoonWindowCount,
      ] = await Promise.all([
        store.count('officialSources'),
        store.count('officialSources', [{ field: 'verificationStatus', op: '==', value: 'verified' }]),
        store.count('officialSources', [{ field: 'verificationStatus', op: '==', value: 'unverified' }]),
        store.count('officialSources', [{ field: 'verificationStatus', op: '==', value: 'pending_verification' }]),
        store.count('officialSources', [{ field: 'verificationStatus', op: '==', value: 'needs_review' }]),
        store.count('officialSources', [{ field: 'verificationStatus', op: '==', value: 'broken' }]),
        store.count('officialSources', [{ field: 'verificationStatus', op: '==', value: 'inaccessible' }]),
        store.count('officialSources', [{ field: 'verificationStatus', op: '==', value: 'archived' }]),
        store.count('officialSources', [{ field: 'requiresManualInvestigation', op: '==', value: true }]),
        store.count('officialSources', [{ field: 'nextVerificationDate', op: '<', value: todayIso }]),
        store.count('officialSources', [
          { field: 'nextVerificationDate', op: '>=', value: todayIso },
          { field: 'nextVerificationDate', op: '<=', value: dueSoonIso },
        ]),
      ]);

      const counts: CmsSourceDashboardCounts = {
        totalSources,
        verifiedSources,
        pendingVerification: unverifiedCount + pendingCount,
        dueForReview: dueSoonWindowCount,
        overdueReviews,
        brokenOrInaccessible: brokenCount + inaccessibleCount,
        requiringManualInvestigation: Math.max(manualFlagCount, needsReviewCount),
        archivedSources,
      };

      sendSuccess(res, 200, {
        counts,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  // SSRF-hardened optional URL pre-check (never auto-verifies a source)
  router.post(
    '/sources/check-url',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateBody(cmsSourceHealthCheckSchema),
    async (req, res, next) => {
      try {
        const body = req.body as { url: string };
        const check = inspectSourceUrl(body.url);
        if (!check.valid || !check.normalizedUrl) {
          throw new ValidationError(check.error ?? 'A valid HTTPS official URL is required.');
        }
        const result = await runUrlHealthCheck(check.normalizedUrl);
        sendSuccess(res, 200, result);
      } catch (err) {
        next(err);
      }
    }
  );

  // Bounded paginated Source Registry list with filtering, search & sorting
  router.get(
    '/sources',
    requirePermission('info_cms:view'),
    validateQuery(cmsSourceListQuerySchema),
    async (_req, res, next) => {
      try {
        const auth = getAuth(res);
        const todayIso = new Date().toISOString().slice(0, 10);
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          sortBy:
            | 'updatedAt'
            | 'authorityName'
            | 'resourceTitle'
            | 'nextVerificationDate'
            | 'lastVerifiedDate';
          q?: string;
          authorityName?: string;
          category?: OfficialSourceRecord['category'];
          verificationStatus?: OfficialSourceRecord['verificationStatus'];
          assignedAdminUid?: string;
          reviewState?: string;
        };

        const filters: StoreFilter[] = [];
        if (q.authorityName) {
          filters.push({ field: 'authorityName', op: '==', value: q.authorityName });
        }
        if (q.category) {
          filters.push({ field: 'category', op: '==', value: q.category });
        }
        if (q.verificationStatus) {
          filters.push({ field: 'verificationStatus', op: '==', value: q.verificationStatus });
        }
        if (q.assignedAdminUid) {
          filters.push({ field: 'assignedAdminUid', op: '==', value: q.assignedAdminUid });
        }

        const page = await store.query('officialSources', {
          filters,
          orderBy: [{ field: q.sortBy, direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });

        let enriched: OfficialSourceListItem[] = await Promise.all(
          page.items.map(async (source) => {
            const linkedArticleCount = await countLinkedArticlesForSource(source.id);
            return {
              ...sanitizeSourceForRole(auth.role, source),
              reviewState: computeSourceReviewState(source, todayIso),
              linkedArticleCount,
            };
          })
        );

        if (q.reviewState) {
          enriched = enriched.filter((s) => s.reviewState === q.reviewState);
        }
        if (q.q) {
          const term = q.q.toLowerCase();
          enriched = enriched.filter(
            (s) =>
              s.resourceTitle.toLowerCase().includes(term) ||
              s.authorityName.toLowerCase().includes(term) ||
              s.sourceDomain.toLowerCase().includes(term) ||
              s.officialUrl.toLowerCase().includes(term) ||
              s.description.toLowerCase().includes(term)
          );
        }

        sendSuccess(res, 200, enriched, {
          limit: q.limit,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Source detail with bounded list of linked articles
  router.get(
    '/sources/:id',
    requirePermission('info_cms:view'),
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const source = await store.get('officialSources', req.params.id);
        if (!source) throw new NotFoundError('Official source not found.');

        const [primaryArticles, multiLinkedArticles] = await Promise.all([
          store.query('informationArticles', {
            filters: [{ field: 'sourceId', op: '==', value: source.id }],
            orderBy: [{ field: 'updatedAt', direction: 'desc' }],
            limit: 20,
          }),
          store.query('informationArticles', {
            filters: [{ field: 'linkedSourceIds', op: 'array-contains', value: source.id }],
            orderBy: [{ field: 'updatedAt', direction: 'desc' }],
            limit: 20,
          }),
        ]);

        const seenIds = new Set<string>();
        const linkedArticles = [...primaryArticles.items, ...multiLinkedArticles.items]
          .filter((a) => {
            if (seenIds.has(a.id)) return false;
            seenIds.add(a.id);
            return canEditorViewArticle(auth.role, auth.uid, a);
          })
          .slice(0, 20)
          .map((a) => ({
            id: a.id,
            title: a.title,
            category: a.category,
            status: a.status,
            approvalStatus: a.approvalStatus,
            updatedAt: a.updatedAt,
          }));

        sendSuccess(res, 200, {
          source: {
            ...sanitizeSourceForRole(auth.role, source),
            reviewState: computeSourceReviewState(source),
            linkedArticleCount: linkedArticles.length,
          },
          linkedArticles,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Append-only change history for a single official source
  router.get(
    '/sources/:id/history',
    requirePermission('info_cms:audit_read'),
    validateParams(idParamSchema),
    validateQuery(paginationQuerySchema),
    async (req, res, next) => {
      try {
        const source = await store.get('officialSources', req.params.id);
        if (!source) throw new NotFoundError('Official source not found.');
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
        };
        const page = await store.query('informationAuditLogs', {
          filters: [
            { field: 'resourceType', op: '==', value: 'source' },
            { field: 'resourceId', op: '==', value: source.id },
          ],
          orderBy: [{ field: 'createdAt', direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });
        sendSuccess(res, 200, page.items, {
          limit: q.limit,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Create official source — ALWAYS starts as "unverified" (never auto-verified from .gov.in/.nic.in)
  router.post(
    '/sources',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateBody(cmsSourceCreateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          authorityName: string;
          resourceTitle: string;
          officialUrl: string;
          additionalReferenceUrls?: string[];
          category: OfficialSourceRecord['category'];
          description: string;
          applicability?: string;
          applicabilityTags?: string[];
          reviewFrequency: OfficialSourceRecord['reviewFrequency'];
          nextVerificationDate?: string;
          assignedAdminUid?: string | null;
          investigationNotes?: string;
        };

        const check = inspectSourceUrl(body.officialUrl);
        if (!check.valid || !check.normalizedUrl || !check.domain) {
          throw new ValidationError(check.error ?? 'A valid HTTPS official source URL is required.');
        }

        // Prevent exact duplicate official URL registration
        const dup = await store.query('officialSources', {
          filters: [{ field: 'officialUrl', op: '==', value: check.normalizedUrl }],
          limit: 1,
        });
        if (dup.items.length > 0) {
          throw new ConflictError('An official source with this exact HTTPS URL is already registered.');
        }

        const now = new Date().toISOString();
        const source: OfficialSourceRecord = {
          id: newId('src'),
          authorityName: body.authorityName,
          resourceTitle: body.resourceTitle,
          officialUrl: check.normalizedUrl,
          additionalReferenceUrls: body.additionalReferenceUrls ?? [],
          sourceDomain: check.domain,
          isGovernmentDomain: check.hasGovernmentDomainHint,
          category: body.category,
          description: body.description,
          applicability: body.applicability,
          applicabilityTags: body.applicabilityTags ?? [],
          reviewFrequency: body.reviewFrequency ?? 'quarterly',
          nextVerificationDate: body.nextVerificationDate,
          // Mandatory fail-closed: domain hints NEVER verify accuracy or official authenticity
          verificationStatus: 'unverified',
          requiresManualInvestigation: true,
          assignedAdminUid: body.assignedAdminUid ?? auth.uid,
          verifiedByUid: null,
          investigationNotes: body.investigationNotes,
          archivedAt: null,
          archivedByUid: null,
          lockVersion: 1,
          createdAt: now,
          updatedAt: now,
        };

        await store.set('officialSources', source.id, source);

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.source_created',
          resourceType: 'source',
          resourceId: source.id,
          outcome: 'success',
          summary: `Registered official source "${source.resourceTitle}" (${source.sourceDomain}) as unverified`,
          newValues: {
            authorityName: source.authorityName,
            officialUrl: source.officialUrl,
            verificationStatus: source.verificationStatus,
            nextVerificationDate: source.nextVerificationDate ?? null,
          },
          metadata: { sourceDomain: source.sourceDomain, category: source.category },
          requestId,
        });

        sendSuccess(res, 201, {
          ...source,
          reviewState: computeSourceReviewState(source),
          linkedArticleCount: 0,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Edit official source metadata/URL — changing the official URL resets status to needs_review
  router.patch(
    '/sources/:id',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsSourceUpdateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const existing = await store.get('officialSources', req.params.id);
        if (!existing) throw new NotFoundError('Official source not found.');

        const body = req.body as {
          expectedLockVersion?: number;
          authorityName?: string;
          resourceTitle?: string;
          officialUrl?: string;
          additionalReferenceUrls?: string[];
          category?: OfficialSourceRecord['category'];
          description?: string;
          applicability?: string;
          applicabilityTags?: string[];
          reviewFrequency?: OfficialSourceRecord['reviewFrequency'];
          nextVerificationDate?: string;
          assignedAdminUid?: string | null;
          investigationNotes?: string;
          reason?: string;
        };

        const currentLock = existing.lockVersion ?? 1;
        if (body.expectedLockVersion !== undefined && body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This source was updated by another administrator. Reload before saving.'
          );
        }

        let nextUrl = existing.officialUrl;
        let nextDomain = existing.sourceDomain;
        let nextGovHint = existing.isGovernmentDomain;
        let nextStatus = existing.verificationStatus;
        let nextLastVerifiedDate = existing.lastVerifiedDate;
        let nextLastVerifiedAt = existing.lastVerifiedAt;
        let nextRequiresManual = existing.requiresManualInvestigation;
        let urlChanged = false;

        if (body.officialUrl && body.officialUrl !== existing.officialUrl) {
          const check = inspectSourceUrl(body.officialUrl);
          if (!check.valid || !check.normalizedUrl || !check.domain) {
            throw new ValidationError(check.error ?? 'A valid HTTPS official source URL is required.');
          }
          if (check.normalizedUrl !== existing.officialUrl) {
            const dup = await store.query('officialSources', {
              filters: [{ field: 'officialUrl', op: '==', value: check.normalizedUrl }],
              limit: 1,
            });
            if (dup.items.some((item) => item.id !== existing.id)) {
              throw new ConflictError('Another source record already uses this HTTPS URL.');
            }
            nextUrl = check.normalizedUrl;
            nextDomain = check.domain;
            nextGovHint = check.hasGovernmentDomainHint;
            // Changing URL invalidates previous verification and requires fresh human review
            nextStatus = 'needs_review';
            nextLastVerifiedDate = undefined;
            nextLastVerifiedAt = undefined;
            nextRequiresManual = true;
            urlChanged = true;
          }
        }

        const now = new Date().toISOString();
        const updated: OfficialSourceRecord = {
          ...existing,
          authorityName: body.authorityName ?? existing.authorityName,
          resourceTitle: body.resourceTitle ?? existing.resourceTitle,
          officialUrl: nextUrl,
          additionalReferenceUrls:
            body.additionalReferenceUrls !== undefined
              ? body.additionalReferenceUrls
              : existing.additionalReferenceUrls,
          sourceDomain: nextDomain,
          isGovernmentDomain: nextGovHint,
          category: body.category ?? existing.category,
          description: body.description ?? existing.description,
          applicability:
            body.applicability !== undefined ? body.applicability : existing.applicability,
          applicabilityTags:
            body.applicabilityTags !== undefined
              ? body.applicabilityTags
              : existing.applicabilityTags,
          reviewFrequency: body.reviewFrequency ?? existing.reviewFrequency ?? 'quarterly',
          nextVerificationDate:
            body.nextVerificationDate !== undefined
              ? body.nextVerificationDate
              : existing.nextVerificationDate,
          assignedAdminUid:
            body.assignedAdminUid !== undefined
              ? body.assignedAdminUid
              : existing.assignedAdminUid,
          investigationNotes:
            body.investigationNotes !== undefined
              ? body.investigationNotes
              : existing.investigationNotes,
          verificationStatus: nextStatus,
          lastVerifiedDate: nextLastVerifiedDate,
          lastVerifiedAt: nextLastVerifiedAt,
          requiresManualInvestigation: nextRequiresManual,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };

        await store.set('officialSources', updated.id, updated);

        const prevVals: Record<string, string | number | boolean | null> = {};
        const newVals: Record<string, string | number | boolean | null> = {};
        if (urlChanged) {
          prevVals.officialUrl = existing.officialUrl;
          newVals.officialUrl = updated.officialUrl;
          prevVals.verificationStatus = existing.verificationStatus;
          newVals.verificationStatus = updated.verificationStatus;
        }
        if (body.authorityName && body.authorityName !== existing.authorityName) {
          prevVals.authorityName = existing.authorityName;
          newVals.authorityName = updated.authorityName;
        }
        if (body.resourceTitle && body.resourceTitle !== existing.resourceTitle) {
          prevVals.resourceTitle = existing.resourceTitle;
          newVals.resourceTitle = updated.resourceTitle;
        }
        if (body.nextVerificationDate !== undefined && body.nextVerificationDate !== existing.nextVerificationDate) {
          prevVals.nextVerificationDate = existing.nextVerificationDate ?? null;
          newVals.nextVerificationDate = updated.nextVerificationDate ?? null;
        }

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: urlChanged ? 'cms.source_url_changed' : 'cms.source_edited',
          resourceType: 'source',
          resourceId: updated.id,
          outcome: 'success',
          summary: urlChanged
            ? `Updated official URL for "${updated.resourceTitle}" and reset status to needs_review`
            : `Updated metadata for "${updated.resourceTitle}"`,
          reason: body.reason,
          previousValues: prevVals,
          newValues: newVals,
          metadata: { sourceDomain: updated.sourceDomain, urlChanged },
          requestId,
        });

        const linkedArticleCount = await countLinkedArticlesForSource(updated.id);
        sendSuccess(res, 200, {
          ...updated,
          reviewState: computeSourceReviewState(updated),
          linkedArticleCount,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Manual verification workflow (human reviewer records decision, date, notes, next review date)
  router.post(
    '/sources/:id/verify',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsSourceVerifySchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const existing = await store.get('officialSources', req.params.id);
        if (!existing) throw new NotFoundError('Official source not found.');
        if (existing.verificationStatus === 'archived') {
          throw new ConflictError('Restore this archived source before changing verification status.');
        }

        const body = req.body as {
          verificationStatus:
            | 'unverified'
            | 'pending_verification'
            | 'verified'
            | 'needs_review'
            | 'inaccessible';
          verificationDate?: string;
          nextVerificationDate?: string;
          investigationNotes: string;
          reason?: string;
        };

        const now = new Date().toISOString();
        const verifiedDate = body.verificationDate ?? now.slice(0, 10);
        const isVerifiedDecision = body.verificationStatus === 'verified';

        const updated: OfficialSourceRecord = {
          ...existing,
          verificationStatus: body.verificationStatus,
          verifiedByUid: isVerifiedDecision ? auth.uid : existing.verifiedByUid ?? null,
          lastVerifiedDate: isVerifiedDecision ? verifiedDate : existing.lastVerifiedDate,
          lastVerifiedAt: isVerifiedDecision ? now : existing.lastVerifiedAt,
          nextVerificationDate:
            body.nextVerificationDate !== undefined
              ? body.nextVerificationDate
              : existing.nextVerificationDate,
          investigationNotes: body.investigationNotes,
          requiresManualInvestigation:
            body.verificationStatus === 'needs_review' ||
            body.verificationStatus === 'inaccessible' ||
            body.verificationStatus === 'unverified' ||
            body.verificationStatus === 'pending_verification',
          lockVersion: (existing.lockVersion ?? 1) + 1,
          updatedAt: now,
        };

        await store.set('officialSources', updated.id, updated);
        invalidatePublicCmsCache();

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: isVerifiedDecision ? 'cms.source_verified' : 'cms.source_verification_changed',
          resourceType: 'source',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Set verification status of "${updated.resourceTitle}" to ${updated.verificationStatus}`,
          reason: body.reason ?? body.investigationNotes.slice(0, 200),
          previousValues: {
            verificationStatus: existing.verificationStatus,
            lastVerifiedDate: existing.lastVerifiedDate ?? null,
            nextVerificationDate: existing.nextVerificationDate ?? null,
          },
          newValues: {
            verificationStatus: updated.verificationStatus,
            lastVerifiedDate: updated.lastVerifiedDate ?? null,
            nextVerificationDate: updated.nextVerificationDate ?? null,
            verifiedByUid: auth.uid,
          },
          metadata: { sourceDomain: updated.sourceDomain },
          requestId,
        });

        const linkedArticleCount = await countLinkedArticlesForSource(updated.id);
        sendSuccess(res, 200, {
          ...updated,
          reviewState: computeSourceReviewState(updated),
          linkedArticleCount,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Update review schedule — STRICTLY never changes verificationStatus to "verified"
  router.patch(
    '/sources/:id/schedule',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsSourceScheduleSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const existing = await store.get('officialSources', req.params.id);
        if (!existing) throw new NotFoundError('Official source not found.');

        const body = req.body as {
          reviewFrequency: OfficialSourceRecord['reviewFrequency'];
          nextVerificationDate?: string;
          assignedAdminUid?: string | null;
          reason?: string;
        };

        const now = new Date().toISOString();
        const updated: OfficialSourceRecord = {
          ...existing,
          reviewFrequency: body.reviewFrequency,
          nextVerificationDate:
            body.nextVerificationDate !== undefined
              ? body.nextVerificationDate
              : existing.nextVerificationDate,
          assignedAdminUid:
            body.assignedAdminUid !== undefined
              ? body.assignedAdminUid
              : existing.assignedAdminUid,
          // Explicit invariant: scheduling a review never marks a source as verified
          verificationStatus: existing.verificationStatus,
          lockVersion: (existing.lockVersion ?? 1) + 1,
          updatedAt: now,
        };

        await store.set('officialSources', updated.id, updated);

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.source_schedule_updated',
          resourceType: 'source',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Updated review schedule for "${updated.resourceTitle}" (${updated.reviewFrequency})`,
          reason: body.reason,
          previousValues: {
            reviewFrequency: existing.reviewFrequency ?? null,
            nextVerificationDate: existing.nextVerificationDate ?? null,
            assignedAdminUid: existing.assignedAdminUid ?? null,
          },
          newValues: {
            reviewFrequency: updated.reviewFrequency ?? null,
            nextVerificationDate: updated.nextVerificationDate ?? null,
            assignedAdminUid: updated.assignedAdminUid ?? null,
          },
          requestId,
        });

        const linkedArticleCount = await countLinkedArticlesForSource(updated.id);
        sendSuccess(res, 200, {
          ...updated,
          reviewState: computeSourceReviewState(updated),
          linkedArticleCount,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Backend SSRF-hardened URL health recheck — NEVER auto-verifies a source
  router.post(
    '/sources/:id/recheck',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const existing = await store.get('officialSources', req.params.id);
        if (!existing) throw new NotFoundError('Official source not found.');
        if (existing.verificationStatus === 'archived') {
          throw new ConflictError('Cannot recheck an archived source.');
        }

        const result = await runUrlHealthCheck(existing.officialUrl);
        const now = result.checkedAt;

        // Automated checks NEVER upgrade a source to "verified".
        // Failures / WAF blocks flag manual investigation without falsely declaring verified sources broken.
        const nextRequiresManual = result.requiresManualVerification
          ? true
          : existing.requiresManualInvestigation;
        const nextStatus: OfficialSourceRecord['verificationStatus'] =
          result.suggestedStatus === 'inaccessible'
            ? 'inaccessible'
            : result.suggestedStatus === 'needs_review' &&
                existing.verificationStatus === 'verified'
              ? 'needs_review'
              : existing.verificationStatus;

        const updated: OfficialSourceRecord = {
          ...existing,
          lastCheckedDate: now,
          lastSuccessfulCheck: result.reachable ? now : existing.lastSuccessfulCheck,
          lastFailedCheck: result.reachable ? existing.lastFailedCheck : now,
          lastHttpStatus: result.httpStatus,
          lastRedirectUrl:
            result.redirectChain.length > 0
              ? result.redirectChain[result.redirectChain.length - 1]
              : null,
          lastCheckError: result.reachable ? null : result.reason,
          requiresManualInvestigation: nextRequiresManual,
          manualCheckReason: result.reason,
          verificationStatus: nextStatus,
          lockVersion: (existing.lockVersion ?? 1) + 1,
          updatedAt: now,
        };

        await store.set('officialSources', updated.id, updated);

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.source_health_checked',
          resourceType: 'source',
          resourceId: updated.id,
          outcome: result.blockedBySsrfGuard ? 'denied' : 'success',
          summary: result.reachable
            ? `URL check reached "${updated.resourceTitle}" (HTTP ${result.httpStatus}) — manual accuracy review still required`
            : `URL check flagged "${updated.resourceTitle}" for manual review: ${result.reason}`,
          previousValues: {
            verificationStatus: existing.verificationStatus,
            lastHttpStatus: existing.lastHttpStatus ?? null,
          },
          newValues: {
            verificationStatus: updated.verificationStatus,
            lastHttpStatus: result.httpStatus,
            requiresManualInvestigation: Boolean(updated.requiresManualInvestigation),
          },
          metadata: {
            reachable: result.reachable,
            blockedBySsrfGuard: result.blockedBySsrfGuard,
            timedOut: result.timedOut,
            redirectHops: result.redirectChain.length,
          },
          requestId,
        });

        const linkedArticleCount = await countLinkedArticlesForSource(updated.id);
        sendSuccess(res, 200, {
          source: {
            ...updated,
            reviewState: computeSourceReviewState(updated),
            linkedArticleCount,
          },
          checkResult: result,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Archive an official source (soft retire, preserves audit history and linked article references)
  router.post(
    '/sources/:id/archive',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsSourceArchiveSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const existing = await store.get('officialSources', req.params.id);
        if (!existing) throw new NotFoundError('Official source not found.');
        const body = req.body as { reason: string };

        const now = new Date().toISOString();
        const updated: OfficialSourceRecord = {
          ...existing,
          verificationStatus: 'archived',
          archivedAt: now,
          archivedByUid: auth.uid,
          requiresManualInvestigation: false,
          lockVersion: (existing.lockVersion ?? 1) + 1,
          updatedAt: now,
        };
        await store.set('officialSources', updated.id, updated);
        invalidatePublicCmsCache();

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.source_archived',
          resourceType: 'source',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Archived official source "${updated.resourceTitle}"`,
          reason: body.reason,
          previousValues: { verificationStatus: existing.verificationStatus },
          newValues: { verificationStatus: 'archived' },
          requestId,
        });

        const linkedArticleCount = await countLinkedArticlesForSource(updated.id);
        sendSuccess(res, 200, {
          ...updated,
          reviewState: computeSourceReviewState(updated),
          linkedArticleCount,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Restore an archived official source — ALWAYS returns as "needs_review" (never auto-verified)
  router.post(
    '/sources/:id/restore',
    requirePermission('info_cms:manage_sources'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsSourceArchiveSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const existing = await store.get('officialSources', req.params.id);
        if (!existing) throw new NotFoundError('Official source not found.');
        if (existing.verificationStatus !== 'archived') {
          throw new ConflictError('Only archived sources can be restored.');
        }
        const body = req.body as { reason: string };

        const now = new Date().toISOString();
        const updated: OfficialSourceRecord = {
          ...existing,
          verificationStatus: 'needs_review',
          archivedAt: null,
          archivedByUid: null,
          requiresManualInvestigation: true,
          lockVersion: (existing.lockVersion ?? 1) + 1,
          updatedAt: now,
        };
        await store.set('officialSources', updated.id, updated);

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.source_restored',
          resourceType: 'source',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Restored "${updated.resourceTitle}" with status needs_review`,
          reason: body.reason,
          previousValues: { verificationStatus: 'archived' },
          newValues: { verificationStatus: 'needs_review' },
          requestId,
        });

        const linkedArticleCount = await countLinkedArticlesForSource(updated.id);
        sendSuccess(res, 200, {
          ...updated,
          reviewState: computeSourceReviewState(updated),
          linkedArticleCount,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Categories taxonomy merged with stored records (bounded)
  router.get(
    '/categories',
    requirePermission('info_cms:view'),
    validateQuery(cmsCategoryListQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          active?: 'true' | 'false';
        };
        const filters: StoreFilter[] = [];
        if (q.active !== undefined) {
          filters.push({ field: 'active', op: '==', value: q.active === 'true' });
        }
        const page = await store.query('contentCategories', {
          filters,
          orderBy: [{ field: 'sortOrder', direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });
        sendSuccess(
          res,
          200,
          {
            items: page.items,
            taxonomy: CMS_CATEGORIES_TAXONOMY,
          },
          {
            limit: q.limit,
            nextCursor: page.nextCursor,
            hasMore: page.hasMore,
          }
        );
      } catch (err) {
        next(err);
      }
    }
  );

  // Authorized admin category management (preserves the 12 taxonomy slugs)
  router.patch(
    '/categories/:slug',
    requirePermission('info_cms:manage_categories'),
    requireVerifiedEmail(),
    validateBody(cmsCategoryUpdateSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const slug = req.params.slug;
        if (!(CMS_CATEGORY_SLUGS as readonly string[]).includes(slug)) {
          throw new NotFoundError('Unknown content category slug.');
        }
        const taxonomyMeta = CMS_CATEGORIES_TAXONOMY.find((c) => c.slug === slug)!;
        const existing = await store.get('contentCategories', slug);
        const body = req.body as {
          name?: string;
          description?: string;
          sortOrder?: number;
          active?: boolean;
        };
        const now = new Date().toISOString();
        const updated: ContentCategoryRecord = {
          id: slug,
          slug: taxonomyMeta.slug,
          name: body.name ?? existing?.name ?? taxonomyMeta.name,
          description: body.description ?? existing?.description ?? taxonomyMeta.description,
          sortOrder: body.sortOrder ?? existing?.sortOrder ?? taxonomyMeta.sortOrder,
          active: body.active ?? existing?.active ?? true,
          updatedByUid: auth.uid,
          updatedAt: now,
        };
        await store.set('contentCategories', slug, updated);
        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.category_updated',
          resourceType: 'category',
          resourceId: slug,
          outcome: 'success',
          summary: `Updated category "${updated.name}" (${updated.active ? 'active' : 'inactive'})`,
          requestId: String(res.locals.requestId ?? 'unknown'),
        });
        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  // Append-only CMS audit logs (ordinary content_editor denied)
  router.get(
    '/activity',
    requirePermission('info_cms:audit_read'),
    validateQuery(cmsActivityQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          resourceType?: InformationAuditLogRecord['resourceType'];
          outcome?: 'success' | 'denied' | 'failure';
          actorUid?: string;
        };
        const filters: StoreFilter[] = [];
        if (q.resourceType) {
          filters.push({ field: 'resourceType', op: '==', value: q.resourceType });
        }
        if (q.outcome) {
          filters.push({ field: 'outcome', op: '==', value: q.outcome });
        }
        if (q.actorUid) {
          filters.push({ field: 'actorUid', op: '==', value: q.actorUid });
        }
        const page = await store.query('informationAuditLogs', {
          filters,
          orderBy: [{ field: 'createdAt', direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });
        sendSuccess(res, 200, page.items, {
          limit: q.limit,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Immutable audit protection on CMS audit logs
  router.put('/activity/:id', (_req, _res, next) => {
    next(new ForbiddenError('CMS audit logs are append-only and cannot be modified.'));
  });
  router.patch('/activity/:id', (_req, _res, next) => {
    next(new ForbiddenError('CMS audit logs are append-only and cannot be modified.'));
  });
  router.delete('/activity/:id', (_req, _res, next) => {
    next(new ForbiddenError('CMS audit logs are append-only and cannot be deleted.'));
  });

  // =========================================================================
  // Phase 3.5 — Administrative Audit Log Timeline, Detail & Restricted Export
  // =========================================================================

  const AUDIT_EXPORT_ROLES: ReadonlyArray<UserRole> = ['admin', 'super_admin', 'read_only_admin'];

  const filterAuditItems = (
    items: InformationAuditLogRecord[],
    q: {
      q?: string;
      action?: string;
      dateFrom?: string;
      dateTo?: string;
    }
  ): InformationAuditLogRecord[] => {
    let out = items;
    if (q.action?.trim()) {
      const act = q.action.trim().toLowerCase();
      out = out.filter((item) => item.action.toLowerCase().includes(act));
    }
    if (q.dateFrom) {
      out = out.filter((item) => item.createdAt.slice(0, 10) >= q.dateFrom!);
    }
    if (q.dateTo) {
      out = out.filter((item) => item.createdAt.slice(0, 10) <= q.dateTo!);
    }
    if (q.q?.trim()) {
      const term = q.q.trim().toLowerCase();
      out = out.filter(
        (item) =>
          item.resourceId.toLowerCase().includes(term) ||
          (item.resourceLabel ?? '').toLowerCase().includes(term) ||
          (item.summary ?? '').toLowerCase().includes(term) ||
          (item.reason ?? '').toLowerCase().includes(term) ||
          item.action.toLowerCase().includes(term) ||
          item.actorUid.toLowerCase().includes(term)
      );
    }
    return out;
  };

  // Restricted audit log report export (registered BEFORE /audit-logs/:id)
  router.get(
    '/audit-logs/export',
    requirePermission('info_cms:audit_read'),
    validateQuery(cmsAuditExportQuerySchema),
    async (_req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        if (!AUDIT_EXPORT_ROLES.includes(auth.role)) {
          await recordCmsAudit({
            actorUid: auth.uid,
            actorRole: auth.role,
            action: 'cms.audit_export_denied',
            resourceType: 'settings',
            resourceId: 'audit_logs',
            outcome: 'denied',
            summary: `Denied audit export request for role ${auth.role}`,
            requestId,
          });
          throw new ForbiddenError(
            'Only Admins, Super Admins, and Read-Only Admins can export audit logs.'
          );
        }

        const q = res.locals.validatedQuery as {
          format: 'json' | 'csv';
          q?: string;
          resourceType?: InformationAuditLogRecord['resourceType'];
          resourceId?: string;
          action?: string;
          outcome?: 'success' | 'denied' | 'failure';
          actorUid?: string;
          dateFrom?: string;
          dateTo?: string;
        };

        const filters: StoreFilter[] = [];
        if (q.resourceType) filters.push({ field: 'resourceType', op: '==', value: q.resourceType });
        if (q.resourceId) filters.push({ field: 'resourceId', op: '==', value: q.resourceId });
        if (q.outcome) filters.push({ field: 'outcome', op: '==', value: q.outcome });
        if (q.actorUid) filters.push({ field: 'actorUid', op: '==', value: q.actorUid });

        // Bounded export capped strictly at 250 records (max 5 paginated queries of 50)
        const collected: InformationAuditLogRecord[] = [];
        let cursor: string | undefined;
        for (let pageIdx = 0; pageIdx < 5; pageIdx += 1) {
          const page = await store.query('informationAuditLogs', {
            filters,
            orderBy: [{ field: 'createdAt', direction: 'desc' }],
            limit: 50,
            cursor,
          });
          collected.push(...page.items);
          if (!page.hasMore || !page.nextCursor) break;
          cursor = page.nextCursor;
        }

        const filtered = filterAuditItems(collected, q).slice(0, 250);

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.audit_exported',
          resourceType: 'settings',
          resourceId: 'audit_logs',
          outcome: 'success',
          summary: `Exported ${filtered.length} audit log records as ${q.format.toUpperCase()}`,
          metadata: { format: q.format, recordCount: filtered.length },
          requestId,
        });

        const dateTag = new Date().toISOString().slice(0, 10);
        if (q.format === 'json') {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader(
            'Content-Disposition',
            `attachment; filename="india-visit-cms-audit-logs-${dateTag}.json"`
          );
          res.status(200).send(
            JSON.stringify(
              {
                exportedAt: new Date().toISOString(),
                recordCount: filtered.length,
                cappedAt: 250,
                records: filtered,
              },
              null,
              2
            )
          );
          return;
        }

        const headers = [
          'id',
          'createdAt',
          'actorUid',
          'actorRole',
          'action',
          'resourceType',
          'resourceId',
          'resourceLabel',
          'entityVersion',
          'outcome',
          'summary',
          'reason',
          'requestId',
        ];
        const rows = filtered.map((item) =>
          [
            item.id,
            item.createdAt,
            item.actorUid,
            item.actorRole,
            item.action,
            item.resourceType,
            item.resourceId,
            item.resourceLabel ?? '',
            item.entityVersion ?? '',
            item.outcome,
            item.summary ?? '',
            item.reason ?? '',
            item.requestId ?? '',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
        const csvBody = [headers.join(','), ...rows].join('\r\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="india-visit-cms-audit-logs-${dateTag}.csv"`
        );
        res.status(200).send(csvBody);
      } catch (err) {
        next(err);
      }
    }
  );

  // Bounded, searchable, paginated administrative audit log timeline
  router.get(
    '/audit-logs',
    requirePermission('info_cms:audit_read'),
    validateQuery(cmsAuditLogsQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          q?: string;
          resourceType?: InformationAuditLogRecord['resourceType'];
          resourceId?: string;
          action?: string;
          outcome?: 'success' | 'denied' | 'failure';
          actorUid?: string;
          dateFrom?: string;
          dateTo?: string;
        };

        const filters: StoreFilter[] = [];
        if (q.resourceType) filters.push({ field: 'resourceType', op: '==', value: q.resourceType });
        if (q.resourceId) filters.push({ field: 'resourceId', op: '==', value: q.resourceId });
        if (q.outcome) filters.push({ field: 'outcome', op: '==', value: q.outcome });
        if (q.actorUid) filters.push({ field: 'actorUid', op: '==', value: q.actorUid });

        const page = await store.query('informationAuditLogs', {
          filters,
          orderBy: [{ field: 'createdAt', direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });

        const items = filterAuditItems(page.items, q);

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

  router.get(
    '/audit-logs/:id',
    requirePermission('info_cms:audit_read'),
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const entry = await store.get('informationAuditLogs', req.params.id);
        if (!entry) throw new NotFoundError('Audit log entry not found.');
        sendSuccess(res, 200, entry);
      } catch (err) {
        next(err);
      }
    }
  );

  router.put('/audit-logs/:id', (_req, _res, next) => {
    next(new ForbiddenError('CMS audit logs are append-only and cannot be modified.'));
  });
  router.patch('/audit-logs/:id', (_req, _res, next) => {
    next(new ForbiddenError('CMS audit logs are append-only and cannot be modified.'));
  });
  router.delete('/audit-logs/:id', (_req, _res, next) => {
    next(new ForbiddenError('CMS audit logs are append-only and cannot be deleted.'));
  });

  // Super Admin ONLY: list CMS/admin users for role governance
  router.get(
    '/admins',
    requirePermission('info_cms:manage_roles'),
    validateQuery(cmsAdminUsersQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          role?: UserRole;
        };
        const filters: StoreFilter[] = q.role
          ? [{ field: 'role', op: '==', value: q.role }]
          : [{ field: 'role', op: 'in', value: Array.from(CMS_ROLES) }];

        const page = await store.query('users', {
          filters,
          orderBy: [{ field: 'updatedAt', direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });
        sendSuccess(
          res,
          200,
          page.items.map((u) => ({
            uid: u.uid,
            displayName: u.displayName,
            email: u.email,
            role: u.role,
            status: u.status,
            emailVerified: u.emailVerified,
            updatedAt: u.updatedAt,
          })),
          {
            limit: q.limit,
            nextCursor: page.nextCursor,
            hasMore: page.hasMore,
          }
        );
      } catch (err) {
        next(err);
      }
    }
  );

  // Super Admin ONLY: assign or revoke CMS/admin role with strict audit trail
  router.patch(
    '/admins/:userId/role',
    requirePermission('info_cms:manage_roles'),
    requireVerifiedEmail(),
    validateParams(userIdParamSchema),
    validateBody(cmsAssignRoleSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const targetUid = req.params.userId;
        const targetRole = req.body.role as UserRole;
        const requestId = String(res.locals.requestId ?? 'unknown');

        if (!canAssignRole(auth.role, targetRole)) {
          await recordCmsAudit({
            actorUid: auth.uid,
            actorRole: auth.role,
            action: 'cms.role_assignment_denied',
            resourceType: 'role',
            resourceId: targetUid,
            outcome: 'denied',
            summary: `Denied role change attempt to ${targetRole}`,
            metadata: { attemptedRole: targetRole },
            requestId,
          });
          throw new ForbiddenError('Only a Super Admin can assign privileged roles.');
        }

        if (targetUid === auth.uid && targetRole !== 'super_admin') {
          throw new ForbiddenError('Super Admins cannot demote their own account.');
        }

        const targetUser = await store.get('users', targetUid);
        if (!targetUser) throw new NotFoundError('Target user not found.');

        if (isPrivilegedRole(targetUser.role) && auth.role !== 'super_admin') {
          throw new ForbiddenError('Only a Super Admin can modify a privileged account.');
        }

        const updated = {
          ...targetUser,
          role: targetRole,
          updatedAt: new Date().toISOString(),
        };
        await store.set('users', targetUser.uid, updated);

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.role_assigned',
          resourceType: 'role',
          resourceId: targetUser.uid,
          outcome: 'success',
          summary: `Changed role from ${targetUser.role} to ${targetRole}`,
          metadata: { previousRole: targetUser.role, newRole: targetRole },
          requestId,
        });

        sendSuccess(res, 200, {
          uid: updated.uid,
          displayName: updated.displayName,
          email: updated.email,
          role: updated.role,
          status: updated.status,
          emailVerified: updated.emailVerified,
          updatedAt: updated.updatedAt,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // =========================================================================
  // Phase 3.4 — Content Review, Approval & Publication Workflow Endpoints
  // =========================================================================

  // Review Dashboard KPI counts (index-only, zero unbounded scans)
  router.get('/reviews/overview', requirePermission('info_cms:view'), async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const todayIso = new Date().toISOString().slice(0, 10);

      const [
        pendingSubmissions,
        assignedToMe,
        inProgressReviews,
        awaitingPublication,
        rejectedSubmissions,
        recentlyCompleted,
        overdueReviews,
      ] = await Promise.all([
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'submitted' }]),
        store.count('informationArticles', [
          { field: 'reviewerId', op: '==', value: auth.uid },
          { field: 'status', op: 'in', value: ['submitted', 'under_review'] },
        ]),
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'under_review' }]),
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'approved' }]),
        store.count('informationArticles', [{ field: 'status', op: '==', value: 'rejected' }]),
        store.count('informationReviews', [
          { field: 'decision', op: 'in', value: ['approved', 'rejected', 'published'] },
        ]),
        store.count('informationArticles', [{ field: 'nextReviewDate', op: '<', value: todayIso }]),
      ]);

      const counts: CmsReviewDashboardCounts = {
        pendingSubmissions,
        assignedToMe,
        inProgressReviews,
        awaitingPublication,
        rejectedSubmissions,
        recentlyCompleted,
        overdueReviews,
      };

      sendSuccess(res, 200, {
        counts,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Bounded reviewer directory for assignment dropdown (never leaks staff emails)
  router.get('/reviews/reviewers', requirePermission('info_cms:view'), async (_req, res, next) => {
    try {
      const page = await store.query('users', {
        filters: [
          { field: 'role', op: 'in', value: ['content_reviewer', 'admin', 'super_admin'] },
          { field: 'status', op: '==', value: 'active' },
        ],
        limit: 50,
      });
      sendSuccess(
        res,
        200,
        page.items.map((u) => ({
          uid: u.uid,
          displayName: u.displayName,
          role: u.role,
        }))
      );
    } catch (err) {
      next(err);
    }
  });

  // Bounded paginated review queue with filtering, search & sorting
  router.get(
    '/reviews',
    requirePermission('info_cms:view'),
    validateQuery(cmsReviewListQuerySchema),
    async (_req, res, next) => {
      try {
        const auth = getAuth(res);
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          sortBy: 'updatedAt' | 'submittedAt' | 'nextReviewDate' | 'title';
          q?: string;
          status?: InformationArticleRecord['status'];
          category?: InformationArticleRecord['category'];
          reviewerId?: string;
          assignedToMe?: 'true' | 'false';
          dateFrom?: string;
          dateTo?: string;
        };

        const filters: StoreFilter[] = [];
        if (q.status) {
          filters.push({ field: 'status', op: '==', value: q.status });
        } else {
          filters.push({
            field: 'status',
            op: 'in',
            value: ['submitted', 'under_review', 'approved', 'rejected'],
          });
        }
        if (q.category) {
          filters.push({ field: 'category', op: '==', value: q.category });
        }
        if (q.assignedToMe === 'true') {
          filters.push({ field: 'reviewerId', op: '==', value: auth.uid });
        } else if (q.reviewerId) {
          filters.push({ field: 'reviewerId', op: '==', value: q.reviewerId });
        }
        if (auth.role === 'content_editor') {
          filters.push({ field: 'authorId', op: '==', value: auth.uid });
        }

        const page = await store.query('informationArticles', {
          filters,
          orderBy: [{ field: q.sortBy, direction: q.sortOrder }],
          limit: q.limit,
          cursor: q.cursor,
        });

        let items = page.items.filter((a) => canEditorViewArticle(auth.role, auth.uid, a));

        if (q.dateFrom) {
          items = items.filter((a) => (a.submittedAt ?? a.updatedAt).slice(0, 10) >= q.dateFrom!);
        }
        if (q.dateTo) {
          items = items.filter((a) => (a.submittedAt ?? a.updatedAt).slice(0, 10) <= q.dateTo!);
        }
        if (q.q) {
          const term = q.q.toLowerCase();
          items = items.filter(
            (a) =>
              a.title.toLowerCase().includes(term) ||
              a.slug.toLowerCase().includes(term) ||
              a.summary.toLowerCase().includes(term) ||
              a.officialSourceAuthority.toLowerCase().includes(term)
          );
        }

        const todayIso = new Date().toISOString().slice(0, 10);
        const enriched = items.map((a) => ({
          ...sanitizeArticleForRole(auth.role, auth.uid, a),
          isOverdue: Boolean(
            a.nextReviewDate && a.nextReviewDate < todayIso && a.status !== 'archived'
          ),
        }));

        sendSuccess(res, 200, enriched, {
          limit: q.limit,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Full Reviewer Workspace payload (article, attached sources, reviews, recent versions, integrity status)
  router.get(
    '/articles/:id/review-workspace',
    requirePermission('info_cms:view'),
    validateParams(idParamSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const article = await store.get('informationArticles', req.params.id);
        if (!article) throw new NotFoundError('Article not found.');
        if (!canEditorViewArticle(auth.role, auth.uid, article)) {
          throw new ForbiddenError('You do not have permission to view this review workspace.');
        }

        const sourceIds = Array.from(
          new Set([
            ...(article.sourceId ? [article.sourceId] : []),
            ...(article.linkedSourceIds ?? []),
          ])
        ).slice(0, 15);

        const [sourceDocs, reviewsPage, versionsPage] = await Promise.all([
          Promise.all(sourceIds.map((id) => store.get('officialSources', id))),
          store.query('informationReviews', {
            filters: [{ field: 'articleId', op: '==', value: article.id }],
            orderBy: [{ field: 'createdAt', direction: 'desc' }],
            limit: 50,
          }),
          store.query('informationVersions', {
            filters: [{ field: 'articleId', op: '==', value: article.id }],
            orderBy: [{ field: 'versionNumber', direction: 'desc' }],
            limit: 10,
          }),
        ]);

        const officialSources = sourceDocs
          .filter((s): s is OfficialSourceRecord => Boolean(s))
          .map((s) => sanitizeSourceForRole(auth.role, s));

        const currentContentHash = computeArticleContentHash(article);
        const approvedContentHash = article.approvedContentHash ?? null;
        const approvedVersionMatches =
          article.approvedVersion != null && article.approvedVersion === article.version;
        const matchesApprovalHash =
          Boolean(approvedContentHash) && currentContentHash === approvedContentHash;
        const modifiedAfterApproval = Boolean(
          (article.status === 'approved' || article.approvalStatus === 'approved') &&
            (!approvedVersionMatches || !matchesApprovalHash)
        );

        sendSuccess(res, 200, {
          article: sanitizeArticleForRole(auth.role, auth.uid, article),
          officialSources,
          reviews: reviewsPage.items.map((r) => sanitizeReviewForRole(auth.role, r)),
          versions: versionsPage.items,
          integrity: {
            currentContentHash,
            approvedContentHash,
            approvedVersion: article.approvedVersion ?? null,
            approvedVersionMatches,
            matchesApprovalHash,
            modifiedAfterApproval,
          },
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Start review: submitted -> under_review (author cannot review own submission)
  router.post(
    '/articles/:id/review/start',
    requirePermission('info_cms:review'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsReviewStartSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as { expectedLockVersion: number };
        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');

        if (existing.authorId === auth.uid) {
          throw new ForbiddenError('Authors cannot review their own submissions.');
        }
        if (existing.status !== 'submitted') {
          throw new ConflictError(
            `Only submitted articles can begin review (current status: ${existing.status}).`
          );
        }
        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another reviewer or session. Reload before starting review.'
          );
        }

        const now = new Date().toISOString();
        const updated: InformationArticleRecord = {
          ...existing,
          status: 'under_review',
          reviewerId: existing.reviewerId ?? auth.uid,
          reviewStartedAt: now,
          lastReviewedAt: now,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };
        await store.set('informationArticles', updated.id, updated);

        const review = await recordReviewDecision({
          articleId: updated.id,
          articleVersion: updated.version,
          authorId: updated.authorId,
          reviewerId: auth.uid,
          decision: 'review_started',
          comments: 'Started editorial review.',
          previousStatus: existing.status,
          newStatus: 'under_review',
          sourcesVerified: false,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.review_started',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Started review of "${updated.title}"`,
          previousValues: { status: existing.status },
          newValues: { status: 'under_review', reviewerId: updated.reviewerId ?? null },
          requestId,
        });

        sendSuccess(res, 200, { article: updated, review });
      } catch (err) {
        next(err);
      }
    }
  );

  // Assign or reassign reviewer (Admins / Super Admins ONLY — editors & reviewers denied)
  router.post(
    '/articles/:id/review/assign',
    requirePermission('info_cms:edit_any'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsReviewAssignSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          reviewerId: string;
          priority?: CmsReviewPriority;
          reason?: string;
          expectedLockVersion?: number;
        };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');

        if (existing.authorId === body.reviewerId) {
          throw new ValidationError(
            'An article cannot be assigned to its own author for independent review.'
          );
        }

        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== undefined && body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another session. Reload before reassigning the reviewer.'
          );
        }

        const targetReviewer = await store.get('users', body.reviewerId);
        if (!targetReviewer || targetReviewer.status !== 'active') {
          throw new NotFoundError('Assigned reviewer account was not found or is inactive.');
        }
        if (!['content_reviewer', 'admin', 'super_admin'].includes(targetReviewer.role)) {
          throw new ValidationError(
            'Only active Content Reviewers, Admins, or Super Admins may be assigned as reviewers.'
          );
        }

        const previousReviewerId = existing.reviewerId ?? null;
        const isReassign = Boolean(previousReviewerId && previousReviewerId !== body.reviewerId);
        const now = new Date().toISOString();

        const updated: InformationArticleRecord = {
          ...existing,
          reviewerId: body.reviewerId,
          reviewPriority: body.priority ?? existing.reviewPriority ?? 'normal',
          assignedByUid: auth.uid,
          assignedAt: now,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };
        await store.set('informationArticles', updated.id, updated);

        const review = await recordReviewDecision({
          articleId: updated.id,
          articleVersion: updated.version,
          authorId: updated.authorId,
          reviewerId: auth.uid,
          decision: isReassign ? 'reassigned' : 'assigned',
          comments:
            body.reason?.trim() ||
            (isReassign
              ? `Reassigned reviewer to ${targetReviewer.displayName}.`
              : `Assigned reviewer ${targetReviewer.displayName}.`),
          previousReviewerId,
          newReviewerId: body.reviewerId,
          previousStatus: existing.status,
          newStatus: updated.status,
          sourcesVerified: false,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: isReassign ? 'cms.review_reassigned' : 'cms.review_assigned',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: isReassign
            ? `Reassigned "${updated.title}" to ${targetReviewer.displayName}`
            : `Assigned "${updated.title}" to ${targetReviewer.displayName}`,
          reason: body.reason,
          previousValues: {
            reviewerId: previousReviewerId,
            reviewPriority: existing.reviewPriority ?? 'normal',
          },
          newValues: {
            reviewerId: body.reviewerId,
            reviewPriority: updated.reviewPriority ?? 'normal',
          },
          requestId,
        });

        await notifyUsers(
          [body.reviewerId],
          isReassign ? 'Review reassigned to you' : 'New article assigned for review',
          `You have been assigned to review "${updated.title}" (v${updated.version}).`
        );
        if (isReassign && previousReviewerId) {
          await notifyUsers(
            [previousReviewerId],
            'Article review reassigned',
            `"${updated.title}" has been reassigned to another reviewer.`
          );
        }

        sendSuccess(res, 200, { article: updated, review });
      } catch (err) {
        next(err);
      }
    }
  );

  // Add review comment (public-to-editor OR private internal-only note)
  router.post(
    '/articles/:id/review/comments',
    requirePermission('info_cms:review'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsReviewCommentSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as { comments: string; isInternal: boolean };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');

        const review = await recordReviewDecision({
          articleId: existing.id,
          articleVersion: existing.version,
          authorId: existing.authorId,
          reviewerId: auth.uid,
          decision: 'comment',
          comments: body.isInternal ? 'Internal review note recorded.' : body.comments,
          internalComments: body.isInternal ? body.comments : undefined,
          previousStatus: existing.status,
          newStatus: existing.status,
          sourcesVerified: false,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: body.isInternal ? 'cms.review_internal_comment' : 'cms.review_comment',
          resourceType: 'review',
          resourceId: review.id,
          outcome: 'success',
          summary: body.isInternal
            ? `Added internal reviewer note on "${existing.title}"`
            : `Added reviewer comment on "${existing.title}"`,
          metadata: { articleId: existing.id, isInternal: body.isInternal },
          requestId,
        });

        sendSuccess(res, 201, review);
      } catch (err) {
        next(err);
      }
    }
  );

  // Request changes: submitted/under_review -> draft with guidance for the author
  router.post(
    '/articles/:id/review/request-changes',
    requirePermission('info_cms:review'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsReviewRequestChangesSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          expectedLockVersion: number;
          requestedChanges: string;
          comments?: string;
          internalComments?: string;
        };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');
        if (existing.authorId === auth.uid) {
          throw new ForbiddenError('Authors cannot issue review decisions on their own articles.');
        }
        if (existing.status !== 'submitted' && existing.status !== 'under_review') {
          throw new ConflictError(
            `Changes can only be requested for submitted or under-review articles (current status: ${existing.status}).`
          );
        }

        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another reviewer or session. Reload before requesting changes.'
          );
        }

        const now = new Date().toISOString();
        const updated: InformationArticleRecord = {
          ...existing,
          status: 'draft',
          approvalStatus: 'pending',
          reviewerId: auth.uid,
          requestedChanges: body.requestedChanges,
          approvedByUid: null,
          approvedAt: null,
          approvedVersion: null,
          approvedContentHash: null,
          approvalChecklist: null,
          lastReviewedAt: now,
          requiresVerification: true,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };
        await store.set('informationArticles', updated.id, updated);

        const review = await recordReviewDecision({
          articleId: updated.id,
          articleVersion: updated.version,
          authorId: updated.authorId,
          reviewerId: auth.uid,
          decision: 'changes_requested',
          comments: body.comments?.trim() || body.requestedChanges,
          internalComments: body.internalComments?.trim() || undefined,
          requestedChanges: body.requestedChanges,
          previousStatus: existing.status,
          newStatus: 'draft',
          sourcesVerified: false,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.review_changes_requested',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Requested changes on "${updated.title}"`,
          reason: body.requestedChanges.slice(0, 300),
          previousValues: { status: existing.status, version: existing.version },
          newValues: { status: 'draft', version: updated.version },
          requestId,
        });

        await notifyUsers(
          [updated.authorId],
          'Changes requested on your article',
          `A reviewer requested updates on "${updated.title}": ${body.requestedChanges.slice(0, 220)}`
        );

        sendSuccess(res, 200, { article: updated, review });
      } catch (err) {
        next(err);
      }
    }
  );

  // Return to editor without deleting review history
  router.post(
    '/articles/:id/review/return-to-editor',
    requirePermission('info_cms:review'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsReviewReturnToEditorSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as { expectedLockVersion: number; reason: string };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');
        if (existing.authorId === auth.uid) {
          throw new ForbiddenError('Authors cannot return their own review submissions.');
        }
        if (existing.status !== 'submitted' && existing.status !== 'under_review') {
          throw new ConflictError(
            `Only submitted or under-review articles can be returned to the editor (current status: ${existing.status}).`
          );
        }

        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another session. Reload before returning it to the editor.'
          );
        }

        const now = new Date().toISOString();
        const updated: InformationArticleRecord = {
          ...existing,
          status: 'draft',
          approvalStatus: 'pending',
          requestedChanges: body.reason,
          lastReviewedAt: now,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };
        await store.set('informationArticles', updated.id, updated);

        const review = await recordReviewDecision({
          articleId: updated.id,
          articleVersion: updated.version,
          authorId: updated.authorId,
          reviewerId: auth.uid,
          decision: 'changes_requested',
          comments: `Returned to editor: ${body.reason}`,
          requestedChanges: body.reason,
          previousStatus: existing.status,
          newStatus: 'draft',
          sourcesVerified: false,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.review_returned_to_editor',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Returned "${updated.title}" to editor`,
          reason: body.reason,
          previousValues: { status: existing.status },
          newValues: { status: 'draft' },
          requestId,
        });

        await notifyUsers(
          [updated.authorId],
          'Article returned to draft',
          `"${updated.title}" was returned to you for editing: ${body.reason.slice(0, 220)}`
        );

        sendSuccess(res, 200, { article: updated, review });
      } catch (err) {
        next(err);
      }
    }
  );

  // Approve article (requires all 9 mandatory checklist items, independent reviewer, optimistic lock)
  router.post(
    '/articles/:id/approve',
    requirePermission('info_cms:approve'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsReviewApproveSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          expectedLockVersion: number;
          expectedVersion: number;
          checklist: CmsReviewChecklist;
          comments?: string;
          internalComments?: string;
          lastVerifiedDateConfirmed?: string;
        };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');

        if (existing.authorId === auth.uid) {
          await recordCmsAudit({
            actorUid: auth.uid,
            actorRole: auth.role,
            action: 'cms.article_self_approval_denied',
            resourceType: 'article',
            resourceId: existing.id,
            outcome: 'denied',
            summary: `Blocked self-approval attempt on "${existing.title}"`,
            requestId,
          });
          throw new ForbiddenError('Authors cannot approve their own content.');
        }

        if (existing.status !== 'submitted' && existing.status !== 'under_review') {
          throw new ConflictError(
            `Only submitted or under-review articles can be approved (current status: ${existing.status}).`
          );
        }

        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another session or reviewer. Reload before approving.'
          );
        }
        if (body.expectedVersion !== existing.version) {
          throw new ConflictError(
            'The article version changed while reviewing. Reload and review the latest version before approving.'
          );
        }

        const missingItems = getMissingChecklistItems(body.checklist);
        if (missingItems.length > 0) {
          throw new ValidationError(
            `All mandatory review checklist items must be confirmed before approval (${missingItems.length} incomplete).`
          );
        }

        const now = new Date().toISOString();
        const approvedContentHash = computeArticleContentHash(existing);
        const verifiedDate = body.lastVerifiedDateConfirmed ?? existing.lastVerifiedDate ?? now.slice(0, 10);

        const updated: InformationArticleRecord = {
          ...existing,
          status: 'approved',
          approvalStatus: 'approved',
          reviewerId: auth.uid,
          approvedByUid: auth.uid,
          approvedAt: now,
          approvedVersion: existing.version,
          approvedContentHash,
          approvalChecklist: body.checklist,
          lastVerifiedDate: verifiedDate,
          lastReviewedAt: now,
          rejectionReason: null,
          requestedChanges: null,
          requiresVerification: false,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };
        await store.set('informationArticles', updated.id, updated);

        const review = await recordReviewDecision({
          articleId: updated.id,
          articleVersion: updated.version,
          authorId: updated.authorId,
          reviewerId: auth.uid,
          decision: 'approved',
          comments:
            body.comments?.trim() ||
            'Approved after completing all mandatory review checklist items.',
          internalComments: body.internalComments?.trim() || undefined,
          previousStatus: existing.status,
          newStatus: 'approved',
          checklist: body.checklist,
          sourcesVerified:
            body.checklist.supportedByAuthoritativeSources &&
            body.checklist.officialUrlsCorrectAndRelevant,
          lastVerifiedDateConfirmed: verifiedDate,
        });

        await recordVersionSnapshot({
          article: updated,
          articleId: updated.id,
          versionNumber: updated.version,
          title: updated.title,
          summary: updated.summary,
          previousContent: existing.content,
          updatedContent: updated.content,
          changedFields: ['status', 'approvalStatus', 'approvedContentHash'],
          updatedByUid: auth.uid,
          reviewerUid: auth.uid,
          approvalStatus: 'approved',
          articleStatus: 'approved',
          contentHash: approvedContentHash,
          changeExplanation: `Approved version ${updated.version} for publication`,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.article_approved',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Approved "${updated.title}" (v${updated.version})`,
          previousValues: { status: existing.status, version: existing.version },
          newValues: {
            status: 'approved',
            approvedVersion: updated.version,
            approvedContentHash,
          },
          requestId,
        });

        await notifyUsers(
          [updated.authorId],
          'Article approved',
          `"${updated.title}" (v${updated.version}) has been approved and is awaiting publication.`
        );
        await notifyRoles(
          ['admin', 'super_admin'],
          'Approved article ready to publish',
          `"${updated.title}" (v${updated.version}) has been approved and is ready for publication.`,
          auth.uid
        );

        sendSuccess(res, 200, { article: updated, review });
      } catch (err) {
        next(err);
      }
    }
  );

  // Reject article (mandatory rejection reason, preserves version snapshot & history)
  router.post(
    '/articles/:id/reject',
    requirePermission('info_cms:approve'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsReviewRejectSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          expectedLockVersion: number;
          rejectionReason: string;
          comments?: string;
          internalComments?: string;
        };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');
        if (existing.authorId === auth.uid) {
          throw new ForbiddenError('Authors cannot reject their own submissions.');
        }
        if (existing.status !== 'submitted' && existing.status !== 'under_review') {
          throw new ConflictError(
            `Only submitted or under-review articles can be rejected (current status: ${existing.status}).`
          );
        }

        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another session or reviewer. Reload before rejecting.'
          );
        }

        const now = new Date().toISOString();
        const updated: InformationArticleRecord = {
          ...existing,
          status: 'rejected',
          approvalStatus: 'rejected',
          reviewerId: auth.uid,
          rejectedByUid: auth.uid,
          rejectedAt: now,
          rejectionReason: body.rejectionReason,
          approvedByUid: null,
          approvedAt: null,
          approvedVersion: null,
          approvedContentHash: null,
          approvalChecklist: null,
          lastReviewedAt: now,
          requiresVerification: true,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };
        await store.set('informationArticles', updated.id, updated);

        const review = await recordReviewDecision({
          articleId: updated.id,
          articleVersion: updated.version,
          authorId: updated.authorId,
          reviewerId: auth.uid,
          decision: 'rejected',
          comments: body.comments?.trim() || body.rejectionReason,
          internalComments: body.internalComments?.trim() || undefined,
          rejectionReason: body.rejectionReason,
          previousStatus: existing.status,
          newStatus: 'rejected',
          sourcesVerified: false,
        });

        await recordVersionSnapshot({
          article: updated,
          articleId: updated.id,
          versionNumber: updated.version,
          title: updated.title,
          summary: updated.summary,
          previousContent: existing.content,
          updatedContent: updated.content,
          changedFields: ['status', 'approvalStatus', 'rejectionReason'],
          updatedByUid: auth.uid,
          reviewerUid: auth.uid,
          approvalStatus: 'rejected',
          articleStatus: 'rejected',
          contentHash: computeArticleContentHash(updated),
          changeExplanation: `Rejected: ${body.rejectionReason.slice(0, 200)}`,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.article_rejected',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Rejected "${updated.title}"`,
          reason: body.rejectionReason,
          previousValues: { status: existing.status, version: existing.version },
          newValues: { status: 'rejected', version: updated.version },
          requestId,
        });

        await notifyUsers(
          [updated.authorId],
          'Article rejected',
          `"${updated.title}" was rejected: ${body.rejectionReason.slice(0, 220)}`
        );

        sendSuccess(res, 200, { article: updated, review });
      } catch (err) {
        next(err);
      }
    }
  );

  // Publish approved article (Admins / Super Admins ONLY, verifies content hash & duplicate protection)
  router.post(
    '/articles/:id/publish',
    requirePermission('info_cms:publish'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsArticlePublishSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as {
          expectedLockVersion: number;
          expectedVersion: number;
          changeExplanation?: string;
        };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');

        // Duplicate publication protection
        if (existing.status === 'published') {
          throw new ConflictError('This article is already published.');
        }

        if (existing.status !== 'approved' || existing.approvalStatus !== 'approved') {
          throw new ForbiddenError(
            'Only articles that have passed independent review and are approved can be published.'
          );
        }

        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another session. Reload before publishing.'
          );
        }
        if (body.expectedVersion !== existing.version) {
          throw new ConflictError(
            'The article version does not match the version requested for publication.'
          );
        }

        // Strict integrity verification: detect ANY modification after approval
        const currentHash = computeArticleContentHash(existing);
        if (
          existing.approvedVersion !== existing.version ||
          !existing.approvedContentHash ||
          existing.approvedContentHash !== currentHash
        ) {
          await recordCmsAudit({
            actorUid: auth.uid,
            actorRole: auth.role,
            action: 'cms.article_publish_blocked_modified',
            resourceType: 'article',
            resourceId: existing.id,
            outcome: 'denied',
            summary: `Blocked publication of "${existing.title}" because content changed after approval`,
            requestId,
          });
          throw new ConflictError(
            'This article was modified after approval. It must be re-reviewed and re-approved before it can be published.'
          );
        }

        const now = new Date().toISOString();
        const updated: InformationArticleRecord = {
          ...existing,
          status: 'published',
          publishedAt: now,
          publishedByUid: auth.uid,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };
        await store.set('informationArticles', updated.id, updated);
        invalidatePublicCmsCache();

        const review = await recordReviewDecision({
          articleId: updated.id,
          articleVersion: updated.version,
          authorId: updated.authorId,
          reviewerId: auth.uid,
          decision: 'published',
          comments:
            body.changeExplanation?.trim() ||
            `Published approved version ${updated.version} to the public Information Centre.`,
          previousStatus: existing.status,
          newStatus: 'published',
          sourcesVerified: true,
        });

        await recordVersionSnapshot({
          article: updated,
          articleId: updated.id,
          versionNumber: updated.version,
          title: updated.title,
          summary: updated.summary,
          previousContent: existing.content,
          updatedContent: updated.content,
          changedFields: ['status', 'publishedAt'],
          updatedByUid: auth.uid,
          reviewerUid: updated.approvedByUid ?? auth.uid,
          approvalStatus: 'approved',
          articleStatus: 'published',
          contentHash: currentHash,
          changeExplanation:
            body.changeExplanation?.trim() || `Published approved version ${updated.version}`,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.article_published',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Published "${updated.title}" (v${updated.version})`,
          previousValues: { status: existing.status, version: existing.version },
          newValues: { status: 'published', version: updated.version, publishedAt: now },
          requestId,
        });

        await notifyUsers(
          [updated.authorId],
          'Article published',
          `"${updated.title}" (v${updated.version}) is now live in the Information Centre.`
        );

        sendSuccess(res, 200, { article: updated, review });
      } catch (err) {
        next(err);
      }
    }
  );

  // Archive published or approved article (Admins / Super Admins ONLY)
  router.post(
    '/articles/:id/archive',
    requirePermission('info_cms:archive'),
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(cmsArticleArchiveSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const requestId = String(res.locals.requestId ?? 'unknown');
        const body = req.body as { expectedLockVersion: number; reason: string };

        const existing = await store.get('informationArticles', req.params.id);
        if (!existing) throw new NotFoundError('Article not found.');
        if (existing.status === 'archived') {
          throw new ConflictError('This article is already archived.');
        }

        const currentLock = existing.lockVersion ?? existing.version ?? 1;
        if (body.expectedLockVersion !== currentLock) {
          throw new ConflictError(
            'This article was updated by another session. Reload before archiving.'
          );
        }

        const now = new Date().toISOString();
        const updated: InformationArticleRecord = {
          ...existing,
          status: 'archived',
          archivedAt: now,
          archivedByUid: auth.uid,
          lockVersion: currentLock + 1,
          updatedAt: now,
        };
        await store.set('informationArticles', updated.id, updated);
        invalidatePublicCmsCache();

        const review = await recordReviewDecision({
          articleId: updated.id,
          articleVersion: updated.version,
          authorId: updated.authorId,
          reviewerId: auth.uid,
          decision: 'archived',
          comments: `Archived: ${body.reason}`,
          previousStatus: existing.status,
          newStatus: 'archived',
          sourcesVerified: false,
        });

        await recordCmsAudit({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'cms.article_archived',
          resourceType: 'article',
          resourceId: updated.id,
          outcome: 'success',
          summary: `Archived "${updated.title}"`,
          reason: body.reason,
          previousValues: { status: existing.status },
          newValues: { status: 'archived' },
          requestId,
        });

        sendSuccess(res, 200, { article: updated, review });
      } catch (err) {
        next(err);
      }
    }
  );

  // Immutable protection on review history records
  router.put('/reviews/:id', (_req, _res, next) => {
    next(new ForbiddenError('Review records are immutable and cannot be modified.'));
  });
  router.patch('/reviews/:id', (_req, _res, next) => {
    next(new ForbiddenError('Review records are immutable and cannot be modified.'));
  });
  router.delete('/reviews/:id', (_req, _res, next) => {
    next(new ForbiddenError('Review records are immutable and cannot be deleted.'));
  });

  return router;
}
