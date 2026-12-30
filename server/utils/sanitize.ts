import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { ApiSuccessEnvelope } from '../../shared/types/api';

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

export function encodeCursor(index: number): string {
  return Buffer.from(JSON.stringify({ offset: index }), 'utf8').toString('base64url');
}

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
