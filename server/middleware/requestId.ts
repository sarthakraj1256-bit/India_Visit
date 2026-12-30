import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import type { Logger } from '../config/logger';

const SAFE_REQ_ID = /^[a-zA-Z0-9_-]{8,64}$/;

export function createRequestIdMiddleware(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const incoming = req.header('x-request-id');
    const requestId = incoming && SAFE_REQ_ID.test(incoming) ? incoming : randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const start = Date.now();
    res.on('finish', () => {
      if (!req.path.startsWith('/api/') && res.statusCode < 400) {
        return;
      }
      const durationMs = Date.now() - start;
      const uid = res.locals.auth?.uid as string | undefined;
      logger.info('http_request', {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs,
        uid: uid ?? null,
      });
    });

    next();
  };
}
