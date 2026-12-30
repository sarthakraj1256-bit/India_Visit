import { Router } from 'express';
import {
  createItinerarySchema,
  idParamSchema,
  updateItinerarySchema,
} from '../../../shared/schemas';
import { TRIP_TERMINAL_STATUSES } from '../../../shared/constants';
import type { DataStore } from '../../repositories/store';
import { getAuth } from '../../middleware/auth';
import { assertOwnerOrRoles, requirePermission, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams } from '../../middleware/validate';
import { ConflictError, NotFoundError } from '../../config/errors';
import { newId, sendSuccess } from '../../utils/sanitize';

export function createItinerariesRouter(store: DataStore): Router {
  const router = Router();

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
          ...req.body,
          ownerId: existing.ownerId,
          tripId: existing.tripId,
          dayCount: req.body.days ? (req.body.days as unknown[]).length : existing.dayCount,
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
