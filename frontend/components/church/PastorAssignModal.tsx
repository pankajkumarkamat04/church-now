'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { apiFetch, type AuthUser, type Paginated, unwrapPaginatedArray } from '@/lib/api';
import {
  PASTOR_TERM_LENGTH_OPTIONS,
  pastorTermRenewalHint,
  type PastorTermLengthYears,
} from '@/lib/pastorTerms';
import { SelectOption } from '@/components/ui/SelectOption';

export type PastorAssignChurchOption = {
  _id: string;
  name: string;
  churchType?: 'MAIN' | 'SUB' | string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  token: string | null;
  /** Pre-selected church (optional when churches list is provided). */
  churchId?: string;
  /** When provided (superadmin), user can pick a church in this modal. */
  churches?: PastorAssignChurchOption[];
  mode: 'admin' | 'superadmin';
  onSaved: () => void | Promise<void>;
};

export function PastorAssignModal({
  open,
  onClose,
  token,
  churchId = '',
  churches = [],
  mode,
  onSaved,
}: Props) {
  const [pickedChurchId, setPickedChurchId] = useState('');
  const [members, setMembers] = useState<AuthUser[]>([]);
  const [pastorUserId, setPastorUserId] = useState('');
  const [termLengthYears, setTermLengthYears] = useState<PastorTermLengthYears>(4);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [loadingMembers, setLoadingMembers] = useState(false);

  const effectiveChurchId = pickedChurchId || churchId;
  const canPickChurch = mode === 'superadmin' && churches.length > 0;

  const churchOptions = useMemo(
    () => churches.filter((c) => c.churchType !== 'MAIN'),
    [churches]
  );

  const selectedChurchName =
    churches.find((c) => c._id === effectiveChurchId)?.name ||
    (effectiveChurchId ? 'Selected church' : '');

  useEffect(() => {
    if (!open) {
      setTermLengthYears(4);
      setErr(null);
      setMembers([]);
      setPastorUserId('');
      setPickedChurchId('');
      return;
    }
    // Prefer explicit prop; otherwise leave empty so user must choose.
    setPickedChurchId(churchId || '');
  }, [open, churchId]);

  useEffect(() => {
    if (!open || !token || !effectiveChurchId) {
      setMembers([]);
      setPastorUserId('');
      return;
    }

    let cancelled = false;
    setLoadingMembers(true);
    setErr(null);

    (async () => {
      try {
        if (mode === 'superadmin') {
          const mainRows = await apiFetch<{ _id: string; churchType?: string }[]>(
            `/api/superadmin/main-churches`,
            { token }
          );
          const mainId =
            Array.isArray(mainRows) && mainRows[0]?._id ? String(mainRows[0]._id) : '';
          if (mainId && effectiveChurchId === mainId) {
            if (!cancelled) {
              setErr('Assign the main church pastor on the Main Church Pastor tab.');
              setMembers([]);
              setPastorUserId('');
            }
            return;
          }
          const raw = await apiFetch<AuthUser[] | Paginated<AuthUser>>(
            `/api/superadmin/pastor-members?churchId=${encodeURIComponent(effectiveChurchId)}`,
            { token }
          );
          if (cancelled) return;
          const rows = unwrapPaginatedArray(raw);
          const filtered = rows.filter((r) => r.role === 'MEMBER' || r.role === 'ADMIN');
          setMembers(filtered);
          const firstId = filtered[0]?.id || (filtered[0] as { _id?: string })?._id || '';
          setPastorUserId(firstId);
          setErr(null);
          return;
        }

        const raw = await apiFetch<AuthUser[] | Paginated<AuthUser>>('/api/admin/members', {
          token,
        });
        if (cancelled) return;
        const rows = unwrapPaginatedArray(raw);
        const filtered = rows.filter((r) => r.role === 'MEMBER' || r.role === 'ADMIN');
        setMembers(filtered);
        const firstId = filtered[0]?.id || (filtered[0] as { _id?: string })?._id || '';
        setPastorUserId(firstId);
      } catch (e) {
        if (!cancelled) {
          setErr(e instanceof Error ? e.message : 'Failed to load members');
          setMembers([]);
          setPastorUserId('');
        }
      } finally {
        if (!cancelled) setLoadingMembers(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, token, effectiveChurchId, mode]);

  async function onAssign() {
    if (!token || !pastorUserId || !effectiveChurchId) return;
    setErr(null);
    setBusy(true);
    try {
      const assignPath =
        mode === 'superadmin' ? '/api/superadmin/pastor-terms/assign' : '/api/admin/pastor-terms/assign';
      await apiFetch(assignPath, {
        method: 'POST',
        token,
        body: JSON.stringify(
          mode === 'superadmin'
            ? { churchId: effectiveChurchId, pastorUserId, termLengthYears }
            : { pastorUserId, termLengthYears }
        ),
      });
      await Promise.resolve(onSaved());
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to assign pastor');
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-900/40 p-4">
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pastor-assign-title"
      >
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4">
          <h3 id="pastor-assign-title" className="text-lg font-semibold text-neutral-900">
            Assign spiritual pastor / leader
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg p-2 text-neutral-500 hover:bg-neutral-100"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {canPickChurch ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600">
                Church <span className="text-red-600">*</span>
              </label>
              <SelectOption
                value={pickedChurchId}
                onChange={(next) => {
                  setPickedChurchId(next);
                  setPastorUserId('');
                  setMembers([]);
                }}
                options={churchOptions.map((c) => ({ value: c._id, label: c.name }))}
                placeholder="Select a sub-church"
                noneLabel="— Clear church —"
                allowClear
                dialogTitle="Select church"
                searchPlaceholder="Search churches…"
                emptyMessage="No churches match your search."
                dialogDescription={`${churchOptions.length} sub-church(es)`}
              />
              {pickedChurchId ? (
                <p className="mt-1.5 text-xs text-neutral-500">
                  Assigning to <span className="font-medium text-neutral-800">{selectedChurchName}</span>
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-amber-700">Choose a church to load eligible members.</p>
              )}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">
              Church member / admin <span className="text-red-600">*</span>
            </label>
            <SelectOption
              value={pastorUserId}
              onChange={setPastorUserId}
              loading={loadingMembers}
              disabled={!effectiveChurchId || loadingMembers}
              allowClear={false}
              placeholder={
                !effectiveChurchId
                  ? 'Select a church first'
                  : loadingMembers
                    ? 'Loading members…'
                    : 'Select member / admin'
              }
              noneLabel="— Select member —"
              dialogTitle="Select member / admin"
              searchPlaceholder="Search by name, email, or member ID…"
              emptyMessage="No members match your search."
              dialogDescription={
                effectiveChurchId ? `${members.length} eligible member(s)` : undefined
              }
              options={members.map((m) => {
                const id = m.id || (m as { _id?: string })._id || '';
                const home =
                  typeof (m as { church?: { name?: string } }).church === 'object'
                    ? (m as { church?: { name?: string } }).church?.name
                    : '';
                return {
                  value: id,
                  label: `${(m.memberId || '—').toString()} — ${m.fullName || m.email}`,
                  description: home || m.email || undefined,
                };
              })}
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Term length</label>
            <select
              value={termLengthYears}
              onChange={(e) => setTermLengthYears(Number(e.target.value) === 1 ? 1 : 4)}
              className="w-full cursor-pointer rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20"
            >
              {PASTOR_TERM_LENGTH_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="mt-2 text-xs text-neutral-500">{pastorTermRenewalHint(termLengthYears)}</p>
          </div>

          {err ? (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-neutral-200 bg-neutral-50 px-5 py-4">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm hover:bg-neutral-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void onAssign()}
            disabled={busy || !pastorUserId || !effectiveChurchId}
            className="cursor-pointer rounded-lg bg-violet-600 px-3 py-2 text-sm font-medium text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? 'Assigning…' : 'Assign'}
          </button>
        </div>
      </div>
    </div>
  );
}
