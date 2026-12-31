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
  checkOfficialSourceUrl,
  isBlockedIpAddress,
  validateSafeHttpsTarget,
  type DnsLookupFn,
} from '../../server/modules/infoCms/urlHealthCheck';
import { computeSourceReviewState } from '../../shared/utils/richText';
import { CMS_SOURCE_AUTHORITIES } from '../../shared/types/infoCms';
import { buildAppHash, parseAppHash } from '../../src/lib/navigation';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-editor-one-1': { uid: 'ed_1', email: 'e1@example.com', emailVerified: true, mfaVerified: false },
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

const publicDns: DnsLookupFn = async () => [{ address: '164.100.1.10', family: 4 }];

describe('Phase 3.3 — Official Source Registry, Verification & SSRF Protection', () => {
  it('defines all 10 required government source authority categories without fabricated URLs', () => {
    expect(CMS_SOURCE_AUTHORITIES).toHaveLength(10);
    expect(CMS_SOURCE_AUTHORITIES).toContain('Ministry of Home Affairs');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Bureau of Immigration');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Ministry of External Affairs');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Official Indian e-Visa Portal');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Indian Embassies and Consulates');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Central Board of Indirect Taxes and Customs');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Reserve Bank of India');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Ministry of Tourism');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Airports Authority of India');
    expect(CMS_SOURCE_AUTHORITIES).toContain('Other Indian Government Authority');
  });

  it('parses and builds Phase 3.3 source registry hash and path routes', () => {
    expect(parseAppHash('/admin/information-centre/sources')).toEqual({
      view: 'cms_admin',
      cmsSection: 'sources',
    });
    expect(parseAppHash('#admin/information-centre/sources/new')).toEqual({
      view: 'cms_admin',
      cmsSection: 'sources',
      cmsSourceId: 'new',
    });
    expect(parseAppHash('#admin/information-centre/sources/src_abc123')).toEqual({
      view: 'cms_admin',
      cmsSection: 'sources',
      cmsSourceId: 'src_abc123',
    });
    expect(
      buildAppHash({ view: 'cms_admin', cmsSection: 'sources', cmsSourceId: 'src_abc123' })
    ).toBe('#admin/information-centre/sources/src_abc123');
  });

  it('always creates sources as unverified (even for .gov.in) and rejects invalid/HTTP URLs', async () => {
    const { app } = await setupApp();

    // Reject HTTP URL
    const httpRes = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        authorityName: 'Ministry of Home Affairs',
        resourceTitle: 'Test Insecure Resource',
        officialUrl: 'http://example.gov.in/test',
        category: 'visa_overview',
        description: 'Testing rejection of insecure HTTP official URL.',
        reviewFrequency: 'quarterly',
      });
    expect(httpRes.status).toBe(400);

    // Create valid HTTPS .gov.in source -> MUST start as unverified
    const createRes = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        authorityName: 'Bureau of Immigration',
        resourceTitle: 'Sample Entry Guidance Portal',
        officialUrl: 'https://boi.example.gov.in/guidance',
        category: 'entry_and_exit',
        description: 'Official guidance reference registered for manual verification.',
        applicabilityTags: ['entry_exit', 'immigration'],
        reviewFrequency: 'quarterly',
        nextVerificationDate: '2027-06-01',
        investigationNotes: 'PRIVATE-ADMIN-NOTE-DO-NOT-EXPOSE',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.verificationStatus).toBe('unverified');
    expect(createRes.body.data.isGovernmentDomain).toBe(true);
    expect(createRes.body.data.requiresManualInvestigation).toBe(true);

    // Duplicate exact URL rejected
    const dupRes = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        authorityName: 'Bureau of Immigration',
        resourceTitle: 'Duplicate Portal',
        officialUrl: 'https://boi.example.gov.in/guidance',
        category: 'entry_and_exit',
        description: 'Duplicate registration attempt.',
        reviewFrequency: 'quarterly',
      });
    expect(dupRes.status).toBe(409);
  });

  it('enforces role-based permissions: editors and read-only admins cannot create or verify sources', async () => {
    const { app } = await setupApp();

    const editorCreate = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        authorityName: 'Reserve Bank of India',
        resourceTitle: 'Currency Rules',
        officialUrl: 'https://rbi.example.org.in/rules',
        category: 'currency_declaration',
        description: 'Attempt by content editor without manage_sources.',
        reviewFrequency: 'quarterly',
      });
    expect(editorCreate.status).toBe(403);

    const reviewerCreate = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-reviewer-123')
      .send({
        authorityName: 'Reserve Bank of India',
        resourceTitle: 'Currency Rules',
        officialUrl: 'https://rbi.example.org.in/rules',
        category: 'currency_declaration',
        description: 'Registered by authorized content reviewer.',
        reviewFrequency: 'quarterly',
      });
    expect(reviewerCreate.status).toBe(201);
    const sourceId = reviewerCreate.body.data.id as string;

    const editorVerify = await request(app)
      .post(`/api/v1/admin/information-centre/sources/${sourceId}/verify`)
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        verificationStatus: 'verified',
        investigationNotes: 'Unauthorized verify attempt.',
      });
    expect(editorVerify.status).toBe(403);

    const readonlyVerify = await request(app)
      .post(`/api/v1/admin/information-centre/sources/${sourceId}/verify`)
      .set('Authorization', 'Bearer tok-readonly-123')
      .send({
        verificationStatus: 'verified',
        investigationNotes: 'Read-only verify attempt.',
      });
    expect(readonlyVerify.status).toBe(403);
  });

  it('tracks verification history, schedule isolation, URL-change reset, archive/restore, and audit integrity', async () => {
    const { app } = await setupApp();

    const created = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        authorityName: 'Central Board of Indirect Taxes and Customs',
        resourceTitle: 'Baggage Rules Reference',
        officialUrl: 'https://cbic.example.gov.in/baggage',
        category: 'customs_information',
        description: 'Reference entry for testing manual verification lifecycle.',
        reviewFrequency: 'quarterly',
        nextVerificationDate: '2027-04-01',
      });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;

    // Schedule update MUST NOT flip unverified -> verified
    const schedRes = await request(app)
      .patch(`/api/v1/admin/information-centre/sources/${id}/schedule`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        reviewFrequency: 'monthly',
        nextVerificationDate: '2027-02-01',
        reason: 'Tighten customs review cadence',
      });
    expect(schedRes.status).toBe(200);
    expect(schedRes.body.data.verificationStatus).toBe('unverified');

    // Manual verification by reviewer records verifier UID & timestamp
    const verifyRes = await request(app)
      .post(`/api/v1/admin/information-centre/sources/${id}/verify`)
      .set('Authorization', 'Bearer tok-reviewer-123')
      .send({
        verificationStatus: 'verified',
        verificationDate: '2026-12-31',
        nextVerificationDate: '2027-03-31',
        investigationNotes: 'INTERNAL-SECRET-NOTES: confirmed page manually in browser.',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.data.verificationStatus).toBe('verified');
    expect(verifyRes.body.data.verifiedByUid).toBe('rev_1');
    expect(verifyRes.body.data.lastVerifiedDate).toBe('2026-12-31');

    // Public projection includes verified source BUT strictly omits private investigation notes & UIDs
    const pubRes = await request(app).get(`/api/v1/information-centre/sources/${id}`);
    expect(pubRes.status).toBe(200);
    expect(pubRes.body.data.verificationStatus).toBe('verified');
    expect(pubRes.body.data.investigationNotes).toBeUndefined();
    expect(pubRes.body.data.verifiedByUid).toBeUndefined();
    expect(pubRes.body.data.assignedAdminUid).toBeUndefined();

    // Changing the URL resets verification status back to needs_review & hides from public endpoint
    const editUrlRes = await request(app)
      .patch(`/api/v1/admin/information-centre/sources/${id}`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        officialUrl: 'https://cbic.example.gov.in/baggage-2027',
        reason: 'Authority moved page URL',
      });
    expect(editUrlRes.status).toBe(200);
    expect(editUrlRes.body.data.verificationStatus).toBe('needs_review');
    expect(editUrlRes.body.data.lastVerifiedDate).toBeUndefined();

    const pubAfterUrlChange = await request(app).get(`/api/v1/information-centre/sources/${id}`);
    expect(pubAfterUrlChange.status).toBe(404);

    // Archive and restore (restore returns needs_review, never verified)
    const archRes = await request(app)
      .post(`/api/v1/admin/information-centre/sources/${id}/archive`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({ reason: 'Superseded by updated portal' });
    expect(archRes.status).toBe(200);
    expect(archRes.body.data.verificationStatus).toBe('archived');

    const restoreRes = await request(app)
      .post(`/api/v1/admin/information-centre/sources/${id}/restore`)
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({ reason: 'Re-opened for audit check' });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.data.verificationStatus).toBe('needs_review');

    // Audit history contains all events and ordinary content_editor is denied access
    const editorHistory = await request(app)
      .get(`/api/v1/admin/information-centre/sources/${id}/history`)
      .set('Authorization', 'Bearer tok-editor-one-1');
    expect(editorHistory.status).toBe(403);

    const adminHistory = await request(app)
      .get(`/api/v1/admin/information-centre/sources/${id}/history`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(adminHistory.status).toBe(200);
    const actions = adminHistory.body.data.map((e: { action: string }) => e.action);
    expect(actions).toContain('cms.source_created');
    expect(actions).toContain('cms.source_schedule_updated');
    expect(actions).toContain('cms.source_verified');
    expect(actions).toContain('cms.source_url_changed');
    expect(actions).toContain('cms.source_archived');
    expect(actions).toContain('cms.source_restored');
  });

  it('links registered sources to Phase 3.2 articles, hides private notes from editors, and supports pagination', async () => {
    const { app } = await setupApp();

    const s1 = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        authorityName: 'Ministry of Tourism',
        resourceTitle: 'Source One',
        officialUrl: 'https://tourism.example.gov.in/one',
        category: 'travel_preparation',
        description: 'First registered test source.',
        reviewFrequency: 'quarterly',
        investigationNotes: 'PRIVATE-NOTE-ONE',
      });
    const s2 = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-admin-mfa-12')
      .send({
        authorityName: 'Airports Authority of India',
        resourceTitle: 'Source Two',
        officialUrl: 'https://aai.example.aero/two',
        category: 'airport_arrival',
        description: 'Second registered test source.',
        reviewFrequency: 'quarterly',
        investigationNotes: 'PRIVATE-NOTE-TWO',
      });
    expect(s1.status).toBe(201);
    expect(s2.status).toBe(201);

    // Editor list MUST strip private investigationNotes
    const editorList = await request(app)
      .get('/api/v1/admin/information-centre/sources?limit=1')
      .set('Authorization', 'Bearer tok-editor-one-1');
    expect(editorList.status).toBe(200);
    expect(editorList.body.data).toHaveLength(1);
    expect(editorList.body.data[0].investigationNotes).toBeUndefined();
    expect(editorList.body.meta.hasMore).toBe(true);
    expect(typeof editorList.body.meta.nextCursor).toBe('string');

    // Second page via keyset cursor
    const page2 = await request(app)
      .get(`/api/v1/admin/information-centre/sources?limit=1&cursor=${encodeURIComponent(editorList.body.meta.nextCursor)}`)
      .set('Authorization', 'Bearer tok-editor-one-1');
    expect(page2.status).toBe(200);
    expect(page2.body.data).toHaveLength(1);
    expect(page2.body.data[0].id).not.toBe(editorList.body.data[0].id);

    // Create Phase 3.2 article linked to both sources
    const artRes = await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-editor-one-1')
      .send({
        title: 'Arrival Preparation Test Article',
        slug: 'arrival-preparation-test-article',
        summary: 'Short test summary for verifying multi-source linking in Phase 3.3.',
        content: '<p>Guidance body referencing two registered official sources safely.</p>',
        category: 'airport_arrival',
        language: 'en',
        officialSourceAuthority: 'Ministry of Tourism',
        officialSourceTitle: 'Source One',
        officialSourceUrl: 'https://tourism.example.gov.in/one',
        sourceId: s1.body.data.id,
        linkedSourceIds: [s1.body.data.id, s2.body.data.id],
        reviewFrequency: 'quarterly',
      });
    expect(artRes.status).toBe(201);
    expect(artRes.body.data.linkedSourceIds).toEqual([s1.body.data.id, s2.body.data.id]);

    // Source Two detail shows the linked article count accurately
    const s2Detail = await request(app)
      .get(`/api/v1/admin/information-centre/sources/${s2.body.data.id}`)
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(s2Detail.status).toBe(200);
    expect(s2Detail.body.data.linkedArticles).toHaveLength(1);
    expect(s2Detail.body.data.linkedArticles[0].id).toBe(artRes.body.data.id);

    // Overview KPI endpoint returns honest DB counts
    const overview = await request(app)
      .get('/api/v1/admin/information-centre/sources/overview')
      .set('Authorization', 'Bearer tok-admin-mfa-12');
    expect(overview.status).toBe(200);
    expect(overview.body.data.counts.totalSources).toBe(2);
    expect(overview.body.data.counts.pendingVerification).toBe(2);
  });

  it('blocks SSRF targets: private IPv4, loopback, metadata, IPv6, IPv4-mapped IPv6, and localhost', async () => {
    expect(isBlockedIpAddress('127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('10.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('172.16.5.10')).toBe(true);
    expect(isBlockedIpAddress('192.168.1.25')).toBe(true);
    expect(isBlockedIpAddress('169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('100.64.0.1')).toBe(true);
    expect(isBlockedIpAddress('0.0.0.0')).toBe(true);
    expect(isBlockedIpAddress('::1')).toBe(true);
    expect(isBlockedIpAddress('fc00::1')).toBe(true);
    expect(isBlockedIpAddress('fe80::1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('164.100.1.10')).toBe(false);

    expect((await validateSafeHttpsTarget('https://localhost/admin', publicDns)).allowed).toBe(false);
    expect((await validateSafeHttpsTarget('https://metadata.google.internal/computeMetadata/v1/', publicDns)).allowed).toBe(false);
    expect((await validateSafeHttpsTarget('http://example.gov.in/', publicDns)).allowed).toBe(false);
    expect((await validateSafeHttpsTarget('https://user:pass@example.gov.in/', publicDns)).allowed).toBe(false);
    expect((await validateSafeHttpsTarget('https://example.gov.in:8443/', publicDns)).allowed).toBe(false);

    // DNS rebinding / hostname resolving to private metadata IP is blocked
    const rebindDns: DnsLookupFn = async () => [{ address: '169.254.169.254', family: 4 }];
    const rebindResult = await checkOfficialSourceUrl('https://tricky.example.com/page', {
      dnsLookup: rebindDns,
    });
    expect(rebindResult.blockedBySsrfGuard).toBe(true);
    expect(rebindResult.reachable).toBe(false);
    expect(rebindResult.suggestedStatus).toBe('needs_review');
  });

  it('re-validates every redirect hop, blocks HTTPS downgrades, handles timeouts and WAF 403 as manual review', async () => {
    // 1) Redirect to private IP blocked
    const redirectPrivate = await checkOfficialSourceUrl('https://portal.example.gov.in/', {
      dnsLookup: async (host) =>
        host.includes('internal')
          ? [{ address: '10.2.3.4', family: 4 }]
          : [{ address: '164.100.1.10', family: 4 }],
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://internal.example.gov.in/secret' },
        }),
    });
    expect(redirectPrivate.blockedBySsrfGuard).toBe(true);
    expect(redirectPrivate.reachable).toBe(false);

    // 2) HTTPS -> HTTP downgrade redirect blocked
    const downgrade = await checkOfficialSourceUrl('https://portal.example.gov.in/', {
      dnsLookup: publicDns,
      fetchImpl: async () =>
        new Response(null, {
          status: 301,
          headers: { location: 'http://portal.example.gov.in/plain' },
        }),
    });
    expect(downgrade.blockedBySsrfGuard).toBe(true);
    expect(downgrade.reachable).toBe(false);

    // 3) WAF / 403 bot block flagged as needs_review (NOT broken/inaccessible!)
    const wafBlock = await checkOfficialSourceUrl('https://portal.example.gov.in/', {
      dnsLookup: publicDns,
      fetchImpl: async () => new Response(null, { status: 403 }),
    });
    expect(wafBlock.reachable).toBe(false);
    expect(wafBlock.httpStatus).toBe(403);
    expect(wafBlock.suggestedStatus).toBe('needs_review');
    expect(wafBlock.requiresManualVerification).toBe(true);

    // 4) Timeout flagged as needs_review
    const timeoutRes = await checkOfficialSourceUrl('https://slow.example.gov.in/', {
      dnsLookup: publicDns,
      timeoutMs: 500,
      fetchImpl: async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    });
    expect(timeoutRes.timedOut).toBe(true);
    expect(timeoutRes.suggestedStatus).toBe('needs_review');

    // 5) HTTP 200 STILL requires manual verification
    const okRes = await checkOfficialSourceUrl('https://portal.example.gov.in/', {
      dnsLookup: publicDns,
      fetchImpl: async () => new Response(null, { status: 200 }),
    });
    expect(okRes.reachable).toBe(true);
    expect(okRes.httpStatus).toBe(200);
    expect(okRes.requiresManualVerification).toBe(true);
    expect(okRes.reason.toLowerCase()).toContain('does not verify accuracy');
  });

  it('computes review states accurately without ever mutating verificationStatus', () => {
    expect(
      computeSourceReviewState(
        { verificationStatus: 'verified', nextVerificationDate: '2026-12-01' },
        '2026-12-31'
      )
    ).toBe('overdue');
    expect(
      computeSourceReviewState(
        { verificationStatus: 'verified', nextVerificationDate: '2027-01-05' },
        '2026-12-31'
      )
    ).toBe('due_soon');
    expect(
      computeSourceReviewState(
        { verificationStatus: 'verified', nextVerificationDate: '2027-06-01' },
        '2026-12-31'
      )
    ).toBe('up_to_date');
    expect(
      computeSourceReviewState({ verificationStatus: 'unverified' }, '2026-12-31')
    ).toBe('needs_manual_verification');
    expect(
      computeSourceReviewState({ verificationStatus: 'archived' }, '2026-12-31')
    ).toBe('archived');
  });

  it('keeps all three Firebase mirror files identical and enforces unverified create in local rules', () => {
    const root = process.cwd();
    const pairs = [
      ['firestore.rules', 'firebase/firestore.rules'],
      ['firebase-blueprint.json', 'firebase/firebase-blueprint.json'],
      ['firestore.indexes.json', 'firebase/firestore.indexes.json'],
    ];
    for (const [a, b] of pairs) {
      expect(fs.readFileSync(path.join(root, a), 'utf8')).toBe(
        fs.readFileSync(path.join(root, b), 'utf8')
      );
    }
    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    expect(rules).toContain("incoming().verificationStatus == 'unverified'");
    expect(rules).toContain('linkedSourceIds');
  });
});
