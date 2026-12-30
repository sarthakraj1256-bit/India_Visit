import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApiApp } from '../../server/app';
import { loadEnv } from '../../server/config/env';
import { createLogger } from '../../server/config/logger';
import type { TokenVerifier } from '../../server/config/firebase';
import type { ConciergeAiAdapter } from '../../server/config/gemini';
import { UnconfiguredDataStore } from '../../server/repositories/store';

interface AuthCtx {
  uid: string;
  emailVerified: boolean;
  role: 'traveller' | 'partner_owner' | 'partner_staff' | 'support_agent' | 'content_editor' | 'admin' | 'super_admin';
  organisationId: string | null;
  status: 'active' | 'suspended';
}

/**
 * Executable specification model mirroring firestore.rules policies for:
 * - Traveller profiles
 * - User-owned trips
 * - Itineraries
 * - Booking requests
 * - Partner organisations
 * - Public destinations
 * - User role immutability
 *
 * NOTE: Complements static rules tests; does not replace live Firebase Local Emulator tests.
 */
const policy = {
  isActive: (a: AuthCtx | null) => Boolean(a && a.status === 'active'),
  isAdmin: (a: AuthCtx | null) => Boolean(a && a.status === 'active' && (a.role === 'admin' || a.role === 'super_admin')),
  isSupportOrAdmin: (a: AuthCtx | null) =>
    Boolean(a && a.status === 'active' && ['support_agent', 'admin', 'super_admin'].includes(a.role)),
  isEditorOrAdmin: (a: AuthCtx | null) =>
    Boolean(a && a.status === 'active' && ['content_editor', 'admin', 'super_admin'].includes(a.role)),
  isOrgMember: (a: AuthCtx | null, orgId: string) =>
    Boolean(
      a &&
        a.status === 'active' &&
        (a.role === 'partner_owner' || a.role === 'partner_staff') &&
        a.organisationId === orgId
    ),
  canReadDestination: (a: AuthCtx | null, status: string) =>
    status === 'published' || policy.isEditorOrAdmin(a),
  canReadProfile: (a: AuthCtx | null, targetUid: string) =>
    Boolean(a && (a.uid === targetUid || policy.isSupportOrAdmin(a))),
  canCreateUser: (a: AuthCtx | null, docUid: string, role: string, status: string) =>
    Boolean(a && a.emailVerified && a.uid === docUid && role === 'traveller' && status === 'active'),
  canUpdateOwnUserRole: (a: AuthCtx | null, targetUid: string, nextRole: string) => {
    if (!a || !a.emailVerified) return false;
    if (a.role === 'super_admin') return true;
    if (a.role === 'admin' && !['admin', 'super_admin'].includes(nextRole)) return true;
    return a.uid === targetUid && nextRole === a.role;
  },
  canAccessTrip: (a: AuthCtx | null, ownerId: string) =>
    Boolean(a && (a.uid === ownerId || policy.isSupportOrAdmin(a))),
  canUpdateTrip: (a: AuthCtx | null, ownerId: string, currentStatus: string, nextOwnerId: string) =>
    Boolean(
      a &&
        a.emailVerified &&
        (policy.isAdmin(a) ||
          (a.uid === ownerId &&
            nextOwnerId === ownerId &&
            !['completed', 'cancelled'].includes(currentStatus)))
    ),
  canCreateItinerary: (a: AuthCtx | null, docOwnerId: string, parentTripOwnerId: string) =>
    Boolean(a && a.emailVerified && docOwnerId === a.uid && parentTripOwnerId === a.uid),
  canReadProvider: (a: AuthCtx | null, providerId: string) =>
    policy.isOrgMember(a, providerId) || policy.isSupportOrAdmin(a),
  canCreateBooking: (
    a: AuthCtx | null,
    travellerId: string,
    tripOwnerId: string,
    expStatus: string,
    expProviderId: string,
    reqProviderId: string,
    reqStatus: string
  ) =>
    Boolean(
      a &&
        a.emailVerified &&
        travellerId === a.uid &&
        tripOwnerId === a.uid &&
        expStatus === 'published' &&
        expProviderId === reqProviderId &&
        reqStatus === 'requested'
    ),
  canUpdateBookingStatus: (
    a: AuthCtx | null,
    travellerId: string,
    providerId: string,
    currentStatus: string,
    nextStatus: string
  ) => {
    if (!a || !a.emailVerified) return false;
    if (['declined', 'cancelled', 'completed'].includes(currentStatus)) return false;
    if (a.uid === travellerId && nextStatus === 'cancelled') return true;
    if (policy.isOrgMember(a, providerId) && ['reviewing', 'confirmed', 'declined'].includes(nextStatus)) {
      return true;
    }
    return policy.isSupportOrAdmin(a);
  },
};

const travellerA: AuthCtx = { uid: 'trav_a', emailVerified: true, role: 'traveller', organisationId: null, status: 'active' };
const travellerB: AuthCtx = { uid: 'trav_b', emailVerified: true, role: 'traveller', organisationId: null, status: 'active' };
const unverified: AuthCtx = { uid: 'trav_u', emailVerified: false, role: 'traveller', organisationId: null, status: 'active' };
const partnerA: AuthCtx = { uid: 'part_a', emailVerified: true, role: 'partner_owner', organisationId: 'org_a', status: 'active' };
const partnerB: AuthCtx = { uid: 'part_b', emailVerified: true, role: 'partner_owner', organisationId: 'org_b', status: 'active' };
const admin: AuthCtx = { uid: 'adm_1', emailVerified: true, role: 'admin', organisationId: null, status: 'active' };

describe('Client-SDK Architecture & Policy Enforcement Suite', () => {
  it('1. allows authenticated user access to own resources and published destinations', () => {
    expect(policy.canReadDestination(null, 'published')).toBe(true);
    expect(policy.canReadProfile(travellerA, 'trav_a')).toBe(true);
    expect(policy.canAccessTrip(travellerA, 'trav_a')).toBe(true);
    expect(policy.canCreateItinerary(travellerA, 'trav_a', 'trav_a')).toBe(true);
    expect(policy.canCreateBooking(travellerA, 'trav_a', 'trav_a', 'published', 'org_a', 'org_a', 'requested')).toBe(true);
    expect(policy.canUpdateBookingStatus(travellerA, 'trav_a', 'org_a', 'requested', 'cancelled')).toBe(true);
  });

  it('2. denies unauthenticated and unverified access to private resources and drafts', () => {
    expect(policy.canReadDestination(null, 'draft')).toBe(false);
    expect(policy.canReadProfile(null, 'trav_a')).toBe(false);
    expect(policy.canAccessTrip(null, 'trav_a')).toBe(false);
    expect(policy.canCreateBooking(null, 'trav_a', 'trav_a', 'published', 'org_a', 'org_a', 'requested')).toBe(false);
    expect(policy.canCreateBooking(unverified, 'trav_u', 'trav_u', 'published', 'org_a', 'org_a', 'requested')).toBe(false);
    expect(policy.canCreateUser(unverified, 'trav_u', 'traveller', 'active')).toBe(false);
  });

  it('3. denies cross-user access to profiles, trips, itineraries, and bookings', () => {
    expect(policy.canReadProfile(travellerB, 'trav_a')).toBe(false);
    expect(policy.canAccessTrip(travellerB, 'trav_a')).toBe(false);
    expect(policy.canUpdateTrip(travellerB, 'trav_a', 'draft', 'trav_a')).toBe(false);
    expect(policy.canCreateItinerary(travellerB, 'trav_b', 'trav_a')).toBe(false);
    expect(policy.canUpdateBookingStatus(travellerB, 'trav_a', 'org_a', 'requested', 'cancelled')).toBe(false);
  });

  it('4. blocks unauthorized role escalation on create and update', () => {
    expect(policy.canCreateUser(travellerA, 'trav_a', 'admin', 'active')).toBe(false);
    expect(policy.canCreateUser(travellerA, 'trav_a', 'traveller', 'suspended')).toBe(false);
    expect(policy.canUpdateOwnUserRole(travellerA, 'trav_a', 'admin')).toBe(false);
    expect(policy.canUpdateOwnUserRole(travellerA, 'trav_a', 'super_admin')).toBe(false);
    expect(policy.canUpdateOwnUserRole(admin, 'trav_a', 'super_admin')).toBe(false);
    expect(policy.canCreateUser(travellerA, 'trav_a', 'traveller', 'active')).toBe(true);
  });

  it('5. enforces partner organisation-level isolation', () => {
    expect(policy.canReadProvider(partnerA, 'org_a')).toBe(true);
    expect(policy.canReadProvider(partnerA, 'org_b')).toBe(false);
    expect(policy.canReadProvider(travellerA, 'org_a')).toBe(false);
    expect(policy.canUpdateBookingStatus(partnerA, 'trav_a', 'org_a', 'requested', 'confirmed')).toBe(true);
    expect(policy.canUpdateBookingStatus(partnerB, 'trav_a', 'org_a', 'requested', 'confirmed')).toBe(false);
  });

  it('6. enforces booking request ownership, provider integrity, and terminal-state locks', () => {
    expect(policy.canCreateBooking(travellerA, 'trav_b', 'trav_a', 'published', 'org_a', 'org_a', 'requested')).toBe(false);
    expect(policy.canCreateBooking(travellerA, 'trav_a', 'trav_b', 'published', 'org_a', 'org_a', 'requested')).toBe(false);
    expect(policy.canCreateBooking(travellerA, 'trav_a', 'trav_a', 'draft', 'org_a', 'org_a', 'requested')).toBe(false);
    expect(policy.canCreateBooking(travellerA, 'trav_a', 'trav_a', 'published', 'org_a', 'org_b', 'requested')).toBe(false);
    expect(policy.canCreateBooking(travellerA, 'trav_a', 'trav_a', 'published', 'org_a', 'org_a', 'confirmed')).toBe(false);
    expect(policy.canUpdateBookingStatus(travellerA, 'trav_a', 'org_a', 'requested', 'confirmed')).toBe(false);
    expect(policy.canUpdateBookingStatus(partnerA, 'trav_a', 'org_a', 'cancelled', 'confirmed')).toBe(false);
  });

  it('keeps Admin SDK Firestore disabled by default in backend runtime while preserving ID-token auth & AI concierge', async () => {
    const env = loadEnv({
      NODE_ENV: 'test',
      FIREBASE_PROJECT_ID: 'gen-lang-client-0966069065',
      FIREBASE_DATABASE_ID: 'ai-studio-indiavisit-d9fe454f-afba-4be9-ac29-3ab75ee8ae42',
      GEMINI_API_KEY: 'placeholder',
    });
    expect(env.ENABLE_ADMIN_FIRESTORE).toBe(false);

    const tokenVerifier: TokenVerifier = {
      async verifyIdToken(token: string) {
        if (token !== 'valid-client-jwt-123') throw new Error('Invalid');
        return { uid: 'trav_live', email: 't@example.com', emailVerified: true, mfaVerified: false };
      },
    };
    const aiAdapter: ConciergeAiAdapter = {
      async generateResponse() {
        return { text: 'Live concierge works without Admin Firestore.', model: 'gemini-helium' };
      },
    };

    const app = createApiApp({
      env,
      logger: createLogger('error', true),
      store: new UnconfiguredDataStore(),
      tokenVerifier,
      aiAdapter,
    });

    const ready = await request(app).get('/api/v1/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.data.firestoreMode).toBe('client_sdk_only');
    expect(ready.body.data.adminFirestoreEnabled).toBe(false);
    expect(ready.body.data.firebaseAuthConfigured).toBe(true);

    // Stateless verified token session still works
    const session = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer valid-client-jwt-123');
    expect(session.status).toBe(200);
    expect(session.body.data.uid).toBe('trav_live');
    expect(session.body.data.role).toBe('traveller');

    // AI concierge works with verified ID token and zero Firestore Admin calls
    const concierge = await request(app)
      .post('/api/v1/concierge/chat')
      .set('Authorization', 'Bearer valid-client-jwt-123')
      .send({ prompt: 'Recommend a quiet heritage week in Rajasthan.' });
    expect(concierge.status).toBe(200);

    // Privileged / server-DB operations fail closed clearly with 503
    const trips = await request(app)
      .get('/api/v1/trips')
      .set('Authorization', 'Bearer valid-client-jwt-123');
    expect(trips.status).toBe(503);
    expect(trips.body.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(trips.body.error.message).toMatch(/client-side Firebase SDK/i);

    const admin = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', 'Bearer valid-client-jwt-123');
    expect(admin.status).toBe(403);
  });
});
