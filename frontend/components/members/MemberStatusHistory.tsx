'use client';

import type { MemberStatusHistoryEntry } from '@/lib/memberStatus';
import { formatStatusWhen } from '@/lib/memberStatus';

type Props = {
  history?: MemberStatusHistoryEntry[] | null;
  inactiveReasonLabel?: string | null;
  inactiveReasonNote?: string | null;
  inactiveAt?: string | null;
  isActive?: boolean;
  className?: string;
};

export function MemberStatusHistory({
  history,
  inactiveReasonLabel,
  inactiveReasonNote,
  inactiveAt,
  isActive,
  className = '',
}: Props) {
  const rows = Array.isArray(history) ? history : [];

  return (
    <div className={`rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900 ${className}`}>
      <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Membership status log</h3>
      <p className="mt-1 text-xs text-neutral-500">
        Active / inactive changes are kept for records. Members are not deleted.
      </p>

      {isActive === false ? (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <p className="font-medium">Currently inactive</p>
          <p className="mt-0.5 text-xs">
            Reason: {inactiveReasonLabel || '—'}
            {inactiveAt ? ` · since ${formatStatusWhen(inactiveAt)}` : ''}
          </p>
          {inactiveReasonNote ? <p className="mt-1 text-xs">{inactiveReasonNote}</p> : null}
        </div>
      ) : null}

      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500">No status changes logged yet.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((row, idx) => (
            <li
              key={row.id || `${row.action}-${row.at}-${idx}`}
              className="rounded-lg border border-neutral-100 bg-neutral-50 px-3 py-2 text-sm dark:border-neutral-800 dark:bg-neutral-800/50"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={
                    row.action === 'INACTIVE'
                      ? 'rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900'
                      : 'rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-900'
                  }
                >
                  {row.action === 'INACTIVE' ? 'Inactive' : 'Active'}
                </span>
                <span className="text-xs text-neutral-500">{formatStatusWhen(row.at)}</span>
              </div>
              <p className="mt-1 text-neutral-800 dark:text-neutral-200">
                {row.reasonLabel || row.reason || '—'}
                {row.note ? ` — ${row.note}` : ''}
              </p>
              {row.by?.fullName || row.by?.email ? (
                <p className="mt-0.5 text-xs text-neutral-500">
                  By {row.by.fullName || row.by.email}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
