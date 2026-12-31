import { Router } from 'express';
import {
  paginationQuerySchema,
  updateSelfUserSchema,
  userIdParamSchema,
} from '../../../shared/schemas';
import type { DataStore } from '../../repositories/store';
import { getAuth } from '../../middleware/auth';
import { assertOwnerOrRoles, requirePermission, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { NotFoundError } from '../../config/errors';
import { paginateArray, sendSuccess } from '../../utils/sanitize';

export function createUsersRouter(store: DataStore): Router {
  const router = Router();

  router.get('/me', async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const user = await store.get('users', auth.uid);
      if (!user) {
        throw new NotFoundError('User account record not found.');
      }
      sendSuccess(res, 200, user);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/me', requireVerifiedEmail(), validateBody(updateSelfUserSchema), async (req, res, next) => {
    try {
      const auth = getAuth(res);
      const existing = await store.get('users', auth.uid);
      if (!existing) {
        throw new NotFoundError('User account record not found.');
      }
      const updated = {
        ...existing,
        ...(req.body.displayName !== undefined ? { displayName: req.body.displayName } : {}),
        ...(req.body.preferredLanguage !== undefined
          ? { preferredLanguage: req.body.preferredLanguage }
          : {}),
        updatedAt: new Date().toISOString(),
      };
      await store.set('users', auth.uid, updated);
      sendSuccess(res, 200, updated);
    } catch (err) {
      next(err);
    }
  });

  router.get(
    '/',
    requirePermission('users:read_any'),
    validateQuery(paginationQuerySchema),
    async (_req, res, next) => {
      try {
        const query = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
        };
        const all = await store.list('users', 200);
        all.sort((a, b) =>
          query.sortOrder === 'asc'
            ? a.createdAt.localeCompare(b.createdAt)
            : b.createdAt.localeCompare(a.createdAt)
        );
        const page = paginateArray(all, query.limit, query.cursor);
        sendSuccess(res, 200, page.items, {
          limit: query.limit,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/:userId', validateParams(userIdParamSchema), async (req, res, next) => {
    try {
      assertOwnerOrRoles(res, req.params.userId, ['admin', 'super_admin']);
      const user = await store.get('users', req.params.userId);
      if (!user) {
        throw new NotFoundError('User not found.');
      }
      sendSuccess(res, 200, user);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
