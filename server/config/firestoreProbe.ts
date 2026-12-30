import type { Firestore } from 'firebase-admin/firestore';

export type FirestoreProbeCategory =
  | 'ok'
  | 'unconfigured'
  | 'permission_denied'
  | 'missing_credentials'
  | 'missing_database'
  | 'network_error'
  | 'unknown_error';

export interface FirestoreProbeResult {
  ok: boolean;
  category: FirestoreProbeCategory;
  projectId: string | null;
  databaseId: string;
  documentExists: boolean | null;
  grpcCode: number | string | null;
  durationMs: number;
  message: string;
}

const GRPC_CODE_NAMES: Record<number, string> = {
  4: 'DEADLINE_EXCEEDED',
  5: 'NOT_FOUND',
  7: 'PERMISSION_DENIED',
  14: 'UNAVAILABLE',
  16: 'UNAUTHENTICATED',
};

function sanitizeErrorMessage(raw: string): string {
  // Strip any bearer/JWT-like strings or private key snippets if ever present
  return raw
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/ya29\.[A-Za-z0-9._-]+/g, '[REDACTED]')
    .replace(/-----BEGIN[^-]+-----/g, '[REDACTED]')
    .slice(0, 260);
}

export function classifyFirestoreError(err: unknown): {
  category: Exclude<FirestoreProbeCategory, 'ok' | 'unconfigured'>;
  grpcCode: number | string | null;
  message: string;
} {
  const e = err as { code?: number | string; message?: string; details?: string } | null;
  const rawCode = e?.code ?? null;
  const rawMsg = `${e?.message ?? ''} ${e?.details ?? ''}`.trim();
  const lower = rawMsg.toLowerCase();

  // Permission denied (gRPC 7)
  if (
    rawCode === 7 ||
    rawCode === '7' ||
    rawCode === 'PERMISSION_DENIED' ||
    rawCode === 'permission-denied' ||
    lower.includes('permission_denied') ||
    lower.includes('missing or insufficient permissions') ||
    lower.includes('caller does not have permission') ||
    lower.includes('http 403')
  ) {
    return {
      category: 'permission_denied',
      grpcCode: typeof rawCode === 'number' ? rawCode : rawCode ?? 7,
      message: 'Server lacks IAM permission to read the named Firestore database (PERMISSION_DENIED).',
    };
  }

  // Missing / invalid credentials (gRPC 16 or ADC failure)
  if (
    rawCode === 16 ||
    rawCode === '16' ||
    rawCode === 'UNAUTHENTICATED' ||
    rawCode === 'unauthenticated' ||
    lower.includes('could not load the default credentials') ||
    lower.includes('application default credentials') ||
    lower.includes('invalid_grant') ||
    lower.includes('unauthenticated') ||
    lower.includes('no credentials')
  ) {
    return {
      category: 'missing_credentials',
      grpcCode: typeof rawCode === 'number' ? rawCode : rawCode ?? 16,
      message: 'Server could not load valid Application Default Credentials to authenticate to Firestore.',
    };
  }

  // Missing database (gRPC 5 NOT_FOUND referencing database)
  if (
    rawCode === 5 ||
    rawCode === '5' ||
    rawCode === 'NOT_FOUND' ||
    rawCode === 'not-found' ||
    (lower.includes('database') && (lower.includes('does not exist') || lower.includes('not found')))
  ) {
    return {
      category: 'missing_database',
      grpcCode: typeof rawCode === 'number' ? rawCode : rawCode ?? 5,
      message: 'The specified Firestore database ID was not found in the project (NOT_FOUND).',
    };
  }

  // Network / timeout / unavailable (gRPC 4 or 14)
  if (
    rawCode === 4 ||
    rawCode === '4' ||
    rawCode === 14 ||
    rawCode === '14' ||
    rawCode === 'UNAVAILABLE' ||
    rawCode === 'DEADLINE_EXCEEDED' ||
    rawCode === 'ENOTFOUND' ||
    rawCode === 'ECONNREFUSED' ||
    rawCode === 'ETIMEDOUT' ||
    rawCode === 'EAI_AGAIN' ||
    lower.includes('deadline_exceeded') ||
    lower.includes('unavailable') ||
    lower.includes('network') ||
    lower.includes('timeout') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound')
  ) {
    const label =
      typeof rawCode === 'number' && GRPC_CODE_NAMES[rawCode]
        ? `${rawCode} (${GRPC_CODE_NAMES[rawCode]})`
        : rawCode;
    return {
      category: 'network_error',
      grpcCode: label ?? 'NETWORK_ERROR',
      message: 'Network error or timeout while trying to reach the Firestore service.',
    };
  }

  return {
    category: 'unknown_error',
    grpcCode: rawCode,
    message: sanitizeErrorMessage(rawMsg || 'Unexpected error during Firestore read-only probe.'),
  };
}

export interface ReadOnlyFirestoreLike {
  collection(name: string): {
    doc(id: string): {
      get(): Promise<{ exists: boolean }>;
    };
  };
}

export async function probeFirestoreReadOnly(
  firestore: Firestore | ReadOnlyFirestoreLike | null,
  meta: { projectId?: string; databaseId?: string },
  timeoutMs = 10_000
): Promise<FirestoreProbeResult> {
  const projectId = meta.projectId ?? null;
  const databaseId = meta.databaseId || '(default)';
  const started = Date.now();

  if (!firestore || !projectId) {
    return {
      ok: false,
      category: 'unconfigured',
      projectId,
      databaseId,
      documentExists: null,
      grpcCode: null,
      durationMs: Date.now() - started,
      message: 'Firestore Admin SDK is not configured (missing project ID or Firestore instance).',
    };
  }

  let timer: NodeJS.Timeout | undefined;
  try {
    const readPromise = firestore.collection('__health').doc('read-only-probe').get();
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const err = new Error('Firestore read-only probe timed out.');
        (err as { code?: number }).code = 4;
        reject(err);
      }, timeoutMs);
    });

    const snap = await Promise.race([readPromise, timeoutPromise]);
    return {
      ok: true,
      category: 'ok',
      projectId,
      databaseId,
      documentExists: Boolean(snap.exists),
      grpcCode: 0,
      durationMs: Date.now() - started,
      message: snap.exists
        ? 'Read-only Firestore check succeeded (document found).'
        : 'Read-only Firestore check succeeded (database reachable and readable; probe document does not exist).',
    };
  } catch (err) {
    const classified = classifyFirestoreError(err);
    return {
      ok: false,
      category: classified.category,
      projectId,
      databaseId,
      documentExists: null,
      grpcCode: classified.grpcCode,
      durationMs: Date.now() - started,
      message: classified.message,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
