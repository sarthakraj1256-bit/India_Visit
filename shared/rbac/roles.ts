export const USER_ROLES = [
  'traveller',
  'partner_owner',
  'partner_staff',
  'support_agent',
  'content_editor',
  'admin',
  'super_admin',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const PRIVILEGED_MFA_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'admin',
  'super_admin',
]);

export const STAFF_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'support_agent',
  'content_editor',
  'admin',
  'super_admin',
]);

export type Permission =
  | 'profile:read_own'
  | 'profile:write_own'
  | 'profile:read_any'
  | 'users:read_any'
  | 'users:manage_status'
  | 'users:assign_standard_role'
  | 'users:assign_privileged_role'
  | 'trips:manage_own'
  | 'trips:read_any'
  | 'itineraries:manage_own'
  | 'itineraries:read_any'
  | 'destinations:read_public'
  | 'destinations:manage'
  | 'experiences:read_public'
  | 'experiences:manage_org'
  | 'experiences:publish'
  | 'providers:read_public'
  | 'providers:manage_org'
  | 'providers:approve'
  | 'partners:manage_org_members'
  | 'bookings:create'
  | 'bookings:read_own'
  | 'bookings:manage_org'
  | 'bookings:manage_any'
  | 'support:create'
  | 'support:read_own'
  | 'support:manage_any'
  | 'notifications:read_own'
  | 'notifications:send'
  | 'concierge:use'
  | 'admin:overview'
  | 'audit:read'
  | 'uploads:validate';

export const ROLE_PERMISSIONS: Readonly<Record<UserRole, ReadonlySet<Permission>>> = {
  traveller: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'trips:manage_own',
    'itineraries:manage_own',
    'destinations:read_public',
    'experiences:read_public',
    'providers:read_public',
    'bookings:create',
    'bookings:read_own',
    'support:create',
    'support:read_own',
    'notifications:read_own',
    'concierge:use',
    'uploads:validate',
  ]),
  partner_staff: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'destinations:read_public',
    'experiences:read_public',
    'providers:read_public',
    'bookings:manage_org',
    'support:create',
    'support:read_own',
    'notifications:read_own',
    'uploads:validate',
  ]),
  partner_owner: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'destinations:read_public',
    'experiences:read_public',
    'experiences:manage_org',
    'providers:read_public',
    'providers:manage_org',
    'partners:manage_org_members',
    'bookings:manage_org',
    'support:create',
    'support:read_own',
    'notifications:read_own',
    'uploads:validate',
  ]),
  support_agent: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'profile:read_any',
    'trips:read_any',
    'itineraries:read_any',
    'destinations:read_public',
    'experiences:read_public',
    'providers:read_public',
    'bookings:manage_any',
    'support:create',
    'support:read_own',
    'support:manage_any',
    'notifications:read_own',
    'notifications:send',
    'concierge:use',
    'uploads:validate',
  ]),
  content_editor: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'destinations:read_public',
    'destinations:manage',
    'experiences:read_public',
    'experiences:publish',
    'providers:read_public',
    'notifications:read_own',
    'concierge:use',
    'uploads:validate',
  ]),
  admin: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'profile:read_any',
    'users:read_any',
    'users:manage_status',
    'users:assign_standard_role',
    'trips:manage_own',
    'trips:read_any',
    'itineraries:manage_own',
    'itineraries:read_any',
    'destinations:read_public',
    'destinations:manage',
    'experiences:read_public',
    'experiences:manage_org',
    'experiences:publish',
    'providers:read_public',
    'providers:manage_org',
    'providers:approve',
    'partners:manage_org_members',
    'bookings:create',
    'bookings:read_own',
    'bookings:manage_org',
    'bookings:manage_any',
    'support:create',
    'support:read_own',
    'support:manage_any',
    'notifications:read_own',
    'notifications:send',
    'concierge:use',
    'admin:overview',
    'audit:read',
    'uploads:validate',
  ]),
  super_admin: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'profile:read_any',
    'users:read_any',
    'users:manage_status',
    'users:assign_standard_role',
    'users:assign_privileged_role',
    'trips:manage_own',
    'trips:read_any',
    'itineraries:manage_own',
    'itineraries:read_any',
    'destinations:read_public',
    'destinations:manage',
    'experiences:read_public',
    'experiences:manage_org',
    'experiences:publish',
    'providers:read_public',
    'providers:manage_org',
    'providers:approve',
    'partners:manage_org_members',
    'bookings:create',
    'bookings:read_own',
    'bookings:manage_org',
    'bookings:manage_any',
    'support:create',
    'support:read_own',
    'support:manage_any',
    'notifications:read_own',
    'notifications:send',
    'concierge:use',
    'admin:overview',
    'audit:read',
    'uploads:validate',
  ]),
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function isPrivilegedRole(role: UserRole): boolean {
  return PRIVILEGED_MFA_ROLES.has(role);
}

export function canAssignRole(actorRole: UserRole, targetRole: UserRole): boolean {
  if (actorRole === 'super_admin') {
    return true;
  }
  if (actorRole === 'admin') {
    return !PRIVILEGED_MFA_ROLES.has(targetRole);
  }
  return false;
}

export function canPartnerOwnerInviteRole(targetRole: UserRole): boolean {
  return targetRole === 'partner_staff';
}
