const Church = require('../models/Church');

function idStr(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'object' && value._id != null) return String(value._id);
  return String(value);
}

async function getMainChurchId() {
  const main = await Church.findOne({ churchType: 'MAIN', isActive: { $ne: false } })
    .select('_id')
    .lean();
  return main ? String(main._id) : null;
}

/**
 * True when this ADMIN is home-churched at MAIN or listed on MAIN via adminChurches
 * (e.g. after being assigned Main Church leadership).
 */
async function adminAdministersMainChurch(user) {
  if (!user || user.role !== 'ADMIN') return false;
  const mainId = await getMainChurchId();
  if (!mainId) return false;
  if (idStr(user.church) === mainId) return true;
  const adminChurches = Array.isArray(user.adminChurches) ? user.adminChurches : [];
  return adminChurches.some((c) => idStr(c) === mainId);
}

/** Superadmin, denomination Church Admin, or Main Church ADMIN/leadership. */
async function canUserAccessSuperadminPanel(user) {
  if (!user) return false;
  if (user.role === 'SUPERADMIN' || user.role === 'CHURCH_ADMIN') return true;
  return adminAdministersMainChurch(user);
}

module.exports = {
  getMainChurchId,
  adminAdministersMainChurch,
  canUserAccessSuperadminPanel,
};
