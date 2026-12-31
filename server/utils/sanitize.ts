import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { ApiSuccessEnvelope } from '../../shared/types/api';
import { ValidationError } from '../config/errors';

const OPERATOR_KEY_PATTERN = /^\$/;

export function hasInjectionOperatorKeys(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) {
    return value.some((item) => hasInjectionOperatorKeys(item, depth + 1));
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (OPERATOR_KEY_PATTERN.test(k) || k === '__proto__' || k === 'constructor' || k === 'prototype') {
      return true;
    }
    if (hasInjectionOperatorKeys(v, depth + 1)) {
      return true;
    }
  }
  return false;
}

export function sanitizePlainText(input: string): string {
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/[<>]/g, '')
    .trim();
}

export type CursorScalar = string | number | boolean | null;

export interface KeysetCursorPayload {
  /** Sort field value(s) from the last returned document. */
  v: CursorScalar[];
  /** Document ID tie-breaker from the last returned document. */
  id: string;
  /** Primary sort field name (prevents cross-query cursor replay). */
  f: string;
  /** Primary sort direction (prevents cursor reuse across asc/desc). */
  d: 'asc' | 'desc';
}

const VALID_CURSOR_ID = /^[a-zA-Z0-9_-]{1,128}$/;

export function encodeKeysetCursor(payload: KeysetCursorPayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeKeysetCursor(
  cursor: string,
  expectedSortField: string,
  expectedSortOrder: 'asc' | 'desc'
): KeysetCursorPayload {
  if (!cursor || cursor.length > 256 || !/^[A-Za-z0-9_-]+$/.test(cursor)) {
    throw new ValidationError('Invalid pagination cursor format.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw new ValidationError('Invalid pagination cursor encoding.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ValidationError('Invalid pagination cursor structure.');
  }
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    !VALID_CURSOR_ID.test(obj.id) ||
    typeof obj.f !== 'string' ||
    (obj.d !== 'asc' && obj.d !== 'desc') ||
    !Array.isArray(obj.v) ||
    obj.v.length < 1 ||
    obj.v.length > 4
  ) {
    throw new ValidationError('Invalid pagination cursor fields.');
  }
  for (const scalar of obj.v) {
    if (
      scalar !== null &&
      typeof scalar !== 'string' &&
      typeof scalar !== 'number' &&
      typeof scalar !== 'boolean'
    ) {
      throw new ValidationError('Invalid pagination cursor value.');
    }
    if (typeof scalar === 'number' && !Number.isFinite(scalar)) {
      throw new ValidationError('Invalid pagination cursor numeric value.');
    }
    if (typeof scalar === 'string' && scalar.length > 160) {
      throw new ValidationError('Invalid pagination cursor string length.');
    }
  }
  if (obj.f !== expectedSortField || obj.d !== expectedSortOrder) {
    throw new ValidationError('Pagination cursor does not match requested sort field or order.');
  }
  return {
    v: obj.v as CursorScalar[],
    id: obj.id,
    f: obj.f,
    d: obj.d,
  };
}

/** @deprecated Use keyset cursors via DataStore.query() instead of offset pagination. */
export function encodeCursor(index: number): string {
  return Buffer.from(JSON.stringify({ offset: index }), 'utf8').toString('base64url');
}

/** @deprecated Use decodeKeysetCursor() instead of offset pagination. */
export function decodeCursor(cursor?: string): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      offset?: unknown;
    };
    if (typeof parsed.offset === 'number' && Number.isInteger(parsed.offset) && parsed.offset >= 0) {
      return parsed.offset;
    }
    return 0;
  } catch {
    return 0;
  }
}

/** @deprecated Use DataStore.query() with keyset cursor pagination instead. */
export function paginateArray<T>(
  items: T[],
  limit: number,
  cursor?: string
): { items: T[]; nextCursor: string | null; hasMore: boolean } {
  const start = decodeCursor(cursor);
  const sliced = items.slice(start, start + limit);
  const hasMore = start + limit < items.length;
  return {
    items: sliced,
    nextCursor: hasMore ? encodeCursor(start + limit) : null,
    hasMore,
  };
}

export function newId(prefix?: string): string {
  const raw = randomUUID().replace(/-/g, '');
  return prefix ? `${prefix}_${raw.slice(0, 20)}` : raw.slice(0, 24);
}

export function sendSuccess<T>(
  res: Response,
  statusCode: number,
  data: T,
  extraMeta?: Partial<ApiSuccessEnvelope<T>['meta']>
): void {
  const requestId = String(res.locals.requestId ?? 'unknown');
  const envelope: ApiSuccessEnvelope<T> = {
    data,
    meta: {
      requestId,
      timestamp: new Date().toISOString(),
      ...extraMeta,
    },
  };
  res.status(statusCode).json(envelope);
}
