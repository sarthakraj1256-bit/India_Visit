import { rateLimit } from 'express-rate-limit';
import type { Request, Response } from 'express';
import type { ApiErrorEnvelope } from '../../shared/types/api';

function jsonRateLimitHandler(_req: Request, res: Response): void {
  const body: ApiErrorEnvelope = {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please wait before trying again.',
      requestId: String(res.locals.requestId ?? 'unknown'),
    },
  };
  res.status(429).json(body);
}

export interface RateLimiters {
  general: ReturnType<typeof rateLimit>;
  bookings: ReturnType<typeof rateLimit>;
  concierge: ReturnType<typeof rateLimit>;
  admin: ReturnType<typeof rateLimit>;
}

export function createRateLimiters(overrides?: {
  generalMax?: number;
  bookingsMax?: number;
  conciergeMax?: number;
  adminMax?: number;
  windowMs?: number;
}): RateLimiters {
  const windowMs = overrides?.windowMs ?? 60_000;

  return {
    general: rateLimit({
      windowMs,
      max: overrides?.generalMax ?? 120,
      standardHeaders: true,
      legacyHeaders: false,
      handler: jsonRateLimitHandler,
    }),
    bookings: rateLimit({
      windowMs,
      max: overrides?.bookingsMax ?? 15,
      standardHeaders: true,
      legacyHeaders: false,
      handler: jsonRateLimitHandler,
    }),
    concierge: rateLimit({
      windowMs,
      max: overrides?.conciergeMax ?? 12,
      standardHeaders: true,
      legacyHeaders: false,
      handler: jsonRateLimitHandler,
    }),
    admin: rateLimit({
      windowMs,
      max: overrides?.adminMax ?? 60,
      standardHeaders: true,
      legacyHeaders: false,
      handler: jsonRateLimitHandler,
    }),
  };
}
