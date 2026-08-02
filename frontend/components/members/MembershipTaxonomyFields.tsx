'use client';

import {
  MEMBERSHIP_STATUS_OPTIONS,
  type MembershipStatus,
} from '@/lib/membershipTaxonomy';

type Props = {
  membershipStatus: MembershipStatus;
  onMembershipStatusChange: (v: MembershipStatus) => void;
  disabled?: boolean;
  /** Compact layout for filter bars */
  compact?: boolean;
};

export function MembershipTaxonomyFields({
  membershipStatus,
  onMembershipStatusChange,
  disabled,
  compact,
}: Props) {
  const labelCls = compact
    ? 'mb-1 block text-xs font-medium text-neutral-600'
    : 'mb-1 block text-sm font-medium text-neutral-700';
  const selectCls = compact
    ? 'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm'
    : 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm';

  return (
    <div>
      <label className={labelCls}>Membership status</label>
      <select
        value={membershipStatus}
        onChange={(e) => onMembershipStatusChange(e.target.value as MembershipStatus)}
        disabled={disabled}
        className={selectCls}
      >
        {MEMBERSHIP_STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {!compact ? (
        <p className="mt-1 text-xs text-neutral-500">
          Journey / lifecycle (e.g. Under Instruction, Active, Transferred Out). Separate from account login
          Active/Inactive.
        </p>
      ) : null}
    </div>
  );
}
