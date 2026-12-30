import { describe, expect, it } from 'vitest';
import {
  classifyFirestoreError,
  probeFirestoreReadOnly,
  type ReadOnlyFirestoreLike,
} from '../../server/config/firestoreProbe';

function mockFirestore(behavior: () => Promise<{ exists: boolean }>): ReadOnlyFirestoreLike {
  return {
    collection: () => ({
      doc: () => ({
        get: behavior,
      }),
    }),
  };
}

describe('Firestore Read-Only Connectivity Probe', () => {
  it('reports ok when a harmless read succeeds (even when probe document does not exist)', async () => {
    const res = await probeFirestoreReadOnly(
      mockFirestore(async () => ({ exists: false })),
      { projectId: 'gen-lang-client-0966069065', databaseId: 'ai-studio-test' }
    );
    expect(res.ok).toBe(true);
    expect(res.category).toBe('ok');
    expect(res.documentExists).toBe(false);
    expect(res.grpcCode).toBe(0);
    expect(res.projectId).toBe('gen-lang-client-0966069065');
    expect(res.databaseId).toBe('ai-studio-test');
  });

  it('reports unconfigured when firestore instance or projectId is missing', async () => {
    const res = await probeFirestoreReadOnly(null, { databaseId: 'ai-studio-test' });
    expect(res.ok).toBe(false);
    expect(res.category).toBe('unconfigured');
  });

  it('classifies gRPC 7 / PERMISSION_DENIED as permission_denied', async () => {
    const res = await probeFirestoreReadOnly(
      mockFirestore(async () => {
        const err = new Error('7 PERMISSION_DENIED: Missing or insufficient permissions.');
        (err as { code?: number }).code = 7;
        throw err;
      }),
      { projectId: 'gen-lang-client-0966069065', databaseId: 'ai-studio-test' }
    );
    expect(res.ok).toBe(false);
    expect(res.category).toBe('permission_denied');
    expect(res.grpcCode).toBe(7);
  });

  it('classifies missing ADC / gRPC 16 as missing_credentials', () => {
    const adc = classifyFirestoreError(new Error('Could not load the default credentials.'));
    expect(adc.category).toBe('missing_credentials');

    const g16 = classifyFirestoreError(Object.assign(new Error('UNAUTHENTICATED'), { code: 16 }));
    expect(g16.category).toBe('missing_credentials');
    expect(g16.grpcCode).toBe(16);
  });

  it('classifies gRPC 5 / missing database as missing_database', () => {
    const res = classifyFirestoreError(
      Object.assign(new Error('5 NOT_FOUND: Database (foo) does not exist.'), { code: 5 })
    );
    expect(res.category).toBe('missing_database');
    expect(res.grpcCode).toBe(5);
  });

  it('classifies network errors and timeouts as network_error', async () => {
    const unavailable = classifyFirestoreError(
      Object.assign(new Error('14 UNAVAILABLE: failed to connect'), { code: 14 })
    );
    expect(unavailable.category).toBe('network_error');

    const timedOut = await probeFirestoreReadOnly(
      mockFirestore(() => new Promise(() => {})),
      { projectId: 'gen-lang-client-0966069065', databaseId: 'ai-studio-test' },
      30
    );
    expect(timedOut.ok).toBe(false);
    expect(timedOut.category).toBe('network_error');
    expect(String(timedOut.grpcCode)).toContain('4');
  });

  it('redacts token-like strings from unknown error messages', () => {
    const res = classifyFirestoreError(
      new Error('Unexpected failure Bearer super-secret-token ya29.a0AfH6SMCsecret')
    );
    expect(res.category).toBe('unknown_error');
    expect(res.message).not.toContain('super-secret-token');
    expect(res.message).not.toContain('ya29.a0AfH6SMCsecret');
    expect(res.message).toContain('[REDACTED]');
  });
});
