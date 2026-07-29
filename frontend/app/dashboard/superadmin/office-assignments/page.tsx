'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Loader2, Plus } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { SelectOption } from '@/components/ui/SelectOption';
import { fetchScopedMembers, scopedMemberToOption } from '@/lib/scopedMembers';

const field =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20';

type Assignment = {
  _id: string;
  roleLabel: string;
  roleKey: string;
  status: string;
  startDate?: string;
  endDate?: string;
  user?: { _id: string; fullName?: string; email?: string; memberId?: string };
  council?: { name?: string; abbreviation?: string } | null;
  region?: { name?: string; code?: string } | null;
  scopeType?: string;
};

type OfficeRole = { _id: string; roleKey: string; roleLabel: string };
type Council = { _id: string; name: string };
type Region = { _id: string; name: string; council?: string | { _id: string } };

export default function OfficeAssignmentsPage() {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [rows, setRows] = useState<Assignment[]>([]);
  const [roles, setRoles] = useState<OfficeRole[]>([]);
  const [councils, setCouncils] = useState<Council[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [memberOptions, setMemberOptions] = useState<
    Array<{ value: string; label: string; description?: string }>
  >([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [memberId, setMemberId] = useState('');
  const [roleDefinitionId, setRoleDefinitionId] = useState('');
  const [councilId, setCouncilId] = useState('');
  const [regionId, setRegionId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    const [assignments, roleRows, councilRows, regionRows] = await Promise.all([
      apiFetch<Assignment[]>('/api/superadmin/office-assignments', { token }),
      apiFetch<OfficeRole[]>('/api/superadmin/office-roles', { token }),
      apiFetch<Council[]>('/api/superadmin/councils', { token }),
      apiFetch<Region[]>('/api/superadmin/council-regions', { token }),
    ]);
    setRows(assignments);
    setRoles(roleRows);
    setCouncils(councilRows);
    setRegions(regionRows);
  }, [token]);

  useEffect(() => {
    if (!loading && (!user || user.role !== 'SUPERADMIN')) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    if (user?.role === 'SUPERADMIN' && token) {
      load().catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load assignments'));
    }
  }, [user, token, load]);

  useEffect(() => {
    if (!token || !councilId) {
      setMemberOptions([]);
      setMemberId('');
      return;
    }
    let cancelled = false;
    setLoadingMembers(true);
    fetchScopedMembers(token, { councilId, isActive: true })
      .then((members) => {
        if (cancelled) return;
        setMemberOptions(members.map(scopedMemberToOption));
      })
      .catch((e) => {
        if (!cancelled) {
          setErr(e instanceof Error ? e.message : 'Failed to load council members');
          setMemberOptions([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMembers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, councilId]);

  const filteredRegions = regions.filter((r) => {
    if (!councilId) return true;
    const c = r.council;
    return typeof c === 'string' ? c === councilId : c?._id === councilId;
  });

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !memberId || !roleDefinitionId || !councilId) {
      setErr('Select a council, a member of that council, and an office role');
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await apiFetch('/api/superadmin/office-assignments', {
        method: 'POST',
        token,
        body: JSON.stringify({
          userId: memberId,
          roleDefinitionId,
          councilId,
          regionId: regionId || undefined,
          scopeType: regionId ? 'COUNCIL_REGION' : 'COUNCIL',
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }),
      });
      setMemberId('');
      setRoleDefinitionId('');
      setRegionId('');
      setStartDate('');
      setEndDate('');
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to assign office');
    } finally {
      setBusy(false);
    }
  }

  async function endAssignment(id: string) {
    if (!token) return;
    setBusy(true);
    try {
      await apiFetch(`/api/superadmin/office-assignments/${id}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({ status: 'ENDED', endDate: new Date().toISOString().slice(0, 10) }),
      });
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to end assignment');
    } finally {
      setBusy(false);
    }
  }

  if (!user || user.role !== 'SUPERADMIN') return null;

  return (
    <div className="dashboard-page w-full min-w-0">
      <Link href="/dashboard/superadmin/office-roles" className="text-sm font-medium text-violet-700 hover:text-violet-900">
        ← Office roles
      </Link>
      <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Office assignments</h1>
      <p className="mt-1 text-sm text-neutral-600">
        Assign offices only to members who belong to the selected council. Prefer using each council&apos;s Leadership
        page.
      </p>

      {err ? <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p> : null}

      <form onSubmit={onCreate} className="mt-6 space-y-3 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Council</label>
            <SelectOption
              value={councilId}
              onChange={(next) => {
                setCouncilId(next);
                setRegionId('');
                setMemberId('');
              }}
              placeholder="Select council first"
              dialogTitle="Select council"
              options={councils.map((c) => ({ value: c._id, label: c.name }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Member (this council only)</label>
            <SelectOption
              value={memberId}
              onChange={setMemberId}
              allowClear={false}
              loading={loadingMembers}
              disabled={!councilId || loadingMembers}
              placeholder={councilId ? 'Select member…' : 'Select council first'}
              dialogTitle="Select council member"
              dialogDescription={
                councilId ? `${memberOptions.length} member(s) in this council` : undefined
              }
              searchPlaceholder="Search name, email, or member ID…"
              emptyMessage="No members belong to this council."
              options={memberOptions}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Office role</label>
            <SelectOption
              value={roleDefinitionId}
              onChange={setRoleDefinitionId}
              allowClear={false}
              placeholder="Select role"
              dialogTitle="Select office role"
              options={roles.map((r) => ({ value: r._id, label: r.roleLabel, description: r.roleKey }))}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Region (optional)</label>
            <SelectOption
              value={regionId}
              onChange={setRegionId}
              disabled={!councilId}
              placeholder="No region / council-wide"
              noneLabel="No region / council-wide"
              dialogTitle="Select region"
              options={filteredRegions.map((r) => ({ value: r._id, label: r.name }))}
            />
          </div>
          <div>
            <label htmlFor="assign-start" className="mb-1 block text-xs font-medium text-neutral-600">
              Start date
            </label>
            <input
              id="assign-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className={field}
            />
          </div>
          <div>
            <label htmlFor="assign-end" className="mb-1 block text-xs font-medium text-neutral-600">
              End date
            </label>
            <input
              id="assign-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className={field}
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={busy || !councilId || !memberId || !roleDefinitionId}
          className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
          Assign office
        </button>
      </form>

      <div className="mt-6 space-y-2">
        {rows.map((a) => (
          <div
            key={a._id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 bg-white px-4 py-3 text-sm"
          >
            <div>
              <p className="font-medium text-neutral-900">
                {a.roleLabel} · {a.user?.fullName || a.user?.email || 'Member'}
              </p>
              <p className="text-xs text-neutral-600">
                {a.council?.abbreviation || a.council?.name || '—'}
                {a.region?.name ? ` · ${a.region.name}` : ''}
                {' · '}
                {a.status}
              </p>
            </div>
            {a.status === 'ACTIVE' ? (
              <button
                type="button"
                onClick={() => void endAssignment(a._id)}
                disabled={busy}
                className="text-xs font-medium text-red-700 hover:underline disabled:opacity-50"
              >
                End
              </button>
            ) : null}
          </div>
        ))}
        {rows.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500">
            No office assignments yet.
          </p>
        ) : null}
      </div>
    </div>
  );
}
