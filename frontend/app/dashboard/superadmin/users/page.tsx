'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, Pencil, Shield, UserCheck, UserCog, UserX } from 'lucide-react';
import { ResetUserPasswordModal } from '@/components/users/ResetUserPasswordModal';
import { RegistrationApprovalModal } from '@/components/members/RegistrationApprovalModal';
import {
  MemberStatusModal,
  type MemberStatusTarget,
} from '@/components/members/MemberStatusModal';
import { apiFetch, type AuthUser, type Paginated, unwrapPaginatedArray } from '@/lib/api';
import { btn } from '@/lib/uiClasses';
import { useAuth } from '@/contexts/AuthContext';
import { Pagination } from '@/components/ui/Pagination';
import {
  labelMembershipStatus,
  MEMBERSHIP_STATUS_OPTIONS,
} from '@/lib/membershipTaxonomy';
import { MemberExportButtons } from '@/components/members/MemberExportButtons';
import { toMemberExportRow } from '@/lib/memberExport';

type UserRow = AuthUser & { id: string };

function normalizeMemberRoleLabel(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return 'MEMBER';
  const lowered = raw.toLowerCase();
  if (lowered.includes('spiritual leader') || lowered.includes('spiritual pastor')) {
    return 'Spiritual leader/Pastor';
  }
  return raw;
}

export default function SuperadminUsersListPage() {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1, limit: 20 });
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'MEMBER' | 'ADMIN'>('ALL');
  const [conferenceId, setConferenceId] = useState('');
  const [churchId, setChurchId] = useState('');
  const [conferences, setConferences] = useState<Array<{ _id: string; name: string; conferenceId?: string }>>([]);
  const [churches, setChurches] = useState<Array<{ _id: string; name: string; conference?: string | { _id: string } | null }>>([]);
  const [councils, setCouncils] = useState<Array<{ _id: string; name: string }>>([]);
  const [councilId, setCouncilId] = useState('');
  const [isActiveFilter, setIsActiveFilter] = useState('');
  const [membershipStatusFilter, setMembershipStatusFilter] = useState('');
  const [badgeFilter, setBadgeFilter] = useState<'' | 'BADGED' | 'NON_BADGED'>('');
  const [err, setErr] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<{ id: string; email: string; name: string } | null>(null);
  const [approvalTarget, setApprovalTarget] = useState<{ id: string; name: string } | null>(null);
  const [statusTarget, setStatusTarget] = useState<MemberStatusTarget | null>(null);
  const [statusMode, setStatusMode] = useState<'inactive' | 'active'>('inactive');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusErr, setStatusErr] = useState<string | null>(null);
  const roleLabel =
    roleFilter === 'ALL' ? 'member and admin' : roleFilter === 'MEMBER' ? 'member' : 'admin';
  const usersFilterMessage = !conferenceId
    ? `Optional filters: showing ${roleLabel} accounts from all conferences and churches.`
    : churchId
      ? `Filters applied: ${roleLabel} + conference + church selected.`
      : `Filters applied: ${roleLabel} + conference selected. Optionally select a church to narrow results.`;

  const load = useCallback(async () => {
    if (!token) return;
    setErr(null);
    const query = new URLSearchParams({ role: roleFilter, page: String(page), limit: String(pageSize) });
    if (conferenceId) query.set('conferenceId', conferenceId);
    if (churchId) query.set('churchId', churchId);
    if (councilId) query.set('councilId', councilId);
    if (isActiveFilter) query.set('isActive', isActiveFilter);
    if (membershipStatusFilter) query.set('membershipStatus', membershipStatusFilter);
    if (badgeFilter) query.set('memberBadgeType', badgeFilter);
    const res = await apiFetch<{ data: UserRow[]; total: number; page: number; limit: number; totalPages: number }>(
      `/api/superadmin/users?${query.toString()}`, { token }
    );
    setUsers(res.data);
    setMeta({ total: res.total, totalPages: res.totalPages, limit: res.limit });
  }, [
    token,
    roleFilter,
    conferenceId,
    churchId,
    councilId,
    isActiveFilter,
    membershipStatusFilter,
    badgeFilter,
    page,
    pageSize,
  ]);

  const getExportRows = useCallback(async () => {
    if (!token) return [];
    const query = new URLSearchParams({ role: roleFilter, page: '1', limit: '3000' });
    if (conferenceId) query.set('conferenceId', conferenceId);
    if (churchId) query.set('churchId', churchId);
    if (councilId) query.set('councilId', councilId);
    if (isActiveFilter) query.set('isActive', isActiveFilter);
    if (membershipStatusFilter) query.set('membershipStatus', membershipStatusFilter);
    if (badgeFilter) query.set('memberBadgeType', badgeFilter);
    const res = await apiFetch<{ data: UserRow[] }>(`/api/superadmin/users?${query.toString()}`, { token });
    return (res.data || []).map((u) => toMemberExportRow(u as unknown as Record<string, unknown>));
  }, [
    token,
    roleFilter,
    conferenceId,
    churchId,
    councilId,
    isActiveFilter,
    membershipStatusFilter,
    badgeFilter,
  ]);

  useEffect(() => {
    if (!loading && (!user || user.role !== 'SUPERADMIN')) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (user?.role === 'SUPERADMIN' && token) {
      load().catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
    }
  }, [user, token, load]);

  useEffect(() => {
    async function loadReferences() {
      if (!token || user?.role !== 'SUPERADMIN') return;
      const [conferenceRowsRaw, churchRows, councilRows] = await Promise.all([
        apiFetch<Array<{ _id: string; name: string; conferenceId?: string }> | Paginated<{ _id: string; name: string; conferenceId?: string }>>(
          '/api/superadmin/conferences?limit=500',
          { token }
        ),
        apiFetch<Array<{ _id: string; name: string; conference?: string | { _id: string } | null }>>(
          '/api/superadmin/sub-churches',
          { token }
        ),
        apiFetch<Array<{ _id: string; name: string }>>('/api/superadmin/councils', { token }),
      ]);
      setConferences(unwrapPaginatedArray(conferenceRowsRaw));
      setChurches(churchRows);
      setCouncils(councilRows);
    }
    loadReferences().catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load filters'));
  }, [token, user]);

  async function confirmStatusChange(payload: { reason: string; note: string }) {
    if (!token || !statusTarget) return;
    setStatusBusy(true);
    setStatusErr(null);
    try {
      await apiFetch(`/api/superadmin/users/${statusTarget.id}/status`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({
          isActive: statusMode === 'active',
          reason: payload.reason,
          note: payload.note,
        }),
      });
      setStatusTarget(null);
      await load();
    } catch (e) {
      setStatusErr(e instanceof Error ? e.message : 'Failed to update status');
    } finally {
      setStatusBusy(false);
    }
  }

  if (!user || user.role !== 'SUPERADMIN') {
    return null;
  }

  return (
    <div className="dashboard-page w-full min-w-0">
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">
            Member management
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl">
            Members
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/superadmin/users/members/create"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-violet-300 bg-violet-50 px-4 py-2.5 text-sm font-medium text-violet-900 hover:bg-violet-100"
          >
            <UserCog className="size-4" aria-hidden />
            Add member
          </Link>
          <Link
            href="/dashboard/superadmin/councils"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            Manage councils
          </Link>
          <Link
            href="/dashboard/superadmin/admins"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
          >
            <Shield className="size-4" aria-hidden />
            Manage admins
          </Link>
        </div>
      </div>

      {err ? (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {err}
        </p>
      ) : null}

      <div className="mb-4 rounded-xl border border-neutral-200 bg-white p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-violet-700">Filters</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div>
          <label className="mb-1 block text-xs font-medium text-neutral-600">Role</label>
          <select
            value={roleFilter}
            onChange={(e) => { setRoleFilter(e.target.value as 'ALL' | 'MEMBER' | 'ADMIN'); setPage(1); }}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20"
          >
            <option value="ALL">All</option>
            <option value="MEMBER">Member</option>
            <option value="ADMIN">Admin</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-neutral-600">Conference</label>
          <select
            value={conferenceId}
            onChange={(e) => {
              setConferenceId(e.target.value);
              setChurchId('');
              setPage(1);
            }}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20"
          >
            <option value="">All conferences</option>
            {conferences.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-neutral-600">Church</label>
          <select
            value={churchId}
            onChange={(e) => setChurchId(e.target.value)}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20 disabled:opacity-60"
            disabled={!conferenceId}
          >
            <option value="">{conferenceId ? 'All churches' : 'Select conference first'}</option>
            {churches
              .filter((church) => {
                if (!conferenceId) return false;
                const conf = church.conference;
                if (!conf) return false;
                return typeof conf === 'string' ? conf === conferenceId : conf._id === conferenceId;
              })
              .map((church) => (
                <option key={church._id} value={church._id}>
                  {church.name}
                </option>
              ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-neutral-600">Council</label>
          <select
            value={councilId}
            onChange={(e) => setCouncilId(e.target.value)}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20"
          >
            <option value="">All councils</option>
            {councils.map((c) => (
              <option key={c._id} value={c._id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-neutral-600">Account</label>
          <select
            value={isActiveFilter}
            onChange={(e) => setIsActiveFilter(e.target.value)}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20"
          >
            <option value="">All accounts</option>
            <option value="true">Active account</option>
            <option value="false">Inactive account</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-neutral-600">Membership status</label>
          <select
            value={membershipStatusFilter}
            onChange={(e) => {
              setMembershipStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20"
          >
            <option value="">All membership statuses</option>
            {MEMBERSHIP_STATUS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-neutral-600">Badge</label>
          <select
            value={badgeFilter}
            onChange={(e) => setBadgeFilter(e.target.value as '' | 'BADGED' | 'NON_BADGED')}
            className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20"
          >
            <option value="">All</option>
            <option value="BADGED">Badged</option>
            <option value="NON_BADGED">Non-badged</option>
          </select>
        </div>
        </div>
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
            conferenceId ? 'border-violet-200 bg-violet-50' : 'border-neutral-200 bg-neutral-50'
          }`}
        >
          <p className={`text-xs ${conferenceId ? 'text-violet-900' : 'text-neutral-700'}`}>
            {usersFilterMessage}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <MemberExportButtons
              accent="violet"
              title="Users export"
              subtitle={usersFilterMessage}
              filenameBase="users"
              includeChurch
              getRows={getExportRows}
            />
            <button
              type="button"
              onClick={() => {
                setRoleFilter('ALL');
                setConferenceId('');
                setChurchId('');
                setCouncilId('');
                setIsActiveFilter('');
                setMembershipStatusFilter('');
                setBadgeFilter('');
                setPage(1);
              }}
              className="text-xs font-medium text-violet-700 hover:text-violet-900"
            >
              Clear filters
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white shadow-sm">
        <div className="space-y-3 p-3 md:hidden">
          {users.map((u) => (
            <div key={u.id} className="rounded-lg border border-neutral-200 bg-white p-3">
              <p className="text-sm font-semibold text-neutral-900">{u.fullName || '—'}</p>
              <p className="text-xs text-neutral-600">{u.email}</p>
              <p className="mt-1 text-xs text-neutral-600">Member ID: {u.memberId || '—'}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <span
                  className={
                    u.memberBadgeType === 'BADGED'
                      ? 'rounded-md bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-900'
                      : 'rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-800'
                  }
                >
                  {u.memberBadgeType === 'BADGED' ? 'Badged' : 'Non-badged'}
                </span>
                <span
                  className={
                    u.approvalStatus === 'PENDING'
                      ? 'rounded-md bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-900'
                      : u.isActive === false
                        ? 'rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900'
                        : 'rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800'
                  }
                >
                  {u.approvalStatus === 'PENDING' ? 'Pending approval' : u.isActive === false ? 'Inactive' : 'Active'}
                </span>
              </div>
              <p className="mt-2 text-xs text-neutral-700">
                Role: {normalizeMemberRoleLabel(u.memberRoleDisplay || u.memberCategory || (u.role === 'ADMIN' ? 'Church admin' : 'MEMBER'))}
              </p>
              <p className="mt-1 text-xs text-neutral-600">
                Membership: {labelMembershipStatus(u.membershipStatus)}
              </p>
              <p className="mt-1 text-xs text-neutral-600">
                Church:{' '}
                {u.role === 'ADMIN' && Array.isArray(u.adminChurches) && u.adminChurches.length > 0
                  ? u.adminChurches.map((c) => c.name).join(', ')
                  : typeof u.church === 'object' && u.church && 'name' in u.church
                    ? u.church.name
                    : '—'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {u.role === 'MEMBER' && u.approvalStatus === 'PENDING' ? (
                  <button
                    type="button"
                    onClick={() => setApprovalTarget({ id: u.id, name: u.fullName || u.email })}
                    className={`${btn} border-violet-200 text-violet-800 hover:bg-violet-50`}
                  >
                    <UserCheck className="mr-1 size-3.5" aria-hidden />
                    Complete &amp; approve
                  </button>
                ) : null}
                <Link href={`/dashboard/superadmin/users/${u.id}/edit`} className={btn}>
                  <Pencil className="mr-1 size-3.5" aria-hidden />
                  Edit
                </Link>
                {u.isActive !== false ? (
                  <button
                    type="button"
                    onClick={() =>
                      setResetTarget({
                        id: u.id,
                        email: u.email,
                        name: u.fullName || '',
                      })
                    }
                    className={btn}
                  >
                    <KeyRound className="mr-1 size-3.5" aria-hidden />
                    Reset password
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={u.id === user.id || u.role === 'SUPERADMIN'}
                  onClick={() => {
                    if (u.isActive === false) {
                      setStatusMode('active');
                    } else {
                      setStatusMode('inactive');
                    }
                    setStatusErr(null);
                    setStatusTarget({ id: u.id, name: u.fullName || u.email, email: u.email });
                  }}
                  className={`${btn} ${
                    u.isActive === false
                      ? 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                      : 'border-amber-200 text-amber-800 hover:bg-amber-50'
                  } disabled:cursor-not-allowed disabled:opacity-50`}
                  title={u.id === user.id ? 'Cannot change your own status here' : undefined}
                >
                  {u.isActive === false ? (
                    <UserCheck className="mr-1 size-3.5" aria-hidden />
                  ) : (
                    <UserX className="mr-1 size-3.5" aria-hidden />
                  )}
                  {u.isActive === false ? 'Activate' : 'Inactive'}
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[980px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Member ID</th>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Membership</th>
                <th className="px-4 py-3 font-medium">Badge</th>
                <th className="px-4 py-3 font-medium">Church role</th>
                <th className="px-4 py-3 font-medium">Church</th>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="text-neutral-800">
              {users.map((u) => (
                <tr key={u.id} className="border-b border-neutral-100 last:border-0">
                  <td className="px-4 py-3">{u.email}</td>
                  <td className="px-4 py-3 font-mono text-xs text-neutral-700">{u.memberId || '—'}</td>
                  <td className="px-4 py-3">{u.fullName || '—'}</td>
                  <td className="px-4 py-3 text-xs text-neutral-800">
                    {labelMembershipStatus(u.membershipStatus)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        u.memberBadgeType === 'BADGED'
                          ? 'rounded-md bg-sky-50 px-2 py-0.5 text-xs font-medium text-sky-900'
                          : 'rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-800'
                      }
                    >
                      {u.memberBadgeType === 'BADGED' ? 'Badged' : 'Non-badged'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-neutral-700">
                    {normalizeMemberRoleLabel(
                      u.memberRoleDisplay ||
                        u.memberCategory ||
                        (u.role === 'ADMIN' ? 'Church admin' : 'MEMBER'),
                    )}
                  </td>
                  <td className="px-4 py-3 text-neutral-600">
                    {u.role === 'ADMIN' && Array.isArray(u.adminChurches) && u.adminChurches.length > 0
                      ? u.adminChurches.map((c) => c.name).join(', ')
                      : typeof u.church === 'object' && u.church && 'name' in u.church
                        ? u.church.name
                        : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        u.approvalStatus === 'PENDING'
                          ? 'rounded-md bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-900'
                          : u.isActive === false
                            ? 'rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900'
                            : 'rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800'
                      }
                    >
                      {u.approvalStatus === 'PENDING'
                        ? 'Pending approval'
                        : u.isActive === false
                          ? 'Inactive'
                          : 'Active'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      {u.role === 'MEMBER' && u.approvalStatus === 'PENDING' ? (
                        <button
                          type="button"
                          onClick={() => setApprovalTarget({ id: u.id, name: u.fullName || u.email })}
                          className={`${btn} border-violet-200 text-violet-800 hover:bg-violet-50`}
                        >
                          <UserCheck className="mr-1 size-3.5" aria-hidden />
                          Complete &amp; approve
                        </button>
                      ) : null}
                      <Link href={`/dashboard/superadmin/users/${u.id}/edit`} className={btn}>
                        <Pencil className="mr-1 size-3.5" aria-hidden />
                        Edit
                      </Link>
                      {u.isActive !== false ? (
                        <button
                          type="button"
                          onClick={() =>
                            setResetTarget({
                              id: u.id,
                              email: u.email,
                              name: u.fullName || '',
                            })
                          }
                          className={btn}
                        >
                          <KeyRound className="mr-1 size-3.5" aria-hidden />
                          Reset password
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={u.id === user.id || u.role === 'SUPERADMIN'}
                        onClick={() => {
                          setStatusMode(u.isActive === false ? 'active' : 'inactive');
                          setStatusErr(null);
                          setStatusTarget({ id: u.id, name: u.fullName || u.email, email: u.email });
                        }}
                        className={`${btn} ${
                          u.isActive === false
                            ? 'border-emerald-200 text-emerald-800 hover:bg-emerald-50'
                            : 'border-amber-200 text-amber-800 hover:bg-amber-50'
                        } disabled:cursor-not-allowed disabled:opacity-50`}
                        title={u.id === user.id ? 'Cannot change your own status here' : undefined}
                      >
                        {u.isActive === false ? (
                          <UserCheck className="mr-1 size-3.5" aria-hidden />
                        ) : (
                          <UserX className="mr-1 size-3.5" aria-hidden />
                        )}
                        {u.isActive === false ? 'Activate' : 'Inactive'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {users.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-neutral-500">No users yet.</p>
        ) : null}
      </div>
      <Pagination
        page={page}
        totalPages={meta.totalPages}
        total={meta.total}
        limit={meta.limit}
        onPageChange={setPage}
        onPageSizeChange={(n) => {
          setPageSize(n);
          setPage(1);
        }}
        className="mt-2"
      />
      {token && resetTarget ? (
        <ResetUserPasswordModal
          open
          onClose={() => setResetTarget(null)}
          token={token}
          apiPath={`/api/superadmin/users/${resetTarget.id}/reset-password`}
          userEmail={resetTarget.email}
          userName={resetTarget.name}
          accent="violet"
        />
      ) : null}
      {token && approvalTarget ? (
        <RegistrationApprovalModal
          open
          onClose={() => setApprovalTarget(null)}
          token={token}
          memberId={approvalTarget.id}
          memberLabel={approvalTarget.name}
          mode="superadmin"
          accent="violet"
          onCompleted={async () => {
            await load();
          }}
        />
      ) : null}
      <MemberStatusModal
        open={!!statusTarget}
        mode={statusMode}
        target={statusTarget}
        busy={statusBusy}
        error={statusErr}
        accent="violet"
        onClose={() => {
          if (!statusBusy) {
            setStatusTarget(null);
            setStatusErr(null);
          }
        }}
        onConfirm={confirmStatusChange}
      />
    </div>
  );
}
