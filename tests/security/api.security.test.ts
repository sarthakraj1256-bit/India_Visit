import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApiApp } from '../../server/app';
import { loadEnv, type AppEnv } from '../../server/config/env';
import { createLogger } from '../../server/config/logger';
import type {
  AccountLifecycleAdapter,
  TokenVerifier,
  VerifiedTokenResult,
} from '../../server/config/firebase';
import type { ConciergeAiAdapter } from '../../server/config/gemini';
import {
  InMemoryTestDataStore,
  UnconfiguredDataStore,
} from '../../server/repositories/store';
import type {
  DestinationRecord,
  ExperienceRecord,
  ProviderRecord,
  TripRecord,
  UserRecord,
} from '../../shared/types/api';

function makeTestEnv(overrides?: Partial<AppEnv>): AppEnv {
  return {
    ...loadEnv({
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
    }),
    ...overrides,
  };
}

function makeVerifier(tokens: Record<string, VerifiedTokenResult>, validAppCheck = 'valid-app-check'): TokenVerifier {
  return {
    async verifyIdToken(token: string) {
      const hit = tokens[token];
      if (!hit) throw new Error('Invalid token');
      return hit;
    },
    async verifyAppCheckToken(token: string) {
      if (token !== validAppCheck) throw new Error('Invalid App Check token');
    },
  };
}

function makeMockAi(): ConciergeAiAdapter {
  return {
    async generateResponse({ prompt }) {
      return {
        text: `Concierge guidance prepared for: ${prompt.slice(0, 40)}`,
        model: 'gemini-helium',
      };
    },
  };
}

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-traveller-a-123': {
    uid: 'trav_a',
    email: 'a@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-traveller-b-123': {
    uid: 'trav_b',
    email: 'b@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-unverified-123': {
    uid: 'trav_unv',
    email: 'u@example.com',
    emailVerified: false,
    mfaVerified: false,
  },
  'tok-suspended-123': {
    uid: 'user_susp',
    email: 's@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-partner-a-123': {
    uid: 'partner_a',
    email: 'pa@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-partner-b-123': {
    uid: 'partner_b',
    email: 'pb@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-support-123': {
    uid: 'support_1',
    email: 'sup@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-editor-123': {
    uid: 'editor_1',
    email: 'ed@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-admin-nomfa-123': {
    uid: 'admin_1',
    email: 'adm@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-admin-mfa-123': {
    uid: 'admin_1',
    email: 'adm@example.com',
    emailVerified: true,
    mfaVerified: true,
  },
  'tok-superadmin-mfa-123': {
    uid: 'super_1',
    email: 'supadm@example.com',
    emailVerified: true,
    mfaVerified: true,
  },
  'tok-new-user-123': {
    uid: 'new_user_1',
    email: 'new@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
};

async function seedStore() {
  const store = new InMemoryTestDataStore();
  const now = '2026-01-01T00:00:00.000Z';

  const users: UserRecord[] = [
    { uid: 'trav_a', displayName: 'Traveller A', email: 'a@example.com', emailVerified: true, role: 'traveller', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'trav_b', displayName: 'Traveller B', email: 'b@example.com', emailVerified: true, role: 'traveller', organisationId: null, status: 'active', preferredLanguage: 'en-GB', createdAt: now, updatedAt: now },
    { uid: 'user_susp', displayName: 'Suspended User', email: 's@example.com', emailVerified: true, role: 'traveller', organisationId: null, status: 'suspended', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'partner_a', displayName: 'Partner Owner A', email: 'pa@example.com', emailVerified: true, role: 'partner_owner', organisationId: 'prv_org_a', status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'partner_b', displayName: 'Partner Owner B', email: 'pb@example.com', emailVerified: true, role: 'partner_owner', organisationId: 'prv_org_b', status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'support_1', displayName: 'Support Agent', email: 'sup@example.com', emailVerified: true, role: 'support_agent', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'editor_1', displayName: 'Content Editor', email: 'ed@example.com', emailVerified: true, role: 'content_editor', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'admin_1', displayName: 'Platform Admin', email: 'adm@example.com', emailVerified: true, role: 'admin', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'super_1', displayName: 'Super Admin', email: 'supadm@example.com', emailVerified: true, role: 'super_admin', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
  ];
  for (const u of users) await store.set('users', u.uid, u);

  const providers: ProviderRecord[] = [
    { id: 'prv_org_a', name: 'Mewar Heritage Walks', ownerUid: 'partner_a', region: 'Rajasthan', category: 'guide', description: 'Private licensed heritage walks.', contactEmail: 'private-a@vendor.example', verificationStatus: 'approved', createdAt: now, updatedAt: now },
    { id: 'prv_org_b', name: 'Malabar Boat Co', ownerUid: 'partner_b', region: 'Kerala', category: 'transport', description: 'Quiet electric backwater cruises.', contactEmail: 'private-b@vendor.example', verificationStatus: 'pending', createdAt: now, updatedAt: now },
  ];
  for (const p of providers) await store.set('providers', p.id, p);

  const destinations: DestinationRecord[] = [
    { id: 'dst_udaipur', slug: 'udaipur', name: 'Udaipur', state: 'Rajasthan', category: 'heritage', seasonWindow: 'Oct–Mar', suggestedDays: '3–4 days', summary: 'Lakeside palaces and Mewar craftsmanship.', status: 'published', createdBy: 'editor_1', createdAt: now, updatedAt: now },
    { id: 'dst_draft', slug: 'hidden-draft', name: 'Draft Place', state: 'Goa', category: 'coastal', seasonWindow: 'Nov–Feb', suggestedDays: '2 days', summary: 'Unpublished editorial draft destination.', status: 'draft', createdBy: 'editor_1', createdAt: now, updatedAt: now },
  ];
  for (const d of destinations) await store.set('destinations', d.id, d);

  const experiences: ExperienceRecord[] = [
    { id: 'exp_pub_a', providerId: 'prv_org_a', destinationId: 'dst_udaipur', title: 'Old City Dawn Walk', category: 'heritage', durationMinutes: 180, priceHintUsd: 95, description: 'Guided quiet walk through stepwells and temples.', status: 'published', createdBy: 'partner_a', createdAt: now, updatedAt: now },
    { id: 'exp_draft_b', providerId: 'prv_org_b', destinationId: 'dst_udaipur', title: 'Draft Canal Cruise', category: 'nature', durationMinutes: 120, priceHintUsd: 110, description: 'Unpublished experience draft.', status: 'draft', createdBy: 'partner_b', createdAt: now, updatedAt: now },
  ];
  for (const e of experiences) await store.set('experiences', e.id, e);

  const tripA: TripRecord = {
    id: 'trp_a1',
    ownerId: 'trav_a',
    title: 'Autumn Rajasthan Journey',
    startDate: '2026-10-12',
    endDate: '2026-10-20',
    travellerCount: 2,
    pace: 'balanced',
    budgetTier: 'luxury',
    status: 'planning',
    createdAt: now,
    updatedAt: now,
  };
  const tripCompleted: TripRecord = {
    ...tripA,
    id: 'trp_done',
    title: 'Completed Past Trip',
    status: 'completed',
  };
  await store.set('trips', tripA.id, tripA);
  await store.set('trips', tripCompleted.id, tripCompleted);

  return store;
}

async function createTestApp(options?: {
  envOverrides?: Partial<AppEnv>;
  rateLimitOverrides?: {
    generalMax?: number;
    bookingsMax?: number;
    conciergeMax?: number;
    adminMax?: number;
    windowMs?: number;
  };
  useUnconfiguredStore?: boolean;
  accountLifecycle?: AccountLifecycleAdapter;
}) {
  const store = await seedStore();
  const app = createApiApp({
    env: makeTestEnv(options?.envOverrides),
    logger: createLogger('error', true),
    store: options?.useUnconfiguredStore ? new UnconfiguredDataStore() : store,
    tokenVerifier: makeVerifier(TOKENS),
    accountLifecycle: options?.accountLifecycle,
    aiAdapter: makeMockAi(),
    rateLimitOverrides: options?.rateLimitOverrides,
  });
  return { app, store };
}

describe('India Visit Backend Security & API Integration Suite', () => {
  describe('1. Authentication, MFA, Suspended Accounts & App Check', () => {
    it('rejects requests without Authorization header with 401', async () => {
      const { app } = await createTestApp();
      const res = await request(app).get('/api/v1/auth/session');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
      expect(res.body.error.requestId).toBeTruthy();
    });

    it('rejects malformed bearer token with 401', async () => {
      const { app } = await createTestApp();
      const res = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Basic abc123');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('rejects invalid or expired token with 401', async () => {
      const { app } = await createTestApp();
      const res = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer forged-token-value');
      expect(res.status).toBe(401);
    });

    it('returns authenticated session for valid token', async () => {
      const { app } = await createTestApp();
      const res = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer tok-traveller-a-123');
      expect(res.status).toBe(200);
      expect(res.body.data.uid).toBe('trav_a');
      expect(res.body.data.role).toBe('traveller');
    });

    it('blocks suspended account with 403 ACCOUNT_SUSPENDED', async () => {
      const { app } = await createTestApp();
      const res = await request(app)
        .get('/api/v1/users/me')
        .set('Authorization', 'Bearer tok-suspended-123');
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });

    it('enforces MFA for privileged admin role', async () => {
      const { app } = await createTestApp();
      const denied = await request(app)
        .get('/api/v1/admin/overview')
        .set('Authorization', 'Bearer tok-admin-nomfa-123');
      expect(denied.status).toBe(403);
      expect(denied.body.error.code).toBe('MFA_REQUIRED');

      const allowed = await request(app)
        .get('/api/v1/admin/overview')
        .set('Authorization', 'Bearer tok-admin-mfa-123');
      expect(allowed.status).toBe(200);
      expect(allowed.body.data.counts.users).toBe(9);
    });

    it('enforces verified email on protected mutations', async () => {
      const { app } = await createTestApp();
      const res = await request(app)
        .post('/api/v1/trips')
        .set('Authorization', 'Bearer tok-unverified-123')
        .send({
          title: 'Unverified Trip',
          startDate: '2026-11-01',
          endDate: '2026-11-05',
          travellerCount: 2,
        });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toMatch(/verified email/i);
    });

    it('enforces Firebase App Check when APP_CHECK_ENFORCED=true', async () => {
      const { app } = await createTestApp({ envOverrides: { APP_CHECK_ENFORCED: true } });
      const missing = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer tok-traveller-a-123');
      expect(missing.status).toBe(401);
      expect(missing.body.error.code).toBe('APP_CHECK_REQUIRED');

      const invalid = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .set('X-Firebase-AppCheck', 'bad-attestation');
      expect(invalid.status).toBe(401);
      expect(invalid.body.error.code).toBe('APP_CHECK_REQUIRED');

      const valid = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .set('X-Firebase-AppCheck', 'valid-app-check');
      expect(valid.status).toBe(200);
    });
  });

  describe('2. RBAC, Privilege Escalation Defense, Org Scoping & PII Isolation', () => {
    it('denies traveller access to privileged endpoints by default', async () => {
      const { app } = await createTestApp();
      const h = { Authorization: 'Bearer tok-traveller-a-123' };

      expect((await request(app).get('/api/v1/users').set(h)).status).toBe(403);
      expect((await request(app).get('/api/v1/admin/overview').set(h)).status).toBe(403);
      expect((await request(app).get('/api/v1/audit/logs').set(h)).status).toBe(403);
      expect(
        (
          await request(app).post('/api/v1/destinations').set(h).send({
            slug: 'jaipur-new',
            name: 'Jaipur',
            state: 'Rajasthan',
            category: 'heritage',
            seasonWindow: 'Oct–Mar',
            suggestedDays: '3 days',
            summary: 'Forts, textiles, and architecture of Rajasthan.',
          })
        ).status
      ).toBe(403);
    });

    it('rejects self-role escalation attempts via strict schemas', async () => {
      const { app } = await createTestApp();
      const reg = await request(app)
        .post('/api/v1/auth/register-profile')
        .set('Authorization', 'Bearer tok-new-user-123')
        .send({
          displayName: 'New Traveller',
          preferredLanguage: 'en-US',
          role: 'super_admin',
        });
      expect(reg.status).toBe(400);
      expect(reg.body.error.code).toBe('VALIDATION_ERROR');

      const patch = await request(app)
        .patch('/api/v1/users/me')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({ displayName: 'Traveller A', role: 'admin' });
      expect(patch.status).toBe(400);
      expect(patch.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('blocks admin from granting admin/super_admin and records denial audit log', async () => {
      const { app, store } = await createTestApp();
      const denied = await request(app)
        .patch('/api/v1/admin/users/trav_a/role')
        .set('Authorization', 'Bearer tok-admin-mfa-123')
        .send({ role: 'admin', reason: 'Attempted privileged promotion' });
      expect(denied.status).toBe(403);

      const logs = await store.list('auditLogs', 50);
      expect(
        logs.some((l) => l.action === 'admin.role_assignment_denied' && l.outcome === 'denied')
      ).toBe(true);

      const superAllowed = await request(app)
        .patch('/api/v1/admin/users/trav_a/role')
        .set('Authorization', 'Bearer tok-superadmin-mfa-123')
        .send({ role: 'admin', reason: 'Approved platform admin onboarding' });
      expect(superAllowed.status).toBe(200);
      expect(superAllowed.body.data.role).toBe('admin');
    });

    it('scopes partner_owner strictly to their own organisation', async () => {
      const { app } = await createTestApp();
      const h = { Authorization: 'Bearer tok-partner-a-123' };

      const crossExp = await request(app)
        .post('/api/v1/experiences')
        .set(h)
        .send({
          providerId: 'prv_org_b',
          destinationId: 'dst_udaipur',
          title: 'Cross Org Injection',
          category: 'heritage',
          durationMinutes: 90,
          priceHintUsd: 80,
          description: 'Attempting to create under another partner org.',
        });
      expect(crossExp.status).toBe(403);

      const crossMembers = await request(app)
        .get('/api/v1/partners/organisations/prv_org_b/members')
        .set(h);
      expect(crossMembers.status).toBe(403);

      const inviteAdminRole = await request(app)
        .post('/api/v1/partners/organisations/prv_org_a/members')
        .set(h)
        .send({ userId: 'trav_b', role: 'partner_owner' });
      expect(inviteAdminRole.status).toBe(400);

      const inviteStaff = await request(app)
        .post('/api/v1/partners/organisations/prv_org_a/members')
        .set(h)
        .send({ userId: 'trav_b', role: 'partner_staff' });
      expect(inviteStaff.status).toBe(201);
      expect(inviteStaff.body.data.role).toBe('partner_staff');
    });

    it('enforces PII isolation on travellerProfiles and audits staff access', async () => {
      const { app, store } = await createTestApp();
      const createRes = await request(app)
        .put('/api/v1/traveller-profiles/me')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({
          nationalityCode: 'US',
          phone: '+14155550199',
          dietaryNotes: 'Vegetarian',
          consentAccepted: true,
        });
      expect(createRes.status).toBe(201);

      expect(
        (
          await request(app)
            .get('/api/v1/traveller-profiles/trav_a')
            .set('Authorization', 'Bearer tok-traveller-b-123')
        ).status
      ).toBe(403);

      expect(
        (
          await request(app)
            .get('/api/v1/traveller-profiles/trav_a')
            .set('Authorization', 'Bearer tok-partner-a-123')
        ).status
      ).toBe(403);

      // Support agent DENIED without a ticket-scoped grant
      const deniedSupportRead = await request(app)
        .get('/api/v1/traveller-profiles/trav_a')
        .set('Authorization', 'Bearer tok-support-123');
      expect(deniedSupportRead.status).toBe(403);

      // Seed an active ticket assigned to support_1 + matching active unexpired grant
      await store.set('supportTickets', 'tkt_pii_1', {
        id: 'tkt_pii_1',
        ownerId: 'trav_a',
        assignedAgentUid: 'support_1',
        subject: 'Dietary assistance',
        category: 'booking',
        priority: 'normal',
        status: 'in_progress',
        messages: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
      await store.set('supportPiiGrants', 'trav_a_support_1', {
        id: 'trav_a_support_1',
        travellerUid: 'trav_a',
        agentUid: 'support_1',
        ticketId: 'tkt_pii_1',
        active: true,
        grantedBy: 'admin_1',
        createdAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2099-01-01T00:00:00.000Z',
      });

      const supportRead = await request(app)
        .get('/api/v1/traveller-profiles/trav_a')
        .set('Authorization', 'Bearer tok-support-123');
      expect(supportRead.status).toBe(200);
      expect(supportRead.body.data.nationalityCode).toBe('US');

      const logs = await store.list('auditLogs', 50);
      expect(logs.some((l) => l.action === 'traveller_profile.pii_access_denied' && l.outcome === 'denied')).toBe(true);
      expect(logs.some((l) => l.action === 'traveller_profile.pii_accessed' && l.outcome === 'success')).toBe(true);
    });

    it('hides unpublished drafts and omits private provider contactEmail publicly', async () => {
      const { app } = await createTestApp();
      const dst = await request(app).get('/api/v1/destinations');
      expect(dst.status).toBe(200);
      expect(dst.body.data.map((d: { slug: string }) => d.slug)).toEqual(['udaipur']);

      const exp = await request(app).get('/api/v1/experiences');
      expect(exp.status).toBe(200);
      expect(exp.body.data.map((e: { id: string }) => e.id)).toEqual(['exp_pub_a']);

      const prv = await request(app).get('/api/v1/providers');
      expect(prv.status).toBe(200);
      expect(prv.body.data).toHaveLength(1);
      expect(prv.body.data[0].contactEmail).toBeUndefined();
    });

    it('keeps audit logs append-only and blocks PUT/PATCH/DELETE', async () => {
      const { app } = await createTestApp();
      const h = { Authorization: 'Bearer tok-superadmin-mfa-123' };
      expect((await request(app).put('/api/v1/audit/logs/aud_1').set(h).send({})).status).toBe(403);
      expect((await request(app).patch('/api/v1/audit/logs/aud_1').set(h).send({})).status).toBe(403);
      expect((await request(app).delete('/api/v1/audit/logs/aud_1').set(h)).status).toBe(403);
    });
  });

  describe('3. Input Validation, Injection/XSS Defense & File Upload Security', () => {
    it('rejects invalid date range and invalid path identifiers', async () => {
      const { app } = await createTestApp();
      const h = { Authorization: 'Bearer tok-traveller-a-123' };

      const badDates = await request(app).post('/api/v1/trips').set(h).send({
        title: 'Inverted Dates Trip',
        startDate: '2026-12-10',
        endDate: '2026-12-01',
        travellerCount: 2,
      });
      expect(badDates.status).toBe(400);

      const badId = await request(app).get('/api/v1/trips/bad$id!').set(h);
      expect(badId.status).toBe(400);
    });

    it('rejects NoSQL operator keys and __proto__ pollution attempts', async () => {
      const { app } = await createTestApp();
      const h = { Authorization: 'Bearer tok-traveller-a-123' };

      const opRes = await request(app)
        .post('/api/v1/trips')
        .set(h)
        .send({ title: { $gt: '' } });
      expect(opRes.status).toBe(400);
      expect(opRes.body.error.code).toBe('VALIDATION_ERROR');

      const protoRes = await request(app)
        .post('/api/v1/trips')
        .set(h)
        .set('Content-Type', 'application/json')
        .send('{"__proto__":{"polluted":true},"title":"Safe"}');
      expect(protoRes.status).toBe(400);
    });

    it('rejects script/XSS payloads in free text fields', async () => {
      const { app } = await createTestApp();
      const res = await request(app)
        .post('/api/v1/trips')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({
          title: '<script>alert(1)</script> Trip',
          startDate: '2026-10-01',
          endDate: '2026-10-05',
          travellerCount: 2,
        });
      expect(res.status).toBe(400);
    });

    it('handles malformed JSON (400) and oversized payloads (413)', async () => {
      const { app } = await createTestApp();
      const h = {
        Authorization: 'Bearer tok-traveller-a-123',
        'Content-Type': 'application/json',
      };

      const badJson = await request(app).post('/api/v1/trips').set(h).send('{broken json');
      expect(badJson.status).toBe(400);
      expect(badJson.body.error.code).toBe('BAD_REQUEST');

      const huge = JSON.stringify({ title: 'x'.repeat(600 * 1024) });
      const tooLarge = await request(app).post('/api/v1/trips').set(h).send(huge);
      expect(tooLarge.status).toBe(413);
      expect(tooLarge.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    });

    it('validates file upload metadata strictly (blocks SVG, HTML, traversal, oversized, mismatched MIME)', async () => {
      const { app } = await createTestApp();
      const h = { Authorization: 'Bearer tok-traveller-a-123' };

      const svg = await request(app).post('/api/v1/admin/uploads/validate').set(h).send({
        purpose: 'avatar',
        fileName: 'avatar.svg',
        mimeType: 'image/svg+xml',
        sizeBytes: 1024,
      });
      expect(svg.status).toBe(400);

      const html = await request(app).post('/api/v1/admin/uploads/validate').set(h).send({
        purpose: 'document',
        fileName: 'exploit.html',
        mimeType: 'text/html',
        sizeBytes: 512,
      });
      expect(html.status).toBe(400);

      const traversal = await request(app).post('/api/v1/admin/uploads/validate').set(h).send({
        purpose: 'document',
        fileName: '../etc/passwd.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      });
      expect(traversal.status).toBe(400);

      const oversizeAvatar = await request(app).post('/api/v1/admin/uploads/validate').set(h).send({
        purpose: 'avatar',
        fileName: 'uuid-avatar.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 3 * 1024 * 1024,
      });
      expect(oversizeAvatar.status).toBe(400);

      const mismatch = await request(app).post('/api/v1/admin/uploads/validate').set(h).send({
        purpose: 'avatar',
        fileName: 'uuid-avatar.jpg',
        mimeType: 'application/pdf',
        sizeBytes: 1024,
      });
      expect(mismatch.status).toBe(400);

      const validJpg = await request(app).post('/api/v1/admin/uploads/validate').set(h).send({
        purpose: 'avatar',
        fileName: '550e8400-e29b-41d4.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 256 * 1024,
      });
      expect(validJpg.status).toBe(200);
      expect(validJpg.body.data.accepted).toBe(true);

      const validPdf = await request(app).post('/api/v1/admin/uploads/validate').set(h).send({
        purpose: 'document',
        fileName: 'itinerary_2026.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 512 * 1024,
      });
      expect(validPdf.status).toBe(200);
    });
  });

  describe('4. Idempotency & State Machine Locks', () => {
    it('requires Idempotency-Key and replays duplicate bookings without duplicating records', async () => {
      const { app, store } = await createTestApp();
      const h = { Authorization: 'Bearer tok-traveller-a-123' };

      const missingKey = await request(app).post('/api/v1/bookings').set(h).send({
        tripId: 'trp_a1',
        experienceId: 'exp_pub_a',
        preferredDate: '2026-10-14',
        guestCount: 2,
      });
      expect(missingKey.status).toBe(400);
      expect(missingKey.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');

      const first = await request(app)
        .post('/api/v1/bookings')
        .set({ ...h, 'Idempotency-Key': 'idem-booking-key-0001' })
        .send({
          tripId: 'trp_a1',
          experienceId: 'exp_pub_a',
          preferredDate: '2026-10-14',
          guestCount: 2,
        });
      expect(first.status).toBe(201);

      const replay = await request(app)
        .post('/api/v1/bookings')
        .set({ ...h, 'Idempotency-Key': 'idem-booking-key-0001' })
        .send({
          tripId: 'trp_a1',
          experienceId: 'exp_pub_a',
          preferredDate: '2026-10-14',
          guestCount: 2,
        });
      expect(replay.status).toBe(201);
      expect(replay.headers['idempotency-replayed']).toBe('true');
      expect(replay.body.data.id).toBe(first.body.data.id);

      const allBookings = await store.list('bookings', 50);
      expect(allBookings).toHaveLength(1);
    });

    it('rejects cross-trip booking requests and enforces terminal state locks', async () => {
      const { app } = await createTestApp();
      const crossTrip = await request(app)
        .post('/api/v1/bookings')
        .set({
          Authorization: 'Bearer tok-traveller-b-123',
          'Idempotency-Key': 'idem-cross-trip-0001',
        })
        .send({
          tripId: 'trp_a1',
          experienceId: 'exp_pub_a',
          preferredDate: '2026-10-14',
          guestCount: 2,
        });
      expect(crossTrip.status).toBe(403);

      const created = await request(app)
        .post('/api/v1/bookings')
        .set({
          Authorization: 'Bearer tok-traveller-a-123',
          'Idempotency-Key': 'idem-cancel-lock-0001',
        })
        .send({
          tripId: 'trp_a1',
          experienceId: 'exp_pub_a',
          preferredDate: '2026-10-14',
          guestCount: 2,
        });
      const bookingId = created.body.data.id as string;

      const cancelled = await request(app)
        .patch(`/api/v1/bookings/${bookingId}/status`)
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({ status: 'cancelled' });
      expect(cancelled.status).toBe(200);

      const reopen = await request(app)
        .patch(`/api/v1/bookings/${bookingId}/status`)
        .set('Authorization', 'Bearer tok-partner-a-123')
        .send({ status: 'confirmed' });
      expect(reopen.status).toBe(409);
      expect(reopen.body.error.code).toBe('TERMINAL_STATE_LOCKED');

      const editCompletedTrip = await request(app)
        .patch('/api/v1/trips/trp_done')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({ title: 'Should Fail Edit' });
      expect(editCompletedTrip.status).toBe(409);
      expect(editCompletedTrip.body.error.code).toBe('TERMINAL_STATE_LOCKED');

      // Even admin cannot modify completed trip
      const adminEditCompletedTrip = await request(app)
        .patch('/api/v1/trips/trp_done')
        .set('Authorization', 'Bearer tok-admin-mfa-123')
        .send({ title: 'Admin Override Denied' });
      expect(adminEditCompletedTrip.status).toBe(409);

      // Trip PATCH rejects inverted date range against existing startDate
      const invertedPatch = await request(app)
        .patch('/api/v1/trips/trp_a1')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({ endDate: '2026-01-01' });
      expect(invertedPatch.status).toBe(400);
    });

    it('enforces per-role booking transitions and prevents support-agent ticket hijacking or reopening', async () => {
      const { app, store } = await createTestApp();
      const created = await request(app)
        .post('/api/v1/bookings')
        .set({
          Authorization: 'Bearer tok-traveller-a-123',
          'Idempotency-Key': 'idem-role-transition-01',
        })
        .send({
          tripId: 'trp_a1',
          experienceId: 'exp_pub_a',
          preferredDate: '2026-10-14',
          guestCount: 2,
        });
      const bookingId = created.body.data.id as string;

      // Unauthorized org B receives 403 (does not leak status conflict)
      const orgBDenied = await request(app)
        .patch(`/api/v1/bookings/${bookingId}/status`)
        .set('Authorization', 'Bearer tok-partner-b-123')
        .send({ status: 'completed' });
      expect(orgBDenied.status).toBe(403);

      // Partner A cannot skip requested -> cancelled (traveller-only at requested stage)
      const partnerSkip = await request(app)
        .patch(`/api/v1/bookings/${bookingId}/status`)
        .set('Authorization', 'Bearer tok-partner-a-123')
        .send({ status: 'cancelled' });
      expect(partnerSkip.status).toBe(403);

      // Admin cannot skip requested -> completed
      const adminSkip = await request(app)
        .patch(`/api/v1/bookings/${bookingId}/status`)
        .set('Authorization', 'Bearer tok-admin-mfa-123')
        .send({ status: 'completed' });
      expect(adminSkip.status).toBe(409);

      // Valid requested -> reviewing -> confirmed -> completed
      expect(
        (
          await request(app)
            .patch(`/api/v1/bookings/${bookingId}/status`)
            .set('Authorization', 'Bearer tok-partner-a-123')
            .send({ status: 'reviewing' })
        ).status
      ).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/api/v1/bookings/${bookingId}/status`)
            .set('Authorization', 'Bearer tok-partner-a-123')
            .send({ status: 'confirmed' })
        ).status
      ).toBe(200);
      expect(
        (
          await request(app)
            .patch(`/api/v1/bookings/${bookingId}/status`)
            .set('Authorization', 'Bearer tok-partner-a-123')
            .send({ status: 'completed' })
        ).status
      ).toBe(200);

      // Support ticket assigned to another agent cannot be hijacked, and closed ticket is locked
      await store.set('supportTickets', 'tkt_other_agent', {
        id: 'tkt_other_agent',
        ownerId: 'trav_a',
        assignedAgentUid: 'other_agent_uid',
        subject: 'Assigned elsewhere',
        category: 'booking',
        priority: 'normal',
        status: 'in_progress',
        messages: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
      const hijack = await request(app)
        .patch('/api/v1/support/tickets/tkt_other_agent')
        .set('Authorization', 'Bearer tok-support-123')
        .send({ status: 'resolved', assignedAgentUid: 'support_1' });
      expect(hijack.status).toBe(403);

      await store.set('supportTickets', 'tkt_closed_1', {
        id: 'tkt_closed_1',
        ownerId: 'trav_a',
        assignedAgentUid: 'support_1',
        subject: 'Already closed',
        category: 'technical',
        priority: 'low',
        status: 'closed',
        messages: [],
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });
      const reopenTicket = await request(app)
        .patch('/api/v1/support/tickets/tkt_closed_1')
        .set('Authorization', 'Bearer tok-admin-mfa-123')
        .send({ status: 'open' });
      expect(reopenTicket.status).toBe(409);
    });
  });

  describe('5. Rate Limiting, CORS, OpenAPI, Fail-Closed Store & Safe Logging', () => {
    it('enforces rate limits on booking and AI concierge endpoints with 429', async () => {
      const { app } = await createTestApp({
        rateLimitOverrides: { bookingsMax: 2, conciergeMax: 1, generalMax: 50, windowMs: 60_000 },
      });
      const h = { Authorization: 'Bearer tok-traveller-a-123' };

      await request(app).post('/api/v1/bookings').set(h).send({});
      await request(app).post('/api/v1/bookings').set(h).send({});
      const b3 = await request(app).post('/api/v1/bookings').set(h).send({});
      expect(b3.status).toBe(429);
      expect(b3.body.error.code).toBe('RATE_LIMITED');

      const c1 = await request(app)
        .post('/api/v1/concierge/chat')
        .set(h)
        .send({ prompt: 'Suggest quiet palaces in Rajasthan for November.' });
      expect(c1.status).toBe(200);

      const c2 = await request(app)
        .post('/api/v1/concierge/chat')
        .set(h)
        .send({ prompt: 'Another request right after limit.' });
      expect(c2.status).toBe(429);
      expect(c2.body.error.code).toBe('RATE_LIMITED');
    });

    it('enforces strict CORS allowlist and exposes OpenAPI 3.1 covering all 15 modules', async () => {
      const { app } = await createTestApp();

      const allowed = await request(app)
        .get('/api/v1/health/live')
        .set('Origin', 'https://app.indiavisit.example');
      expect(allowed.headers['access-control-allow-origin']).toBe('https://app.indiavisit.example');

      const blocked = await request(app)
        .get('/api/v1/health/live')
        .set('Origin', 'https://evil-attacker.example');
      expect(blocked.headers['access-control-allow-origin']).toBeUndefined();

      const spec = await request(app).get('/api/v1/openapi.json');
      expect(spec.status).toBe(200);
      expect(spec.body.openapi).toBe('3.1.0');
      expect(spec.body.tags.length).toBeGreaterThanOrEqual(15);
    });

    it('fails closed with 503 when database is unconfigured', async () => {
      const { app } = await createTestApp({ useUnconfiguredStore: true });
      const res = await request(app).get('/api/v1/destinations');
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(JSON.stringify(res.body)).not.toContain('at ');
    });

    it('rejects wildcard ALLOWED_ORIGINS=* in production env validation', () => {
      expect(() =>
        loadEnv({
          NODE_ENV: 'production',
          ALLOWED_ORIGINS: '*',
        })
      ).toThrow(/ALLOWED_ORIGINS/);
    });

    it('redacts sensitive tokens, API keys, and PII in structured logs', () => {
      const spy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      try {
        const logger = createLogger('info', false);
        logger.info('security_check', {
          authorization: 'Bearer super-secret-jwt-token',
          email: 'traveller@example.com',
          apiKey: 'AIzaSecretKey123',
          GEMINI_API_KEY: 'gm-secret',
          safeField: 'visible',
        });
        expect(spy).toHaveBeenCalledOnce();
        const raw = String(spy.mock.calls[0]?.[0] ?? '');
        expect(raw).not.toContain('super-secret-jwt-token');
        expect(raw).not.toContain('traveller@example.com');
        expect(raw).not.toContain('AIzaSecretKey123');
        expect(raw).not.toContain('gm-secret');
        expect(raw).toContain('"safeField":"visible"');
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('Phase 2 Storage & Account Deactivation Controls', () => {
    it('fails closed with 503 on POST /api/v1/auth/deactivate when trusted Admin Auth is unconfigured', async () => {
      const { app, store } = await createTestApp();
      const res = await request(app)
        .post('/api/v1/auth/deactivate')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({ reason: 'Trip finished' });

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('SERVICE_UNAVAILABLE');
      // Must NOT half-deactivate the Firestore user record when Auth disablement is unavailable
      const user = await store.get('users', 'trav_a');
      expect(user?.status).toBe('active');
    });

    it('disables Auth, sets claims, revokes tokens, updates user status, and blocks subsequent API calls', async () => {
      const disableAndRevokeUser = vi.fn().mockResolvedValue({
        authDisabled: true,
        tokensRevoked: true,
        customClaimsUpdated: true,
      });
      const { app, store } = await createTestApp({
        accountLifecycle: { kind: 'firebase_admin', disableAndRevokeUser },
      });

      // Unverified email cannot deactivate
      const unvRes = await request(app)
        .post('/api/v1/auth/deactivate')
        .set('Authorization', 'Bearer tok-unverified-123')
        .send({});
      expect(unvRes.status).toBe(403);
      expect(disableAndRevokeUser).not.toHaveBeenCalled();

      // Verified active user deactivates cleanly
      const okRes = await request(app)
        .post('/api/v1/auth/deactivate')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({ reason: 'No longer travelling' });
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.status).toBe('deactivated');
      expect(okRes.body.data.authDisabled).toBe(true);
      expect(okRes.body.data.tokensRevoked).toBe(true);
      expect(okRes.body.data.customClaimsUpdated).toBe(true);
      expect(disableAndRevokeUser).toHaveBeenCalledWith('trav_a');

      const updatedUser = await store.get('users', 'trav_a');
      expect(updatedUser?.status).toBe('deactivated');

      // Subsequent API calls with the deactivated user's token are denied with 403 ACCOUNT_DEACTIVATED
      const blockedRes = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer tok-traveller-a-123');
      expect(blockedRes.status).toBe(403);
      expect(blockedRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');
    });

    it('rejects tokens carrying deactivated or disabled custom claims even when store is unconfigured', async () => {
      const app = createApiApp({
        env: makeTestEnv(),
        logger: createLogger('error', true),
        store: new UnconfiguredDataStore(),
        tokenVerifier: makeVerifier({
          'tok-deact-claim-123': {
            uid: 'trav_d',
            email: 'd@example.com',
            emailVerified: true,
            mfaVerified: false,
            accountStatus: 'deactivated',
          },
          'tok-disabled-claim-123': {
            uid: 'trav_e',
            email: 'e@example.com',
            emailVerified: true,
            mfaVerified: false,
            disabled: true,
          },
        }),
        aiAdapter: makeMockAi(),
      });

      const r1 = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer tok-deact-claim-123');
      expect(r1.status).toBe(403);
      expect(r1.body.error.code).toBe('ACCOUNT_DEACTIVATED');

      const r2 = await request(app)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer tok-disabled-claim-123');
      expect(r2.status).toBe(403);
      expect(r2.body.error.code).toBe('ACCOUNT_DEACTIVATED');
    });

    it('rejects extension and MIME-type mismatches in POST /api/v1/admin/uploads/validate', async () => {
      const { app } = await createTestApp();
      const res = await request(app)
        .post('/api/v1/admin/uploads/validate')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({
          purpose: 'document',
          fileName: 'fake.pdf',
          mimeType: 'image/jpeg',
          sizeBytes: 1024,
        });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('7. Traveller Portal Profile, Saved Items & Itinerary Isolation', () => {
    it('validates passportCountryCode, travel dates, and preferences, and audits updates without PII', async () => {
      const { app, store } = await createTestApp();
      const h = { Authorization: 'Bearer tok-traveller-a-123' };

      const badDate = await request(app)
        .put('/api/v1/traveller-profiles/me')
        .set(h)
        .send({
          nationalityCode: 'US',
          passportCountryCode: 'GB',
          plannedTravelStart: '2026-11-10',
          plannedTravelEnd: '2026-11-05',
          defaultTravellerCount: 2,
          consentAccepted: true,
        });
      expect(badDate.status).toBe(400);

      const badPassport = await request(app)
        .put('/api/v1/traveller-profiles/me')
        .set(h)
        .send({
          nationalityCode: 'US',
          passportCountryCode: 'A1234567',
          consentAccepted: true,
        });
      expect(badPassport.status).toBe(400);

      const saved = await request(app)
        .put('/api/v1/traveller-profiles/me')
        .set(h)
        .send({
          nationalityCode: 'US',
          passportCountryCode: 'GB',
          plannedTravelStart: '2026-11-05',
          plannedTravelEnd: '2026-11-18',
          defaultTravellerCount: 3,
          travelPreferences: {
            pace: 'relaxed',
            budgetTier: 'luxury',
            interests: ['Royal Heritage', 'Living Crafts'],
            preferredMonths: ['Nov', 'Dec'],
          },
          consentAccepted: true,
        });
      expect(saved.status).toBe(201);
      expect(saved.body.data.passportCountryCode).toBe('GB');
      expect(saved.body.data.defaultTravellerCount).toBe(3);

      const savedDest = await request(app)
        .patch('/api/v1/traveller-profiles/me/saved')
        .set(h)
        .send({ kind: 'destination', itemId: 'jaipur-rajasthan', action: 'add' });
      expect(savedDest.status).toBe(200);
      expect(savedDest.body.data.savedDestinationIds).toContain('jaipur-rajasthan');

      const removedDest = await request(app)
        .patch('/api/v1/traveller-profiles/me/saved')
        .set(h)
        .send({ kind: 'destination', itemId: 'jaipur-rajasthan', action: 'remove' });
      expect(removedDest.status).toBe(200);
      expect(removedDest.body.data.savedDestinationIds).not.toContain('jaipur-rajasthan');

      const logs = await store.list('auditLogs', 50);
      expect(logs.some((l) => l.action === 'traveller_profile.saved_updated')).toBe(true);
    });

    it('isolates GET /api/v1/itineraries strictly to the authenticated owner', async () => {
      const { app } = await createTestApp();
      const created = await request(app)
        .post('/api/v1/itineraries')
        .set('Authorization', 'Bearer tok-traveller-a-123')
        .send({
          tripId: 'trp_a1',
          title: 'Private Jaipur Plan',
          days: [
            {
              dayNumber: 1,
              title: 'Arrival',
              items: [{ id: 'it_1', title: 'Check in', type: 'stay' }],
            },
          ],
        });
      expect(created.status).toBe(201);

      const ownerList = await request(app)
        .get('/api/v1/itineraries?tripId=trp_a1')
        .set('Authorization', 'Bearer tok-traveller-a-123');
      expect(ownerList.status).toBe(200);
      expect(ownerList.body.data).toHaveLength(1);

      const otherUserList = await request(app)
        .get('/api/v1/itineraries')
        .set('Authorization', 'Bearer tok-traveller-b-123');
      expect(otherUserList.status).toBe(200);
      expect(otherUserList.body.data).toHaveLength(0);
    });
  });
});
