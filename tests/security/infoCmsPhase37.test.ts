import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  computeArticleContentHash,
  createInfoCmsRouter,
  createPublicInfoCmsRouter,
} from '../../server/modules/infoCms/router';
import {
  getPublicCmsCacheEpoch,
  invalidatePublicCmsCache,
} from '../../server/modules/infoCms/publicCache';
import { AuditService } from '../../server/modules/audit/service';
import { createAuthMiddleware } from '../../server/middleware/auth';
import { createErrorHandler } from '../../server/middleware/errorHandler';
import { loadEnv } from '../../server/config/env';
import { createLogger } from '../../server/config/logger';
import type { TokenVerifier, VerifiedTokenResult } from '../../server/config/firebase';
import { InMemoryTestDataStore } from '../../server/repositories/store';
import type { UserRecord } from '../../shared/types/api';
import type {
  InformationArticleRecord,
  InformationVersionRecord,
  OfficialSourceRecord,
  PublicInformationArticleProjection,
} from '../../shared/types/infoCms';
import {
  cmsBookmarkId,
  filterRelevantPublicCmsArticles,
  isCmsBookmarkId,
  richTextToPlainText,
  stripCmsBookmarkPrefix,
} from '../../src/lib/infoCmsPublicApi';
import { filterArticlesForTravelPack } from '../../src/lib/travelPackPdf';
import { buildAppHash, infoArticleHash, parseAppHash } from '../../src/lib/navigation';
import { toggleSavedInfoId } from '../../src/lib/preparationPhase2';
import type { TravellerPreparationProfile } from '../../src/types/preparation';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-ed-11111': { uid: 'ed_1', email: 'ed@example.com', emailVerified: true, mfaVerified: false },
  'tok-rev-1111': { uid: 'rev_1', email: 'rev@example.com', emailVerified: true, mfaVerified: false },
  'tok-adm-mfa1': { uid: 'adm_1', email: 'adm@example.com', emailVerified: true, mfaVerified: true },
};

function makeUser(uid: string, role: UserRecord['role']): UserRecord {
  const now = '2026-06-01T00:00:00Z';
  return {
    uid,
    displayName: uid,
    email: `${uid}@example.com`,
    emailVerified: true,
    role,
    organisationId: null,
    status: 'active',
    preferredLanguage: 'en-US',
    createdAt: now,
    updatedAt: now,
  };
}

function makeSource(
  id: string,
  overrides: Partial<OfficialSourceRecord> = {}
): OfficialSourceRecord {
  const now = '2026-06-01T00:00:00Z';
  return {
    id,
    authorityName: 'Bureau of Immigration',
    resourceTitle: `Official Resource ${id}`,
    officialUrl: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
    sourceDomain: 'indianvisaonline.gov.in',
    isGovernmentDomain: true,
    category: 'visa_overview',
    description: 'Official Government of India visa portal.',
    verificationStatus: 'verified',
    lastVerifiedDate: '2026-06-01',
    investigationNotes: 'INTERNAL SECRET INVESTIGATION NOTE',
    verifiedByUid: 'rev_1',
    lockVersion: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeArticle(
  id: string,
  overrides: Partial<InformationArticleRecord> = {}
): InformationArticleRecord {
  const now = '2026-06-10T00:00:00Z';
  const base: InformationArticleRecord = {
    id,
    title: `Guide ${id}`,
    slug: `guide-${id}`.toLowerCase().replace(/[^a-z0-9-]/g, '-'),
    summary: `Summary for official guide ${id} covering traveller preparation.`,
    content: '<p>Official baggage allowance and immigration guidance for visitors.</p>',
    category: 'visa_overview',
    language: 'en',
    officialSourceAuthority: 'Bureau of Immigration',
    officialSourceTitle: 'Indian e-Visa Portal',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceVerificationStatus: 'verified',
    lastVerifiedDate: '2026-06-08',
    reviewFrequency: 'quarterly',
    disclaimer: 'Independent informational reference only.',
    authorId: 'ed_1',
    reviewerId: 'rev_1',
    approvedByUid: 'rev_1',
    publishedByUid: 'adm_1',
    internalNotes: 'PRIVATE INTERNAL NOTE DO NOT LEAK',
    rejectionReason: 'PRIVATE REJECTION REASON',
    requiresVerification: false,
    status: 'published',
    approvalStatus: 'approved',
    version: 1,
    approvedVersion: 1,
    lockVersion: 1,
    publishedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
  if (overrides.approvedContentHash === undefined && base.status === 'published' && base.approvalStatus === 'approved') {
    base.approvedContentHash = computeArticleContentHash(base);
  }
  return base;
}

async function setupApp() {
  invalidatePublicCmsCache();
  const store = new InMemoryTestDataStore();
  await store.set('users', 'ed_1', makeUser('ed_1', 'content_editor'));
  await store.set('users', 'rev_1', makeUser('rev_1', 'content_reviewer'));
  await store.set('users', 'adm_1', makeUser('adm_1', 'admin'));

  const logger = createLogger('error');
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    APP_URL: 'https://indiavisit.example',
    ALLOWED_ORIGINS: 'https://app.indiavisit.example',
    LOG_LEVEL: 'error',
    GEMINI_API_KEY: 'test-key-placeholder',
    GEMINI_MODEL_CHAT: 'gemini-helium',
    FIREBASE_PROJECT_ID: 'india-visit-test',
    APP_CHECK_ENFORCED: 'false',
    REQUIRE_PRIVILEGED_MFA: 'true',
  });
  const tokenVerifier: TokenVerifier = {
    async verifyIdToken(token: string) {
      const hit = TOKENS[token];
      if (!hit) throw new Error('Invalid token');
      return hit;
    },
    async verifyAppCheckToken() {
      return;
    },
  };
  const audit = new AuditService(store);
  const requireAuth = createAuthMiddleware(env, tokenVerifier, store);

  const app = express();
  app.use(express.json());
  app.use('/api/v1/information-centre', createPublicInfoCmsRouter(store));
  app.use('/api/v1/admin/information-centre', requireAuth, createInfoCmsRouter(store, audit));
  app.use(createErrorHandler(logger));

  return { app, store };
}

describe('Phase 3.7 — Public Information Centre Integration', () => {
  it('returns only approved & published articles and strips all private admin metadata', async () => {
    const { app, store } = await setupApp();
    const src = makeSource('src_ok');
    await store.set('officialSources', src.id, src);

    await store.set(
      'informationArticles',
      'art_pub',
      makeArticle('art_pub', { sourceId: src.id, slug: 'etourist-visa-guide' })
    );
    await store.set(
      'informationArticles',
      'art_draft',
      makeArticle('art_draft', {
        status: 'draft',
        approvalStatus: 'pending',
        slug: 'secret-draft-guide',
        title: 'Secret Draft Keyword',
      })
    );
    await store.set(
      'informationArticles',
      'art_pending',
      makeArticle('art_pending', {
        status: 'submitted',
        approvalStatus: 'pending',
        slug: 'pending-review-guide',
        title: 'Pending Review Keyword',
      })
    );
    await store.set(
      'informationArticles',
      'art_rejected',
      makeArticle('art_rejected', {
        status: 'rejected',
        approvalStatus: 'rejected',
        slug: 'rejected-guide',
        title: 'Rejected Article Keyword',
      })
    );
    await store.set(
      'informationArticles',
      'art_archived',
      makeArticle('art_archived', {
        status: 'archived',
        approvalStatus: 'approved',
        slug: 'archived-guide',
        title: 'Archived Old Keyword',
      })
    );

    const listRes = await request(app).get('/api/v1/information-centre/published');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    const pub = listRes.body.data[0];
    expect(pub.id).toBe('art_pub');
    expect(pub.internalNotes).toBeUndefined();
    expect(pub.rejectionReason).toBeUndefined();
    expect(pub.authorId).toBeUndefined();
    expect(pub.reviewerId).toBeUndefined();
    expect(pub.approvedByUid).toBeUndefined();
    expect(pub.publishedByUid).toBeUndefined();
    expect(pub.linkedSources).toHaveLength(1);
    expect(pub.linkedSources[0].investigationNotes).toBeUndefined();
    expect(pub.sourceWarning).toBeNull();

    // Direct access: draft, pending, rejected -> 404 (never reveal existence)
    for (const [id, slug] of [
      ['art_draft', 'secret-draft-guide'],
      ['art_pending', 'pending-review-guide'],
      ['art_rejected', 'rejected-guide'],
    ]) {
      expect((await request(app).get(`/api/v1/information-centre/published/${id}`)).status).toBe(404);
      expect((await request(app).get(`/api/v1/information-centre/published/slug/${slug}`)).status).toBe(404);
    }

    // Archived direct URL -> 410 Gone with friendly notice and zero private data
    const archById = await request(app).get('/api/v1/information-centre/published/art_archived');
    expect(archById.status).toBe(410);
    expect(archById.body.error.archived).toBe(true);
    expect(JSON.stringify(archById.body)).not.toContain('PRIVATE INTERNAL NOTE');

    const archBySlug = await request(app).get('/api/v1/information-centre/published/slug/archived-guide');
    expect(archBySlug.status).toBe(410);
    expect(archBySlug.body.error.archived).toBe(true);
  });

  it('preserves the last approved published snapshot when an unapproved edit is saved on a published article', async () => {
    const { app, store } = await setupApp();
    const approvedV1 = makeArticle('art_ver', {
      slug: 'versioned-customs-guide',
      title: 'Approved Customs Guide v1',
      content: '<p>Original approved duty-free rules.</p>',
      category: 'customs_information',
      version: 1,
      approvedVersion: 1,
    });
    const v1Hash = computeArticleContentHash(approvedV1);
    approvedV1.approvedContentHash = v1Hash;
    await store.set('informationArticles', approvedV1.id, approvedV1);

    const v1Snapshot: InformationVersionRecord = {
      id: 'cmsver_v1',
      articleId: approvedV1.id,
      versionNumber: 1,
      title: approvedV1.title,
      slug: approvedV1.slug,
      summary: approvedV1.summary,
      category: 'customs_information',
      language: 'en',
      officialSourceAuthority: approvedV1.officialSourceAuthority,
      officialSourceUrl: approvedV1.officialSourceUrl,
      sourceVerificationStatus: 'verified',
      lastVerifiedDate: '2026-06-08',
      disclaimer: approvedV1.disclaimer,
      updatedContent: approvedV1.content,
      changedFields: ['status', 'publishedAt'],
      updatedByUid: 'adm_1',
      reviewerUid: 'rev_1',
      approvalStatus: 'approved',
      articleStatus: 'published',
      contentHash: v1Hash,
      changeExplanation: 'Initial publication',
      createdAt: '2026-06-10T00:00:00Z',
    };
    await store.set('informationVersions', v1Snapshot.id, v1Snapshot);

    // Admin saves an unapproved revision directly via PATCH on the published article
    const patchRes = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${approvedV1.id}`)
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({
        expectedLockVersion: 1,
        title: 'Unapproved Draft Edit v2',
        content: '<p>UNAPPROVED DRAFT CONTENT MUST NOT LEAK</p>',
        changeExplanation: 'Drafting updated customs wording for review',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.version).toBe(2);

    invalidatePublicCmsCache();

    // Public reader STILL receives Approved Customs Guide v1!
    const pubRes = await request(app).get('/api/v1/information-centre/published/slug/versioned-customs-guide');
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.title).toBe('Approved Customs Guide v1');
    expect(pubRes.body.data.content).toContain('Original approved duty-free rules.');
    expect(pubRes.body.data.content).not.toContain('UNAPPROVED DRAFT CONTENT');
    expect(pubRes.body.data.publishedVersion).toBe(1);

    // Fail-closed: if the immutable published snapshot is missing, never leak v2!
    await store.delete('informationVersions', v1Snapshot.id);
    invalidatePublicCmsCache();
    const closedRes = await request(app).get('/api/v1/information-centre/published/art_ver');
    expect(closedRes.status).toBe(404);
  });

  it('supports ETag caching, 304 Not Modified, and immediate cache invalidation on archive/publish', async () => {
    const { app, store } = await setupApp();
    await store.set('informationArticles', 'art_cache', makeArticle('art_cache', { slug: 'cache-test-guide' }));

    const epochBefore = getPublicCmsCacheEpoch();
    const first = await request(app).get('/api/v1/information-centre/published');
    expect(first.status).toBe(200);
    expect(first.headers['cache-control']).toContain('public');
    const etag = first.headers.etag;
    expect(etag).toBeTruthy();

    const second = await request(app)
      .get('/api/v1/information-centre/published')
      .set('If-None-Match', etag);
    expect(second.status).toBe(304);

    // Archiving invalidates cache and rotates epoch immediately
    const arch = await request(app)
      .post('/api/v1/admin/information-centre/articles/art_cache/archive')
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({ expectedLockVersion: 1, reason: 'Superseded by updated official circular' });
    expect(arch.status).toBe(200);
    expect(getPublicCmsCacheEpoch()).toBeGreaterThan(epochBefore);

    const after = await request(app).get('/api/v1/information-centre/published');
    expect(after.status).toBe(200);
    expect(after.body.data).toHaveLength(0);
    expect(after.headers.etag).not.toBe(etag);
  });

  it('supports public full-text search, category counts, and bounded pagination without leaking private data', async () => {
    const { app, store } = await setupApp();
    await store.set(
      'informationArticles',
      'art_c1',
      makeArticle('art_c1', {
        category: 'customs_information',
        title: 'Baggage Allowance',
        content: '<p>Laptop and personal effects duty-free threshold.</p>',
        updatedAt: '2026-06-12T00:00:00Z',
      })
    );
    await store.set(
      'informationArticles',
      'art_c2',
      makeArticle('art_c2', {
        category: 'currency_declaration',
        title: 'FEMA Currency Rules',
        content: '<p>Declare foreign currency notes above official threshold.</p>',
        updatedAt: '2026-06-11T00:00:00Z',
      })
    );
    await store.set(
      'informationArticles',
      'art_c3',
      makeArticle('art_c3', {
        category: 'customs_information',
        title: 'Hidden Customs Draft',
        status: 'draft',
        approvalStatus: 'pending',
        internalNotes: 'needle-in-private-note',
      })
    );

    // Full-text search matches body content
    const searchBody = await request(app).get('/api/v1/information-centre/published?q=Laptop');
    expect(searchBody.status).toBe(200);
    expect(searchBody.body.data.map((a: PublicInformationArticleProjection) => a.id)).toEqual(['art_c1']);

    // Search never matches drafts or internal notes
    const searchPrivate = await request(app).get(
      '/api/v1/information-centre/published?q=needle-in-private-note'
    );
    expect(searchPrivate.body.data).toHaveLength(0);

    // Category filter + published-only counts
    const cats = await request(app).get('/api/v1/information-centre/categories');
    expect(cats.status).toBe(200);
    const customsCat = cats.body.data.find((c: { slug: string }) => c.slug === 'customs_information');
    const currencyCat = cats.body.data.find((c: { slug: string }) => c.slug === 'currency_declaration');
    expect(customsCat.publishedCount).toBe(1);
    expect(currencyCat.publishedCount).toBe(1);

    // Bounded pagination
    const page1 = await request(app).get('/api/v1/information-centre/published?limit=1');
    expect(page1.status).toBe(200);
    expect(page1.body.data).toHaveLength(1);
    expect(page1.body.meta.hasMore).toBe(true);
    expect(page1.body.meta.nextCursor).toBeTruthy();
    const page2 = await request(app).get(
      `/api/v1/information-centre/published?limit=1&cursor=${encodeURIComponent(page1.body.meta.nextCursor)}`
    );
    expect(page2.status).toBe(200);
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.data[0].id).not.toBe(page1.body.data[0].id);
  });

  it('surfaces honest warnings when linked official sources are inaccessible or flagged', async () => {
    const { app, store } = await setupApp();
    const brokenSrc = makeSource('src_broken', {
      verificationStatus: 'inaccessible',
      lastCheckOutcome: 'connection_failed',
      consecutiveFailures: 3,
    });
    await store.set('officialSources', brokenSrc.id, brokenSrc);
    await store.set(
      'informationArticles',
      'art_warn',
      makeArticle('art_warn', {
        sourceId: brokenSrc.id,
        flaggedForReview: true,
        slug: 'flagged-visa-guide',
      })
    );

    const res = await request(app).get('/api/v1/information-centre/published/slug/flagged-visa-guide');
    expect(res.status).toBe(200);
    expect(res.body.data.sourceWarning).toBeTruthy();
    expect(res.body.data.sourceWarning.code).toBe('inaccessible');
    expect(res.body.data.linkedSources[0].warningMessage).toContain('inaccessible');
    expect(res.body.data.linkedSources[0].investigationNotes).toBeUndefined();
  });

  it('routes clean article URLs, manages CMS bookmarks, filters Travel Pack PDFs, and matches dashboard guides safely', () => {
    // Hash & path routing
    expect(parseAppHash('#info-center/article/etourist-visa-guide')).toEqual({
      view: 'info',
      mode: 'guide',
      articleSlug: 'etourist-visa-guide',
    });
    expect(parseAppHash('/information-centre/article/customs-baggage-2026')).toEqual({
      view: 'info',
      mode: 'guide',
      articleSlug: 'customs-baggage-2026',
    });
    expect(buildAppHash({ view: 'info', mode: 'guide', articleSlug: 'etourist-visa-guide' })).toBe(
      '#info-center/article/etourist-visa-guide'
    );
    expect(infoArticleHash('emergency-112')).toBe('#info-center/article/emergency-112');
    expect(parseAppHash('#info-center/article/INVALID_SLUG!!')).toEqual({ view: 'home', anchor: 'top' });

    // Bookmark helper coexistence
    const key = cmsBookmarkId('art_pub');
    expect(isCmsBookmarkId(key)).toBe(true);
    expect(stripCmsBookmarkPrefix(key)).toBe('art_pub');
    const saved = toggleSavedInfoId(['baseline_1'], key);
    expect(saved).toContain('baseline_1');
    expect(saved).toContain('cms:art_pub');

    // Travel Pack PDF strictly filters to published & approved only
    const articles: PublicInformationArticleProjection[] = [
      {
        id: 'pub1',
        title: 'Published Guide',
        slug: 'published-guide',
        summary: 'Safe summary',
        content: '<p>Hello <strong>world</strong></p>',
        category: 'customs_information',
        language: 'en',
        officialSourceAuthority: 'CBIC',
        officialSourceUrl: 'https://www.cbic.gov.in/',
        sourceVerificationStatus: 'verified',
        disclaimer: 'Independent',
        status: 'published',
        approvalStatus: 'approved',
        travelPurposeApplicability: ['tourism'],
        nationalityApplicability: ['US'],
        updatedAt: '2026-06-10T00:00:00Z',
      },
      {
        id: 'draft1',
        title: 'Draft Guide',
        slug: 'draft-guide',
        summary: 'Do not export',
        content: '<p>Secret</p>',
        category: 'customs_information',
        language: 'en',
        officialSourceAuthority: 'CBIC',
        officialSourceUrl: 'https://www.cbic.gov.in/',
        sourceVerificationStatus: 'unverified',
        disclaimer: 'Independent',
        status: 'draft',
        approvalStatus: 'pending',
        updatedAt: '2026-06-10T00:00:00Z',
      },
      {
        id: 'otherNat',
        title: 'Other Country Notice',
        slug: 'other-country',
        summary: 'Restricted applicability',
        content: '<p>Only JP</p>',
        category: 'visa_overview',
        language: 'en',
        officialSourceAuthority: 'BoI',
        officialSourceUrl: 'https://boi.gov.in/',
        sourceVerificationStatus: 'verified',
        disclaimer: 'Independent',
        status: 'published',
        approvalStatus: 'approved',
        nationalityApplicability: ['JP'],
        updatedAt: '2026-06-10T00:00:00Z',
      },
    ];
    expect(filterArticlesForTravelPack(articles).map((a) => a.id)).toEqual(['pub1', 'otherNat']);
    expect(richTextToPlainText('<p>Hello <strong>world</strong></p>')).toBe('Hello world');

    // Dashboard relevance matcher never includes drafts or mismatched nationalities
    const profile: TravellerPreparationProfile = {
      uid: 'local',
      nationalityCode: 'US',
      residenceCountryCode: 'US',
      purposeOfVisit: 'tourism',
      arrivalDate: '2026-10-10',
      departureDate: '2026-10-20',
      travellerCount: 2,
      isFirstVisit: true,
      arrivalEntryPoint: 'DEL',
      intendedCities: ['Delhi'],
      arrangementsStatus: 'exploring',
      preferredLanguage: 'en-US',
      consentAcceptedAt: '2026-06-10T00:00:00Z',
      updatedAt: '2026-06-10T00:00:00Z',
    };
    const matched = filterRelevantPublicCmsArticles(articles, profile, 5);
    expect(matched.map((a) => a.id)).toEqual(['pub1']);
  });

  it('keeps SEO non-governmental, avoids dangerouslySetInnerHTML, and leaves Firestore rules unweakened', () => {
    const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf8');
    const seoTs = fs.readFileSync(path.resolve('src/lib/seo.ts'), 'utf8');
    const detailTsx = fs.readFileSync(
      path.resolve('src/components/info/PublicArticleDetail.tsx'),
      'utf8'
    );
    const listTsx = fs.readFileSync(
      path.resolve('src/components/info/PublicCmsArticlesSection.tsx'),
      'utf8'
    );
    const rules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');

    expect(indexHtml).not.toContain('"@type": "GovernmentOrganization"');
    expect(seoTs).not.toContain("'@type': 'GovernmentOrganization'");
    expect(detailTsx).not.toContain('dangerouslySetInnerHTML=');
    expect(listTsx).not.toContain('dangerouslySetInnerHTML=');
    expect(rules).toContain("existing().status == 'published' && existing().approvalStatus == 'approved'");
  });
});
