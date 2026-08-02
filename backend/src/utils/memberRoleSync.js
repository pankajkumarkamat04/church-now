const User = require('../models/User');
const PastorTerm = require('../models/PastorTerm');
const Church = require('../models/Church');
const { collectCongregationRoleLabelsForUser } = require('./churchMemberRoles');
const { syncChurchLeadershipAdmins } = require('./churchLeadershipAdminSync');
const {
  normalizeLocalLeadership,
  normalizeCouncils,
  collectLeadershipUserIdsForAdminSync,
} = require('./churchLeadershipValidation');

const ACTIVE_PASTOR_TERM_STATUSES = ['ASSIGNED', 'RENEWED', 'TRANSFER_REQUIRED'];
const SPIRITUAL_LABEL = 'Spiritual leader/Pastor';
const LEFT_CONGREGATION_STATUSES = ['DECEASED', 'TRANSFERRED_OUT'];
const LEFT_CONGREGATION_INACTIVE_REASONS = ['DECEASED', 'TRANSFERRED', 'CHANGED_CHURCH', 'RELOCATED'];

async function syncChurchMemberRoleDisplays(churchDocOrLean) {
  if (!churchDocOrLean || !churchDocOrLean._id) return;
  const churchId = String(churchDocOrLean._id);

  // Lazy require avoids circular dependency with releaseCongregationMembership.
  const { stripUserFromChurchLeadershipDoc, hasLeftCongregation } = require('./releaseCongregationMembership');

  const members = await User.find({
    role: { $in: ['MEMBER', 'ADMIN'] },
    $or: [{ church: churchId }, { adminChurches: churchId }],
  }).select('_id memberCategory membershipStatus memberId role councilIds isActive inactiveReason');
  if (!members.length) return;

  const leftIds = members.filter((m) => hasLeftCongregation(m)).map((m) => String(m._id));

  let workingChurch = churchDocOrLean;
  if (leftIds.length > 0) {
    const churchDoc = await Church.findById(churchId).select('localLeadership councils');
    if (churchDoc) {
      const prevLeadership = normalizeLocalLeadership(churchDoc.localLeadership);
      const prevCouncils = normalizeCouncils(churchDoc.councils);
      const previousAdminIds = collectLeadershipUserIdsForAdminSync(prevLeadership, prevCouncils);
      const previousCommitteeIds = [...new Set((prevLeadership.committeeMembers || []).map(String))];

      let anyChanged = false;
      for (const uid of leftIds) {
        const strip = stripUserFromChurchLeadershipDoc(churchDoc, uid);
        if (strip.changed) anyChanged = true;
      }

      if (anyChanged) {
        await churchDoc.save();
        const nextLeadership = normalizeLocalLeadership(churchDoc.localLeadership);
        const nextCouncils = normalizeCouncils(churchDoc.councils);
        const nextAdminIds = collectLeadershipUserIdsForAdminSync(nextLeadership, nextCouncils);
        const nextCommitteeIds = [...new Set((nextLeadership.committeeMembers || []).map(String))];
        await syncChurchLeadershipAdmins(
          churchDoc._id,
          previousAdminIds,
          nextAdminIds,
          previousCommitteeIds,
          nextCommitteeIds
        );
        workingChurch = churchDoc.toObject ? churchDoc.toObject() : churchDoc;
      }
    }
  }

  const pastorTerms = await PastorTerm.find({
    church: churchId,
    status: { $in: ACTIVE_PASTOR_TERM_STATUSES },
  })
    .select('pastor')
    .lean();
  const pastorIdSet = new Set(pastorTerms.map((t) => String(t.pastor)));
  const leftSet = new Set(leftIds);

  for (const member of members) {
    if (member.role === 'ADMIN' && !String(member.memberId || '').trim()) continue;

    if (leftSet.has(String(member._id))) {
      member.memberRoleDisplay = member.memberCategory || 'MEMBER';
      member.councilIds = [];
      // eslint-disable-next-line no-await-in-loop
      await member.save();
      continue;
    }

    const labels = collectCongregationRoleLabelsForUser(workingChurch, member._id);
    if (pastorIdSet.has(String(member._id)) && !labels.some((x) => String(x).toLowerCase().includes('spiritual'))) {
      labels.unshift(SPIRITUAL_LABEL);
    }
    const display = labels.length > 0 ? labels.join(', ') : (member.memberCategory || 'MEMBER');
    member.memberRoleDisplay = display;
    // eslint-disable-next-line no-await-in-loop
    await member.save();
  }
}

module.exports = {
  syncChurchMemberRoleDisplays,
  ACTIVE_PASTOR_TERM_STATUSES,
  SPIRITUAL_LABEL,
};
