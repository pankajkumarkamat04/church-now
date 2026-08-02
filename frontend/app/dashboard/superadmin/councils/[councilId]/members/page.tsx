'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { fieldViolet } from '@/lib/uiClasses';
import { useAuth } from '@/contexts/AuthContext';
import { Pagination } from '@/components/ui/Pagination';
import { MemberExportButtons } from '@/components/members/MemberExportButtons';
import { toMemberExportRow } from '@/lib/memberExport';

type Row = {
  id: string;
  email: string;
  fullName?: string;
  memberId?: string;
  role?: string;
  memberBadgeType?: 'BADGED' | 'NON_BADGED';
  church?: { _id: string; name: string } | string | null;
  isActive?: boolean;
};

type Res = { council: { _id: string; name: string }; members: Row[] };

function churchName(m: Row): string {
  if (typeof m.church === 'object' && m.church && 'name' in m.church) {
    return m.church.name || '';
  }
  return '';
}

function churchIdOf(m: Row): string {
  if (typeof m.church === 'object' && m.church && '_id' in m.church) {
    return String(m.church._id || '');
  }
  return '';
}

export default function SuperadminCouncilMembersPage() {
  const params = useParams();
  const councilId = params.councilId as string;
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [data, setData] = useState<Res | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [churchFilter, setChurchFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'MEMBER' | 'ADMIN'>('ALL');
  const [isActiveFilter, setIsActiveFilter] = useState('');
  const [badgeFilter, setBadgeFilter] = useState<'' | 'BADGED' | 'NON_BADGED'>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const load = useCallback(async () => {
    if (!token || !councilId) return;
    const r = await apiFetch<Res>(`/api/superadmin/councils/${councilId}/members`, { token });
    setData(r);
  }, [token, councilId]);

  useEffect(() => {
    if (!loading && (!user || user.role !== 'SUPERADMIN')) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    if (user?.role === 'SUPERADMIN' && token && councilId) {
      load().catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load'));
    }
  }, [user, token, councilId, load]);

  const churchOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of data?.members || []) {
      const id = churchIdOf(m);
      const name = churchName(m);
      if (id && name) map.set(id, name);
    }
    return [...map.entries()]
      .map(([id, name]) => ({ _id: id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data?.members]);

  const hasFilters =
    Boolean(search.trim()) ||
    Boolean(churchFilter) ||
    roleFilter !== 'ALL' ||
    Boolean(isActiveFilter) ||
    Boolean(badgeFilter);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.members || []).filter((m) => {
      if (churchFilter && churchIdOf(m) !== churchFilter) return false;
      if (roleFilter !== 'ALL' && m.role !== roleFilter) return false;
      if (isActiveFilter === 'true' && m.isActive === false) return false;
      if (isActiveFilter === 'false' && m.isActive !== false) return false;
      if (badgeFilter === 'BADGED' && m.memberBadgeType !== 'BADGED') return false;
      if (badgeFilter === 'NON_BADGED' && m.memberBadgeType === 'BADGED') return false;
      if (q) {
        const hay = [m.fullName, m.email, m.memberId, churchName(m)]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data?.members, search, churchFilter, roleFilter, isActiveFilter, badgeFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, churchFilter, roleFilter, isActiveFilter, badgeFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = useMemo(
    () => filtered.slice((page - 1) * pageSize, page * pageSize),
    [filtered, page, pageSize]
  );

  const filterMessage = useMemo(() => {
    if (!hasFilters) return 'Showing all members in this council.';
    const parts: string[] = [];
    if (search.trim()) parts.push(`search “${search.trim()}”`);
    if (churchFilter) {
      parts.push(churchOptions.find((c) => c._id === churchFilter)?.name || 'selected church');
    }
    if (roleFilter === 'MEMBER') parts.push('members only');
    if (roleFilter === 'ADMIN') parts.push('admins only');
    if (isActiveFilter === 'true') parts.push('active');
    if (isActiveFilter === 'false') parts.push('inactive');
    if (badgeFilter === 'BADGED') parts.push('badged');
    if (badgeFilter === 'NON_BADGED') parts.push('non-badged');
    return `Filters applied: ${parts.join(', ')}. ${filtered.length} match${filtered.length === 1 ? '' : 'es'}.`;
  }, [hasFilters, search, churchFilter, churchOptions, roleFilter, isActiveFilter, badgeFilter, filtered.length]);

  function clearFilters() {
    setSearch('');
    setChurchFilter('');
    setRoleFilter('ALL');
    setIsActiveFilter('');
    setBadgeFilter('');
  }

  if (!user || user.role !== 'SUPERADMIN') return null;

  return (
    <div className="dashboard-page w-full min-w-0">
      <Link href="/dashboard/superadmin/councils" className="text-sm font-medium text-violet-700 hover:text-violet-900">
        ← Back to councils
      </Link>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl">
        {data?.council?.name || 'Council'} members
      </h1>
      <p className="mt-1 text-sm text-neutral-600">
        Filter by church, account type, status, badge, or search by name, email, or member ID.
      </p>
      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        <Link
          href={`/dashboard/superadmin/councils/${councilId}/leadership`}
          className="rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 font-medium text-violet-900 hover:bg-violet-100"
        >
          Leadership
        </Link>
        <Link
          href={`/dashboard/superadmin/councils/${councilId}/regions`}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50"
        >
          Regions
        </Link>
      </div>
      {err ? <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p> : null}

      <div className="mt-5 rounded-xl border border-neutral-200 bg-white p-4">
        <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-violet-700">Filters</p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="sm:col-span-2 lg:col-span-1">
            <label className="mb-1 block text-xs font-medium text-neutral-600">Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Name, email, ID…"
                className={`${fieldViolet} pl-9`}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Church</label>
            <select
              value={churchFilter}
              onChange={(e) => setChurchFilter(e.target.value)}
              className={fieldViolet}
            >
              <option value="">All churches</option>
              {churchOptions.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Account</label>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'ALL' | 'MEMBER' | 'ADMIN')}
              className={fieldViolet}
            >
              <option value="ALL">All accounts</option>
              <option value="MEMBER">Members only</option>
              <option value="ADMIN">Church admins only</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Status</label>
            <select
              value={isActiveFilter}
              onChange={(e) => setIsActiveFilter(e.target.value)}
              className={fieldViolet}
            >
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Badge</label>
            <select
              value={badgeFilter}
              onChange={(e) => setBadgeFilter(e.target.value as '' | 'BADGED' | 'NON_BADGED')}
              className={fieldViolet}
            >
              <option value="">All members</option>
              <option value="BADGED">Badged</option>
              <option value="NON_BADGED">Non-badged</option>
            </select>
          </div>
        </div>
        <div
          className={`mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2 ${
            hasFilters ? 'border-violet-200 bg-violet-50' : 'border-neutral-200 bg-neutral-50'
          }`}
        >
          <p className={`text-xs ${hasFilters ? 'text-violet-900' : 'text-neutral-700'}`}>{filterMessage}</p>
          <div className="flex flex-wrap items-center gap-3">
            <MemberExportButtons
              accent="violet"
              title={`${data?.council?.name || 'Council'} members`}
              subtitle={filterMessage}
              filenameBase={`${data?.council?.name || 'council'}-members`}
              includeChurch
              rows={filtered.map((m) =>
                toMemberExportRow(m as unknown as Record<string, unknown>)
              )}
            />
            {hasFilters ? (
              <button
                type="button"
                onClick={clearFilters}
                className="cursor-pointer text-xs font-medium text-violet-700 hover:text-violet-900"
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className="mt-4 table-scroll overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead>
            <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
              <th className="px-4 py-3 font-medium">Member ID</th>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Church</th>
              <th className="px-4 py-3 font-medium">Badge</th>
              <th className="px-4 py-3 font-medium">Account</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="text-neutral-800">
            {paged.map((m) => (
              <tr key={m.id} className="border-b border-neutral-100 last:border-0">
                <td className="px-4 py-3 font-mono text-xs text-neutral-700">{m.memberId || '—'}</td>
                <td className="px-4 py-3">{m.fullName || '—'}</td>
                <td className="px-4 py-3">{m.email}</td>
                <td className="px-4 py-3">{churchName(m) || '—'}</td>
                <td className="px-4 py-3">{m.memberBadgeType === 'BADGED' ? 'Badged' : 'Non-badged'}</td>
                <td className="px-4 py-3">{m.role === 'ADMIN' ? 'Church admin' : 'Member'}</td>
                <td className="px-4 py-3">{m.isActive === false ? 'Inactive' : 'Active'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!data ? (
          <p className="px-4 py-8 text-center text-sm text-neutral-500">Loading…</p>
        ) : filtered.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-neutral-500">
            {data.members.length === 0
              ? 'No members assigned to this council.'
              : 'No members match the current filters.'}
          </p>
        ) : null}
        {filtered.length > 0 ? (
          <Pagination
            page={page}
            totalPages={totalPages}
            total={filtered.length}
            limit={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(n) => {
              setPageSize(n);
              setPage(1);
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
