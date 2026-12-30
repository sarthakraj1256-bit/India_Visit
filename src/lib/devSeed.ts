/**
 * Development-only demo dataset for India Visit's 20 Firestore collections.
 *
 * SAFETY:
 * - Never auto-runs on application startup.
 * - Blocked unconditionally in production (`NODE_ENV === 'production'` or `PROD === true`).
 * - Requires explicit `ALLOW_DEV_SEED=true` opt-in.
 * - Uses synthetic `[DEMO]` labels and `@indiavisit-demo.local` addresses only (no real PII or secrets).
 */

export interface DevSeedEnv {
  nodeEnv?: string;
  isProd?: boolean;
  allowDevSeed?: string;
  firestoreEmulatorHost?: string;
}

export function canRunDevSeed(env: DevSeedEnv): boolean {
  if (env.isProd === true) return false;
  if (env.nodeEnv === 'production') return false;
  return env.allowDevSeed === 'true';
}

export interface DemoAccountSpec {
  uid: string;
  email: string;
  displayName: string;
  role:
    | 'traveller'
    | 'partner_owner'
    | 'partner_staff'
    | 'support_agent'
    | 'content_editor'
    | 'admin'
    | 'super_admin';
  organisationId: string | null;
  label: '[DEMO]';
}

export const DEMO_ACCOUNTS: readonly DemoAccountSpec[] = [
  {
    uid: 'demo_traveller_a',
    email: 'traveller.a@indiavisit-demo.local',
    displayName: '[DEMO] Meera Patel',
    role: 'traveller',
    organisationId: null,
    label: '[DEMO]',
  },
  {
    uid: 'demo_traveller_b',
    email: 'traveller.b@indiavisit-demo.local',
    displayName: '[DEMO] Kabir Rao',
    role: 'traveller',
    organisationId: null,
    label: '[DEMO]',
  },
  {
    uid: 'demo_partner_owner',
    email: 'partner.owner@indiavisit-demo.local',
    displayName: '[DEMO] Ananya Verma',
    role: 'partner_owner',
    organisationId: 'demo_org_rajasthan',
    label: '[DEMO]',
  },
  {
    uid: 'demo_partner_staff',
    email: 'partner.staff@indiavisit-demo.local',
    displayName: '[DEMO] Rohan Singh',
    role: 'partner_staff',
    organisationId: 'demo_org_rajasthan',
    label: '[DEMO]',
  },
  {
    uid: 'demo_support_agent',
    email: 'support.agent@indiavisit-demo.local',
    displayName: '[DEMO] Priya Nair',
    role: 'support_agent',
    organisationId: null,
    label: '[DEMO]',
  },
  {
    uid: 'demo_content_editor',
    email: 'content.editor@indiavisit-demo.local',
    displayName: '[DEMO] Devika Menon',
    role: 'content_editor',
    organisationId: null,
    label: '[DEMO]',
  },
  {
    uid: 'demo_admin',
    email: 'admin@indiavisit-demo.local',
    displayName: '[DEMO] Vikram Sen',
    role: 'admin',
    organisationId: null,
    label: '[DEMO]',
  },
  {
    uid: 'demo_super_admin',
    email: 'super.admin@indiavisit-demo.local',
    displayName: '[DEMO] Aarav Kulkarni',
    role: 'super_admin',
    organisationId: null,
    label: '[DEMO]',
  },
] as const;

export const REQUIRED_COLLECTIONS = [
  'users',
  'userRoles',
  'travellerProfiles',
  'consentRecords',
  'organisations',
  'organisationMembers',
  'destinations',
  'experiences',
  'providers',
  'providerVerifications',
  'trips',
  'itineraries',
  'bookingRequests',
  'bookingEvents',
  'visaContent',
  'customsContent',
  'supportTickets',
  'notifications',
  'auditLogs',
  'integrationConfigs',
] as const;

export type RequiredCollectionName = (typeof REQUIRED_COLLECTIONS)[number];

export interface DevSeedFixtures {
  meta: {
    environment: 'development';
    label: '[DEMO]';
    generatedAtIso: string;
    note: string;
  };
  collections: Record<RequiredCollectionName, Record<string, Record<string, unknown>>>;
}

export function buildDevSeedFixtures(referenceIso = '2026-12-30T12:00:00.000Z'): DevSeedFixtures {
  const ts = referenceIso;

  const users: Record<string, Record<string, unknown>> = {};
  const userRoles: Record<string, Record<string, unknown>> = {};
  for (const acct of DEMO_ACCOUNTS) {
    // Compact user record: NO embedded trip histories, booking arrays, or PII
    users[acct.uid] = {
      uid: acct.uid,
      displayName: acct.displayName,
      preferredLanguage: 'en',
      role: acct.role,
      organisationId: acct.organisationId,
      status: 'active',
      createdAt: ts,
      updatedAt: ts,
    };
    userRoles[acct.uid] = {
      uid: acct.uid,
      role: acct.role,
      organisationId: acct.organisationId,
      assignedBy: 'demo_super_admin',
      updatedAt: ts,
    };
  }

  return {
    meta: {
      environment: 'development',
      label: '[DEMO]',
      generatedAtIso: ts,
      note: 'Synthetic development fixtures only — never load in production.',
    },
    collections: {
      users,
      userRoles,
      travellerProfiles: {
        demo_traveller_a: {
          uid: 'demo_traveller_a',
          nationalityCode: 'IN',
          phone: '+919800000001',
          emergencyContact: {
            name: '[DEMO] Emergency Contact',
            relation: 'Sibling',
            phone: '+919800000002',
          },
          dietaryNotes: '[DEMO] Vegetarian',
          consentAcceptedAt: ts,
          updatedAt: ts,
        },
        demo_traveller_b: {
          uid: 'demo_traveller_b',
          nationalityCode: 'GB',
          phone: '+447700900001',
          consentAcceptedAt: ts,
          updatedAt: ts,
        },
      },
      consentRecords: {
        demo_consent_privacy_a: {
          ownerId: 'demo_traveller_a',
          consentType: 'privacy',
          version: '2026-12',
          granted: true,
          recordedAt: ts,
        },
        demo_consent_terms_a: {
          ownerId: 'demo_traveller_a',
          consentType: 'terms',
          version: '2026-12',
          granted: true,
          recordedAt: ts,
        },
      },
      organisations: {
        demo_org_rajasthan: {
          ownerUid: 'demo_partner_owner',
          name: '[DEMO] Courtyard Heritage Guild',
          region: 'Rajasthan',
          category: 'guide',
          status: 'active',
          createdAt: ts,
          updatedAt: ts,
        },
      },
      organisationMembers: {
        demo_mem_owner: {
          organisationId: 'demo_org_rajasthan',
          userId: 'demo_partner_owner',
          role: 'partner_owner',
          status: 'active',
          invitedBy: 'demo_admin',
        },
        demo_mem_staff: {
          organisationId: 'demo_org_rajasthan',
          userId: 'demo_partner_staff',
          role: 'partner_staff',
          status: 'active',
          invitedBy: 'demo_partner_owner',
        },
      },
      destinations: {
        demo_dest_jaipur: {
          slug: 'jaipur-demo',
          name: '[DEMO] Jaipur',
          state: 'Rajasthan',
          status: 'published',
          summary: '[DEMO] Pink City architecture, stepwells, and craft ateliers.',
          updatedAt: ts,
        },
        demo_dest_kochi: {
          slug: 'kochi-demo',
          name: '[DEMO] Kochi',
          state: 'Kerala',
          status: 'published',
          summary: '[DEMO] Coastal heritage quarters and maritime spice routes.',
          updatedAt: ts,
        },
      },
      providers: {
        demo_org_rajasthan: {
          ownerUid: 'demo_partner_owner',
          name: '[DEMO] Courtyard Heritage Guild',
          region: 'Rajasthan',
          category: 'guide',
          description: '[DEMO] Small-group architectural and craft walks.',
          contactEmail: 'guild@indiavisit-demo.local',
          verificationStatus: 'approved',
          verificationReason: '[DEMO] Approved for local emulator testing.',
          createdAt: ts,
          updatedAt: ts,
        },
      },
      providerVerifications: {
        demo_ver_rajasthan_1: {
          providerId: 'demo_org_rajasthan',
          reviewerUid: 'demo_admin',
          decision: 'approved',
          reason: '[DEMO] Synthetic KYB approval record.',
          verifiedAt: ts,
        },
      },
      experiences: {
        demo_exp_amber_walk: {
          providerId: 'demo_org_rajasthan',
          destinationId: 'demo_dest_jaipur',
          title: '[DEMO] Dawn Stepwell & Courtyard Walk',
          category: 'heritage',
          durationMinutes: 180,
          priceHintUsd: 95,
          description: '[DEMO] Architectural morning walk with conservation historians.',
          status: 'published',
          createdBy: 'demo_partner_owner',
          createdAt: ts,
          updatedAt: ts,
        },
      },
      trips: {
        demo_trip_a1: {
          ownerId: 'demo_traveller_a',
          title: '[DEMO] Winter Rajasthan Circuit',
          startDate: '2027-01-12',
          endDate: '2027-01-19',
          travellerCount: 2,
          pace: 'balanced',
          budgetTier: 'luxury',
          status: 'planning',
          notes: '[DEMO] Reference-based trip document.',
          createdAt: ts,
          updatedAt: ts,
        },
      },
      itineraries: {
        demo_itin_a1: {
          tripId: 'demo_trip_a1',
          ownerId: 'demo_traveller_a',
          title: '[DEMO] Jaipur Opening Days',
          summary: '[DEMO] Two-day orientation itinerary linked by tripId.',
          dayCount: 2,
          days: [
            { day: 1, title: '[DEMO] Walled City Arrival', destinationId: 'demo_dest_jaipur' },
            { day: 2, title: '[DEMO] Amber Fort & Stepwells', experienceId: 'demo_exp_amber_walk' },
          ],
          createdAt: ts,
          updatedAt: ts,
        },
      },
      bookingRequests: {
        demo_booking_a1: {
          travellerId: 'demo_traveller_a',
          tripId: 'demo_trip_a1',
          experienceId: 'demo_exp_amber_walk',
          providerId: 'demo_org_rajasthan',
          preferredDate: '2027-01-14',
          guestCount: 2,
          notes: '[DEMO] Morning preferred.',
          status: 'requested',
          idempotencyKey: 'demo-idem-00001',
          createdAt: ts,
          updatedAt: ts,
        },
      },
      bookingEvents: {
        demo_booking_event_1: {
          bookingId: 'demo_booking_a1',
          travellerId: 'demo_traveller_a',
          providerId: 'demo_org_rajasthan',
          actorUid: 'demo_traveller_a',
          fromStatus: 'none',
          toStatus: 'requested',
          note: '[DEMO] Booking request submitted.',
          createdAt: ts,
        },
      },
      visaContent: {
        demo_visa_e_tourist: {
          countryCode: 'GLOBAL',
          title: '[DEMO] India e-Tourist Visa Overview',
          summary: '[DEMO] Verify eligibility and timelines on the official portal.',
          details: '[DEMO] Placeholder guidance for development testing only.',
          officialSourceUrl: 'https://indianvisaonline.gov.in/',
          status: 'published',
          updatedAt: ts,
        },
      },
      customsContent: {
        demo_customs_arrival: {
          category: 'arrival_allowances',
          title: '[DEMO] Arrival Customs & Currency Declaration',
          summary: '[DEMO] Summary of common arrival customs checks for visitors.',
          details: '[DEMO] Placeholder guidance for development testing only.',
          officialSourceUrl: 'https://www.cbic.gov.in/',
          status: 'published',
          updatedAt: ts,
        },
      },
      supportTickets: {
        demo_ticket_a1: {
          ownerId: 'demo_traveller_a',
          subject: '[DEMO] Question about sunrise walk pace',
          category: 'booking',
          priority: 'normal',
          status: 'open',
          assignedAgentUid: null,
          messages: [
            {
              senderUid: 'demo_traveller_a',
              body: '[DEMO] Is the stepwell walk accessible for seniors?',
              sentAt: ts,
            },
          ],
          createdAt: ts,
          updatedAt: ts,
        },
      },
      notifications: {
        demo_notif_a1: {
          recipientUid: 'demo_traveller_a',
          title: '[DEMO] Booking Request Received',
          body: '[DEMO] Your request for Dawn Stepwell & Courtyard Walk is under review.',
          category: 'booking',
          read: false,
          createdAt: ts,
        },
      },
      auditLogs: {
        demo_audit_1: {
          actorUid: 'demo_admin',
          actorRole: 'admin',
          action: 'seed.initialized',
          resourceType: 'system',
          resourceId: 'dev_seed',
          outcome: 'success',
        },
      },
      integrationConfigs: {
        demo_cfg_payments: {
          provider: 'payments',
          enabled: false,
          mode: 'disabled',
          notes: '[DEMO] Payments disabled in local development.',
          updatedBy: 'demo_super_admin',
          updatedAt: ts,
        },
        demo_cfg_ai_concierge: {
          provider: 'ai_concierge',
          enabled: true,
          mode: 'sandbox',
          notes: '[DEMO] Non-secret toggle only — keys live in server env.',
          updatedBy: 'demo_super_admin',
          updatedAt: ts,
        },
      },
    },
  };
}
