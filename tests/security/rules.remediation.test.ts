import { describe, expect, it } from 'vitest';
import {
  BOOKING_TRANSITIONS,
  TICKET_TERMINAL_STATUSES,
  TRIP_TERMINAL_STATUSES,
} from '../../shared/constants';
import {
  createExperienceSchema,
  createProviderSchema,
  createTicketSchema,
  createTripSchema,
  upsertTravellerProfileSchema,
} from '../../shared/schemas';

describe('Security Remediation Schema & State-Machine Parity', () => {
  it('validates emergencyContact strict nested schema and E.164 phone format', () => {
    const valid = upsertTravellerProfileSchema.safeParse({
      nationalityCode: 'IN',
      phone: '+919876543210',
      emergencyContact: {
        name: 'Riya Sharma',
        relation: 'Sister',
        phone: '+919811112222',
      },
      consentAccepted: true,
    });
    expect(valid.success).toBe(true);

    // Extra unexpected field rejected
    expect(
      upsertTravellerProfileSchema.safeParse({
        nationalityCode: 'IN',
        emergencyContact: {
          name: 'Riya Sharma',
          relation: 'Sister',
          phone: '+919811112222',
          unexpected: 'nope',
        },
        consentAccepted: true,
      }).success
    ).toBe(false);

    // Missing required field rejected
    expect(
      upsertTravellerProfileSchema.safeParse({
        nationalityCode: 'IN',
        emergencyContact: {
          name: 'Riya Sharma',
          phone: '+919811112222',
        },
        consentAccepted: true,
      }).success
    ).toBe(false);

    // Malformed non-E.164 phone rejected
    expect(
      upsertTravellerProfileSchema.safeParse({
        nationalityCode: 'IN',
        emergencyContact: {
          name: 'Riya Sharma',
          relation: 'Sister',
          phone: '9811112222',
        },
        consentAccepted: true,
      }).success
    ).toBe(false);
  });

  it('validates provider creation fields and rejects unexpected fields or invalid email', () => {
    expect(
      createProviderSchema.safeParse({
        name: 'Heritage Walks Co',
        region: 'Rajasthan',
        category: 'guide',
        description: 'Curated architectural walks led by conservationists.',
        contactEmail: 'hello@heritagewalks.example',
      }).success
    ).toBe(true);

    // Self-assigning verificationStatus rejected by strict schema
    expect(
      createProviderSchema.safeParse({
        name: 'Heritage Walks Co',
        region: 'Rajasthan',
        category: 'guide',
        description: 'Curated architectural walks led by conservationists.',
        contactEmail: 'hello@heritagewalks.example',
        verificationStatus: 'approved',
      }).success
    ).toBe(false);

    // Invalid email rejected
    expect(
      createProviderSchema.safeParse({
        name: 'Heritage Walks Co',
        region: 'Rajasthan',
        category: 'guide',
        description: 'Curated architectural walks led by conservationists.',
        contactEmail: 'not-an-email',
      }).success
    ).toBe(false);
  });

  it('validates experience creation schema and blocks unauthorized status fields', () => {
    expect(
      createExperienceSchema.safeParse({
        providerId: 'orgA',
        destinationId: 'destJaipur',
        title: 'Amber Fort Dawn Walk',
        category: 'heritage',
        durationMinutes: 180,
        priceHintUsd: 120,
        description: 'Private sunrise walk exploring restored courtyards.',
      }).success
    ).toBe(true);

    // Direct status field rejected
    expect(
      createExperienceSchema.safeParse({
        providerId: 'orgA',
        destinationId: 'destJaipur',
        title: 'Amber Fort Dawn Walk',
        category: 'heritage',
        durationMinutes: 180,
        priceHintUsd: 120,
        description: 'Private sunrise walk exploring restored courtyards.',
        status: 'published',
      }).success
    ).toBe(false);

    // Out-of-range duration rejected
    expect(
      createExperienceSchema.safeParse({
        providerId: 'orgA',
        destinationId: 'destJaipur',
        title: 'Too Short Walk',
        category: 'heritage',
        durationMinutes: 5,
        priceHintUsd: 120,
        description: 'Too short to satisfy minimum duration.',
      }).success
    ).toBe(false);
  });

  it('rejects inverted trip dates and enforces same-day or forward date ranges', () => {
    expect(
      createTripSchema.safeParse({
        title: 'Jaipur Day Trip',
        startDate: '2027-01-10',
        endDate: '2027-01-10',
        travellerCount: 2,
      }).success
    ).toBe(true);

    expect(
      createTripSchema.safeParse({
        title: 'Invalid Date Trip',
        startDate: '2027-02-20',
        endDate: '2027-02-10',
        travellerCount: 2,
      }).success
    ).toBe(false);
  });

  it('validates support ticket creation strictly and matches terminal state constants', () => {
    expect(
      createTicketSchema.safeParse({
        subject: 'Airport pickup inquiry',
        category: 'booking',
        priority: 'normal',
        message: 'Could you confirm the arrival pickup window?',
      }).success
    ).toBe(true);

    // Unexpected ownership field rejected
    expect(
      createTicketSchema.safeParse({
        subject: 'Airport pickup inquiry',
        category: 'booking',
        priority: 'normal',
        message: 'Could you confirm the arrival pickup window?',
        ownerId: 'spoofedUid',
      }).success
    ).toBe(false);

    expect(TICKET_TERMINAL_STATUSES.has('resolved')).toBe(true);
    expect(TICKET_TERMINAL_STATUSES.has('closed')).toBe(true);
    expect(TRIP_TERMINAL_STATUSES.has('completed')).toBe(true);
    expect(TRIP_TERMINAL_STATUSES.has('cancelled')).toBe(true);
  });

  it('matches documented BOOKING_TRANSITIONS matrix with terminal states locked', () => {
    expect(BOOKING_TRANSITIONS.requested).toEqual(['reviewing', 'cancelled', 'declined']);
    expect(BOOKING_TRANSITIONS.reviewing).toEqual(['confirmed', 'declined', 'cancelled']);
    expect(BOOKING_TRANSITIONS.confirmed).toEqual(['completed', 'cancelled']);
    expect(BOOKING_TRANSITIONS.declined).toEqual([]);
    expect(BOOKING_TRANSITIONS.cancelled).toEqual([]);
    expect(BOOKING_TRANSITIONS.completed).toEqual([]);
  });
});
