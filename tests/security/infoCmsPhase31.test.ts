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
import { getCmsCapabilities } from '../../shared/rbac/roles';
import { CMS_CATEGORIES_TAXONOMY } from '../../shared/types/infoCms';
import type { UserRecord } from '../../shared/types/api';
import { buildAppHash, parseAppHash } from '../../src/lib/navigation';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-traveller': { uid: 'trav_1', email: 't@example.com', emailVerified: true, mfaVerified: false },
  'tok-support': { uid: 'sup_1', email: 's@example.com', emailVerified: true, mfaVerified: false },
  'tok-editor': { uid: 'ed_1', email: 'e@example.com', emailVerified: true, mfaVerified: false },
  'tok-reviewer': { uid: 'rev_1', email: 'r@example.com', emailVerified: true, mfaVerified: false },
  'tok-readonly': { uid: 'ro_1', email: 'ro@example.com', emailVerified: true, mfaVerified: false },
  'tok-admin-nomfa': { uid: 'adm_1', email: 'a@example.com', emailVerified: true, mfaVerified: false },
  'tok-admin-mfa-123': { uid: 'adm_1', email: 'a@example.com', emailVerified: true, mfaVerified: true },
  'tok-super-mfa-123': { uid: 'sa_1', email: 'sa@example.com', emailVerified: true, mfaVerified: true },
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
  await store.set('users', 'trav_1', makeUser('trav_1', 'traveller', 'Traveller One'));
  await store.set('users', 'sup_1', makeUser('sup_1', 'support_agent', 'Support Agent'));
  await store.set('users', 'ed_1', makeUser('ed_1', 'content_editor', 'Content Editor'));
  await store.set('users', 'rev_1', makeUser('rev_1', 'content_reviewer', 'Content Reviewer'));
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

describe('Phase 3.1 — Admin Information Centre CMS Roles, Overview & Security', () => {
  it('enforces exact CMS capability matrix across all roles', () => {
    expect(getCmsCapabilities('traveller').canViewCms).toBe(false);
    expect(getCmsCapabilities('support_agent').canViewCms).toBe(false);

    const editor = getCmsCapabilities('content_editor');
    expect(editor.canViewCms).toBe(true);
    expect(editor.canCreateDraft).toBe(true);
    expect(editor.canEditOwnDraft).toBe(true);
    expect(editor.canSubmitReview).toBe(true);
    expect(editor.canApprove).toBe(false);
    expect(editor.canPublish).toBe(false);
    expect(editor.canDelete).toBe(false);
    expect(editor.canViewAuditLogs).toBe(false);
    expect(editor.canManageRoles).toBe(false);

    const reviewer = getCmsCapabilities('content_reviewer');
    expect(reviewer.canViewCms).toBe(true);
    expect(reviewer.canReview).toBe(true);
    expect(reviewer.canApprove).toBe(true);
    expect(reviewer.canManageSources).toBe(true);
    expect(reviewer.canViewAuditLogs).toBe(true);
    expect(reviewer.canPublish).toBe(false);
    expect(reviewer.canManageRoles).toBe(false);

    const ro = getCmsCapabilities('read_only_admin');
    expect(ro.canViewCms).toBe(true);
    expect(ro.canViewAuditLogs).toBe(true);
    expect(ro.canCreateDraft).toBe(false);
    expect(ro.canApprove).toBe(false);
    expect(ro.canPublish).toBe(false);
    expect(ro.canManageRoles).toBe(false);

    const sa = getCmsCapabilities('super_admin');
    expect(sa.canPublish).toBe(true);
    expect(sa.canDelete).toBe(true);
    expect(sa.canManageRoles).toBe(true);
    expect(sa.canManageSettings).toBe(true);
  });

  it('supports /admin/information-centre pathname and hash routing with 12 official categories', () => {
    expect(CMS_CATEGORIES_TAXONOMY).toHaveLength(12);
    expect(parseAppHash('/admin/information-centre')).toEqual({
      view: 'cms_admin',
      cmsSection: 'overview',
    });
    expect(parseAppHash('#admin/information-centre')).toEqual({
      view: 'cms_admin',
      cmsSection: 'overview',
    });
    expect(parseAppHash('#admin/information-centre/roles')).toEqual({
      view: 'cms_admin',
      cmsSection: 'roles',
    });
    expect(buildAppHash({ view: 'cms_admin', cmsSection: 'overview' })).toBe(
      '#admin/information-centre'
    );
    expect(buildAppHash({ view: 'cms_admin', cmsSection: 'activity' })).toBe(
      '#admin/information-centre/activity'
    );
  });

  it('blocks unauthenticated, non-CMS, and non-MFA privileged callers on backend CMS endpoints', async () => {
    const { app } = await setupApp();

    await request(app).get('/api/v1/admin/information-centre/overview').expect(401);
    await request(app)
      .get('/api/v1/admin/information-centre/overview')
      .set('Authorization', 'Bearer tok-traveller')
      .expect(403);
    await request(app)
      .get('/api/v1/admin/information-centre/overview')
      .set('Authorization', 'Bearer tok-support')
      .expect(403);
    await request(app)
      .get('/api/v1/admin/information-centre/overview')
      .set('Authorization', 'Bearer tok-admin-nomfa')
      .expect(403);
  });

  it('enforces role boundaries: editors cannot read audit logs, manage roles, approve, or publish', async () => {
    const { app } = await setupApp();

    const perms = await request(app)
      .get('/api/v1/admin/information-centre/permissions')
      .set('Authorization', 'Bearer tok-editor')
      .expect(200);
    expect(perms.body.data.capabilities.canApprove).toBe(false);
    expect(perms.body.data.capabilities.canPublish).toBe(false);

    await request(app)
      .get('/api/v1/admin/information-centre/activity')
      .set('Authorization', 'Bearer tok-editor')
      .expect(403);
    await request(app)
      .get('/api/v1/admin/information-centre/admins')
      .set('Authorization', 'Bearer tok-editor')
      .expect(403);
    await request(app)
      .patch('/api/v1/admin/information-centre/admins/ed_1/role')
      .set('Authorization', 'Bearer tok-editor')
      .send({ role: 'super_admin', reason: 'Attempt self escalation' })
      .expect(403);
    await request(app)
      .post('/api/v1/admin/information-centre/articles/art_1/approve')
      .set('Authorization', 'Bearer tok-editor')
      .expect(403);
    await request(app)
      .post('/api/v1/admin/information-centre/articles/art_1/publish')
      .set('Authorization', 'Bearer tok-editor')
      .expect(403);

    // Reviewers & read-only admins can view activity, cannot manage roles or publish
    await request(app)
      .get('/api/v1/admin/information-centre/activity')
      .set('Authorization', 'Bearer tok-reviewer')
      .expect(200);
    await request(app)
      .get('/api/v1/admin/information-centre/admins')
      .set('Authorization', 'Bearer tok-reviewer')
      .expect(403);
    await request(app)
      .post('/api/v1/admin/information-centre/articles/art_1/publish')
      .set('Authorization', 'Bearer tok-reviewer')
      .expect(403);
    await request(app)
      .get('/api/v1/admin/information-centre/activity')
      .set('Authorization', 'Bearer tok-readonly')
      .expect(200);
    await request(app)
      .get('/api/v1/admin/information-centre/admins')
      .set('Authorization', 'Bearer tok-readonly')
      .expect(403);
    await request(app)
      .post('/api/v1/admin/information-centre/articles/art_1/approve')
      .set('Authorization', 'Bearer tok-readonly')
      .expect(403);
  });

  it('computes honest real counts from stored data and uses bounded queries (zero fabricated numbers)', async () => {
    const { app, store } = await setupApp();

    // Empty database returns honest zeros
    const emptyRes = await request(app)
      .get('/api/v1/admin/information-centre/overview')
      .set('Authorization', 'Bearer tok-admin-mfa-123')
      .expect(200);
    expect(emptyRes.body.data.counts).toEqual({
      publishedArticles: 0,
      draftArticles: 0,
      pendingReviews: 0,
      rejectedSubmissions: 0,
      requiringVerification: 0,
      overdueReviews: 0,
      brokenOfficialLinks: 0,
    });

    const now = new Date().toISOString();
    await store.set('informationArticles', 'art_pub_1', {
      id: 'art_pub_1',
      title: 'e-Tourist Visa Overview',
      slug: 'e-tourist-visa-overview',
      summary: 'Orientation on official e-Tourist visa portal.',
      content: 'Official guidance sourced from indianvisaonline.gov.in.',
      category: 'visa_overview',
      officialSourceAuthority: 'Bureau of Immigration',
      officialSourceUrl: 'https://indianvisaonline.gov.in/',
      reviewFrequency: 'quarterly',
      authorId: 'ed_1',
      reviewerId: 'rev_1',
      status: 'published',
      approvalStatus: 'approved',
      version: 1,
      requiresVerification: false,
      nextReviewDate: '2025-01-01', // intentionally overdue
      createdAt: now,
      updatedAt: now,
    });
    await store.set('informationArticles', 'art_sub_1', {
      id: 'art_sub_1',
      title: 'Customs Draft Pending',
      slug: 'customs-draft-pending',
      summary: 'Pending review draft entry for customs guidance.',
      content: 'Guidance body awaiting official review verification.',
      category: 'customs_information',
      officialSourceAuthority: 'CBIC',
      officialSourceUrl: 'https://www.cbic.gov.in/',
      reviewFrequency: 'quarterly',
      authorId: 'ed_1',
      status: 'submitted',
      approvalStatus: 'pending',
      version: 1,
      requiresVerification: true,
      createdAt: now,
      updatedAt: now,
    });
    await store.set('officialSources', 'src_broken_1', {
      id: 'src_broken_1',
      authorityName: 'Example Authority',
      resourceTitle: 'Legacy PDF Link',
      officialUrl: 'https://boi.gov.in/broken',
      sourceDomain: 'boi.gov.in',
      isGovernmentDomain: true,
      category: 'entry_and_exit',
      description: 'Simulated broken official source link for count test.',
      verificationStatus: 'broken',
      createdAt: now,
      updatedAt: now,
    });

    store.resetReadMetrics();
    const res = await request(app)
      .get('/api/v1/admin/information-centre/overview')
      .set('Authorization', 'Bearer tok-admin-mfa-123')
      .expect(200);

    expect(res.body.data.counts).toEqual({
      publishedArticles: 1,
      draftArticles: 0,
      pendingReviews: 1,
      rejectedSubmissions: 0,
      requiringVerification: 1,
      overdueReviews: 1,
      brokenOfficialLinks: 1,
    });
    expect(store.readMetrics.listCalls).toBe(0);
    expect(store.readMetrics.countCalls).toBe(8);
  });

  it('allows Super Admin role governance with audit trail and prevents self-demotion & audit tampering', async () => {
    const { app, store } = await setupApp();

    const adminsRes = await request(app)
      .get('/api/v1/admin/information-centre/admins')
      .set('Authorization', 'Bearer tok-super-mfa-123')
      .expect(200);
    expect(adminsRes.body.data.length).toBeGreaterThanOrEqual(4);

    // Super admin cannot demote self
    await request(app)
      .patch('/api/v1/admin/information-centre/admins/sa_1/role')
      .set('Authorization', 'Bearer tok-super-mfa-123')
      .send({ role: 'content_editor', reason: 'Attempt self demotion' })
      .expect(403);

    // Super admin promotes ed_1 -> content_reviewer
    const patchRes = await request(app)
      .patch('/api/v1/admin/information-centre/admins/ed_1/role')
      .set('Authorization', 'Bearer tok-super-mfa-123')
      .send({ role: 'content_reviewer', reason: 'Assigned editorial review duty' })
      .expect(200);
    expect(patchRes.body.data.role).toBe('content_reviewer');

    // Audit log recorded
    const actRes = await request(app)
      .get('/api/v1/admin/information-centre/activity')
      .set('Authorization', 'Bearer tok-super-mfa-123')
      .expect(200);
    expect(actRes.body.data.length).toBe(1);
    expect(actRes.body.data[0].action).toBe('cms.role_assigned');
    expect(actRes.body.data[0].resourceId).toBe('ed_1');

    // Audit trail is strictly immutable
    const logId = actRes.body.data[0].id as string;
    await request(app)
      .patch(`/api/v1/admin/information-centre/activity/${logId}`)
      .set('Authorization', 'Bearer tok-super-mfa-123')
      .send({ action: 'tampered' })
      .expect(403);
    await request(app)
      .delete(`/api/v1/admin/information-centre/activity/${logId}`)
      .set('Authorization', 'Bearer tok-super-mfa-123')
      .expect(403);

    const storedUser = await store.get('users', 'ed_1');
    expect(storedUser?.role).toBe('content_reviewer');
  });

  it('enforces draft privacy, author-reviewer separation, and audit protection in firestore.rules', () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
    expect(rules).toContain("existing().status == 'published' && existing().approvalStatus == 'approved'");
    expect(rules).toContain('existing().authorId != request.auth.uid');
    expect(rules).toContain('data.authorId != request.auth.uid');
    expect(rules).toMatch(/match \/informationAuditLogs\/\{logId\}[\s\S]*?allow read:\s*if isCmsAuditReader\(\);[\s\S]*?allow create, update, delete:\s*if false;/);
    expect(rules).toMatch(/match \/informationVersions\/\{versionId\}[\s\S]*?allow create, update, delete:\s*if false;/);
  });
});
