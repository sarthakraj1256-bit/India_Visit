import { Router } from 'express';
import { upsertTravellerProfileSchema, userIdParamSchema } from '../../../shared/schemas';
import { TICKET_TERMINAL_STATUSES } from '../../../shared/constants';
import type { DataStore } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import { assertOwnerOrRoles, requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../config/errors';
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
        const record = {
          uid: auth.uid,
          nationalityCode: req.body.nationalityCode as string,
          phone: req.body.phone as string | undefined,
          emergencyContact: req.body.emergencyContact,
          dietaryNotes: req.body.dietaryNotes as string | undefined,
          accessibilityNotes: req.body.accessibilityNotes as string | undefined,
          consentAcceptedAt: existing?.consentAcceptedAt ?? now,
          updatedAt: now,
        };
        await store.set('travellerProfiles', auth.uid, record);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'traveller_profile.updated',
          resourceType: 'travellerProfile',
          resourceId: auth.uid,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
        });
        sendSuccess(res, existing ? 200 : 201, record);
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
