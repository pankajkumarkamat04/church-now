import type { AuthUser, Role } from '@/lib/api';

/** Role-based panel access (legacy / quick checks). Prefer the user overload. */
export function canAccessSuperadminPanel(roleOrUser?: string | AuthUser | null): boolean {
  if (!roleOrUser) return false;
  if (typeof roleOrUser === 'string') {
    return roleOrUser === 'SUPERADMIN' || roleOrUser === 'CHURCH_ADMIN';
  }
  const user = roleOrUser;
  if (user.role === 'SUPERADMIN' || user.role === 'CHURCH_ADMIN') return true;
  return Boolean(user.canAccessSuperadminPanel);
}

export function isSystemSuperadmin(role?: string | null): boolean {
  return role === 'SUPERADMIN';
}

export function panelRoleLabel(role?: Role | string | null): string {
  if (role === 'CHURCH_ADMIN') return 'Church Admin';
  if (role === 'SUPERADMIN') return 'Superadmin';
  if (role === 'ADMIN') return 'Main church admin';
  return String(role || '');
}
