import type { NextFunction, Request, Response } from 'express';
import type { ApiErrorEnvelope } from '../../shared/types/api';
import { AppError } from '../config/errors';
import type { Logger } from '../config/logger';

export function notFoundHandler(_req: Request, res: Response): void {
  const envelope: ApiErrorEnvelope = {
    error: {
      code: 'NOT_FOUND',
      message: 'API endpoint not found.',
      requestId: String(res.locals.requestId ?? 'unknown'),
    },
  };
  res.status(404).json(envelope);
}

export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const requestId = String(res.locals.requestId ?? 'unknown');

    // Handle Express JSON body-parser size/syntax errors cleanly
    const maybeBodyErr = err as { type?: string; status?: number };
    if (maybeBodyErr?.type === 'entity.too.large') {
      res.status(413).json({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds allowed size limit.',
          requestId,
        },
      } satisfies ApiErrorEnvelope);
      return;
    }
    if (maybeBodyErr?.type === 'entity.parse.failed') {
      res.status(400).json({
        error: {
          code: 'BAD_REQUEST',
          message: 'Malformed JSON request body.',
          requestId,
        },
      } satisfies ApiErrorEnvelope);
      return;
    }

    if (err instanceof AppError) {
      if (err.statusCode >= 500) {
        logger.error('operational_server_error', {
          requestId,
          path: req.path,
          code: err.code,
          errorMessage: err.message,
        });
      }
      const envelope: ApiErrorEnvelope = {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
          requestId,
        },
      };
      res.status(err.statusCode).json(envelope);
      return;
    }

    // Never expose internal stack traces, DB error strings, or secrets to clients.
    logger.error('unhandled_error', {
      requestId,
      path: req.path,
      method: req.method,
      errorName: err instanceof Error ? err.name : 'UnknownError',
    });

    res.status(500).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
        requestId,
      },
    } satisfies ApiErrorEnvelope);
  };
}
