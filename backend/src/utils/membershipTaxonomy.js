/**
 * Congregation membership lifecycle status
 * (separate from office memberCategory / account isActive).
 */

const MEMBERSHIP_STATUSES = [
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
];

const MEMBERSHIP_STATUS_LABELS = {
  VISITOR: 'Visitor',
  APPLICANT: 'Applicant',
  UNDER_INSTRUCTION: 'Under Instruction',
  BAPTISED: 'Baptised',
  CONFIRMED: 'Confirmed',
  FULL_MEMBER: 'Full Member',
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  TRANSFERRED_IN: 'Transferred In',
  TRANSFERRED_OUT: 'Transferred Out',
  DECEASED: 'Deceased',
};

/** Statuses that mean the person is no longer an active congregation account. */
const MEMBERSHIP_STATUSES_INACTIVE_ACCOUNT = ['INACTIVE', 'TRANSFERRED_OUT', 'DECEASED'];

/** Statuses that clearly mean the person should be an active account. */
const MEMBERSHIP_STATUSES_ACTIVE_ACCOUNT = ['ACTIVE', 'TRANSFERRED_IN', 'FULL_MEMBER', 'CONFIRMED', 'BAPTISED'];

function normalizeMembershipCode(value) {
  return String(value || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
}

function normalizeMembershipStatus(value, { fallback = 'ACTIVE' } = {}) {
  const code = normalizeMembershipCode(value);
  if (MEMBERSHIP_STATUSES.includes(code)) return code;
  return fallback;
}

function membershipStatusLabel(code) {
  const c = normalizeMembershipCode(code);
  return MEMBERSHIP_STATUS_LABELS[c] || c || '—';
}

/**
 * Optional account isActive implication from membership status.
 * Returns true/false when status clearly maps; null when no change should be forced.
 */
function accountActiveFromMembershipStatus(status) {
  const code = normalizeMembershipCode(status);
  if (MEMBERSHIP_STATUSES_INACTIVE_ACCOUNT.includes(code)) return false;
  if (MEMBERSHIP_STATUSES_ACTIVE_ACCOUNT.includes(code)) return true;
  return null;
}

module.exports = {
  MEMBERSHIP_STATUSES,
  MEMBERSHIP_STATUS_LABELS,
  MEMBERSHIP_STATUSES_INACTIVE_ACCOUNT,
  MEMBERSHIP_STATUSES_ACTIVE_ACCOUNT,
  normalizeMembershipStatus,
  membershipStatusLabel,
  accountActiveFromMembershipStatus,
};
