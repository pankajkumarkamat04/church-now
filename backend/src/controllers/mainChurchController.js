const Church = require('../models/Church');
const { removeChurchWithDependencies } = require('./churchManagementUtils');
const {
  validateChurchLeadershipPayload,
  populateLeadershipPaths,
  normalizeLocalLeadership,
  normalizeCouncils,
  collectLeadershipUserIdsForAdminSync,
} = require('../utils/churchLeadershipValidation');
const { syncChurchLeadershipAdmins } = require('../utils/churchLeadershipAdminSync');
const { syncChurchMemberRoleDisplays } = require('../utils/memberRoleSync');
const { enrichChurchRowsForLocalMinisterList } = require('../utils/churchListLocalMinister');

const BASE_FIELDS = [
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
  'expectedYearlyTitheUsd',
];

function buildBasePayload(body) {
  const payload = {};
  for (const key of BASE_FIELDS) {
    if (body[key] !== undefined) payload[key] = body[key];
  }
  if (payload.expectedYearlyTitheUsd !== undefined) {
    const n = Number(payload.expectedYearlyTitheUsd);
    payload.expectedYearlyTitheUsd = Number.isFinite(n) && n > 0 ? n : 0;
  }
  return payload;
}

async function listMainChurches(req, res) {
  const rows = await Church.find({ churchType: 'MAIN' })
    .populate(populateLeadershipPaths)
    .sort({ name: 1 })
    .lean();
  const enriched = await enrichChurchRowsForLocalMinisterList(rows);
  return res.json(enriched);
}

async function getMainChurch(req, res) {
  const row = await Church.findOne({ _id: req.params.id, churchType: 'MAIN' }).populate(
    populateLeadershipPaths
  );
  if (!row) return res.status(404).json({ message: 'Main church not found' });
  return res.json(row);
}

async function createMainChurch(req, res) {
  const { name } = req.body;
  if (!name) return res.status(400).json({ message: 'Church name is required' });
  const existingMain = await Church.findOne({ churchType: 'MAIN' }).select('_id');
  if (existingMain) {
    return res.status(400).json({ message: 'Only one main church is allowed' });
  }

  const row = await Church.create({
    ...buildBasePayload(req.body),
    name: String(name).trim(),
    conference: null,
    churchType: 'MAIN',
    mainChurch: null,
  });
  return res.status(201).json(row);
}

function leadershipId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'object' && value._id) return String(value._id);
  return String(value).trim() || null;
}

async function updateMainChurch(req, res) {
  const row = await Church.findOne({ _id: req.params.id, churchType: 'MAIN' });
  if (!row) return res.status(404).json({ message: 'Main church not found' });

  Object.assign(row, buildBasePayload(req.body));
  row.conference = null;
  row.mainChurch = null;

  let previousAdminLeaderIds = [];
  let previousCommitteeIds = [];
  if (req.body.localLeadership !== undefined || req.body.councils !== undefined) {
    try {
      const prevL = normalizeLocalLeadership(row.localLeadership?.toObject?.() || row.localLeadership || {});
      const prevC = normalizeCouncils(row.councils?.toObject?.() || row.councils || []);
      previousAdminLeaderIds = collectLeadershipUserIdsForAdminSync(prevL, prevC);
      previousCommitteeIds = prevL.committeeMembers || [];

      // MAIN spiritual leader is assigned only via Pastor Management → Main Church Pastor.
      const existingSpiritualPastor = leadershipId(row.localLeadership?.spiritualPastor);
      let leadershipSrc =
        req.body.localLeadership !== undefined
          ? { ...req.body.localLeadership }
          : row.localLeadership?.toObject?.() || row.localLeadership || {};
      if (req.body.localLeadership !== undefined && Object.prototype.hasOwnProperty.call(req.body.localLeadership, 'spiritualPastor')) {
        const incoming = leadershipId(req.body.localLeadership.spiritualPastor);
        if (incoming !== existingSpiritualPastor) {
          return res.status(400).json({
            message:
              'Main church spiritual leader must be selected and assigned from Pastor Management (Main Church Pastor tab).',
          });
        }
      }
      leadershipSrc = { ...leadershipSrc, spiritualPastor: existingSpiritualPastor };

      const councilsSrc =
        req.body.councils !== undefined ? req.body.councils : row.councils?.toObject?.() || row.councils || [];
      const { leadership, councils } = await validateChurchLeadershipPayload(row._id, leadershipSrc, councilsSrc, {
        churchType: 'MAIN',
      });
      leadership.spiritualPastor = existingSpiritualPastor;
      row.localLeadership = leadership;
      row.councils = councils;
    } catch (e) {
      return res.status(e.statusCode || 400).json({ message: e.message || 'Invalid leadership data' });
    }
  }

  await row.save();

  if (req.body.localLeadership !== undefined || req.body.councils !== undefined) {
    const nextL = normalizeLocalLeadership(row.localLeadership?.toObject?.() || row.localLeadership || {});
    const nextC = normalizeCouncils(row.councils?.toObject?.() || row.councils || []);
    const nextAdminLeaderIds = collectLeadershipUserIdsForAdminSync(nextL, nextC);
    const nextCommitteeIds = nextL.committeeMembers || [];
    await syncChurchLeadershipAdmins(
      row._id,
      previousAdminLeaderIds,
      nextAdminLeaderIds,
      previousCommitteeIds,
      nextCommitteeIds
    );
  }
  await syncChurchMemberRoleDisplays(row.toObject ? row.toObject() : row);
  const populated = await Church.findById(row._id).populate(populateLeadershipPaths);
  return res.json(populated);
}

async function deleteMainChurch(req, res) {
  const row = await Church.findOne({ _id: req.params.id, churchType: 'MAIN' }).select('_id');
  if (!row) return res.status(404).json({ message: 'Main church not found' });

  const subChurchCount = await Church.countDocuments({ mainChurch: row._id, churchType: 'SUB' });
  if (subChurchCount > 0) {
    return res.status(400).json({
      message: 'Delete or move sub churches linked to this main church before deleting it',
    });
  }

  try {
    await removeChurchWithDependencies(row._id);
  } catch (e) {
    return res.status(e.statusCode || 400).json({ message: e.message || 'Failed to delete church' });
  }

  await Church.findByIdAndDelete(row._id);
  return res.status(204).send();
}

module.exports = {
  listMainChurches,
  getMainChurch,
  createMainChurch,
  updateMainChurch,
  deleteMainChurch,
};
