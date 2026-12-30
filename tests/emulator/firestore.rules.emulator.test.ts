import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
const PROJECT_ID = 'gen-lang-client-0966069065';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

const suite = EMULATOR_HOST ? describe : describe.skip;

function parseEmulatorHost(raw: string | undefined): { host: string; port: number } {
  if (!raw) return { host: '127.0.0.1', port: 8080 };
  const [host, portStr] = raw.split(':');
  return { host: host || '127.0.0.1', port: Number(portStr) || 8080 };
}

suite('Firestore Security Rules — Live Local Emulator Suite (@firebase/rules-unit-testing)', () => {
  let testEnv: RulesTestEnvironment;

  const authed = (uid: string, emailVerified = true) =>
    testEnv.authenticatedContext(uid, { email_verified: emailVerified }).firestore();

  const unauthed = () => testEnv.unauthenticatedContext().firestore();

  async function seedBaseFixtures() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = Timestamp.fromDate(new Date('2026-12-30T12:00:00Z'));
      const future = Timestamp.fromDate(new Date('2099-01-01T00:00:00Z'));
      const past = Timestamp.fromDate(new Date('2020-01-01T00:00:00Z'));

      // Users
      const users: Record<string, Record<string, unknown>> = {
        travellerA: { uid: 'travellerA', displayName: 'Traveller A', role: 'traveller', status: 'active', createdAt: now, updatedAt: now },
        travellerB: { uid: 'travellerB', displayName: 'Traveller B', role: 'traveller', status: 'active', createdAt: now, updatedAt: now },
        travellerC: { uid: 'travellerC', displayName: 'Traveller C', role: 'traveller', status: 'active', createdAt: now, updatedAt: now },
        partnerA: { uid: 'partnerA', displayName: 'Partner A', role: 'partner_owner', organisationId: 'orgA', status: 'active', createdAt: now, updatedAt: now },
        partnerB: { uid: 'partnerB', displayName: 'Partner B', role: 'partner_owner', organisationId: 'orgB', status: 'active', createdAt: now, updatedAt: now },
        agentA: { uid: 'agentA', displayName: 'Support A', role: 'support_agent', status: 'active', createdAt: now, updatedAt: now },
        agentB: { uid: 'agentB', displayName: 'Support B', role: 'support_agent', status: 'active', createdAt: now, updatedAt: now },
        editorA: { uid: 'editorA', displayName: 'Editor A', role: 'content_editor', status: 'active', createdAt: now, updatedAt: now },
        adminA: { uid: 'adminA', displayName: 'Admin A', role: 'admin', status: 'active', createdAt: now, updatedAt: now },
        superA: { uid: 'superA', displayName: 'Super A', role: 'super_admin', status: 'active', createdAt: now, updatedAt: now },
      };
      for (const [id, data] of Object.entries(users)) {
        await setDoc(doc(db, 'users', id), data);
      }

      // Traveller Profiles
      await setDoc(doc(db, 'travellerProfiles', 'travellerA'), {
        uid: 'travellerA',
        nationalityCode: 'IN',
        phone: '+919876543210',
        emergencyContact: { name: 'Riya Sharma', relation: 'Sister', phone: '+919811112222' },
        consentAcceptedAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'travellerProfiles', 'travellerB'), {
        uid: 'travellerB',
        nationalityCode: 'US',
        phone: '+14155550101',
        consentAcceptedAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'travellerProfiles', 'travellerC'), {
        uid: 'travellerC',
        nationalityCode: 'GB',
        consentAcceptedAt: now,
        updatedAt: now,
      });

      // Catalog
      await setDoc(doc(db, 'destinations', 'destJaipur'), {
        slug: 'jaipur',
        name: 'Jaipur',
        state: 'Rajasthan',
        status: 'published',
        summary: 'Historic walled capital of Rajasthan.',
        updatedAt: now,
      });
      await setDoc(doc(db, 'providers', 'orgA'), {
        ownerUid: 'partnerA',
        name: 'Heritage Walks Co',
        region: 'Rajasthan',
        category: 'guide',
        description: 'Curated architectural walks led by conservationists.',
        contactEmail: 'hello@heritagewalks.example',
        verificationStatus: 'approved',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'providers', 'orgB'), {
        ownerUid: 'partnerB',
        name: 'Backwater Retreats',
        region: 'Kerala',
        category: 'hospitality',
        description: 'Boutique eco-conscious stays along quiet canals.',
        contactEmail: 'team@backwaters.example',
        verificationStatus: 'pending',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'experiences', 'expPublishedA'), {
        providerId: 'orgA',
        destinationId: 'destJaipur',
        title: 'Amber Fort Dawn Walk',
        category: 'heritage',
        durationMinutes: 180,
        priceHintUsd: 120,
        description: 'Private sunrise walk exploring restored courtyards.',
        status: 'published',
        createdBy: 'partnerA',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'experiences', 'expDraftA'), {
        providerId: 'orgA',
        destinationId: 'destJaipur',
        title: 'Block Print Studio Visit',
        category: 'craft',
        durationMinutes: 120,
        priceHintUsd: 80,
        description: 'Hands-on indigo dye workshop with master artisans.',
        status: 'draft',
        createdBy: 'partnerA',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'experiences', 'expPendingA'), {
        providerId: 'orgA',
        destinationId: 'destJaipur',
        title: 'Old Bazaar Spice Walk',
        category: 'culinary',
        durationMinutes: 150,
        priceHintUsd: 65,
        description: 'Guided culinary walk through traditional spice lanes.',
        status: 'pending_review',
        createdBy: 'partnerA',
        createdAt: now,
        updatedAt: now,
      });

      // Trips
      await setDoc(doc(db, 'trips', 'tripA'), {
        ownerId: 'travellerA',
        title: 'Winter Rajasthan Journey',
        startDate: '2027-01-10',
        endDate: '2027-01-18',
        travellerCount: 2,
        pace: 'balanced',
        budgetTier: 'luxury',
        status: 'draft',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'trips', 'tripCompletedA'), {
        ownerId: 'travellerA',
        title: 'Autumn Kerala Escape',
        startDate: '2026-10-01',
        endDate: '2026-10-07',
        travellerCount: 2,
        status: 'completed',
        createdAt: now,
        updatedAt: now,
      });

      // Bookings
      await setDoc(doc(db, 'bookings', 'bkgRequested'), {
        travellerId: 'travellerA',
        tripId: 'tripA',
        experienceId: 'expPublishedA',
        providerId: 'orgA',
        preferredDate: '2027-01-12',
        guestCount: 2,
        status: 'requested',
        idempotencyKey: 'idem-key-0001',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'bookings', 'bkgReviewing'), {
        travellerId: 'travellerA',
        tripId: 'tripA',
        experienceId: 'expPublishedA',
        providerId: 'orgA',
        preferredDate: '2027-01-13',
        guestCount: 2,
        status: 'reviewing',
        idempotencyKey: 'idem-key-0002',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'bookings', 'bkgConfirmed'), {
        travellerId: 'travellerA',
        tripId: 'tripA',
        experienceId: 'expPublishedA',
        providerId: 'orgA',
        preferredDate: '2027-01-14',
        guestCount: 2,
        status: 'confirmed',
        idempotencyKey: 'idem-key-0003',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'bookings', 'bkgCancelled'), {
        travellerId: 'travellerA',
        tripId: 'tripA',
        experienceId: 'expPublishedA',
        providerId: 'orgA',
        preferredDate: '2027-01-15',
        guestCount: 2,
        status: 'cancelled',
        idempotencyKey: 'idem-key-0004',
        createdAt: now,
        updatedAt: now,
      });

      // Support tickets & ticket-scoped PII grants
      await setDoc(doc(db, 'supportTickets', 'tktOpenA'), {
        ownerId: 'travellerA',
        subject: 'Need dietary confirmation',
        category: 'booking',
        priority: 'normal',
        status: 'open',
        assignedAgentUid: 'agentA',
        messages: [{ senderUid: 'travellerA', body: 'Can the host handle nut allergies?', sentAt: now }],
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'supportTickets', 'tktResolvedB'), {
        ownerId: 'travellerB',
        subject: 'Past receipt question',
        category: 'account',
        priority: 'low',
        status: 'resolved',
        assignedAgentUid: 'agentA',
        messages: [{ senderUid: 'travellerB', body: 'Please confirm invoice copy.', sentAt: now }],
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'supportTickets', 'tktUnassigned'), {
        ownerId: 'travellerC',
        subject: 'Question about flights',
        category: 'planning',
        priority: 'normal',
        status: 'open',
        assignedAgentUid: null,
        messages: [{ senderUid: 'travellerC', body: 'Best arrival airport for Jaipur?', sentAt: now }],
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'supportTickets', 'tktClosedA'), {
        ownerId: 'travellerA',
        subject: 'Closed issue',
        category: 'technical',
        priority: 'low',
        status: 'closed',
        assignedAgentUid: 'agentA',
        messages: [{ senderUid: 'travellerA', body: 'Resolved login glitch earlier.', sentAt: now }],
        createdAt: now,
        updatedAt: now,
      });

      // Valid active grant for agentA -> travellerA on tktOpenA
      await setDoc(doc(db, 'supportPiiGrants', 'travellerA_agentA'), {
        travellerUid: 'travellerA',
        agentUid: 'agentA',
        ticketId: 'tktOpenA',
        active: true,
        expiresAt: future,
      });
      // Invalid grant tied to a resolved ticket
      await setDoc(doc(db, 'supportPiiGrants', 'travellerB_agentA'), {
        travellerUid: 'travellerB',
        agentUid: 'agentA',
        ticketId: 'tktResolvedB',
        active: true,
        expiresAt: future,
      });
      // Expired grant
      await setDoc(doc(db, 'supportPiiGrants', 'travellerC_agentA'), {
        travellerUid: 'travellerC',
        agentUid: 'agentA',
        ticketId: 'tktUnassigned',
        active: true,
        expiresAt: past,
      });

      // Server-locked records
      await setDoc(doc(db, 'auditLogs', 'log1'), { actorUid: 'adminA', action: 'test', outcome: 'success' });
      await setDoc(doc(db, 'idempotencyKeys', 'key1'), { used: true });
      await setDoc(doc(db, 'organisationMembers', 'mem1'), { organisationId: 'orgA', uid: 'partnerA' });
    });
  }

  beforeAll(async () => {
    const { host, port } = parseEmulatorHost(EMULATOR_HOST);
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host,
        port,
        rules: fs.readFileSync(RULES_PATH, 'utf8'),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedBaseFixtures();
  });

  afterAll(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  it('denies unauthenticated reads/writes and unknown default-deny paths', async () => {
    const anon = unauthed();
    await assertFails(getDoc(doc(anon, 'travellerProfiles', 'travellerA')));
    await assertFails(getDoc(doc(anon, 'trips', 'tripA')));
    await assertFails(getDoc(doc(anon, 'bookings', 'bkgRequested')));
    await assertFails(getDoc(doc(anon, 'secretCollection', 'doc1')));
    await assertFails(setDoc(doc(anon, 'secretCollection', 'doc1'), { x: 1 }));
    await assertSucceeds(getDoc(doc(anon, 'destinations', 'destJaipur')));
    await assertSucceeds(getDoc(doc(anon, 'experiences', 'expPublishedA')));
    await assertFails(getDoc(doc(anon, 'experiences', 'expDraftA')));
  });

  it('prevents cross-user access and self-role escalation', async () => {
    const dbA = authed('travellerA');
    const dbNew = authed('newUser1');

    await assertSucceeds(getDoc(doc(dbA, 'travellerProfiles', 'travellerA')));
    await assertFails(getDoc(doc(dbA, 'travellerProfiles', 'travellerB')));
    await assertFails(getDoc(doc(dbA, 'trips', 'tripA_missing')));

    // Cannot self-register as admin
    await assertFails(
      setDoc(doc(dbNew, 'users', 'newUser1'), {
        uid: 'newUser1',
        displayName: 'Mallory',
        role: 'admin',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Can self-register as traveller
    await assertSucceeds(
      setDoc(doc(dbNew, 'users', 'newUser1'), {
        uid: 'newUser1',
        displayName: 'Valid Traveller',
        role: 'traveller',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Cannot escalate existing role
    await assertFails(
      updateDoc(doc(dbA, 'users', 'travellerA'), {
        role: 'super_admin',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('enforces ticket-scoped support-agent PII access and blocks enumeration', async () => {
    const agentA = authed('agentA');
    const agentB = authed('agentB');
    const adminA = authed('adminA');

    // agentA has valid active grant tied to assigned open ticket tktOpenA
    await assertSucceeds(getDoc(doc(agentA, 'travellerProfiles', 'travellerA')));
    // agentA denied on resolved ticket grant
    await assertFails(getDoc(doc(agentA, 'travellerProfiles', 'travellerB')));
    // agentA denied on expired grant
    await assertFails(getDoc(doc(agentA, 'travellerProfiles', 'travellerC')));
    // agentA cannot list profiles
    await assertFails(getDocs(collection(agentA, 'travellerProfiles')));
    // agentB has no grant
    await assertFails(getDoc(doc(agentB, 'travellerProfiles', 'travellerA')));
    // agentA cannot forge grants
    await assertFails(
      setDoc(doc(agentA, 'supportPiiGrants', 'travellerB_agentA'), {
        travellerUid: 'travellerB',
        agentUid: 'agentA',
        ticketId: 'tktResolvedB',
        active: true,
        expiresAt: Timestamp.fromDate(new Date('2099-01-01T00:00:00Z')),
      })
    );
    // admin retains separate controlled access
    await assertSucceeds(getDoc(doc(adminA, 'travellerProfiles', 'travellerB')));
    await assertSucceeds(getDocs(collection(adminA, 'travellerProfiles')));
  });

  it('validates nested emergencyContact PII schema strictly', async () => {
    const dbA = authed('travellerA');

    await assertSucceeds(
      updateDoc(doc(dbA, 'travellerProfiles', 'travellerA'), {
        emergencyContact: { name: 'Arjun Nair', relation: 'Spouse', phone: '+919822223333' },
        updatedAt: serverTimestamp(),
      })
    );

    // Unexpected extra field
    await assertFails(
      updateDoc(doc(dbA, 'travellerProfiles', 'travellerA'), {
        emergencyContact: { name: 'Arjun Nair', relation: 'Spouse', phone: '+919822223333', ssn: '123' },
        updatedAt: serverTimestamp(),
      })
    );

    // Invalid phone format
    await assertFails(
      updateDoc(doc(dbA, 'travellerProfiles', 'travellerA'), {
        emergencyContact: { name: 'Arjun Nair', relation: 'Spouse', phone: '9822223333' },
        updatedAt: serverTimestamp(),
      })
    );

    // Missing relation
    await assertFails(
      updateDoc(doc(dbA, 'travellerProfiles', 'travellerA'), {
        emergencyContact: { name: 'Arjun Nair', phone: '+919822223333' },
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('enforces strict provider creation validation and prevents self-verification or impersonation', async () => {
    const dbA = authed('travellerA');
    const adminA = authed('adminA');

    // Valid pending creation
    await assertSucceeds(
      setDoc(doc(dbA, 'providers', 'provNew1'), {
        ownerUid: 'travellerA',
        name: 'Deccan Craft Collective',
        region: 'Karnataka',
        category: 'craft',
        description: 'Authentic handloom weaving visits with artisan cooperatives.',
        contactEmail: 'info@deccancraft.example',
        verificationStatus: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Self-assigning approved status fails
    await assertFails(
      setDoc(doc(dbA, 'providers', 'provNew2'), {
        ownerUid: 'travellerA',
        name: 'Deccan Craft Collective',
        region: 'Karnataka',
        category: 'craft',
        description: 'Authentic handloom weaving visits with artisan cooperatives.',
        contactEmail: 'info@deccancraft.example',
        verificationStatus: 'approved',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Owner impersonation fails
    await assertFails(
      setDoc(doc(dbA, 'providers', 'provNew3'), {
        ownerUid: 'travellerB',
        name: 'Fake Collective',
        region: 'Karnataka',
        category: 'craft',
        description: 'Impersonated provider submission.',
        contactEmail: 'fake@example.com',
        verificationStatus: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Extra unexpected field fails
    await assertFails(
      setDoc(doc(dbA, 'providers', 'provNew4'), {
        ownerUid: 'travellerA',
        name: 'Extra Key Org',
        region: 'Karnataka',
        category: 'craft',
        description: 'Extra unexpected field should fail validation.',
        contactEmail: 'extra@example.com',
        verificationStatus: 'pending',
        isFeatured: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Admin can verify orgB from pending -> approved
    await assertSucceeds(
      updateDoc(doc(adminA, 'providers', 'orgB'), {
        verificationStatus: 'approved',
        verificationReason: 'KYB documents verified.',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('enforces booking status transition matrix and prevents admin/support bypass or terminal reopening', async () => {
    const dbA = authed('travellerA');
    const partnerA = authed('partnerA');
    const partnerB = authed('partnerB');
    const adminA = authed('adminA');

    // Traveller can cancel requested booking
    await assertSucceeds(updateDoc(doc(dbA, 'bookings', 'bkgRequested'), { status: 'cancelled', updatedAt: serverTimestamp() }));
    // Traveller cannot confirm booking
    await assertFails(updateDoc(doc(dbA, 'bookings', 'bkgReviewing'), { status: 'confirmed', updatedAt: serverTimestamp() }));
    // Partner B cannot touch Org A booking
    await assertFails(updateDoc(doc(partnerB, 'bookings', 'bkgReviewing'), { status: 'confirmed', updatedAt: serverTimestamp() }));
    // Partner A cannot skip reviewing -> completed
    await assertFails(updateDoc(doc(partnerA, 'bookings', 'bkgReviewing'), { status: 'completed', updatedAt: serverTimestamp() }));
    // Partner A valid reviewing -> confirmed
    await assertSucceeds(updateDoc(doc(partnerA, 'bookings', 'bkgReviewing'), { status: 'confirmed', updatedAt: serverTimestamp() }));
    // Partner A valid confirmed -> completed
    await assertSucceeds(updateDoc(doc(partnerA, 'bookings', 'bkgConfirmed'), { status: 'completed', updatedAt: serverTimestamp() }));
    // Admin CANNOT reopen terminal booking or set arbitrary status string
    await assertFails(updateDoc(doc(adminA, 'bookings', 'bkgCancelled'), { status: 'requested', updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(doc(adminA, 'bookings', 'bkgConfirmed'), { status: 'hacked', updatedAt: serverTimestamp() }));
    await assertFails(deleteDoc(doc(adminA, 'bookings', 'bkgConfirmed')));
  });

  it('prevents unauthorized experience publication and validates experience schema/membership', async () => {
    const partnerA = authed('partnerA');
    const partnerB = authed('partnerB');
    const editorA = authed('editorA');

    // Partner cannot create directly as published
    await assertFails(
      setDoc(doc(partnerA, 'experiences', 'expBadPub'), {
        providerId: 'orgA',
        destinationId: 'destJaipur',
        title: 'Direct Publish Attempt',
        category: 'heritage',
        durationMinutes: 90,
        priceHintUsd: 50,
        description: 'Should fail because status is not draft.',
        status: 'published',
        createdBy: 'partnerA',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Partner B cannot create under Org A
    await assertFails(
      setDoc(doc(partnerB, 'experiences', 'expCrossOrg'), {
        providerId: 'orgA',
        destinationId: 'destJaipur',
        title: 'Cross Org Attempt',
        category: 'heritage',
        durationMinutes: 90,
        priceHintUsd: 50,
        description: 'Partner B must not create experiences for Org A.',
        status: 'draft',
        createdBy: 'partnerB',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Partner A can submit draft -> pending_review
    await assertSucceeds(
      updateDoc(doc(partnerA, 'experiences', 'expDraftA'), {
        status: 'pending_review',
        updatedAt: serverTimestamp(),
      })
    );

    // Partner A cannot self-publish pending_review -> published
    await assertFails(
      updateDoc(doc(partnerA, 'experiences', 'expPendingA'), {
        status: 'published',
        updatedAt: serverTimestamp(),
      })
    );

    // Partner A cannot edit already published experience
    await assertFails(
      updateDoc(doc(partnerA, 'experiences', 'expPublishedA'), {
        title: 'Tampered Title',
        updatedAt: serverTimestamp(),
      })
    );

    // Editor can publish pending_review -> published
    await assertSucceeds(
      updateDoc(doc(editorA, 'experiences', 'expPendingA'), {
        status: 'published',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('validates trip date ordering and status transitions', async () => {
    const dbA = authed('travellerA');
    const adminA = authed('adminA');

    // Inverted dates fail
    await assertFails(
      setDoc(doc(dbA, 'trips', 'tripBadDate'), {
        ownerId: 'travellerA',
        title: 'Bad Date Trip',
        startDate: '2027-02-20',
        endDate: '2027-02-10',
        travellerCount: 2,
        status: 'draft',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Valid transition draft -> planning
    await assertSucceeds(updateDoc(doc(dbA, 'trips', 'tripA'), { status: 'planning', updatedAt: serverTimestamp() }));
    // Invalid skip planning -> completed
    await assertFails(updateDoc(doc(dbA, 'trips', 'tripA'), { status: 'completed', updatedAt: serverTimestamp() }));
    // Even admin cannot reopen completed trip
    await assertFails(updateDoc(doc(adminA, 'trips', 'tripCompletedA'), { status: 'planning', updatedAt: serverTimestamp() }));
  });

  it('hardens support ticket creation, owner updates, and agent transitions', async () => {
    const dbA = authed('travellerA');
    const agentA = authed('agentA');
    const agentB = authed('agentB');
    const adminA = authed('adminA');
    const sentAt = Timestamp.fromDate(new Date('2026-12-30T12:05:00Z'));

    // Valid ticket create
    await assertSucceeds(
      setDoc(doc(dbA, 'supportTickets', 'tktNew1'), {
        ownerId: 'travellerA',
        subject: 'Help with airport pickup',
        category: 'booking',
        priority: 'normal',
        status: 'open',
        assignedAgentUid: null,
        messages: [{ senderUid: 'travellerA', body: 'Need pickup timing details please.', sentAt }],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Invalid ticket create with pre-assigned agent
    await assertFails(
      setDoc(doc(dbA, 'supportTickets', 'tktNew2'), {
        ownerId: 'travellerA',
        subject: 'Attempted assignment',
        category: 'booking',
        priority: 'normal',
        status: 'open',
        assignedAgentUid: 'agentA',
        messages: [{ senderUid: 'travellerA', body: 'Trying to force agent assignment.', sentAt }],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Owner cannot change ticket status
    await assertFails(
      updateDoc(doc(dbA, 'supportTickets', 'tktOpenA'), {
        status: 'closed',
        updatedAt: serverTimestamp(),
      })
    );

    // Owner can append a valid message on open ticket
    await assertSucceeds(
      updateDoc(doc(dbA, 'supportTickets', 'tktOpenA'), {
        messages: [
          { senderUid: 'travellerA', body: 'Can the host handle nut allergies?', sentAt: Timestamp.fromDate(new Date('2026-12-30T12:00:00Z')) },
          { senderUid: 'travellerA', body: 'Also gluten-free options if possible.', sentAt },
        ],
        updatedAt: serverTimestamp(),
      })
    );

    // Agent B cannot hijack Agent A's assigned ticket
    await assertFails(
      updateDoc(doc(agentB, 'supportTickets', 'tktOpenA'), {
        status: 'in_progress',
        assignedAgentUid: 'agentB',
        updatedAt: serverTimestamp(),
      })
    );

    // Agent A can transition open -> in_progress
    await assertSucceeds(
      updateDoc(doc(agentA, 'supportTickets', 'tktOpenA'), {
        status: 'in_progress',
        assignedAgentUid: 'agentA',
        updatedAt: serverTimestamp(),
      })
    );

    // Even admin cannot reopen a closed ticket
    await assertFails(
      updateDoc(doc(adminA, 'supportTickets', 'tktClosedA'), {
        status: 'open',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('keeps auditLogs, idempotencyKeys, organisationMembers, and supportPiiGrants strictly locked', async () => {
    const adminA = authed('adminA');
    const superA = authed('superA');
    const dbA = authed('travellerA');

    await assertSucceeds(getDoc(doc(adminA, 'auditLogs', 'log1')));
    await assertFails(getDoc(doc(dbA, 'auditLogs', 'log1')));
    await assertFails(setDoc(doc(superA, 'auditLogs', 'log2'), { action: 'tamper' }));
    await assertFails(getDoc(doc(superA, 'idempotencyKeys', 'key1')));
    await assertFails(setDoc(doc(superA, 'idempotencyKeys', 'key2'), { used: true }));
    await assertFails(setDoc(doc(superA, 'organisationMembers', 'mem2'), { organisationId: 'orgA', uid: 'travellerB' }));
    await assertFails(deleteDoc(doc(superA, 'supportPiiGrants', 'travellerA_agentA')));
  });

  it('enforces self-deactivation only on users and blocks reactivation or self-suspension', async () => {
    const dbA = authed('travellerA');

    // Cannot suspend self
    await assertFails(
      updateDoc(doc(dbA, 'users', 'travellerA'), {
        status: 'suspended',
        deactivatedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // Valid active -> deactivated self-workflow
    await assertSucceeds(
      updateDoc(doc(dbA, 'users', 'travellerA'), {
        status: 'deactivated',
        deactivatedAt: serverTimestamp(),
        deactivationReason: 'Trip completed',
        updatedAt: serverTimestamp(),
      })
    );

    // Cannot self-reactivate once deactivated
    await assertFails(
      updateDoc(doc(dbA, 'users', 'travellerA'), {
        status: 'active',
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('restricts userRoles writes to super_admin and keeps consentRecords immutable', async () => {
    const dbA = authed('travellerA');
    const adminA = authed('adminA');
    const superA = authed('superA');

    await assertFails(
      setDoc(doc(adminA, 'userRoles', 'travellerB'), {
        uid: 'travellerB',
        role: 'admin',
        organisationId: null,
        assignedBy: 'adminA',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(superA, 'userRoles', 'travellerB'), {
        uid: 'travellerB',
        role: 'content_editor',
        organisationId: null,
        assignedBy: 'superA',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(doc(authed('travellerB'), 'userRoles', 'travellerB')));
    await assertFails(deleteDoc(doc(superA, 'userRoles', 'travellerB')));

    // Consent records: owner append-only
    await assertSucceeds(
      setDoc(doc(dbA, 'consentRecords', 'consent1'), {
        ownerId: 'travellerA',
        consentType: 'privacy',
        version: '2026-12',
        granted: true,
        recordedAt: serverTimestamp(),
      })
    );
    await assertFails(updateDoc(doc(dbA, 'consentRecords', 'consent1'), { granted: false }));
    await assertFails(deleteDoc(doc(superA, 'consentRecords', 'consent1')));
  });

  it('enforces organisations pending create, providerVerifications immutability, and bookingEvents read isolation', async () => {
    const dbA = authed('travellerA');
    const partnerA = authed('partnerA');
    const partnerB = authed('partnerB');
    const adminA = authed('adminA');

    await assertFails(
      setDoc(doc(dbA, 'organisations', 'orgBad'), {
        ownerUid: 'travellerA',
        name: 'Fake Approved Org',
        region: 'Goa',
        category: 'hospitality',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(dbA, 'organisations', 'orgPendingNew'), {
        ownerUid: 'travellerA',
        name: 'Goa Eco Collective',
        region: 'Goa',
        category: 'hospitality',
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      updateDoc(doc(adminA, 'organisations', 'orgPendingNew'), {
        status: 'active',
        updatedAt: serverTimestamp(),
      })
    );

    // Provider verifications: admin create only, immutable thereafter
    await assertFails(
      setDoc(doc(partnerA, 'providerVerifications', 'verBad'), {
        providerId: 'orgA',
        reviewerUid: 'partnerA',
        decision: 'approved',
        reason: 'Self approval attempt',
        verifiedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(adminA, 'providerVerifications', 'ver1'), {
        providerId: 'orgA',
        reviewerUid: 'adminA',
        decision: 'approved',
        reason: 'Documents verified.',
        verifiedAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(adminA, 'providerVerifications', 'ver1')));

    // Seed a bookingEvent & bookingRequests doc via rules-disabled setup
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = Timestamp.fromDate(new Date('2026-12-30T12:00:00Z'));
      await setDoc(doc(db, 'bookingRequests', 'req1'), {
        travellerId: 'travellerA',
        tripId: 'tripA',
        experienceId: 'expPublishedA',
        providerId: 'orgA',
        preferredDate: '2027-01-12',
        guestCount: 2,
        status: 'requested',
        idempotencyKey: 'idem-req-0001',
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, 'bookingEvents', 'evt1'), {
        bookingId: 'req1',
        travellerId: 'travellerA',
        providerId: 'orgA',
        actorUid: 'travellerA',
        fromStatus: 'none',
        toStatus: 'requested',
        createdAt: now,
      });
    });

    await assertSucceeds(getDoc(doc(dbA, 'bookingRequests', 'req1')));
    await assertSucceeds(getDoc(doc(partnerA, 'bookingEvents', 'evt1')));
    await assertFails(getDoc(doc(partnerB, 'bookingEvents', 'evt1')));
    await assertFails(
      setDoc(doc(adminA, 'bookingEvents', 'evt2'), {
        bookingId: 'req1',
        travellerId: 'travellerA',
        providerId: 'orgA',
        actorUid: 'adminA',
        fromStatus: 'requested',
        toStatus: 'confirmed',
        createdAt: serverTimestamp(),
      })
    );
  });

  it('protects visaContent, customsContent, non-secret integrationConfigs, and locks itineraries under completed trips', async () => {
    const anon = unauthed();
    const dbA = authed('travellerA');
    const editorA = authed('editorA');
    const adminA = authed('adminA');
    const superA = authed('superA');

    // visaContent & customsContent require https URL and published status for public read
    await assertFails(
      setDoc(doc(editorA, 'visaContent', 'visaBadUrl'), {
        countryCode: 'GLOBAL',
        title: 'Bad HTTP Link',
        summary: 'Insecure http source URL must be rejected.',
        officialSourceUrl: 'http://insecure.example',
        status: 'published',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(editorA, 'visaContent', 'visaPub'), {
        countryCode: 'GLOBAL',
        title: 'India e-Visa Guide',
        summary: 'Official guidance for international visitors.',
        officialSourceUrl: 'https://indianvisaonline.gov.in/',
        status: 'published',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(doc(anon, 'visaContent', 'visaPub')));

    await assertSucceeds(
      setDoc(doc(editorA, 'customsContent', 'custDraft'), {
        category: 'currency',
        title: 'Currency Rules Draft',
        summary: 'Draft customs allowance guidance.',
        officialSourceUrl: 'https://www.cbic.gov.in/',
        status: 'draft',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(getDoc(doc(anon, 'customsContent', 'custDraft')));

    // integrationConfigs: super_admin only writes, no secret keys allowed
    await assertFails(
      setDoc(doc(adminA, 'integrationConfigs', 'cfg1'), {
        provider: 'payments',
        enabled: false,
        mode: 'disabled',
        updatedBy: 'adminA',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(superA, 'integrationConfigs', 'cfgSecret'), {
        provider: 'payments',
        enabled: false,
        mode: 'disabled',
        apiKey: 'should-be-blocked',
        updatedBy: 'superA',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(superA, 'integrationConfigs', 'cfgOk'), {
        provider: 'payments',
        enabled: false,
        mode: 'disabled',
        updatedBy: 'superA',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(getDoc(doc(adminA, 'integrationConfigs', 'cfgOk')));
    await assertFails(getDoc(doc(dbA, 'integrationConfigs', 'cfgOk')));

    // Itinerary creation/update blocked on completed parent trip
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = Timestamp.fromDate(new Date('2026-12-30T12:00:00Z'));
      await setDoc(doc(db, 'itineraries', 'itinCompleted'), {
        tripId: 'tripCompletedA',
        ownerId: 'travellerA',
        title: 'Locked Kerala Plan',
        days: [{ day: 1, title: 'Arrival' }],
        createdAt: now,
        updatedAt: now,
      });
    });
    await assertFails(
      setDoc(doc(dbA, 'itineraries', 'itinNewOnCompleted'), {
        tripId: 'tripCompletedA',
        ownerId: 'travellerA',
        title: 'Should Fail',
        days: [{ day: 1, title: 'Day 1' }],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(dbA, 'itineraries', 'itinCompleted'), {
        title: 'Tampered Plan',
        updatedAt: serverTimestamp(),
      })
    );
  });
});
