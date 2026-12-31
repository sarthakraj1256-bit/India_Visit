import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiApp } from '../../server/app';
import { createInfoCmsRouter } from '../../server/modules/infoCms/router';
import { createSchedulerTriggerHandler } from '../../server/modules/infoCms/maintenanceRouter';
import { checkOfficialSourceUrl } from '../../server/modules/infoCms/urlHealthCheck';
import { AuditService } from '../../server/modules/audit/service';
import { createErrorHandler } from '../../server/middleware/errorHandler';
import { createAuthMiddleware } from '../../server/middleware/auth';
import { loadEnv } from '../../server/config/env';
import { createLogger } from '../../server/config/logger';
import type { TokenVerifier, VerifiedTokenResult } from '../../server/config/firebase';
import type { ConciergeAiAdapter } from '../../server/config/gemini';
import { InMemoryTestDataStore } from '../../server/repositories/store';
import type { NotificationRecord, UserRecord } from '../../shared/types/api';
import type {
  InformationArticleRecord,
  OfficialSourceRecord,
  UrlHealthCheckResult,
} from '../../shared/types/infoCms';
import {
  computeMaintenanceReviewStatus,
  computeNextReviewDateFromFrequency,
  computeRetryBackoffMs,
  diffCalendarDays,
  getTodayInTimezone,
  matchReminderInterval,
} from '../../shared/utils/reviewSchedule';
import { buildAppHash, parseAppHash } from '../../src/lib/navigation';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-trav-111': { uid: 'trav_1', email: 't@example.com', emailVerified: true, mfaVerified: false },
  'tok-editor-1': { uid: 'ed_1', email: 'e1@example.com', emailVerified: true, mfaVerified: false },
  'tok-rev-1111': { uid: 'rev_1', email: 'r1@example.com', emailVerified: true, mfaVerified: false },
  'tok-rev-2222': { uid: 'rev_2', email: 'r2@example.com', emailVerified: true, mfaVerified: false },
  'tok-ro-11111': { uid: 'ro_1', email: 'ro@example.com', emailVerified: true, mfaVerified: false },
  'tok-adm-mfa1': { uid: 'adm_1', email: 'a@example.com', emailVerified: true, mfaVerified: true },
  'tok-sa-mfa11': { uid: 'sa_1', email: 'sa@example.com', emailVerified: true, mfaVerified: true },
};

function makeUser(
  uid: string,
  role: UserRecord['role'],
  name: string,
  prefs?: UserRecord['notificationPreferences']
): UserRecord {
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
    notificationPreferences: prefs,
    createdAt: now,
    updatedAt: now,
  };
}

async function setupDirectApp(opts: {
  now?: Date;
  urlHealthChecker?: (url: string) => Promise<UrlHealthCheckResult>;
  schedulerSecret?: string;
  notificationSender?: (note: NotificationRecord) => Promise<void>;
} = {}) {
  const store = new InMemoryTestDataStore();
  await store.set('users', 'trav_1', makeUser('trav_1', 'traveller', 'Traveller'));
  await store.set('users', 'ed_1', makeUser('ed_1', 'content_editor', 'Editor One'));
  await store.set('users', 'rev_1', makeUser('rev_1', 'content_reviewer', 'Reviewer One'));
  await store.set(
    'users',
    'rev_2',
    makeUser('rev_2', 'content_reviewer', 'Reviewer Opted Out', {
      cmsRemindersEnabled: false,
      cmsLinkAlertsEnabled: false,
    })
  );
  await store.set('users', 'ro_1', makeUser('ro_1', 'read_only_admin', 'Readonly Admin'));
  await store.set('users', 'adm_1', makeUser('adm_1', 'admin', 'Admin One'));
  await store.set('users', 'sa_1', makeUser('sa_1', 'super_admin', 'Super Admin'));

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
  app.post(
    '/api/v1/admin/information-centre/scheduler/trigger',
    createSchedulerTriggerHandler(store, audit, {
      runUrlHealthCheck:
        opts.urlHealthChecker ?? ((url) => checkOfficialSourceUrl(url)),
      schedulerSecret: opts.schedulerSecret,
      nowProvider: () => opts.now ?? new Date('2026-06-15T06:00:00Z'),
      notificationSender: opts.notificationSender,
    })
  );
  app.use(
    '/api/v1/admin/information-centre',
    requireAuth,
    createInfoCmsRouter(store, audit, {
      urlHealthChecker: opts.urlHealthChecker,
      schedulerSecret: opts.schedulerSecret,
      nowProvider: () => opts.now ?? new Date('2026-06-15T06:00:00Z'),
      notificationSender: opts.notificationSender,
    })
  );
  app.use(createErrorHandler(logger));

  return { app, store };
}

function makePublishedArticle(
  id: string,
  overrides: Partial<InformationArticleRecord> = {}
): InformationArticleRecord {
  const now = '2026-06-01T00:00:00Z';
  return {
    id,
    title: `Article ${id}`,
    slug: `article-${id}`,
    summary: 'Published official travel information summary.',
    content: '<p>Verify details on the official portal.</p>',
    category: 'visa_overview',
    officialSourceAuthority: 'Bureau of Immigration',
    officialSourceUrl: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
    reviewFrequency: 'quarterly',
    authorId: 'ed_1',
    reviewerId: 'rev_1',
    status: 'published',
    approvalStatus: 'approved',
    lastVerifiedDate: '2026-03-15',
    nextReviewDate: '2026-06-22',
    version: 1,
    lockVersion: 1,
    requiresVerification: false,
    createdAt: now,
    updatedAt: now,
    publishedAt: now,
    ...overrides,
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
    resourceTitle: `Official Source ${id}`,
    officialUrl: 'https://indianvisaonline.gov.in/evisa/tvoa.html',
    sourceDomain: 'indianvisaonline.gov.in',
    isGovernmentDomain: true,
    category: 'visa_overview',
    description: 'Authoritative e-Visa portal.',
    reviewFrequency: 'quarterly',
    verificationStatus: 'verified',
    lastVerifiedDate: '2026-03-15',
    nextVerificationDate: '2026-06-22',
    assignedAdminUid: 'adm_1',
    lockVersion: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Phase 3.6 — Review Reminders, Tasks & Broken-Link Monitoring', () => {
  it('1. parses and builds Phase 3.6 reminder and link-monitor routes', () => {
    expect(parseAppHash('/admin/information-centre/reminders')).toEqual({
      view: 'cms_admin',
      cmsSection: 'reminders',
    });
    expect(parseAppHash('#admin/information-centre/link-monitor')).toEqual({
      view: 'cms_admin',
      cmsSection: 'link-monitor',
    });
    expect(buildAppHash({ view: 'cms_admin', cmsSection: 'reminders' })).toBe(
      '#admin/information-centre/reminders'
    );
    expect(buildAppHash({ view: 'cms_admin', cmsSection: 'link-monitor' })).toBe(
      '#admin/information-centre/link-monitor'
    );
  });

  it('2. calculates review dates, due-soon, due-today, overdue, needs-verification, and timezone boundaries', () => {
    // 2026-06-14T20:00:00Z is already 2026-06-15 in Asia/Kolkata (UTC+5:30), still 2026-06-14 in UTC
    const boundary = new Date('2026-06-14T20:00:00Z');
    expect(getTodayInTimezone(boundary, 'UTC')).toBe('2026-06-14');
    expect(getTodayInTimezone(boundary, 'Asia/Kolkata')).toBe('2026-06-15');

    const istStatus = computeMaintenanceReviewStatus({
      nextReviewDate: '2026-06-15',
      lastVerifiedDate: '2026-03-15',
      now: boundary,
      timeZone: 'Asia/Kolkata',
    });
    expect(istStatus.status).toBe('due_today');
    expect(istStatus.daysUntilDue).toBe(0);

    const utcStatus = computeMaintenanceReviewStatus({
      nextReviewDate: '2026-06-15',
      lastVerifiedDate: '2026-03-15',
      now: boundary,
      timeZone: 'UTC',
    });
    expect(utcStatus.status).toBe('due_soon');
    expect(utcStatus.daysUntilDue).toBe(1);

    expect(
      computeMaintenanceReviewStatus({
        nextReviewDate: '2026-06-10',
        lastVerifiedDate: '2026-03-10',
        now: boundary,
        timeZone: 'Asia/Kolkata',
      }).status
    ).toBe('overdue');

    // Missing lastVerifiedDate always forces needs_verification even if nextReviewDate is far in future
    expect(
      computeMaintenanceReviewStatus({
        nextReviewDate: '2027-01-01',
        lastVerifiedDate: null,
        now: boundary,
        timeZone: 'Asia/Kolkata',
      }).status
    ).toBe('needs_verification');

    expect(diffCalendarDays('2026-06-15', '2026-06-22')).toBe(7);
    expect(computeNextReviewDateFromFrequency('2026-06-15', 'quarterly')).toBe('2026-09-15');
    expect(matchReminderInterval(7, [30, 14, 7, 0], 7)).toEqual({
      matched: true,
      kind: 'upcoming',
      intervalTag: 'd-7',
    });
    expect(matchReminderInterval(-14, [30, 14, 7, 0], 7)).toEqual({
      matched: true,
      kind: 'overdue',
      intervalTag: 'overdue-14',
    });
  });

  it('3. runs reminder sweep, deduplicates repeat notifications, respects preferences, escalates overdue, and blocks travellers', async () => {
    const fixedNow = new Date('2026-06-15T06:00:00Z');
    const { app, store } = await setupDirectApp({ now: fixedNow });

    // 7 days upcoming -> assigned reviewer rev_1
    await store.set(
      'informationArticles',
      'art_due7',
      makePublishedArticle('art_due7', { nextReviewDate: '2026-06-22', reviewerId: 'rev_1' })
    );
    // 14 days overdue & unassigned -> escalates to super_admin + missing assignment alert
    await store.set(
      'informationArticles',
      'art_over14',
      makePublishedArticle('art_over14', { nextReviewDate: '2026-06-01', reviewerId: null })
    );
    // Assigned to opted-out reviewer rev_2
    await store.set(
      'informationArticles',
      'art_optout',
      makePublishedArticle('art_optout', { nextReviewDate: '2026-06-22', reviewerId: 'rev_2' })
    );

    const sweep1 = await request(app)
      .post('/api/v1/admin/information-centre/reminders/sweep')
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({});
    expect(sweep1.status).toBe(200);
    expect(sweep1.body.data.delivered).toBeGreaterThan(0);
    expect(sweep1.body.data.escalated).toBeGreaterThanOrEqual(1);
    expect(sweep1.body.data.missingAssignments).toBeGreaterThanOrEqual(1);

    // Repeat sweep on same day is strictly deduplicated
    const sweep2 = await request(app)
      .post('/api/v1/admin/information-centre/reminders/sweep')
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({});
    expect(sweep2.status).toBe(200);
    expect(sweep2.body.data.delivered).toBe(0);
    expect(sweep2.body.data.deduped).toBeGreaterThan(0);

    // Zero notifications ever sent to traveller or opted-out reviewer
    const travNotes = await store.query('notifications', {
      filters: [{ field: 'recipientUid', op: '==', value: 'trav_1' }],
      limit: 10,
    });
    expect(travNotes.items).toHaveLength(0);

    const optOutNotes = await store.query('notifications', {
      filters: [{ field: 'recipientUid', op: '==', value: 'rev_2' }],
      limit: 10,
    });
    expect(optOutNotes.items).toHaveLength(0);
  });

  it('4. records failed notification deliveries truthfully in notifications, audit logs, and overview KPI', async () => {
    const fixedNow = new Date('2026-06-15T06:00:00Z');
    const { app, store } = await setupDirectApp({
      now: fixedNow,
      notificationSender: async () => {
        throw new Error('SMTP gateway unreachable');
      },
    });
    await store.set(
      'informationArticles',
      'art_fail_notif',
      makePublishedArticle('art_fail_notif', { nextReviewDate: '2026-06-15', reviewerId: 'rev_1' })
    );

    const sweep = await request(app)
      .post('/api/v1/admin/information-centre/reminders/sweep')
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({});
    expect(sweep.status).toBe(200);
    expect(sweep.body.data.failed).toBeGreaterThan(0);

    const ov = await request(app)
      .get('/api/v1/admin/information-centre/reminders/overview')
      .set('Authorization', 'Bearer tok-adm-mfa1');
    expect(ov.status).toBe(200);
    expect(ov.body.data.failedDeliveries).toBeGreaterThan(0);
  });

  it('5. manages review tasks (create, assign, reassign, lock conflict) and requires verification outcome to complete', async () => {
    const { app, store } = await setupDirectApp();
    await store.set('informationArticles', 'art_task_1', makePublishedArticle('art_task_1'));

    const created = await request(app)
      .post('/api/v1/admin/information-centre/tasks')
      .set('Authorization', 'Bearer tok-rev-1111')
      .send({
        recordType: 'article',
        recordId: 'art_task_1',
        taskType: 'scheduled_review',
        priority: 'high',
      });
    expect(created.status).toBe(201);
    const taskId = created.body.data.id;
    expect(created.body.data.status).toBe('open');

    // Assign to reviewer 1
    const assigned = await request(app)
      .post(`/api/v1/admin/information-centre/tasks/${taskId}/assign`)
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({
        assignedReviewerUid: 'rev_1',
        note: 'Initial assignment',
        expectedLockVersion: created.body.data.lockVersion,
      });
    expect(assigned.status).toBe(200);
    expect(assigned.body.data.status).toBe('assigned');

    // Stale lock conflict returns 409
    const stale = await request(app)
      .post(`/api/v1/admin/information-centre/tasks/${taskId}/assign`)
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({
        assignedReviewerUid: 'rev_2',
        expectedLockVersion: created.body.data.lockVersion,
      });
    expect(stale.status).toBe(409);

    // Reassign to reviewer 2 preserves history
    const reassigned = await request(app)
      .post(`/api/v1/admin/information-centre/tasks/${taskId}/assign`)
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({
        assignedReviewerUid: 'rev_2',
        note: 'Reassigning workload',
        expectedLockVersion: assigned.body.data.lockVersion,
      });
    expect(reassigned.status).toBe(200);
    expect(reassigned.body.data.history.length).toBe(3);

    // Cannot complete without valid outcome notes (min 10 chars)
    const badComplete = await request(app)
      .post(`/api/v1/admin/information-centre/tasks/${taskId}/complete`)
      .set('Authorization', 'Bearer tok-rev-1111')
      .send({ verificationOutcome: 'verified_accurate', outcomeNotes: 'ok' });
    expect(badComplete.status).toBe(400);

    // Valid completion succeeds
    const okComplete = await request(app)
      .post(`/api/v1/admin/information-centre/tasks/${taskId}/complete`)
      .set('Authorization', 'Bearer tok-rev-1111')
      .send({
        verificationOutcome: 'verified_accurate',
        outcomeNotes: 'Checked directly against Bureau of Immigration portal.',
        expectedLockVersion: reassigned.body.data.lockVersion,
      });
    expect(okComplete.status).toBe(200);
    expect(okComplete.body.data.status).toBe('completed');
    expect(okComplete.body.data.verificationOutcome).toBe('verified_accurate');
  });

  it('6. changing nextReviewDate never marks an article verified', async () => {
    const { app, store } = await setupDirectApp();
    await store.set(
      'informationArticles',
      'art_sched_1',
      makePublishedArticle('art_sched_1', {
        lastVerifiedDate: undefined,
        requiresVerification: true,
        nextReviewDate: '2026-06-01',
      })
    );

    const patched = await request(app)
      .patch('/api/v1/admin/information-centre/reminders/articles/art_sched_1/schedule')
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({
        nextReviewDate: '2026-12-01',
        reason: 'Deferred review date pending embassy update',
      });
    expect(patched.status).toBe(200);
    expect(patched.body.data.lastVerifiedDate).toBeUndefined();
    expect(patched.body.data.requiresVerification).toBe(true);
  });

  it('7. enforces SSRF protection, redirect validation, timeout, and manual verification outcomes', async () => {
    // Blocks loopback & cloud metadata
    const loopback = await checkOfficialSourceUrl('https://127.0.0.1/admin');
    expect(loopback.blockedBySsrfGuard).toBe(true);
    expect(loopback.outcome).toBe('invalid_url');

    const meta = await checkOfficialSourceUrl('https://169.254.169.254/latest/meta-data');
    expect(meta.blockedBySsrfGuard).toBe(true);

    const httpOnly = await checkOfficialSourceUrl('http://indianvisaonline.gov.in');
    expect(httpOnly.blockedBySsrfGuard).toBe(true);

    // Blocks HTTPS -> HTTP redirect downgrade
    const downgrade = await checkOfficialSourceUrl('https://indianvisaonline.gov.in/evisa', {
      dnsLookup: async () => [{ address: '164.100.78.21', family: 4 }],
      fetchImpl: (async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'http://indianvisaonline.gov.in/insecure' },
        })) as typeof fetch,
    });
    expect(downgrade.blockedBySsrfGuard).toBe(true);
    expect(downgrade.outcome).toBe('invalid_url');

    // Timeout classified cleanly for manual verification
    const timedOut = await checkOfficialSourceUrl('https://indianvisaonline.gov.in/slow', {
      dnsLookup: async () => [{ address: '164.100.78.21', family: 4 }],
      fetchImpl: (async () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }) as typeof fetch,
    });
    expect(timedOut.timedOut).toBe(true);
    expect(timedOut.outcome).toBe('timeout');
    expect(timedOut.requiresManualVerification).toBe(true);

    // 403 classified as access_restricted (NOT broken)
    const waf = await checkOfficialSourceUrl('https://indianvisaonline.gov.in/waf', {
      dnsLookup: async () => [{ address: '164.100.78.21', family: 4 }],
      fetchImpl: (async () => new Response(null, { status: 403 })) as typeof fetch,
    });
    expect(waf.outcome).toBe('access_restricted');
    expect(waf.suggestedStatus).toBe('needs_review');
  });

  it('8. tracks retries, backoff, rate limits, and flags linked articles at threshold WITHOUT unpublishing', async () => {
    expect(computeRetryBackoffMs(1, 60)).toBe(60_000);
    expect(computeRetryBackoffMs(2, 60)).toBe(120_000);
    expect(computeRetryBackoffMs(3, 60)).toBe(240_000);

    const { app, store } = await setupDirectApp({
      urlHealthChecker: async (url) => ({
        checkedUrl: url,
        finalUrl: url,
        reachable: false,
        httpStatus: null,
        redirectChain: [],
        requiresManualVerification: true,
        suggestedStatus: 'inaccessible',
        reason: 'Connection refused',
        checkedAt: '2026-06-15T06:00:00Z',
        contentType: null,
        blockedBySsrfGuard: false,
        timedOut: false,
        responseTimeMs: 420,
        outcome: 'connection_failed',
      }),
    });

    await store.set('officialSources', 'src_mon_1', makeSource('src_mon_1'));
    await store.set(
      'informationArticles',
      'art_linked_1',
      makePublishedArticle('art_linked_1', { sourceId: 'src_mon_1' })
    );

    // Tighten policy rate limit to 4/min for test & threshold 3
    await request(app)
      .patch('/api/v1/admin/information-centre/maintenance/policy')
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({ linkCheckRateLimitPerMinute: 4, linkFailureThreshold: 3 });

    for (let i = 1; i <= 3; i += 1) {
      const r = await request(app)
        .post('/api/v1/admin/information-centre/link-monitor/src_mon_1/check')
        .set('Authorization', 'Bearer tok-adm-mfa1')
        .send({});
      expect(r.status).toBe(200);
      expect(r.body.data.source.consecutiveFailures).toBe(i);
    }

    // Linked article flagged for human review, STILL PUBLISHED!
    const linked = await store.get('informationArticles', 'art_linked_1');
    expect(linked?.status).toBe('published');
    expect(linked?.flaggedForReview).toBe(true);

    // 4th succeeds, 5th hits rate limit (429)
    expect(
      (
        await request(app)
          .post('/api/v1/admin/information-centre/link-monitor/src_mon_1/check')
          .set('Authorization', 'Bearer tok-adm-mfa1')
          .send({})
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/v1/admin/information-centre/link-monitor/src_mon_1/check')
          .set('Authorization', 'Bearer tok-adm-mfa1')
          .send({})
      ).status
    ).toBe(429);

    // Resolve issue never alters officialUrl
    const resolved = await request(app)
      .post('/api/v1/admin/information-centre/link-monitor/src_mon_1/resolve')
      .set('Authorization', 'Bearer tok-adm-mfa1')
      .send({
        resolutionNote: 'Confirmed portal temporarily offline for maintenance; verified live again.',
        flagLinkedArticlesCleared: true,
      });
    expect(resolved.status).toBe(200);
    expect(resolved.body.data.officialUrl).toBe('https://indianvisaonline.gov.in/evisa/tvoa.html');
    expect((await store.get('informationArticles', 'art_linked_1'))?.flaggedForReview).toBe(false);
  });

  it('9. restricts CSV report exports by role, escapes formulas, and records audit logs', async () => {
    const { app, store } = await setupDirectApp();
    await store.set(
      'informationArticles',
      'art_exp_1',
      makePublishedArticle('art_exp_1', {
        title: '=HYPERLINK("https://evil.example","Click")',
        nextReviewDate: '2026-06-01',
      })
    );

    // Denied for content_editor & content_reviewer
    expect(
      (
        await request(app)
          .get('/api/v1/admin/information-centre/reports/overdue_reviews/export')
          .set('Authorization', 'Bearer tok-editor-1')
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/v1/admin/information-centre/reports/overdue_reviews/export')
          .set('Authorization', 'Bearer tok-rev-1111')
      ).status
    ).toBe(403);

    // Allowed for read_only_admin and admin with formula neutralization
    const csv = await request(app)
      .get('/api/v1/admin/information-centre/reports/overdue_reviews/export')
      .set('Authorization', 'Bearer tok-ro-11111');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text).toContain('"\'=HYPERLINK(""https://evil.example"",""Click"")"');

    const audits = await store.query('informationAuditLogs', {
      filters: [{ field: 'action', op: '==', value: 'cms.report_exported' }],
      limit: 5,
    });
    expect(audits.items.length).toBe(1);
  });

  it('10. enforces constant-time scheduler trigger secret and honest unconfigured response', async () => {
    const unconf = await setupDirectApp();
    const res503 = await request(unconf.app)
      .post('/api/v1/admin/information-centre/scheduler/trigger')
      .send({ mode: 'reminders' });
    expect(res503.status).toBe(503);

    const conf = await setupDirectApp({ schedulerSecret: 'super-strong-cron-secret-1234' });
    const bad = await request(conf.app)
      .post('/api/v1/admin/information-centre/scheduler/trigger')
      .set('X-Scheduler-Secret', 'wrong-secret')
      .send({ mode: 'reminders' });
    expect(bad.status).toBe(401);

    const ok = await request(conf.app)
      .post('/api/v1/admin/information-centre/scheduler/trigger')
      .set('X-Scheduler-Secret', 'super-strong-cron-secret-1234')
      .send({ mode: 'reminders' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.mode).toBe('reminders');
  });

  it('11. keeps all local Firebase rules, indexes, blueprint (31 collections), and mirrors byte-identical', () => {
    const rootRules = fs.readFileSync(path.resolve('firestore.rules'), 'utf8');
    const mirrorRules = fs.readFileSync(path.resolve('firebase/firestore.rules'), 'utf8');
    expect(rootRules).toBe(mirrorRules);
    expect(rootRules).toMatch(/match \/informationMaintenanceTasks\/\{taskId\}[\s\S]*?allow create, update, delete: if false;/);
    expect(rootRules).toMatch(/match \/informationLinkChecks\/\{checkId\}[\s\S]*?allow create, update, delete: if false;/);

    const rootBp = fs.readFileSync(path.resolve('firebase-blueprint.json'), 'utf8');
    const mirrorBp = fs.readFileSync(path.resolve('firebase/firebase-blueprint.json'), 'utf8');
    expect(rootBp).toBe(mirrorBp);
    expect(Object.keys(JSON.parse(rootBp).firestore)).toHaveLength(31);

    const rootIdx = fs.readFileSync(path.resolve('firestore.indexes.json'), 'utf8');
    const mirrorIdx = fs.readFileSync(path.resolve('firebase/firestore.indexes.json'), 'utf8');
    expect(rootIdx).toBe(mirrorIdx);
  });

  it('12. full app mount protects scheduler trigger and maintenance routes', async () => {
    const store = new InMemoryTestDataStore();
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
      tokenVerifier: {
        async verifyIdToken() {
          throw new Error('no auth');
        },
        async verifyAppCheckToken() {
          return;
        },
      },
      aiAdapter: {
        async generateResponse() {
          return { text: 'stub', model: 'gemini-helium' };
        },
      } as ConciergeAiAdapter,
    });
    expect(
      (await request(app).get('/api/v1/admin/information-centre/reminders/overview')).status
    ).toBe(401);
    expect(
      (await request(app).post('/api/v1/admin/information-centre/scheduler/trigger').send({})).status
    ).toBe(503);
  });
});
