import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { auth, db } from '@/src/lib/firebase';
import { BASELINE_INFO_ENTRIES } from '@/src/data/infoCenterBaseline';
import {
  getCmsCapabilities,
  isCmsRole,
  isUserRole,
  type CmsCapabilities,
  type UserRole,
} from '@/shared/rbac/roles';
import {
  CMS_CATEGORIES_TAXONOMY,
  type CmsAdminUserSummary,
  type CmsArticleListFilters,
  type CmsOverviewResponse,
  type CmsReviewChecklist,
  type CmsReviewDashboardCounts,
  type CmsReviewListFilters,
  type CmsReviewPriority,
  type CmsSourceDashboardCounts,
  type CmsSourceListFilters,
  type ContentCategoryRecord,
  type InformationArticleRecord,
  type InformationAuditLogRecord,
  type InformationReviewRecord,
  type InformationVersionRecord,
  type OfficialSourceListItem,
  type OfficialSourceRecord,
  type PublicInformationArticleProjection,
  type PublicOfficialSourceProjection,
  type UrlHealthCheckResult,
} from '@/shared/types/infoCms';
import { computeSourceReviewState, sanitizeRichTextHtml } from '@/shared/utils/richText';

export interface CmsAccessState {
  authorized: boolean;
  role: UserRole | null;
  status: string | null;
  emailVerified: boolean;
  capabilities: CmsCapabilities;
  source: 'backend_api' | 'firestore_client' | 'none';
}

const API_BASE = '/api/v1/admin/information-centre';

async function getIdTokenOrNull(): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken();
  } catch {
    return null;
  }
}

async function fetchCmsApi<T>(
  path: string,
  options?: RequestInit
): Promise<{ ok: true; data: T } | { ok: false; status: number; message: string }> {
  const token = await getIdTokenOrNull();
  if (!token) {
    return { ok: false, status: 401, message: 'Authentication required.' };
  }
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options?.headers ?? {}),
      },
    });
    const json = (await res.json().catch(() => null)) as
      | { data?: T; error?: { message?: string } }
      | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: json?.error?.message ?? 'Request rejected by server.',
      };
    }
    return { ok: true, data: (json?.data ?? null) as T };
  } catch {
    return { ok: false, status: 0, message: 'Backend API unavailable.' };
  }
}

/**
 * Resolves CMS role using backend API first (when Admin Firestore is enabled),
 * otherwise falls back strictly to Firestore userRoles/{uid} -> users/{uid} reads
 * (enforced by Firestore Security Rules — never trusts client claims).
 */
export async function checkCmsAccess(): Promise<CmsAccessState> {
  const user = auth.currentUser;
  if (!user) {
    return {
      authorized: false,
      role: null,
      status: null,
      emailVerified: false,
      capabilities: getCmsCapabilities(null),
      source: 'none',
    };
  }

  // 1) Try authoritative server endpoint when backend Firestore is configured
  const apiRes = await fetchCmsApi<{
    uid: string;
    role: string;
    emailVerified: boolean;
    capabilities: CmsCapabilities;
  }>('/permissions');

  if (apiRes.ok && apiRes.data && isUserRole(apiRes.data.role)) {
    const authorized = Boolean(apiRes.data.emailVerified && isCmsRole(apiRes.data.role));
    return {
      authorized,
      role: apiRes.data.role,
      status: 'active',
      emailVerified: Boolean(apiRes.data.emailVerified),
      capabilities: apiRes.data.capabilities,
      source: 'backend_api',
    };
  }

  // If the server explicitly rejected with 403, fail closed immediately
  if (!apiRes.ok && apiRes.status === 403) {
    return {
      authorized: false,
      role: null,
      status: null,
      emailVerified: Boolean(user.emailVerified),
      capabilities: getCmsCapabilities(null),
      source: 'backend_api',
    };
  }

  // 2) Client-side Firestore fallback (mirrors firestore.rules precedence)
  try {
    const userSnap = await getDoc(doc(db, 'users', user.uid));
    if (!userSnap.exists()) {
      return {
        authorized: false,
        role: null,
        status: null,
        emailVerified: Boolean(user.emailVerified),
        capabilities: getCmsCapabilities(null),
        source: 'firestore_client',
      };
    }

    const userData = userSnap.data() as Record<string, unknown>;
    const status = typeof userData.status === 'string' ? userData.status : 'active';
    let rawRole = typeof userData.role === 'string' ? userData.role : 'traveller';

    try {
      const roleSnap = await getDoc(doc(db, 'userRoles', user.uid));
      if (roleSnap.exists()) {
        const roleData = roleSnap.data() as Record<string, unknown>;
        if (typeof roleData.role === 'string') {
          rawRole = roleData.role;
        }
      }
    } catch {
      // Optional separated role document may not exist for legacy fixtures
    }

    const role = isUserRole(rawRole) ? rawRole : 'traveller';
    const isActive = status === 'active';
    const isVerified = Boolean(user.emailVerified);
    const authorized = isActive && isVerified && isCmsRole(role);

    return {
      authorized,
      role,
      status,
      emailVerified: isVerified,
      capabilities: authorized ? getCmsCapabilities(role) : getCmsCapabilities(null),
      source: 'firestore_client',
    };
  } catch {
    return {
      authorized: false,
      role: null,
      status: null,
      emailVerified: Boolean(user.emailVerified),
      capabilities: getCmsCapabilities(null),
      source: 'firestore_client',
    };
  }
}

async function safeCount(
  colName: string,
  ...constraints: Parameters<typeof query>[1][]
): Promise<{ count: number; ok: boolean }> {
  try {
    const q = query(collection(db, colName), ...constraints);
    const snap = await getCountFromServer(q);
    return { count: Number(snap.data().count ?? 0), ok: true };
  } catch {
    return { count: 0, ok: false };
  }
}

/**
 * Loads real dashboard metrics from the backend API or bounded Firestore queries.
 * NEVER fabricates counts — returns honest 0s and indicates when new Phase 3 rules
 * are still pending deployment.
 */
export async function loadCmsOverview(role: UserRole): Promise<CmsOverviewResponse> {
  // Always read legacy published counts safely so admins see existing content status
  const [legacyVisa, legacyCustoms] = await Promise.all([
    safeCount('visaContent', where('status', '==', 'published')),
    safeCount('customsContent', where('status', '==', 'published')),
  ]);

  const legacyCounts = {
    visaContentPublished: legacyVisa.count,
    customsContentPublished: legacyCustoms.count,
    baselineEntries: BASELINE_INFO_ENTRIES.length,
  };

  // Prefer backend API when available
  const apiRes = await fetchCmsApi<CmsOverviewResponse>('/overview');
  if (apiRes.ok && apiRes.data) {
    return { ...apiRes.data, legacyCounts };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const caps = getCmsCapabilities(role);

  const [
    publishedRes,
    draftRes,
    submittedRes,
    underReviewRes,
    rejectedRes,
    needsVerifyRes,
    overdueRes,
    brokenRes,
  ] = await Promise.all([
    safeCount('informationArticles', where('status', '==', 'published')),
    safeCount('informationArticles', where('status', '==', 'draft')),
    safeCount('informationArticles', where('status', '==', 'submitted')),
    safeCount('informationArticles', where('status', '==', 'under_review')),
    safeCount('informationArticles', where('status', '==', 'rejected')),
    safeCount('informationArticles', where('requiresVerification', '==', true)),
    safeCount('informationArticles', where('nextReviewDate', '<', todayIso)),
    safeCount('officialSources', where('verificationStatus', '==', 'broken')),
  ]);

  const anyOk =
    publishedRes.ok ||
    draftRes.ok ||
    submittedRes.ok ||
    underReviewRes.ok ||
    rejectedRes.ok ||
    needsVerifyRes.ok ||
    overdueRes.ok ||
    brokenRes.ok;

  let recentArticles: CmsOverviewResponse['recentArticles'] = [];
  if (anyOk) {
    try {
      const recentQ = query(
        collection(db, 'informationArticles'),
        orderBy('updatedAt', 'desc'),
        limit(8)
      );
      const snap = await getDocs(recentQ);
      recentArticles = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          title: String(raw.title ?? 'Untitled Article'),
          category: String(raw.category ?? 'visa_overview') as CmsOverviewResponse['recentArticles'][number]['category'],
          status: String(raw.status ?? 'draft') as CmsOverviewResponse['recentArticles'][number]['status'],
          approvalStatus: String(raw.approvalStatus ?? 'pending') as CmsOverviewResponse['recentArticles'][number]['approvalStatus'],
          authorId: String(raw.authorId ?? ''),
          reviewerId: typeof raw.reviewerId === 'string' ? raw.reviewerId : null,
          lastVerifiedDate: typeof raw.lastVerifiedDate === 'string' ? raw.lastVerifiedDate : undefined,
          nextReviewDate: typeof raw.nextReviewDate === 'string' ? raw.nextReviewDate : undefined,
          updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
        };
      });
    } catch {
      recentArticles = [];
    }
  }

  let recentActivity: InformationAuditLogRecord[] = [];
  if (caps.canViewAuditLogs) {
    try {
      const actQ = query(
        collection(db, 'informationAuditLogs'),
        orderBy('createdAt', 'desc'),
        limit(10)
      );
      const snap = await getDocs(actQ);
      recentActivity = snap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          actorUid: String(raw.actorUid ?? ''),
          actorRole: String(raw.actorRole ?? ''),
          action: String(raw.action ?? ''),
          resourceType: String(raw.resourceType ?? 'article') as InformationAuditLogRecord['resourceType'],
          resourceId: String(raw.resourceId ?? ''),
          outcome: String(raw.outcome ?? 'success') as InformationAuditLogRecord['outcome'],
          summary: typeof raw.summary === 'string' ? raw.summary : undefined,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
        };
      });
    } catch {
      recentActivity = [];
    }
  }

  return {
    counts: {
      publishedArticles: publishedRes.count,
      draftArticles: draftRes.count,
      pendingReviews: submittedRes.count + underReviewRes.count,
      rejectedSubmissions: rejectedRes.count,
      requiringVerification: needsVerifyRes.count,
      overdueReviews: overdueRes.count,
      brokenOfficialLinks: brokenRes.count,
    },
    recentArticles,
    recentActivity,
    legacyCounts,
    dataSource: 'firestore_client',
    rulesStatus: anyOk ? 'ready' : 'pending_deployment',
    generatedAt: new Date().toISOString(),
  };
}

export async function loadCmsCategories(): Promise<{
  items: ContentCategoryRecord[];
  taxonomy: typeof CMS_CATEGORIES_TAXONOMY;
}> {
  const apiRes = await fetchCmsApi<{
    items: ContentCategoryRecord[];
    taxonomy: typeof CMS_CATEGORIES_TAXONOMY;
  }>('/categories?limit=50&sortOrder=asc');

  if (apiRes.ok && apiRes.data) {
    return apiRes.data;
  }

  try {
    const snap = await getDocs(
      query(collection(db, 'contentCategories'), orderBy('sortOrder', 'asc'), limit(50))
    );
    const items = snap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        slug: String(raw.slug ?? d.id) as ContentCategoryRecord['slug'],
        name: String(raw.name ?? d.id),
        description: String(raw.description ?? ''),
        sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : 100,
        active: Boolean(raw.active ?? true),
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      };
    });
    return { items, taxonomy: CMS_CATEGORIES_TAXONOMY };
  } catch {
    return { items: [], taxonomy: CMS_CATEGORIES_TAXONOMY };
  }
}

export async function loadCmsAdminUsers(): Promise<{
  users: CmsAdminUserSummary[];
  available: boolean;
  message?: string;
}> {
  const apiRes = await fetchCmsApi<CmsAdminUserSummary[]>('/admins?limit=50&sortOrder=desc');
  if (apiRes.ok) {
    return { users: Array.isArray(apiRes.data) ? apiRes.data : [], available: true };
  }
  return {
    users: [],
    available: false,
    message:
      apiRes.status === 503
        ? 'Role assignment via server API is disabled in client-SDK-only preview mode. Configure a trusted backend with Admin Firestore enabled to manage roles live.'
        : apiRes.message,
  };
}

export async function updateCmsUserRole(
  userId: string,
  role: UserRole,
  reason: string
): Promise<{ ok: true; user: CmsAdminUserSummary } | { ok: false; message: string }> {
  const apiRes = await fetchCmsApi<CmsAdminUserSummary>(`/admins/${encodeURIComponent(userId)}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role, reason }),
  });
  if (apiRes.ok) {
    return { ok: true, user: apiRes.data };
  }
  return { ok: false, message: apiRes.message };
}

// ============================================================================
// Phase 3.2 — Article Management, Concurrency-Safe Drafts & Public Reader
// ============================================================================

export type CmsApiResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      message: string;
      isConflict?: boolean;
      backendUnavailable?: boolean;
    };

export interface ArticleListResponse {
  items: InformationArticleRecord[];
  nextCursor: string | null;
  hasMore: boolean;
  dataSource: 'backend_api' | 'firestore_client';
  rulesStatus: 'ready' | 'pending_deployment';
}

export interface ArticleCreateInput {
  title: string;
  slug: string;
  summary: string;
  content: string;
  category: InformationArticleRecord['category'];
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
  sourcePublicationDate?: string;
  lastVerifiedDate?: string;
  nextReviewDate?: string;
  reviewFrequency: InformationArticleRecord['reviewFrequency'];
  reviewerId?: string | null;
  internalNotes?: string;
  changeExplanation?: string;
  disclaimer?: string;
}

export interface ArticleUpdateInput extends Partial<ArticleCreateInput> {
  expectedLockVersion: number;
  isAutosave?: boolean;
  status?: 'draft' | 'archived';
}

function mapDocToArticle(id: string, raw: Record<string, unknown>): InformationArticleRecord {
  return {
    id,
    title: String(raw.title ?? 'Untitled Article'),
    slug: String(raw.slug ?? id),
    summary: String(raw.summary ?? ''),
    content: String(raw.content ?? ''),
    category: String(raw.category ?? 'visa_overview') as InformationArticleRecord['category'],
    featuredImageUrl:
      typeof raw.featuredImageUrl === 'string' ? raw.featuredImageUrl : null,
    language: typeof raw.language === 'string' ? raw.language : 'en',
    travellerGroup:
      typeof raw.travellerGroup === 'string' ? raw.travellerGroup : undefined,
    nationalityApplicability: Array.isArray(raw.nationalityApplicability)
      ? raw.nationalityApplicability.map(String)
      : undefined,
    residenceApplicability: Array.isArray(raw.residenceApplicability)
      ? raw.residenceApplicability.map(String)
      : undefined,
    travelPurposeApplicability: Array.isArray(raw.travelPurposeApplicability)
      ? raw.travelPurposeApplicability.map(String)
      : undefined,
    officialSourceAuthority: String(raw.officialSourceAuthority ?? ''),
    officialSourceTitle:
      typeof raw.officialSourceTitle === 'string' ? raw.officialSourceTitle : undefined,
    officialSourceUrl: String(raw.officialSourceUrl ?? ''),
    additionalReferenceUrls: Array.isArray(raw.additionalReferenceUrls)
      ? raw.additionalReferenceUrls.map(String)
      : undefined,
    sourceId: typeof raw.sourceId === 'string' ? raw.sourceId : null,
    linkedSourceIds: Array.isArray(raw.linkedSourceIds)
      ? raw.linkedSourceIds.map(String)
      : undefined,
    sourceVerificationStatus: (
      typeof raw.sourceVerificationStatus === 'string'
        ? raw.sourceVerificationStatus
        : 'unverified'
    ) as InformationArticleRecord['sourceVerificationStatus'],
    sourcePublicationDate:
      typeof raw.sourcePublicationDate === 'string' ? raw.sourcePublicationDate : undefined,
    lastVerifiedDate:
      typeof raw.lastVerifiedDate === 'string' ? raw.lastVerifiedDate : undefined,
    nextReviewDate:
      typeof raw.nextReviewDate === 'string' ? raw.nextReviewDate : undefined,
    reviewFrequency: String(
      raw.reviewFrequency ?? 'quarterly'
    ) as InformationArticleRecord['reviewFrequency'],
    reviewPriority: (typeof raw.reviewPriority === 'string'
      ? raw.reviewPriority
      : 'normal') as InformationArticleRecord['reviewPriority'],
    authorId: String(raw.authorId ?? ''),
    lastModifiedByUid:
      typeof raw.lastModifiedByUid === 'string' ? raw.lastModifiedByUid : undefined,
    reviewerId: typeof raw.reviewerId === 'string' ? raw.reviewerId : null,
    assignedByUid: typeof raw.assignedByUid === 'string' ? raw.assignedByUid : null,
    assignedAt: typeof raw.assignedAt === 'string' ? raw.assignedAt : null,
    status: String(raw.status ?? 'draft') as InformationArticleRecord['status'],
    approvalStatus: String(
      raw.approvalStatus ?? 'pending'
    ) as InformationArticleRecord['approvalStatus'],
    approvedByUid: typeof raw.approvedByUid === 'string' ? raw.approvedByUid : null,
    approvedAt: typeof raw.approvedAt === 'string' ? raw.approvedAt : null,
    approvedVersion: typeof raw.approvedVersion === 'number' ? raw.approvedVersion : null,
    approvedContentHash:
      typeof raw.approvedContentHash === 'string' ? raw.approvedContentHash : null,
    approvalChecklist:
      raw.approvalChecklist && typeof raw.approvalChecklist === 'object'
        ? (raw.approvalChecklist as CmsReviewChecklist)
        : null,
    rejectedByUid: typeof raw.rejectedByUid === 'string' ? raw.rejectedByUid : null,
    rejectedAt: typeof raw.rejectedAt === 'string' ? raw.rejectedAt : null,
    rejectionReason:
      typeof raw.rejectionReason === 'string' ? raw.rejectionReason : null,
    requestedChanges:
      typeof raw.requestedChanges === 'string' ? raw.requestedChanges : null,
    publishedByUid: typeof raw.publishedByUid === 'string' ? raw.publishedByUid : null,
    lastReviewedAt: typeof raw.lastReviewedAt === 'string' ? raw.lastReviewedAt : null,
    reviewStartedAt: typeof raw.reviewStartedAt === 'string' ? raw.reviewStartedAt : null,
    internalNotes:
      typeof raw.internalNotes === 'string' ? raw.internalNotes : undefined,
    changeExplanation:
      typeof raw.changeExplanation === 'string' ? raw.changeExplanation : undefined,
    version: typeof raw.version === 'number' ? raw.version : 1,
    lockVersion: typeof raw.lockVersion === 'number' ? raw.lockVersion : typeof raw.version === 'number' ? raw.version : 1,
    disclaimer: typeof raw.disclaimer === 'string' ? raw.disclaimer : undefined,
    requiresVerification: Boolean(raw.requiresVerification ?? true),
    submittedAt: typeof raw.submittedAt === 'string' ? raw.submittedAt : null,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    publishedAt: typeof raw.publishedAt === 'string' ? raw.publishedAt : null,
    archivedAt: typeof raw.archivedAt === 'string' ? raw.archivedAt : null,
    archivedByUid: typeof raw.archivedByUid === 'string' ? raw.archivedByUid : null,
  };
}

function buildArticleQueryString(filters: CmsArticleListFilters): string {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.category) params.set('category', filters.category);
  if (filters.status) params.set('status', filters.status);
  if (filters.authorId?.trim()) params.set('authorId', filters.authorId.trim());
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (filters.sortOrder) params.set('sortOrder', filters.sortOrder);
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.cursor) params.set('cursor', filters.cursor);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

async function fetchCmsApiWithMeta<T>(
  path: string,
  options?: RequestInit
): Promise<
  | { ok: true; data: T; meta: { nextCursor?: string | null; hasMore?: boolean } }
  | { ok: false; status: number; message: string }
> {
  const token = await getIdTokenOrNull();
  if (!token) {
    return { ok: false, status: 401, message: 'Authentication required.' };
  }
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options?.headers ?? {}),
      },
    });
    const json = (await res.json().catch(() => null)) as
      | {
          data?: T;
          meta?: { nextCursor?: string | null; hasMore?: boolean };
          error?: { message?: string };
        }
      | null;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: json?.error?.message ?? 'Request rejected by server.',
      };
    }
    return {
      ok: true,
      data: (json?.data ?? null) as T,
      meta: json?.meta ?? {},
    };
  } catch {
    return { ok: false, status: 0, message: 'Backend API unavailable.' };
  }
}

export async function listCmsArticles(
  filters: CmsArticleListFilters,
  role: UserRole
): Promise<ArticleListResponse> {
  const apiRes = await fetchCmsApiWithMeta<InformationArticleRecord[]>(
    `/articles${buildArticleQueryString(filters)}`
  );
  if (apiRes.ok) {
    return {
      items: Array.isArray(apiRes.data) ? apiRes.data : [],
      nextCursor: apiRes.meta.nextCursor ?? null,
      hasMore: Boolean(apiRes.meta.hasMore),
      dataSource: 'backend_api',
      rulesStatus: 'ready',
    };
  }

  // Bounded client-side Firestore fallback when backend Admin SDK is disabled in preview
  try {
    const pageLimit = Math.min(Math.max(filters.limit ?? 20, 1), 50);
    const constraints: Parameters<typeof query>[1][] = [];
    if (filters.category) {
      constraints.push(where('category', '==', filters.category));
    }
    if (filters.status) {
      constraints.push(where('status', '==', filters.status));
    }
    if (role === 'content_editor' && auth.currentUser) {
      if (filters.status === 'published') {
        constraints.push(where('approvalStatus', '==', 'approved'));
      } else {
        constraints.push(where('authorId', '==', auth.currentUser.uid));
      }
    } else if (filters.authorId) {
      constraints.push(where('authorId', '==', filters.authorId));
    }
    constraints.push(
      orderBy(filters.sortBy ?? 'updatedAt', filters.sortOrder ?? 'desc'),
      limit(pageLimit)
    );
    const snap = await getDocs(query(collection(db, 'informationArticles'), ...constraints));
    let items = snap.docs.map((d) => mapDocToArticle(d.id, d.data() as Record<string, unknown>));

    if (filters.dateFrom) {
      items = items.filter((a) => a.updatedAt.slice(0, 10) >= filters.dateFrom!);
    }
    if (filters.dateTo) {
      items = items.filter((a) => a.updatedAt.slice(0, 10) <= filters.dateTo!);
    }
    if (filters.q?.trim()) {
      const term = filters.q.trim().toLowerCase();
      items = items.filter(
        (a) =>
          a.title.toLowerCase().includes(term) ||
          a.slug.toLowerCase().includes(term) ||
          a.summary.toLowerCase().includes(term) ||
          a.officialSourceAuthority.toLowerCase().includes(term)
      );
    }

    return {
      items,
      nextCursor: null,
      hasMore: false,
      dataSource: 'firestore_client',
      rulesStatus: 'ready',
    };
  } catch {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      dataSource: 'firestore_client',
      rulesStatus: 'pending_deployment',
    };
  }
}

export async function getCmsArticle(
  articleId: string
): Promise<CmsApiResult<InformationArticleRecord>> {
  const apiRes = await fetchCmsApi<InformationArticleRecord>(
    `/articles/${encodeURIComponent(articleId)}`
  );
  if (apiRes.ok) {
    return { ok: true, data: apiRes.data };
  }
  if (apiRes.status !== 503 && apiRes.status !== 0) {
    return { ok: false, status: apiRes.status, message: apiRes.message };
  }
  try {
    const snap = await getDoc(doc(db, 'informationArticles', articleId));
    if (!snap.exists()) {
      return { ok: false, status: 404, message: 'Article not found.' };
    }
    return {
      ok: true,
      data: mapDocToArticle(snap.id, snap.data() as Record<string, unknown>),
    };
  } catch {
    return {
      ok: false,
      status: 503,
      message:
        'Article API is not enabled in this client-only preview runtime and Phase 3 Firestore rules are pending deployment.',
      backendUnavailable: true,
    };
  }
}

export async function createCmsArticle(
  input: ArticleCreateInput
): Promise<CmsApiResult<InformationArticleRecord>> {
  const apiRes = await fetchCmsApi<InformationArticleRecord>('/articles', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (apiRes.ok) {
    return { ok: true, data: apiRes.data };
  }
  return {
    ok: false,
    status: apiRes.status,
    message:
      apiRes.status === 503
        ? 'Saving articles to the server requires a trusted backend with Admin Firestore enabled. Your draft is safely preserved locally in this browser.'
        : apiRes.message,
    isConflict: apiRes.status === 409,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function updateCmsArticle(
  articleId: string,
  input: ArticleUpdateInput
): Promise<CmsApiResult<InformationArticleRecord>> {
  const apiRes = await fetchCmsApi<InformationArticleRecord>(
    `/articles/${encodeURIComponent(articleId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    }
  );
  if (apiRes.ok) {
    return { ok: true, data: apiRes.data };
  }
  return {
    ok: false,
    status: apiRes.status,
    message:
      apiRes.status === 503
        ? 'Server-side saving is unavailable in client-only preview mode. Your edits remain safely saved in local recovery storage.'
        : apiRes.message,
    isConflict: apiRes.status === 409,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function submitCmsArticleForReview(
  articleId: string,
  expectedLockVersion: number,
  changeExplanation?: string
): Promise<CmsApiResult<InformationArticleRecord>> {
  const apiRes = await fetchCmsApi<InformationArticleRecord>(
    `/articles/${encodeURIComponent(articleId)}/submit`,
    {
      method: 'POST',
      body: JSON.stringify({
        expectedLockVersion,
        ...(changeExplanation?.trim() ? { changeExplanation: changeExplanation.trim() } : {}),
      }),
    }
  );
  if (apiRes.ok) {
    return { ok: true, data: apiRes.data };
  }
  return {
    ok: false,
    status: apiRes.status,
    message:
      apiRes.status === 503
        ? 'Submitting for review requires a trusted backend with Admin Firestore enabled.'
        : apiRes.message,
    isConflict: apiRes.status === 409,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function getCmsArticleVersions(
  articleId: string
): Promise<InformationVersionRecord[]> {
  const apiRes = await fetchCmsApi<InformationVersionRecord[]>(
    `/articles/${encodeURIComponent(articleId)}/versions?limit=20&sortOrder=desc`
  );
  if (apiRes.ok && Array.isArray(apiRes.data)) {
    return apiRes.data;
  }
  return [];
}

export async function updateCmsCategory(
  slug: string,
  patch: Partial<Pick<ContentCategoryRecord, 'name' | 'description' | 'sortOrder' | 'active'>>
): Promise<CmsApiResult<ContentCategoryRecord>> {
  const apiRes = await fetchCmsApi<ContentCategoryRecord>(
    `/categories/${encodeURIComponent(slug)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  if (apiRes.ok) {
    return { ok: true, data: apiRes.data };
  }
  return {
    ok: false,
    status: apiRes.status,
    message: apiRes.message,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

/**
 * Public read-only helper prepared for integrating approved & published CMS articles
 * with TravellerInfoCenter without ever exposing drafts or internal notes.
 */
export async function listPublishedCmsArticles(
  category?: InformationArticleRecord['category']
): Promise<PublicInformationArticleProjection[]> {
  try {
    const qs = category ? `?category=${encodeURIComponent(category)}&limit=50` : '?limit=50';
    const res = await fetch(`/api/v1/information-centre/published${qs}`);
    if (res.ok) {
      const json = (await res.json()) as { data?: PublicInformationArticleProjection[] };
      if (Array.isArray(json.data)) {
        return json.data;
      }
    }
  } catch {
    // Fall through to bounded Firestore read
  }
  try {
    const constraints: Parameters<typeof query>[1][] = [
      where('status', '==', 'published'),
      where('approvalStatus', '==', 'approved'),
    ];
    if (category) constraints.push(where('category', '==', category));
    constraints.push(orderBy('updatedAt', 'desc'), limit(25));
    const snap = await getDocs(query(collection(db, 'informationArticles'), ...constraints));
    return snap.docs.map((d) => {
      const a = mapDocToArticle(d.id, d.data() as Record<string, unknown>);
      return {
        id: a.id,
        title: a.title,
        slug: a.slug,
        summary: a.summary,
        content: sanitizeRichTextHtml(a.content),
        category: a.category,
        featuredImageUrl: a.featuredImageUrl ?? null,
        language: a.language ?? 'en',
        travellerGroup: a.travellerGroup,
        nationalityApplicability: a.nationalityApplicability,
        residenceApplicability: a.residenceApplicability,
        travelPurposeApplicability: a.travelPurposeApplicability,
        officialSourceAuthority: a.officialSourceAuthority,
        officialSourceTitle: a.officialSourceTitle,
        officialSourceUrl: a.officialSourceUrl,
        additionalReferenceUrls: a.additionalReferenceUrls,
        sourceVerificationStatus: a.sourceVerificationStatus ?? 'unverified',
        sourcePublicationDate: a.sourcePublicationDate,
        lastVerifiedDate: a.lastVerifiedDate,
        disclaimer:
          a.disclaimer ??
          'India Visit is an independent private platform and does not issue visas or guarantee approval.',
        status: a.status,
        approvalStatus: a.approvalStatus,
        publishedAt: a.publishedAt ?? null,
        updatedAt: a.updatedAt,
      };
    });
  } catch {
    return [];
  }
}

// Local browser draft recovery (prevents losing unsaved editorial work on reload/crash)
const DRAFT_KEY_PREFIX = 'india-visit:cms-article-draft:v1:';

export interface StoredLocalArticleDraft<T = Record<string, unknown>> {
  savedAt: string;
  baseLockVersion: number | null;
  form: T;
}

function draftKey(uid: string, articleKey: string): string {
  return `${DRAFT_KEY_PREFIX}${uid}:${articleKey}`;
}

export function saveLocalArticleDraft<T>(
  uid: string,
  articleKey: string,
  form: T,
  baseLockVersion: number | null
): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    const payload: StoredLocalArticleDraft<T> = {
      savedAt: new Date().toISOString(),
      baseLockVersion,
      form,
    };
    window.localStorage.setItem(draftKey(uid, articleKey), JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadLocalArticleDraft<T>(
  uid: string,
  articleKey: string
): StoredLocalArticleDraft<T> | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(draftKey(uid, articleKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredLocalArticleDraft<T>;
    if (!parsed || typeof parsed !== 'object' || !parsed.savedAt || !parsed.form) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearLocalArticleDraft(uid: string, articleKey: string): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.removeItem(draftKey(uid, articleKey));
  } catch {
    // Ignore
  }
}

// ============================================================================
// Phase 3.3 — Official Source Registry & Verification Management API
// ============================================================================

export interface SourceListResponse {
  items: OfficialSourceListItem[];
  nextCursor: string | null;
  hasMore: boolean;
  dataSource: 'backend_api' | 'firestore_client';
  rulesStatus: 'ready' | 'pending_deployment';
}

export interface SourceCreateInput {
  authorityName: string;
  resourceTitle: string;
  officialUrl: string;
  additionalReferenceUrls?: string[];
  category: OfficialSourceRecord['category'];
  description: string;
  applicability?: string;
  applicabilityTags?: string[];
  reviewFrequency: NonNullable<OfficialSourceRecord['reviewFrequency']>;
  nextVerificationDate?: string;
  assignedAdminUid?: string | null;
  investigationNotes?: string;
}

export interface SourceUpdateInput extends Partial<SourceCreateInput> {
  expectedLockVersion?: number;
  reason?: string;
}

export interface SourceVerifyInput {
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
}

export interface SourceScheduleInput {
  reviewFrequency: NonNullable<OfficialSourceRecord['reviewFrequency']>;
  nextVerificationDate?: string;
  assignedAdminUid?: string | null;
  reason?: string;
}

export interface SourceDetailResponse {
  source: OfficialSourceListItem;
  linkedArticles: Array<{
    id: string;
    title: string;
    category: InformationArticleRecord['category'];
    status: InformationArticleRecord['status'];
    approvalStatus: InformationArticleRecord['approvalStatus'];
    updatedAt: string;
  }>;
}

function mapDocToOfficialSource(id: string, raw: Record<string, unknown>): OfficialSourceListItem {
  const base: OfficialSourceRecord = {
    id,
    authorityName: String(raw.authorityName ?? ''),
    resourceTitle: String(raw.resourceTitle ?? ''),
    officialUrl: String(raw.officialUrl ?? ''),
    additionalReferenceUrls: Array.isArray(raw.additionalReferenceUrls)
      ? raw.additionalReferenceUrls.map(String)
      : undefined,
    sourceDomain: String(raw.sourceDomain ?? ''),
    isGovernmentDomain: Boolean(raw.isGovernmentDomain),
    category: String(raw.category ?? 'government_resources') as OfficialSourceRecord['category'],
    description: String(raw.description ?? ''),
    applicability: typeof raw.applicability === 'string' ? raw.applicability : undefined,
    applicabilityTags: Array.isArray(raw.applicabilityTags)
      ? raw.applicabilityTags.map(String)
      : undefined,
    reviewFrequency: (typeof raw.reviewFrequency === 'string'
      ? raw.reviewFrequency
      : 'quarterly') as OfficialSourceRecord['reviewFrequency'],
    lastCheckedDate: typeof raw.lastCheckedDate === 'string' ? raw.lastCheckedDate : undefined,
    lastSuccessfulCheck:
      typeof raw.lastSuccessfulCheck === 'string' ? raw.lastSuccessfulCheck : undefined,
    lastFailedCheck: typeof raw.lastFailedCheck === 'string' ? raw.lastFailedCheck : undefined,
    lastVerifiedDate: typeof raw.lastVerifiedDate === 'string' ? raw.lastVerifiedDate : undefined,
    lastVerifiedAt: typeof raw.lastVerifiedAt === 'string' ? raw.lastVerifiedAt : undefined,
    lastHttpStatus: typeof raw.lastHttpStatus === 'number' ? raw.lastHttpStatus : null,
    lastRedirectUrl: typeof raw.lastRedirectUrl === 'string' ? raw.lastRedirectUrl : null,
    lastCheckError: typeof raw.lastCheckError === 'string' ? raw.lastCheckError : null,
    requiresManualInvestigation: Boolean(raw.requiresManualInvestigation),
    manualCheckReason: typeof raw.manualCheckReason === 'string' ? raw.manualCheckReason : null,
    nextVerificationDate:
      typeof raw.nextVerificationDate === 'string' ? raw.nextVerificationDate : undefined,
    verificationStatus: String(
      raw.verificationStatus ?? 'unverified'
    ) as OfficialSourceRecord['verificationStatus'],
    assignedAdminUid: typeof raw.assignedAdminUid === 'string' ? raw.assignedAdminUid : null,
    verifiedByUid: typeof raw.verifiedByUid === 'string' ? raw.verifiedByUid : null,
    investigationNotes:
      typeof raw.investigationNotes === 'string' ? raw.investigationNotes : undefined,
    archivedAt: typeof raw.archivedAt === 'string' ? raw.archivedAt : null,
    archivedByUid: typeof raw.archivedByUid === 'string' ? raw.archivedByUid : null,
    lockVersion: typeof raw.lockVersion === 'number' ? raw.lockVersion : 1,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
  };
  return {
    ...base,
    reviewState: computeSourceReviewState(base),
    linkedArticleCount: 0,
  };
}

function buildSourceQueryString(filters: CmsSourceListFilters): string {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.authorityName) params.set('authorityName', filters.authorityName);
  if (filters.category) params.set('category', filters.category);
  if (filters.verificationStatus) params.set('verificationStatus', filters.verificationStatus);
  if (filters.assignedAdminUid?.trim()) params.set('assignedAdminUid', filters.assignedAdminUid.trim());
  if (filters.reviewState) params.set('reviewState', filters.reviewState);
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (filters.sortOrder) params.set('sortOrder', filters.sortOrder);
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.cursor) params.set('cursor', filters.cursor);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function loadCmsSourcesOverview(): Promise<{
  counts: CmsSourceDashboardCounts;
  dataSource: 'backend_api' | 'firestore_client';
  rulesStatus: 'ready' | 'pending_deployment';
}> {
  const apiRes = await fetchCmsApi<{ counts: CmsSourceDashboardCounts }>('/sources/overview');
  if (apiRes.ok && apiRes.data?.counts) {
    return {
      counts: apiRes.data.counts,
      dataSource: 'backend_api',
      rulesStatus: 'ready',
    };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const dueSoonIso = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [
    totalRes,
    verifiedRes,
    unverifiedRes,
    pendingRes,
    needsReviewRes,
    brokenRes,
    inaccessibleRes,
    archivedRes,
    overdueRes,
    dueSoonRes,
  ] = await Promise.all([
    safeCount('officialSources'),
    safeCount('officialSources', where('verificationStatus', '==', 'verified')),
    safeCount('officialSources', where('verificationStatus', '==', 'unverified')),
    safeCount('officialSources', where('verificationStatus', '==', 'pending_verification')),
    safeCount('officialSources', where('verificationStatus', '==', 'needs_review')),
    safeCount('officialSources', where('verificationStatus', '==', 'broken')),
    safeCount('officialSources', where('verificationStatus', '==', 'inaccessible')),
    safeCount('officialSources', where('verificationStatus', '==', 'archived')),
    safeCount('officialSources', where('nextVerificationDate', '<', todayIso)),
    safeCount(
      'officialSources',
      where('nextVerificationDate', '>=', todayIso),
      where('nextVerificationDate', '<=', dueSoonIso)
    ),
  ]);

  const anyOk = totalRes.ok || verifiedRes.ok || unverifiedRes.ok;

  return {
    counts: {
      totalSources: totalRes.count,
      verifiedSources: verifiedRes.count,
      pendingVerification: unverifiedRes.count + pendingRes.count,
      dueForReview: dueSoonRes.count,
      overdueReviews: overdueRes.count,
      brokenOrInaccessible: brokenRes.count + inaccessibleRes.count,
      requiringManualInvestigation: needsReviewRes.count,
      archivedSources: archivedRes.count,
    },
    dataSource: 'firestore_client',
    rulesStatus: anyOk ? 'ready' : 'pending_deployment',
  };
}

export async function listCmsSources(filters: CmsSourceListFilters): Promise<SourceListResponse> {
  const apiRes = await fetchCmsApiWithMeta<OfficialSourceListItem[]>(
    `/sources${buildSourceQueryString(filters)}`
  );
  if (apiRes.ok) {
    return {
      items: Array.isArray(apiRes.data) ? apiRes.data : [],
      nextCursor: apiRes.meta.nextCursor ?? null,
      hasMore: Boolean(apiRes.meta.hasMore),
      dataSource: 'backend_api',
      rulesStatus: 'ready',
    };
  }

  try {
    const pageLimit = Math.min(Math.max(filters.limit ?? 20, 1), 50);
    const constraints: Parameters<typeof query>[1][] = [];
    if (filters.authorityName) constraints.push(where('authorityName', '==', filters.authorityName));
    if (filters.category) constraints.push(where('category', '==', filters.category));
    if (filters.verificationStatus) {
      constraints.push(where('verificationStatus', '==', filters.verificationStatus));
    }
    constraints.push(orderBy(filters.sortBy ?? 'updatedAt', filters.sortOrder ?? 'desc'), limit(pageLimit));

    const snap = await getDocs(query(collection(db, 'officialSources'), ...constraints));
    let items = snap.docs.map((d) => mapDocToOfficialSource(d.id, d.data() as Record<string, unknown>));

    if (filters.reviewState) {
      items = items.filter((s) => s.reviewState === filters.reviewState);
    }
    if (filters.q?.trim()) {
      const term = filters.q.trim().toLowerCase();
      items = items.filter(
        (s) =>
          s.resourceTitle.toLowerCase().includes(term) ||
          s.authorityName.toLowerCase().includes(term) ||
          s.sourceDomain.toLowerCase().includes(term) ||
          s.officialUrl.toLowerCase().includes(term)
      );
    }

    return {
      items,
      nextCursor: null,
      hasMore: false,
      dataSource: 'firestore_client',
      rulesStatus: 'ready',
    };
  } catch {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      dataSource: 'firestore_client',
      rulesStatus: 'pending_deployment',
    };
  }
}

export async function getCmsSourceDetail(
  sourceId: string
): Promise<CmsApiResult<SourceDetailResponse>> {
  const apiRes = await fetchCmsApi<SourceDetailResponse>(
    `/sources/${encodeURIComponent(sourceId)}`
  );
  if (apiRes.ok) {
    return { ok: true, data: apiRes.data };
  }
  if (apiRes.status !== 503 && apiRes.status !== 0) {
    return { ok: false, status: apiRes.status, message: apiRes.message };
  }
  try {
    const snap = await getDoc(doc(db, 'officialSources', sourceId));
    if (!snap.exists()) {
      return { ok: false, status: 404, message: 'Official source not found.' };
    }
    return {
      ok: true,
      data: {
        source: mapDocToOfficialSource(snap.id, snap.data() as Record<string, unknown>),
        linkedArticles: [],
      },
    };
  } catch {
    return {
      ok: false,
      status: 503,
      message: 'Official Source Registry API requires a trusted backend with Admin Firestore enabled.',
      backendUnavailable: true,
    };
  }
}

export async function createCmsSource(
  input: SourceCreateInput
): Promise<CmsApiResult<OfficialSourceListItem>> {
  const apiRes = await fetchCmsApi<OfficialSourceListItem>('/sources', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message:
      apiRes.status === 503
        ? 'Registering official sources requires a trusted backend with Admin Firestore enabled.'
        : apiRes.message,
    isConflict: apiRes.status === 409,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function updateCmsSource(
  sourceId: string,
  input: SourceUpdateInput
): Promise<CmsApiResult<OfficialSourceListItem>> {
  const apiRes = await fetchCmsApi<OfficialSourceListItem>(
    `/sources/${encodeURIComponent(sourceId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message: apiRes.message,
    isConflict: apiRes.status === 409,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function verifyCmsSource(
  sourceId: string,
  input: SourceVerifyInput
): Promise<CmsApiResult<OfficialSourceListItem>> {
  const apiRes = await fetchCmsApi<OfficialSourceListItem>(
    `/sources/${encodeURIComponent(sourceId)}/verify`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message: apiRes.message,
    isConflict: apiRes.status === 409,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function updateCmsSourceSchedule(
  sourceId: string,
  input: SourceScheduleInput
): Promise<CmsApiResult<OfficialSourceListItem>> {
  const apiRes = await fetchCmsApi<OfficialSourceListItem>(
    `/sources/${encodeURIComponent(sourceId)}/schedule`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message: apiRes.message,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function recheckCmsSourceUrl(
  sourceId: string
): Promise<CmsApiResult<{ source: OfficialSourceListItem; checkResult: UrlHealthCheckResult }>> {
  const apiRes = await fetchCmsApi<{
    source: OfficialSourceListItem;
    checkResult: UrlHealthCheckResult;
  }>(`/sources/${encodeURIComponent(sourceId)}/recheck`, { method: 'POST' });
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message:
      apiRes.status === 503
        ? 'Automated URL checks run on the backend server to prevent unsafe requests. Enable the trusted backend API to recheck links.'
        : apiRes.message,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function archiveCmsSource(
  sourceId: string,
  reason: string
): Promise<CmsApiResult<OfficialSourceListItem>> {
  const apiRes = await fetchCmsApi<OfficialSourceListItem>(
    `/sources/${encodeURIComponent(sourceId)}/archive`,
    { method: 'POST', body: JSON.stringify({ reason }) }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message: apiRes.message,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function restoreCmsSource(
  sourceId: string,
  reason: string
): Promise<CmsApiResult<OfficialSourceListItem>> {
  const apiRes = await fetchCmsApi<OfficialSourceListItem>(
    `/sources/${encodeURIComponent(sourceId)}/restore`,
    { method: 'POST', body: JSON.stringify({ reason }) }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message: apiRes.message,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function getCmsSourceHistory(
  sourceId: string
): Promise<InformationAuditLogRecord[]> {
  const apiRes = await fetchCmsApi<InformationAuditLogRecord[]>(
    `/sources/${encodeURIComponent(sourceId)}/history?limit=30&sortOrder=desc`
  );
  if (apiRes.ok && Array.isArray(apiRes.data)) return apiRes.data;
  return [];
}

/** Public read-only helper returning ONLY verified official sources without private admin notes. */
export async function listPublicVerifiedSources(): Promise<PublicOfficialSourceProjection[]> {
  try {
    const res = await fetch('/api/v1/information-centre/sources?limit=50');
    if (res.ok) {
      const json = (await res.json()) as { data?: PublicOfficialSourceProjection[] };
      if (Array.isArray(json.data)) return json.data;
    }
  } catch {
    // Silent fallback
  }
  return [];
}

// ============================================================================
// Phase 3.4 — Content Review, Approval & Publication Workflow API
// ============================================================================

export interface CmsReviewerSummary {
  uid: string;
  displayName: string;
  role: string;
}

export interface CmsReviewWorkspacePayload {
  article: InformationArticleRecord;
  officialSources: OfficialSourceRecord[];
  reviews: InformationReviewRecord[];
  versions: InformationVersionRecord[];
  integrity: {
    currentContentHash: string;
    approvedContentHash: string | null;
    approvedVersion: number | null;
    approvedVersionMatches: boolean;
    matchesApprovalHash: boolean;
    modifiedAfterApproval: boolean;
  };
}

export interface CmsReviewQueueResponse {
  items: InformationArticleRecord[];
  nextCursor: string | null;
  hasMore: boolean;
  dataSource: 'backend_api' | 'firestore_client';
  rulesStatus: 'ready' | 'pending_deployment';
}

function buildReviewQueryString(filters: CmsReviewListFilters): string {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.status) params.set('status', filters.status);
  if (filters.category) params.set('category', filters.category);
  if (filters.reviewerId?.trim()) params.set('reviewerId', filters.reviewerId.trim());
  if (filters.assignedToMe) params.set('assignedToMe', 'true');
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.sortBy) params.set('sortBy', filters.sortBy);
  if (filters.sortOrder) params.set('sortOrder', filters.sortOrder);
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.cursor) params.set('cursor', filters.cursor);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function loadCmsReviewsOverview(): Promise<{
  counts: CmsReviewDashboardCounts;
  dataSource: 'backend_api' | 'firestore_client';
  rulesStatus: 'ready' | 'pending_deployment';
}> {
  const apiRes = await fetchCmsApi<{ counts: CmsReviewDashboardCounts }>('/reviews/overview');
  if (apiRes.ok && apiRes.data?.counts) {
    return {
      counts: apiRes.data.counts,
      dataSource: 'backend_api',
      rulesStatus: 'ready',
    };
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const uid = auth.currentUser?.uid ?? '';
  const [
    pendingRes,
    inProgressRes,
    awaitingRes,
    rejectedRes,
    overdueRes,
  ] = await Promise.all([
    safeCount('informationArticles', where('status', '==', 'submitted')),
    safeCount('informationArticles', where('status', '==', 'under_review')),
    safeCount('informationArticles', where('status', '==', 'approved')),
    safeCount('informationArticles', where('status', '==', 'rejected')),
    safeCount('informationArticles', where('nextReviewDate', '<', todayIso)),
  ]);
  const assignedRes = uid
    ? await safeCount('informationArticles', where('reviewerId', '==', uid))
    : { count: 0, ok: true };

  const anyOk = pendingRes.ok || inProgressRes.ok || awaitingRes.ok || rejectedRes.ok;

  return {
    counts: {
      pendingSubmissions: pendingRes.count,
      assignedToMe: assignedRes.count,
      inProgressReviews: inProgressRes.count,
      awaitingPublication: awaitingRes.count,
      rejectedSubmissions: rejectedRes.count,
      recentlyCompleted: awaitingRes.count + rejectedRes.count,
      overdueReviews: overdueRes.count,
    },
    dataSource: 'firestore_client',
    rulesStatus: anyOk ? 'ready' : 'pending_deployment',
  };
}

export async function listCmsReviewQueue(
  filters: CmsReviewListFilters,
  role: UserRole
): Promise<CmsReviewQueueResponse> {
  const apiRes = await fetchCmsApiWithMeta<InformationArticleRecord[]>(
    `/reviews${buildReviewQueryString(filters)}`
  );
  if (apiRes.ok) {
    return {
      items: Array.isArray(apiRes.data) ? apiRes.data : [],
      nextCursor: apiRes.meta.nextCursor ?? null,
      hasMore: Boolean(apiRes.meta.hasMore),
      dataSource: 'backend_api',
      rulesStatus: 'ready',
    };
  }

  try {
    const pageLimit = Math.min(Math.max(filters.limit ?? 20, 1), 50);
    const constraints: Parameters<typeof query>[1][] = [];
    if (filters.status) {
      constraints.push(where('status', '==', filters.status));
    }
    if (filters.category) {
      constraints.push(where('category', '==', filters.category));
    }
    if (role === 'content_editor' && auth.currentUser) {
      constraints.push(where('authorId', '==', auth.currentUser.uid));
    } else if (filters.assignedToMe && auth.currentUser) {
      constraints.push(where('reviewerId', '==', auth.currentUser.uid));
    } else if (filters.reviewerId) {
      constraints.push(where('reviewerId', '==', filters.reviewerId));
    }
    constraints.push(
      orderBy(filters.sortBy ?? 'updatedAt', filters.sortOrder ?? 'desc'),
      limit(pageLimit)
    );
    const snap = await getDocs(query(collection(db, 'informationArticles'), ...constraints));
    let items = snap.docs.map((d) => mapDocToArticle(d.id, d.data() as Record<string, unknown>));
    if (!filters.status) {
      items = items.filter((a) =>
        ['submitted', 'under_review', 'approved', 'rejected'].includes(a.status)
      );
    }
    if (filters.q?.trim()) {
      const term = filters.q.trim().toLowerCase();
      items = items.filter(
        (a) =>
          a.title.toLowerCase().includes(term) ||
          a.summary.toLowerCase().includes(term) ||
          a.officialSourceAuthority.toLowerCase().includes(term)
      );
    }
    return {
      items,
      nextCursor: null,
      hasMore: false,
      dataSource: 'firestore_client',
      rulesStatus: 'ready',
    };
  } catch {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      dataSource: 'firestore_client',
      rulesStatus: 'pending_deployment',
    };
  }
}

export async function listCmsReviewers(): Promise<CmsReviewerSummary[]> {
  const apiRes = await fetchCmsApi<CmsReviewerSummary[]>('/reviews/reviewers');
  if (apiRes.ok && Array.isArray(apiRes.data)) return apiRes.data;
  return [];
}

export async function getCmsReviewWorkspace(
  articleId: string
): Promise<CmsApiResult<CmsReviewWorkspacePayload>> {
  const apiRes = await fetchCmsApi<CmsReviewWorkspacePayload>(
    `/articles/${encodeURIComponent(articleId)}/review-workspace`
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message:
      apiRes.status === 503
        ? 'The Review Workspace requires a trusted backend with Admin Firestore enabled.'
        : apiRes.message,
    isConflict: apiRes.status === 409,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

function wrapReviewAction<T>(
  apiRes: { ok: true; data: T } | { ok: false; status: number; message: string },
  fallbackMsg: string
): CmsApiResult<T> {
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return {
    ok: false,
    status: apiRes.status,
    message: apiRes.status === 503 ? fallbackMsg : apiRes.message,
    isConflict: apiRes.status === 409,
    backendUnavailable: apiRes.status === 503 || apiRes.status === 0,
  };
}

export async function startCmsReview(
  articleId: string,
  expectedLockVersion: number
): Promise<CmsApiResult<{ article: InformationArticleRecord; review: InformationReviewRecord }>> {
  const apiRes = await fetchCmsApi<{
    article: InformationArticleRecord;
    review: InformationReviewRecord;
  }>(`/articles/${encodeURIComponent(articleId)}/review/start`, {
    method: 'POST',
    body: JSON.stringify({ expectedLockVersion }),
  });
  return wrapReviewAction(
    apiRes,
    'Starting a review requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function assignCmsReviewer(
  articleId: string,
  input: {
    reviewerId: string;
    priority?: CmsReviewPriority;
    reason?: string;
    expectedLockVersion?: number;
  }
): Promise<CmsApiResult<{ article: InformationArticleRecord; review: InformationReviewRecord }>> {
  const apiRes = await fetchCmsApi<{
    article: InformationArticleRecord;
    review: InformationReviewRecord;
  }>(`/articles/${encodeURIComponent(articleId)}/review/assign`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return wrapReviewAction(
    apiRes,
    'Assigning reviewers requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function addCmsReviewComment(
  articleId: string,
  comments: string,
  isInternal: boolean
): Promise<CmsApiResult<InformationReviewRecord>> {
  const apiRes = await fetchCmsApi<InformationReviewRecord>(
    `/articles/${encodeURIComponent(articleId)}/review/comments`,
    {
      method: 'POST',
      body: JSON.stringify({ comments, isInternal }),
    }
  );
  return wrapReviewAction(
    apiRes,
    'Saving review comments requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function requestCmsChanges(
  articleId: string,
  input: {
    expectedLockVersion: number;
    requestedChanges: string;
    comments?: string;
    internalComments?: string;
  }
): Promise<CmsApiResult<{ article: InformationArticleRecord; review: InformationReviewRecord }>> {
  const apiRes = await fetchCmsApi<{
    article: InformationArticleRecord;
    review: InformationReviewRecord;
  }>(`/articles/${encodeURIComponent(articleId)}/review/request-changes`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return wrapReviewAction(
    apiRes,
    'Requesting changes requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function returnCmsToEditor(
  articleId: string,
  expectedLockVersion: number,
  reason: string
): Promise<CmsApiResult<{ article: InformationArticleRecord; review: InformationReviewRecord }>> {
  const apiRes = await fetchCmsApi<{
    article: InformationArticleRecord;
    review: InformationReviewRecord;
  }>(`/articles/${encodeURIComponent(articleId)}/review/return-to-editor`, {
    method: 'POST',
    body: JSON.stringify({ expectedLockVersion, reason }),
  });
  return wrapReviewAction(
    apiRes,
    'Returning articles requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function approveCmsArticle(
  articleId: string,
  input: {
    expectedLockVersion: number;
    expectedVersion: number;
    checklist: CmsReviewChecklist;
    comments?: string;
    internalComments?: string;
    lastVerifiedDateConfirmed?: string;
  }
): Promise<CmsApiResult<{ article: InformationArticleRecord; review: InformationReviewRecord }>> {
  const apiRes = await fetchCmsApi<{
    article: InformationArticleRecord;
    review: InformationReviewRecord;
  }>(`/articles/${encodeURIComponent(articleId)}/approve`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return wrapReviewAction(
    apiRes,
    'Approving articles requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function rejectCmsArticle(
  articleId: string,
  input: {
    expectedLockVersion: number;
    rejectionReason: string;
    comments?: string;
    internalComments?: string;
  }
): Promise<CmsApiResult<{ article: InformationArticleRecord; review: InformationReviewRecord }>> {
  const apiRes = await fetchCmsApi<{
    article: InformationArticleRecord;
    review: InformationReviewRecord;
  }>(`/articles/${encodeURIComponent(articleId)}/reject`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return wrapReviewAction(
    apiRes,
    'Rejecting articles requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function publishCmsArticle(
  articleId: string,
  input: {
    expectedLockVersion: number;
    expectedVersion: number;
    changeExplanation?: string;
  }
): Promise<CmsApiResult<{ article: InformationArticleRecord; review: InformationReviewRecord }>> {
  const apiRes = await fetchCmsApi<{
    article: InformationArticleRecord;
    review: InformationReviewRecord;
  }>(`/articles/${encodeURIComponent(articleId)}/publish`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return wrapReviewAction(
    apiRes,
    'Publishing articles requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function archiveCmsArticle(
  articleId: string,
  expectedLockVersion: number,
  reason: string
): Promise<CmsApiResult<{ article: InformationArticleRecord; review: InformationReviewRecord }>> {
  const apiRes = await fetchCmsApi<{
    article: InformationArticleRecord;
    review: InformationReviewRecord;
  }>(`/articles/${encodeURIComponent(articleId)}/archive`, {
    method: 'POST',
    body: JSON.stringify({ expectedLockVersion, reason }),
  });
  return wrapReviewAction(
    apiRes,
    'Archiving articles requires a trusted backend with Admin Firestore enabled.'
  );
}

// ============================================================================
// Phase 3.5 — Content Version History & Administrative Audit Logging API
// ============================================================================

export interface CmsArticleHistoryResponse {
  article: InformationArticleRecord;
  versions: InformationVersionRecord[];
  reviews: InformationReviewRecord[];
  auditEvents: InformationAuditLogRecord[];
  canViewAuditLogs: boolean;
  canRestoreVersions: boolean;
}

export interface CmsVersionCompareResponse {
  articleId: string;
  fromVersion: InformationVersionRecord;
  toVersion: InformationVersionRecord;
  isComparingWithCurrent: boolean;
  diff: import('@/shared/utils/contentDiff').StructuredVersionDiff;
}

export interface CmsVersionRestoreResponse {
  mode: 'draft_copy' | 'new_draft_version';
  article: InformationArticleRecord;
  sourcePublishedArticle?: InformationArticleRecord;
  version?: InformationVersionRecord;
  idempotentReplay?: boolean;
}

export interface CmsAuditLogListResponse {
  items: InformationAuditLogRecord[];
  nextCursor: string | null;
  hasMore: boolean;
  dataSource: 'backend_api' | 'firestore_client';
  rulesStatus: 'ready' | 'pending_deployment';
}

function buildAuditQueryString(
  filters: import('@/shared/types/infoCms').CmsAuditLogListFilters
): string {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.resourceType) params.set('resourceType', filters.resourceType);
  if (filters.resourceId?.trim()) params.set('resourceId', filters.resourceId.trim());
  if (filters.action?.trim()) params.set('action', filters.action.trim());
  if (filters.outcome) params.set('outcome', filters.outcome);
  if (filters.actorUid?.trim()) params.set('actorUid', filters.actorUid.trim());
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if (filters.sortOrder) params.set('sortOrder', filters.sortOrder);
  if (filters.limit) params.set('limit', String(filters.limit));
  if (filters.cursor) params.set('cursor', filters.cursor);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export async function getCmsArticleHistory(
  articleId: string
): Promise<CmsApiResult<CmsArticleHistoryResponse>> {
  const apiRes = await fetchCmsApi<CmsArticleHistoryResponse>(
    `/articles/${encodeURIComponent(articleId)}/history`
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(
    apiRes,
    'Full version history requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function getCmsArticleVersion(
  articleId: string,
  versionId: string
): Promise<CmsApiResult<InformationVersionRecord>> {
  const apiRes = await fetchCmsApi<InformationVersionRecord>(
    `/articles/${encodeURIComponent(articleId)}/versions/${encodeURIComponent(versionId)}`
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(
    apiRes,
    'Loading version snapshots requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function compareCmsArticleVersions(
  articleId: string,
  fromVersionId: string,
  toVersionId: string | 'current'
): Promise<CmsApiResult<CmsVersionCompareResponse>> {
  const qs = `?from=${encodeURIComponent(fromVersionId)}&to=${encodeURIComponent(toVersionId)}`;
  const apiRes = await fetchCmsApi<CmsVersionCompareResponse>(
    `/articles/${encodeURIComponent(articleId)}/versions/compare${qs}`
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(
    apiRes,
    'Comparing versions requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function restoreCmsArticleVersion(
  articleId: string,
  versionId: string,
  input: {
    expectedLockVersion: number;
    changeExplanation: string;
    idempotencyKey?: string;
  }
): Promise<CmsApiResult<CmsVersionRestoreResponse>> {
  const apiRes = await fetchCmsApi<CmsVersionRestoreResponse>(
    `/articles/${encodeURIComponent(articleId)}/versions/${encodeURIComponent(versionId)}/restore`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    }
  );
  return wrapReviewAction(
    apiRes,
    'Restoring historical versions requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function listCmsAuditLogs(
  filters: import('@/shared/types/infoCms').CmsAuditLogListFilters
): Promise<CmsAuditLogListResponse> {
  const apiRes = await fetchCmsApiWithMeta<InformationAuditLogRecord[]>(
    `/audit-logs${buildAuditQueryString(filters)}`
  );
  if (apiRes.ok) {
    return {
      items: Array.isArray(apiRes.data) ? apiRes.data : [],
      nextCursor: apiRes.meta.nextCursor ?? null,
      hasMore: Boolean(apiRes.meta.hasMore),
      dataSource: 'backend_api',
      rulesStatus: 'ready',
    };
  }

  try {
    const pageLimit = Math.min(Math.max(filters.limit ?? 25, 1), 50);
    const constraints: Parameters<typeof query>[1][] = [];
    if (filters.resourceType) {
      constraints.push(where('resourceType', '==', filters.resourceType));
    }
    if (filters.resourceId) {
      constraints.push(where('resourceId', '==', filters.resourceId));
    }
    if (filters.outcome) {
      constraints.push(where('outcome', '==', filters.outcome));
    }
    if (filters.actorUid) {
      constraints.push(where('actorUid', '==', filters.actorUid));
    }
    constraints.push(orderBy('createdAt', filters.sortOrder ?? 'desc'), limit(pageLimit));

    const snap = await getDocs(query(collection(db, 'informationAuditLogs'), ...constraints));
    let items: InformationAuditLogRecord[] = snap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        actorUid: String(raw.actorUid ?? ''),
        actorRole: String(raw.actorRole ?? ''),
        action: String(raw.action ?? ''),
        resourceType: String(raw.resourceType ?? 'article') as InformationAuditLogRecord['resourceType'],
        resourceId: String(raw.resourceId ?? ''),
        resourceLabel: typeof raw.resourceLabel === 'string' ? raw.resourceLabel : undefined,
        entityVersion: typeof raw.entityVersion === 'number' ? raw.entityVersion : null,
        outcome: String(raw.outcome ?? 'success') as InformationAuditLogRecord['outcome'],
        summary: typeof raw.summary === 'string' ? raw.summary : undefined,
        reason: typeof raw.reason === 'string' ? raw.reason : undefined,
        previousValues:
          raw.previousValues && typeof raw.previousValues === 'object'
            ? (raw.previousValues as Record<string, string | number | boolean | null>)
            : undefined,
        newValues:
          raw.newValues && typeof raw.newValues === 'object'
            ? (raw.newValues as Record<string, string | number | boolean | null>)
            : undefined,
        metadata:
          raw.metadata && typeof raw.metadata === 'object'
            ? (raw.metadata as Record<string, string | number | boolean | null>)
            : undefined,
        requestId: typeof raw.requestId === 'string' ? raw.requestId : undefined,
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
      };
    });

    if (filters.action?.trim()) {
      const act = filters.action.trim().toLowerCase();
      items = items.filter((item) => item.action.toLowerCase().includes(act));
    }
    if (filters.dateFrom) {
      items = items.filter((item) => item.createdAt.slice(0, 10) >= filters.dateFrom!);
    }
    if (filters.dateTo) {
      items = items.filter((item) => item.createdAt.slice(0, 10) <= filters.dateTo!);
    }
    if (filters.q?.trim()) {
      const term = filters.q.trim().toLowerCase();
      items = items.filter(
        (item) =>
          item.resourceId.toLowerCase().includes(term) ||
          (item.resourceLabel ?? '').toLowerCase().includes(term) ||
          (item.summary ?? '').toLowerCase().includes(term) ||
          item.action.toLowerCase().includes(term) ||
          item.actorUid.toLowerCase().includes(term)
      );
    }

    return {
      items,
      nextCursor: null,
      hasMore: false,
      dataSource: 'firestore_client',
      rulesStatus: 'ready',
    };
  } catch {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      dataSource: 'firestore_client',
      rulesStatus: 'pending_deployment',
    };
  }
}

export async function getCmsAuditLogDetail(
  logId: string
): Promise<CmsApiResult<InformationAuditLogRecord>> {
  const apiRes = await fetchCmsApi<InformationAuditLogRecord>(
    `/audit-logs/${encodeURIComponent(logId)}`
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(
    apiRes,
    'Detailed audit inspection requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function exportCmsAuditLogs(
  format: 'csv' | 'json',
  filters: Omit<import('@/shared/types/infoCms').CmsAuditLogListFilters, 'limit' | 'cursor' | 'sortOrder'>
): Promise<{ ok: true; filename: string; content: string; mimeType: string } | { ok: false; message: string }> {
  const token = await getIdTokenOrNull();
  if (!token) {
    return { ok: false, message: 'Authentication required to export audit logs.' };
  }
  const params = new URLSearchParams();
  params.set('format', format);
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.resourceType) params.set('resourceType', filters.resourceType);
  if (filters.resourceId?.trim()) params.set('resourceId', filters.resourceId.trim());
  if (filters.action?.trim()) params.set('action', filters.action.trim());
  if (filters.outcome) params.set('outcome', filters.outcome);
  if (filters.actorUid?.trim()) params.set('actorUid', filters.actorUid.trim());
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);

  try {
    const res = await fetch(`${API_BASE}/audit-logs/export?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return {
        ok: false,
        message:
          res.status === 503
            ? 'Audit log export requires a trusted backend with Admin Firestore enabled.'
            : json?.error?.message ?? 'Export denied by server.',
      };
    }
    const content = await res.text();
    const dateTag = new Date().toISOString().slice(0, 10);
    return {
      ok: true,
      filename: `india-visit-cms-audit-logs-${dateTag}.${format}`,
      content,
      mimeType: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
    };
  } catch {
    return { ok: false, message: 'Backend API unavailable.' };
  }
}

// ============================================================================
// Phase 3.6 — Review Reminders, Tasks, Scheduler Policy & Link Monitoring API
// ============================================================================

export async function loadCmsRemindersOverview(): Promise<
  CmsApiResult<import('@/shared/types/infoCms').CmsRemindersOverview>
> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').CmsRemindersOverview>(
    '/reminders/overview'
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(
    apiRes,
    'Review reminders overview requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function listCmsReminders(params: {
  q?: string;
  recordType?: 'article' | 'source';
  reviewStatus?: import('@/shared/types/infoCms').CmsMaintenanceReviewStatus;
  priority?: import('@/shared/types/infoCms').CmsReviewPriority;
  assignedTo?: string;
  unassignedOnly?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<
  CmsApiResult<{
    items: import('@/shared/types/infoCms').CmsReminderItem[];
    nextCursor: string | null;
    hasMore: boolean;
  }>
> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.recordType) qs.set('recordType', params.recordType);
  if (params.reviewStatus) qs.set('reviewStatus', params.reviewStatus);
  if (params.priority) qs.set('priority', params.priority);
  if (params.assignedTo?.trim()) qs.set('assignedTo', params.assignedTo.trim());
  if (params.unassignedOnly) qs.set('unassignedOnly', 'true');
  qs.set('limit', String(params.limit ?? 25));
  if (params.cursor) qs.set('cursor', params.cursor);

  const apiRes = await fetchCmsApiWithMeta<import('@/shared/types/infoCms').CmsReminderItem[]>(
    `/reminders?${qs.toString()}`
  );
  if (apiRes.ok) {
    return {
      ok: true,
      data: {
        items: Array.isArray(apiRes.data) ? apiRes.data : [],
        nextCursor: apiRes.meta?.nextCursor ?? null,
        hasMore: Boolean(apiRes.meta?.hasMore),
      },
    };
  }
  return wrapReviewAction(
    apiRes,
    'Reminder listing requires a trusted backend with Admin Firestore enabled.'
  );
}

export async function updateCmsArticleReminderSchedule(
  articleId: string,
  payload: {
    nextReviewDate: string;
    reviewFrequency?: InformationArticleRecord['reviewFrequency'];
    reviewPriority?: import('@/shared/types/infoCms').CmsReviewPriority;
    reason: string;
  }
): Promise<CmsApiResult<InformationArticleRecord>> {
  const apiRes = await fetchCmsApi<InformationArticleRecord>(
    `/reminders/articles/${encodeURIComponent(articleId)}/schedule`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Updating review schedule requires the backend API.');
}

export async function runCmsReminderSweep(): Promise<
  CmsApiResult<{
    todayYmd: string;
    timezone: string;
    evaluated: number;
    delivered: number;
    deduped: number;
    failed: number;
    escalated: number;
    missingAssignments: number;
    summary: string;
  }>
> {
  const apiRes = await fetchCmsApi<{
    todayYmd: string;
    timezone: string;
    evaluated: number;
    delivered: number;
    deduped: number;
    failed: number;
    escalated: number;
    missingAssignments: number;
    summary: string;
  }>('/reminders/sweep', { method: 'POST', body: JSON.stringify({}) });
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Running reminder sweep requires Admin/Super Admin backend access.');
}

export async function loadCmsMaintenancePolicy(): Promise<
  CmsApiResult<import('@/shared/types/infoCms').CmsMaintenancePolicy>
> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').CmsMaintenancePolicy>(
    '/maintenance/policy'
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Loading maintenance policy requires the backend API.');
}

export async function updateCmsMaintenancePolicy(
  patch: Partial<import('@/shared/types/infoCms').CmsMaintenancePolicy>
): Promise<CmsApiResult<import('@/shared/types/infoCms').CmsMaintenancePolicy>> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').CmsMaintenancePolicy>(
    '/maintenance/policy',
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Updating maintenance policy requires Admin/Super Admin access.');
}

export async function listCmsMaintenanceTasks(params: {
  q?: string;
  status?: import('@/shared/types/infoCms').CmsTaskStatus;
  recordType?: 'article' | 'source';
  priority?: import('@/shared/types/infoCms').CmsReviewPriority;
  assigneeUid?: string;
  unassignedOnly?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<
  CmsApiResult<{
    items: import('@/shared/types/infoCms').InformationMaintenanceTaskRecord[];
    nextCursor: string | null;
    hasMore: boolean;
  }>
> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.status) qs.set('status', params.status);
  if (params.recordType) qs.set('recordType', params.recordType);
  if (params.priority) qs.set('priority', params.priority);
  if (params.assigneeUid?.trim()) qs.set('assigneeUid', params.assigneeUid.trim());
  if (params.unassignedOnly) qs.set('unassignedOnly', 'true');
  qs.set('limit', String(params.limit ?? 25));
  if (params.cursor) qs.set('cursor', params.cursor);

  const apiRes = await fetchCmsApiWithMeta<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord[]>(
    `/tasks?${qs.toString()}`
  );
  if (apiRes.ok) {
    return {
      ok: true,
      data: {
        items: Array.isArray(apiRes.data) ? apiRes.data : [],
        nextCursor: apiRes.meta?.nextCursor ?? null,
        hasMore: Boolean(apiRes.meta?.hasMore),
      },
    };
  }
  return wrapReviewAction(apiRes, 'Review task listing requires the backend API.');
}

export async function createCmsMaintenanceTask(payload: {
  recordType: 'article' | 'source';
  recordId: string;
  taskType: import('@/shared/types/infoCms').InformationMaintenanceTaskRecord['taskType'];
  priority: import('@/shared/types/infoCms').CmsReviewPriority;
  assignedReviewerUid?: string | null;
  dueDate?: string | null;
  internalNotes?: string;
}): Promise<CmsApiResult<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord>> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord>(
    '/tasks',
    { method: 'POST', body: JSON.stringify(payload) }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Creating review task requires the backend API.');
}

export async function assignCmsMaintenanceTask(
  taskId: string,
  payload: {
    assignedReviewerUid: string;
    priority?: import('@/shared/types/infoCms').CmsReviewPriority;
    note?: string;
    expectedLockVersion?: number;
  }
): Promise<CmsApiResult<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord>> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord>(
    `/tasks/${encodeURIComponent(taskId)}/assign`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Assigning review task requires Admin/Reviewer backend access.');
}

export async function updateCmsMaintenanceTask(
  taskId: string,
  payload: {
    status?: 'in_progress' | 'cancelled';
    priority?: import('@/shared/types/infoCms').CmsReviewPriority;
    internalNotes?: string;
    note?: string;
    expectedLockVersion?: number;
  }
): Promise<CmsApiResult<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord>> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord>(
    `/tasks/${encodeURIComponent(taskId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Updating review task requires the backend API.');
}

export async function completeCmsMaintenanceTask(
  taskId: string,
  payload: {
    verificationOutcome: import('@/shared/types/infoCms').CmsVerificationOutcome;
    outcomeNotes: string;
    expectedLockVersion?: number;
  }
): Promise<CmsApiResult<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord>> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').InformationMaintenanceTaskRecord>(
    `/tasks/${encodeURIComponent(taskId)}/complete`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Completing review task requires the backend API.');
}

export async function loadCmsLinkMonitorOverview(): Promise<
  CmsApiResult<import('@/shared/types/infoCms').CmsLinkMonitorOverview>
> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').CmsLinkMonitorOverview>(
    '/link-monitor/overview'
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Link monitoring overview requires the backend API.');
}

export async function listCmsLinkMonitorItems(params: {
  q?: string;
  authorityName?: string;
  category?: OfficialSourceRecord['category'];
  checkOutcome?: import('@/shared/types/infoCms').CmsLinkCheckOutcome;
  assignedAdminUid?: string;
  dateFrom?: string;
  dateTo?: string;
  repeatedOnly?: boolean;
  limit?: number;
  cursor?: string;
}): Promise<
  CmsApiResult<{
    items: import('@/shared/types/infoCms').CmsLinkMonitorItem[];
    nextCursor: string | null;
    hasMore: boolean;
  }>
> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.authorityName?.trim()) qs.set('authorityName', params.authorityName.trim());
  if (params.category) qs.set('category', params.category);
  if (params.checkOutcome) qs.set('checkOutcome', params.checkOutcome);
  if (params.assignedAdminUid?.trim()) qs.set('assignedAdminUid', params.assignedAdminUid.trim());
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.repeatedOnly) qs.set('repeatedOnly', 'true');
  qs.set('limit', String(params.limit ?? 25));
  if (params.cursor) qs.set('cursor', params.cursor);

  const apiRes = await fetchCmsApiWithMeta<import('@/shared/types/infoCms').CmsLinkMonitorItem[]>(
    `/link-monitor?${qs.toString()}`
  );
  if (apiRes.ok) {
    return {
      ok: true,
      data: {
        items: Array.isArray(apiRes.data) ? apiRes.data : [],
        nextCursor: apiRes.meta?.nextCursor ?? null,
        hasMore: Boolean(apiRes.meta?.hasMore),
      },
    };
  }
  return wrapReviewAction(apiRes, 'Link monitor listing requires the backend API.');
}

export async function getCmsLinkCheckHistory(
  sourceId: string
): Promise<CmsApiResult<import('@/shared/types/infoCms').InformationLinkCheckRecord[]>> {
  const apiRes = await fetchCmsApi<import('@/shared/types/infoCms').InformationLinkCheckRecord[]>(
    `/link-monitor/${encodeURIComponent(sourceId)}/history`
  );
  if (apiRes.ok) return { ok: true, data: Array.isArray(apiRes.data) ? apiRes.data : [] };
  return wrapReviewAction(apiRes, 'Link check history requires the backend API.');
}

export async function triggerCmsLinkCheck(
  sourceId: string
): Promise<
  CmsApiResult<{
    source: OfficialSourceRecord;
    check: import('@/shared/types/infoCms').InformationLinkCheckRecord;
    flaggedArticles: number;
  }>
> {
  const apiRes = await fetchCmsApi<{
    source: OfficialSourceRecord;
    check: import('@/shared/types/infoCms').InformationLinkCheckRecord;
    flaggedArticles: number;
  }>(`/link-monitor/${encodeURIComponent(sourceId)}/check`, { method: 'POST', body: JSON.stringify({}) });
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Running link checks requires the backend API.');
}

export async function investigateCmsLinkIssue(
  sourceId: string,
  payload: { assignedAdminUid?: string | null; note?: string }
): Promise<CmsApiResult<OfficialSourceRecord>> {
  const apiRes = await fetchCmsApi<OfficialSourceRecord>(
    `/link-monitor/${encodeURIComponent(sourceId)}/investigate`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Updating link investigation requires the backend API.');
}

export async function resolveCmsLinkIssue(
  sourceId: string,
  payload: { resolutionNote: string; flagLinkedArticlesCleared?: boolean }
): Promise<CmsApiResult<OfficialSourceRecord>> {
  const apiRes = await fetchCmsApi<OfficialSourceRecord>(
    `/link-monitor/${encodeURIComponent(sourceId)}/resolve`,
    { method: 'POST', body: JSON.stringify(payload) }
  );
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Resolving link issue requires the backend API.');
}

export async function runCmsLinkMonitorSweep(forceCheck = false): Promise<
  CmsApiResult<{
    checked: number;
    failed: number;
    skippedCooldown: number;
    skippedRateLimit: number;
    flaggedArticlesTotal: number;
    summary: string;
  }>
> {
  const apiRes = await fetchCmsApi<{
    checked: number;
    failed: number;
    skippedCooldown: number;
    skippedRateLimit: number;
    flaggedArticlesTotal: number;
    summary: string;
  }>('/link-monitor/sweep', { method: 'POST', body: JSON.stringify({ forceCheck }) });
  if (apiRes.ok) return { ok: true, data: apiRes.data };
  return wrapReviewAction(apiRes, 'Running link monitor sweep requires the backend API.');
}

export async function exportCmsMaintenanceReport(
  reportType: import('@/shared/types/infoCms').CmsReportType
): Promise<{ ok: true; filename: string; content: string } | { ok: false; message: string }> {
  const token = await getIdTokenOrNull();
  if (!token) return { ok: false, message: 'Authentication required to export reports.' };
  try {
    const res = await fetch(`${API_BASE}/reports/${encodeURIComponent(reportType)}/export`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const json = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      return {
        ok: false,
        message:
          res.status === 503
            ? 'CSV report export requires a trusted backend with Admin Firestore enabled.'
            : json?.error?.message ?? 'Report export denied by server.',
      };
    }
    const content = await res.text();
    const dateTag = new Date().toISOString().slice(0, 10);
    return {
      ok: true,
      filename: `india-visit-${reportType}-${dateTag}.csv`,
      content,
    };
  } catch {
    return { ok: false, message: 'Backend API unavailable.' };
  }
}




