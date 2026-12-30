import { Router } from 'express';
import { registerProfileSchema } from '../../../shared/schemas';
import type { DataStore } from '../../repositories/store';
import type { AuditService } from '../audit/service';
import { getAuth } from '../../middleware/auth';
import { requireVerifiedEmail } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { sendSuccess } from '../../utils/sanitize';

export function createAuthRouter(store: DataStore, audit: AuditService): Router {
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

  return router;
}
