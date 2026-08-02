import type { AuthUser, Role } from '@/lib/api';

/** Dedicated shell for users on `Conference.localLeadership`. */
export const CONFERENCE_LEADER_PANEL_PATH = '/dashboard/conference-leader';

/**
 * True for congregation members, and for church admins who were members (kept home church + member id).
 * Used for member API access and the member UI shell.
 */
/** True for congregation members, and for church admins who were members (kept home church + member id). */
export function canAccessMemberPortal(user: AuthUser | null | undefined): boolean {
  if (!user) return false;
  if (user.role === 'MEMBER') return true;
  if (typeof user.canAccessMemberPortal === 'boolean') {
    return user.canAccessMemberPortal;
  }
  if (user.role === 'ADMIN') {
    const hasChurch = user.church != null;
    const hasMemberId = String(user.memberId || '').trim() !== '';
    return Boolean(hasChurch && hasMemberId);
  }
  return false;
}

/** Church admins (including promoted members) use the admin dashboard. */
export function canAccessAdminPortal(user: AuthUser | null | undefined): boolean {
  return user?.role === 'ADMIN';
}

/** Promoted member→admin: both member and church admin portals. */
export function isDualPortalUser(user: AuthUser | null | undefined): boolean {
  return Boolean(canAccessAdminPortal(user) && canAccessMemberPortal(user));
}

/**
 * Main church ADMIN (leadership) can open the denomination control panel
 * in addition to the church admin dashboard.
 */
export function isAdminSuperadminPortalUser(user: AuthUser | null | undefined): boolean {
  return Boolean(user?.role === 'ADMIN' && user.canAccessSuperadminPanel);
}

/**
 * Post-login and marketing “dashboard” target. Promoted member→admin users land on the member portal first.
 * Main church admins with control-panel access still default to the church admin portal (switch available).
 */
export function getDefaultDashboardPath(user: AuthUser | null | undefined): string {
  if (!user) return '/login';
  if (user.role === 'SUPERADMIN' || user.role === 'CHURCH_ADMIN') return '/dashboard/superadmin';
  if (user.role === 'MEMBER') return '/dashboard/member';
  if (user.role === 'ADMIN') {
    if (canAccessMemberPortal(user)) {
      return '/dashboard/member';
    }
    return '/dashboard/admin';
  }
  return '/login';
}

/**
 * Shorthand when only a role is known (no user profile) — no dual handling.
 * Prefer getDefaultDashboardPath when you have a full user.
 */
export function dashboardPathForRoleOnly(role: Role): string {
  switch (role) {
    case 'SUPERADMIN':
    case 'CHURCH_ADMIN':
      return '/dashboard/superadmin';
    case 'ADMIN':
      return '/dashboard/admin';
    case 'MEMBER':
      return '/dashboard/member';
    default:
      return '/login';
  }
}
