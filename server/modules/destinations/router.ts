import { Router } from 'express';
import {
  createDestinationSchema,
  destinationQuerySchema,
  slugParamSchema,
} from '../../../shared/schemas';
import type { DataStore, StoreFilter } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import type { RequestHandler } from 'express';
import { getAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { ConflictError, NotFoundError } from '../../config/errors';
import { newId, sendSuccess } from '../../utils/sanitize';

export function createDestinationsRouter(
  store: DataStore,
  audit: AuditService,
  requireAuth: RequestHandler
): Router {
  const router = Router();

  // Public catalog read (published records only — ignores any client-supplied status filter)
  router.get('/', validateQuery(destinationQuerySchema), async (_req, res, next) => {
    try {
      const q = res.locals.validatedQuery as {
        limit: number;
        cursor?: string;
        sortOrder: 'asc' | 'desc';
        sortBy: 'name' | 'createdAt';
        category?: string;
        state?: string;
      };
      const filters: StoreFilter[] = [{ field: 'status', op: '==', value: 'published' }];
      if (q.category) {
        filters.push({ field: 'category', op: '==', value: q.category });
      }
      if (q.state) {
        filters.push({ field: 'state', op: '==', value: q.state });
      }
      const page = await store.query('destinations', {
        filters,
        orderBy: [{ field: q.sortBy, direction: q.sortOrder }],
        limit: q.limit,
        cursor: q.cursor,
      });
      sendSuccess(res, 200, page.items, {
        limit: q.limit,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:slug', validateParams(slugParamSchema), async (req, res, next) => {
    try {
      const page = await store.query('destinations', {
        filters: [
          { field: 'slug', op: '==', value: req.params.slug },
          { field: 'status', op: '==', value: 'published' },
        ],
        limit: 1,
      });
      const found = page.items[0];
      if (!found) throw new NotFoundError('Destination not found.');
      sendSuccess(res, 200, found);
    } catch (err) {
      next(err);
    }
  });

  // Privileged editorial creation
  router.post(
    '/',
    requireAuth,
    requirePermission('destinations:manage'),
    validateBody(createDestinationSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const existing = await store.query('destinations', {
          filters: [{ field: 'slug', op: '==', value: req.body.slug as string }],
          limit: 1,
        });
        if (existing.items.length > 0) {
          throw new ConflictError('A destination with this slug already exists.');
        }

        const now = new Date().toISOString();
        const dest = {
          id: newId('dst'),
          slug: req.body.slug as string,
          name: req.body.name as string,
          state: req.body.state as string,
          category: req.body.category,
          seasonWindow: req.body.seasonWindow as string,
          suggestedDays: req.body.suggestedDays as string,
          summary: req.body.summary as string,
          status: req.body.status,
          createdBy: auth.uid,
          createdAt: now,
          updatedAt: now,
        };
        await store.set('destinations', dest.id, dest);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'destination.created',
          resourceType: 'destination',
          resourceId: dest.id,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { status: dest.status },
        });
        sendSuccess(res, 201, dest);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
