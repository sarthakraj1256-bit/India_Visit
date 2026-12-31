import { Router } from 'express';
import { auditQuerySchema } from '../../../shared/schemas';
import type { AuditService } from './service';
import { requirePermission } from '../../middleware/rbac';
import { validateQuery } from '../../middleware/validate';
import { ForbiddenError } from '../../config/errors';
import { sendSuccess } from '../../utils/sanitize';

export function createAuditRouter(audit: AuditService): Router {
  const router = Router();

  router.get(
    '/logs',
    requirePermission('audit:read'),
    validateQuery(auditQuerySchema),
    async (_req, res, next) => {
      try {
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
          actorUid?: string;
          resourceType?: string;
          outcome?: 'success' | 'denied' | 'failure';
        };
        const page = await audit.listPaged(
          {
            actorUid: q.actorUid,
            resourceType: q.resourceType,
            outcome: q.outcome,
          },
          {
            limit: q.limit,
            cursor: q.cursor,
            sortOrder: q.sortOrder,
          }
        );
        sendSuccess(res, 200, page.items, {
          limit: q.limit,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Explicit immutable protection against modification/deletion of audit trail
  router.put('/logs/:id', (_req, _res, next) => {
    next(new ForbiddenError('Audit logs are append-only and cannot be modified.'));
  });
  router.patch('/logs/:id', (_req, _res, next) => {
    next(new ForbiddenError('Audit logs are append-only and cannot be modified.'));
  });
  router.delete('/logs/:id', (_req, _res, next) => {
    next(new ForbiddenError('Audit logs are append-only and cannot be deleted.'));
  });

  return router;
}
