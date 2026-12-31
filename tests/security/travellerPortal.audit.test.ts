import { describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApiApp } from '../../server/app';
import { loadEnv } from '../../server/config/env';
import { createLogger } from '../../server/config/logger';
import { AuditService } from '../../server/modules/audit/service';
import type { TokenVerifier, VerifiedTokenResult } from '../../server/config/firebase';
import type { ConciergeAiAdapter } from '../../server/config/gemini';
import { InMemoryTestDataStore } from '../../server/repositories/store';
import type {
  DestinationRecord,
  ExperienceRecord,
  ProviderRecord,
  TripRecord,
  UserRecord,
} from '../../shared/types/api';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-trav-a': {
    uid: 'trav_a',
    email: 'a@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-trav-b': {
    uid: 'trav_b',
    email: 'b@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-unverified-001': {
    uid: 'trav_unv',
    email: 'u@example.com',
    emailVerified: false,
    mfaVerified: false,
  },
  'tok-partner': {
    uid: 'partner_a',
    email: 'p@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-editor': {
    uid: 'editor_1',
    email: 'e@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-support': {
    uid: 'support_1',
    email: 's@example.com',
    emailVerified: true,
    mfaVerified: false,
  },
  'tok-admin-mfa': {
    uid: 'admin_1',
    email: 'adm@example.com',
    emailVerified: true,
    mfaVerified: true,
  },
};

function makeVerifier(): TokenVerifier {
  return {
    async verifyIdToken(token: string) {
      const hit = TOKENS[token];
      if (!hit) throw new Error('Invalid token');
      return hit;
    },
    async verifyAppCheckToken() {
      return;
    },
  };
}

function makeMockAi(): ConciergeAiAdapter {
  return {
    async generateResponse() {
      return { text: 'ok', model: 'gemini-helium' };
    },
  };
}

async function createAuditTestApp() {
  const store = new InMemoryTestDataStore();
  const now = '2026-01-01T00:00:00.000Z';

  const users: UserRecord[] = [
    { uid: 'trav_a', displayName: 'Traveller A', email: 'a@example.com', emailVerified: true, role: 'traveller', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'trav_b', displayName: 'Traveller B', email: 'b@example.com', emailVerified: true, role: 'traveller', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'trav_unv', displayName: 'Unverified', email: 'u@example.com', emailVerified: false, role: 'traveller', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'partner_a', displayName: 'Partner A', email: 'p@example.com', emailVerified: true, role: 'partner_owner', organisationId: 'prv_org_a', status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'editor_1', displayName: 'Editor', email: 'e@example.com', emailVerified: true, role: 'content_editor', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'support_1', displayName: 'Support', email: 's@example.com', emailVerified: true, role: 'support_agent', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
    { uid: 'admin_1', displayName: 'Admin', email: 'adm@example.com', emailVerified: true, role: 'admin', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: now, updatedAt: now },
  ];
  for (const u of users) await store.set('users', u.uid, u);

  const provider: ProviderRecord = {
    id: 'prv_org_a',
    name: 'Mewar Walks',
    ownerUid: 'partner_a',
    region: 'Rajasthan',
    category: 'guide',
    description: 'Guided heritage walk provider.',
    contactEmail: 'ops@example.com',
    verificationStatus: 'approved',
    createdAt: now,
    updatedAt: now,
  };
  await store.set('providers', provider.id, provider);

  const destination: DestinationRecord = {
    id: 'dst_jaipur',
    slug: 'jaipur',
    name: 'Jaipur',
    state: 'Rajasthan',
    category: 'heritage',
    seasonWindow: 'Oct-Mar',
    suggestedDays: '3 days',
    summary: 'Pink City forts and crafts.',
    status: 'published',
    createdBy: 'editor_1',
    createdAt: now,
    updatedAt: now,
  };
  await store.set('destinations', destination.id, destination);

  const experience: ExperienceRecord = {
    id: 'exp_1',
    providerId: 'prv_org_a',
    destinationId: 'dst_jaipur',
    title: 'Dawn Stepwell Walk',
    category: 'heritage',
    durationMinutes: 120,
    priceHintUsd: 90,
    description: 'Quiet morning architectural walk.',
    status: 'published',
    createdBy: 'partner_a',
    createdAt: now,
    updatedAt: now,
  };
  await store.set('experiences', experience.id, experience);

  const activeTrip: TripRecord = {
    id: 'trp_active',
    ownerId: 'trav_a',
    title: 'Active Trip',
    startDate: '2026-11-01',
    endDate: '2026-11-06',
    travellerCount: 2,
    pace: 'balanced',
    budgetTier: 'boutique',
    status: 'planning',
    createdAt: now,
    updatedAt: now,
  };
  const completedTrip: TripRecord = {
    ...activeTrip,
    id: 'trp_completed',
    title: 'Completed Trip',
    status: 'completed',
  };
  const cancelledTrip: TripRecord = {
    ...activeTrip,
    id: 'trp_cancelled',
    title: 'Cancelled Trip',
    status: 'cancelled',
  };
  await store.set('trips', activeTrip.id, activeTrip);
  await store.set('trips', completedTrip.id, completedTrip);
  await store.set('trips', cancelledTrip.id, cancelledTrip);

  const app = createApiApp({
    env: loadEnv({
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
    logger: createLogger('error', true),
    store,
    tokenVerifier: makeVerifier(),
    aiAdapter: makeMockAi(),
  });

  return { app, store };
}

describe('Traveller Portal Adversarial QA & Security Regression Suite', () => {
  it('rejects impossible calendar dates across profile, trip, and booking endpoints', async () => {
    const { app } = await createAuditTestApp();
    const h = { Authorization: 'Bearer tok-trav-a' };

    const badProfileDate = await request(app)
      .put('/api/v1/traveller-profiles/me')
      .set(h)
      .send({
        nationalityCode: 'US',
        plannedTravelStart: '2026-02-31',
        plannedTravelEnd: '2026-03-05',
        consentAccepted: true,
      });
    expect(badProfileDate.status).toBe(400);

    const badTripDate = await request(app)
      .post('/api/v1/trips')
      .set(h)
      .send({
        title: 'Impossible Leap Date',
        startDate: '2027-02-29',
        endDate: '2027-03-02',
        travellerCount: 2,
      });
    expect(badTripDate.status).toBe(400);

    const badBookingDate = await request(app)
      .post('/api/v1/bookings')
      .set({ ...h, 'Idempotency-Key': 'idem-bad-date-0001' })
      .send({
        tripId: 'trp_active',
        experienceId: 'exp_1',
        preferredDate: '2026-13-01',
        guestCount: 2,
      });
    expect(badBookingDate.status).toBe(400);
  });

  it('rejects duplicate itinerary dayNumber and duplicate item.id entries', async () => {
    const { app } = await createAuditTestApp();
    const h = { Authorization: 'Bearer tok-trav-a' };

    const dupDay = await request(app)
      .post('/api/v1/itineraries')
      .set(h)
      .send({
        tripId: 'trp_active',
        title: 'Duplicate Day Plan',
        days: [
          { dayNumber: 1, title: 'Day A', items: [{ id: 'it_1', title: 'Walk', type: 'experience' }] },
          { dayNumber: 1, title: 'Day B', items: [{ id: 'it_2', title: 'Dinner', type: 'dining' }] },
        ],
      });
    expect(dupDay.status).toBe(400);

    const dupItem = await request(app)
      .post('/api/v1/itineraries')
      .set(h)
      .send({
        tripId: 'trp_active',
        title: 'Duplicate Item Plan',
        days: [
          { dayNumber: 1, title: 'Day 1', items: [{ id: 'it_dup', title: 'Walk', type: 'experience' }] },
          { dayNumber: 2, title: 'Day 2', items: [{ id: 'it_dup', title: 'Stay', type: 'stay' }] },
        ],
      });
    expect(dupItem.status).toBe(400);
  });

  it('blocks creating itineraries or bookings on completed or cancelled parent trips', async () => {
    const { app } = await createAuditTestApp();
    const h = { Authorization: 'Bearer tok-trav-a' };

    const itinOnCompleted = await request(app)
      .post('/api/v1/itineraries')
      .set(h)
      .send({
        tripId: 'trp_completed',
        title: 'Late Itinerary',
        days: [{ dayNumber: 1, title: 'Arrival', items: [] }],
      });
    expect(itinOnCompleted.status).toBe(409);
    expect(itinOnCompleted.body.error.code).toBe('TERMINAL_STATE_LOCKED');

    const bookingOnCancelled = await request(app)
      .post('/api/v1/bookings')
      .set({ ...h, 'Idempotency-Key': 'idem-cancelled-trip-01' })
      .send({
        tripId: 'trp_cancelled',
        experienceId: 'exp_1',
        preferredDate: '2026-11-02',
        guestCount: 2,
      });
    expect(bookingOnCancelled.status).toBe(409);
    expect(bookingOnCancelled.body.error.code).toBe('TERMINAL_STATE_LOCKED');
  });

  it('enforces idempotency payload mismatch detection and allows reuse after expiry', async () => {
    const { app, store } = await createAuditTestApp();
    const h = {
      Authorization: 'Bearer tok-trav-a',
      'Idempotency-Key': 'idem-payload-check-01',
    };

    const first = await request(app).post('/api/v1/bookings').set(h).send({
      tripId: 'trp_active',
      experienceId: 'exp_1',
      preferredDate: '2026-11-02',
      guestCount: 2,
    });
    expect(first.status).toBe(201);

    const mismatched = await request(app).post('/api/v1/bookings').set(h).send({
      tripId: 'trp_active',
      experienceId: 'exp_1',
      preferredDate: '2026-11-03',
      guestCount: 4,
    });
    expect(mismatched.status).toBe(409);
    expect(mismatched.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Expire stored entry and verify fresh request succeeds
    const entries = await store.list('idempotencyKeys', 10);
    expect(entries).toHaveLength(1);
    await store.set('idempotencyKeys', entries[0].key, {
      ...entries[0],
      expiresAt: '2020-01-01T00:00:00.000Z',
    });

    const afterExpiry = await request(app).post('/api/v1/bookings').set(h).send({
      tripId: 'trp_active',
      experienceId: 'exp_1',
      preferredDate: '2026-11-04',
      guestCount: 2,
    });
    expect(afterExpiry.status).toBe(201);
    expect(afterExpiry.headers['idempotency-replayed']).toBeUndefined();
  });

  it('blocks unverified PATCH /api/v1/users/me to match Firestore rules', async () => {
    const { app } = await createAuditTestApp();
    const res = await request(app)
      .patch('/api/v1/users/me')
      .set('Authorization', 'Bearer tok-unverified-001')
      .send({ displayName: 'Still Unverified' });
    expect(res.status).toBe(403);
  });

  it('blocks replies on closed tickets for all roles, blocks resolved replies for non-staff owners, and rejects message overflow without dropping message 0', async () => {
    const { app, store } = await createAuditTestApp();
    const now = '2026-01-01T00:00:00.000Z';

    await store.set('supportTickets', 'tkt_closed', {
      id: 'tkt_closed',
      ownerId: 'trav_a',
      assignedAgentUid: 'support_1',
      subject: 'Closed issue',
      category: 'account',
      priority: 'low',
      status: 'closed',
      messages: [{ id: 'm0', senderUid: 'trav_a', senderRole: 'traveller', body: 'Initial', createdAt: now }],
      createdAt: now,
      updatedAt: now,
    });

    expect(
      (
        await request(app)
          .post('/api/v1/support/tickets/tkt_closed/messages')
          .set('Authorization', 'Bearer tok-admin-mfa')
          .send({ body: 'Trying to reply on closed ticket' })
      ).status
    ).toBe(409);

    await store.set('supportTickets', 'tkt_partner_resolved', {
      id: 'tkt_partner_resolved',
      ownerId: 'partner_a',
      assignedAgentUid: 'support_1',
      subject: 'Resolved partner ticket',
      category: 'account',
      priority: 'normal',
      status: 'resolved',
      messages: [{ id: 'm0', senderUid: 'partner_a', senderRole: 'partner_owner', body: 'Initial', createdAt: now }],
      createdAt: now,
      updatedAt: now,
    });

    expect(
      (
        await request(app)
          .post('/api/v1/support/tickets/tkt_partner_resolved/messages')
          .set('Authorization', 'Bearer tok-partner')
          .send({ body: 'Non-staff owner replying after resolve' })
      ).status
    ).toBe(409);

    const fiftyMessages = Array.from({ length: 50 }, (_, idx) => ({
      id: `m_${idx}`,
      senderUid: 'trav_a',
      senderRole: 'traveller' as const,
      body: `Message ${idx}`,
      createdAt: now,
    }));
    await store.set('supportTickets', 'tkt_full', {
      id: 'tkt_full',
      ownerId: 'trav_a',
      assignedAgentUid: null,
      subject: 'Full thread',
      category: 'planning',
      priority: 'normal',
      status: 'open',
      messages: fiftyMessages,
      createdAt: now,
      updatedAt: now,
    });

    const overflow = await request(app)
      .post('/api/v1/support/tickets/tkt_full/messages')
      .set('Authorization', 'Bearer tok-trav-a')
      .send({ body: 'Message 51 should be rejected' });
    expect(overflow.status).toBe(409);
    expect(overflow.body.error.code).toBe('TICKET_MESSAGE_LIMIT_REACHED');

    const stored = await store.get('supportTickets', 'tkt_full');
    expect(stored?.messages).toHaveLength(50);
    expect(stored?.messages[0]?.id).toBe('m_0');
  });

  it('aligns POST /api/v1/admin/uploads/validate sanitizedPath with storage.rules and restricts public media', async () => {
    const { app } = await createAuditTestApp();

    const docRes = await request(app)
      .post('/api/v1/admin/uploads/validate')
      .set('Authorization', 'Bearer tok-trav-a')
      .send({
        purpose: 'document',
        fileName: 'itinerary_plan.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 2048,
      });
    expect(docRes.status).toBe(200);
    expect(docRes.body.data.sanitizedPath).toBe('users/trav_a/documents/itinerary_plan.pdf');

    const mediaDenied = await request(app)
      .post('/api/v1/admin/uploads/validate')
      .set('Authorization', 'Bearer tok-trav-a')
      .send({
        purpose: 'media',
        fileName: 'palace.webp',
        mimeType: 'image/webp',
        sizeBytes: 4096,
      });
    expect(mediaDenied.status).toBe(403);

    const mediaEditor = await request(app)
      .post('/api/v1/admin/uploads/validate')
      .set('Authorization', 'Bearer tok-editor')
      .send({
        purpose: 'media',
        fileName: 'palace.webp',
        mimeType: 'image/webp',
        sizeBytes: 4096,
      });
    expect(mediaEditor.status).toBe(200);
    expect(mediaEditor.body.data.sanitizedPath).toBe('public/destinations/palace.webp');
  });

  it('redacts sensitive traveller profile fields from structured logs and audit metadata', async () => {
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      const logger = createLogger('info', false);
      logger.info('profile_update', {
        dietaryNotes: 'Severe peanut allergy',
        accessibilityNotes: 'Wheelchair step-free room',
        passportCountryCode: 'GB',
        nationalityCode: 'US',
        contactEmail: 'ops@example.com',
        deactivationReason: 'Personal leave',
        safeCount: 2,
      });
      const raw = String(spy.mock.calls[0]?.[0] ?? '');
      expect(raw).not.toContain('Severe peanut allergy');
      expect(raw).not.toContain('Wheelchair step-free room');
      expect(raw).not.toContain('ops@example.com');
      expect(raw).not.toContain('Personal leave');
      expect(raw).not.toContain('"GB"');
      expect(raw).not.toContain('"US"');
      expect(raw).toContain('"safeCount":2');
    } finally {
      spy.mockRestore();
    }

    const store = new InMemoryTestDataStore();
    const audit = new AuditService(store);
    const entry = await audit.record({
      actorUid: 'trav_a',
      actorRole: 'traveller',
      action: 'traveller_profile.updated',
      resourceType: 'travellerProfile',
      resourceId: 'trav_a',
      outcome: 'success',
      requestId: 'req_test',
      metadata: {
        dietaryNotes: 'Vegetarian',
        accessibilityNotes: 'Ground floor',
        emergencyContactName: 'Should strip',
        nationalityCode: 'US',
        deactivationReason: 'Secret reason',
        fieldCount: 3,
      },
    });
    expect(entry?.metadata).toEqual({ fieldCount: 3 });
  });
});
