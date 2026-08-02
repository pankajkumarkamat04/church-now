/**
 * When a member becomes Deceased or Transferred Out, remove them from
 * congregation offices, councils, and role displays so they no longer
 * count in membership roles / numbers.
 */

const Church = require('../models/Church');
const PastorTerm = require('../models/PastorTerm');
const {
  normalizeLocalLeadership,
  normalizeCouncils,
  collectLeadershipUserIdsForAdminSync,
  SINGLE_ROLE_KEYS,
} = require('./churchLeadershipValidation');
const { syncChurchLeadershipAdmins, revokeLeaderAdminAtChurch } = require('./churchLeadershipAdminSync');

const LEFT_CONGREGATION_STATUSES = ['DECEASED', 'TRANSFERRED_OUT'];
/** Inactive reasons that mean the person left the congregation roster. */
const LEFT_CONGREGATION_INACTIVE_REASONS = ['DECEASED', 'TRANSFERRED', 'CHANGED_CHURCH', 'RELOCATED'];
/** Keep in sync with memberRoleSync.ACTIVE_PASTOR_TERM_STATUSES (avoid circular require). */
const ACTIVE_PASTOR_TERM_STATUSES = ['ASSIGNED', 'RENEWED', 'TRANSFER_REQUIRED'];

function isLeftCongregationStatus(status) {
  return LEFT_CONGREGATION_STATUSES.includes(String(status || '').toUpperCase());
}

function isLeftCongregationInactiveReason(reason) {
  return LEFT_CONGREGATION_INACTIVE_REASONS.includes(String(reason || '').toUpperCase());
}

/** True when membershipStatus or inactiveReason means deceased / transferred out. */
function hasLeftCongregation(userLike) {
  if (!userLike) return false;
  if (isLeftCongregationStatus(userLike.membershipStatus)) return true;
  if (userLike.isActive === false && isLeftCongregationInactiveReason(userLike.inactiveReason)) {
    return true;
  }
  return false;
}

/** Mongo filter: still counted on the active membership roster. */
function currentMembershipFilter() {
  return {
    $and: [
      { membershipStatus: { $nin: LEFT_CONGREGATION_STATUSES } },
      {
        $nor: [
          {
            isActive: false,
            inactiveReason: { $in: LEFT_CONGREGATION_INACTIVE_REASONS },
          },
        ],
      },
    ],
  };
}

function committeeIdsFromLeadership(leadership) {
  return [...new Set((leadership.committeeMembers || []).map(String).filter(Boolean))];
}

/**
 * Strip a user id from a church's localLeadership + councils document (in memory).
 * @returns {{ changed: boolean, previousAdminIds: string[], nextAdminIds: string[], previousCommitteeIds: string[], nextCommitteeIds: string[] }}
 */
function stripUserFromChurchLeadershipDoc(churchDoc, userId) {
  const uid = String(userId);
  const previousLeadership = normalizeLocalLeadership(churchDoc.localLeadership);
  const previousCouncils = normalizeCouncils(churchDoc.councils);
  const previousAdminIds = collectLeadershipUserIdsForAdminSync(previousLeadership, previousCouncils);
  const previousCommitteeIds = committeeIdsFromLeadership(previousLeadership);

  let changed = false;
  const leadership = { ...previousLeadership };
  for (const key of SINGLE_ROLE_KEYS) {
    if (leadership[key] && String(leadership[key]) === uid) {
      leadership[key] = null;
      changed = true;
    }
  }
  const nextCommittee = (leadership.committeeMembers || []).filter((id) => String(id) !== uid);
  if (nextCommittee.length !== (leadership.committeeMembers || []).length) {
    leadership.committeeMembers = nextCommittee;
    changed = true;
  }

  const councils = previousCouncils.map((council) => ({
    ...council,
    roles: (council.roles || []).map((role) => {
      if (role.member && String(role.member) === uid) {
        changed = true;
        return { ...role, member: null };
      }
      return role;
    }),
  }));

  if (changed) {
    churchDoc.localLeadership = leadership;
    churchDoc.councils = councils;
  }

  const nextAdminIds = collectLeadershipUserIdsForAdminSync(leadership, councils);
  const nextCommitteeIds = committeeIdsFromLeadership(leadership);
  return {
    changed,
    previousAdminIds,
    nextAdminIds,
    previousCommitteeIds,
    nextCommitteeIds,
  };
}

/**
 * Remove member from church leadership, global council membership, and role display.
 * Safe to call repeatedly. Mutates `user` (councilIds / memberRoleDisplay) but does not save.
 *
 * @param {import('mongoose').Document} user
 * @param {{ endPastorTerms?: boolean }} [opts]
 */
async function releaseMemberFromCongregationRoles(user, opts = {}) {
  if (!user || !user._id) return { churchesTouched: 0 };
  const uid = String(user._id);
  const endPastorTerms = opts.endPastorTerms !== false;

  user.councilIds = [];
  user.memberRoleDisplay = user.memberCategory || 'MEMBER';
  if (Array.isArray(user.memberRolesFromChurch)) {
    user.memberRolesFromChurch = [];
  }

  const churchQuery = {
    $or: [
      { 'localLeadership.spiritualPastor': user._id },
      { 'localLeadership.churchPresident': user._id },
      { 'localLeadership.vicePresident': user._id },
      { 'localLeadership.moderator': user._id },
      { 'localLeadership.viceModerator': user._id },
      { 'localLeadership.superintendent': user._id },
      { 'localLeadership.viceSuperintendent': user._id },
      { 'localLeadership.conferenceMinister1': user._id },
      { 'localLeadership.conferenceMinister2': user._id },
      { 'localLeadership.minister': user._id },
      { 'localLeadership.deacon': user._id },
      { 'localLeadership.viceDeacon': user._id },
      { 'localLeadership.secretary': user._id },
      { 'localLeadership.viceSecretary': user._id },
      { 'localLeadership.treasurer': user._id },
      { 'localLeadership.viceTreasurer': user._id },
      { 'localLeadership.committeeMembers': user._id },
      { 'councils.roles.member': user._id },
    ],
  };
  if (user.church) {
    churchQuery.$or.push({ _id: user.church });
  }

  const churches = await Church.find(churchQuery).select('localLeadership councils');
  let churchesTouched = 0;

  for (const church of churches) {
    const strip = stripUserFromChurchLeadershipDoc(church, uid);
    if (strip.changed) {
      // eslint-disable-next-line no-await-in-loop
      await church.save();
      // eslint-disable-next-line no-await-in-loop
      await syncChurchLeadershipAdmins(
        church._id,
        strip.previousAdminIds,
        strip.nextAdminIds,
        strip.previousCommitteeIds,
        strip.nextCommitteeIds
      );
      churchesTouched += 1;
    }
  }

  // If they held leadership-admin only for stripped churches, ensure revoke when home church had no leadership change.
  if (user.church) {
    await revokeLeaderAdminAtChurch(uid, user.church);
  }

  if (endPastorTerms) {
    await PastorTerm.updateMany(
      {
        pastor: user._id,
        status: { $in: ACTIVE_PASTOR_TERM_STATUSES },
      },
      {
        $set: {
          status: 'TRANSFERRED',
          termEnd: new Date(),
        },
      }
    );
  }

  return { churchesTouched };
}

/**
 * If membership status means left congregation, release roles.
 * @param {import('mongoose').Document} user
 */
async function releaseIfLeftCongregation(user) {
  if (!hasLeftCongregation(user)) {
    return { released: false, churchesTouched: 0 };
  }
  // Backfill taxonomy status when only inactiveReason was set historically.
  if (!isLeftCongregationStatus(user.membershipStatus) && user.isActive === false) {
    const reason = String(user.inactiveReason || '').toUpperCase();
    if (reason === 'DECEASED') user.membershipStatus = 'DECEASED';
    else if (['TRANSFERRED', 'CHANGED_CHURCH', 'RELOCATED'].includes(reason)) {
      user.membershipStatus = 'TRANSFERRED_OUT';
    }
  }
  const result = await releaseMemberFromCongregationRoles(user);
  return { released: true, ...result };
}

module.exports = {
  LEFT_CONGREGATION_STATUSES,
  LEFT_CONGREGATION_INACTIVE_REASONS,
  isLeftCongregationStatus,
  isLeftCongregationInactiveReason,
  hasLeftCongregation,
  currentMembershipFilter,
  releaseMemberFromCongregationRoles,
  releaseIfLeftCongregation,
  stripUserFromChurchLeadershipDoc,
};
