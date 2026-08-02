'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CheckCircle2, Eye, KeyRound, Pencil, Plus, UserCheck, UserX } from 'lucide-react';
import { ResetUserPasswordModal } from '@/components/users/ResetUserPasswordModal';
import {
  MemberStatusModal,
  type MemberStatusTarget,
} from '@/components/members/MemberStatusModal';
import { apiFetch, type AuthUser } from '@/lib/api';
import { inputBtn } from '@/lib/uiClasses';
import { useAuth } from '@/contexts/AuthContext';
import { Pagination } from '@/components/ui/Pagination';
import {
  MEMBERSHIP_STATUS_OPTIONS,
  labelMembershipStatus,
} from '@/lib/membershipTaxonomy';
import { MemberExportButtons } from '@/components/members/MemberExportButtons';
import { toMemberExportRow } from '@/lib/memberExport';

type MemberRow = AuthUser & { id: string };

function normalizeMemberRoleLabel(value: string): string {
  const raw = String(value || '').trim();
  if (!raw) return 'MEMBER';
  const lowered = raw.toLowerCase();
  if (lowered.includes('spiritual leader') || lowered.includes('spiritual pastor')) {
    return 'Spiritual leader/Pastor';
  }
  return raw;
}

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '—';
  return t.toLocaleDateString();
}

export default function AdminMembersListPage() {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1, limit: 20 });
  const [churchName, setChurchName] = useState('My church');
  const [councils, setCouncils] = useState<Array<{ _id: string; name: string }>>([]);
  const [councilId, setCouncilId] = useState('');
  const [isActiveFilter, setIsActiveFilter] = useState('');
  const [membershipStatusFilter, setMembershipStatusFilter] = useState('');
  const [badgeFilter, setBadgeFilter] = useState<''
    | 'BADGED'
    | 'NON_BADGED'>('');
  const [err, setErr] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resetTarget, setResetTarget] = useState<{ id: string; email: string; name: string } | null>(null);
  const [statusTarget, setStatusTarget] = useState<MemberStatusTarget | null>(null);
  const [statusMode, setStatusMode] = useState<'inactive' | 'active'>('inactive');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusErr, setStatusErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setErr(null);
    const query = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    if (councilId) query.set('councilId', councilId);
    if (isActiveFilter) query.set('isActive', isActiveFilter);
    if (membershipStatusFilter) query.set('membershipStatus', membershipStatusFilter);
    if (badgeFilter) query.set('memberBadgeType', badgeFilter);
    const [res, c] = await Promise.all([
      apiFetch<{ data: MemberRow[]; total: number; page: number; limit: number; totalPages: number }>(
        `/api/admin/members?${query.toString()}`, { token }
      ),
      apiFetch<{ name?: string }>('/api/admin/church', { token }),
    ]);
    setMembers(res.data);
    setMeta({ total: res.total, totalPages: res.totalPages, limit: res.limit });
    setChurchName(c?.name || 'My church');
  }, [token, councilId, isActiveFilter, membershipStatusFilter, badgeFilter, page, pageSize]);

  const buildFilterQuery = useCallback(() => {
    const query = new URLSearchParams({ page: '1', limit: '3000' });
    if (councilId) query.set('councilId', councilId);
    if (isActiveFilter) query.set('isActive', isActiveFilter);
    if (membershipStatusFilter) query.set('membershipStatus', membershipStatusFilter);
    if (badgeFilter) query.set('memberBadgeType', badgeFilter);
    return query;
  }, [councilId, isActiveFilter, membershipStatusFilter, badgeFilter]);

  const exportSubtitle = useCallback(() => {
    const parts: string[] = [];
    if (councilId) {
      const name = councils.find((c) => c._id === councilId)?.name;
      if (name) parts.push(`council ${name}`);
    }
    if (isActiveFilter === 'true') parts.push('active account');
    if (isActiveFilter === 'false') parts.push('inactive account');
    if (membershipStatusFilter) parts.push(labelMembershipStatus(membershipStatusFilter));
    if (badgeFilter === 'BADGED') parts.push('badged');
    if (badgeFilter === 'NON_BADGED') parts.push('non-badged');
    return parts.length ? `Filters: ${parts.join(', ')}` : 'All members (current roster)';
  }, [councilId, councils, isActiveFilter, membershipStatusFilter, badgeFilter]);

  const getExportRows = useCallback(async () => {
    if (!token) return [];
    const res = await apiFetch<{ data: MemberRow[] }>(
      `/api/admin/members?${buildFilterQuery().toString()}`,
      { token }
    );
    return (res.data || []).map((m) => toMemberExportRow(m as unknown as Record<string, unknown>));
  }, [token, buildFilterQuery]);

  useEffect(() => {
    if (!loading && (!user || user.role !== 'ADMIN')) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (user?.role === 'ADMIN' && token) {
      load().catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
    }
  }, [user, token, load]);

  useEffect(() => {
    async function loadReferences() {
      if (!token || user?.role !== 'ADMIN') return;
      try {
        const councilRows = await apiFetch<Array<{ _id: string; name: string }>>('/api/admin/councils', { token });
        setCouncils(councilRows);
      } catch (e) {
        console.error('Failed to load councils', e);
      }
    }
    loadReferences();
  }, [token, user]);

  async function confirmStatusChange(payload: { reason: string; note: string }) {
    if (!token || !statusTarget) return;
    setStatusBusy(true);
    setStatusErr(null);
    try {
      await apiFetch(`/api/admin/members/${statusTarget.id}/status`, {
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

  async function approve(memberId: string) {
    if (!token) return;
    setBusyId(memberId);
    setErr(null);
    try {
      await apiFetch(`/api/admin/members/${memberId}/approve`, {
        method: 'PATCH',
        token,
      });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed');
    } finally {
      setBusyId(null);
    }
  }

  if (!user || user.role !== 'ADMIN') {
    return null;
  }

  return (
    <div className="dashboard-page w-full min-w-0">
      <div className="page-header-row mb-6 flex w-full flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-sky-700">Members</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl">
            Congregation
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
          {churchName} members: ID, contact, councils, membership, and role.
        </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/admin/members/inactive"
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-900 shadow-sm hover:bg-amber-100"
          >
            <UserX className="size-4" aria-hidden />
            Inactive members
          </Link>
          <Link
            href="/dashboard/admin/members/create"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-sky-500"
          >
            <Plus className="size-4" aria-hidden />
            Add member
          </Link>
          <Link
            href="/dashboard/admin/councils"
            className="inline-flex items-center justify-center rounded-lg border border-neutral-300 bg-white px-4 py-2.5 text-sm font-medium text-neutral-700 shadow-sm hover:bg-neutral-50"
          >
            Manage councils
          </Link>
        </div>
      </div>

      {err ? (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {err}
        </p>
      ) : null}

      <div className="mb-4 rounded-xl border border-neutral-200 bg-white p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-sky-700">Filters</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Council</label>
            <select
              value={councilId}
              onChange={(e) => setCouncilId(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/20"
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
            <label className="mb-1 block text-xs font-medium text-neutral-600">Account status</label>
            <select
              value={isActiveFilter}
              onChange={(e) => setIsActiveFilter(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/20"
            >
              <option value="">All account statuses</option>
              <option value="true">Active account</option>
              <option value="false">Inactive account</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Membership status</label>
            <select
              value={membershipStatusFilter}
              onChange={(e) => setMembershipStatusFilter(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/20"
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
              className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/20"
            >
              <option value="">All members</option>
              <option value="BADGED">Badged</option>
              <option value="NON_BADGED">Non-badged</option>
            </select>
          </div>
        </div>
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
            councilId || isActiveFilter || membershipStatusFilter || badgeFilter
              ? 'border-sky-200 bg-sky-50'
              : 'border-neutral-200 bg-neutral-50'
          }`}
        >
          <p
            className={`text-xs ${
              councilId || isActiveFilter || membershipStatusFilter || badgeFilter
                ? 'text-sky-900'
                : 'text-neutral-700'
            }`}
          >
            {councilId || isActiveFilter || membershipStatusFilter || badgeFilter
              ? 'Filters applied.'
              : 'No filters active.'}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <MemberExportButtons
              accent="sky"
              title={`${churchName} members`}
              subtitle={exportSubtitle()}
              filenameBase={`${churchName}-members`}
              getRows={getExportRows}
            />
            {(councilId || isActiveFilter || membershipStatusFilter || badgeFilter) && (
              <button
                type="button"
                onClick={() => {
                  setCouncilId('');
                  setIsActiveFilter('');
                  setMembershipStatusFilter('');
                  setBadgeFilter('');
                }}
                className="text-xs font-medium text-sky-700 hover:text-sky-900"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white shadow-sm">
        <div className="space-y-3 p-3 md:hidden">
          {members.map((m) => (
            <div key={m.id} className="rounded-lg border border-neutral-200 bg-white p-3">
              <p className="text-sm font-semibold text-neutral-900">{m.name || m.fullName || '—'}</p>
              <p className="text-xs text-neutral-600">{m.email}</p>
              <p className="mt-1 text-xs text-neutral-600">Member ID: {m.memberId || '—'}</p>
              <p className="mt-1 text-xs text-neutral-600">Councils: {(m.councils || []).length ? (m.councils || []).map((c) => c.name).join(', ') : '—'}</p>
              <p className="mt-1 text-xs text-neutral-600">Membership: {formatShortDate(m.membershipDate || m.membership_date || null)}</p>
              <p className="mt-1 text-xs text-neutral-600">
                Status: {labelMembershipStatus(m.membershipStatus)}
              </p>
              <p className="mt-1 text-xs text-neutral-600">Role: {normalizeMemberRoleLabel(m.memberRoleDisplay || m.memberCategory || 'MEMBER')}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <span className={m.memberBadgeType === 'BADGED' ? 'rounded-md bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-900' : 'rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700'}>
                  {m.memberBadgeType === 'BADGED' ? 'Badged' : 'Non-badged'}
                </span>
                <span className={m.approvalStatus === 'PENDING' ? 'rounded-md bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-900' : m.isActive === false ? 'rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900' : 'rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800'}>
                  {m.approvalStatus === 'PENDING' ? 'Pending approval' : m.isActive === false ? 'Inactive' : 'Active'}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link href={`/dashboard/admin/members/${m.id}`} className={inputBtn}><Eye className="mr-1 size-3.5" />View</Link>
                {m.role === 'MEMBER' ? <Link href={`/dashboard/admin/members/${m.id}/edit`} className={inputBtn}><Pencil className="mr-1 size-3.5" />Edit</Link> : null}
                {m.isActive !== false ? (
                  <button type="button" onClick={() => setResetTarget({ id: m.id, email: m.email, name: m.fullName || m.name || '' })} className={inputBtn}>
                    <KeyRound className="mr-1 size-3.5" />Reset password
                  </button>
                ) : null}
                {m.role === 'MEMBER' && m.isActive !== false ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusErr(null);
                      setStatusMode('inactive');
                      setStatusTarget({ id: m.id, name: m.fullName || m.name || m.email, email: m.email });
                    }}
                    className={`${inputBtn} border-amber-200 text-amber-800 hover:bg-amber-50`}
                  >
                    <UserX className="mr-1 size-3.5" />
                    Inactive
                  </button>
                ) : null}
                {m.role === 'MEMBER' && m.isActive === false ? (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusErr(null);
                      setStatusMode('active');
                      setStatusTarget({ id: m.id, name: m.fullName || m.name || m.email, email: m.email });
                    }}
                    className={`${inputBtn} border-emerald-200 text-emerald-800 hover:bg-emerald-50`}
                  >
                    <UserCheck className="mr-1 size-3.5" />
                    Activate
                  </button>
                ) : null}
                {m.role === 'MEMBER' && m.approvalStatus === 'PENDING' ? <button type="button" disabled={busyId === m.id} onClick={() => approve(m.id)} className={`${inputBtn} border-emerald-200 text-emerald-800 hover:bg-emerald-50`}><CheckCircle2 className="mr-1 size-3.5" />{busyId === m.id ? '…' : 'Approve'}</button> : null}
              </div>
            </div>
          ))}
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[1040px] text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Member ID</th>

                <th className="px-4 py-3 font-medium">Councils</th>
                <th className="px-4 py-3 font-medium">Membership status</th>
                <th className="px-4 py-3 font-medium">Joined</th>
                <th className="px-4 py-3 font-medium">Badge</th>
                <th className="px-4 py-3 font-medium">Member Role</th>
                <th className="px-4 py-3 font-medium">Account</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="text-neutral-800">
              {members.map((m) => (
                <tr key={m.id} className="border-b border-neutral-100 last:border-0">
                  <td className="px-4 py-3">{m.email}</td>
                  <td className="px-4 py-3">{m.name || m.fullName || '—'}</td>
                  <td className="px-4 py-3 font-mono text-xs text-neutral-700">{m.memberId || '—'}</td>

                  <td className="max-w-[10rem] px-4 py-3 text-xs" title={(m.councils || []).map((c) => c.name).join(', ')}>
                    {(m.councils || []).length ? (m.councils || []).map((c) => c.name).join(', ') : '—'}
                  </td>
                  <td className="px-4 py-3 text-xs text-neutral-800">
                    {labelMembershipStatus(m.membershipStatus)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-xs text-neutral-700">
                    {formatShortDate(m.membershipDate || m.membership_date || null)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        m.memberBadgeType === 'BADGED'
                          ? 'rounded-md bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-900'
                          : 'rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700'
                      }
                    >
                      {m.memberBadgeType === 'BADGED' ? 'Badged' : 'Non-badged'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {normalizeMemberRoleLabel(m.memberRoleDisplay || m.memberCategory || 'MEMBER')}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={
                        m.approvalStatus === 'PENDING'
                          ? 'rounded-md bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-900'
                          : m.isActive === false
                          ? 'rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900'
                          : 'rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800'
                      }
                    >
                      {m.approvalStatus === 'PENDING'
                        ? 'Pending approval'
                        : m.isActive === false
                          ? 'Inactive'
                          : 'Active'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      <Link href={`/dashboard/admin/members/${m.id}`} className={inputBtn}>
                        <Eye className="mr-1 size-3.5" aria-hidden />
                        View
                      </Link>
                      {m.role === 'MEMBER' ? (
                        <Link
                          href={`/dashboard/admin/members/${m.id}/edit`}
                          className={inputBtn}
                        >
                          <Pencil className="mr-1 size-3.5" aria-hidden />
                          Edit
                        </Link>
                      ) : (
                        <span className="inline-flex items-center rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-medium text-neutral-500">
                          Church admin
                        </span>
                      )}
                      {m.isActive !== false ? (
                        <button
                          type="button"
                          onClick={() =>
                            setResetTarget({
                              id: m.id,
                              email: m.email,
                              name: m.fullName || m.name || '',
                            })
                          }
                          className={inputBtn}
                        >
                          <KeyRound className="mr-1 size-3.5" aria-hidden />
                          Reset password
                        </button>
                      ) : null}
                      {m.role === 'MEMBER' && m.isActive !== false ? (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusErr(null);
                            setStatusMode('inactive');
                            setStatusTarget({
                              id: m.id,
                              name: m.fullName || m.name || m.email,
                              email: m.email,
                            });
                          }}
                          className={`${inputBtn} border-amber-200 text-amber-800 hover:bg-amber-50`}
                        >
                          <UserX className="mr-1 size-3.5" aria-hidden />
                          Inactive
                        </button>
                      ) : null}
                      {m.role === 'MEMBER' && m.isActive === false ? (
                        <button
                          type="button"
                          onClick={() => {
                            setStatusErr(null);
                            setStatusMode('active');
                            setStatusTarget({
                              id: m.id,
                              name: m.fullName || m.name || m.email,
                              email: m.email,
                            });
                          }}
                          className={`${inputBtn} border-emerald-200 text-emerald-800 hover:bg-emerald-50`}
                        >
                          <UserCheck className="mr-1 size-3.5" aria-hidden />
                          Activate
                        </button>
                      ) : null}
                      {m.role === 'MEMBER' && m.approvalStatus === 'PENDING' ? (
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => approve(m.id)}
                          className={`${inputBtn} border-emerald-200 text-emerald-800 hover:bg-emerald-50`}
                        >
                          <CheckCircle2 className="mr-1 size-3.5" aria-hidden />
                          {busyId === m.id ? '…' : 'Approve'}
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {members.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-neutral-500">No members yet.</p>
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
          apiPath={`/api/admin/members/${resetTarget.id}/reset-password`}
          userEmail={resetTarget.email}
          userName={resetTarget.name}
          accent="sky"
        />
      ) : null}
      <MemberStatusModal
        open={!!statusTarget}
        mode={statusMode}
        target={statusTarget}
        busy={statusBusy}
        error={statusErr}
        accent="sky"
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
