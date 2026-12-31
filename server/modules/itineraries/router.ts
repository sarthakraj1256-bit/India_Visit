import { Router } from 'express';
import {
  createItinerarySchema,
  idParamSchema,
  idString,
  paginationQuerySchema,
  updateItinerarySchema,
} from '../../../shared/schemas';
import { TRIP_TERMINAL_STATUSES } from '../../../shared/constants';
import type { DataStore } from '../../repositories/store';
import { getAuth } from '../../middleware/auth';
import { assertOwnerOrRoles, requirePermission, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { ConflictError, NotFoundError } from '../../config/errors';
import { newId, paginateArray, sendSuccess } from '../../utils/sanitize';

const itineraryQuerySchema = paginationQuerySchema.extend({
  tripId: idString.optional(),
});

export function createItinerariesRouter(store: DataStore): Router {
  const router = Router();

  router.get('/', validateQuery(itineraryQuerySchema), async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const q = res.locals.validatedQuery as {
        limit: number;
        cursor?: string;
        sortOrder: 'asc' | 'desc';
        tripId?: string;
      };
      const all = await store.list('itineraries', 200);
      const canViewAll =
        auth.role === 'support_agent' || auth.role === 'admin' || auth.role === 'super_admin';
      const scoped = all
        .filter((it) => (canViewAll ? true : it.ownerId === auth.uid))
        .filter((it) => (!q.tripId || it.tripId === q.tripId))
        .sort((a, b) =>
          q.sortOrder === 'asc'
            ? a.createdAt.localeCompare(b.createdAt)
            : b.createdAt.localeCompare(a.createdAt)
        );
      const page = paginateArray(scoped, q.limit, q.cursor);
      sendSuccess(res, 200, page.items, {
        limit: q.limit,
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
    requirePermission('itineraries:manage_own'),
    validateBody(createItinerarySchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const trip = await store.get('trips', req.body.tripId as string);
        if (!trip) throw new NotFoundError('Parent trip not found.');
        assertOwnerOrRoles(res, trip.ownerId, ['admin', 'super_admin']);
        if (TRIP_TERMINAL_STATUSES.has(trip.status)) {
          throw new ConflictError(
            'Itineraries cannot be created for completed or cancelled trips.',
            'TERMINAL_STATE_LOCKED'
          );
        }

        const now = new Date().toISOString();
        const itinerary = {
          id: newId('iti'),
          tripId: trip.id,
          ownerId: trip.ownerId,
          title: req.body.title as string,
          summary: req.body.summary as string | undefined,
          dayCount: (req.body.days as unknown[]).length,
          days: req.body.days,
          createdAt: now,
          updatedAt: now,
        };
        await store.set('itineraries', itinerary.id, itinerary);
        sendSuccess(res, 201, itinerary);
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/:id', validateParams(idParamSchema), async (req, res, next) => {
    try {
      const itinerary = await store.get('itineraries', req.params.id);
      if (!itinerary) throw new NotFoundError('Itinerary not found.');
      assertOwnerOrRoles(res, itinerary.ownerId, ['support_agent', 'admin', 'super_admin']);
      sendSuccess(res, 200, itinerary);
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/:id',
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(updateItinerarySchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const existing = await store.get('itineraries', req.params.id);
        if (!existing) throw new NotFoundError('Itinerary not found.');
        assertOwnerOrRoles(res, existing.ownerId, ['admin', 'super_admin']);

        const trip = await store.get('trips', existing.tripId);
        if (
          trip &&
          TRIP_TERMINAL_STATUSES.has(trip.status) &&
          auth.role !== 'admin' &&
          auth.role !== 'super_admin'
        ) {
          throw new ConflictError(
            'Itinerary cannot be edited after the parent trip is completed or cancelled.',
            'TERMINAL_STATE_LOCKED'
          );
        }

        const updated = {
          ...existing,
          ...(req.body.title !== undefined ? { title: req.body.title as string } : {}),
          ...(req.body.summary !== undefined ? { summary: req.body.summary as string } : {}),
          ...(req.body.days !== undefined
            ? {
                days: req.body.days,
                dayCount: (req.body.days as unknown[]).length,
              }
            : {}),
          ownerId: existing.ownerId,
          tripId: existing.tripId,
          updatedAt: new Date().toISOString(),
        };
        await store.set('itineraries', existing.id, updated);
        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
