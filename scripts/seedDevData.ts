/**
 * Development-only CLI seed runner for the local Firestore Emulator.
 *
 * Refuses to execute unless:
 *   1. NODE_ENV !== 'production'
 *   2. ALLOW_DEV_SEED === 'true'
 *   3. FIRESTORE_EMULATOR_HOST is explicitly set (prevents accidental remote writes)
 *
 * Usage (once JDK 11+ and emulator are running):
 *   ALLOW_DEV_SEED=true FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npx tsx scripts/seedDevData.ts
 */

import { initializeApp } from 'firebase/app';
import {
  connectFirestoreEmulator,
  doc,
  getFirestore,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import { buildDevSeedFixtures, canRunDevSeed } from '../src/lib/devSeed';

const PROJECT_ID = 'gen-lang-client-0966069065';

function reviveTimestamps(value: unknown): unknown {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
    return Timestamp.fromDate(new Date(value));
  }
  if (Array.isArray(value)) {
    return value.map(reviveTimestamps);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = reviveTimestamps(v);
    }
    return out;
  }
  return value;
}

async function main() {
  const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;
  if (
    !canRunDevSeed({
      nodeEnv: process.env.NODE_ENV,
      allowDevSeed: process.env.ALLOW_DEV_SEED,
      firestoreEmulatorHost: emulatorHost,
    })
  ) {
    console.error(
      'Refusing to seed: set NODE_ENV=development and ALLOW_DEV_SEED=true explicitly.'
    );
    process.exit(1);
  }

  if (!emulatorHost) {
    console.error(
      'Refusing to seed remote Firestore: set FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 to target the local emulator.'
    );
    process.exit(1);
  }

  const [host, portStr] = emulatorHost.split(':');
  const app = initializeApp({ projectId: PROJECT_ID });
  const db = getFirestore(app);
  connectFirestoreEmulator(db, host || '127.0.0.1', Number(portStr) || 8080);

  const fixtures = buildDevSeedFixtures();
  let count = 0;
  for (const [collectionName, docs] of Object.entries(fixtures.collections)) {
    for (const [docId, payload] of Object.entries(docs)) {
      await setDoc(doc(db, collectionName, docId), reviveTimestamps(payload) as Record<string, unknown>);
      count += 1;
    }
  }
  console.log(`Seeded ${count} [DEMO] documents across ${Object.keys(fixtures.collections).length} emulator collections.`);
}

main().catch((err) => {
  console.error('Dev seed failed:', err);
  process.exit(1);
});
