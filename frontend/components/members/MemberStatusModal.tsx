'use client';

import { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import {
  ACTIVE_REASON_OPTIONS,
  INACTIVE_REASON_OPTIONS,
  membershipStatusFromActiveReason,
  membershipStatusFromInactiveReason,
} from '@/lib/memberStatus';
import { labelMembershipStatus } from '@/lib/membershipTaxonomy';
import { fieldSky, fieldViolet, secondaryBtn } from '@/lib/uiClasses';

type Mode = 'inactive' | 'active';

export type MemberStatusTarget = {
  id: string;
  name: string;
  email?: string;
};

type Props = {
  open: boolean;
  mode: Mode;
  target: MemberStatusTarget | null;
  busy?: boolean;
  accent?: 'sky' | 'violet';
  error?: string | null;
  onClose: () => void;
  onConfirm: (payload: { reason: string; note: string }) => void | Promise<void>;
};

export function MemberStatusModal({
  open,
  mode,
  target,
  busy = false,
  accent = 'violet',
  error,
  onClose,
  onConfirm,
}: Props) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [localErr, setLocalErr] = useState<string | null>(null);

  const field = accent === 'sky' ? fieldSky : fieldViolet;
  const options = mode === 'inactive' ? INACTIVE_REASON_OPTIONS : ACTIVE_REASON_OPTIONS;
  const title = mode === 'inactive' ? 'Mark member inactive' : 'Activate member';
  const confirmLabel = mode === 'inactive' ? 'Mark inactive' : 'Activate';
  const confirmBtn =
    mode === 'inactive'
      ? 'cursor-pointer rounded-lg bg-amber-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-amber-500 disabled:opacity-60'
      : accent === 'sky'
        ? 'cursor-pointer rounded-lg bg-sky-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-60'
        : 'cursor-pointer rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-60';

  useEffect(() => {
    if (!open) return;
    setReason('');
    setNote('');
    setLocalErr(null);
  }, [open, mode, target?.id]);

  if (!open || !target) return null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setLocalErr(null);
    if (!reason) {
      setLocalErr('Select a reason');
      return;
    }
    if (reason === 'OTHER' && !note.trim()) {
      setLocalErr('Add a short note when reason is Other');
      return;
    }
    void onConfirm({ reason, note: note.trim() });
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-neutral-900/50 p-4">
      <div
        className="flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-700 dark:bg-neutral-900"
        role="dialog"
        aria-modal="true"
        aria-labelledby="member-status-title"
      >
        <div className="flex items-start justify-between border-b border-neutral-200 px-5 py-4 dark:border-neutral-700">
          <div>
            <h3 id="member-status-title" className="text-lg font-semibold text-neutral-900 dark:text-neutral-100">
              {title}
            </h3>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
              <span className="font-medium text-neutral-800 dark:text-neutral-200">{target.name}</span>
              {target.email ? <span className="text-neutral-500"> · {target.email}</span> : null}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="cursor-pointer rounded-lg p-1 text-neutral-500 hover:bg-neutral-100 disabled:opacity-50 dark:hover:bg-neutral-800"
            aria-label="Close"
          >
            <X className="size-5" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 overflow-y-auto px-5 py-4">
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            {mode === 'inactive'
              ? 'Members are never deleted. Choose why they are inactive — this also updates Membership status.'
              : 'Restore this member as active. This is logged and Membership status is updated.'}
          </p>

          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">
              Reason <span className="text-red-600">*</span>
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={field}
              required
            >
              <option value="">Select reason…</option>
              {options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {reason ? (
            <p className="rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2 text-xs text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              Membership status will be set to{' '}
              <strong>
                {labelMembershipStatus(
                  mode === 'inactive'
                    ? membershipStatusFromInactiveReason(reason)
                    : membershipStatusFromActiveReason(reason)
                )}
              </strong>
              .
            </p>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">
              Notes {reason === 'OTHER' ? <span className="text-red-600">*</span> : '(optional)'}
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={500}
              placeholder={
                mode === 'inactive'
                  ? 'e.g. moved to Harare Central, married into another congregation…'
                  : 'Optional context for the audit log'
              }
              className={field}
            />
          </div>

          {localErr || error ? (
            <p className="rounded-lg border-2 border-red-400 bg-red-50 px-3 py-2 text-sm font-semibold text-red-800 dark:border-red-500 dark:bg-red-950 dark:text-red-100">
              {localErr || error}
            </p>
          ) : null}

          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} disabled={busy} className={`${secondaryBtn} flex-1`}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className={`${confirmBtn} flex-1`}>
              {busy ? <Loader2 className="mx-auto size-4 animate-spin" /> : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
