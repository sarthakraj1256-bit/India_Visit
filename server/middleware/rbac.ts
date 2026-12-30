import type { NextFunction, Request, Response } from 'express';
import { hasPermission, type Permission, type UserRole } from '../../shared/rbac/roles';
import { ForbiddenError } from '../config/errors';
import { getAuth } from './auth';

export function requirePermission(permission: Permission) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    try {
      const auth = getAuth(res);
      if (!hasPermission(auth.role, permission)) {
        next(new ForbiddenError('You do not have permission to perform this action.'));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  const allowed = new Set<UserRole>(allowedRoles);
  return (_req: Request, res: Response, next: NextFunction): void => {
    try {
      const auth = getAuth(res);
      if (!allowed.has(auth.role)) {
        next(new ForbiddenError('Insufficient role privileges for this resource.'));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireVerifiedEmail() {
  return (_req: Request, res: Response, next: NextFunction): void => {
    try {
      const auth = getAuth(res);
      if (!auth.emailVerified) {
        next(new ForbiddenError('A verified email address is required for this action.'));
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function assertOwnerOrRoles(
  res: Response,
  ownerUid: string,
  elevatedRoles: UserRole[] = ['admin', 'super_admin']
): void {
  const auth = getAuth(res);
  if (auth.uid === ownerUid) return;
  if (elevatedRoles.includes(auth.role)) return;
  throw new ForbiddenError('You do not have access to this resource.');
}

export function assertOrgMemberOrRoles(
  res: Response,
  organisationId: string,
  elevatedRoles: UserRole[] = ['admin', 'super_admin']
): void {
  const auth = getAuth(res);
  if (elevatedRoles.includes(auth.role)) return;
  if (
    (auth.role === 'partner_owner' || auth.role === 'partner_staff') &&
    auth.organisationId === organisationId
  ) {
    return;
  }
  throw new ForbiddenError('You do not belong to the authorised organisation.');
}
