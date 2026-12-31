import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { IDEMPOTENCY_KEY_PATTERN } from '../../shared/constants';
import type { DataStore } from '../repositories/store';
import { AppError, ConflictError } from '../config/errors';
import { getAuth } from './auth';

export function hashIdempotencyKey(actorUid: string, scope: string, rawKey: string): string {
  return createHash('sha256').update(`${actorUid}:${scope}:${rawKey}`).digest('hex').slice(0, 40);
}

function hashPayload(body: unknown): string {
  const canonical =
    body && typeof body === 'object' && !Array.isArray(body)
      ? JSON.stringify(
          Object.keys(body as Record<string, unknown>)
            .sort()
            .reduce<Record<string, unknown>>((acc, key) => {
              acc[key] = (body as Record<string, unknown>)[key];
              return acc;
            }, {})
        )
      : JSON.stringify(body ?? null);
  return createHash('sha256').update(canonical).digest('hex');
}

export function requireIdempotencyKey(store: DataStore, scope: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const rawKey = req.header('idempotency-key')?.trim();
    if (!rawKey || !IDEMPOTENCY_KEY_PATTERN.test(rawKey)) {
      next(
        new AppError(
          400,
          'IDEMPOTENCY_KEY_REQUIRED',
          'A valid Idempotency-Key header (8-128 chars) is required for this operation.'
        )
      );
      return;
    }

    try {
      const auth = getAuth(res);
      const keyHash = hashIdempotencyKey(auth.uid, scope, rawKey);
      const payloadHash = hashPayload(req.body);
      const existing = await store.get('idempotencyKeys', keyHash);

      if (existing) {
        if (existing.actorUid !== auth.uid) {
          next(new ConflictError('Idempotency key conflict.'));
          return;
        }
        const expiresAtMs = Date.parse(existing.expiresAt);
        const isExpired = Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now();
        if (!isExpired) {
          if (existing.payloadHash && existing.payloadHash !== payloadHash) {
            next(
              new ConflictError(
                'Idempotency-Key was already used with a different request payload.',
                'IDEMPOTENCY_KEY_REUSED'
              )
            );
            return;
          }
          res.setHeader('Idempotency-Replayed', 'true');
          res.status(existing.statusCode).json(existing.responseBody);
          return;
        }
      }

      res.locals.idempotency = { keyHash, rawKey, payloadHash, actorUid: auth.uid, scope };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export async function saveIdempotencyResponse(
  store: DataStore,
  res: Response,
  statusCode: number,
  responseBody: unknown
): Promise<void> {
  const ctx = res.locals.idempotency as
    | { keyHash: string; payloadHash: string; actorUid: string; scope: string }
    | undefined;
  if (!ctx) return;

  const now = Date.now();
  await store.set('idempotencyKeys', ctx.keyHash, {
    key: ctx.keyHash,
    actorUid: ctx.actorUid,
    scope: ctx.scope,
    payloadHash: ctx.payloadHash,
    statusCode,
    responseBody,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString(),
  });
}
