'use client';

import Link from 'next/link';
import { Briefcase, CircleUserRound, Shield } from 'lucide-react';
import type { AuthUser } from '@/lib/api';
import {
  canAccessAdminPortal,
  canAccessMemberPortal,
  isAdminSuperadminPortalUser,
  isDualPortalUser,
} from '@/lib/dashboardRouting';

export type PortalMode = 'member' | 'admin' | 'superadmin';

type PortalToggleProps = {
  user: AuthUser | null | undefined;
  mode: PortalMode;
  /** Compact label on small screens */
  className?: string;
};

const memberHref = '/dashboard/member';
const adminHref = '/dashboard/admin';
const superadminHref = '/dashboard/superadmin';

export function PortalToggle({ user, mode, className = '' }: PortalToggleProps) {
  const showMember = canAccessMemberPortal(user) && (isDualPortalUser(user) || isAdminSuperadminPortalUser(user));
  const showAdmin = canAccessAdminPortal(user);
  const showSuperadmin = isAdminSuperadminPortalUser(user);

  // Only render when there is something to switch between.
  const segmentCount = Number(showMember) + Number(showAdmin) + Number(showSuperadmin);
  if (!user || segmentCount < 2) return null;

  const base =
    'inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-neutral-50 p-0.5 text-xs font-medium shadow-sm dark:border-neutral-700 dark:bg-neutral-800/80';
  const segment =
    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 transition sm:px-3';
  const activeMember =
    'bg-white text-emerald-800 shadow-sm ring-1 ring-emerald-200/80 dark:bg-neutral-900 dark:text-emerald-200 dark:ring-emerald-800/60';
  const idle =
    'text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100';
  const activeAdmin =
    'bg-white text-sky-800 shadow-sm ring-1 ring-sky-200/80 dark:bg-neutral-900 dark:text-sky-200 dark:ring-sky-800/60';
  const activeSuper =
    'bg-white text-violet-800 shadow-sm ring-1 ring-violet-200/80 dark:bg-neutral-900 dark:text-violet-200 dark:ring-violet-800/60';

  return (
    <div
      className={`${base} ${className}`.trim()}
      role="group"
      aria-label="Switch between member, church admin, and control panel"
    >
      {showMember ? (
        <Link
          href={memberHref}
          className={`${segment} ${mode === 'member' ? activeMember : idle}`}
          aria-current={mode === 'member' ? 'page' : undefined}
        >
          <CircleUserRound className="size-3.5 shrink-0" aria-hidden />
          <span>Member</span>
        </Link>
      ) : null}
      {showAdmin ? (
        <Link
          href={adminHref}
          className={`${segment} ${mode === 'admin' ? activeAdmin : idle}`}
          aria-current={mode === 'admin' ? 'page' : undefined}
        >
          <Briefcase className="size-3.5 shrink-0" aria-hidden />
          <span className="hidden sm:inline">Church admin</span>
          <span className="sm:hidden">Admin</span>
        </Link>
      ) : null}
      {showSuperadmin ? (
        <Link
          href={superadminHref}
          className={`${segment} ${mode === 'superadmin' ? activeSuper : idle}`}
          aria-current={mode === 'superadmin' ? 'page' : undefined}
        >
          <Shield className="size-3.5 shrink-0" aria-hidden />
          <span className="hidden sm:inline">Control panel</span>
          <span className="sm:hidden">Panel</span>
        </Link>
      ) : null}
    </div>
  );
}
