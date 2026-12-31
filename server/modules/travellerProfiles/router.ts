import { Router } from 'express';
import {
  updateSavedItemSchema,
  upsertTravellerProfileSchema,
  userIdParamSchema,
} from '../../../shared/schemas';
import { TICKET_TERMINAL_STATUSES } from '../../../shared/constants';
import type { TravellerProfileRecord } from '../../../shared/types/api';
import type { DataStore } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import { assertOwnerOrRoles, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError, ValidationError } from '../../config/errors';
import { sendSuccess } from '../../utils/sanitize';

export function createTravellerProfilesRouter(store: DataStore, audit: AuditService): Router {
  const router = Router();

  router.get('/me', async (_req, res, next) => {
    try {
      const auth = getAuth(res);
      const profile = await store.get('travellerProfiles', auth.uid);
      if (!profile) {
        throw new NotFoundError('Traveller profile has not been created yet.');
      }
      sendSuccess(res, 200, profile);
    } catch (err) {
      next(err);
    }
  });

  router.put(
    '/me',
    requireVerifiedEmail(),
    validateBody(upsertTravellerProfileSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const now = new Date().toISOString();
        const existing = await store.get('travellerProfiles', auth.uid);

        const nextStart =
          req.body.plannedTravelStart !== undefined
            ? (req.body.plannedTravelStart as string)
            : existing?.plannedTravelStart;
        const nextEnd =
          req.body.plannedTravelEnd !== undefined
            ? (req.body.plannedTravelEnd as string)
            : existing?.plannedTravelEnd;
        if (nextStart && nextEnd && nextEnd < nextStart) {
          throw new ValidationError('Invalid travel date range.', [
            { field: 'plannedTravelEnd', issue: 'plannedTravelEnd must be on or after plannedTravelStart.' },
          ]);
        }

        // Explicitly pick validated fields (never spread raw request body)
        const record: TravellerProfileRecord = {
          uid: auth.uid,
          nationalityCode: req.body.nationalityCode as string,
          passportCountryCode:
            req.body.passportCountryCode !== undefined
              ? (req.body.passportCountryCode as string)
              : existing?.passportCountryCode,
          phone:
            req.body.phone !== undefined ? (req.body.phone as string) : existing?.phone,
          emergencyContact:
            req.body.emergencyContact !== undefined
              ? req.body.emergencyContact
              : existing?.emergencyContact,
          dietaryNotes:
            req.body.dietaryNotes !== undefined
              ? (req.body.dietaryNotes as string)
              : existing?.dietaryNotes,
          accessibilityNotes:
            req.body.accessibilityNotes !== undefined
              ? (req.body.accessibilityNotes as string)
              : existing?.accessibilityNotes,
          travelPreferences:
            req.body.travelPreferences !== undefined
              ? req.body.travelPreferences
              : existing?.travelPreferences,
          plannedTravelStart: nextStart,
          plannedTravelEnd: nextEnd,
          defaultTravellerCount:
            req.body.defaultTravellerCount !== undefined
              ? (req.body.defaultTravellerCount as number)
              : existing?.defaultTravellerCount,
          savedDestinationIds:
            req.body.savedDestinationIds !== undefined
              ? Array.from(new Set(req.body.savedDestinationIds as string[])).slice(0, 50)
              : existing?.savedDestinationIds,
          savedExperienceIds:
            req.body.savedExperienceIds !== undefined
              ? Array.from(new Set(req.body.savedExperienceIds as string[])).slice(0, 50)
              : existing?.savedExperienceIds,
          consentAcceptedAt: existing?.consentAcceptedAt ?? now,
          updatedAt: now,
        };

        // Strip undefined keys before persistence
        const cleaned = Object.fromEntries(
          Object.entries(record).filter(([, value]) => value !== undefined)
        ) as unknown as TravellerProfileRecord;

        await store.set('travellerProfiles', auth.uid, cleaned);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'traveller_profile.updated',
          resourceType: 'travellerProfile',
          resourceId: auth.uid,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: {
            fields: Object.keys(req.body).filter((k) => k !== 'consentAccepted').sort().join(','),
          },
        });
        sendSuccess(res, existing ? 200 : 201, cleaned);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/me/saved',
    requireVerifiedEmail(),
    validateBody(updateSavedItemSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const existing = await store.get('travellerProfiles', auth.uid);
        if (!existing) {
          throw new NotFoundError('Complete your traveller profile before saving items.');
        }

        const kind = req.body.kind as 'destination' | 'experience';
        const itemId = req.body.itemId as string;
        const action = req.body.action as 'add' | 'remove';
        const field = kind === 'destination' ? 'savedDestinationIds' : 'savedExperienceIds';
        const current = new Set(existing[field] ?? []);
        if (action === 'add') {
          if (current.size >= 50 && !current.has(itemId)) {
            throw new ValidationError('Maximum saved item limit reached (50).');
          }
          current.add(itemId);
        } else {
          current.delete(itemId);
        }

        const updated: TravellerProfileRecord = {
          ...existing,
          [field]: Array.from(current),
          updatedAt: new Date().toISOString(),
        };
        await store.set('travellerProfiles', auth.uid, updated);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'traveller_profile.saved_updated',
          resourceType: 'travellerProfile',
          resourceId: auth.uid,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { kind, action, itemId },
        });
        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  // Strict PII isolation: owner, admin/super_admin, or support_agent with active ticket-scoped grant
  router.get('/:userId', validateParams(userIdParamSchema), async (req, res, next) => {
    try {
      const auth = getAuth(res);
      const targetUid = req.params.userId;

      if (auth.role === 'support_agent' && auth.uid !== targetUid) {
        const grantId = `${targetUid}_${auth.uid}`;
        const grant = await store.get('supportPiiGrants', grantId);
        const nowMs = Date.now();
        const expiresMs = grant ? Date.parse(grant.expiresAt) : NaN;
        const ticket = grant ? await store.get('supportTickets', grant.ticketId) : null;
        const hasValidGrant = Boolean(
          grant &&
            grant.travellerUid === targetUid &&
            grant.agentUid === auth.uid &&
            grant.active &&
            Number.isFinite(expiresMs) &&
            expiresMs > nowMs &&
            ticket &&
            ticket.ownerId === targetUid &&
            ticket.assignedAgentUid === auth.uid &&
            !TICKET_TERMINAL_STATUSES.has(ticket.status)
        );
        if (!hasValidGrant) {
          await audit.record({
            actorUid: auth.uid,
            actorRole: auth.role,
            action: 'traveller_profile.pii_access_denied',
            resourceType: 'travellerProfile',
            resourceId: targetUid,
            outcome: 'denied',
            requestId: String(res.locals.requestId ?? 'unknown'),
          });
          throw new ForbiddenError(
            'Support agents require an active, unexpired ticket-scoped grant tied to an open assigned ticket to access traveller PII.'
          );
        }
      } else {
        assertOwnerOrRoles(res, targetUid, ['admin', 'super_admin']);
      }

      const profile = await store.get('travellerProfiles', targetUid);
      if (!profile) {
        throw new NotFoundError('Traveller profile not found.');
      }
      if (auth.uid !== targetUid) {
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'traveller_profile.pii_accessed',
          resourceType: 'travellerProfile',
          resourceId: targetUid,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
        });
      }
      sendSuccess(res, 200, profile);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
