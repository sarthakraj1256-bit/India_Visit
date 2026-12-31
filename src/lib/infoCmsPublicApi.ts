import {
  collection,
  getDocs,
  limit as fbLimit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/src/lib/firebase';
import {
  CMS_CATEGORIES_TAXONOMY,
  type CmsCategoryMeta,
  type CmsCategorySlug,
  type PublicArticleSourceReference,
  type PublicInformationArticleProjection,
  type PublicSourceWarning,
} from '@/shared/types/infoCms';
import { sanitizeRichTextHtml } from '@/shared/utils/richText';
import type { InfoSectionId } from '@/src/types/infoCenter';
import type { TravellerPreparationProfile } from '@/src/types/preparation';

export interface PublicArticleListQuery {
  category?: CmsCategorySlug;
  q?: string;
  featured?: boolean;
  sortBy?: 'updatedAt' | 'publishedAt' | 'lastVerifiedDate';
  sortOrder?: 'asc' | 'desc';
  nationality?: string;
  residence?: string;
  purpose?: string;
  limit?: number;
  cursor?: string;
}

export interface PublicArticleListResult {
  items: PublicInformationArticleProjection[];
  nextCursor: string | null;
  hasMore: boolean;
  source: 'api' | 'firestore' | 'none';
  error?: string;
}

export type PublicArticleLookupResult =
  | { status: 'ok'; article: PublicInformationArticleProjection; source: 'api' | 'firestore' }
  | { status: 'archived'; message: string }
  | { status: 'not_found' }
  | { status: 'error'; message: string };

export interface PublicCategoryWithCount extends CmsCategoryMeta {
  publishedCount: number;
}

const CLIENT_CACHE_TTL_MS = 60_000;
const CLIENT_CACHE_MAX_KEYS = 60;
const publicClientCache = new Map<string, { expiresAt: number; value: unknown }>();

function getCache<T>(key: string): T | null {
  const hit = publicClientCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    publicClientCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCache<T>(key: string, value: T, ttlMs = CLIENT_CACHE_TTL_MS): void {
  if (publicClientCache.size >= CLIENT_CACHE_MAX_KEYS) {
    const oldest = publicClientCache.keys().next().value;
    if (oldest) publicClientCache.delete(oldest);
  }
  publicClientCache.set(key, { expiresAt: Date.now() + ttlMs, value });
}

/** Clears the client-side public CMS cache (e.g., immediately after admin publish/archive). */
export function clearPublicCmsClientCache(): void {
  publicClientCache.clear();
}

const DEFAULT_DISCLAIMER =
  'India Visit is an independent private platform and does not issue visas, guarantee approval, or provide legal advice. Always verify current requirements with official Government of India authorities.';

function buildClientFallbackWarning(
  status: PublicInformationArticleProjection['sourceVerificationStatus'],
  flaggedForReview?: boolean
): PublicSourceWarning | null {
  if (flaggedForReview) {
    return {
      code: 'flagged',
      message:
        'One or more source links for this guide are undergoing re-verification. Please confirm current details on the official .gov.in portal.',
    };
  }
  if (status === 'inaccessible') {
    return {
      code: 'inaccessible',
      message:
        'The referenced official source was marked inaccessible. Verify current guidance directly with the issuing authority.',
    };
  }
  if (status === 'needs_review') {
    return {
      code: 'needs_review',
      message:
        'This guide’s official source is awaiting re-verification. Confirm the latest rules directly on the official portal.',
    };
  }
  if (status === 'archived') {
    return {
      code: 'archived',
      message:
        'This guide references an archived source record. Confirm current guidance directly with official authorities.',
    };
  }
  if (status === 'unverified' || status === 'pending_verification') {
    return {
      code: 'unverified',
      message:
        'Source verification is currently pending. Confirm current details directly on the official portal.',
    };
  }
  return null;
}

/**
 * Strictly maps a raw Firestore document to a safe public article projection.
 * Never copies internal notes, rejection reasons, audit history, or staff UIDs.
 */
function mapFirestoreDocToPublicArticle(
  id: string,
  data: Record<string, unknown>
): PublicInformationArticleProjection | null {
  if (data.status !== 'published' || data.approvalStatus !== 'approved') {
    return null;
  }
  const sourceVerificationStatus = (typeof data.sourceVerificationStatus === 'string'
    ? data.sourceVerificationStatus
    : 'unverified') as PublicInformationArticleProjection['sourceVerificationStatus'];

  return {
    id,
    title: typeof data.title === 'string' ? data.title : '',
    slug: typeof data.slug === 'string' ? data.slug : id,
    summary: typeof data.summary === 'string' ? data.summary : '',
    content: sanitizeRichTextHtml(typeof data.content === 'string' ? data.content : ''),
    category: (typeof data.category === 'string'
      ? data.category
      : 'visa_overview') as CmsCategorySlug,
    featuredImageUrl:
      typeof data.featuredImageUrl === 'string' && /^https:\/\//i.test(data.featuredImageUrl)
        ? data.featuredImageUrl
        : null,
    language: typeof data.language === 'string' ? data.language : 'en',
    travellerGroup: typeof data.travellerGroup === 'string' ? data.travellerGroup : undefined,
    nationalityApplicability: Array.isArray(data.nationalityApplicability)
      ? data.nationalityApplicability.filter((x): x is string => typeof x === 'string')
      : undefined,
    residenceApplicability: Array.isArray(data.residenceApplicability)
      ? data.residenceApplicability.filter((x): x is string => typeof x === 'string')
      : undefined,
    travelPurposeApplicability: Array.isArray(data.travelPurposeApplicability)
      ? data.travelPurposeApplicability.filter((x): x is string => typeof x === 'string')
      : undefined,
    officialSourceAuthority:
      typeof data.officialSourceAuthority === 'string' ? data.officialSourceAuthority : '',
    officialSourceTitle:
      typeof data.officialSourceTitle === 'string' ? data.officialSourceTitle : undefined,
    officialSourceUrl:
      typeof data.officialSourceUrl === 'string' ? data.officialSourceUrl : '',
    additionalReferenceUrls: Array.isArray(data.additionalReferenceUrls)
      ? data.additionalReferenceUrls.filter((x): x is string => typeof x === 'string')
      : undefined,
    sourceVerificationStatus,
    sourcePublicationDate:
      typeof data.sourcePublicationDate === 'string' ? data.sourcePublicationDate : undefined,
    lastVerifiedDate:
      typeof data.lastVerifiedDate === 'string' ? data.lastVerifiedDate : undefined,
    disclaimer:
      typeof data.disclaimer === 'string' && data.disclaimer.trim()
        ? data.disclaimer
        : DEFAULT_DISCLAIMER,
    status: 'published',
    approvalStatus: 'approved',
    publishedVersion:
      typeof data.approvedVersion === 'number'
        ? data.approvedVersion
        : typeof data.version === 'number'
          ? data.version
          : null,
    sourceWarning: buildClientFallbackWarning(
      sourceVerificationStatus,
      Boolean(data.flaggedForReview)
    ),
    linkedSources: [] as PublicArticleSourceReference[],
    publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : null,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
  };
}

export async function fetchPublicCmsArticles(
  params: PublicArticleListQuery = {}
): Promise<PublicArticleListResult> {
  const safeLimit = Math.min(Math.max(params.limit ?? 20, 1), 50);
  const cacheKey = `list:${JSON.stringify({ ...params, limit: safeLimit })}`;
  const cached = getCache<PublicArticleListResult>(cacheKey);
  if (cached) return cached;

  const qs = new URLSearchParams();
  qs.set('limit', String(safeLimit));
  if (params.category) qs.set('category', params.category);
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.featured) qs.set('featured', 'true');
  if (params.sortBy) qs.set('sortBy', params.sortBy);
  if (params.sortOrder) qs.set('sortOrder', params.sortOrder);
  if (params.nationality) qs.set('nationality', params.nationality);
  if (params.residence) qs.set('residence', params.residence);
  if (params.purpose) qs.set('purpose', params.purpose);
  if (params.cursor) qs.set('cursor', params.cursor);

  try {
    const res = await fetch(`/api/v1/information-centre/published?${qs.toString()}`);
    if (res.ok) {
      const json = (await res.json()) as {
        data?: PublicInformationArticleProjection[];
        meta?: { nextCursor?: string | null; hasMore?: boolean };
      };
      if (Array.isArray(json.data)) {
        const result: PublicArticleListResult = {
          items: json.data.filter(
            (a) => a.status === 'published' && a.approvalStatus === 'approved'
          ),
          nextCursor: json.meta?.nextCursor ?? null,
          hasMore: Boolean(json.meta?.hasMore),
          source: 'api',
        };
        setCache(cacheKey, result);
        return result;
      }
    }
  } catch {
    // Fall back to bounded, rule-enforced Firestore public read
  }

  try {
    const constraints: Parameters<typeof query>[1][] = [
      where('status', '==', 'published'),
      where('approvalStatus', '==', 'approved'),
    ];
    if (params.category) constraints.push(where('category', '==', params.category));
    constraints.push(orderBy('updatedAt', params.sortOrder === 'asc' ? 'asc' : 'desc'));
    constraints.push(fbLimit(safeLimit));

    const snap = await getDocs(query(collection(db, 'informationArticles'), ...constraints));
    let items = snap.docs
      .map((d) => mapFirestoreDocToPublicArticle(d.id, d.data() as Record<string, unknown>))
      .filter((a): a is PublicInformationArticleProjection => a !== null);

    if (params.featured) {
      items = items.filter((a) => a.sourceVerificationStatus === 'verified' && !a.sourceWarning);
    }
    if (params.q?.trim()) {
      const tokens = params.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
      items = items.filter((a) => {
        const haystack = [
          a.title,
          a.summary,
          a.content.replace(/<[^>]+>/g, ' '),
          a.officialSourceAuthority,
          a.category,
        ]
          .join(' ')
          .toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      });
    }

    const result: PublicArticleListResult = {
      items,
      nextCursor: null,
      hasMore: false,
      source: 'firestore',
    };
    setCache(cacheKey, result, 30_000);
    return result;
  } catch {
    return {
      items: [],
      nextCursor: null,
      hasMore: false,
      source: 'none',
      error: 'Live published guides could not be loaded right now. Showing verified baseline information.',
    };
  }
}

export async function fetchPublicCmsArticleBySlug(
  slug: string
): Promise<PublicArticleLookupResult> {
  const cleanSlug = slug.trim().toLowerCase();
  if (!cleanSlug) return { status: 'not_found' };

  const cacheKey = `slug:${cleanSlug}`;
  const cached = getCache<PublicArticleLookupResult>(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch(
      `/api/v1/information-centre/published/slug/${encodeURIComponent(cleanSlug)}`
    );
    if (res.ok) {
      const json = (await res.json()) as { data?: PublicInformationArticleProjection };
      if (json.data && json.data.status === 'published' && json.data.approvalStatus === 'approved') {
        const found: PublicArticleLookupResult = {
          status: 'ok',
          article: json.data,
          source: 'api',
        };
        setCache(cacheKey, found);
        return found;
      }
      return { status: 'not_found' };
    }
    if (res.status === 410) {
      const json = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      const archived: PublicArticleLookupResult = {
        status: 'archived',
        message:
          json?.error?.message ??
          'This official reference article has been archived and is no longer part of the active guide.',
      };
      setCache(cacheKey, archived, 30_000);
      return archived;
    }
    if (res.status === 404) {
      return { status: 'not_found' };
    }
  } catch {
    // Fall back to bounded Firestore query
  }

  try {
    const snap = await getDocs(
      query(
        collection(db, 'informationArticles'),
        where('slug', '==', cleanSlug),
        where('status', '==', 'published'),
        where('approvalStatus', '==', 'approved'),
        fbLimit(1)
      )
    );
    if (!snap.empty) {
      const docSnap = snap.docs[0];
      const mapped = mapFirestoreDocToPublicArticle(
        docSnap.id,
        docSnap.data() as Record<string, unknown>
      );
      if (mapped) {
        const result: PublicArticleLookupResult = {
          status: 'ok',
          article: mapped,
          source: 'firestore',
        };
        setCache(cacheKey, result, 30_000);
        return result;
      }
    }
    return { status: 'not_found' };
  } catch {
    return {
      status: 'error',
      message: 'Unable to load this article right now. Please try again shortly.',
    };
  }
}

export async function fetchPublicCmsCategories(): Promise<PublicCategoryWithCount[]> {
  const cacheKey = 'public-categories';
  const cached = getCache<PublicCategoryWithCount[]>(cacheKey);
  if (cached) return cached;

  try {
    const res = await fetch('/api/v1/information-centre/categories');
    if (res.ok) {
      const json = (await res.json()) as { data?: PublicCategoryWithCount[] };
      if (Array.isArray(json.data) && json.data.length > 0) {
        setCache(cacheKey, json.data, 60_000);
        return json.data;
      }
    }
  } catch {
    // Fallback below
  }

  return CMS_CATEGORIES_TAXONOMY.map((cat) => ({ ...cat, publishedCount: 0 }));
}

export function cmsCategoryToInfoSection(category: CmsCategorySlug): InfoSectionId {
  const meta = CMS_CATEGORIES_TAXONOMY.find((c) => c.slug === category);
  if (meta?.legacySectionId) return meta.legacySectionId as InfoSectionId;
  switch (category) {
    case 'visa_overview':
      return 'visa_overview';
    case 'visa_categories':
      return 'visa_categories';
    case 'official_application_links':
    case 'government_resources':
      return 'official_links';
    case 'document_requirements':
      return 'documents';
    case 'entry_and_exit':
      return 'entry_exit';
    case 'customs_information':
      return 'customs';
    case 'currency_declaration':
      return 'currency';
    case 'airport_arrival':
      return 'airport_arrival';
    case 'emergency_contacts':
      return 'emergency';
    default:
      return 'preparation';
  }
}

export function cmsCategoryLabel(category: CmsCategorySlug): string {
  return CMS_CATEGORIES_TAXONOMY.find((c) => c.slug === category)?.name ?? category.replace(/_/g, ' ');
}

export function isCmsBookmarkId(id: string): boolean {
  return id.startsWith('cms:');
}

export function cmsBookmarkId(articleId: string): string {
  return `cms:${articleId}`;
}

export function stripCmsBookmarkPrefix(id: string): string {
  return id.startsWith('cms:') ? id.slice(4) : id;
}

/**
 * Selects published CMS articles relevant to the traveller's preparation profile
 * WITHOUT making legal eligibility determinations or assuming nationality alone
 * dictates visa requirements.
 */
export function filterRelevantPublicCmsArticles(
  articles: PublicInformationArticleProjection[],
  profile: TravellerPreparationProfile,
  maxItems = 6
): PublicInformationArticleProjection[] {
  const publishedOnly = articles.filter(
    (a) => a.status === 'published' && a.approvalStatus === 'approved'
  );
  const nat = profile.nationalityCode.trim().toLowerCase();
  const res = profile.residenceCountryCode.trim().toLowerCase();
  const purpose = profile.purposeOfVisit.trim().toLowerCase();

  const scored = publishedOnly.map((article) => {
    let score = 0;
    const natTags = (article.nationalityApplicability ?? []).map((t) => t.toLowerCase());
    const resTags = (article.residenceApplicability ?? []).map((t) => t.toLowerCase());
    const purTags = (article.travelPurposeApplicability ?? []).map((t) => t.toLowerCase());

    // Only boost applicability when explicitly authored in the CMS source metadata
    if (natTags.length > 0 && (natTags.includes(nat) || natTags.includes('all'))) score += 2;
    if (resTags.length > 0 && (resTags.includes(res) || resTags.includes('all'))) score += 1;
    if (purTags.length > 0 && purTags.some((p) => p.includes(purpose) || p === 'all')) score += 3;

    // Exclude articles that explicitly restrict to OTHER nationalities/residences
    if (natTags.length > 0 && !natTags.includes(nat) && !natTags.includes('all')) {
      return { article, score: -1 };
    }
    if (resTags.length > 0 && !resTags.includes(res) && !resTags.includes('all')) {
      return { article, score: -1 };
    }

    if (
      article.category === 'entry_and_exit' ||
      article.category === 'customs_information' ||
      article.category === 'currency_declaration' ||
      article.category === 'airport_arrival' ||
      article.category === 'emergency_contacts'
    ) {
      score += 1;
    }

    return { article, score };
  });

  return scored
    .filter((entry) => entry.score >= 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems)
    .map((entry) => entry.article);
}

/** Extracts plain text safely from sanitized rich-text HTML (for search & PDF export). */
export function richTextToPlainText(rawHtml: string): string {
  return sanitizeRichTextHtml(rawHtml)
    .replace(/<\/(p|h1|h2|h3|li|tr|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}
