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
import { encodeCursor } from '../../server/utils/sanitize';
import type {
  AuditLogRecord,
  BookingRequestRecord,
  DestinationRecord,
  ExperienceRecord,
  ItineraryRecord,
  NotificationRecord,
  OrganisationMemberRecord,
  ProviderRecord,
  SupportTicketRecord,
  TripRecord,
  UserRecord,
} from '../../shared/types/api';

const TOKENS: Record<string, VerifiedTokenResult> = {
  'tok-trav-a': { uid: 'trav_a', email: 'a@example.com', emailVerified: true, mfaVerified: false },
  'tok-trav-b': { uid: 'trav_b', email: 'b@example.com', emailVerified: true, mfaVerified: false },
  'tok-partner-a': { uid: 'partner_a', email: 'pa@example.com', emailVerified: true, mfaVerified: false },
  'tok-partner-no-org': { uid: 'partner_orphan', email: 'po@example.com', emailVerified: true, mfaVerified: false },
  'tok-editor': { uid: 'editor_1', email: 'ed@example.com', emailVerified: true, mfaVerified: false },
  'tok-support': { uid: 'support_1', email: 'sup@example.com', emailVerified: true, mfaVerified: false },
  'tok-admin-mfa': { uid: 'admin_1', email: 'adm@example.com', emailVerified: true, mfaVerified: true },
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

function makeBaseEnv() {
  return loadEnv({
    NODE_ENV: 'test',
    FIREBASE_PROJECT_ID: 'india-visit-test',
    ALLOWED_ORIGINS: 'http://localhost:3000',
    APP_CHECK_ENFORCED: 'false',
    REQUIRE_PRIVILEGED_MFA: 'true',
  });
}

async function createScalabilityApp() {
  const store = new InMemoryTestDataStore();
  const baseTs = '2026-01-01T00:00:00.000Z';

  const users: UserRecord[] = [
    { uid: 'trav_a', displayName: 'Traveller A', email: 'a@example.com', emailVerified: true, role: 'traveller', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: baseTs, updatedAt: baseTs },
    { uid: 'trav_b', displayName: 'Traveller B', email: 'b@example.com', emailVerified: true, role: 'traveller', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: baseTs, updatedAt: baseTs },
    { uid: 'partner_a', displayName: 'Partner A', email: 'pa@example.com', emailVerified: true, role: 'partner_owner', organisationId: 'prv_org_a', status: 'active', preferredLanguage: 'en-US', createdAt: baseTs, updatedAt: baseTs },
    { uid: 'partner_orphan', displayName: 'Orphan Partner', email: 'po@example.com', emailVerified: true, role: 'partner_owner', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: baseTs, updatedAt: baseTs },
    { uid: 'editor_1', displayName: 'Editor', email: 'ed@example.com', emailVerified: true, role: 'content_editor', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: baseTs, updatedAt: baseTs },
    { uid: 'support_1', displayName: 'Support', email: 'sup@example.com', emailVerified: true, role: 'support_agent', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: baseTs, updatedAt: baseTs },
    { uid: 'admin_1', displayName: 'Admin', email: 'adm@example.com', emailVerified: true, role: 'admin', organisationId: null, status: 'active', preferredLanguage: 'en-US', createdAt: baseTs, updatedAt: baseTs },
  ];
  for (const u of users) await store.set('users', u.uid, u);

  const app = createApiApp({
    env: makeBaseEnv(),
    logger: createLogger('error', true),
    store,
    tokenVerifier: makeVerifier(),
    aiAdapter: makeMockAi(),
    rateLimitOverrides: { generalMax: 5000, bookingsMax: 500, conciergeMax: 500, adminMax: 500 },
  });

  return { app, store };
}

const authHeader = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('Backend Scalability, Indexed Queries & Keyset Pagination Audit Suite', () => {
  it('eliminates store.list() completely from server/ source files', () => {
    const serverDir = path.resolve(process.cwd(), 'server');
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith('.ts')) {
          const content = fs.readFileSync(full, 'utf8');
          if (/store\.list\(|paginateArray\(/.test(content)) {
            hits.push(path.relative(process.cwd(), full));
          }
        }
      }
    };
    walk(serverDir);
    expect(hits).toEqual([]);
  });

  it('returns exact counts beyond 200 documents on GET /admin/overview with zero document reads', async () => {
    const { app, store } = await createScalabilityApp();
    const ts = '2026-02-01T00:00:00.000Z';

    // Seed 235 additional users (total 242), 215 trips, 210 requested bookings, 205 open tickets, 12 pending providers
    for (let i = 0; i < 235; i += 1) {
      await store.set('users', `usr_bulk_${i}`, {
        uid: `usr_bulk_${i}`,
        displayName: `User ${i}`,
        email: `u${i}@example.com`,
        emailVerified: true,
        role: 'traveller',
        organisationId: null,
        status: 'active',
        preferredLanguage: 'en-US',
        createdAt: ts,
        updatedAt: ts,
      });
    }
    for (let i = 0; i < 215; i += 1) {
      await store.set('trips', `trp_bulk_${i}`, {
        id: `trp_bulk_${i}`,
        ownerId: 'trav_b',
        title: `Trip ${i}`,
        startDate: '2026-10-01',
        endDate: '2026-10-05',
        travellerCount: 2,
        status: 'draft',
        pace: 'balanced',
        budgetTier: 'boutique',
        createdAt: ts,
        updatedAt: ts,
      });
    }
    for (let i = 0; i < 210; i += 1) {
      const b: BookingRequestRecord = {
        id: `bkg_bulk_${i}`,
        travellerId: 'trav_b',
        tripId: 'trp_bulk_0',
        experienceId: 'exp_1',
        providerId: 'prv_org_a',
        preferredDate: '2026-10-02',
        guestCount: 2,
        status: 'requested',
        idempotencyKey: `idem_key_${i}`,
        createdAt: ts,
        updatedAt: ts,
      };
      await store.set('bookings', b.id, b);
    }
    for (let i = 0; i < 205; i += 1) {
      const t: SupportTicketRecord = {
        id: `tkt_bulk_${i}`,
        ownerId: 'trav_b',
        assignedAgentUid: null,
        subject: `Ticket ${i}`,
        category: 'planning',
        priority: 'normal',
        status: 'open',
        messages: [],
        createdAt: ts,
        updatedAt: ts,
      };
      await store.set('supportTickets', t.id, t);
    }
    for (let i = 0; i < 12; i += 1) {
      const p: ProviderRecord = {
        id: `prv_p_${i}`,
        name: `Pending Provider ${i}`,
        ownerUid: 'partner_a',
        region: 'Rajasthan',
        category: 'heritage' as never,
        description: 'Pending approval provider record.',
        contactEmail: `p${i}@example.com`,
        verificationStatus: 'pending',
        createdAt: ts,
        updatedAt: ts,
      };
      await store.set('providers', p.id, p);
    }

    store.resetReadMetrics();
    const res = await request(app)
      .get('/api/v1/admin/overview')
      .set(authHeader('tok-admin-mfa'));

    expect(res.status).toBe(200);
    expect(res.body.data.counts).toEqual({
      users: 242,
      trips: 215,
      pendingBookings: 210,
      openTickets: 205,
      pendingProviders: 12,
    });
    expect(store.readMetrics.listCalls).toBe(0);
    expect(store.readMetrics.countCalls).toBe(5);
    expect(store.readMetrics.docsReturned).toBe(0);
  });

  it('finds and paginates owner records beyond document #200 with zero duplicates or gaps', async () => {
    const { app, store } = await createScalabilityApp();

    // Insert 240 trips for trav_b first, then 7 scattered trips for trav_a
    for (let i = 0; i < 240; i += 1) {
      const iso = new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString();
      await store.set('trips', `trp_b_${String(i).padStart(3, '0')}`, {
        id: `trp_b_${String(i).padStart(3, '0')}`,
        ownerId: 'trav_b',
        title: `B Trip ${i}`,
        startDate: '2026-10-01',
        endDate: '2026-10-04',
        travellerCount: 2,
        status: 'draft',
        pace: 'balanced',
        budgetTier: 'boutique',
        createdAt: iso,
        updatedAt: iso,
      } satisfies TripRecord);
    }

    const expectedA: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const id = `trp_a_${String(i).padStart(2, '0')}`;
      expectedA.push(id);
      const iso = new Date(Date.UTC(2026, 0, 1, 5, i)).toISOString();
      await store.set('trips', id, {
        id,
        ownerId: 'trav_a',
        title: `A Trip ${i}`,
        startDate: '2026-11-01',
        endDate: '2026-11-05',
        travellerCount: 2,
        status: 'draft',
        pace: 'relaxed',
        budgetTier: 'luxury',
        createdAt: iso,
        updatedAt: iso,
      } satisfies TripRecord);
    }

    store.resetReadMetrics();
    const collected: string[] = [];
    let cursor: string | undefined;
    let pages = 0;

    do {
      const qs = new URLSearchParams({ limit: '3', sortOrder: 'desc' });
      if (cursor) qs.set('cursor', cursor);
      const res = await request(app)
        .get(`/api/v1/trips?${qs.toString()}`)
        .set(authHeader('tok-trav-a'));

      expect(res.status).toBe(200);
      expect(res.body.data.every((t: TripRecord) => t.ownerId === 'trav_a')).toBe(true);
      collected.push(...res.body.data.map((t: TripRecord) => t.id));
      cursor = res.body.meta.nextCursor ?? undefined;
      pages += 1;
    } while (cursor && pages < 10);

    expect(pages).toBe(3);
    expect(collected).toEqual([...expectedA].reverse());
    expect(new Set(collected).size).toBe(7);
    expect(store.readMetrics.listCalls).toBe(0);
    expect(store.readMetrics.docsReturned).toBe(7);
  });

  it('breaks ties deterministically when many records share identical timestamps', async () => {
    const { app, store } = await createScalabilityApp();
    const sameTs = '2026-06-01T12:00:00.000Z';

    for (let i = 0; i < 25; i += 1) {
      const id = `ntf_${String(i).padStart(2, '0')}`;
      await store.set('notifications', id, {
        id,
        recipientUid: 'trav_a',
        title: `Notice ${i}`,
        body: 'Deterministic tie-breaker check.',
        category: 'system',
        read: false,
        createdAt: sameTs,
      } satisfies NotificationRecord);
    }
    // Add unrelated notification for trav_b
    await store.set('notifications', 'ntf_other', {
      id: 'ntf_other',
      recipientUid: 'trav_b',
      title: 'Private to B',
      body: 'Must never appear for A or admin.',
      category: 'security',
      read: false,
      createdAt: sameTs,
    });

    const seen: string[] = [];
    let cursor: string | undefined;
    let guard = 0;
    do {
      const qs = new URLSearchParams({ limit: '7', sortOrder: 'desc' });
      if (cursor) qs.set('cursor', cursor);
      const res = await request(app)
        .get(`/api/v1/notifications?${qs.toString()}`)
        .set(authHeader('tok-trav-a'));
      expect(res.status).toBe(200);
      seen.push(...res.body.data.map((n: NotificationRecord) => n.id));
      cursor = res.body.meta.nextCursor ?? undefined;
      guard += 1;
    } while (cursor && guard < 10);

    expect(seen.length).toBe(25);
    expect(new Set(seen).size).toBe(25);
    expect(seen).not.toContain('ntf_other');

    // Even admin must only see own notifications (recipient isolation)
    const adminNotes = await request(app)
      .get('/api/v1/notifications')
      .set(authHeader('tok-admin-mfa'));
    expect(adminNotes.status).toBe(200);
    expect(adminNotes.body.data).toEqual([]);
  });

  it('rejects invalid limits, malformed cursors, legacy offset cursors, and cross-sort cursor replay', async () => {
    const { app, store } = await createScalabilityApp();
    for (let i = 0; i < 5; i += 1) {
      const iso = new Date(Date.UTC(2026, 2, 1 + i)).toISOString();
      await store.set('trips', `trp_lim_${i}`, {
        id: `trp_lim_${i}`,
        ownerId: 'trav_a',
        title: `Limit Trip ${i}`,
        startDate: '2026-10-01',
        endDate: '2026-10-03',
        travellerCount: 2,
        status: 'draft',
        pace: 'balanced',
        budgetTier: 'boutique',
        createdAt: iso,
        updatedAt: iso,
      });
    }

    // Invalid limits
    for (const bad of ['0', '-5', '51', '200', 'abc']) {
      const res = await request(app)
        .get(`/api/v1/trips?limit=${bad}`)
        .set(authHeader('tok-trav-a'));
      expect(res.status).toBe(400);
    }

    // Default limit = 20, max limit = 50
    const defRes = await request(app).get('/api/v1/trips').set(authHeader('tok-trav-a'));
    expect(defRes.status).toBe(200);
    expect(defRes.body.meta.limit).toBe(20);
    expect(defRes.body.meta.hasMore).toBe(false);
    expect(defRes.body.meta.nextCursor).toBeNull();

    const maxRes = await request(app).get('/api/v1/trips?limit=50').set(authHeader('tok-trav-a'));
    expect(maxRes.status).toBe(200);
    expect(maxRes.body.meta.limit).toBe(50);

    // Malformed & legacy offset cursors rejected with 400
    for (const badCursor of ['not-a-cursor!!!', encodeCursor(2), 'eyJ2IjpbXSwiaWQiOiJ4IiwiZiI6ImNyZWF0ZWRBdCIsImQiOiJkZXNjIn0']) {
      const res = await request(app)
        .get(`/api/v1/trips?limit=2&cursor=${encodeURIComponent(badCursor)}`)
        .set(authHeader('tok-trav-a'));
      expect(res.status).toBe(400);
    }

    // Cross-sortOrder cursor replay rejected with 400
    const page1 = await request(app)
      .get('/api/v1/trips?limit=2&sortOrder=desc')
      .set(authHeader('tok-trav-a'));
    expect(page1.status).toBe(200);
    const validCursor = page1.body.meta.nextCursor as string;
    expect(validCursor).toBeTruthy();

    const replayAsc = await request(app)
      .get(`/api/v1/trips?limit=2&sortOrder=asc&cursor=${encodeURIComponent(validCursor)}`)
      .set(authHeader('tok-trav-a'));
    expect(replayAsc.status).toBe(400);
  });

  it('enforces cross-user and cross-tenant isolation across bookings, itineraries, tickets, and partner members', async () => {
    const { app, store } = await createScalabilityApp();
    const ts = '2026-04-01T00:00:00.000Z';

    await store.set('bookings', 'bkg_a', {
      id: 'bkg_a',
      travellerId: 'trav_a',
      tripId: 'trp_a',
      experienceId: 'exp_1',
      providerId: 'prv_org_a',
      preferredDate: '2026-10-10',
      guestCount: 2,
      status: 'requested',
      idempotencyKey: 'idem_a',
      createdAt: ts,
      updatedAt: ts,
    });
    await store.set('bookings', 'bkg_b', {
      id: 'bkg_b',
      travellerId: 'trav_b',
      tripId: 'trp_b',
      experienceId: 'exp_2',
      providerId: 'prv_org_b',
      preferredDate: '2026-10-11',
      guestCount: 2,
      status: 'requested',
      idempotencyKey: 'idem_b',
      createdAt: ts,
      updatedAt: ts,
    });
    await store.set('itineraries', 'iti_b', {
      id: 'iti_b',
      tripId: 'trp_b',
      ownerId: 'trav_b',
      title: 'Private B Itinerary',
      dayCount: 1,
      days: [{ dayNumber: 1, title: 'Day 1', items: [] }],
      createdAt: ts,
      updatedAt: ts,
    } satisfies ItineraryRecord);
    await store.set('supportTickets', 'tkt_b', {
      id: 'tkt_b',
      ownerId: 'trav_b',
      assignedAgentUid: null,
      subject: 'Private B Ticket',
      category: 'account',
      priority: 'normal',
      status: 'open',
      messages: [],
      createdAt: ts,
      updatedAt: ts,
    });
    await store.set('organisationMembers', 'mem_a1', {
      id: 'mem_a1',
      organisationId: 'prv_org_a',
      userId: 'partner_a',
      role: 'partner_owner',
      status: 'active',
      invitedBy: 'admin_1',
      createdAt: ts,
      updatedAt: ts,
    } satisfies OrganisationMemberRecord);
    await store.set('organisationMembers', 'mem_a2_revoked', {
      id: 'mem_a2_revoked',
      organisationId: 'prv_org_a',
      userId: 'trav_a',
      role: 'partner_staff',
      status: 'revoked',
      invitedBy: 'partner_a',
      createdAt: ts,
      updatedAt: ts,
    } satisfies OrganisationMemberRecord);

    store.resetReadMetrics();

    // Traveller A querying B's tripId returns empty []
    const crossTrip = await request(app)
      .get('/api/v1/bookings?tripId=trp_b')
      .set(authHeader('tok-trav-a'));
    expect(crossTrip.status).toBe(200);
    expect(crossTrip.body.data).toEqual([]);

    const crossItin = await request(app)
      .get('/api/v1/itineraries?tripId=trp_b')
      .set(authHeader('tok-trav-a'));
    expect(crossItin.status).toBe(200);
    expect(crossItin.body.data).toEqual([]);

    // Traveller A support tickets exclude B's ticket
    const ticketsA = await request(app)
      .get('/api/v1/support/tickets')
      .set(authHeader('tok-trav-a'));
    expect(ticketsA.status).toBe(200);
    expect(ticketsA.body.data).toEqual([]);

    // Partner A cannot query bookings for org B (explicit 403)
    const crossOrgBooking = await request(app)
      .get('/api/v1/bookings?providerId=prv_org_b')
      .set(authHeader('tok-partner-a'));
    expect(crossOrgBooking.status).toBe(403);

    // Partner without organisationId fails closed (403)
    const orphanPartnerBooking = await request(app)
      .get('/api/v1/bookings')
      .set(authHeader('tok-partner-no-org'));
    expect(orphanPartnerBooking.status).toBe(403);

    // Partner A sees only org A bookings
    const ownOrgBooking = await request(app)
      .get('/api/v1/bookings?limit=10')
      .set(authHeader('tok-partner-a'));
    expect(ownOrgBooking.status).toBe(200);
    expect(ownOrgBooking.body.data.map((b: BookingRequestRecord) => b.id)).toEqual(['bkg_a']);

    // Cross-sortBy cursor replay rejected on bookings
    const bCursorPage = await request(app)
      .get('/api/v1/bookings?limit=1&sortBy=createdAt')
      .set(authHeader('tok-admin-mfa'));
    expect(bCursorPage.status).toBe(200);
    const badSortCursor = await request(app)
      .get(`/api/v1/bookings?limit=1&sortBy=preferredDate&cursor=${encodeURIComponent(bCursorPage.body.meta.nextCursor)}`)
      .set(authHeader('tok-admin-mfa'));
    expect(badSortCursor.status).toBe(400);

    // Partner members paginated and only active members returned
    const members = await request(app)
      .get('/api/v1/partners/organisations/prv_org_a/members?limit=10')
      .set(authHeader('tok-partner-a'));
    expect(members.status).toBe(200);
    expect(members.body.data.map((m: OrganisationMemberRecord) => m.id)).toEqual(['mem_a1']);
    expect(members.body.meta.limit).toBe(10);
    expect(members.body.meta.hasMore).toBe(false);

    expect(store.readMetrics.listCalls).toBe(0);
  });

  it('pins public catalog reads to published/approved, bounds slug lookups to 1 doc, and filters auditLogs cleanly', async () => {
    const { app, store } = await createScalabilityApp();
    const ts = '2026-05-01T00:00:00.000Z';

    const dests: DestinationRecord[] = [
      { id: 'dst_1', slug: 'jaipur', name: 'Jaipur', state: 'Rajasthan', category: 'heritage', seasonWindow: 'Oct–Mar', suggestedDays: '3 days', summary: 'Forts and pink sandstone bazaars.', status: 'published', createdBy: 'editor_1', createdAt: ts, updatedAt: ts },
      { id: 'dst_2', slug: 'secret-draft', name: 'Secret Draft', state: 'Goa', category: 'coastal', seasonWindow: 'Nov–Feb', suggestedDays: '2 days', summary: 'Unpublished draft destination.', status: 'draft', createdBy: 'editor_1', createdAt: ts, updatedAt: ts },
    ];
    for (const d of dests) await store.set('destinations', d.id, d);

    const exps: ExperienceRecord[] = [
      { id: 'exp_pub', providerId: 'prv_1', destinationId: 'dst_1', title: 'Dawn Fort Walk', category: 'heritage', durationMinutes: 120, priceHintUsd: 60, description: 'Guided morning heritage walk.', status: 'published', createdBy: 'partner_a', createdAt: ts, updatedAt: ts },
      { id: 'exp_dft', providerId: 'prv_1', destinationId: 'dst_1', title: 'Draft Walk', category: 'heritage', durationMinutes: 120, priceHintUsd: 60, description: 'Unpublished draft experience.', status: 'draft', createdBy: 'partner_a', createdAt: ts, updatedAt: ts },
    ];
    for (const e of exps) await store.set('experiences', e.id, e);

    await store.set('providers', 'prv_ok', {
      id: 'prv_ok', name: 'Approved Co', ownerUid: 'partner_a', region: 'Rajasthan', category: 'guide',
      description: 'Approved heritage guiding collective.', contactEmail: 'hidden@example.com',
      verificationStatus: 'approved', createdAt: ts, updatedAt: ts,
    });
    await store.set('providers', 'prv_pending', {
      id: 'prv_pending', name: 'Pending Co', ownerUid: 'partner_a', region: 'Kerala', category: 'wellness',
      description: 'Pending verification provider.', contactEmail: 'secret@example.com',
      verificationStatus: 'pending', createdAt: ts, updatedAt: ts,
    });

    for (let i = 0; i < 6; i += 1) {
      await store.set('auditLogs', `aud_${i}`, {
        id: `aud_${i}`,
        actorUid: i % 2 === 0 ? 'admin_1' : 'trav_a',
        actorRole: i % 2 === 0 ? 'admin' : 'traveller',
        action: 'test.event',
        resourceType: i < 3 ? 'user' : 'booking',
        resourceId: `res_${i}`,
        outcome: i % 2 === 0 ? 'success' : 'denied',
        requestId: `req_${i}`,
        createdAt: new Date(Date.UTC(2026, 4, 1, 0, i)).toISOString(),
      } satisfies AuditLogRecord);
    }

    store.resetReadMetrics();

    // Tampered ?status=draft MUST NOT leak unpublished destinations or experiences
    const pubDest = await request(app).get('/api/v1/destinations?status=draft');
    expect(pubDest.status).toBe(200);
    expect(pubDest.body.data.map((d: DestinationRecord) => d.id)).toEqual(['dst_1']);

    const pubExp = await request(app).get('/api/v1/experiences?status=draft');
    expect(pubExp.status).toBe(200);
    expect(pubExp.body.data.map((e: ExperienceRecord) => e.id)).toEqual(['exp_pub']);

    // Slug lookup reads at most 1 doc and hides drafts
    store.resetReadMetrics();
    const slugOk = await request(app).get('/api/v1/destinations/jaipur');
    expect(slugOk.status).toBe(200);
    expect(store.readMetrics.docsReturned).toBe(1);

    const slugDraft = await request(app).get('/api/v1/destinations/secret-draft');
    expect(slugDraft.status).toBe(404);

    // Duplicate slug check returns 409 using limit:1 query
    const dupSlug = await request(app)
      .post('/api/v1/destinations')
      .set(authHeader('tok-editor'))
      .send({
        slug: 'jaipur',
        name: 'Jaipur Duplicate',
        state: 'Rajasthan',
        category: 'heritage',
        seasonWindow: 'Oct–Mar',
        suggestedDays: '3 days',
        summary: 'Duplicate slug test payload.',
        status: 'draft',
      });
    expect(dupSlug.status).toBe(409);

    // Providers public endpoint strips contactEmail and returns only approved
    const providers = await request(app).get('/api/v1/providers');
    expect(providers.status).toBe(200);
    expect(providers.body.data.length).toBe(1);
    expect(providers.body.data[0].id).toBe('prv_ok');
    expect(providers.body.data[0].contactEmail).toBeUndefined();

    // Audit logs scoped query + pagination
    const auditFiltered = await request(app)
      .get('/api/v1/audit/logs?actorUid=admin_1&outcome=success&limit=2')
      .set(authHeader('tok-admin-mfa'));
    expect(auditFiltered.status).toBe(200);
    expect(auditFiltered.body.data.length).toBe(2);
    expect(auditFiltered.body.meta.hasMore).toBe(true);
    expect(auditFiltered.body.data.every((l: AuditLogRecord) => l.actorUid === 'admin_1')).toBe(true);

    // Users list paginated for admin
    const usersPage = await request(app)
      .get('/api/v1/users?limit=3&sortOrder=asc')
      .set(authHeader('tok-admin-mfa'));
    expect(usersPage.status).toBe(200);
    expect(usersPage.body.data.length).toBe(3);
    expect(usersPage.body.meta.hasMore).toBe(true);

    expect(store.readMetrics.listCalls).toBe(0);
  });

  it('handles empty collections gracefully with null cursor and hasMore=false', async () => {
    const { app } = await createScalabilityApp();
    const endpoints = [
      '/api/v1/trips',
      '/api/v1/itineraries',
      '/api/v1/bookings',
      '/api/v1/notifications',
      '/api/v1/support/tickets',
    ];
    for (const ep of endpoints) {
      const res = await request(app).get(ep).set(authHeader('tok-trav-a'));
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual([]);
      expect(res.body.meta.nextCursor).toBeNull();
      expect(res.body.meta.hasMore).toBe(false);
    }
  });

  it('ships valid, mirrored firestore.indexes.json wired into firebase.json', () => {
    const rootRaw = fs.readFileSync(path.resolve(process.cwd(), 'firestore.indexes.json'), 'utf8');
    const mirrorRaw = fs.readFileSync(path.resolve(process.cwd(), 'firebase/firestore.indexes.json'), 'utf8');
    expect(rootRaw).toEqual(mirrorRaw);

    const parsed = JSON.parse(rootRaw) as { indexes: Array<{ collectionGroup: string; fields: Array<{ fieldPath: string; order: string }> }> };
    expect(Array.isArray(parsed.indexes)).toBe(true);
    expect(parsed.indexes.length).toBeGreaterThanOrEqual(40);

    // Ensure no duplicate index definitions
    const keys = parsed.indexes.map(
      (idx) => `${idx.collectionGroup}:${idx.fields.map((f) => `${f.fieldPath}:${f.order}`).join(',')}`
    );
    expect(new Set(keys).size).toBe(keys.length);

    // Ensure every queried collection has at least one composite index
    const groups = new Set(parsed.indexes.map((idx) => idx.collectionGroup));
    for (const col of [
      'trips',
      'tripPlans',
      'itineraries',
      'bookings',
      'notifications',
      'supportTickets',
      'providers',
      'organisationMembers',
      'destinations',
      'experiences',
      'auditLogs',
    ]) {
      expect(groups.has(col)).toBe(true);
    }

    const fbJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase.json'), 'utf8')) as {
      firestore?: { indexes?: string };
    };
    expect(fbJson.firestore?.indexes).toBe('firestore.indexes.json');
  });
});
