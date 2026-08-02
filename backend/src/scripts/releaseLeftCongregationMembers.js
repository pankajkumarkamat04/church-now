/**
 * Strip deceased / transferred-out members from councils, leadership, and role displays.
 * Also backfills membershipStatus from inactiveReason when missing.
 *
 *   node src/scripts/releaseLeftCongregationMembers.js
 *   node src/scripts/releaseLeftCongregationMembers.js --confirm
 */
require('dotenv').config();

const mongoose = require('mongoose');
const User = require('../models/User');
const {
  LEFT_CONGREGATION_STATUSES,
  LEFT_CONGREGATION_INACTIVE_REASONS,
  releaseIfLeftCongregation,
} = require('../utils/releaseCongregationMembership');

async function main() {
  const confirm = process.argv.includes('--confirm');
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) {
    console.error('Missing MONGODB_URI');
    process.exit(1);
  }
  await mongoose.connect(uri);

  const rows = await User.find({
    $or: [
      { membershipStatus: { $in: LEFT_CONGREGATION_STATUSES } },
      { isActive: false, inactiveReason: { $in: LEFT_CONGREGATION_INACTIVE_REASONS } },
    ],
  }).select(
    '_id fullName memberId membershipStatus inactiveReason councilIds memberRoleDisplay church role isActive'
  );

  console.log(`Found ${rows.length} deceased/transferred member(s).`);
  if (!confirm) {
    console.log('Dry run only. Re-run with --confirm to apply.');
    for (const u of rows.slice(0, 40)) {
      console.log(
        `- ${u.fullName || u.memberId || u._id} | status=${u.membershipStatus || '—'} | reason=${u.inactiveReason || '—'} | roleDisplay=${u.memberRoleDisplay || ''} | councils=${(u.councilIds || []).length}`
      );
    }
    await mongoose.disconnect();
    return;
  }

  let n = 0;
  for (const user of rows) {
    // eslint-disable-next-line no-await-in-loop
    await releaseIfLeftCongregation(user);
    // eslint-disable-next-line no-await-in-loop
    await user.save();
    n += 1;
  }
  console.log(`Released ${n} member(s).`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
