const Church = require('../models/Church');
const User = require('../models/User');
const { MEMBER_CATEGORIES } = User;
const {
  normalizeMemberBadgeType,
  applyMemberProfilePatch,
  parseChurchRecordDate,
  parseDateOfBirth,
} = require('../utils/memberProfile');
const {
  normalizeMembershipType,
  normalizeMembershipStatus,
} = require('../utils/membershipTaxonomy');

function optionalDateInputForClient(v) {
  if (v == null || v === '') return '';
  try {
    const d = v instanceof Date ? v : new Date(v);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
  } catch {
    return '';
  }
}
const GlobalCouncil = require('../models/GlobalCouncil');
const PastorTerm = require('../models/PastorTerm');
const Event = require('../models/Event');
const { populateLeadershipPaths } = require('../utils/churchLeadershipValidation');
const { collectPastorUserIdsForRoster } = require('../utils/leadershipRosterPastors');
const { resolveMemberIdForChurch, isMemberIdDuplicateKeyError, MEMBER_LIST_SORT } = require('../utils/memberId');
const { validateNewPassword, generateTemporaryPassword } = require('../utils/passwordPolicy');
const { issuePasswordResetLink } = require('../utils/passwordReset');
const { collectCongregationRoleLabelsForUser } = require('../utils/churchMemberRoles');
const {
  syncChurchMemberRoleDisplays,
  ACTIVE_PASTOR_TERM_STATUSES,
  SPIRITUAL_LABEL,
} = require('../utils/memberRoleSync');
const { enrichChurchRowsForLocalMinisterList } = require('../utils/churchListLocalMinister');
const {
  applyMemberStatusChange,
  serializeStatusHistory,
  reasonLabel,
  INACTIVE_REASONS,
} = require('../utils/memberStatus');
const { normalizeAndValidateGlobalCouncilIds } = require('../utils/globalCouncilIds');
const { getPaginationParams, paginatedResponse } = require('../utils/paginate');

async function listChurches(req, res) {
  try {
    const { page, limit, skip } = getPaginationParams(req.query);
    const filter = {};
    if (req.query.search) {
      filter.name = { $regex: req.query.search, $options: 'i' };
    }
    const [total, churches] = await Promise.all([
      Church.countDocuments(filter),
      Church.find(filter)
        .populate('conference', 'name conferenceId')
        .populate('mainChurch', 'name')
        .populate(populateLeadershipPaths)
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);
    const enriched = await enrichChurchRowsForLocalMinisterList(churches);
    return res.json(paginatedResponse(enriched, total, page, limit));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to list churches' });
  }
}

async function getChurch(req, res) {
  try {
    const church = await Church.findById(req.params.id)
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

async function createChurch(req, res) {
  try {
    const {
      name,
      address,
      city,
      stateOrProvince,
      postalCode,
      country,
      phone,
      email,
      latitude,
      longitude,
      conferenceId,
      churchType,
      mainChurchId,
    } = req.body;
    if (!name) {
      return res.status(400).json({ message: 'Church name is required' });
    }
    const church = await Church.create({
      name,
      address: address || '',
      city: city || '',
      stateOrProvince: stateOrProvince || '',
      postalCode: postalCode || '',
      country: country || '',
      phone: phone || '',
      email: email || '',
      latitude: latitude ?? null,
      longitude: longitude ?? null,
      conference: conferenceId || null,
      churchType: churchType || 'MAIN',
      mainChurch: mainChurchId || null,
    });
    return res.status(201).json(church);
  } catch (err) {
    console.error(err);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: err.message });
    }
    return res.status(500).json({ message: 'Failed to create church' });
  }
}

async function updateChurch(req, res) {
  try {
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
      'isActive',
      'conference',
      'churchType',
      'mainChurch',
      'expectedYearlyTitheUsd',
    ];
    const updates = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) updates[key] = req.body[key];
    }
    if (updates.expectedYearlyTitheUsd !== undefined) {
      const n = Number(updates.expectedYearlyTitheUsd);
      updates.expectedYearlyTitheUsd = Number.isFinite(n) && n > 0 ? n : 0;
    }
    const church = await Church.findByIdAndUpdate(req.params.id, { $set: updates }, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!church) {
      return res.status(404).json({ message: 'Church not found' });
    }
    return res.json(church);
  } catch (err) {
    console.error(err);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: err.message });
    }
    return res.status(500).json({ message: 'Failed to update church' });
  }
}

async function deleteChurch(req, res) {
  try {
    const admins = await User.countDocuments({
      role: 'ADMIN',
      $or: [{ church: req.params.id }, { adminChurches: req.params.id }],
    });
    const members = await User.countDocuments({ church: req.params.id, role: 'MEMBER' });
    if (admins > 0 || members > 0) {
      return res.status(400).json({
        message: 'Reassign or remove users linked to this church before deleting',
      });
    }
    const churchId = req.params.id;
    await Event.deleteMany({ church: churchId });
    await User.updateMany({ adminChurches: churchId }, { $pull: { adminChurches: churchId } });
    const adminsWithoutPrimary = await User.find({ role: 'ADMIN', church: churchId });
    for (const admin of adminsWithoutPrimary) {
      admin.church = admin.adminChurches?.[0] || null;
      await admin.save();
    }
    const church = await Church.findByIdAndDelete(churchId);
    if (!church) {
      return res.status(404).json({ message: 'Church not found' });
    }
    return res.status(204).send();
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to delete church' });
  }
}

async function listCouncils(req, res) {
  try {
    const includeInactive =
      String(req.query.includeInactive || '') === '1' || String(req.query.all || '') === '1';
    const filter = includeInactive ? {} : { isActive: true };
    const rows = await GlobalCouncil.find(filter).sort({ displayOrder: 1, name: 1 }).lean();
    return res.json(rows);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to list councils' });
  }
}

async function getCouncil(req, res) {
  try {
    const row = await GlobalCouncil.findById(req.params.councilId).lean();
    if (!row) return res.status(404).json({ message: 'Council not found' });
    return res.json(row);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load council' });
  }
}

async function listCouncilMembers(req, res) {
  try {
    const councilId = String(req.params.councilId || '').trim();
    const council = await GlobalCouncil.findById(councilId).select('_id name isActive').lean();
    if (!council) {
      return res.status(404).json({ message: 'Council not found' });
    }
    const members = await User.find({
      role: { $in: ['MEMBER', 'ADMIN'] },
      councilIds: councilId,
    })
      .sort(MEMBER_LIST_SORT)
      .select('-password')
      .populate('church', 'name')
      .lean();
    return res.json({
      council,
      members: members.map((u) => ({
        id: u._id,
        email: u.email,
        fullName: u.fullName,
        memberId: u.memberId || '',
        role: u.role,
        memberBadgeType: u.memberBadgeType === 'BADGED' ? 'BADGED' : 'NON_BADGED',
        church: u.church,
        isActive: u.isActive,
      })),
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load council members' });
  }
}

async function createCouncil(req, res) {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ message: 'Council name is required' });
    const isActive = req.body?.isActive === undefined ? true : Boolean(req.body.isActive);
    const abbreviation = String(req.body?.abbreviation || '').trim().toUpperCase();
    const displayOrder = Number.isFinite(Number(req.body?.displayOrder))
      ? Number(req.body.displayOrder)
      : 100;
    const row = await GlobalCouncil.create({ name, abbreviation, displayOrder, isActive });
    try {
      const { ensureCouncilOfficeRoles } = require('./officeRoleController');
      await ensureCouncilOfficeRoles(row._id);
    } catch (seedErr) {
      console.error('Failed to seed council office roles:', seedErr);
    }
    return res.status(201).json(row);
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: 'Council name already exists' });
    }
    console.error(err);
    return res.status(500).json({ message: 'Failed to create council' });
  }
}

async function updateCouncil(req, res) {
  try {
    const updates = {};
    if (req.body?.name !== undefined) {
      updates.name = String(req.body.name || '').trim();
      if (!updates.name) {
        return res.status(400).json({ message: 'Council name is required' });
      }
    }
    if (req.body?.abbreviation !== undefined) {
      updates.abbreviation = String(req.body.abbreviation || '').trim().toUpperCase();
    }
    if (req.body?.displayOrder !== undefined) {
      updates.displayOrder = Number(req.body.displayOrder) || 0;
    }
    if (req.body?.isActive !== undefined) {
      updates.isActive = Boolean(req.body.isActive);
    }
    const row = await GlobalCouncil.findByIdAndUpdate(req.params.councilId, { $set: updates }, {
      returnDocument: 'after',
      runValidators: true,
    });
    if (!row) return res.status(404).json({ message: 'Council not found' });
    return res.json(row);
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ message: 'Council name already exists' });
    }
    console.error(err);
    return res.status(500).json({ message: 'Failed to update council' });
  }
}

async function deleteCouncil(req, res) {
  try {
    const removed = await GlobalCouncil.findByIdAndDelete(req.params.councilId);
    if (!removed) return res.status(404).json({ message: 'Council not found' });
    const oid = removed._id;
    const idStr = String(oid);
    // Clear membership links whether stored as ObjectId or string.
    await User.updateMany({}, { $pull: { councilIds: { $in: [oid, idStr] } } });
    await User.updateMany({}, { $pull: { councilBadges: { councilId: { $in: [oid, idStr] } } } });
    const CouncilRegion = require('../models/CouncilRegion');
    const OfficeAssignment = require('../models/OfficeAssignment');
    const regions = await CouncilRegion.find({ council: oid }).select('_id').lean();
    const regionIds = regions.map((r) => r._id);
    if (regionIds.length) {
      await User.updateMany({}, { $pull: { councilRegionIds: { $in: regionIds } } });
      await CouncilRegion.deleteMany({ council: oid });
    }
    await OfficeAssignment.deleteMany({ council: oid });
    return res.status(204).send();
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to delete council' });
  }
}

function toUserListItem(u, churchLeanForRoles = null) {
  const uid = u._id;
  const fromChurch =
    churchLeanForRoles && uid ? collectCongregationRoleLabelsForUser(churchLeanForRoles, uid) : [];
  const memberRoleDisplay =
    String(u.memberRoleDisplay || '').trim() || (fromChurch.length > 0 ? fromChurch.join(', ') : (u.memberCategory || 'MEMBER'));
  return {
    id: u._id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    church: u.church,
    conferences: u.conferences || [],
    councilIds: Array.isArray(u.councilIds) ? u.councilIds.map((id) => String(id)) : [],
    memberCategory: u.memberCategory,
    membershipType: u.membershipType || 'FULL_MEMBER',
    membershipStatus: u.membershipStatus || 'ACTIVE',
    memberRoleDisplay,
    memberRolesFromChurch: fromChurch,
    memberId: u.memberId || '',
    memberBadgeType: u.memberBadgeType === 'BADGED' ? 'BADGED' : 'NON_BADGED',
    firstName: u.firstName || '',
    surname: u.surname || '',
    idNumber: u.idNumber || '',
    contactPhone: u.contactPhone || '',
    gender: u.gender ?? '',
    dateOfBirth: optionalDateInputForClient(u.dateOfBirth),
    isFullMember: Boolean(u.isFullMember),
    membershipDate: optionalDateInputForClient(u.membershipDate),
    admittedBy: u.admittedBy || '',
    baptismDate: optionalDateInputForClient(u.baptismDate),
    baptismBy: u.baptismBy || '',
    baptismPlace: u.baptismPlace || '',
    councilBadges: Array.isArray(u.councilBadges)
      ? u.councilBadges.map((row) => ({
          councilId: row.councilId != null ? String(row.councilId) : '',
          badgedVolunteerDate: optionalDateInputForClient(row.badgedVolunteerDate),
          badgedRuwadzanoDate: optionalDateInputForClient(row.badgedRuwadzanoDate),
        }))
      : [],
    positionsHeld: Array.isArray(u.positionsHeld)
      ? u.positionsHeld.map((row) => ({
          _id: row._id != null ? String(row._id) : undefined,
          title: row.title || '',
          organization: row.organization || '',
          fromDate: optionalDateInputForClient(row.fromDate),
          toDate: optionalDateInputForClient(row.toDate),
          notes: row.notes || '',
        }))
      : [],
    address:
      u.address && typeof u.address === 'object'
        ? {
            line1: u.address.line1 || '',
            line2: u.address.line2 || '',
            city: u.address.city || '',
            stateOrProvince: u.address.stateOrProvince || '',
            postalCode: u.address.postalCode || '',
            country: u.address.country || '',
          }
        : {
            line1: '',
            line2: '',
            city: '',
            stateOrProvince: '',
            postalCode: '',
            country: '',
          },
    adminChurches: u.adminChurches || [],
    isActive: u.isActive,
    inactiveReason: u.inactiveReason || null,
    inactiveReasonLabel: u.inactiveReason ? reasonLabel('INACTIVE', u.inactiveReason) : null,
    inactiveReasonNote: u.inactiveReasonNote || '',
    inactiveAt: u.inactiveAt || null,
    statusHistory: serializeStatusHistory(u.statusHistory),
    expectedYearlyTitheUsd: Number(u.expectedYearlyTitheUsd || 0),
  };
}

async function churchLeanForUserRoles(churchId) {
  if (!churchId) return null;
  return Church.findById(churchId).select('localLeadership councils').lean();
}

/**
 * @param {string} roleQ uppercased role query: ALL | MEMBER | ADMIN | SUPERADMIN | …
 * @param {import('mongoose').Types.ObjectId} churchId
 */
function buildChurchUserScopeFilter(roleQ, churchId) {
  if (roleQ === 'ALL') {
    return {
      $or: [
        { church: churchId, role: { $in: ['MEMBER', 'ADMIN'] } },
        { adminChurches: churchId, role: 'ADMIN' },
      ],
    };
  }
  if (roleQ === 'MEMBER') {
    return { church: churchId, role: 'MEMBER' };
  }
  if (roleQ === 'ADMIN') {
    return {
      $or: [
        { church: churchId, role: 'ADMIN' },
        { adminChurches: churchId, role: 'ADMIN' },
      ],
    };
  }
  return { church: churchId, role: roleQ };
}

/**
 * @param {string} roleQ
 * @param {import('mongoose').Types.ObjectId[]} churchIds
 */
function buildConferenceUserScopeFilter(roleQ, churchIds, conferenceId) {
  const churchList = Array.isArray(churchIds) ? churchIds : [];
  const confId = conferenceId || null;

  const membershipParts = [];
  if (churchList.length > 0) {
    membershipParts.push({ church: { $in: churchList } });
    membershipParts.push({ adminChurches: { $in: churchList } });
  }
  if (confId) {
    membershipParts.push({ conferences: confId });
  }
  if (membershipParts.length === 0) {
    return { _id: { $in: [] } };
  }

  const inScope = { $or: membershipParts };

  if (roleQ === 'ALL') {
    return {
      $and: [inScope, { role: { $in: ['MEMBER', 'ADMIN'] } }],
    };
  }
  if (roleQ === 'MEMBER') {
    return { $and: [inScope, { role: 'MEMBER' }] };
  }
  if (roleQ === 'ADMIN') {
    return {
      $and: [
        {
          $or: [
            ...(churchList.length > 0
              ? [{ church: { $in: churchList }, role: 'ADMIN' }, { adminChurches: { $in: churchList }, role: 'ADMIN' }]
              : []),
            ...(confId ? [{ conferences: confId, role: 'ADMIN' }] : []),
          ],
        },
      ],
    };
  }
  return { $and: [inScope, { role: roleQ }] };
}

async function listUsers(req, res) {
  try {
    const filter = {};
    const roleRaw = req.query.role != null && String(req.query.role).trim() !== '' ? String(req.query.role) : null;
    const roleQ = roleRaw ? String(roleRaw).toUpperCase() : null;
    const churchId = req.query.churchId;
    const conferenceId = req.query.conferenceId;
    const councilId = req.query.councilId;
    const isActiveStr = req.query.isActive;
    const memberScope = String(req.query.memberScope || '').trim().toLowerCase();
    const filterChurchId = String(req.query.filterChurchId || '').trim();

    if (councilId) {
      filter.councilIds = councilId;
    }
    if (isActiveStr === 'true') {
      filter.isActive = true;
    } else if (isActiveStr === 'false') {
      filter.isActive = false;
    }

    const inactiveReasonRaw = String(req.query.inactiveReason || '')
      .trim()
      .toUpperCase();
    if (inactiveReasonRaw && INACTIVE_REASONS.includes(inactiveReasonRaw)) {
      filter.isActive = false;
      filter.inactiveReason = inactiveReasonRaw;
    }

    const membershipTypeQ = String(req.query.membershipType || '')
      .trim()
      .toUpperCase();
    if (membershipTypeQ && ['VISITOR', 'YOUTH_MEMBER', 'FULL_MEMBER'].includes(membershipTypeQ)) {
      filter.membershipType = membershipTypeQ;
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
      filter.membershipStatus = membershipStatusQ;
    }

    if (memberScope === 'local') {
      let localChurchIds;
      if (filterChurchId) {
        const sub = await Church.findOne({ _id: filterChurchId, churchType: 'SUB' }).select('_id').lean();
        localChurchIds = sub ? [sub._id] : [];
      } else {
        localChurchIds = await Church.find({ churchType: 'SUB', isActive: { $ne: false } }).distinct('_id');
      }
      const roleForScope = roleQ || 'ALL';
      Object.assign(filter, buildConferenceUserScopeFilter(roleForScope, localChurchIds, null));
    } else if (conferenceId && churchId) {
      const inConf = await Church.findOne({ _id: churchId, conference: conferenceId }).select('_id').lean();
      if (!inConf) {
        return res.json([]);
      }
      if (roleQ) {
        Object.assign(filter, buildChurchUserScopeFilter(roleQ, churchId));
      } else {
        Object.assign(filter, {
          $or: [
            { church: churchId },
            { adminChurches: churchId },
          ],
        });
      }
    } else if (churchId) {
      if (roleQ) {
        Object.assign(filter, buildChurchUserScopeFilter(roleQ, churchId));
      } else {
        Object.assign(filter, {
          $or: [
            { church: churchId },
            { adminChurches: churchId },
          ],
        });
      }
    } else if (conferenceId) {
      const churchIds = await Church.find({ conference: conferenceId }).distinct('_id');
      if (roleQ) {
        Object.assign(filter, buildConferenceUserScopeFilter(roleQ, churchIds, conferenceId));
      } else {
        Object.assign(filter, {
          $or: [
            { church: { $in: churchIds } },
            { adminChurches: { $in: churchIds } },
            { conferences: conferenceId },
          ],
        });
      }
    } else if (roleQ) {
      if (roleQ === 'ALL') {
        filter.role = { $in: ['MEMBER', 'ADMIN'] };
      } else {
        filter.role = roleQ;
      }
    }

    const memberCategoryFilter = String(req.query.memberCategory || '').trim().toUpperCase();
    if (memberCategoryFilter === 'PASTOR') {
      const catPart = { memberCategory: 'PASTOR' };
      if (Object.keys(filter).length === 0) {
        Object.assign(filter, catPart);
      } else {
        const prev = { ...filter };
        Object.keys(filter).forEach((k) => delete filter[k]);
        Object.assign(filter, { $and: [prev, catPart] });
      }
    } else if (memberCategoryFilter === 'LAY') {
      // All non-PASTOR member categories (President, Moderator, CYF roles, Chairperson, etc.)
      const catPart = {
        $or: [
          { memberCategory: { $ne: 'PASTOR' } },
          { memberCategory: { $exists: false } },
          { memberCategory: null },
        ],
      };
      if (Object.keys(filter).length === 0) {
        Object.assign(filter, catPart);
      } else {
        const prev = { ...filter };
        Object.keys(filter).forEach((k) => delete filter[k]);
        Object.assign(filter, { $and: [prev, catPart] });
      }
    }

    const badgeFilter = String(req.query.memberBadgeType || '').trim().toUpperCase();
    if (badgeFilter === 'BADGED') {
      const badgePart = { memberBadgeType: 'BADGED' };
      if (Object.keys(filter).length === 0) {
        Object.assign(filter, badgePart);
      } else {
        const prev = { ...filter };
        Object.keys(filter).forEach((k) => delete filter[k]);
        Object.assign(filter, { $and: [prev, badgePart] });
      }
    } else if (badgeFilter === 'NON_BADGED') {
      const badgePart = {
        $or: [
          { memberBadgeType: 'NON_BADGED' },
          { memberBadgeType: { $exists: false } },
          { memberBadgeType: null },
        ],
      };
      if (Object.keys(filter).length === 0) {
        Object.assign(filter, badgePart);
      } else {
        const prev = { ...filter };
        Object.keys(filter).forEach((k) => delete filter[k]);
        Object.assign(filter, { $and: [prev, badgePart] });
      }
    }

    const { page, limit, skip } = getPaginationParams(req.query);
    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .populate('church', 'name conference')
        .populate('adminChurches', 'name')
        .sort(MEMBER_LIST_SORT)
        .select('-password')
        .skip(skip)
        .limit(limit),
    ]);

    const churchIds = [
      ...new Set(
        users
          .map((u) => (u.church && u.church._id ? u.church._id : u.church))
          .filter(Boolean)
          .map((id) => String(id))
      ),
    ];
    const churchDocs = await Church.find({ _id: { $in: churchIds } })
      .select('localLeadership councils')
      .lean();
    const churchById = Object.fromEntries(churchDocs.map((c) => [String(c._id), c]));

    return res.json(
      paginatedResponse(
        users.map((u) => {
          const cid = u.church && u.church._id ? u.church._id : u.church;
          const lean = cid ? churchById[String(cid)] : null;
          return toUserListItem(u, lean);
        }),
        total, page, limit
      )
    );
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to list users' });
  }
}

async function getUser(req, res) {
  try {
    const user = await User.findById(req.params.id)
      .populate({
        path: 'church',
        select: 'name conference councils',
        populate: { path: 'conference', select: 'conferenceId name description email phone isActive' },
      })
      .populate('adminChurches', 'name')
      .populate('statusHistory.by', 'fullName email')
      .populate('inactiveBy', 'fullName email')
      .select('-password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    const cid = user.church && user.church._id ? user.church._id : user.church;
    const lean = await churchLeanForUserRoles(cid);
    return res.json(toUserListItem(user, lean));
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load user' });
  }
}

async function updateUser(req, res) {
  try {
    const {
      fullName,
      churchIds,
      conferenceId,
      churchId,
      memberCategory,
      councilIds,
      removeAdmin,
    } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    const previousChurchId = user.church ? String(user.church) : null;

    if (fullName !== undefined) {
      user.fullName = String(fullName ?? '').trim();
    }
    // isActive must go through setUserStatus (reason + audit log). Ignore silent toggles here.

    if (removeAdmin === true) {
      if (user.role !== 'ADMIN' || !String(user.memberId || '').trim()) {
        return res.status(400).json({
          message: 'removeAdmin is only for church admins who were promoted from a member (have a member ID)',
        });
      }
      user.role = 'MEMBER';
      user.adminChurches = [];
    }

    const promotedMemberAdmin = user.role === 'ADMIN' && String(user.memberId || '').trim();
    if (user.role === 'ADMIN' && churchIds !== undefined && !promotedMemberAdmin) {
      if (!Array.isArray(churchIds) || churchIds.length === 0) {
        return res.status(400).json({ message: 'At least one church is required for admin' });
      }
      const valid = await Church.find({ _id: { $in: churchIds }, isActive: true }).select('_id');
      if (valid.length !== churchIds.length) {
        return res.status(400).json({ message: 'One or more selected churches are invalid or inactive' });
      }
      user.adminChurches = churchIds;
      user.church = churchIds[0];
    }

    const editMemberFields = user.role === 'MEMBER' || promotedMemberAdmin;
    if (editMemberFields) {
      if (conferenceId !== undefined || churchId !== undefined) {
        const nextConferenceId = String(conferenceId || user.conferences?.[0] || '').trim();
        const nextChurchId = String(churchId || user.church || '').trim();
        if (!nextConferenceId || !nextChurchId) {
          return res.status(400).json({ message: 'conferenceId and churchId are required' });
        }
        const linkedChurch = await Church.findOne({
          _id: nextChurchId,
          conference: nextConferenceId,
          isActive: true,
        }).select('_id');
        if (!linkedChurch) {
          return res.status(400).json({ message: 'Selected church must belong to selected conference' });
        }
        user.church = nextChurchId;
        user.conferences = [nextConferenceId];
        if (promotedMemberAdmin) {
          user.adminChurches = [nextChurchId];
        }
      }
      if (memberCategory !== undefined) {
        const v = String(memberCategory || '').toUpperCase();
        if (!MEMBER_CATEGORIES.includes(v)) {
          return res.status(400).json({ message: `memberCategory must be one of: ${MEMBER_CATEGORIES.join(', ')}` });
        }
        user.memberCategory = v;
      }
      if (councilIds !== undefined) {
        const councilResult = await normalizeAndValidateGlobalCouncilIds(councilIds);
        if (councilResult.error) {
          return res.status(400).json({ message: councilResult.error });
        }
        user.councilIds = councilResult.ids;
      }
      const profileKeys = [
        'gender',
        'dateOfBirth',
        'isFullMember',
        'membershipDate',
        'membership_date',
        'admittedBy',
        'baptismDate',
        'baptism_date',
        'baptismBy',
        'baptismPlace',
        'councilBadges',
        'positionsHeld',
        'address',
        'firstName',
        'surname',
        'idNumber',
        'contactPhone',
        'memberBadgeType',
        'membershipType',
        'membershipStatus',
        'expectedYearlyTitheUsd',
      ];
      const profilePatch = {};
      for (const k of profileKeys) {
        if (req.body[k] !== undefined) profilePatch[k] = req.body[k];
      }
      if (Object.keys(profilePatch).length > 0) {
        const patchResult = applyMemberProfilePatch(user, profilePatch, { allowAdminFields: true });
        if (patchResult.error) {
          return res.status(400).json({ message: patchResult.error });
        }
      }
    }

    if (promotedMemberAdmin && user.church) {
      user.adminChurches = [user.church];
    }

    await user.save();

    const syncIds = new Set();
    if (previousChurchId) syncIds.add(previousChurchId);
    if (user.church) syncIds.add(String(user.church));
    await Promise.all(
      [...syncIds].map((cid) =>
        Church.findById(cid)
          .select('localLeadership councils')
          .then((ch) => (ch ? syncChurchMemberRoleDisplays(ch.toObject ? ch.toObject() : ch) : null))
      )
    );

    const populated = await User.findById(user._id)
      .populate({
        path: 'church',
        select: 'name conference councils',
        populate: { path: 'conference', select: 'conferenceId name' },
      })
      .populate('adminChurches', 'name')
      .select('-password');
    const pcid = populated.church && populated.church._id ? populated.church._id : populated.church;
    const lean = await churchLeanForUserRoles(pcid);
    return res.json(toUserListItem(populated, lean));
  } catch (err) {
    console.error(err);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: err.message });
    }
    return res.status(500).json({ message: 'Failed to update user' });
  }
}

async function setUserStatus(req, res) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    if (user.role === 'SUPERADMIN') {
      return res.status(400).json({ message: 'Cannot change status of a superadmin via this action' });
    }

    const wantsActive = req.body?.isActive === true || req.body?.isActive === 'true';
    try {
      applyMemberStatusChange(user, {
        isActive: wantsActive,
        reason: req.body?.reason,
        note: req.body?.note,
        byUserId: req.user?._id,
      });
    } catch (e) {
      return res.status(e.status || 400).json({ message: e.message || 'Invalid status change' });
    }

    await user.save();
    await user.populate('statusHistory.by', 'fullName email');
    await user.populate('inactiveBy', 'fullName email');
    const cid = user.church ? String(user.church) : null;
    const lean = await churchLeanForUserRoles(cid);
    const item = toUserListItem(user, lean);
    return res.json({
      ...item,
      message: wantsActive ? 'Member activated' : 'Member marked inactive',
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to update member status' });
  }
}

async function deleteUser(req, res) {
  try {
    if (req.user._id.equals(req.params.id)) {
      return res.status(400).json({ message: 'You cannot delete your own account' });
    }
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    // Congregation members (and member-promoted admins) must be inactivated, never deleted.
    if (user.role === 'MEMBER' || String(user.memberId || '').trim()) {
      return res.status(400).json({
        message:
          'Members cannot be deleted. Mark them inactive (with a reason) so records are kept.',
      });
    }
    if (user.role === 'SUPERADMIN') {
      const n = await User.countDocuments({ role: 'SUPERADMIN' });
      if (n <= 1) {
        return res.status(400).json({ message: 'Cannot delete the last superadmin' });
      }
    }
    await User.findByIdAndDelete(req.params.id);
    return res.status(204).send();
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to delete user' });
  }
}

async function createChurchAdmin(req, res) {
  try {
    const routeChurchId = req.params.churchId;
    const { memberUserId, password } = req.body;

    if (!memberUserId) {
      return res.status(400).json({ message: 'memberUserId is required — select a member of this church' });
    }

    const member = await User.findById(memberUserId).select('+password');
    if (!member || member.role !== 'MEMBER') {
      return res.status(400).json({ message: 'Selected user is not a member of a congregation' });
    }

    const memberChurchId = member.church ? String(member.church) : '';
    if (!memberChurchId || memberChurchId !== String(routeChurchId)) {
      return res.status(400).json({
        message:
          'Only a member of this church may become its admin. Select someone who belongs to this congregation.',
      });
    }

    const activeChurch = await Church.findOne({ _id: routeChurchId, isActive: true }).select('_id');
    if (!activeChurch) {
      return res.status(404).json({ message: 'Church not found or inactive' });
    }

    const existingAdminElsewhere = await User.findOne({
      role: 'ADMIN',
      $or: [{ church: routeChurchId }, { adminChurches: routeChurchId }],
      _id: { $ne: member._id },
    })
      .select('fullName email')
      .lean();
    if (existingAdminElsewhere) {
      return res.status(409).json({
        message:
          'This congregation already has a church administrator. Demote or reassign that account first (only one pastor may hold this login per church).',
      });
    }

    const activePastorTerm = await PastorTerm.findOne({
      church: routeChurchId,
      status: { $in: ACTIVE_PASTOR_TERM_STATUSES },
    })
      .populate('pastor', 'fullName email')
      .select('pastor');

    if (!activePastorTerm) {
      return res.status(400).json({
        message:
          'Assign an active spiritual pastor for this congregation first (Churches → manage pastor assignments). The pastor serves as church administrator; only they may receive this dashboard login.',
      });
    }

    const pastorId = activePastorTerm.pastor?._id || activePastorTerm.pastor;
    if (!pastorId || String(pastorId) !== String(member._id)) {
      const pname =
        activePastorTerm.pastor &&
        typeof activePastorTerm.pastor === 'object' &&
        (activePastorTerm.pastor.fullName || activePastorTerm.pastor.email)
          ? activePastorTerm.pastor.fullName || activePastorTerm.pastor.email
          : 'the assigned pastor';
      return res.status(409).json({
        message: `Church administrator is reserved for the active spiritual pastor (${pname}). Select that member.`,
      });
    }

    if (!member.memberId || !String(member.memberId).trim()) {
      member.memberId = await resolveMemberIdForChurch(memberChurchId, null);
    }

    const selectedIds = [memberChurchId];

    if (password !== undefined && password !== null && String(password).trim() !== '') {
      const pwdErr = validateNewPassword(String(password).trim());
      if (pwdErr) {
        return res.status(400).json({ message: pwdErr });
      }
      member.password = password;
    }

    member.role = 'ADMIN';
    member.adminChurches = selectedIds;
    member.church = selectedIds[0];
    member.memberRoleDisplay = SPIRITUAL_LABEL;
    await member.save();

    const populated = await User.findById(member._id)
      .populate('church', 'name conference')
      .populate('adminChurches', 'name')
      .select('-password');
    const lean = await churchLeanForUserRoles(routeChurchId);
    return res.status(201).json(toUserListItem(populated, lean));
  } catch (err) {
    console.error(err);
    if (isMemberIdDuplicateKeyError(err)) {
      return res.status(409).json({ message: 'Member ID already in use' });
    }
    if (err.name === 'ValidationError') {
      return res.status(400).json({ message: err.message });
    }
    return res.status(500).json({ message: 'Failed to create admin' });
  }
}

async function createSuperadminUser(req, res) {
  if (req.user.role !== 'SUPERADMIN') {
    return res.status(403).json({ message: 'Only system superadmin may create superadmin accounts' });
  }
  try {
    const { email, password, fullName } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const pwdErr = validateNewPassword(password);
    if (pwdErr) {
      return res.status(400).json({ message: pwdErr });
    }
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    const user = await User.create({
      email: email.toLowerCase(),
      password,
      fullName: fullName || '',
      role: 'SUPERADMIN',
      church: null,
    });
    const safe = user.toObject();
    delete safe.password;
    return res.status(201).json(safe);
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    console.error(err);
    return res.status(500).json({ message: 'Failed to create superadmin' });
  }
}

async function createMemberUser(req, res) {
  try {
    const {
      email,
      firstName,
      surname,
      idNumber,
      contactPhone,
      conferenceId,
      churchId,
      memberCategory,
      councilIds,
      memberBadgeType,
      gender,
      dateOfBirth,
      address,
      membershipDate,
      membership_date,
      baptismDate,
      baptism_date,
    } = req.body;
    if (!email || !conferenceId || !churchId) {
      return res.status(400).json({ message: 'email, conferenceId and churchId are required' });
    }
    // Admins must not set member passwords (C-05). Issue an activation link instead.
    const password = generateTemporaryPassword();
    const church = await Church.findOne({ _id: churchId, conference: conferenceId, isActive: true }).select(
      '_id conference'
    );
    if (!church) {
      return res.status(400).json({ message: 'Selected church does not belong to selected conference' });
    }
    const councilResult = await normalizeAndValidateGlobalCouncilIds(councilIds);
    if (councilResult.error) {
      return res.status(400).json({ message: councilResult.error });
    }
    const existing = await User.findOne({ email: email.toLowerCase().trim() });
    if (existing) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    let assignedMemberId;
    try {
      assignedMemberId = await resolveMemberIdForChurch(church._id, null);
    } catch (e) {
      return res.status(e.statusCode || 400).json({ message: e.message || 'Invalid member ID' });
    }
    let dobVal = null;
    if (dateOfBirth !== undefined && dateOfBirth !== null && dateOfBirth !== '') {
      const d = parseDateOfBirth(dateOfBirth);
      if (d === undefined) {
        return res.status(400).json({ message: 'Invalid date of birth (use ISO date, not in the future)' });
      }
      dobVal = d;
    }
    const normalizedFirstName = String(firstName || '').trim();
    const normalizedSurname = String(surname || '').trim();
    const mshipRaw = membershipDate !== undefined ? membershipDate : membership_date;
    let membershipDateVal = null;
    if (mshipRaw !== undefined && mshipRaw !== null && mshipRaw !== '') {
      const parsed = parseChurchRecordDate(mshipRaw);
      if (!parsed) {
        return res.status(400).json({ message: 'Invalid membership date' });
      }
      membershipDateVal = parsed;
    }
    const bapRaw = baptismDate !== undefined ? baptismDate : baptism_date;
    let baptismDateVal = null;
    if (bapRaw !== undefined && bapRaw !== null && bapRaw !== '') {
      baptismDateVal = parseChurchRecordDate(bapRaw);
      if (!baptismDateVal) {
        return res.status(400).json({ message: 'Invalid baptism date' });
      }
    }
    const user = await User.create({
      email: email.toLowerCase().trim(),
      password,
      firstName: normalizedFirstName,
      surname: normalizedSurname,
      fullName: `${normalizedFirstName} ${normalizedSurname}`.trim(),
      idNumber: String(idNumber || '').trim(),
      contactPhone: String(contactPhone || '').trim(),
      role: 'MEMBER',
      church: church._id,
      conferences: [conferenceId],
      councilIds: councilResult.ids,
      memberCategory: String(memberCategory || 'MEMBER').toUpperCase(),
      membershipType: normalizeMembershipType(req.body?.membershipType, { fallback: 'FULL_MEMBER' }),
      membershipStatus: normalizeMembershipStatus(req.body?.membershipStatus, { fallback: 'ACTIVE' }),
      memberId: assignedMemberId,
      gender: gender || undefined,
      dateOfBirth: dobVal,
      address: address || {},
      isFullMember: Boolean(membershipDateVal),
      membershipDate: membershipDateVal,
      baptismDate: baptismDateVal,
      memberBadgeType: normalizeMemberBadgeType(memberBadgeType),
      approvalStatus: 'APPROVED',
      registrationSource: 'SYSTEM',
    });
    const { resetLink: activationLink, expiresAt: activationExpiresAt } = await issuePasswordResetLink(user);
    const safe = await User.findById(user._id).populate('church', 'name conference').select('-password');
    const lean = await churchLeanForUserRoles(church._id);
    return res.status(201).json({
      ...toUserListItem(safe, lean),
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

async function listPendingApprovals(req, res) {
  try {
    const churchFilter = String(req.query.churchId || '').trim();
    const q = { role: 'MEMBER', approvalStatus: 'PENDING' };
    if (churchFilter) q.church = churchFilter;
    const { getMemberApprovalBlockers } = require('../utils/memberApprovalGate');
    const members = await User.find(q)
      .sort({ createdAt: 1 })
      .select('-password')
      .populate('church', 'name conference');
    return res.json(
      members.map((m) => {
        const obj = m.toObject ? m.toObject() : m;
        const blocker = getMemberApprovalBlockers(m);
        return {
          id: String(obj._id),
          _id: String(obj._id),
          fullName: obj.fullName || `${obj.firstName || ''} ${obj.surname || ''}`.trim(),
          email: obj.email,
          contactPhone: obj.contactPhone || '',
          memberId: obj.memberId || '',
          memberCategory: obj.memberCategory || 'MEMBER',
          memberBadgeType: obj.memberBadgeType || 'NON_BADGED',
          registrationSource: obj.registrationSource || 'SYSTEM',
          createdAt: obj.createdAt,
          church: obj.church,
          approvalStatus: obj.approvalStatus,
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

async function approvePendingMember(req, res) {
  try {
    const member = await User.findOne({ _id: req.params.memberId, role: 'MEMBER', approvalStatus: 'PENDING' });
    if (!member) return res.status(404).json({ message: 'Pending member not found' });
    // Superadmin may approve with or without completing the full profile.
    member.approvalStatus = 'APPROVED';
    member.isActive = true;
    await member.save();
    return res.json({ id: member._id, approvalStatus: member.approvalStatus, isActive: member.isActive });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to approve member' });
  }
}

async function rejectPendingMember(req, res) {
  try {
    const member = await User.findOne({ _id: req.params.memberId, role: 'MEMBER', approvalStatus: 'PENDING' });
    if (!member) return res.status(404).json({ message: 'Pending member not found' });
    await User.deleteOne({ _id: member._id });
    return res.json({ message: 'Registration rejected and removed.' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to reject member' });
  }
}

/** Global roster for main-church leadership picks (pastors or lay members, any congregation). */
async function listLeadershipRoster(req, res) {
  try {
    const pool = String(req.query.pool || '').trim().toLowerCase();
    const filter = { role: { $in: ['MEMBER', 'ADMIN'] }, isActive: { $ne: false } };
    if (pool === 'pastors') {
      const pastorIds = await collectPastorUserIdsForRoster();
      if (pastorIds.length === 0) {
        return res.json([]);
      }
      filter._id = { $in: pastorIds };
    } else if (pool === 'lay') {
      const pastorIds = await collectPastorUserIdsForRoster();
      if (pastorIds.length > 0) {
        filter._id = { $nin: pastorIds };
      }
      filter.memberCategory = { $ne: 'PASTOR' };
    } else {
      return res.status(400).json({ message: 'pool must be pastors or lay' });
    }

    const users = await User.find(filter)
      .populate({
        path: 'church',
        select: 'name conference churchType',
        populate: { path: 'conference', select: '_id name' },
      })
      .sort(MEMBER_LIST_SORT)
      .select('-password')
      .limit(3000)
      .lean();

    return res.json(
      users.map((u) => ({
        id: u._id,
        _id: u._id,
        email: u.email,
        fullName: u.fullName,
        firstName: u.firstName || '',
        surname: u.surname || '',
        memberId: u.memberId || '',
        memberCategory: u.memberCategory,
        pastorServiceScope: u.pastorServiceScope || null,
        church: u.church,
      }))
    );
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Failed to load leadership roster' });
  }
}

module.exports = {
  listLeadershipRoster,
  listCouncils,
  getCouncil,
  listCouncilMembers,
  createCouncil,
  updateCouncil,
  deleteCouncil,
  listChurches,
  getChurch,
  createChurch,
  updateChurch,
  deleteChurch,
  listUsers,
  getUser,
  updateUser,
  deleteUser,
  setUserStatus,
  createChurchAdmin,
  createSuperadminUser,
  createMemberUser,
  listPendingApprovals,
  approvePendingMember,
  rejectPendingMember,
};
