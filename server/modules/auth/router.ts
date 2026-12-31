import { Router } from 'express';
import { deactivateAccountSchema, registerProfileSchema } from '../../../shared/schemas';
import {
  UnconfiguredAccountLifecycle,
  type AccountLifecycleAdapter,
} from '../../config/firebase';
import type { DataStore } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import { requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { ForbiddenError } from '../../config/errors';
import { sendSuccess } from '../../utils/sanitize';

export function createAuthRouter(
  store: DataStore,
  audit: AuditService,
  accountLifecycle: AccountLifecycleAdapter = new UnconfiguredAccountLifecycle()
): Router {
  const router = Router();

  router.get('/session', (req, res) => {
    const auth = getAuth(res);
    sendSuccess(res, 200, {
      uid: auth.uid,
      emailVerified: auth.emailVerified,
      role: auth.role,
      organisationId: auth.organisationId,
      status: auth.status,
      mfaVerified: auth.mfaVerified,
    });
  });

  // Always registers new accounts as 'traveller' — privileged fields rejected by .strict() Zod schema.
  router.post(
    '/register-profile',
    requireVerifiedEmail(),
    validateBody(registerProfileSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        const existing = await store.get('users', auth.uid);
        if (existing) {
          sendSuccess(res, 200, {
            uid: existing.uid,
            displayName: existing.displayName,
            role: existing.role,
            preferredLanguage: existing.preferredLanguage,
            status: existing.status,
          });
          return;
        }

        const now = new Date().toISOString();
        const record = {
          uid: auth.uid,
          displayName: req.body.displayName as string,
          email: auth.email,
          emailVerified: auth.emailVerified,
          role: 'traveller' as const,
          organisationId: null,
          status: 'active' as const,
          preferredLanguage: req.body.preferredLanguage as string,
          createdAt: now,
          updatedAt: now,
        };
        await store.set('users', auth.uid, record);
        await audit.record({
          actorUid: auth.uid,
          actorRole: 'traveller',
          action: 'user.profile_registered',
          resourceType: 'user',
          resourceId: auth.uid,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
        });

        sendSuccess(res, 201, {
          uid: record.uid,
          displayName: record.displayName,
          role: record.role,
          preferredLanguage: record.preferredLanguage,
          status: record.status,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // Trusted account deactivation: fails closed (503) if Admin Auth disablement/revocation is unavailable.
  router.post(
    '/deactivate',
    requireVerifiedEmail(),
    validateBody(deactivateAccountSchema),
    async (req, res, next) => {
      try {
        const auth = getAuth(res);
        if (auth.status !== 'active') {
          throw new ForbiddenError('Account is not active.', 'ACCOUNT_DEACTIVATED');
        }

        // Disable Firebase Auth user, set accountStatus=deactivated custom claim, and revoke refresh tokens FIRST.
        const lifecycleResult = await accountLifecycle.disableAndRevokeUser(auth.uid);
        const now = new Date().toISOString();
        const existing = await store.get('users', auth.uid);

        if (existing) {
          await store.set('users', auth.uid, {
            ...existing,
            status: 'deactivated',
            updatedAt: now,
          });
        }

        await audit.record({
          actorUid: auth.uid,
          actorRole: auth.role,
          action: 'user.account_deactivated',
          resourceType: 'user',
          resourceId: auth.uid,
          outcome: 'success',
          requestId: String(res.locals.requestId ?? 'unknown'),
          metadata:
            typeof req.body.reason === 'string' && req.body.reason.length > 0
              ? { reason: req.body.reason }
              : undefined,
        });

        sendSuccess(res, 200, {
          uid: auth.uid,
          status: 'deactivated',
          deactivatedAt: now,
          ...lifecycleResult,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  return router;
}
