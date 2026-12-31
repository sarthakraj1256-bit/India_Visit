import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createInfoCmsRouter } from '../../server/modules/infoCms/router';
import { createSchedulerTriggerHandler } from '../../server/modules/infoCms/maintenanceRouter';
import {
  checkOfficialSourceUrl,
  isBlockedIpAddress,
  validateSafeHttpsTarget,
} from '../../server/modules/infoCms/urlHealthCheck';
import { AuditService } from '../../server/modules/audit/service';
import { createAuthMiddleware } from '../../server/middleware/auth';
import { createErrorHandler } from '../../server/middleware/errorHandler';
import { loadEnv } from '../../server/config/env';
import { createLogger } from '../../server/config/logger';
import type { TokenVerifier, VerifiedTokenResult } from '../../server/config/firebase';
import { InMemoryTestDataStore } from '../../server/repositories/store';
import type { UserRecord } from '../../shared/types/api';
import type { InformationArticleRecord, OfficialSourceRecord } from '../../shared/types/infoCms';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-disabled-11': {
    uid: 'disabled_1',
    email: 'disabled@example.com',
    emailVerified: true,
    mfaVerified: false,
    disabled: true,
  },
  'tok-deact-1111': {
    uid: 'deact_1',
    email: 'deact@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-ro-1111111': {
    uid: 'ro_1',
    email: 'ro@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-ed-1111111': {
    uid: 'ed_1',
    email: 'ed@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-rev-111111': {
    uid: 'rev_1',
    email: 'rev@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-trav-11111': {
    uid: 'trav_1',
    email: 'trav@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-unver-1111': {
    uid: 'unver_1',
    email: 'unver@example.com',
    emailVerified: false,
    mfaVerified: false,
  },
};

function makeUser(
  uid: string,
  role: UserRecord['role'],
  status: UserRecord['status'] = 'active'
): UserRecord {
  const now = '2026-06-01T00:00:00Z';
  return {
    uid,
    displayName: uid,
    email: `${uid}@example.com`,
    emailVerified: uid !== 'unver_1',
    role,
    organisationId: null,
    status,
    preferredLanguage: 'en-US',
    createdAt: now,
    updatedAt: now,
  };
}

function makeSource(id: string): OfficialSourceRecord {
  const now = '2026-06-01T00:00:00Z';
  return {
    id,
    authorityName: 'Bureau of Immigration',
    resourceTitle: `Official Source ${id}`,
    officialUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceDomain: 'indianvisaonline.gov.in',
    isGovernmentDomain: true,
    category: 'visa_overview',
    description: 'Official visa portal.',
    verificationStatus: 'verified',
    lastVerifiedDate: '2026-06-01',
    verifiedByUid: 'rev_1',
    lockVersion: 1,
    createdAt: now,
    updatedAt: now,
  };
}

function makePendingArticle(
  id: string,
  authorId: string,
  overrides: Partial<InformationArticleRecord> = {}
): InformationArticleRecord {
  const now = '2026-06-10T00:00:00Z';
  return {
    id,
    title: `Guide ${id}`,
    slug: `guide-${id}`,
    summary: `Summary for guide ${id} covering traveller preparation.`,
    content: '<p>Official immigration guidance for international visitors.</p>',
    category: 'visa_overview',
    language: 'en',
    officialSourceAuthority: 'Bureau of Immigration',
    officialSourceTitle: 'Indian e-Visa Portal',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/',
    sourceId: 'src_1',
    linkedSourceIds: ['src_1'],
    sourceVerificationStatus: 'verified',
    lastVerifiedDate: '2026-06-08',
    reviewFrequency: 'quarterly',
    disclaimer: 'Independent informational reference only.',
    authorId,
    reviewerId: null,
    requiresVerification: false,
    status: 'submitted',
    approvalStatus: 'pending',
    version: 1,
    lockVersion: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function buildCmsTestApp(schedulerSecret?: string) {
  const store = new InMemoryTestDataStore();
  await store.set('users', 'disabled_1', makeUser('disabled_1', 'content_editor', 'active'));
  await store.set('users', 'deact_1', makeUser('deact_1', 'content_reviewer', 'deactivated'));
  await store.set('users', 'ro_1', makeUser('ro_1', 'read_only_admin', 'active'));
  await store.set('users', 'ed_1', makeUser('ed_1', 'content_editor', 'active'));
  await store.set('users', 'rev_1', makeUser('rev_1', 'content_reviewer', 'active'));
  await store.set('users', 'trav_1', makeUser('trav_1', 'traveller', 'active'));
  await store.set('users', 'unver_1', makeUser('unver_1', 'content_editor', 'active'));
  await store.set('officialSources', 'src_1', makeSource('src_1'));
  await store.set('informationArticles', 'art_ed', makePendingArticle('art_ed', 'ed_1'));
  await store.set('informationArticles', 'art_rev', makePendingArticle('art_rev', 'rev_1'));

  const env = loadEnv({ NODE_ENV: 'test', FIRESTORE_MODE: 'memory' });
  const logger = createLogger('error');
  const audit = new AuditService(store);
  const verifier: TokenVerifier = {
    async verifyIdToken(token: string) {
      const hit = TOKENS[token];
      if (!hit) throw new Error('Invalid or expired token');
      return hit;
    },
  };
  const requireAuth = createAuthMiddleware(env, verifier, store);

  const app = express();
  app.use(express.json());
  app.post(
    '/api/v1/internal/cms-maintenance/run',
    createSchedulerTriggerHandler(store, audit, {
      schedulerSecret,
      runUrlHealthCheck: checkOfficialSourceUrl,
    })
  );
  app.use(
    '/api/v1/admin/information-centre',
    requireAuth,
    createInfoCmsRouter(store, audit)
  );
  app.use(createErrorHandler(logger));
  return { app, store };
}

describe('Phase 3.8 Security Regression & Quality Audit', () => {
  it('blocks disabled, deactivated, traveller, and expired/invalid tokens on CMS admin endpoints', async () => {
    const { app } = await buildCmsTestApp();

    const noAuth = await request(app).get('/api/v1/admin/information-centre/articles');
    expect(noAuth.status).toBe(401);

    const expired = await request(app)
      .get('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer expired-token-xyz');
    expect(expired.status).toBe(401);

    const disabled = await request(app)
      .get('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-disabled-11');
    expect([401, 403]).toContain(disabled.status);

    const deactivated = await request(app)
      .get('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-deact-1111');
    expect([401, 403]).toContain(deactivated.status);

    const traveller = await request(app)
      .get('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-trav-11111');
    expect(traveller.status).toBe(403);
  });

  it('enforces least-privilege RBAC across read-only admin, editor, and reviewer roles', async () => {
    const { app } = await buildCmsTestApp();

    // Read-only admin can read but cannot mutate articles, sources, or roles
    const roRead = await request(app)
      .get('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-ro-1111111');
    expect(roRead.status).toBe(200);

    const roCreate = await request(app)
      .post('/api/v1/admin/information-centre/articles')
      .set('Authorization', 'Bearer tok-ro-1111111')
      .send({ title: 'Unauthorized Create' });
    expect(roCreate.status).toBe(403);

    const roApprove = await request(app)
      .post('/api/v1/admin/information-centre/articles/art_ed/approve')
      .set('Authorization', 'Bearer tok-ro-1111111')
      .send({ comments: 'Trying to approve', sourcesVerified: true });
    expect(roApprove.status).toBe(403);

    const roSource = await request(app)
      .post('/api/v1/admin/information-centre/sources')
      .set('Authorization', 'Bearer tok-ro-1111111')
      .send({ authorityName: 'Test' });
    expect(roSource.status).toBe(403);

    // Content editor cannot approve, reject, publish, archive, or assign roles
    const edApprove = await request(app)
      .post('/api/v1/admin/information-centre/articles/art_ed/approve')
      .set('Authorization', 'Bearer tok-ed-1111111')
      .send({ comments: 'Self approve attempt', sourcesVerified: true });
    expect(edApprove.status).toBe(403);

    const edPublish = await request(app)
      .post('/api/v1/admin/information-centre/articles/art_ed/publish')
      .set('Authorization', 'Bearer tok-ed-1111111')
      .send({ lockVersion: 1 });
    expect(edPublish.status).toBe(403);

    const edRole = await request(app)
      .patch('/api/v1/admin/information-centre/admins/ro_1/role')
      .set('Authorization', 'Bearer tok-ed-1111111')
      .send({ role: 'admin' });
    expect(edRole.status).toBe(403);

    // Reviewer cannot manage admin roles or self-approve their own article
    const revRole = await request(app)
      .patch('/api/v1/admin/information-centre/admins/ed_1/role')
      .set('Authorization', 'Bearer tok-rev-111111')
      .send({ role: 'admin' });
    expect(revRole.status).toBe(403);

    const revSelfApprove = await request(app)
      .post('/api/v1/admin/information-centre/articles/art_rev/approve')
      .set('Authorization', 'Bearer tok-rev-111111')
      .send({
        expectedLockVersion: 1,
        expectedVersion: 1,
        comments: 'Attempting self approval',
        checklist: {
          supportedByAuthoritativeSources: true,
          officialUrlsCorrectAndRelevant: true,
          datesAndRequirementsSupported: true,
          clearAndUnderstandable: true,
          disclaimersIncluded: true,
          avoidsUnsupportedPromises: true,
          freeFromMisleadingClaims: true,
          verificationDatesRecorded: true,
          safeForPublicPublication: true,
        },
      });
    expect(revSelfApprove.status).toBe(403);
    expect(String(revSelfApprove.body?.error?.message ?? '')).toMatch(/own content/i);
  });

  it('protects the scheduler trigger with fail-closed 503 and constant-time SHA-256 verification', async () => {
    const { app: unconfigured } = await buildCmsTestApp(undefined);
    const res503 = await request(unconfigured)
      .post('/api/v1/internal/cms-maintenance/run')
      .send({ mode: 'reminders' });
    expect(res503.status).toBe(503);

    const { app: shortSecret } = await buildCmsTestApp('too-short');
    const resShort = await request(shortSecret)
      .post('/api/v1/internal/cms-maintenance/run')
      .set('x-scheduler-secret', 'too-short')
      .send({ mode: 'reminders' });
    expect(resShort.status).toBe(503);

    const secret = 'super-strong-test-scheduler-secret-2026';
    const { app } = await buildCmsTestApp(secret);

    for (const badHeader of ['', 'wrong', secret.slice(0, -1), `${secret}-extra`]) {
      const res = await request(app)
        .post('/api/v1/internal/cms-maintenance/run')
        .set('x-scheduler-secret', badHeader)
        .send({ mode: 'reminders' });
      expect(res.status).toBe(401);
      expect(JSON.stringify(res.body)).not.toContain(secret);
    }

    const ok = await request(app)
      .post('/api/v1/internal/cms-maintenance/run')
      .set('x-scheduler-secret', secret)
      .send({ mode: 'reminders' });
    expect(ok.status).toBe(200);
    expect(ok.body?.data?.mode).toBe('reminders');
    expect(JSON.stringify(ok.body)).not.toContain(secret);
  });

  it('blocks SSRF bypass vectors including metadata IPs, IPv4-mapped IPv6, NAT64, non-443 ports, and downgrades', async () => {
    expect(isBlockedIpAddress('169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('100.64.0.1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('::ffff:169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('64:ff9b::127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('fc00::1')).toBe(true);
    expect(isBlockedIpAddress('fe80::1')).toBe(true);

    const publicDns = async () => [{ address: '14.142.185.10', family: 4 }];
    const blockedUrls = [
      'http://indianvisaonline.gov.in/',
      'https://user:pass@indianvisaonline.gov.in/',
      'https://indianvisaonline.gov.in:8443/',
      'https://metadata.google.internal/computeMetadata/v1/',
      'https://169.254.169.254/latest/meta-data/',
      'https://[::ffff:127.0.0.1]/',
      'https://localhost/admin',
    ];
    for (const url of blockedUrls) {
      const outcome = await validateSafeHttpsTarget(url, publicDns);
      expect(outcome.allowed, `Expected SSRF block for ${url}`).toBe(false);
    }

    // Redirect downgrade from HTTPS to HTTP must be rejected
    const downgradeResult = await checkOfficialSourceUrl('https://indianvisaonline.gov.in/start', {
      dnsLookup: publicDns,
      maxRedirects: 3,
      fetchImpl: async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'http://indianvisaonline.gov.in/insecure' },
        }),
    });
    expect(downgradeResult.blockedBySsrfGuard).toBe(true);
    expect(downgradeResult.reachable).toBe(false);
  });

  it('verifies Phase 3.8 hardening fixes in portalApi.ts, App.tsx, maintenanceRouter.ts, and vite.config.ts', () => {
    const portalApi = fs.readFileSync(path.resolve('src/lib/portalApi.ts'), 'utf8');
    const limitMatches = portalApi.match(/limit\(50\)/g) ?? [];
    expect(limitMatches.length).toBeGreaterThanOrEqual(5);

    const appTsx = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
    for (const viewName of [
      'TravellerPortal',
      'TripPlanner',
      'SharedItineraryView',
      'TravellerInfoCenter',
      'InfoCmsDashboard',
    ]) {
      expect(appTsx).toContain(`const ${viewName} = lazy(`);
    }
    expect(appTsx).toContain('<Suspense fallback={<RouteLoadingFallback />}>');

    const maintRouter = fs.readFileSync(
      path.resolve('server/modules/infoCms/maintenanceRouter.ts'),
      'utf8'
    );
    expect(maintRouter).toContain("crypto.createHash('sha256')");
    expect(maintRouter).toContain('crypto.timingSafeEqual(');

    const viteConfig = fs.readFileSync(path.resolve('vite.config.ts'), 'utf8');
    expect(viteConfig).not.toContain('chunkSizeWarningLimit');
  });
});
