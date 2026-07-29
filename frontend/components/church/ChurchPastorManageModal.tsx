'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch, type Paginated, unwrapPaginatedArray } from '@/lib/api';
import { PastorAssignModal } from './PastorAssignModal';
import {
  RemoveSpiritualLeaderModal,
  type SpiritualLeaderRemoveTarget,
} from './RemoveSpiritualLeaderModal';
import { MAX_PASTOR_TERM_CYCLES, pastorTermCycleLabel, pastorTermLengthLabel } from '@/lib/pastorTerms';

type PastorTerm = {
  _id: string;
  _leadershipOnly?: boolean;
  pastor?: { fullName?: string; email?: string; memberId?: string };
  church?: { _id?: string; name?: string };
  termNumber: number;
  termLengthYears?: number | null;
  termStart?: string | null;
  termEnd?: string | null;
  status: 'ASSIGNED' | 'RENEWED' | 'TRANSFER_REQUIRED' | 'TRANSFERRED' | 'LEADERSHIP_ONLY';
};

function isLeadershipOnlyRow(row: PastorTerm): boolean {
  return Boolean(row._leadershipOnly) || row.status === 'LEADERSHIP_ONLY';
}

function buildRemoveTarget(row: PastorTerm, churchId: string, churchName: string): SpiritualLeaderRemoveTarget {
  return {
    id: row._id,
    leadershipOnly: isLeadershipOnlyRow(row),
    churchId,
    churchName,
    pastorName: row.pastor?.fullName || row.pastor?.email || '—',
    pastorEmail: row.pastor?.email,
    memberId: row.pastor?.memberId,
    termNumber: row.termNumber,
    termLengthYears: row.termLengthYears,
    termStart: row.termStart ?? null,
    termEnd: row.termEnd ?? null,
    status: row.status,
  };
}
const ACTIVE_STATUSES: PastorTerm['status'][] = ['ASSIGNED', 'RENEWED', 'TRANSFER_REQUIRED'];

function isWithinRenewWindow(termEnd?: string | null): boolean {
  if (!termEnd) return false;
  const end = new Date(termEnd);
  if (Number.isNaN(end.getTime())) return false;
  const now = new Date();
  const windowStart = new Date(end);
  windowStart.setMonth(windowStart.getMonth() - 1);
  return now >= windowStart && now <= end;
}

type ChurchOption = { _id: string; name: string };

type Props = {
  open: boolean;
  onClose: () => void;
  token: string | null;
  churchId: string;
  churchName: string;
  /** Notify parent lists/tabs to refetch after assign/renew/transfer/remove. */
  onRefresh?: () => void | Promise<void>;
};

export function ChurchPastorManageModal({
  open,
  onClose,
  token,
  churchId,
  churchName,
  onRefresh,
}: Props) {
  const [rows, setRows] = useState<PastorTerm[]>([]);
  const [churches, setChurches] = useState<ChurchOption[]>([]);
  const [assignOpen, setAssignOpen] = useState(false);
  const [transferToByTerm, setTransferToByTerm] = useState<Record<string, string>>({});
  const [busyTermId, setBusyTermId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<SpiritualLeaderRemoveTarget | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const hasActivePastor = rows.some((r) => ACTIVE_STATUSES.includes(r.status) || isLeadershipOnlyRow(r));

  async function load() {
    if (!token || !churchId) return;
    const [termsRaw, allChurchesRaw] = await Promise.all([
      apiFetch<PastorTerm[] | Paginated<PastorTerm>>(
        `/api/superadmin/pastor-terms?churchId=${encodeURIComponent(churchId)}&limit=3000`,
        { token }
      ),
      apiFetch<ChurchOption[] | Paginated<ChurchOption>>('/api/superadmin/sub-churches?limit=500', { token }),
    ]);
    setRows(unwrapPaginatedArray(termsRaw));
    setChurches(unwrapPaginatedArray(allChurchesRaw));
  }

  async function refreshAll() {
    await load();
    await Promise.resolve(onRefresh?.());
  }

  useEffect(() => {
    if (!open || !token || !churchId) return;
    load().catch((e) => setErr(e instanceof Error ? e.message : 'Failed to load pastor terms'));
  }, [open, token, churchId]);

  async function renew(termId: string) {
    if (!token) return;
    setBusyTermId(termId);
    setErr(null);
    try {
      await apiFetch(`/api/superadmin/pastor-terms/${termId}/renew`, { method: 'POST', token });
      await refreshAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to renew term');
    } finally {
      setBusyTermId(null);
    }
  }

  async function transfer(termId: string) {
    if (!token) return;
    const toChurchId = transferToByTerm[termId];
    if (!toChurchId) return;
    setBusyTermId(termId);
    setErr(null);
    try {
      await apiFetch(`/api/superadmin/pastor-terms/${termId}/transfer`, {
        method: 'POST',
        token,
        body: JSON.stringify({ toChurchId }),
      });
      await refreshAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to transfer pastor');
    } finally {
      setBusyTermId(null);
    }
  }

  async function confirmRemove() {
    if (!token || !removeTarget) return;
    setRemoveBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/superadmin/pastor-terms/${encodeURIComponent(removeTarget.id)}`, {
        method: 'DELETE',
        token,
      });
      setRemoveTarget(null);
      await refreshAll();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to remove spiritual leader');
    } finally {
      setRemoveBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-900/40 p-4">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">Pastor management</p>
            <h3 className="text-lg font-semibold text-neutral-900">{churchName}</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-neutral-500 hover:bg-neutral-100">
            <X className="size-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">
          {!hasActivePastor ? (
            <button
              type="button"
              onClick={() => setAssignOpen(true)}
              className="mb-4 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500"
            >
              Assign spiritual pastor
            </button>
          ) : null}
          {err ? <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p> : null}
          <div className="table-scroll overflow-x-auto rounded-xl border border-neutral-200">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
                  <th className="px-4 py-3 font-medium">Pastor</th>
                  <th className="px-4 py-3 font-medium">Member ID</th>
                  <th className="px-4 py-3 font-medium">Term</th>
                  <th className="px-4 py-3 font-medium">Length</th>
                  <th className="px-4 py-3 font-medium">Ends</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="text-neutral-800">
                {rows.map((row) => {
                  const leadershipOnly = isLeadershipOnlyRow(row);
                  return (
                    <tr
                      key={row._id}
                      className={`border-b border-neutral-100 last:border-0 ${leadershipOnly ? 'bg-amber-50/50' : ''}`}
                    >
                      <td className="px-4 py-3">{row.pastor?.fullName || row.pastor?.email || '—'}</td>
                      <td className="px-4 py-3">{row.pastor?.memberId || '—'}</td>
                      <td className="px-4 py-3">
                        {leadershipOnly ? '—' : pastorTermCycleLabel(row.termNumber, row.termLengthYears)}
                      </td>
                      <td className="px-4 py-3">
                        {leadershipOnly ? 'No term yet' : pastorTermLengthLabel(row.termLengthYears)}
                      </td>
                      <td className="px-4 py-3">
                        {leadershipOnly || !row.termEnd ? '—' : new Date(row.termEnd).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        {leadershipOnly ? 'Church leadership' : row.status.replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end flex-wrap gap-2">
                          {!leadershipOnly ? (
                            <>
                              <button
                                type="button"
                                onClick={() => renew(row._id)}
                                disabled={
                                  busyTermId === row._id ||
                                  row.termNumber >= MAX_PASTOR_TERM_CYCLES ||
                                  row.status === 'TRANSFER_REQUIRED' ||
                                  !isWithinRenewWindow(row.termEnd)
                                }
                                className="rounded-lg border border-violet-300 px-2 py-1 text-xs font-medium text-violet-800 disabled:opacity-50"
                              >
                                Renew
                              </button>
                              <select
                                value={transferToByTerm[row._id] || ''}
                                onChange={(e) => setTransferToByTerm((prev) => ({ ...prev, [row._id]: e.target.value }))}
                                className="rounded-lg border border-neutral-300 bg-white px-2 py-1 text-xs"
                              >
                                <option value="">Transfer church</option>
                                {churches
                                  .filter((c) => c._id !== churchId)
                                  .map((c) => (
                                    <option key={c._id} value={c._id}>
                                      {c.name}
                                    </option>
                                  ))}
                              </select>
                              <button
                                type="button"
                                onClick={() => transfer(row._id)}
                                disabled={busyTermId === row._id || !transferToByTerm[row._id]}
                                className="rounded-lg border border-amber-300 px-2 py-1 text-xs font-medium text-amber-800 disabled:opacity-50"
                              >
                                Transfer
                              </button>
                            </>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => setRemoveTarget(buildRemoveTarget(row, churchId, churchName))}
                            disabled={busyTermId === row._id}
                            className="rounded-lg border border-red-300 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                          >
                            Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {rows.length === 0 ? <p className="px-4 py-8 text-center text-sm text-neutral-500">No pastor assignments yet.</p> : null}
          </div>
        </div>
      </div>
      <PastorAssignModal
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        token={token}
        churchId={churchId}
        mode="superadmin"
        onSaved={async () => {
          await refreshAll();
        }}
      />
      <RemoveSpiritualLeaderModal
        open={!!removeTarget}
        target={removeTarget}
        busy={removeBusy}
        error={removeTarget ? err : null}
        onClose={() => {
          if (!removeBusy) {
            setRemoveTarget(null);
            setErr(null);
          }
        }}
        onConfirm={() => void confirmRemove()}
      />
    </div>
  );
}
