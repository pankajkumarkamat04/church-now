'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Eye, Loader2, UserX } from 'lucide-react';
import { apiFetch, type AuthUser } from '@/lib/api';
import { INACTIVE_REASON_OPTIONS, formatStatusWhen } from '@/lib/memberStatus';
import { labelMembershipStatus } from '@/lib/membershipTaxonomy';
import { Pagination } from '@/components/ui/Pagination';
import { MemberExportButtons } from '@/components/members/MemberExportButtons';
import { toMemberExportRow } from '@/lib/memberExport';

export type InactiveMemberRow = AuthUser & {
  id: string;
  inactiveReason?: string | null;
  inactiveReasonLabel?: string | null;
  inactiveReasonNote?: string;
  inactiveAt?: string | null;
};

type Props = {
  /** admin uses /api/admin/members; superadmin uses /api/superadmin/users */
  mode: 'admin' | 'superadmin';
  token: string | null;
  accent?: 'sky' | 'violet';
  /** Superadmin: optional church scope */
  churchId?: string;
  churches?: Array<{ _id: string; name: string }>;
  onChurchChange?: (churchId: string) => void;
  memberViewHref: (memberId: string) => string;
  backHref: string;
  backLabel?: string;
};

export function InactiveMembersPanel({
  mode,
  token,
  accent = 'sky',
  churchId = '',
  churches = [],
  onChurchChange,
  memberViewHref,
  backHref,
  backLabel = '← Members',
}: Props) {
  const [rows, setRows] = useState<InactiveMemberRow[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1, limit: 25 });
  const [reasonFilter, setReasonFilter] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ring = accent === 'violet' ? 'focus:border-violet-500 focus:ring-violet-500/20' : 'focus:border-sky-500 focus:ring-sky-500/20';
  const field = `w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none ${ring}`;

  const load = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setErr(null);
    try {
      const query = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
        isActive: 'false',
      });
      if (reasonFilter) query.set('inactiveReason', reasonFilter);
      if (mode === 'superadmin') {
        query.set('role', 'ALL');
        if (churchId) query.set('churchId', churchId);
      }
      const path =
        mode === 'admin'
          ? `/api/admin/members?${query.toString()}`
          : `/api/superadmin/users?${query.toString()}`;
      const res = await apiFetch<{
        data: InactiveMemberRow[];
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      }>(path, { token });
      setRows(Array.isArray(res.data) ? res.data : []);
      setMeta({ total: res.total, totalPages: res.totalPages, limit: res.limit });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load inactive members');
    } finally {
      setBusy(false);
    }
  }, [token, mode, page, pageSize, reasonFilter, churchId]);

  const getExportRows = useCallback(async () => {
    if (!token) return [];
    const query = new URLSearchParams({
      page: '1',
      limit: '3000',
      isActive: 'false',
    });
    if (reasonFilter) query.set('inactiveReason', reasonFilter);
    if (mode === 'superadmin') {
      query.set('role', 'ALL');
      if (churchId) query.set('churchId', churchId);
    }
    const path =
      mode === 'admin'
        ? `/api/admin/members?${query.toString()}`
        : `/api/superadmin/users?${query.toString()}`;
    const res = await apiFetch<{ data: InactiveMemberRow[] }>(path, { token });
    return (Array.isArray(res.data) ? res.data : []).map((m) =>
      toMemberExportRow(m as unknown as Record<string, unknown>)
    );
  }, [token, mode, reasonFilter, churchId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="dashboard-page w-full min-w-0">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href={backHref} className={`text-sm ${accent === 'violet' ? 'text-violet-700' : 'text-sky-700'}`}>
            {backLabel}
          </Link>
          <h1 className="mt-2 flex items-center gap-2 text-2xl font-semibold tracking-tight text-neutral-900">
            <UserX className={`size-6 ${accent === 'violet' ? 'text-violet-600' : 'text-sky-600'}`} aria-hidden />
            Inactive members
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Deceased, transferred, and other inactive records with reasons and notes. Members are never deleted.
          </p>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        {mode === 'superadmin' && churches.length > 0 ? (
          <div className="min-w-[12rem]">
            <label className="mb-1 block text-xs font-medium text-neutral-600">Church</label>
            <select
              value={churchId}
              onChange={(e) => {
                onChurchChange?.(e.target.value);
                setPage(1);
              }}
              className={field}
            >
              <option value="">All churches</option>
              {churches.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="min-w-[12rem]">
          <label className="mb-1 block text-xs font-medium text-neutral-600">Reason</label>
          <select
            value={reasonFilter}
            onChange={(e) => {
              setReasonFilter(e.target.value);
              setPage(1);
            }}
            className={field}
          >
            <option value="">All inactive reasons</option>
            {INACTIVE_REASON_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className={`rounded-lg px-4 py-2 text-sm font-medium text-white ${
            accent === 'violet' ? 'bg-violet-600 hover:bg-violet-500' : 'bg-sky-600 hover:bg-sky-500'
          }`}
        >
          Refresh
        </button>
        <div className="ml-auto">
          <MemberExportButtons
            accent={accent}
            title="Inactive members"
            subtitle={
              reasonFilter
                ? `Reason: ${INACTIVE_REASON_OPTIONS.find((o) => o.value === reasonFilter)?.label || reasonFilter}`
                : 'All inactive reasons'
            }
            filenameBase="inactive-members"
            includeChurch={mode === 'superadmin'}
            includeInactiveReason
            getRows={getExportRows}
          />
        </div>
      </div>

      {err ? (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{err}</p>
      ) : null}

      {busy ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-neutral-500">
          <Loader2 className="size-5 animate-spin" />
          Loading…
        </div>
      ) : (
        <>
          <div className="table-scroll overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full min-w-[1100px] text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
                  <th className="px-4 py-3 font-medium">Member ID</th>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  {mode === 'superadmin' ? <th className="px-4 py-3 font-medium">Church</th> : null}
                  <th className="px-4 py-3 font-medium">Membership status</th>
                  <th className="px-4 py-3 font-medium">Reason</th>
                  <th className="px-4 py-3 font-medium">Note</th>
                  <th className="px-4 py-3 font-medium">Since</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="text-neutral-800">
                {rows.map((m) => {
                  const churchName =
                    m.church && typeof m.church === 'object' && 'name' in m.church
                      ? String((m.church as { name?: string }).name || '—')
                      : '—';
                  return (
                    <tr key={m.id} className="border-b border-neutral-100 last:border-0">
                      <td className="px-4 py-3 font-mono text-xs text-neutral-700">{m.memberId || '—'}</td>
                      <td className="px-4 py-3 font-medium">{m.fullName || m.name || '—'}</td>
                      <td className="px-4 py-3 text-neutral-600">{m.email}</td>
                      {mode === 'superadmin' ? (
                        <td className="px-4 py-3 text-neutral-700">{churchName}</td>
                      ) : null}
                      <td className="px-4 py-3 text-xs text-neutral-800">
                        {labelMembershipStatus(m.membershipStatus)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                          {m.inactiveReasonLabel || m.inactiveReason || 'Inactive'}
                        </span>
                      </td>
                      <td className="max-w-[220px] px-4 py-3 text-xs text-neutral-600" title={m.inactiveReasonNote || ''}>
                        {m.inactiveReasonNote?.trim() ? m.inactiveReasonNote : '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-neutral-600">
                        {formatStatusWhen(m.inactiveAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={memberViewHref(m.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50"
                        >
                          <Eye className="size-3.5" aria-hidden />
                          View
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-neutral-500">
                No inactive members{reasonFilter ? ' for this reason' : ''}.
              </p>
            ) : null}
          </div>
          <Pagination
            page={page}
            totalPages={meta.totalPages}
            total={meta.total}
            limit={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
            className="mt-4"
          />
        </>
      )}
    </div>
  );
}
