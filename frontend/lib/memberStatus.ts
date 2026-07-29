export const INACTIVE_REASON_OPTIONS = [
  { value: 'MARRIAGE', label: 'Marriage' },
  { value: 'CHANGED_CHURCH', label: 'Changed church' },
  { value: 'DECEASED', label: 'Deceased' },
  { value: 'TRANSFERRED', label: 'Transferred' },
  { value: 'RELOCATED', label: 'Relocated' },
  { value: 'PERSONAL_REQUEST', label: 'Personal request' },
  { value: 'DISCIPLINARY', label: 'Disciplinary' },
  { value: 'OTHER', label: 'Other' },
] as const;

export const ACTIVE_REASON_OPTIONS = [
  { value: 'REJOINED', label: 'Rejoined congregation' },
  { value: 'RETURNED', label: 'Returned / restored' },
  { value: 'ERROR_CORRECTION', label: 'Marked inactive by mistake' },
  { value: 'OTHER', label: 'Other' },
] as const;

export type InactiveReason = (typeof INACTIVE_REASON_OPTIONS)[number]['value'];
export type ActiveReason = (typeof ACTIVE_REASON_OPTIONS)[number]['value'];

export type MemberStatusHistoryEntry = {
  id?: string;
  action: 'ACTIVE' | 'INACTIVE';
  reason: string;
  reasonLabel?: string;
  note?: string;
  at?: string | null;
  by?: { id?: string; fullName?: string; email?: string } | null;
};

export function formatStatusWhen(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
