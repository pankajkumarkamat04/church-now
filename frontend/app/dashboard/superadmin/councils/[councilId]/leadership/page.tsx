'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Loader2, UserPlus, X } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { fieldViolet } from '@/lib/uiClasses';
import { useAuth } from '@/contexts/AuthContext';
import { SelectOption } from '@/components/ui/SelectOption';

type Council = { _id: string; name: string; abbreviation?: string };
type Region = { _id: string; name: string; code?: string };
type OfficeRole = {
  _id: string;
  roleKey: string;
  roleLabel: string;
  sortOrder?: number;
  council?: { _id: string; name?: string; abbreviation?: string } | null;
};
type MemberRow = {
  id: string;
  email: string;
  fullName?: string;
  memberId?: string;
  church?: { _id: string; name: string } | string | null;
  isActive?: boolean;
};
type Assignment = {
  _id: string;
  roleLabel: string;
  roleKey: string;
  status: string;
  startDate?: string;
  endDate?: string;
  user?: { _id: string; fullName?: string; email?: string; memberId?: string };
  region?: { _id?: string; name?: string; code?: string } | null;
  roleDefinition?: { _id: string; roleKey?: string; roleLabel?: string } | null;
};

function churchName(m: MemberRow): string {
  if (typeof m.church === 'object' && m.church && 'name' in m.church) return m.church.name || '';
  return '';
}

function churchIdOf(m: MemberRow): string {
  if (typeof m.church === 'object' && m.church && '_id' in m.church) return String(m.church._id || '');
  if (typeof m.church === 'string') return m.church;
  return '';
}

function formatDate(value?: string) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString();
}

export default function SuperadminCouncilLeadershipPage() {
  const params = useParams();
  const councilId = String(params.councilId || '');
  const { user, token, loading } = useAuth();
  const router = useRouter();

  const [council, setCouncil] = useState<Council | null>(null);
  const [roles, setRoles] = useState<OfficeRole[]>([]);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAssign, setShowAssign] = useState(false);
  const [assignRoleId, setAssignRoleId] = useState('');
  const [assignRegionId, setAssignRegionId] = useState('');
  const [assignChurchId, setAssignChurchId] = useState('');
  const [assignMemberId, setAssignMemberId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const load = useCallback(async () => {
    if (!token || !councilId) return;
    setBusy(true);
    setErr(null);
    try {
      const [roleRows, assignmentRows, regionRows, memberRes] = await Promise.all([
        apiFetch<OfficeRole[]>(
          `/api/superadmin/office-roles?councilId=${encodeURIComponent(councilId)}&ensure=1&councilOnly=1`,
          { token }
        ),
        apiFetch<Assignment[]>(
          `/api/superadmin/office-assignments?councilId=${encodeURIComponent(councilId)}`,
          { token }
        ),
        apiFetch<Region[]>(
          `/api/superadmin/council-regions?councilId=${encodeURIComponent(councilId)}`,
          { token }
        ).catch(() => [] as Region[]),
        apiFetch<{ council: Council; members: MemberRow[] }>(
          `/api/superadmin/councils/${councilId}/members`,
          { token }
        ),
      ]);
      setRoles(roleRows);
      setAssignments(assignmentRows);
      setRegions(regionRows);
      setMembers(memberRes.members || []);
      setCouncil(memberRes.council);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load council leadership');
    } finally {
      setBusy(false);
    }
  }, [token, councilId]);

  useEffect(() => {
    if (!loading && (!user || user.role !== 'SUPERADMIN')) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => {
    if (user?.role === 'SUPERADMIN' && token && councilId) {
      void load();
    }
  }, [user, token, councilId, load]);

  const activeByRole = useMemo(() => {
    const map = new Map<string, Assignment[]>();
    for (const a of assignments) {
      if (a.status !== 'ACTIVE') continue;
      const roleId = a.roleDefinition?._id || '';
      const key = roleId || a.roleKey;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(a);
    }
    return map;
  }, [assignments]);

  const churchOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      const id = churchIdOf(m);
      const name = churchName(m);
      if (id && name) map.set(id, name);
    }
    return [...map.entries()]
      .map(([id, name]) => ({ _id: id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [members]);

  const memberSelectOptions = useMemo(
    () =>
      members
        .filter((m) => m.isActive !== false)
        .filter((m) => !assignChurchId || churchIdOf(m) === assignChurchId)
        .map((m) => ({
          value: m.id,
          label: `${m.memberId ? `${m.memberId} — ` : ''}${m.fullName || m.email}`,
          description: [m.email, churchName(m)].filter(Boolean).join(' · ') || undefined,
        })),
    [members, assignChurchId]
  );

  function openAssign(roleId?: string) {
    setAssignRoleId(roleId || roles[0]?._id || '');
    setAssignRegionId('');
    setAssignChurchId('');
    setAssignMemberId('');
    setStartDate('');
    setEndDate('');
    setShowAssign(true);
    setErr(null);
    setOkMsg(null);
  }

  async function onAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !assignRoleId || !assignMemberId) {
      setErr('Select an office role and a member');
      return;
    }
    setBusy(true);
    setErr(null);
    setOkMsg(null);
    try {
      await apiFetch('/api/superadmin/office-assignments', {
        method: 'POST',
        token,
        body: JSON.stringify({
          userId: assignMemberId,
          roleDefinitionId: assignRoleId,
          councilId,
          regionId: assignRegionId || undefined,
          scopeType: assignRegionId ? 'COUNCIL_REGION' : 'COUNCIL',
          startDate: startDate || undefined,
          endDate: endDate || undefined,
        }),
      });
      setShowAssign(false);
      setOkMsg('Leadership assignment saved');
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to assign leader');
    } finally {
      setBusy(false);
    }
  }

  async function endAssignment(id: string) {
    if (!token || !window.confirm('End this leadership assignment?')) return;
    setBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/superadmin/office-assignments/${id}`, {
        method: 'PUT',
        token,
        body: JSON.stringify({ status: 'ENDED', endDate: new Date().toISOString() }),
      });
      setOkMsg('Assignment ended');
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to end assignment');
    } finally {
      setBusy(false);
    }
  }

  if (!user || user.role !== 'SUPERADMIN') return null;

  const title = council
    ? `${council.abbreviation ? `${council.abbreviation} — ` : ''}${council.name}`
    : 'Council';

  return (
    <div className="dashboard-page w-full min-w-0">
      <Link href="/dashboard/superadmin/councils" className="text-sm font-medium text-violet-700 hover:text-violet-900">
        ← Back to councils
      </Link>
      <div className="mt-2 mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl">
            {title} leadership
          </h1>
          <p className="mt-1 text-sm text-neutral-600">
            Assign President, Secretary, Treasurer, and other offices for this council. New councils get these roles
            automatically.
          </p>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <Link
              href={`/dashboard/superadmin/councils/${councilId}/members`}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Members
            </Link>
            <Link
              href={`/dashboard/superadmin/councils/${councilId}/regions`}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Regions
            </Link>
            <Link
              href={`/dashboard/superadmin/councils/${councilId}/edit`}
              className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium text-neutral-700 hover:bg-neutral-50"
            >
              Edit council
            </Link>
          </div>
        </div>
        <button
          type="button"
          onClick={() => openAssign()}
          disabled={!roles.length || busy}
          className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60"
        >
          <UserPlus className="size-4" />
          Assign leader
        </button>
      </div>

      {err ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p> : null}
      {okMsg ? (
        <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-900">
          {okMsg}
        </p>
      ) : null}

      {busy && !roles.length ? (
        <div className="flex justify-center py-16">
          <Loader2 className="size-8 animate-spin text-violet-600" />
        </div>
      ) : (
        <div className="grid gap-3">
          {roles.map((role) => {
            const holders = activeByRole.get(role._id) || activeByRole.get(role.roleKey) || [];
            return (
              <section
                key={role._id}
                className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-neutral-900">{role.roleLabel}</h2>
                    <p className="text-xs text-neutral-500">{role.roleKey}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAssign(role._id)}
                    disabled={busy}
                    className="cursor-pointer rounded-lg border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-medium text-violet-900 hover:bg-violet-100 disabled:opacity-60"
                  >
                    Assign
                  </button>
                </div>
                {holders.length === 0 ? (
                  <p className="mt-3 text-sm text-neutral-500">No active leader assigned.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {holders.map((a) => (
                      <li
                        key={a._id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm"
                      >
                        <div>
                          <p className="font-medium text-neutral-900">
                            {a.user?.fullName || a.user?.email || 'Member'}
                          </p>
                          <p className="text-xs text-neutral-600">
                            {a.user?.memberId ? `${a.user.memberId} · ` : ''}
                            {a.user?.email || ''}
                            {a.region?.name ? ` · Region: ${a.region.name}` : ' · Council-wide'}
                            {' · '}
                            {formatDate(a.startDate)}
                            {a.endDate ? ` → ${formatDate(a.endDate)}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void endAssignment(a._id)}
                          disabled={busy}
                          className="cursor-pointer text-xs font-medium text-red-700 hover:underline disabled:opacity-50"
                        >
                          End
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
          {!roles.length ? (
            <p className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 px-6 py-10 text-center text-sm text-neutral-600">
              No leadership offices for this council yet. Reload the page to seed standard roles, or create custom
              roles under Office roles.
            </p>
          ) : null}
        </div>
      )}

      {showAssign ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <form
            onSubmit={onAssign}
            className="relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl bg-white p-6 shadow-xl"
          >
            <button
              type="button"
              onClick={() => setShowAssign(false)}
              className="absolute right-3 top-3 rounded-md p-1 text-neutral-500 hover:bg-neutral-100"
              aria-label="Close"
            >
              <X className="size-4" />
            </button>
            <h2 className="pr-8 text-lg font-semibold text-neutral-900">Assign council leader</h2>
            <p className="mt-1 text-xs text-neutral-600">
              Pick a member of this council and the office they will hold.
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Office</label>
                <SelectOption
                  value={assignRoleId}
                  onChange={setAssignRoleId}
                  allowClear={false}
                  placeholder="Select office…"
                  dialogTitle="Select office"
                  options={roles.map((r) => ({ value: r._id, label: r.roleLabel, description: r.roleKey }))}
                />
              </div>

              {regions.length > 0 ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">
                    Region (optional)
                  </label>
                  <SelectOption
                    value={assignRegionId}
                    onChange={setAssignRegionId}
                    placeholder="Council-wide"
                    noneLabel="Council-wide"
                    dialogTitle="Select region"
                    options={regions.map((r) => ({
                      value: r._id,
                      label: r.code ? `${r.name} (${r.code})` : r.name,
                    }))}
                  />
                </div>
              ) : null}

              {churchOptions.length > 0 ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">
                    Filter by church (optional)
                  </label>
                  <SelectOption
                    value={assignChurchId}
                    onChange={(next) => {
                      setAssignChurchId(next);
                      setAssignMemberId('');
                    }}
                    placeholder="All churches"
                    noneLabel="All churches"
                    dialogTitle="Filter by church"
                    searchPlaceholder="Search churches…"
                    options={churchOptions.map((c) => ({ value: c._id, label: c.name }))}
                  />
                </div>
              ) : null}

              <div>
                <label className="mb-1 block text-xs font-medium text-neutral-600">Member</label>
                <SelectOption
                  value={assignMemberId}
                  onChange={setAssignMemberId}
                  allowClear={false}
                  placeholder="Select member…"
                  dialogTitle="Select council member"
                  dialogDescription={`${memberSelectOptions.length} member(s)${
                    assignChurchId ? ' in selected church' : ' in this council'
                  }`}
                  searchPlaceholder="Search name, email, member ID…"
                  emptyMessage={
                    assignChurchId
                      ? 'No council members in the selected church.'
                      : 'No members belong to this council.'
                  }
                  options={memberSelectOptions}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">Start date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={fieldViolet}
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-neutral-600">End date</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={fieldViolet}
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 flex gap-2">
              <button
                type="submit"
                disabled={busy || !assignMemberId || !assignRoleId}
                className="flex-1 cursor-pointer rounded-lg bg-violet-600 py-2 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60"
              >
                {busy ? 'Saving…' : 'Save assignment'}
              </button>
              <button
                type="button"
                onClick={() => setShowAssign(false)}
                className="cursor-pointer rounded-lg border border-neutral-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
