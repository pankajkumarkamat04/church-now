'use client';

import {
  MEMBERSHIP_STATUS_OPTIONS,
  MEMBERSHIP_TYPE_OPTIONS,
  type MembershipStatus,
  type MembershipType,
} from '@/lib/membershipTaxonomy';

type Props = {
  membershipType: MembershipType;
  membershipStatus: MembershipStatus;
  onMembershipTypeChange: (v: MembershipType) => void;
  onMembershipStatusChange: (v: MembershipStatus) => void;
  disabled?: boolean;
  /** Compact layout for filter bars */
  compact?: boolean;
};

export function MembershipTaxonomyFields({
  membershipType,
  membershipStatus,
  onMembershipTypeChange,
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
    <div className={compact ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-4 sm:grid-cols-2'}>
      <div>
        <label className={labelCls}>Membership type</label>
        <select
          value={membershipType}
          onChange={(e) => onMembershipTypeChange(e.target.value as MembershipType)}
          disabled={disabled}
          className={selectCls}
        >
          {MEMBERSHIP_TYPE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        {!compact ? (
          <p className="mt-1 text-xs text-neutral-500">Who they are (e.g. Visitor, Youth, Full Member).</p>
        ) : null}
      </div>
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
    </div>
  );
}
