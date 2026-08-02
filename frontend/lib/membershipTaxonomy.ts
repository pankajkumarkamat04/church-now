/** Congregation membership type (structure) — separate from office memberCategory. */
export const MEMBERSHIP_TYPES = ['VISITOR', 'YOUTH_MEMBER', 'FULL_MEMBER'] as const;
export type MembershipType = (typeof MEMBERSHIP_TYPES)[number];

export const MEMBERSHIP_TYPE_OPTIONS: { value: MembershipType; label: string }[] = [
  { value: 'VISITOR', label: 'Visitor' },
  { value: 'YOUTH_MEMBER', label: 'Youth Member' },
  { value: 'FULL_MEMBER', label: 'Full Member' },
];

/** Membership journey / lifecycle status. */
export const MEMBERSHIP_STATUSES = [
  'VISITOR',
  'APPLICANT',
  'UNDER_INSTRUCTION',
  'BAPTISED',
  'CONFIRMED',
  'FULL_MEMBER',
  'ACTIVE',
  'INACTIVE',
  'TRANSFERRED_IN',
  'TRANSFERRED_OUT',
  'DECEASED',
] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const MEMBERSHIP_STATUS_OPTIONS: { value: MembershipStatus; label: string }[] = [
  { value: 'VISITOR', label: 'Visitor' },
  { value: 'APPLICANT', label: 'Applicant' },
  { value: 'UNDER_INSTRUCTION', label: 'Under Instruction' },
  { value: 'BAPTISED', label: 'Baptised' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'FULL_MEMBER', label: 'Full Member' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'INACTIVE', label: 'Inactive' },
  { value: 'TRANSFERRED_IN', label: 'Transferred In' },
  { value: 'TRANSFERRED_OUT', label: 'Transferred Out' },
  { value: 'DECEASED', label: 'Deceased' },
];

export function labelMembershipType(code?: string | null): string {
  const hit = MEMBERSHIP_TYPE_OPTIONS.find((o) => o.value === String(code || '').toUpperCase());
  return hit?.label || code || '—';
}

export function labelMembershipStatus(code?: string | null): string {
  const hit = MEMBERSHIP_STATUS_OPTIONS.find((o) => o.value === String(code || '').toUpperCase());
  return hit?.label || code || '—';
}

export function normalizeMembershipType(code?: string | null): MembershipType {
  const v = String(code || '').toUpperCase() as MembershipType;
  return MEMBERSHIP_TYPES.includes(v) ? v : 'FULL_MEMBER';
}

export function normalizeMembershipStatus(code?: string | null): MembershipStatus {
  const v = String(code || '').toUpperCase() as MembershipStatus;
  return MEMBERSHIP_STATUSES.includes(v) ? v : 'ACTIVE';
}
