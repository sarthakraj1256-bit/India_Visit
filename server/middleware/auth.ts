import type { NextFunction, Request, Response } from 'express';
import type { AuthenticatedContext } from '../../shared/types/api';
import { isPrivilegedRole } from '../../shared/rbac/roles';
import type { AppEnv } from '../config/env';
import type { TokenVerifier } from '../config/firebase';
import type { DataStore } from '../repositories/store';
import { ForbiddenError, UnauthorizedError } from '../config/errors';

declare global {
  namespace Express {
    interface Locals {
      requestId?: string;
      auth?: AuthenticatedContext;
    }
  }
}

export function extractBearerToken(header?: string): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const token = match?.[1]?.trim();
  return token && token.length >= 10 && token.length <= 4096 ? token : null;
}

export function createAppCheckMiddleware(env: AppEnv, verifier: TokenVerifier) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!env.APP_CHECK_ENFORCED) {
      next();
      return;
    }
    const appCheckToken = req.header('x-firebase-appcheck');
    if (!appCheckToken || !verifier.verifyAppCheckToken) {
      next(new UnauthorizedError('Firebase App Check token required.', 'APP_CHECK_REQUIRED'));
      return;
    }
    try {
      await verifier.verifyAppCheckToken(appCheckToken);
      next();
    } catch {
      next(new UnauthorizedError('Invalid Firebase App Check token.', 'APP_CHECK_REQUIRED'));
    }
  };
}

export function createAuthMiddleware(
  env: AppEnv,
  verifier: TokenVerifier,
  store: DataStore
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const token = extractBearerToken(req.header('authorization'));
    if (!token) {
      next(new UnauthorizedError('Missing or malformed Authorization bearer token.'));
      return;
    }

    try {
      const verified = await verifier.verifyIdToken(token);

      // Load authoritative role/status/org from server-side store only.
      // Never trust client-supplied userId, role, or organisationId headers/body fields.
      const userRecord =
        store.kind === 'unconfigured' ? null : await store.get('users', verified.uid);

      const status = userRecord?.status ?? verified.accountStatus ?? 'active';
      if (status === 'deactivated' || verified.disabled === true) {
        next(new ForbiddenError('This account has been deactivated.', 'ACCOUNT_DEACTIVATED'));
        return;
      }
      if (status === 'suspended') {
        next(new ForbiddenError('This account is suspended.', 'ACCOUNT_SUSPENDED'));
        return;
      }

      const role = userRecord?.role ?? 'traveller';
      const organisationId = userRecord?.organisationId ?? null;

      if (env.REQUIRE_PRIVILEGED_MFA && isPrivilegedRole(role) && !verified.mfaVerified) {
        next(
          new ForbiddenError(
            'Multi-factor authentication is required for privileged accounts.',
            'MFA_REQUIRED'
          )
        );
        return;
      }

      res.locals.auth = {
        uid: verified.uid,
        email: verified.email,
        emailVerified: verified.emailVerified,
        role,
        organisationId,
        status,
        mfaVerified: verified.mfaVerified,
      };
      next();
    } catch {
      next(new UnauthorizedError('Invalid or expired authentication token.'));
    }
  };
}

export function getAuth(res: Response): AuthenticatedContext {
  if (!res.locals.auth) {
    throw new UnauthorizedError('Authentication required.');
  }
  return res.locals.auth;
}
