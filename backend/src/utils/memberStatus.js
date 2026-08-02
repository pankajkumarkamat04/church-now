/**
 * Member active/inactive status reasons and shared apply helper.
 * Records are never hard-deleted for congregation members — status + history only.
 */

const INACTIVE_REASONS = [
  'MARRIAGE',
  'CHANGED_CHURCH',
  'DECEASED',
  'TRANSFERRED',
  'RELOCATED',
  'PERSONAL_REQUEST',
  'DISCIPLINARY',
  'OTHER',
];

const ACTIVE_REASONS = [
  'REJOINED',
  'RETURNED',
  'ERROR_CORRECTION',
  'OTHER',
];

const INACTIVE_REASON_LABELS = {
  MARRIAGE: 'Marriage',
  CHANGED_CHURCH: 'Changed church',
  DECEASED: 'Deceased',
  TRANSFERRED: 'Transferred',
  RELOCATED: 'Relocated',
  PERSONAL_REQUEST: 'Personal request',
  DISCIPLINARY: 'Disciplinary',
  OTHER: 'Other',
};

const ACTIVE_REASON_LABELS = {
  REJOINED: 'Rejoined congregation',
  RETURNED: 'Returned / restored',
  ERROR_CORRECTION: 'Marked inactive by mistake',
  OTHER: 'Other',
};

/** Map account inactive reasons → membershipStatus taxonomy. */
function membershipStatusFromInactiveReason(reason) {
  const code = String(reason || '').toUpperCase();
  if (code === 'DECEASED') return 'DECEASED';
  if (code === 'TRANSFERRED' || code === 'CHANGED_CHURCH' || code === 'RELOCATED') {
    return 'TRANSFERRED_OUT';
  }
  return 'INACTIVE';
}

/** Map account activate reasons → membershipStatus taxonomy. */
function membershipStatusFromActiveReason(reason) {
  const code = String(reason || '').toUpperCase();
  if (code === 'REJOINED' || code === 'RETURNED') return 'TRANSFERRED_IN';
  return 'ACTIVE';
}

/** Map membershipStatus → preferred inactiveReason when deactivating the account. */
function inactiveReasonFromMembershipStatus(status) {
  const code = String(status || '').toUpperCase();
  if (code === 'DECEASED') return 'DECEASED';
  if (code === 'TRANSFERRED_OUT') return 'TRANSFERRED';
  if (code === 'INACTIVE') return 'OTHER';
  return null;
}

function normalizeReason(reason, allowed) {
  const code = String(reason || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_');
  if (!allowed.includes(code)) return null;
  return code;
}

function reasonLabel(action, reason) {
  const code = String(reason || '').toUpperCase();
  if (action === 'INACTIVE') return INACTIVE_REASON_LABELS[code] || code || '—';
  return ACTIVE_REASON_LABELS[code] || code || '—';
}

/**
 * Apply active/inactive change and append an audit log entry on the user document.
 * @param {import('mongoose').Document} user
 * @param {{ isActive: boolean, reason: string, note?: string, byUserId?: string|null }} opts
 */
function applyMemberStatusChange(user, opts) {
  const nextActive = Boolean(opts.isActive);
  const allowed = nextActive ? ACTIVE_REASONS : INACTIVE_REASONS;
  const reason = normalizeReason(opts.reason, allowed);
  if (!reason) {
    const err = new Error(
      nextActive
        ? 'Select a valid reason for activating this member'
        : 'Select a valid reason for marking this member inactive'
    );
    err.status = 400;
    throw err;
  }

  if (nextActive === false && user._id && opts.byUserId && String(user._id) === String(opts.byUserId)) {
    const err = new Error('You cannot deactivate your own account');
    err.status = 400;
    throw err;
  }

  const note = String(opts.note || '').trim().slice(0, 500);
  if (reason === 'OTHER' && !note) {
    const err = new Error('Please add a short note when reason is Other');
    err.status = 400;
    throw err;
  }

  const already = user.isActive !== false;
  if (already === nextActive) {
    const err = new Error(nextActive ? 'Member is already active' : 'Member is already inactive');
    err.status = 400;
    throw err;
  }

  const now = new Date();
  user.isActive = nextActive;
  if (!nextActive) {
    user.inactiveReason = reason;
    user.inactiveReasonNote = note;
    user.inactiveAt = now;
    user.inactiveBy = opts.byUserId || null;
    user.membershipStatus = membershipStatusFromInactiveReason(reason);
  } else {
    user.inactiveReason = null;
    user.inactiveReasonNote = '';
    user.inactiveAt = null;
    user.inactiveBy = null;
    user.membershipStatus = membershipStatusFromActiveReason(reason);
  }

  if (!Array.isArray(user.statusHistory)) user.statusHistory = [];
  user.statusHistory.push({
    action: nextActive ? 'ACTIVE' : 'INACTIVE',
    reason,
    note,
    at: now,
    by: opts.byUserId || null,
  });

  return {
    id: user._id,
    isActive: user.isActive,
    membershipStatus: user.membershipStatus,
    inactiveReason: user.inactiveReason,
    inactiveReasonNote: user.inactiveReasonNote,
    inactiveAt: user.inactiveAt,
  };
}

function serializeStatusHistory(rows = []) {
  if (!Array.isArray(rows)) return [];
  return rows
    .slice()
    .sort((a, b) => {
      const ta = a.at ? new Date(a.at).getTime() : 0;
      const tb = b.at ? new Date(b.at).getTime() : 0;
      return tb - ta;
    })
    .map((row) => {
      const action = row.action === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE';
      const by =
        row.by && typeof row.by === 'object'
          ? {
              id: String(row.by._id || row.by.id || ''),
              fullName: row.by.fullName || '',
              email: row.by.email || '',
            }
          : row.by
            ? { id: String(row.by) }
            : null;
      return {
        id: row._id != null ? String(row._id) : undefined,
        action,
        reason: row.reason || '',
        reasonLabel: reasonLabel(action, row.reason),
        note: row.note || '',
        at: row.at || null,
        by,
      };
    });
}

module.exports = {
  INACTIVE_REASONS,
  ACTIVE_REASONS,
  INACTIVE_REASON_LABELS,
  ACTIVE_REASON_LABELS,
  normalizeReason,
  reasonLabel,
  applyMemberStatusChange,
  serializeStatusHistory,
  membershipStatusFromInactiveReason,
  membershipStatusFromActiveReason,
  inactiveReasonFromMembershipStatus,
};
