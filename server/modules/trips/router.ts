import { Router } from 'express';
import {
  createTripSchema,
  idParamSchema,
  paginationQuerySchema,
  updateTripSchema,
} from '../../../shared/schemas';
import { TRIP_TERMINAL_STATUSES, TRIP_TRANSITIONS } from '../../../shared/constants';
import type { DataStore } from '../../repositories/store';
import { getAuth } from '../../middleware/auth';
import { assertOwnerOrRoles, requirePermission, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { ConflictError, NotFoundError, ValidationError } from '../../config/errors';
import { newId, paginateArray, sendSuccess } from '../../utils/sanitize';

export function createTripsRouter(store: DataStore): Router {
  const router = Router();

  router.get('/', validateQuery(paginationQuerySchema), async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const query = res.locals.validatedQuery as {
        limit: number;
        cursor?: string;
        sortOrder: 'asc' | 'desc';
      };
      const all = await store.list('trips', 200);
      const canViewAll =
        auth.role === 'support_agent' || auth.role === 'admin' || auth.role === 'super_admin';
      const scoped = canViewAll ? all : all.filter((t) => t.ownerId === auth.uid);
      scoped.sort((a, b) =>
        query.sortOrder === 'asc'
          ? a.createdAt.localeCompare(b.createdAt)
          : b.createdAt.localeCompare(a.createdAt)
      );
      const page = paginateArray(scoped, query.limit, query.cursor);
      sendSuccess(res, 200, page.items, {
        limit: query.limit,
        nextCursor: page.nextCursor,
        hasMore: page.hasMore,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/',
    requireVerifiedEmail(),
    requirePermission('trips:manage_own'),
    validateBody(createTripSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const now = new Date().toISOString();
        const trip = {
          id: newId('trp'),
          ownerId: auth.uid, // Derived from verified token — never from client payload
          title: req.body.title as string,
          startDate: req.body.startDate as string,
          endDate: req.body.endDate as string,
          travellerCount: req.body.travellerCount as number,
          pace: req.body.pace,
          budgetTier: req.body.budgetTier,
          status: 'draft' as const,
          notes: req.body.notes as string | undefined,
          createdAt: now,
          updatedAt: now,
        };
        await store.set('trips', trip.id, trip);
        sendSuccess(res, 201, trip);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/:id', validateParams(idParamSchema), async (req, res, next) => {
    try {
      const trip = await store.get('trips', req.params.id);
      if (!trip) throw new NotFoundError('Trip not found.');
      assertOwnerOrRoles(res, trip.ownerId, ['support_agent', 'admin', 'super_admin']);
      sendSuccess(res, 200, trip);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:id',
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(updateTripSchema),
    async (req, res, next) => {
      try {
        const existing = await store.get('trips', req.params.id);
        if (!existing) throw new NotFoundError('Trip not found.');
        assertOwnerOrRoles(res, existing.ownerId, ['admin', 'super_admin']);

        if (TRIP_TERMINAL_STATUSES.has(existing.status)) {
          throw new ConflictError(
            'Completed or cancelled trips cannot be modified.',
            'TERMINAL_STATE_LOCKED'
          );
        }

        const nextStartDate = (req.body.startDate as string | undefined) ?? existing.startDate;
        const nextEndDate = (req.body.endDate as string | undefined) ?? existing.endDate;
        if (nextEndDate < nextStartDate) {
          throw new ValidationError('Invalid trip date range.', [
            { field: 'endDate', issue: 'endDate must be on or after startDate.' },
          ]);
        }

        const nextStatus = (req.body.status as string | undefined) ?? existing.status;
        if (nextStatus !== existing.status) {
          const allowedNext = TRIP_TRANSITIONS[existing.status] ?? [];
          if (!allowedNext.includes(nextStatus)) {
            throw new ConflictError(
              `Cannot transition trip from ${existing.status} to ${nextStatus}.`,
              'TERMINAL_STATE_LOCKED'
            );
          }
        }

        const updated = {
          ...existing,
          ...(req.body.title !== undefined ? { title: req.body.title as string } : {}),
          ...(req.body.startDate !== undefined ? { startDate: req.body.startDate as string } : {}),
          ...(req.body.endDate !== undefined ? { endDate: req.body.endDate as string } : {}),
          ...(req.body.travellerCount !== undefined
            ? { travellerCount: req.body.travellerCount as number }
            : {}),
          ...(req.body.pace !== undefined ? { pace: req.body.pace } : {}),
          ...(req.body.budgetTier !== undefined ? { budgetTier: req.body.budgetTier } : {}),
          ...(req.body.status !== undefined ? { status: req.body.status } : {}),
          ...(req.body.notes !== undefined ? { notes: req.body.notes as string } : {}),
          ownerId: existing.ownerId, // immutable
          createdAt: existing.createdAt, // immutable
          updatedAt: new Date().toISOString(),
        };
        await store.set('trips', existing.id, updated);
        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
