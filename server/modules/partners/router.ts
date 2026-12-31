import { Router } from 'express';
import {
  invitePartnerMemberSchema,
  orgIdParamSchema,
  paginationQuerySchema,
} from '../../../shared/schemas';
import { canPartnerOwnerInviteRole } from '../../../shared/rbac/roles';
import type { DataStore } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import { assertOrgMemberOrRoles, requirePermission } from '../../middleware/rbac';
import { validateBody, validateParams, validateQuery } from '../../middleware/validate';
import { ForbiddenError, NotFoundError } from '../../config/errors';
import { newId, sendSuccess } from '../../utils/sanitize';

export function createPartnersRouter(store: DataStore, audit: AuditService): Router {
  const router = Router();

  router.get(
    '/organisations/:orgId/members',
    validateParams(orgIdParamSchema),
    validateQuery(paginationQuerySchema),
    async (req, res, next) => {
      try {
        assertOrgMemberOrRoles(res, req.params.orgId, ['admin', 'super_admin']);
        const q = res.locals.validatedQuery as {
          limit: number;
          cursor?: string;
          sortOrder: 'asc' | 'desc';
        };
        const page = await store.query('organisationMembers', {
          filters: [
            { field: 'organisationId', op: '==', value: req.params.orgId },
            { field: 'status', op: '==', value: 'active' },
          ],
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
    }
  );

  // Partner owners may invite ONLY 'partner_staff' inside their own organisation.
  router.post(
    '/organisations/:orgId/members',
    requirePermission('partners:manage_org_members'),
    validateParams(orgIdParamSchema),
    validateBody(invitePartnerMemberSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        assertOrgMemberOrRoles(res, req.params.orgId, ['admin', 'super_admin']);

        if (auth.role === 'partner_owner' && !canPartnerOwnerInviteRole(req.body.role)) {
          throw new ForbiddenError('Partner owners may only assign partner_staff within their organisation.');
        }

        const org = await store.get('providers', req.params.orgId);
        if (!org) throw new NotFoundError('Organisation not found.');

        const targetUser = await store.get('users', req.body.userId as string);
        if (!targetUser) throw new NotFoundError('Invited user not found.');

        if (targetUser.role === 'admin' || targetUser.role === 'super_admin') {
          throw new ForbiddenError('Cannot modify a privileged platform account via partner management.');
        }

        const now = new Date().toISOString();
        const membership = {
          id: newId('mem'),
          organisationId: org.id,
          userId: targetUser.uid,
          role: 'partner_staff' as const,
          status: 'active' as const,
          invitedBy: auth.uid,
          createdAt: now,
          updatedAt: now,
        };
        await store.set('organisationMembers', membership.id, membership);
        await store.set('users', targetUser.uid, {
          ...targetUser,
          role: 'partner_staff',
          organisationId: org.id,
          updatedAt: now,
        });
        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'partner.member_invited',
          resourceType: 'provider',
          resourceId: org.id,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata: { invitedUserId: targetUser.uid, role: 'partner_staff' },
        });
        sendSuccess(res, 201, membership);
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
