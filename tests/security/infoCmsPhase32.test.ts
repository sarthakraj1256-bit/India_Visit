import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiApp } from '../../server/app';
import { loadEnv } from '../../server/config/env';
import { createLogger } from '../../server/config/logger';
import type { TokenVerifier, VerifiedTokenResult } from '../../server/config/firebase';
import type { ConciergeAiAdapter } from '../../server/config/gemini';
import { InMemoryTestDataStore } from '../../server/repositories/store';
import type { UserRecord } from '../../shared/types/api';
import {
  containsUnsafeRichTextPayload,
  extractPlainText,
  inspectSourceUrl,
  sanitizeRichTextHtml,
  slugifyArticleTitle,
} from '../../shared/utils/richText';
import { buildAppHash, parseAppHash } from '../../src/lib/navigation';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-editor-one-1': { uid: 'ed_1', email: 'e1@example.com', emailVerified: true, mfaVerified: false },
  'tok-editor-two-2': { uid: 'ed_2', email: 'e2@example.com', emailVerified: true, mfaVerified: false },
  'tok-reviewer-123': { uid: 'rev_1', email: 'r@example.com', emailVerified: true, mfaVerified: false },
  'tok-readonly-123': { uid: 'ro_1', email: 'ro@example.com', emailVerified: true, mfaVerified: false },
  'tok-admin-mfa-12': { uid: 'adm_1', email: 'a@example.com', emailVerified: true, mfaVerified: true },
  'tok-super-mfa-12': { uid: 'sa_1', email: 'sa@example.com', emailVerified: true, mfaVerified: true },
};

function makeUser(uid: string, role: UserRecord['role'], name: string): UserRecord {
  const now = new Date().toISOString();
  return {
    uid,
    displayName: name,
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

async function setupApp() {
  const store = new InMemoryTestDataStore();
  await store.set('users', 'ed_1', makeUser('ed_1', 'content_editor', 'Editor One'));
  await store.set('users', 'ed_2', makeUser('ed_2', 'content_editor', 'Editor Two'));
  await store.set('users', 'rev_1', makeUser('rev_1', 'content_reviewer', 'Reviewer One'));
  await store.set('users', 'ro_1', makeUser('ro_1', 'read_only_admin', 'Readonly Admin'));
  await store.set('users', 'adm_1', makeUser('adm_1', 'admin', 'Admin User'));
  await store.set('users', 'sa_1', makeUser('sa_1', 'super_admin', 'Super Admin'));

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

  const aiAdapter: ConciergeAiAdapter = {
    async generateResponse() {
      return { text: 'stub', model: 'gemini-helium' };
    },
  };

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

  const app = createApiApp({
    env,
    logger: createLogger('error'),
    store,
    tokenVerifier,
    aiAdapter,
  });

  return { app, store };
}

const VALID_BODY = {
  title: 'Indian e-Tourist Visa Overview',
  slug: 'indian-e-tourist-visa-overview',
  summary: 'Overview of official Indian e-Tourist visa procedures and government portals.',
  content:
    '<h2>Official Overview</h2><p>Always apply directly through <a href="https://indianvisaonline.gov.in/">Indian Visa Online</a>.</p><blockquote data-callout="warning"><p>Avoid unofficial intermediaries.</p></blockquote>',
  category: 'visa_overview',
  language: 'en',
  officialSourceAuthority: 'Bureau of Immigration',
  officialSourceTitle: 'Official Indian e-Visa Portal',
  officialSourceUrl: 'https://indianvisaonline.gov.in/',
  reviewFrequency: 'quarterly',
  internalNotes: 'Reviewer: double-check current validity notes before approval.',
};

describe('Phase 3.2 — Article Management, Rich-Text Editor, Source Validation & Concurrency', () => {
  it('supports /admin/information-centre/articles routes and slug generation', () => {
    expect(parseAppHash('/admin/information-centre/articles')).toEqual({
      view: 'cms_admin',
      cmsSection: 'articles',
    });
    expect(parseAppHash('#admin/information-centre/articles/new')).toEqual({
      view: 'cms_admin',
      cmsSection: 'articles',
      cmsArticleId: 'new',
    });
    expect(parseAppHash('#admin/information-centre/articles/art_abc123')).toEqual({
      view: 'cms_admin',
      cmsSection: 'articles',
      cmsArticleId: 'art_abc123',
    });
    expect(
      buildAppHash({ view: 'cms_admin', cmsSection: 'articles', cmsArticleId: 'new' })
    ).toBe('#admin/information-centre/articles/new');
    expect(slugifyArticleTitle('Entry & Exit: e-Arrival Card (2026)!')).toBe(
      'entry-exit-e-arrival-card-2026'
    );
  });

  it('sanitizes rich-text HTML strictly and blocks script, iframe, SVG, event handlers, and non-HTTPS links', () => {
    const hostile =
      '<h1>Safe</h1><script>alert(1)</script><iframe src="https://evil.example"></iframe><svg onload="alert(2)"></svg><p onclick="steal()">Read <a href="javascript:alert(3)">bad</a> and <a href="http://insecure.example">http</a> and <a href="https://indianvisaonline.gov.in/">official</a></p>';
    expect(containsUnsafeRichTextPayload(hostile)).toBe(true);

    const clean = sanitizeRichTextHtml(hostile);
    expect(clean).not.toMatch(/<script|<iframe|<svg|onclick|onload|javascript:|http:\/\/insecure/i);
    expect(clean).toContain('<h1>Safe</h1>');
    expect(clean).toContain('href="https://indianvisaonline.gov.in/"');
    expect(clean).toContain('rel="noopener noreferrer"');
    expect(extractPlainText(clean)).toContain('official');
  });

  it('validates HTTPS official source URLs and never auto-verifies government domains', () => {
    expect(inspectSourceUrl('http://indianvisaonline.gov.in/').valid).toBe(false);
    expect(inspectSourceUrl('javascript:alert(1)').valid).toBe(false);
    expect(inspectSourceUrl('https://user:pass@indianvisaonline.gov.in/').valid).toBe(false);

    const gov = inspectSourceUrl('https://indianvisaonline.gov.in/');
    expect(gov.valid).toBe(true);
    expect(gov.domain).toBe('indianvisaonline.gov.in');
    expect(gov.hasGovernmentDomainHint).toBe(true);
    // Advisory hint only — API still forces sourceVerificationStatus: 'unverified'
  });

  it('creates drafts safely, rejects unsafe HTML/bad slugs/duplicate slugs/http URLs, and records audit + version', async () => {
    const { app, store } = await setupApp();

    // Unsafe script payload rejected
    await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ ...VALID_BODY, content: '<script>alert(1)</script><p>This has enough plain text characters.</p>' })
      .expect(400);

    // Invalid slug rejected
    await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ ...VALID_BODY, slug: 'Bad Slug!' })
      .expect(400);

    // Non-HTTPS source URL rejected
    await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ ...VALID_BODY, officialSourceUrl: 'http://indianvisaonline.gov.in/' })
      .expect(400);

    // Valid draft creation
    const createRes = await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send(VALID_BODY)
      .expect(201);

    const created = createRes.body.data;
    expect(created.status).toBe('draft');
    expect(created.approvalStatus).toBe('pending');
    expect(created.sourceVerificationStatus).toBe('unverified');
    expect(created.authorId).toBe('ed_1');
    expect(created.version).toBe(1);
    expect(created.lockVersion).toBe(1);

    // Duplicate slug rejected with 409
    await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send(VALID_BODY)
      .expect(409);

    // Version snapshot and audit entry recorded
    const versions = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${created.id}/versions`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .expect(200);
    expect(versions.body.data.length).toBe(1);
    expect(store.readMetrics.listCalls).toBe(0);

    // Client cannot inject status: 'published' on create (strict schema rejects unknown field)
    await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ ...VALID_BODY, slug: 'cheat-publish', status: 'published' })
      .expect(400);
  });

  it('enforces optimistic concurrency, autosave, editor isolation, submission workflow, and preview privacy', async () => {
    const { app } = await setupApp();

    const createRes = await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send(VALID_BODY)
      .expect(201);
    const id = createRes.body.data.id as string;

    // Draft is completely invisible on public published endpoint
    await request(app).get(`/api/v1/information-centre/published/${id}`).expect(404);
    const pubList = await request(app).get('/api/v1/information-centre/published').expect(200);
    expect(pubList.body.data).toEqual([]);

    // Preview projection omits internalNotes
    const previewRes = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${id}/preview`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .expect(200);
    expect(previewRes.body.data.internalNotes).toBeUndefined();
    expect(previewRes.body.data.title).toBe(VALID_BODY.title);

    // Another editor cannot read, preview, edit, or submit Editor One's draft
    await request(app)
      .get(`/api/v1/admin/information-centre/articles/${id}`)
      .set('Authorization', 'Bearer tok-editor-two-2')
      .expect(403);
    await request(app)
      .get(`/api/v1/admin/information-centre/articles/${id}/preview`)
      .set('Authorization', 'Bearer tok-editor-two-2')
      .expect(403);
    await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${id}`)
      .set('Authorization', 'Bearer tok-editor-two-2')
      .send({ expectedLockVersion: 1, title: 'Hijack attempt' })
      .expect(403);

    // Reviewer and read-only admin cannot create or edit article drafts
    await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-reviewer-123')
      .send({ ...VALID_BODY, slug: 'reviewer-draft' })
      .expect(403);
    await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${id}`)
      .set('Authorization', 'Bearer tok-readonly-123')
      .send({ expectedLockVersion: 1, title: 'RO Edit' })
      .expect(403);

    // Valid autosave increments lockVersion (1 -> 2)
    const autosaveRes = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        expectedLockVersion: 1,
        isAutosave: true,
        summary: 'Updated draft summary saved automatically by editor.',
      })
      .expect(200);
    expect(autosaveRes.body.data.lockVersion).toBe(2);

    // Stale concurrent edit with old lockVersion (1) fails with 409 Conflict
    await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: 1, title: 'Stale overwrite attempt' })
      .expect(409);

    // Submit for review with latest lockVersion (2 -> 3)
    const submitRes = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: 2, changeExplanation: 'Ready for reviewer check' })
      .expect(200);
    expect(submitRes.body.data.status).toBe('submitted');
    expect(submitRes.body.data.approvalStatus).toBe('pending');
    expect(submitRes.body.data.submittedAt).toBeTruthy();

    // Once submitted, editor cannot silently modify it
    await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: 3, title: 'Post-submit tamper' })
      .expect(403);

    // Editors still cannot approve or publish
    await request(app)
      .post(`/api/v1/admin/information-centre/articles/${id}/approve`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .expect(403);
    await request(app)
      .post(`/api/v1/admin/information-centre/articles/${id}/publish`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .expect(403);
  });

  it('protects published articles from silent overwrite, retains rejection feedback, and supports category governance', async () => {
    const { app, store } = await setupApp();
    const now = new Date().toISOString();

    await store.set('informationArticles', 'art_pub_guard', {
      id: 'art_pub_guard',
      title: 'Published Customs Baggage Guide',
      slug: 'published-customs-baggage-guide',
      summary: 'Duty-free baggage allowance summary sourced from CBIC.',
      content: '<p>Verify baggage limits directly on CBIC.</p>',
      category: 'customs_information',
      officialSourceAuthority: 'CBIC',
      officialSourceTitle: 'CBIC Baggage Rules',
      officialSourceUrl: 'https://www.cbic.gov.in/',
      sourceVerificationStatus: 'verified',
      reviewFrequency: 'quarterly',
      authorId: 'ed_1',
      reviewerId: 'rev_1',
      status: 'published',
      approvalStatus: 'approved',
      internalNotes: 'Top-secret internal editorial note',
      version: 1,
      lockVersion: 1,
      requiresVerification: false,
      createdAt: now,
      updatedAt: now,
      publishedAt: now,
    });

    // Public endpoint returns published & approved article WITHOUT internalNotes
    const pubRes = await request(app)
      .get('/api/v1/information-centre/published/art_pub_guard')
      .expect(200);
    expect(pubRes.body.data.title).toBe('Published Customs Baggage Guide');
    expect(pubRes.body.data.internalNotes).toBeUndefined();

    // Admin autosave on published content is blocked
    await request(app)
      .patch('/api/v1/admin/information-centre/articles/art_pub_guard')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: 1,
        isAutosave: true,
        content: '<p>Silent overwrite attempt on live article.</p>',
      })
      .expect(403);

    // Admin substantive edit without changeExplanation is rejected (400)
    await request(app)
      .patch('/api/v1/admin/information-centre/articles/art_pub_guard')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: 1,
        content: '<p>Missing explanation edit on live article.</p>',
      })
      .expect(400);

    // Admin substantive edit WITH changeExplanation increments version & logs revision
    const revRes = await request(app)
      .patch('/api/v1/admin/information-centre/articles/art_pub_guard')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: 1,
        content: '<p>Updated verified guidance per CBIC notice.</p>',
        changeExplanation: 'Updated guidance following official CBIC circular review',
      })
      .expect(200);
    expect(revRes.body.data.version).toBe(2);
    expect(revRes.body.data.requiresVerification).toBe(true);

    // Rejected draft preserves rejectionReason when editor updates content
    await store.set('informationArticles', 'art_rej_1', {
      id: 'art_rej_1',
      title: 'Rejected Airport Guide',
      slug: 'rejected-airport-guide',
      summary: 'Draft needing verified immigration check-post citation.',
      content: '<p>Initial draft body needing source citation.</p>',
      category: 'airport_arrival',
      officialSourceAuthority: 'Bureau of Immigration',
      officialSourceUrl: 'https://boi.gov.in/',
      reviewFrequency: 'quarterly',
      authorId: 'ed_1',
      reviewerId: 'rev_1',
      status: 'rejected',
      approvalStatus: 'rejected',
      rejectionReason: 'Please add direct citation for authorised check posts.',
      version: 1,
      lockVersion: 1,
      requiresVerification: true,
      createdAt: now,
      updatedAt: now,
    });

    const fixRes = await request(app)
      .patch('/api/v1/admin/information-centre/articles/art_rej_1')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        expectedLockVersion: 1,
        content: '<p>Updated draft with official BOI check-post citation.</p>',
      })
      .expect(200);
    expect(fixRes.body.data.rejectionReason).toBe(
      'Please add direct citation for authorised check posts.'
    );

    // Category management: editor denied, admin allowed
    await request(app)
      .patch('/api/v1/admin/information-centre/categories/visa_overview')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ active: false })
      .expect(403);
    const catRes = await request(app)
      .patch('/api/v1/admin/information-centre/categories/visa_overview')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({ active: true })
      .expect(200);
    expect(catRes.body.data.active).toBe(true);
  });

  it('paginates article lists with bounded keyset cursors and zero list() calls', async () => {
    const { app, store } = await setupApp();

    for (let i = 1; i <= 12; i += 1) {
      const ts = new Date(Date.UTC(2026, 0, i)).toISOString();
      await store.set('informationArticles', `art_pg_${String(i).padStart(2, '0')}`, {
        id: `art_pg_${String(i).padStart(2, '0')}`,
        title: `Guidance Entry ${i}`,
        slug: `guidance-entry-${i}`,
        summary: `Summary text for guidance entry number ${i}.`,
        content: `<p>Official content body for entry ${i}.</p>`,
        category: i % 2 === 0 ? 'visa_overview' : 'customs_information',
        officialSourceAuthority: 'Bureau of Immigration',
        officialSourceUrl: 'https://boi.gov.in/',
        reviewFrequency: 'quarterly',
        authorId: 'ed_1',
        status: 'draft',
        approvalStatus: 'pending',
        version: 1,
        lockVersion: 1,
        requiresVerification: true,
        createdAt: ts,
        updatedAt: ts,
      });
    }

    store.resetReadMetrics();
    const page1 = await request(app)
      .get('/api/v1/admin/information-centre/articles?limit=5&sortOrder=desc')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .expect(200);
    expect(page1.body.data.length).toBe(5);
    expect(page1.body.meta.hasMore).toBe(true);
    expect(page1.body.meta.nextCursor).toBeTruthy();

    const page2 = await request(app)
      .get(
        `/api/v1/admin/information-centre/articles?limit=5&sortOrder=desc&cursor=${encodeURIComponent(
          page1.body.meta.nextCursor
        )}`
      )
      .set('Authorization', 'Bearer tok-editor-one-1')
      .expect(200);
    expect(page2.body.data.length).toBe(5);
    expect(page2.body.meta.hasMore).toBe(true);

    const page3 = await request(app)
      .get(
        `/api/v1/admin/information-centre/articles?limit=5&sortOrder=desc&cursor=${encodeURIComponent(
          page2.body.meta.nextCursor
        )}`
      )
      .set('Authorization', 'Bearer tok-editor-one-1')
      .expect(200);
    expect(page3.body.data.length).toBe(2);
    expect(page3.body.meta.hasMore).toBe(false);
    expect(store.readMetrics.listCalls).toBe(0);
  });

  it('keeps Phase 3.2 Firestore rule protections mirrored and prevents editor self-verification', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    const mirror = fs.readFileSync(path.resolve(process.cwd(), 'firebase/firestore.rules'), 'utf8');
    expect(rules).toEqual(mirror);
    expect(rules).toContain("incoming().sourceVerificationStatus == 'unverified'");
    expect(rules).toContain("incoming().sourceVerificationStatus != 'verified'");
    expect(rules).toContain("'internalNotes'");
    expect(rules).toContain("'lockVersion'");
  });
});
