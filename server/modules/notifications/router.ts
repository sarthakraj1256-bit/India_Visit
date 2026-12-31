import { Router } from 'express';
import {
  createNotificationSchema,
  idParamSchema,
  paginationQuerySchema,
} from '../../../shared/schemas';
import type { DataStore } from '../../repositories/store';
import { getAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../config/errors';
import { newId, sendSuccess } from '../../utils/sanitize';

export function createNotificationsRouter(store: DataStore): Router {
  const router = Router();

  router.get('/', validateQuery(paginationQuerySchema), async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const q = res.locals.validatedQuery as {
        limit: number;
        cursor?: string;
        sortOrder: 'asc' | 'desc';
      };
      const page = await store.query('notifications', {
        filters: [{ field: 'recipientUid', op: '==', value: auth.uid }],
        orderBy: [{ field: 'createdAt', direction: q.sortOrder }],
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

  router.patch('/:id/read', validateParams(idParamSchema), async (req, res, next) => {
    try {
      const auth = getAuth(res);
      const note = await store.get('notifications', req.params.id);
      if (!note) throw new NotFoundError('Notification not found.');
      if (note.recipientUid !== auth.uid) {
        throw new ForbiddenError('Cannot modify another user notification.');
      }
      const updated = { ...note, read: true };
      await store.set('notifications', note.id, updated);
      sendSuccess(res, 200, updated);
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requirePermission('notifications:send'),
    validateBody(createNotificationSchema),
    async (req, res, next) => {
      try {
        const record = {
          id: newId('ntf'),
          recipientUid: req.body.recipientUid as string,
          title: req.body.title as string,
          body: req.body.body as string,
          category: req.body.category,
          read: false,
          createdAt: new Date().toISOString(),
        };
        await store.set('notifications', record.id, record);
        sendSuccess(res, 201, record);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
