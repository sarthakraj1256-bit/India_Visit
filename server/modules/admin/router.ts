import { Router } from 'express';
import {
  assignUserRoleSchema,
  fileUploadMetadataSchema,
  idParamSchema,
  updateProviderStatusSchema,
  updateUserStatusSchema,
  userIdParamSchema,
} from '../../../shared/schemas';
import { canAssignRole, isPrivilegedRole } from '../../../shared/rbac/roles';
import type { DataStore } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import { requirePermission } from '../../middleware/rbac';
import { validateBody, validateParams } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../config/errors';
import { sendSuccess } from '../../utils/sanitize';

export function createAdminRouter(store: DataStore, audit: AuditService): Router {
  const router = Router();

  // File upload metadata security gate (available to authenticated users via /uploads/validate too)
  router.post(
    '/uploads/validate',
    requirePermission('uploads:validate'),
    validateBody(fileUploadMetadataSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const purpose = req.body.purpose as 'avatar' | 'media' | 'document';
        const fileName = req.body.fileName as string;
        let sanitizedPath: string;
        if (purpose === 'avatar') {
          sanitizedPath = `users/${auth.uid}/avatar/${fileName}`;
        } else if (purpose === 'document') {
          sanitizedPath = `users/${auth.uid}/documents/${fileName}`;
        } else {
          if (
            auth.role !== 'content_editor' &&
            auth.role !== 'admin' &&
            auth.role !== 'super_admin'
          ) {
            throw new ForbiddenError('Only editorial or admin staff may upload public destination media.');
          }
          sanitizedPath = `public/destinations/${fileName}`;
        }
        sendSuccess(res, 200, {
          accepted: true,
          sanitizedPath,
          mimeType: req.body.mimeType,
          sizeBytes: req.body.sizeBytes,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  router.get('/overview', requirePermission('admin:overview'), async (_req, res, next) => {
    try {
      const [users, trips, bookings, tickets, providers] = await Promise.all([
        store.list('users', 200),
        store.list('trips', 200),
        store.list('bookings', 200),
        store.list('supportTickets', 200),
        store.list('providers', 200),
      ]);
      sendSuccess(res, 200, {
        counts: {
          users: users.length,
          trips: trips.length,
          pendingBookings: bookings.filter((b) => b.status === 'requested').length,
          openTickets: tickets.filter((t) => t.status === 'open').length,
          pendingProviders: providers.filter((p) => p.verificationStatus === 'pending').length,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  // Strict role-assignment governance: only super_admin may grant/revoke admin or super_admin.
  router.patch(
    '/users/:userId/role',
    requirePermission('users:assign_standard_role'),
    validateParams(userIdParamSchema),
    validateBody(assignUserRoleSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const targetRole = req.body.role;

        if (!canAssignRole(auth.role, targetRole)) {
          await audit.record({
            actorUid: auth.uid,
            actorRole: auth.role,
            action: 'admin.role_assignment_denied',
            resourceType: 'user',
            resourceId: req.params.userId,
            outcome: 'denied',
            requestId: String(res.locals.requestId ?? 'unknown'),
            metadata: { attemptedRole: targetRole },
          });
          throw new ForbiddenError('Only a Super Admin can assign Admin or Super Admin roles.');
        }

        const targetUser = await store.get('users', req.params.userId);
        if (!targetUser) throw new NotFoundError('Target user not found.');

        if (isPrivilegedRole(targetUser.role) && auth.role !== 'super_admin') {
          throw new ForbiddenError('Only a Super Admin can modify a privileged account.');
        }

        const updated = {
          ...targetUser,
          role: targetRole,
          organisationId:
            req.body.organisationId !== undefined
              ? req.body.organisationId
              : targetUser.organisationId,
          updatedAt: new Date().toISOString(),
        };
        await store.set('users', targetUser.uid, updated);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'admin.role_assigned',
          resourceType: 'user',
          resourceId: targetUser.uid,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { previousRole: targetUser.role, newRole: targetRole },
        });
        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/users/:userId/status',
    requirePermission('users:manage_status'),
    validateParams(userIdParamSchema),
    validateBody(updateUserStatusSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const targetUser = await store.get('users', req.params.userId);
        if (!targetUser) throw new NotFoundError('Target user not found.');
        if (isPrivilegedRole(targetUser.role) && auth.role !== 'super_admin') {
          throw new ForbiddenError('Only a Super Admin can suspend or reactivate privileged accounts.');
        }
        const updated = {
          ...targetUser,
          status: req.body.status,
          updatedAt: new Date().toISOString(),
        };
        await store.set('users', targetUser.uid, updated);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'admin.user_status_changed',
          resourceType: 'user',
          resourceId: targetUser.uid,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { status: req.body.status },
        });
        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  router.patch(
    '/providers/:id/status',
    requirePermission('providers:approve'),
    validateParams(idParamSchema),
    validateBody(updateProviderStatusSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const provider = await store.get('providers', req.params.id);
        if (!provider) throw new NotFoundError('Provider not found.');
        const updated = {
          ...provider,
          verificationStatus: req.body.verificationStatus,
          updatedAt: new Date().toISOString(),
        };
        await store.set('providers', provider.id, updated);
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'admin.provider_status_changed',
          resourceType: 'provider',
          resourceId: provider.id,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { verificationStatus: req.body.verificationStatus },
        });
        sendSuccess(res, 200, updated);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
