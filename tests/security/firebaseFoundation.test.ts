import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildDevSeedFixtures,
  canRunDevSeed,
  DEMO_ACCOUNTS,
  REQUIRED_COLLECTIONS,
} from '../../src/lib/devSeed';

vi.mock('@/src/lib/firebase', () => ({
  auth: { currentUser: null },
  storage: {},
}));

import {
  buildSafeObjectName,
  STORAGE_LIMITS,
  validateUploadFile,
} from '../../src/lib/storageClient';

describe('Firebase Foundation — Blueprint, Storage Client & Dev Seed Safety', () => {
  it('defines all 20 required collections in firebase-blueprint.json', () => {
    const blueprint = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
    ) as { firestore: Record<string, unknown>; entities: Record<string, unknown> };

    const paths = Object.keys(blueprint.firestore);
    for (const col of REQUIRED_COLLECTIONS) {
      expect(paths.some((p) => p.startsWith(`/${col}/`))).toBe(true);
    }
    expect(Object.keys(blueprint.entities)).toContain('TripPlan');
    expect(Object.keys(blueprint.entities)).toContain('SharedItinerary');
    expect(Object.keys(blueprint.entities)).toContain('TravellerPreparationProfile');
    expect(Object.keys(blueprint.entities)).toContain('InformationArticle');
    expect(Object.keys(blueprint.entities)).toContain('OfficialSource');
    expect(Object.keys(blueprint.entities)).toHaveLength(31);
  });

  it('enforces safe Storage filename generation and strict MIME/size/extension validation', () => {
    expect(buildSafeObjectName('image/jpeg', 'avatar-01')).toBe('avatar-01.jpg');
    expect(buildSafeObjectName('application/pdf', 'visa_doc')).toBe('visa_doc.pdf');
    expect(() => buildSafeObjectName('image/svg+xml', 'bad')).toThrow(/Unsupported file type/i);
    expect(() => buildSafeObjectName('text/html', 'xss')).toThrow(/Unsupported file type/i);

    // Valid uploads pass
    expect(() =>
      validateUploadFile({ name: 'photo.webp', type: 'image/webp', size: 1024 }, 'avatar')
    ).not.toThrow();
    expect(() =>
      validateUploadFile({ name: 'itinerary.pdf', type: 'application/pdf', size: 4096 }, 'document')
    ).not.toThrow();

    // Blocked dangerous extensions, traversal, MIME mismatches, and oversizes
    expect(() =>
      validateUploadFile({ name: 'vector.svg', type: 'image/jpeg', size: 100 }, 'avatar')
    ).toThrow(/blocked/i);
    expect(() =>
      validateUploadFile({ name: 'page.html', type: 'application/pdf', size: 100 }, 'document')
    ).toThrow(/blocked/i);
    expect(() =>
      validateUploadFile({ name: 'fake.pdf', type: 'image/jpeg', size: 100 }, 'avatar')
    ).toThrow(/does not match/i);
    expect(() =>
      validateUploadFile({ name: 'photo.jpg', type: 'application/pdf', size: 100 }, 'document')
    ).toThrow(/does not match/i);
    expect(() =>
      validateUploadFile({ name: 'photo.png', type: 'image/jpeg', size: 100 }, 'avatar')
    ).toThrow(/does not match/i);
    expect(() =>
      validateUploadFile({ name: 'noext', type: 'image/png', size: 100 }, 'avatar')
    ).toThrow(/does not match/i);
    expect(() =>
      validateUploadFile({ name: '../escape.png', type: 'image/png', size: 100 }, 'avatar')
    ).toThrow(/Invalid filename path/i);
    expect(() =>
      validateUploadFile({ name: 'doc.pdf', type: 'application/pdf', size: 500 }, 'avatar')
    ).toThrow(/JPEG, PNG, or WebP/i);
    expect(() =>
      validateUploadFile(
        { name: 'huge.png', type: 'image/png', size: STORAGE_LIMITS.AVATAR_MAX_BYTES + 1 },
        'avatar'
      )
    ).toThrow(/2 MB/i);
    expect(() =>
      validateUploadFile(
        { name: 'huge.pdf', type: 'application/pdf', size: STORAGE_LIMITS.DOCUMENT_MAX_BYTES + 1 },
        'document'
      )
    ).toThrow(/10 MB/i);
    expect(() =>
      validateUploadFile({ name: 'empty.png', type: 'image/png', size: 0 }, 'avatar')
    ).toThrow(/between 1 byte/i);
  });

  it('refuses dev seed execution in production or without explicit ALLOW_DEV_SEED=true', () => {
    expect(canRunDevSeed({ nodeEnv: 'production', allowDevSeed: 'true' })).toBe(false);
    expect(canRunDevSeed({ isProd: true, allowDevSeed: 'true' })).toBe(false);
    expect(canRunDevSeed({ nodeEnv: 'development', allowDevSeed: 'false' })).toBe(false);
    expect(canRunDevSeed({ nodeEnv: 'development' })).toBe(false);
    expect(canRunDevSeed({ nodeEnv: 'development', allowDevSeed: 'true' })).toBe(true);
  });

  it('generates clearly labelled [DEMO] fixtures across all 20 collections without embedded trip histories', () => {
    const fixtures = buildDevSeedFixtures();
    expect(fixtures.meta.environment).toBe('development');
    expect(fixtures.meta.label).toBe('[DEMO]');

    for (const col of REQUIRED_COLLECTIONS) {
      expect(Object.keys(fixtures.collections[col] ?? {}).length).toBeGreaterThanOrEqual(1);
    }

    for (const acct of DEMO_ACCOUNTS) {
      expect(acct.email).toMatch(/@indiavisit-demo\.local$/);
      expect(acct.displayName).toContain('[DEMO]');
      const userDoc = fixtures.collections.users[acct.uid];
      expect(userDoc).toBeDefined();
      expect(userDoc).not.toHaveProperty('trips');
      expect(userDoc).not.toHaveProperty('bookings');
      expect(userDoc).not.toHaveProperty('itineraries');
    }

    // Non-secret integration config only
    for (const cfg of Object.values(fixtures.collections.integrationConfigs)) {
      expect(cfg).not.toHaveProperty('apiKey');
      expect(cfg).not.toHaveProperty('secret');
      expect(cfg).not.toHaveProperty('token');
    }
  });
});
