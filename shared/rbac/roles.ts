export const USER_ROLES = [
  'traveller',
  'partner_owner',
  'partner_staff',
  'support_agent',
  'content_editor',
  'content_reviewer',
  'read_only_admin',
  'admin',
  'super_admin',
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const PRIVILEGED_MFA_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'admin',
  'super_admin',
]);

export const CMS_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'content_editor',
  'content_reviewer',
  'read_only_admin',
  'admin',
  'super_admin',
]);

export const STAFF_ROLES: ReadonlySet<UserRole> = new Set<UserRole>([
  'support_agent',
  'content_editor',
  'content_reviewer',
  'read_only_admin',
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
  | 'uploads:validate'
  | 'info_cms:view'
  | 'info_cms:create_draft'
  | 'info_cms:edit_own_draft'
  | 'info_cms:edit_any'
  | 'info_cms:submit_review'
  | 'info_cms:review'
  | 'info_cms:approve'
  | 'info_cms:publish'
  | 'info_cms:archive'
  | 'info_cms:delete'
  | 'info_cms:manage_sources'
  | 'info_cms:manage_categories'
  | 'info_cms:manage_roles'
  | 'info_cms:manage_settings'
  | 'info_cms:audit_read';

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
    // Phase 3 CMS: editors can draft, edit own drafts, submit for review; CANNOT approve, publish, delete, or read audit logs
    'info_cms:view',
    'info_cms:create_draft',
    'info_cms:edit_own_draft',
    'info_cms:submit_review',
  ]),
  content_reviewer: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'destinations:read_public',
    'experiences:read_public',
    'providers:read_public',
    'notifications:read_own',
    'uploads:validate',
    // Phase 3 CMS: reviewers inspect submissions, verify sources, approve/reject (never own articles); CANNOT change admin permissions or delete
    'info_cms:view',
    'info_cms:review',
    'info_cms:approve',
    'info_cms:manage_sources',
    'info_cms:audit_read',
  ]),
  read_only_admin: new Set<Permission>([
    'profile:read_own',
    'profile:write_own',
    'destinations:read_public',
    'experiences:read_public',
    'providers:read_public',
    'notifications:read_own',
    'audit:read',
    // Phase 3 CMS: read-only access to published/admin content and reports; zero write actions
    'info_cms:view',
    'info_cms:audit_read',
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
    'info_cms:view',
    'info_cms:create_draft',
    'info_cms:edit_own_draft',
    'info_cms:edit_any',
    'info_cms:submit_review',
    'info_cms:review',
    'info_cms:approve',
    'info_cms:publish',
    'info_cms:archive',
    'info_cms:manage_sources',
    'info_cms:manage_categories',
    'info_cms:audit_read',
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
    'info_cms:view',
    'info_cms:create_draft',
    'info_cms:edit_own_draft',
    'info_cms:edit_any',
    'info_cms:submit_review',
    'info_cms:review',
    'info_cms:approve',
    'info_cms:publish',
    'info_cms:archive',
    'info_cms:delete',
    'info_cms:manage_sources',
    'info_cms:manage_categories',
    'info_cms:manage_roles',
    'info_cms:manage_settings',
    'info_cms:audit_read',
  ]),
};

export interface CmsCapabilities {
  canViewCms: boolean;
  canCreateDraft: boolean;
  canEditOwnDraft: boolean;
  canEditAny: boolean;
  canSubmitReview: boolean;
  canReview: boolean;
  canApprove: boolean;
  canPublish: boolean;
  canArchive: boolean;
  canDelete: boolean;
  canManageSources: boolean;
  canManageCategories: boolean;
  canManageRoles: boolean;
  canManageSettings: boolean;
  canViewAuditLogs: boolean;
}

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === 'string' && (USER_ROLES as readonly string[]).includes(value);
}

export function isCmsRole(role: UserRole | null | undefined): role is UserRole {
  return Boolean(role && CMS_ROLES.has(role));
}

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function getCmsCapabilities(role: UserRole | null | undefined): CmsCapabilities {
  if (!role || !isUserRole(role)) {
    return {
      canViewCms: false,
      canCreateDraft: false,
      canEditOwnDraft: false,
      canEditAny: false,
      canSubmitReview: false,
      canReview: false,
      canApprove: false,
      canPublish: false,
      canArchive: false,
      canDelete: false,
      canManageSources: false,
      canManageCategories: false,
      canManageRoles: false,
      canManageSettings: false,
      canViewAuditLogs: false,
    };
  }
  return {
    canViewCms: hasPermission(role, 'info_cms:view'),
    canCreateDraft: hasPermission(role, 'info_cms:create_draft'),
    canEditOwnDraft: hasPermission(role, 'info_cms:edit_own_draft'),
    canEditAny: hasPermission(role, 'info_cms:edit_any'),
    canSubmitReview: hasPermission(role, 'info_cms:submit_review'),
    canReview: hasPermission(role, 'info_cms:review'),
    canApprove: hasPermission(role, 'info_cms:approve'),
    canPublish: hasPermission(role, 'info_cms:publish'),
    canArchive: hasPermission(role, 'info_cms:archive'),
    canDelete: hasPermission(role, 'info_cms:delete'),
    canManageSources: hasPermission(role, 'info_cms:manage_sources'),
    canManageCategories: hasPermission(role, 'info_cms:manage_categories'),
    canManageRoles: hasPermission(role, 'info_cms:manage_roles'),
    canManageSettings: hasPermission(role, 'info_cms:manage_settings'),
    canViewAuditLogs: hasPermission(role, 'info_cms:audit_read'),
  };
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
