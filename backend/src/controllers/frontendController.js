const User = require('../models/User');
const Church = require('../models/Church');
const GlobalCouncil = require('../models/GlobalCouncil');
const Conference = require('../models/Conference');
const PastorTerm = require('../models/PastorTerm');
const { MEMBER_CATEGORIES } = require('../models/User');
const {
  toProfileResponse,
  normalizeMemberBadgeType,
  applyMemberProfilePatch,
  attachCouncilNamesToProfile,
  attachCouncilNamesToProfiles,
} = require('../utils/memberProfile');
const { resolveMemberIdForChurch, isMemberIdDuplicateKeyError, MEMBER_LIST_SORT } = require('../utils/memberId');
const {
  validateChurchLeadershipPayload,
  populateLeadershipPaths,
  normalizeLocalLeadership,
  normalizeCouncils,
  collectLeadershipUserIdsForAdminSync,
} = require('../utils/churchLeadershipValidation');
const { syncChurchLeadershipAdmins } = require('../utils/churchLeadershipAdminSync');
const { syncChurchMemberRoleDisplays } = require('../utils/memberRoleSync');
const { normalizeAndValidateGlobalCouncilIds } = require('../utils/globalCouncilIds');
const { getPaginationParams, paginatedResponse } = require('../utils/paginate');
const { generateTemporaryPassword } = require('../utils/passwordPolicy');
const { issuePasswordResetLink } = require('../utils/passwordReset');
const {
  applyMemberStatusChange,
  serializeStatusHistory,
  reasonLabel,
  INACTIVE_REASONS,
} = require('../utils/memberStatus');
const {
  currentMembershipFilter,
  releaseIfLeftCongregation,
  hasLeftCongregation,
} = require('../utils/releaseCongregationMembership');

const CHURCH_POPULATE =
  'name churchType conference mainChurch address city stateOrProvince postalCode country phone email latitude longitude isActive localLeadership councils';
const ACTIVE_PASTOR_TERM_STATUSES = ['ASSIGNED', 'RENEWED', 'TRANSFER_REQUIRED'];

function mergeSpiritualLeaderLabel(profile, hasActivePastorTerm) {
  if (!hasActivePastorTerm) return profile;
  const spiritualLabel = 'Spiritual leader/Pastor';
  const existing = Array.isArray(profile.memberRolesFromChurch) ? profile.memberRolesFromChurch : [];
  const alreadyHasSpiritual = existing.some((r) => String(r || '').toLowerCase().includes('spiritual'));
  const mergedRoles = alreadyHasSpiritual ? existing : [spiritualLabel, ...existing];
  return {
    ...profile,
    memberRolesFromChurch: mergedRoles,
    memberRoleDisplay: mergedRoles.length > 0 ? mergedRoles.join(', ') : spiritualLabel,
  };
}

function churchId(req) {
  return req.user?.church;
}

async function getMyChurch(req, res) {
  try {
    const id = churchId(req);
    if (!id) {
      return res.status(400).json({ message: 'No church assigned' });
    }
    const church = await Church.findById(id)
      .populate('conference', 'name conferenceId')
      .populate('mainChurch', 'name')
      .populate(populateLeadershipPaths);
    if (!church) {
      return res.status(404).json({ message: 'Church not found' });
    }
    return res.json(church);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load church' });
  }
}

async function updateMyChurch(req, res) {
  try {
    const id = churchId(req);
    if (!id) {
      return res.status(400).json({ message: 'No church assigned' });
    }
    const allowed = [
      'name',
      'address',
      'city',
      'stateOrProvince',
      'postalCode',
      'country',
      'phone',
      'email',
      'latitude',
      'longitude',
    ];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }
    const church = await Church.findById(id);
    if (!church) {
      return res.status(404).json({ message: 'Church not found' });
    }
    Object.assign(church, updates);

    let previousAdminLeaderIds = [];
    let previousCommitteeIds = [];
    const touchingLeadership =
      req.body.localLeadership !== undefined || req.body.councils !== undefined;

    if (touchingLeadership) {
      try {
        const prevL = normalizeLocalLeadership(
          church.localLeadership?.toObject?.() || church.localLeadership || {}
        );
        const prevC = normalizeCouncils(church.councils?.toObject?.() || church.councils || []);
        previousAdminLeaderIds = collectLeadershipUserIdsForAdminSync(prevL, prevC);
        previousCommitteeIds = prevL.committeeMembers || [];

        const existingSpiritualPastor =
          church.localLeadership?.spiritualPastor?._id ||
          church.localLeadership?.spiritualPastor ||
          null;
        const existingSpiritualId = existingSpiritualPastor
          ? String(existingSpiritualPastor)
          : null;

        let leadershipSrc =
          req.body.localLeadership !== undefined
            ? { ...req.body.localLeadership }
            : church.localLeadership?.toObject?.() || church.localLeadership || {};

        if (church.churchType === 'MAIN' && req.body.localLeadership !== undefined) {
          if (Object.prototype.hasOwnProperty.call(req.body.localLeadership, 'spiritualPastor')) {
            const incoming = req.body.localLeadership.spiritualPastor
              ? String(
                  typeof req.body.localLeadership.spiritualPastor === 'object' &&
                    req.body.localLeadership.spiritualPastor._id
                    ? req.body.localLeadership.spiritualPastor._id
                    : req.body.localLeadership.spiritualPastor
                )
              : null;
            if (incoming !== existingSpiritualId) {
              return res.status(400).json({
                message:
                  'Main church spiritual leader must be selected and assigned from Pastor Management (Main Church Pastor tab).',
              });
            }
          }
        }
        leadershipSrc = { ...leadershipSrc, spiritualPastor: existingSpiritualId };

        const councilsSrc =
          req.body.councils !== undefined
            ? req.body.councils
            : church.councils?.toObject?.() || church.councils || [];
        const { leadership, councils } = await validateChurchLeadershipPayload(
          church._id,
          leadershipSrc,
          councilsSrc,
          { churchType: church.churchType }
        );
        leadership.spiritualPastor = existingSpiritualId;
        church.localLeadership = leadership;
        church.councils = councils;
      } catch (e) {
        return res.status(e.statusCode || 400).json({ message: e.message || 'Invalid leadership data' });
      }
    }

    await church.save();

    if (touchingLeadership) {
      const nextL = normalizeLocalLeadership(
        church.localLeadership?.toObject?.() || church.localLeadership || {}
      );
      const nextC = normalizeCouncils(church.councils?.toObject?.() || church.councils || []);
      const nextAdminLeaderIds = collectLeadershipUserIdsForAdminSync(nextL, nextC);
      const nextCommitteeIds = nextL.committeeMembers || [];
      await syncChurchLeadershipAdmins(
        church._id,
        previousAdminLeaderIds,
        nextAdminLeaderIds,
        previousCommitteeIds,
        nextCommitteeIds
      );
    }

    await syncChurchMemberRoleDisplays(church.toObject ? church.toObject() : church);
    const fresh = await Church.findById(id)
      .populate('conference', 'name conferenceId')
      .populate('mainChurch', 'name')
      .populate(populateLeadershipPaths);
    return res.json(fresh || church);
  } catch (err) {
    console.error(err);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: err.message });
    }
    return res.status(500).json({ message: 'Failed to update church' });
  }
}

async function listMembers(req, res) {
  try {
    const currentChurchId = churchId(req);
    const councilId = req.query.councilId;
    const isActiveQuery = req.query.isActive;
    const inactiveReasonRaw = String(req.query.inactiveReason || '')
      .trim()
      .toUpperCase();
    const badgeFilter = String(req.query.memberBadgeType || '')
      .trim()
      .toUpperCase();
    const includePastor = String(req.query.includePastor || '')
      .trim()
      .toLowerCase() === 'true';

    const activePastorTerms = await PastorTerm.find({
      church: currentChurchId,
      status: { $in: ACTIVE_PASTOR_TERM_STATUSES },
    })
      .select('pastor')
      .lean();

    const scope = {
      $or: [
        { church: currentChurchId, role: 'MEMBER' },
        { role: 'ADMIN', $or: [{ church: currentChurchId }, { adminChurches: currentChurchId }] },
      ],
    };
    const parts = [scope];
    if (councilId) {
      parts.push({ councilIds: councilId });
    }
    if (inactiveReasonRaw && INACTIVE_REASONS.includes(inactiveReasonRaw)) {
      parts.push({ isActive: false, inactiveReason: inactiveReasonRaw });
    } else if (isActiveQuery === 'true') {
      parts.push({ isActive: true });
    } else if (isActiveQuery === 'false') {
      parts.push({ isActive: false });
    }
    const membershipStatusQ = String(req.query.membershipStatus || '')
      .trim()
      .toUpperCase();
    if (
      membershipStatusQ &&
      [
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
      ].includes(membershipStatusQ)
    ) {
      parts.push({ membershipStatus: membershipStatusQ });
    } else if (isActiveQuery !== 'false' && !inactiveReasonRaw) {
      // Default roster excludes deceased / transferred out.
      parts.push(currentMembershipFilter());
    }
    if (badgeFilter === 'BADGED') {
      parts.push({ memberBadgeType: 'BADGED' });
    } else if (badgeFilter === 'NON_BADGED') {
      parts.push({
        $or: [
          { memberBadgeType: 'NON_BADGED' },
          { memberBadgeType: { $exists: false } },
          { memberBadgeType: null },
        ],
      });
    }

    const pastorUserIds = activePastorTerms.map((t) => t.pastor).filter(Boolean);
    if (!includePastor && pastorUserIds.length > 0) {
      parts.push({ _id: { $nin: pastorUserIds } });
    }

    const filter = parts.length === 1 ? parts[0] : { $and: parts };
    const { page, limit, skip } = getPaginationParams(req.query);

    const [total, members] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .sort(MEMBER_LIST_SORT)
        .select('-password')
        .populate('church', CHURCH_POPULATE)
        .populate('conferences', 'conferenceId name description email phone isActive')
        .skip(skip)
        .limit(limit),
    ]);

    const pastorIds = new Set(activePastorTerms.map((t) => String(t.pastor)));
    const base = members.map((m) => toProfileResponse(m));
    const withCouncils = await attachCouncilNamesToProfiles(base);
    return res.json(
      paginatedResponse(
        withCouncils.map((p, i) => mergeSpiritualLeaderLabel(p, pastorIds.has(String(members[i]._id)))),
        total, page, limit
      )
    );
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to list members' });
  }
}

async function listGlobalCouncils(_req, res) {
  try {
    const rows = await GlobalCouncil.find({ isActive: true }).sort({ name: 1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load councils' });
  }
}

async function listAdminCouncilMembers(req, res) {
  try {
    const currentChurchId = churchId(req);
    const councilId = String(req.params.councilId || '').trim();
    if (!currentChurchId) {
      return res.status(400).json({ message: 'No church assigned' });
    }
    const council = await GlobalCouncil.findOne({ _id: councilId, isActive: true }).select('_id name').lean();
    if (!council) {
      return res.status(404).json({ message: 'Council not found' });
    }
    const members = await User.find({
      church: currentChurchId,
      role: { $in: ['MEMBER', 'ADMIN'] },
      councilIds: councilId,
      ...currentMembershipFilter(),
    })
      .sort(MEMBER_LIST_SORT)
      .select('-password')
      .populate('church', 'name');
    return res.json({
      council,
      members: await attachCouncilNamesToProfiles(members.map((m) => toProfileResponse(m))),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load council members' });
  }
}

async function createMember(req, res) {
  try {
    const {
      email,
      firstName,
      surname,
      idNumber,
      contactPhone,
      conferenceIds,
      memberCategory,
      councilIds,
      gender,
      dateOfBirth,
      address,
      membershipDate,
      membership_date,
      baptismDate,
      baptism_date,
      memberBadgeType,
    } = req.body;
    if (!email || !firstName || !surname || !idNumber || !contactPhone) {
      return res.status(400).json({
        message: 'Email, firstName, surname, idNumber, and contactPhone are required',
      });
    }
    // Admins must not set member passwords (C-05). Issue an activation link instead.
    const password = generateTemporaryPassword();
    if (!churchId(req)) {
      return res.status(400).json({ message: 'No church assigned' });
    }
    const adminChurch = await Church.findById(churchId(req)).select('conference');
    if (!adminChurch || !adminChurch.conference) {
      return res.status(400).json({ message: 'Church or conference not found' });
    }
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    const member = new User({
      email: email.toLowerCase(),
      password,
      firstName: String(firstName).trim(),
      surname: String(surname).trim(),
      fullName: `${String(firstName).trim()} ${String(surname).trim()}`.trim(),
      idNumber: String(idNumber).trim(),
      contactPhone: String(contactPhone).trim(),
      role: 'MEMBER',
      church: churchId(req),
      approvalStatus: 'APPROVED',
      registrationSource: 'SYSTEM',
    });
    const normalizedCategory = String(memberCategory || 'MEMBER').toUpperCase();
    if (!MEMBER_CATEGORIES.includes(normalizedCategory)) {
      return res.status(400).json({ message: `memberCategory must be one of: ${MEMBER_CATEGORIES.join(', ')}` });
    }
    const councilResult = await normalizeAndValidateGlobalCouncilIds(councilIds);
    if (councilResult.error) {
      return res.status(400).json({ message: councilResult.error });
    }
    const patchResult = applyMemberProfilePatch(member, {
      conferenceIds: [adminChurch.conference],
      councilIds: councilResult.ids,
      memberCategory: normalizedCategory,
      membershipStatus: req.body?.membershipStatus || 'ACTIVE',
      gender,
      dateOfBirth,
      address,
      membershipDate: membershipDate !== undefined ? membershipDate : membership_date,
      baptismDate: baptismDate !== undefined ? baptismDate : baptism_date,
    }, { allowAdminFields: true });
    if (patchResult.error) {
      return res.status(400).json({ message: patchResult.error });
    }
    member.memberBadgeType = normalizeMemberBadgeType(memberBadgeType);
    // Full membership date is optional — do not invent today's date for new members.
    try {
      member.memberId = await resolveMemberIdForChurch(churchId(req), null);
    } catch (e) {
      return res.status(e.statusCode || 400).json({ message: e.message || 'Invalid member ID' });
    }
    await member.save();
    const { resetLink: activationLink, expiresAt: activationExpiresAt } = await issuePasswordResetLink(member);
    const populated = await User.findById(member._id)
      .populate('church', CHURCH_POPULATE)
      .populate('conferences', 'conferenceId name description email phone isActive');
    const profile = await attachCouncilNamesToProfile(toProfileResponse(populated));
    return res.status(201).json({
      ...profile,
      activationLink,
      activationExpiresAt,
      message:
        'Member created. Share the one-time activation link so they can set their own password. Do not invent or share a password for them.',
    });
  } catch (err) {
    if (isMemberIdDuplicateKeyError(err)) {
      return res.status(409).json({ message: 'Member ID already in use' });
    }
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    console.error(err);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: err.message });
    }
    return res.status(500).json({ message: 'Failed to create member' });
  }
}

async function getMember(req, res) {
  try {
    const currentChurchId = churchId(req);
    /** Same congregation scope as listMembers (members + church-linked admins). */
    const member = await User.findOne({
      _id: req.params.memberId,
      $or: [
        { church: currentChurchId, role: 'MEMBER' },
        { role: 'ADMIN', $or: [{ church: currentChurchId }, { adminChurches: currentChurchId }] },
      ],
    })
      .select('-password')
      .populate('church', CHURCH_POPULATE)
      .populate('conferences', 'conferenceId name description email phone isActive')
      .populate('statusHistory.by', 'fullName email')
      .populate('inactiveBy', 'fullName email');
    if (!member) {
      return res.status(404).json({ message: 'Member not found' });
    }
    const activePastorTerm = await PastorTerm.findOne({
      church: currentChurchId,
      pastor: member._id,
      status: { $in: ACTIVE_PASTOR_TERM_STATUSES },
    })
      .select('_id')
      .lean();
    return res.json(
      mergeSpiritualLeaderLabel(
        await attachCouncilNamesToProfile(toProfileResponse(member)),
        Boolean(activePastorTerm)
      )
    );
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load member' });
  }
}

async function updateMember(req, res) {
  try {
    const member = await User.findOne({
      _id: req.params.memberId,
      church: churchId(req),
      role: 'MEMBER',
    });
    if (!member) {
      return res.status(404).json({ message: 'Member not found' });
    }
    const patchResult = applyMemberProfilePatch(member, req.body, { allowAdminFields: true });
    if (patchResult.error) {
      return res.status(400).json({ message: patchResult.error });
    }
    if (hasLeftCongregation(member)) {
      await releaseIfLeftCongregation(member);
    } else if (req.body.councilIds !== undefined) {
      const councilResult = await normalizeAndValidateGlobalCouncilIds(req.body.councilIds);
      if (councilResult.error) {
        return res.status(400).json({ message: councilResult.error });
      }
      member.councilIds = councilResult.ids;
    }
    await member.save();
    const populated = await User.findById(member._id)
      .populate('church', CHURCH_POPULATE)
      .populate('conferences', 'conferenceId name description email phone isActive');
    const activePastorTerm = await PastorTerm.findOne({
      church: churchId(req),
      pastor: member._id,
      status: { $in: ACTIVE_PASTOR_TERM_STATUSES },
    })
      .select('_id')
      .lean();
    return res.json(
      mergeSpiritualLeaderLabel(
        await attachCouncilNamesToProfile(toProfileResponse(populated)),
        Boolean(activePastorTerm)
      )
    );
  } catch (err) {
    console.error(err);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: err.message });
    }
    return res.status(500).json({ message: 'Failed to update member' });
  }
}

async function setMemberStatus(req, res) {
  try {
    const member = await User.findOne({
      _id: req.params.memberId,
      church: churchId(req),
      role: { $in: ['MEMBER', 'ADMIN'] },
    });
    if (!member) {
      return res.status(404).json({ message: 'Member not found' });
    }
    if (member.role === 'ADMIN' && !String(member.memberId || '').trim()) {
      return res.status(400).json({ message: 'Use admin management for non-member church admins' });
    }

    const wantsActive = req.body?.isActive === true || req.body?.isActive === 'true';
    try {
      applyMemberStatusChange(member, {
        isActive: wantsActive,
        reason: req.body?.reason,
        note: req.body?.note,
        byUserId: req.user?._id,
      });
    } catch (e) {
      return res.status(e.status || 400).json({ message: e.message || 'Invalid status change' });
    }

    await releaseIfLeftCongregation(member);
    await member.save();
    await member.populate('statusHistory.by', 'fullName email');
    await member.populate('inactiveBy', 'fullName email');

    return res.json({
      id: member._id,
      isActive: member.isActive,
      membershipStatus: member.membershipStatus || null,
      inactiveReason: member.inactiveReason,
      inactiveReasonLabel: member.inactiveReason
        ? reasonLabel('INACTIVE', member.inactiveReason)
        : null,
      inactiveReasonNote: member.inactiveReasonNote || '',
      inactiveAt: member.inactiveAt,
      statusHistory: serializeStatusHistory(member.statusHistory),
      message: wantsActive ? 'Member activated' : 'Member marked inactive',
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to update member status' });
  }
}

/** @deprecated Use setMemberStatus — kept as alias for older clients. */
async function deactivateMember(req, res) {
  req.body = { ...(req.body || {}), isActive: false, reason: req.body?.reason || 'OTHER', note: req.body?.note || 'Deactivated' };
  return setMemberStatus(req, res);
}

async function approveMember(req, res) {
  try {
    const member = await User.findOne({
      _id: req.params.memberId,
      church: churchId(req),
      role: 'MEMBER',
    });
    if (!member) {
      return res.status(404).json({ message: 'Member not found' });
    }
    if (member.approvalStatus === 'APPROVED' && member.isActive !== false) {
      return res.json({
        id: member._id,
        approvalStatus: member.approvalStatus,
        isActive: member.isActive,
      });
    }
    // Admin may approve with or without completing the full profile.
    // Member can finish remaining details after login via Account.
    member.approvalStatus = 'APPROVED';
    member.isActive = true;
    await member.save();
    return res.json({
      id: member._id,
      approvalStatus: member.approvalStatus,
      isActive: member.isActive,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to approve member' });
  }
}

async function listPendingApprovals(req, res) {
  try {
    const cid = churchId(req);
    if (!cid) return res.status(400).json({ message: 'No church assigned' });
    const { getMemberApprovalBlockers } = require('../utils/memberApprovalGate');
    const members = await User.find({ church: cid, role: 'MEMBER', approvalStatus: 'PENDING' })
      .sort({ createdAt: 1 })
      .select('-password')
      .populate('church', 'name');
    return res.json(
      members.map((m) => {
        const profile = toProfileResponse(m);
        const blocker = getMemberApprovalBlockers(m);
        return {
          ...profile,
          profileComplete: !blocker,
          profileBlocker: blocker,
        };
      })
    );
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to list pending approvals' });
  }
}

async function rejectMember(req, res) {
  try {
    const cid = churchId(req);
    const member = await User.findOne({
      _id: req.params.memberId,
      church: cid,
      role: 'MEMBER',
      approvalStatus: 'PENDING',
    });
    if (!member) {
      return res.status(404).json({ message: 'Pending member not found' });
    }
    await User.deleteOne({ _id: member._id });
    return res.json({ message: 'Registration rejected and removed.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to reject member' });
  }
}

async function listPublicChurches(_req, res) {
  try {
    const churches = await Church.find({ isActive: true })
      .sort({ name: 1 })
      .select('name churchType conference city country');
    return res.json(churches);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load churches' });
  }
}

/** Public list of active global councils (same data as admin global councils; no auth). */
async function listPublicCouncils(_req, res) {
  try {
    const rows = await GlobalCouncil.find({ isActive: true }).sort({ displayOrder: 1, name: 1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load councils' });
  }
}

/** Public list of active council regions (optional ?councilId=). */
async function listPublicCouncilRegions(req, res) {
  try {
    const CouncilRegion = require('../models/CouncilRegion');
    const filter = { isActive: true };
    const councilId = String(req.query.councilId || '').trim();
    if (councilId) filter.council = councilId;
    const rows = await CouncilRegion.find(filter)
      .populate('council', 'name abbreviation')
      .sort({ sortOrder: 1, name: 1 })
      .lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load council regions' });
  }
}

module.exports = {
  getMyChurch,
  updateMyChurch,
  listMembers,
  listGlobalCouncils,
  listAdminCouncilMembers,
  createMember,
  getMember,
  updateMember,
  deactivateMember,
  setMemberStatus,
  approveMember,
  listPendingApprovals,
  rejectMember,
  listPublicChurches,
  listPublicCouncils,
  listPublicCouncilRegions,
};
