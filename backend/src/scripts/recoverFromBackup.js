/**
 * One-shot recovery: restore the newest full backup when the DB has no users.
 *   node src/scripts/recoverFromBackup.js
 */
require('dotenv').config();
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const backupService = require('../services/backupService');

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('MONGODB_URI is not set');
    process.exit(1);
  }
  await mongoose.connect(uri);

  const dir = backupService.backupsDir();
  const files = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.ucczbak'))
    .map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs }))
    .sort((a, b) => b.t - a.t);

  // Prefer the largest backup (full data), not a tiny post-wipe safety copy.
  const preferred =
    files
      .map((f) => ({ ...f, size: fs.statSync(path.join(dir, f.n)).size }))
      .sort((a, b) => b.size - a.size)[0] || null;

  if (!preferred) {
    console.error('No .ucczbak files in', dir);
    process.exit(1);
  }

  const filePath = path.join(dir, preferred.n);
  console.log('Restoring from', preferred.n, `(${preferred.size} bytes)`);
  const result = await backupService.restoreFromFile(filePath, { safetyBackup: false });
  console.log(JSON.stringify(result, null, 2));
  console.log(
    '\nIf passwords were missing from the backup, accounts use temporary password:',
    process.env.RESTORE_DEFAULT_PASSWORD || 'RestoreTemp1!'
  );
  console.log('Sign in as a SUPERADMIN from that backup, then create a fresh backup (passwords will be included).');
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
