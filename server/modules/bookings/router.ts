import { Router, type RequestHandler } from 'express';
import {
  bookingQuerySchema,
  createBookingRequestSchema,
  idParamSchema,
  updateBookingStatusSchema,
} from '../../../shared/schemas';
import { BOOKING_TRANSITIONS, TRIP_TERMINAL_STATUSES } from '../../../shared/constants';
import type { DataStore, StoreFilter } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import { requireIdempotencyKey, saveIdempotencyResponse } from '../../middleware/idempotency';
import {
  assertOrgMemberOrRoles,
  requirePermission,
  requireVerifiedEmail,
} from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { ConflictError, ForbiddenError, NotFoundError } from '../../config/errors';
import { newId, sendSuccess } from '../../utils/sanitize';

export function createBookingsRouter(
  store: DataStore,
  audit: AuditService,
  bookingRateLimiter: RequestHandler
): Router {
  const router = Router();

  router.get('/', validateQuery(bookingQuerySchema), async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const q = res.locals.validatedQuery as {
        limit: number;
        cursor?: string;
        sortOrder: 'asc' | 'desc';
        sortBy: 'createdAt' | 'preferredDate';
        status?: string;
        tripId?: string;
        providerId?: string;
      };

      const filters: StoreFilter[] = [];
      const isPrivilegedStaff =
        auth.role === 'admin' || auth.role === 'super_admin' || auth.role === 'support_agent';
      const isPartner = auth.role === 'partner_owner' || auth.role === 'partner_staff';

      if (isPrivilegedStaff) {
        if (q.providerId) {
          filters.push({ field: 'providerId', op: '==', value: q.providerId });
        }
      } else if (isPartner) {
        if (!auth.organisationId) {
          throw new ForbiddenError('Partner account is not assigned to an organisation.');
        }
        if (q.providerId && q.providerId !== auth.organisationId) {
          throw new ForbiddenError('Partners cannot query bookings for another organisation.');
        }
        filters.push({ field: 'providerId', op: '==', value: auth.organisationId });
      } else {
        // Travellers are strictly scoped to their own booking requests
        filters.push({ field: 'travellerId', op: '==', value: auth.uid });
        if (q.providerId) {
          filters.push({ field: 'providerId', op: '==', value: q.providerId });
        }
      }

      if (q.status) {
        filters.push({ field: 'status', op: '==', value: q.status });
      }
      if (q.tripId) {
        filters.push({ field: 'tripId', op: '==', value: q.tripId });
      }

      const page = await store.query('bookings', {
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

  // Protected by rate limiting, verified email, RBAC, and mandatory Idempotency-Key
  router.post(
    '/',
    bookingRateLimiter,
    requireVerifiedEmail(),
    requirePermission('bookings:create'),
    requireIdempotencyKey(store, 'booking:create'),
    validateBody(createBookingRequestSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const trip = await store.get('trips', req.body.tripId as string);
        if (!trip) throw new NotFoundError('Referenced trip not found.');
        if (trip.ownerId !== auth.uid && auth.role !== 'admin' && auth.role !== 'super_admin') {
          throw new ForbiddenError('You may only request bookings for your own trip.');
        }
        if (TRIP_TERMINAL_STATUSES.has(trip.status)) {
          throw new ConflictError(
            'Booking requests cannot be created for completed or cancelled trips.',
            'TERMINAL_STATE_LOCKED'
          );
        }

        const experience = await store.get('experiences', req.body.experienceId as string);
        if (!experience || experience.status !== 'published') {
          throw new NotFoundError('Referenced published experience not found.');
        }

        const idempotencyKey = String(res.locals.idempotency.rawKey);
        const now = new Date().toISOString();
        const booking = {
          id: newId('bkg'),
          travellerId: auth.uid,
          tripId: trip.id,
          experienceId: experience.id,
          providerId: experience.providerId,
          preferredDate: req.body.preferredDate as string,
          guestCount: req.body.guestCount as number,
          notes: req.body.notes as string | undefined,
          status: 'requested' as const,
          idempotencyKey,
          createdAt: now,
          updatedAt: now,
        };
        await store.set('bookings', booking.id, booking);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'booking.requested',
          resourceType: 'booking',
          resourceId: booking.id,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { providerId: booking.providerId, experienceId: booking.experienceId },
        });

        const envelope = {
          data: booking,
          meta: {
            requestId: String(res.locals.requestId ?? 'unknown'),
            timestamp: now,
          },
        };
        await saveIdempotencyResponse(store, res, 201, envelope);
        res.status(201).json(envelope);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/:id/status',
    requireVerifiedEmail(),
    validateParams(idParamSchema),
    validateBody(updateBookingStatusSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const booking = await store.get('bookings', req.params.id);
        if (!booking) throw new NotFoundError('Booking request not found.');

        const nextStatus = req.body.status as string;

        // 1. Authorize caller BEFORE checking status transitions (avoids leaking state to unauthorized callers)
        const isOwnerCancel = auth.uid === booking.travellerId && nextStatus === 'cancelled';
        const isPartnerMember =
          (auth.role === 'partner_owner' || auth.role === 'partner_staff') &&
          auth.organisationId === booking.providerId;
        const isPrivilegedStaff =
          auth.role === 'support_agent' || auth.role === 'admin' || auth.role === 'super_admin';

        if (!isOwnerCancel && !isPartnerMember && !isPrivilegedStaff) {
          assertOrgMemberOrRoles(res, booking.providerId, ['support_agent', 'admin', 'super_admin']);
        }

        // 2. Enforce global state-machine policy for ALL roles (including support/admin)
        const allowedNext = BOOKING_TRANSITIONS[booking.status] ?? [];
        if (!allowedNext.includes(nextStatus)) {
          throw new ConflictError(
            `Cannot transition booking from ${booking.status} to ${nextStatus}.`,
            'TERMINAL_STATE_LOCKED'
          );
        }

        // 3. Enforce per-role transition policy matching firestore.rules
        if (!isOwnerCancel && !isPrivilegedStaff && isPartnerMember) {
          const partnerAllowed =
            (booking.status === 'requested' && (nextStatus === 'reviewing' || nextStatus === 'declined')) ||
            (booking.status === 'reviewing' && (nextStatus === 'confirmed' || nextStatus === 'declined')) ||
            (booking.status === 'confirmed' && (nextStatus === 'completed' || nextStatus === 'cancelled'));
          if (!partnerAllowed) {
            throw new ForbiddenError(
              `Partners cannot transition booking from ${booking.status} to ${nextStatus}.`
            );
          }
        }

        const updated = {
          ...booking,
          status: nextStatus as typeof booking.status,
          updatedAt: new Date().toISOString(),
        };
        await store.set('bookings', booking.id, updated);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'booking.status_changed',
          resourceType: 'booking',
          resourceId: booking.id,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { from: booking.status, to: nextStatus },
        });

        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
