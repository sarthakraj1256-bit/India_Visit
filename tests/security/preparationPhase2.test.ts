import { describe, expect, it } from 'vitest';
import {
  buildArrivalWalkthrough,
  buildPreparationTimeline,
  evaluateCurrencyDeclaration,
  evaluateCustomsAllowance,
} from '../../src/lib/preparationPhase2';
import type { TravellerPreparationProfile } from '../../src/types/preparation';

function makeProfile(
  overrides: Partial<TravellerPreparationProfile> = {}
): TravellerPreparationProfile {
  return {
    uid: 'user-test-123',
    nationalityCode: 'GB',
    residenceCountryCode: 'GB',
    preferredLanguage: 'en-GB',
    purposeOfVisit: 'tourism',
    arrivalDate: '2027-03-15',
    departureDate: '2027-03-29',
    travellerCount: 2,
    isFirstVisit: true,
    arrivalEntryPoint: 'DEL',
    intendedCities: ['New Delhi', 'Jaipur'],
    arrangementsStatus: 'flights_booked',
    accessibilityNeeds: 'Step-free entrance preferred',
    dietaryNeeds: 'Vegetarian',
    consentAcceptedAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
    ...overrides,
  };
}

describe('Traveller Information Centre 2.0 — Phase 2 Tools', () => {
  it('builds a neutral dated preparation timeline relative to arrivalDate', () => {
    const res = buildPreparationTimeline(makeProfile(), '2027-01-01');
    expect(res.milestones).toHaveLength(6);
    expect(res.milestones[0].targetDate).toBe('2027-01-04'); // 70 days before 2027-03-15
    expect(res.milestones[3].targetDate).toBe('2027-03-12'); // 72h before
    expect(res.milestones[4].targetDate).toBe('2027-03-15'); // arrival day
    expect(res.milestones[0].status).toBe('due_soon');
    expect(res.milestones[4].status).toBe('upcoming');

    const midTasks = res.milestones.find((m) => m.id === 'ms_mid')?.tasks.map((t) => t.id) ?? [];
    expect(midTasks).toContain('tl_accessibility');
    expect(midTasks).toContain('tl_dietary');
  });

  it('adds port verification reminder when LAND_ICP or SEAPORT is selected', () => {
    const land = buildPreparationTimeline(
      makeProfile({ arrivalEntryPoint: 'LAND_ICP' }),
      '2026-12-01'
    );
    const earlyIds = land.milestones[0].tasks.map((t) => t.id);
    expect(earlyIds).toContain('tl_port_verify');

    const seaWalk = buildArrivalWalkthrough('SEAPORT');
    expect(seaWalk.isSpecialPort).toBe(true);
    expect(seaWalk.portNote).toContain('authorized seaport list');
  });

  it('evaluates CBIC customs baggage allowances and restricted items accurately', () => {
    const ok = evaluateCustomsAllowance({
      category: 'tourist_foreign_origin',
      dutiableGoodsInr: 20_000,
      liquorLitres: 2,
      cigarettesCount: 100,
      cigarsCount: 0,
      tobaccoGrams: 0,
      hasSatellitePhone: false,
      hasUnregisteredDrone: false,
    });
    expect(ok.allowanceInr).toBe(25_000);
    expect(ok.excessInr).toBe(0);
    expect(ok.channel).toBe('green');
    expect(ok.reasons).toHaveLength(0);

    const excess = evaluateCustomsAllowance({
      category: 'tourist_foreign_origin',
      dutiableGoodsInr: 45_000,
      liquorLitres: 3,
      cigarettesCount: 0,
      cigarsCount: 0,
      tobaccoGrams: 0,
      hasSatellitePhone: true,
      hasUnregisteredDrone: true,
    });
    expect(excess.excessInr).toBe(20_000);
    expect(excess.indicativeDutyInr).toBe(7_700);
    expect(excess.alcoholOverLimit).toBe(true);
    expect(excess.channel).toBe('red');
    expect(excess.reasons.length).toBeGreaterThanOrEqual(4);

    const resident = evaluateCustomsAllowance({
      category: 'resident_or_non_tourist',
      dutiableGoodsInr: 75_000,
      liquorLitres: 1,
      cigarettesCount: 0,
      cigarsCount: 0,
      tobaccoGrams: 0,
      hasSatellitePhone: false,
      hasUnregisteredDrone: false,
    });
    expect(resident.allowanceInr).toBe(75_000);
    expect(resident.channel).toBe('green');

    const land = evaluateCustomsAllowance({
      category: 'land_border',
      dutiableGoodsInr: 5_000,
      liquorLitres: 0,
      cigarettesCount: 0,
      cigarsCount: 0,
      tobaccoGrams: 0,
      hasSatellitePhone: false,
      hasUnregisteredDrone: false,
    });
    expect(land.allowanceInr).toBe(0);
    expect(land.channel).toBe('red');
  });

  it('evaluates RBI / FEMA currency declaration (CDF) thresholds accurately', () => {
    const clear = evaluateCurrencyDeclaration({
      inrCashNotes: 25_000,
      foreignCashUsd: 5_000,
      totalForeignExchangeUsd: 10_000,
    });
    expect(clear.cdfRequired).toBe(false);
    expect(clear.inrExceedsLimit).toBe(false);
    expect(clear.channel).toBe('green');

    const cashOver = evaluateCurrencyDeclaration({
      inrCashNotes: 0,
      foreignCashUsd: 5_500,
      totalForeignExchangeUsd: 6_000,
    });
    expect(cashOver.cdfRequired).toBe(true);
    expect(cashOver.cashExceedsCdfThreshold).toBe(true);
    expect(cashOver.channel).toBe('red');

    const totalOver = evaluateCurrencyDeclaration({
      inrCashNotes: 30_000,
      foreignCashUsd: 2_000,
      totalForeignExchangeUsd: 12_000,
    });
    expect(totalOver.inrExceedsLimit).toBe(true);
    expect(totalOver.aggregateExceedsCdfThreshold).toBe(true);
    expect(totalOver.cdfRequired).toBe(true);
    expect(totalOver.channel).toBe('red');
  });

  it('builds a 6-stage airport walkthrough tailored to entry point', () => {
    const del = buildArrivalWalkthrough('DEL');
    expect(del.steps).toHaveLength(6);
    expect(del.isSpecialPort).toBe(false);
    expect(del.portNote).toContain('Terminal 3');
  });
});
