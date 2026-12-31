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
import type { CmsReviewChecklist, InformationAuditLogRecord } from '../../shared/types/infoCms';
import { escapeCsvCell, redactAuditMap } from '../../shared/utils/auditRedaction';
import { compareArticleSnapshots } from '../../shared/utils/contentDiff';
import { buildAppHash, parseAppHash } from '../../src/lib/navigation';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-editor-one-1': { uid: 'ed_1', email: 'e1@example.com', emailVerified: true, mfaVerified: false },
  'tok-editor-two-2': { uid: 'ed_2', email: 'e2@example.com', emailVerified: true, mfaVerified: false },
  'tok-reviewer-111': { uid: 'rev_1', email: 'r1@example.com', emailVerified: true, mfaVerified: false },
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
  overrides: Record<string, unknown> = {}
) {
  const res = await request(app)
    .post('/api/v1/admin/information-centre/articles')
    .set('Authorization', `Bearer ${token}`)
    .send({
      title: 'Indian e-Visa Entry Overview',
      slug,
      summary: 'Orientation summary covering official Indian e-Visa portals.',
      content:
        '<h2>Eligibility</h2><p>Travellers should verify eligibility directly on the official portal.</p>',
      category: 'visa_overview',
      officialSourceAuthority: 'Bureau of Immigration',
      officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
      reviewFrequency: 'quarterly',
      language: 'en',
      disclaimer: 'India Visit is an independent platform and does not issue visas.',
      ...overrides,
    });
  expect(res.status).toBe(201);
  return res.body.data;
}

async function submitApprovePublish(
  app: ReturnType<typeof createApiApp>,
  article: { id: string; lockVersion: number; version: number }
) {
  const submitted = await request(app)
    .post(`/api/v1/admin/information-centre/articles/${article.id}/submit`)
    .set('Authorization', 'Bearer tok-editor-one-1')
    .send({
      expectedLockVersion: article.lockVersion,
      changeExplanation: 'Submitting draft for independent verification',
    });
  expect(submitted.status).toBe(200);

  const approved = await request(app)
    .post(`/api/v1/admin/information-centre/articles/${article.id}/approve`)
    .set('Authorization', 'Bearer tok-reviewer-111')
    .send({
      expectedLockVersion: submitted.body.data.lockVersion,
      expectedVersion: submitted.body.data.version,
      checklist: ALL_CHECKED,
    });
  expect(approved.status).toBe(200);

  const published = await request(app)
    .post(`/api/v1/admin/information-centre/articles/${article.id}/publish`)
    .set('Authorization', 'Bearer tok-admin-mfa-12')
    .send({
      expectedLockVersion: approved.body.data.article.lockVersion,
      expectedVersion: approved.body.data.article.version,
    });
  expect(published.status).toBe(200);
  return published.body.data.article;
}

describe('Phase 3.5 — Content Version History & Audit Logging', () => {
  it('0. parses and builds Phase 3.5 history and audit log routes', () => {
    expect(parseAppHash('/admin/information-centre/articles/art_abc/history')).toEqual({
      view: 'cms_admin',
      cmsSection: 'articles',
      cmsHistoryArticleId: 'art_abc',
    });
    expect(
      buildAppHash({
        view: 'cms_admin',
        cmsSection: 'articles',
        cmsHistoryArticleId: 'art_abc',
      })
    ).toBe('#admin/information-centre/articles/art_abc/history');

    expect(parseAppHash('/admin/information-centre/audit-logs')).toEqual({
      view: 'cms_admin',
      cmsSection: 'audit-logs',
    });
    expect(buildAppHash({ view: 'cms_admin', cmsSection: 'audit-logs' })).toBe(
      '#admin/information-centre/audit-logs'
    );
  });

  it('1. creates sequential version snapshots automatically on create and non-autosave edits, and rolls back on transaction error', async () => {
    const { app, store } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'seq-versions-test');
    expect(draft.version).toBe(1);

    const edit2 = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${draft.id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        expectedLockVersion: draft.lockVersion,
        content: '<h2>Eligibility</h2><p>Updated step two guidance with airport checks.</p>',
        changeExplanation: 'Clarified airport arrival check wording',
      });
    expect(edit2.status).toBe(200);
    expect(edit2.body.data.version).toBe(2);

    const edit3 = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${draft.id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        expectedLockVersion: edit2.body.data.lockVersion,
        summary: 'Refined summary after editorial check.',
        changeExplanation: 'Tightened summary clarity',
      });
    expect(edit3.status).toBe(200);
    expect(edit3.body.data.version).toBe(3);

    // Failed save (invalid payload) must NOT create a new version
    const badSave = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${draft.id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        expectedLockVersion: edit3.body.data.lockVersion,
        officialSourceUrl: 'http://insecure.example.com',
      });
    expect(badSave.status).toBe(400);

    const history = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/history`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(history.status).toBe(200);
    const numbers = history.body.data.versions.map((v: { versionNumber: number }) => v.versionNumber);
    expect(numbers).toEqual([3, 2, 1]);

    // Verify InMemoryTestDataStore.runTransaction rolls back on thrown error
    const beforeCount = (
      await store.query('informationVersions', {
        filters: [{ field: 'articleId', op: '==', value: draft.id }],
        limit: 10,
      })
    ).items.length;

    await expect(
      store.runTransaction(async (tx) => {
        await tx.set('informationVersions', 'ver_rollback_probe', {
          ...history.body.data.versions[0],
          id: 'ver_rollback_probe',
          versionNumber: 99,
        });
        throw new Error('Simulated transaction failure');
      })
    ).rejects.toThrow('Simulated transaction failure');

    expect(await store.get('informationVersions', 'ver_rollback_probe')).toBeNull();
    const afterCount = (
      await store.query('informationVersions', {
        filters: [{ field: 'articleId', op: '==', value: draft.id }],
        limit: 10,
      })
    ).items.length;
    expect(afterCount).toBe(beforeCount);
  });

  it('2. enforces version snapshot immutability on PUT/PATCH/DELETE', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'immutable-version-test');
    const history = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/history`)
      .set('Authorization', 'Bearer tok-super-mfa-12');
    const v1 = history.body.data.versions[0];

    for (const method of ['put', 'patch', 'delete'] as const) {
      const res = await request(app)
        [method](`/api/v1/admin/information-centre/articles/${draft.id}/versions/${v1.id}`)
        .set('Authorization', 'Bearer tok-super-mfa-12')
        .send({ updatedContent: '<p>Tampered</p>' });
      expect(res.status).toBe(403);
    }

    const detail = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/versions/${v1.id}`)
      .set('Authorization', 'Bearer tok-super-mfa-12');
    expect(detail.status).toBe(200);
    expect(detail.body.data.updatedContent).toBe(v1.updatedContent);
  });

  it('3. rejects concurrent editing and restore conflicts with 409', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'concurrent-edit-lock');
    const staleLock = draft.lockVersion;

    const okEdit = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${draft.id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        expectedLockVersion: staleLock,
        summary: 'First writer updates summary cleanly.',
        changeExplanation: 'First writer change',
      });
    expect(okEdit.status).toBe(200);

    const conflictEdit = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${draft.id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        expectedLockVersion: staleLock,
        summary: 'Stale writer attempts overwrite.',
        changeExplanation: 'Stale writer change',
      });
    expect(conflictEdit.status).toBe(409);
  });

  it('4. compares any two versions and against current live state across headings, metadata, sources, and applicability', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'compare-versions-test', {
      title: 'Original Visa Guide',
      nationalityApplicability: ['UK', 'US'],
      officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
    });

    const edit2 = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${draft.id}`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        expectedLockVersion: draft.lockVersion,
        title: 'Updated Visa Guide',
        content:
          '<h2>Eligibility</h2><h3>Required Passport Validity</h3><p>Carry a passport valid for six months.</p>',
        officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/Registration',
        nationalityApplicability: ['UK', 'US', 'CA'],
        changeExplanation: 'Added passport validity heading and source URL',
      });
    expect(edit2.status).toBe(200);

    const history = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/history`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    const v1 = history.body.data.versions.find((v: { versionNumber: number }) => v.versionNumber === 1);
    const v2 = history.body.data.versions.find((v: { versionNumber: number }) => v.versionNumber === 2);

    const cmpRes = await request(app)
      .get(
        `/api/v1/admin/information-centre/articles/${draft.id}/versions/compare?from=${v1.id}&to=${v2.id}`
      )
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(cmpRes.status).toBe(200);
    expect(cmpRes.body.data.isComparingWithCurrent).toBe(false);
    expect(cmpRes.body.data.diff.headingChanges.added).toContain('Required Passport Validity');
    expect(
      cmpRes.body.data.diff.metadataChanges.some((c: { field: string }) => c.field === 'title')
    ).toBe(true);
    expect(
      cmpRes.body.data.diff.sourceChanges.some(
        (c: { field: string }) => c.field === 'officialSourceUrl'
      )
    ).toBe(true);
    expect(
      cmpRes.body.data.diff.applicabilityChanges.some(
        (c: { field: string }) => c.field === 'nationalityApplicability'
      )
    ).toBe(true);
    expect(cmpRes.body.data.diff.sideBySideRows.length).toBeGreaterThan(0);

    const cmpCurrent = await request(app)
      .get(
        `/api/v1/admin/information-centre/articles/${draft.id}/versions/compare?from=${v1.id}&to=current`
      )
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(cmpCurrent.status).toBe(200);
    expect(cmpCurrent.body.data.isComparingWithCurrent).toBe(true);

    // Direct unit check ensures no raw HTML tags appear in diff lines
    const unit = compareArticleSnapshots(
      { content: '<h1>Old Title</h1><p>Old paragraph.</p>' },
      { content: '<h1>New Title</h1><p>New paragraph.</p>' }
    );
    expect(unit.contentLines.some((l) => l.text.includes('<h1>'))).toBe(false);
    expect(unit.hasAnyChange).toBe(true);
  });

  it('5. restores non-published article as a new sequential draft version, preserves history & authorId, and denies unauthorized roles', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'restore-draft-test', {
      title: 'Original Title v1',
    });

    const edit2 = await request(app)
      .patch(`/api/v1/admin/information-centre/articles/${draft.id}`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: draft.lockVersion,
        title: 'Modified Title v2',
        changeExplanation: 'Testing version modification before restore',
      });
    expect(edit2.status).toBe(200);

    const history = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/history`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    const v1 = history.body.data.versions.find((v: { versionNumber: number }) => v.versionNumber === 1);

    // Editors and reviewers cannot restore versions
    for (const tok of ['tok-editor-one-1', 'tok-reviewer-111', 'tok-readonly-123']) {
      const denied = await request(app)
        .post(`/api/v1/admin/information-centre/articles/${draft.id}/versions/${v1.id}/restore`)
        .set('Authorization', `Bearer ${tok}`)
        .send({
          expectedLockVersion: edit2.body.data.lockVersion,
          changeExplanation: 'Unauthorized restore attempt',
        });
      expect(denied.status).toBe(403);
    }

    // Missing/short explanation rejected
    const badReason = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/versions/${v1.id}/restore`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: edit2.body.data.lockVersion,
        changeExplanation: 'no',
      });
    expect(badReason.status).toBe(400);

    // Stale lockVersion returns 409
    const staleRestore = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/versions/${v1.id}/restore`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: draft.lockVersion,
        changeExplanation: 'Attempting restore with stale lock version',
      });
    expect(staleRestore.status).toBe(409);

    // Authorized restore succeeds as v3 draft/pending, NEVER auto-approved/published
    const restored = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/versions/${v1.id}/restore`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: edit2.body.data.lockVersion,
        changeExplanation: 'Reverting unapproved wording back to verified v1 text',
      });
    expect(restored.status).toBe(200);
    expect(restored.body.data.mode).toBe('new_draft_version');
    expect(restored.body.data.article.version).toBe(3);
    expect(restored.body.data.article.status).toBe('draft');
    expect(restored.body.data.article.approvalStatus).toBe('pending');
    expect(restored.body.data.article.approvedByUid).toBeNull();
    expect(restored.body.data.article.publishedAt).toBeNull();
    expect(restored.body.data.article.authorId).toBe('ed_1');
    expect(restored.body.data.article.title).toBe('Original Title v1');
    expect(restored.body.data.article.restoredFromVersionId).toBe(v1.id);

    const afterHistory = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/history`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(afterHistory.body.data.versions.length).toBe(3);
  });

  it('6. restores published article into a separate draft copy leaving the live published article untouched, with idempotency protection', async () => {
    const { app, store } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'restore-published-safe', {
      title: 'Live Published Visa Guide',
    });
    const published = await submitApprovePublish(app, draft);
    expect(published.status).toBe('published');

    const history = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/history`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    const v1 = history.body.data.versions.find((v: { versionNumber: number }) => v.versionNumber === 1);

    const restoreRes = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${published.id}/versions/${v1.id}/restore`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: published.lockVersion,
        changeExplanation: 'Preparing draft copy from v1 for editorial review',
        idempotencyKey: 'idem-restore-pub-12345',
      });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.mode).toBe('draft_copy');
    const copy = restoreRes.body.data.article;
    expect(copy.id).not.toBe(published.id);
    expect(copy.status).toBe('draft');
    expect(copy.approvalStatus).toBe('pending');
    expect(copy.publishedAt).toBeNull();
    expect(copy.approvedByUid).toBeNull();
    expect(copy.authorId).toBe('ed_1');
    expect(copy.restoredFromArticleId).toBe(published.id);
    expect(copy.restoredFromVersionId).toBe(v1.id);

    // Live published article must remain completely untouched
    const live = await store.get('informationArticles', published.id);
    expect(live?.status).toBe('published');
    expect(live?.title).toBe('Live Published Visa Guide');

    // Replaying same idempotencyKey returns the exact same draft copy
    const replay = await request(app)
      .post(`/api/v1/admin/information-centre/articles/${published.id}/versions/${v1.id}/restore`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        expectedLockVersion: published.lockVersion,
        changeExplanation: 'Preparing draft copy from v1 for editorial review',
        idempotencyKey: 'idem-restore-pub-12345',
      });
    expect(replay.status).toBe(200);
    expect(replay.body.data.idempotentReplay).toBe(true);
    expect(replay.body.data.article.id).toBe(copy.id);

    // Only one audit record was created due to dedupKey
    const restoreAudits = await store.query('informationAuditLogs', {
      filters: [{ field: 'action', op: '==', value: 'cms.article_version_restored' }],
      limit: 10,
    });
    expect(restoreAudits.items.length).toBe(1);
  });

  it('7. links review and publication history to exact version numbers and restricts internal fields by role', async () => {
    const { app } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'history-linkage-test');

    await request(app)
      .post(`/api/v1/admin/information-centre/articles/${draft.id}/review/comments`)
      .set('Authorization', 'Bearer tok-reviewer-111')
      .send({ comments: 'Confidential reviewer note for legal team.', isInternal: true });

    const published = await submitApprovePublish(app, draft);
    expect(published.publishedAt).toBeTruthy();
    expect(published.publishedByUid).toBe('adm_1');

    // Content editor sees history without internalComments and without auditEvents
    const edHistory = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/history`)
      .set('Authorization', 'Bearer tok-editor-one-1');
    expect(edHistory.status).toBe(200);
    expect(edHistory.body.data.canViewAuditLogs).toBe(false);
    expect(edHistory.body.data.auditEvents).toEqual([]);
    for (const r of edHistory.body.data.reviews) {
      expect(r.internalComments).toBeUndefined();
    }

    // Admin sees full history including linked publication snapshot & audit trail
    const admHistory = await request(app)
      .get(`/api/v1/admin/information-centre/articles/${draft.id}/history`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(admHistory.status).toBe(200);
    expect(admHistory.body.data.canViewAuditLogs).toBe(true);
    expect(admHistory.body.data.auditEvents.length).toBeGreaterThanOrEqual(3);

    const pubSnap = admHistory.body.data.versions.find(
      (v: { articleStatus: string }) => v.articleStatus === 'published'
    );
    expect(pubSnap).toBeTruthy();
    expect(pubSnap.publishedAt).toBeTruthy();
    expect(pubSnap.publishedByUid).toBe('adm_1');
    expect(pubSnap.contentHash).toHaveLength(64);
  });

  it('8. enforces strict audit log access, denies reviewer/editor export, and blocks audit updates/deletes', async () => {
    const { app, store } = await setupApp();
    const draft = await createDraftArticle(app, 'tok-editor-one-1', 'audit-access-matrix');
    await submitApprovePublish(app, draft);

    // Content editor is denied list, detail, and export
    expect(
      (
        await request(app)
          .get('/api/v1/admin/information-centre/audit-logs')
          .set('Authorization', 'Bearer tok-editor-one-1')
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/admin/information-centre/audit-logs/export?format=csv')
          .set('Authorization', 'Bearer tok-editor-one-1')
      ).status
    ).toBe(403);

    // Content reviewer can read timeline but MUST be denied export (403)
    const revList = await request(app)
      .get('/api/v1/admin/information-centre/audit-logs')
      .set('Authorization', 'Bearer tok-reviewer-111');
    expect(revList.status).toBe(200);
    expect(revList.body.data.length).toBeGreaterThan(0);

    const revExport = await request(app)
      .get('/api/v1/admin/information-centre/audit-logs/export?format=json')
      .set('Authorization', 'Bearer tok-reviewer-111');
    expect(revExport.status).toBe(403);

    const deniedLogs = await store.query('informationAuditLogs', {
      filters: [{ field: 'action', op: '==', value: 'cms.audit_export_denied' }],
      limit: 5,
    });
    expect(deniedLogs.items.length).toBe(1);

    // Read-only admin, admin, and super_admin can export CSV and JSON
    const roCsv = await request(app)
      .get('/api/v1/admin/information-centre/audit-logs/export?format=csv')
      .set('Authorization', 'Bearer tok-readonly-123');
    expect(roCsv.status).toBe(200);
    expect(roCsv.headers['content-type']).toContain('text/csv');

    const admJson = await request(app)
      .get('/api/v1/admin/information-centre/audit-logs/export?format=json')
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(admJson.status).toBe(200);
    const parsed = JSON.parse(admJson.text);
    expect(parsed.cappedAt).toBe(250);
    expect(parsed.records.length).toBeGreaterThan(0);

    // Single audit detail and immutability on PUT/PATCH/DELETE (audit-logs and legacy activity)
    const firstId = revList.body.data[0].id;
    expect(
      (
        await request(app)
          .get(`/api/v1/admin/information-centre/audit-logs/${firstId}`)
          .set('Authorization', 'Bearer tok-admin-mfa-12')
      ).status
    ).toBe(200);

    for (const method of ['put', 'patch', 'delete'] as const) {
      expect(
        (
          await request(app)
            [method](`/api/v1/admin/information-centre/audit-logs/${firstId}`)
            .set('Authorization', 'Bearer tok-super-mfa-12')
            .send({ summary: 'Tampered' })
        ).status
      ).toBe(403);
    }
  });

  it('9. redacts sensitive fields and neutralizes CSV formula injection in exports', async () => {
    const redacted = redactAuditMap({
      title: 'Safe Title',
      password: 'super-secret-password',
      apiKey: 'AIzaSyFakeKey1234567890123456',
      passportNumber: 'P1234567',
      note: 'Authorization header was Bearer abc.def.ghi and key sk-1234567890abcdef1234',
    });
    expect(redacted?.title).toBe('Safe Title');
    expect(redacted?.password).toBe('[REDACTED]');
    expect(redacted?.apiKey).toBe('[REDACTED]');
    expect(redacted?.passportNumber).toBe('[REDACTED]');
    expect(String(redacted?.note)).not.toContain('abc.def.ghi');
    expect(String(redacted?.note)).not.toContain('sk-1234567890abcdef1234');

    expect(escapeCsvCell('=CMD|\' /C calc\'!A0')).toBe('"\'=CMD|\' /C calc\'!A0"');
    expect(escapeCsvCell('+1+1')).toBe('"\'+1+1"');
    expect(escapeCsvCell('-2+3')).toBe('"\'-2+3"');
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe('"\'@SUM(A1:A2)"');

    // End-to-end CSV export neutralizes dangerous formula string stored in summary
    const { app, store } = await setupApp();
    const evilEntry: InformationAuditLogRecord = {
      id: 'cmsaud_formula_1',
      actorUid: 'adm_1',
      actorRole: 'admin',
      action: 'cms.test_formula',
      resourceType: 'article',
      resourceId: 'art_x',
      outcome: 'success',
      summary: '=HYPERLINK("https://evil.example","Click")',
      requestId: 'req_1',
      createdAt: new Date().toISOString(),
    };
    await store.set('informationAuditLogs', evilEntry.id, evilEntry);

    const csvRes = await request(app)
      .get('/api/v1/admin/information-centre/audit-logs/export?format=csv')
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('"\'=HYPERLINK(""https://evil.example"",""Click"")"');
  });

  it('10. paginates audit logs cleanly with bounded limits and keeps local export capped at 250', async () => {
    const { app, store } = await setupApp();
    const base = Date.now() - 10_000;
    for (let i = 0; i < 6; i += 1) {
      await store.set('informationAuditLogs', `cmsaud_pg_${i}`, {
        id: `cmsaud_pg_${i}`,
        actorUid: 'adm_1',
        actorRole: 'admin',
        action: 'cms.bulk_probe',
        resourceType: 'settings',
        resourceId: 'sys_1',
        outcome: 'success',
        summary: `Event ${i}`,
        requestId: `req_${i}`,
        createdAt: new Date(base + i * 1000).toISOString(),
      });
    }

    const p1 = await request(app)
      .get('/api/v1/admin/information-centre/audit-logs?limit=2&resourceType=settings')
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(p1.status).toBe(200);
    expect(p1.body.data.length).toBe(2);
    expect(p1.body.meta.hasMore).toBe(true);
    expect(typeof p1.body.meta.nextCursor).toBe('string');

    const p2 = await request(app)
      .get(
        `/api/v1/admin/information-centre/audit-logs?limit=2&resourceType=settings&cursor=${encodeURIComponent(p1.body.meta.nextCursor)}`
      )
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(p2.status).toBe(200);
    expect(p2.body.data.length).toBe(2);
  });

  it('11. keeps Firebase rules, indexes, blueprint (31 collections), and mirrors byte-identical', () => {
    const rootRules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    const mirrorRules = fs.readFileSync(path.resolve('firebase/firestore.rules'), 'utf8');
    expect(rootRules).toBe(mirrorRules);
    expect(rootRules).toMatch(/match \/informationVersions\/\{versionId\}[\s\S]*?allow create, update, delete: if false;/);
    expect(rootRules).toMatch(/match \/informationAuditLogs\/\{logId\}[\s\S]*?allow read: if isCmsAuditReader\(\);[\s\S]*?allow create, update, delete: if false;/);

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
