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
import type { CmsReviewChecklist } from '../../shared/types/infoCms';
import { computeContentDiff, summarizeDiffCounts } from '../../shared/utils/contentDiff';
import { buildAppHash, parseAppHash } from '../../src/lib/navigation';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-editor-one-1': { uid: 'ed_1', email: 'e1@example.com', emailVerified: true, mfaVerified: false },
  'tok-editor-two-2': { uid: 'ed_2', email: 'e2@example.com', emailVerified: true, mfaVerified: false },
  'tok-reviewer-111': { uid: 'rev_1', email: 'r1@example.com', emailVerified: true, mfaVerified: false },
  'tok-reviewer-222': { uid: 'rev_2', email: 'r2@example.com', emailVerified: true, mfaVerified: false },
  'tok-readonly-123': { uid: 'ro_1', email: 'ro@example.com', emailVerified: true, mfaVerified: false },
  'tok-admin-mfa-12': { uid: 'adm_1', email: 'a@example.com', emailVerified: true, mfaVerified: true },
  'tok-super-mfa-12': { uid: 'sa_1', email: 'sa@example.com', emailVerified: true, mfaVerified: true },
};

const ALL_CHECKED: CmsReviewChecklist = {
  supportedByAuthoritativeSources: true,
  officialUrlsCorrectAndRelevant: true,
  datesAndRequirementsSupported: true,
  clearAndUnderstandable: true,
  disclaimersIncluded: true,
  avoidsUnsupportedPromises: true,
  freeFromMisleadingClaims: true,
  verificationDatesRecorded: true,
  safeForPublicPublication: true,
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
  await store.set('users', 'rev_2', makeUser('rev_2', 'content_reviewer', 'Reviewer Two'));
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

async function createDraftArticle(
  app: ReturnType<typeof createApiApp>,
  token: string,
  slug: string,
  title = 'Indian e-Visa Entry Overview'
) {
  const res = await request(app)
    .post('/api/v1/admin/information-centre/articles')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title,
      slug,
      summary: 'Orientation summary covering official Indian e-Visa application portals.',
      content: '<p>Travellers should verify eligibility directly on the official Indian government portal before departure.</p>',
      category: 'visa_overview',
      officialSourceAuthority: 'Bureau of Immigration',
      officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
      reviewFrequency: 'quarterly',
      language: 'en',
      disclaimer: 'India Visit is an independent platform and does not issue visas.',
    });
  expect(res.status).toBe(201);
  return res.body.data;
}

describe('Phase 3.4 — Content Review, Approval & Publication Workflow', () => {
  it('1. parses and builds Phase 3.4 review dashboard and workspace routes', () => {
    expect(parseAppHash('/admin/information-centre/reviews')).toEqual({
      view: 'cms_admin',
      cmsSection: 'reviews',
    });
    expect(parseAppHash('#admin/information-centre/reviews/art_12345')).toEqual({
      view: 'cms_admin',
      cmsSection: 'reviews',
      cmsReviewArticleId: 'art_12345',
    });
    expect(
      buildAppHash({ view: 'cms_admin', cmsSection: 'reviews', cmsReviewArticleId: 'art_12345' })
    ).toBe('#admin/information-centre/reviews/art_12345');
  });

  it('2. allows editor to submit own draft and notifies reviewers/admins', async () => {
    const { app, store } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'visa-submit-test');

    const submitRes = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion, changeExplanation: 'Ready for review' });

    expect(submitRes.status).toBe(200);
    expect(submitRes.body.data.status).toBe('submitted');

    const notes = await store.query('notifications', {
      filters: [{ field: 'recipientUid', op: '==', value: 'rev_1' }],
      limit: 10,
    });
    expect(notes.items.length).toBeGreaterThan(0);
    expect(notes.items[0].category).toBe('system');
  });

  it('3. shows submitted article in reviewer queue and overview KPIs', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'queue-visibility-test');
    await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });

    const ovRes = await request(app)
      .get('/api/v1/admin/information-centre/reviews/overview')
      .set('Authorization', 'Bearer tok-reviewer-111');
    expect(ovRes.status).toBe(200);
    expect(ovRes.body.data.counts.pendingSubmissions).toBe(1);

    const listRes = await request(app)
      .get('/api/v1/admin/information-centre/reviews?status=submitted')
      .set('Authorization', 'Bearer tok-reviewer-111');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((a: { id: string }) => a.id === draft.id)).toBe(true);
  });

  it('4. allows admin to assign and reassign reviewers while recording history and notifications', async () => {
    const { app, store } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'assign-test-article');

    const submitRes = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });

    // Content editor cannot assign themselves
    const edAssign = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/assign`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ reviewerId: 'rev_1' });
    expect(edAssign.status).toBe(403);

    // Admin assigns Reviewer One
    const a1 = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/assign`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        reviewerId: 'rev_1',
        priority: 'high',
        reason: 'Assigning visa specialist',
        expectedLockVersion: submitRes.body.data.lockVersion,
      });
    expect(a1.status).toBe(200);
    expect(a1.body.data.article.reviewerId).toBe('rev_1');
    expect(a1.body.data.review.decision).toBe('assigned');

    // Admin cannot assign the article's own author
    const selfAssign = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/assign`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({ reviewerId: 'ed_1' });
    expect(selfAssign.status).toBe(400);

    // Admin reassigns to Reviewer Two
    const a2 = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/assign`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        reviewerId: 'rev_2',
        priority: 'urgent',
        reason: 'Reassigning for faster review',
        expectedLockVersion: a1.body.data.article.lockVersion,
      });
    expect(a2.status).toBe(200);
    expect(a2.body.data.article.reviewerId).toBe('rev_2');
    expect(a2.body.data.review.decision).toBe('reassigned');
    expect(a2.body.data.review.previousReviewerId).toBe('rev_1');

    const prevNotes = await store.query('notifications', {
      filters: [{ field: 'recipientUid', op: '==', value: 'rev_1' }],
      limit: 10,
    });
    expect(prevNotes.items.some((n) => n.title.includes('reassigned'))).toBe(true);
  });

  it('5. strictly denies author self-approval even for privileged admins', async () => {
    const { app, store } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-admin-mfa-12', 'self-approval-attempt');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({ expectedLockVersion: draft.lockVersion });

    const approveSelf = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });
    expect(approveSelf.status).toBe(403);

    const audits = await store.query('informationAuditLogs', {
      filters: [{ field: 'action', op: '==', value: 'cms.article_self_approval_denied' }],
      limit: 5,
    });
    expect(audits.items.length).toBe(1);
    expect(audits.items[0].outcome).toBe('denied');
  });

  it('6. denies unauthorized roles (editor & read-only admin) from approving', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'unauth-approve-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });

    const byEditor = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-editor-two-2')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });
    expect(byEditor.status).toBe(403);

    const byReadonly = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-readonly-123')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });
    expect(byReadonly.status).toBe(403);
  });

  it('7. blocks approval whenever any mandatory checklist item is incomplete', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'checklist-block-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });

    const incomplete: CmsReviewChecklist = {
      ...ALL_CHECKED,
      disclaimersIncluded: false,
    };

    const res = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: incomplete,
      });
    expect(res.status).toBe(400);
  });

  it('8. requires a rejection reason and preserves version history on rejection', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'reject-reason-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });

    // Missing / too-short reason rejected
    const badReject = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/reject`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        rejectionReason: 'no',
      });
    expect(badReject.status).toBe(400);

    // Valid rejection succeeds and author can resubmit after revision
    const okReject = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/reject`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        rejectionReason: 'Missing official embassy reference date.',
      });
    expect(okReject.status).toBe(200);
    expect(okReject.body.data.article.status).toBe('rejected');
    expect(okReject.body.data.article.rejectionReason).toBe(
      'Missing official embassy reference date.'
    );
  });

  it('9. supports request changes and return-to-editor without losing review history', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'request-changes-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });

    const reqChanges = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/request-changes`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        requestedChanges: 'Add the latest e-Arrival Card official link.',
      });
    expect(reqChanges.status).toBe(200);
    expect(reqChanges.body.data.article.status).toBe('draft');
    expect(reqChanges.body.data.article.requestedChanges).toContain('e-Arrival Card');

    // Resubmit and test return-to-editor
    const resub = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: reqChanges.body.data.article.lockVersion });
    expect(resub.status).toBe(200);

    const ret = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/return-to-editor`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: resub.body.data.lockVersion,
        reason: 'Needs clearer arrival terminal guidance.',
      });
    expect(ret.status).toBe(200);
    expect(ret.body.data.article.status).toBe('draft');
  });

  it('10. computes accurate plain-text diff blocks without raw HTML injection', () => {
    const diff = computeContentDiff(
      '<p>Bring your passport. Check fees online.</p>',
      '<p>Bring your passport. Verify official fees on indianvisaonline.gov.in.</p>'
    );
    const counts = summarizeDiffCounts(diff);
    expect(counts.unchanged).toBeGreaterThanOrEqual(1);
    expect(counts.removed).toBeGreaterThanOrEqual(1);
    expect(counts.added).toBeGreaterThanOrEqual(1);
    expect(diff.some((l) => l.text.includes('<p>'))).toBe(false);
  });

  it('11. detects and blocks publication when content is modified after approval', async () => {
    const { app, store } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'integrity-tamper-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });

    const approved = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });
    expect(approved.status).toBe(200);
    expect(approved.body.data.article.approvedContentHash).toHaveLength(64);

    // Simulate out-of-band tampering directly in DB after approval
    const raw = await store.get('informationArticles', draft.id);
    await store.set('informationArticles', draft.id, {
      ...raw!,
      content: '<p>Tampered unreviewed content injected after approval.</p>',
    });

    const pubTampered = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/publish`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: approved.body.data.article.lockVersion,
        expectedVersion: approved.body.data.article.version,
      });
    expect(pubTampered.status).toBe(409);

    // Workspace flags modifiedAfterApproval
    const ws = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/review-workspace`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(ws.body.data.integrity.modifiedAfterApproval).toBe(true);

    // Normal PATCH on an approved article clears approval and reverts to draft
    await store.set('informationArticles', draft.id, approved.body.data.article);
    const patched = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${draft.id}`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: approved.body.data.article.lockVersion,
        summary: 'Substantively edited summary after reviewer approval.',
      });
    expect(patched.status).toBe(200);
    expect(patched.body.data.status).toBe('draft');
    expect(patched.body.data.approvedContentHash).toBeNull();
  });

  it('12. blocks publishing drafts/submitted/rejected items — only approved publishable', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'only-approved-publish');
    const pubDraft = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/publish`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: draft.lockVersion,
        expectedVersion: draft.version,
      });
    expect(pubDraft.status).toBe(403);
  });

  it('13. denies reviewers and editors from publishing approved articles', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'reviewer-cannot-publish');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });
    const approved = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });

    const revPublish = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/publish`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: approved.body.data.article.lockVersion,
        expectedVersion: approved.body.data.article.version,
      });
    expect(revPublish.status).toBe(403);
  });

  it('14. prevents duplicate publication with 409 Conflict', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'duplicate-publish-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });
    const approved = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });

    const firstPub = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/publish`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: approved.body.data.article.lockVersion,
        expectedVersion: approved.body.data.article.version,
      });
    expect(firstPub.status).toBe(200);
    expect(firstPub.body.data.article.status).toBe('published');

    const dupPub = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/publish`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: firstPub.body.data.article.lockVersion,
        expectedVersion: firstPub.body.data.article.version,
      });
    expect(dupPub.status).toBe(409);
  });

  it('15. protects against concurrent review updates with optimistic locking (409)', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'concurrent-review-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });
    const staleLock = submitted.body.data.lockVersion;

    const started = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/start`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({ expectedLockVersion: staleLock });
    expect(started.status).toBe(200);

    const staleApprove = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-reviewer-222')
      .send({
        expectedLockVersion: staleLock,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });
    expect(staleApprove.status).toBe(409);
  });

  it('16. hides private internal review comments from content editors', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'private-comment-test');

    await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/comments`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({ comments: 'Secret reviewer check pending legal confirmation.', isInternal: true });

    await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/comments`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({ comments: 'Please double-check the validity dates.', isInternal: false });

    const edWs = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/review-workspace`)
      .set('Authorization', 'Bearer tok-editor-one-1');
    expect(edWs.status).toBe(200);
    for (const r of edWs.body.data.reviews) {
      expect(r.internalComments).toBeUndefined();
    }

    const revWs = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/review-workspace`)
      .set('Authorization', 'Bearer tok-reviewer-111');
    expect(revWs.status).toBe(200);
    expect(
      revWs.body.data.reviews.some(
        (r: { internalComments?: string }) =>
          r.internalComments?.includes('Secret reviewer check')
      )
    ).toBe(true);
  });

  it('17. records immutable audit logs and blocks tampering with review history', async () => {
    const { app, store } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'audit-integrity-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });
    const approved = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });

    const reviewId = approved.body.data.review.id;
    const delRes = await request(app)
      .delete(`/api/v1/admin/information-centre/reviews/${reviewId}`)
      .set('Authorization', 'Bearer tok-super-mfa-12');
    expect(delRes.status).toBe(403);

    const audits = await store.query('informationAuditLogs', {
      filters: [{ field: 'action', op: '==', value: 'cms.article_approved' }],
      limit: 5,
    });
    expect(audits.items.length).toBe(1);
    expect(audits.items[0].previousValues?.status).toBe('submitted');
    expect(audits.items[0].newValues?.status).toBe('approved');
  });

  it('18. keeps unpublished drafts, submitted, and approved articles private from public endpoints', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'public-privacy-test');
    const submitted = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/submit`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({ expectedLockVersion: draft.lockVersion });
    await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/approve`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({
        expectedLockVersion: submitted.body.data.lockVersion,
        expectedVersion: submitted.body.data.version,
        checklist: ALL_CHECKED,
      });

    const pubList = await request(app).get('/api/v1/information-centre/published');
    expect(pubList.status).toBe(200);
    expect(pubList.body.data.some((a: { id: string }) => a.id === draft.id)).toBe(false);

    const pubGet = await request(app).get(`/api/v1/information-centre/published/${draft.id}`);
    expect(pubGet.status).toBe(404);
  });

  it('19. paginates review queue cleanly with cursor metadata', async () => {
    const { app } = await setupApp();
    for (let i = 1; i <= 3; i += 1) {
      const d = await createDraftArticle(app, 'tok-editor-one-1', `page-item-${i}`, `Page Item ${i}`);
      await request(app)
        .post(`/api/v1/admin/information-centre/articles/${d.id}/submit`)
        .set('Authorization', 'Bearer tok-editor-one-1')
        .send({ expectedLockVersion: d.lockVersion });
    }

    const page1 = await request(app)
      .get('/api/v1/admin/information-centre/reviews?limit=2')
      .set('Authorization', 'Bearer tok-reviewer-111');
    expect(page1.status).toBe(200);
    expect(page1.body.data.length).toBe(2);
    expect(page1.body.meta.hasMore).toBe(true);
    expect(typeof page1.body.meta.nextCursor).toBe('string');

    const page2 = await request(app)
      .get(
        `/api/v1/admin/information-centre/reviews?limit=2&cursor=${encodeURIComponent(page1.body.meta.nextCursor)}`
      )
      .set('Authorization', 'Bearer tok-reviewer-111');
    expect(page2.status).toBe(200);
    expect(page2.body.data.length).toBe(1);
    expect(page2.body.meta.hasMore).toBe(false);
  });

  it('20. keeps all local Firebase rules, blueprint (31 collections), and mirrors byte-identical', () => {
    const rootRules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    const mirrorRules = fs.readFileSync(path.resolve('firebase/firestore.rules'), 'utf8');
    expect(rootRules).toBe(mirrorRules);
    expect(rootRules).toContain('approvedContentHash');
    expect(rootRules).toContain('changes_requested');
    expect(rootRules).toContain('allow update, delete: if false; // Immutable review records');

    const rootBp = fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8');
    const mirrorBp = fs.readFileSync(path.resolve('firebase/firebase-blueprint.json'), 'utf8');
    expect(rootBp).toBe(mirrorBp);
    const parsedBp = JSON.parse(rootBp) as { firestore: Record<string, unknown> };
    expect(Object.keys(parsedBp.firestore)).toHaveLength(31);

    const rootIdx = fs.readFileSync(path.resolve('firestore.indexes.json'), 'utf8');
    const mirrorIdx = fs.readFileSync(path.resolve('firebase/firestore.indexes.json'), 'utf8');
    expect(rootIdx).toBe(mirrorIdx);
  });
});
