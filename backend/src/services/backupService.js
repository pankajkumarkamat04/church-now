/**
 * DIY database backup / restore using Mongoose only.
 * Format: NDJSON (.ucczbak) — no mongodump, mongoexport, or extra Mongo packages.
 */

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const readline = require('readline');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { getBackupTargets, getModelByKey } = require('../utils/backupRegistry');

const FORMAT = 'uccz-backup';
const VERSION = 1;
/** Always under backend/backups — independent of process.cwd(). */
const BACKUPS_DIR = path.join(__dirname, '..', '..', 'backups');
const BATCH_SIZE = 250;
/** Used when restoring older backups that omitted password hashes. */
const FALLBACK_PASSWORD = process.env.RESTORE_DEFAULT_PASSWORD || 'RestoreTemp1!';
let fallbackPasswordHashPromise = null;

function getFallbackPasswordHash() {
  if (!fallbackPasswordHashPromise) {
    fallbackPasswordHashPromise = bcrypt.hash(FALLBACK_PASSWORD, 12);
  }
  return fallbackPasswordHashPromise;
}

function backupsDir() {
  return BACKUPS_DIR;
}

function isObjectIdLike(value) {
  return (
    value != null &&
    typeof value === 'object' &&
    (value._bsontype === 'ObjectId' ||
      value.constructor?.name === 'ObjectId' ||
      (typeof value.toHexString === 'function' && typeof value.getTimestamp === 'function'))
  );
}

function serializeValue(value) {
  if (value == null) return value;
  if (value instanceof Date) return { $date: value.toISOString() };
  if (isObjectIdLike(value)) return { $oid: String(value) };
  if (typeof Buffer !== 'undefined' && Buffer.isBuffer(value)) {
    return { $binary: value.toString('base64') };
  }
  if (Array.isArray(value)) return value.map(serializeValue);
  if (typeof value === 'object') {
    if (value._bsontype === 'Decimal128' || value.constructor?.name === 'Decimal128') {
      return { $decimal: String(value) };
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === '__v') continue;
      out[k] = serializeValue(v);
    }
    return out;
  }
  return value;
}

function reviveValue(value) {
  if (value == null) return value;
  if (Array.isArray(value)) return value.map(reviveValue);
  if (typeof value === 'object') {
    if (Object.prototype.hasOwnProperty.call(value, '$oid')) {
      return new mongoose.Types.ObjectId(String(value.$oid));
    }
    if (Object.prototype.hasOwnProperty.call(value, '$date')) {
      return new Date(value.$date);
    }
    if (Object.prototype.hasOwnProperty.call(value, '$binary')) {
      return Buffer.from(String(value.$binary), 'base64');
    }
    if (Object.prototype.hasOwnProperty.call(value, '$decimal')) {
      return mongoose.Types.Decimal128.fromString(String(value.$decimal));
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = reviveValue(v);
    return out;
  }
  return value;
}

async function ensureBackupsDir() {
  await fsp.mkdir(BACKUPS_DIR, { recursive: true });
}

function stampId() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `backup-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function backupFilePath(id) {
  const raw = String(id || '').trim();
  // Only allow safe path segments (no traversal).
  if (!raw || raw.includes('..') || raw.includes('/') || raw.includes('\\') || raw.includes('\0')) {
    const err = new Error('Invalid backup id');
    err.statusCode = 400;
    throw err;
  }
  const safe = raw.replace(/[^a-zA-Z0-9._-]/g, '');
  if (!safe || safe !== raw) {
    const err = new Error('Invalid backup id');
    err.statusCode = 400;
    throw err;
  }
  return path.join(BACKUPS_DIR, `${safe}.ucczbak`);
}

/**
 * Create a full-system NDJSON backup file on disk.
 */
async function createBackup({ label } = {}) {
  await ensureBackupsDir();
  const id = stampId();
  const filePath = backupFilePath(id);
  const targets = getBackupTargets();
  const counts = {};
  const createdAt = new Date().toISOString();

  await new Promise((resolve, reject) => {
    const ws = fs.createWriteStream(filePath, { encoding: 'utf8' });
    ws.on('error', reject);
    ws.on('finish', resolve);

    const writeLine = (obj) => {
      ws.write(`${JSON.stringify(obj)}\n`);
    };

    (async () => {
      try {
        writeLine({
          type: 'manifest',
          format: FORMAT,
          version: VERSION,
          id,
          label: label ? String(label).slice(0, 120) : null,
          createdAt,
          collections: targets.map((t) => t.key),
        });

        for (const { key, model } of targets) {
          let count = 0;
          // User.password is select:false — must include it or restore cannot recreate accounts.
          let query = model.find({});
          if (key === 'User') query = query.select('+password');
          const cursor = query.lean().cursor({ batchSize: BATCH_SIZE });
          for await (const doc of cursor) {
            writeLine({ type: 'doc', c: key, d: serializeValue(doc) });
            count += 1;
          }
          counts[key] = count;
        }

        writeLine({ type: 'end', counts, createdAt });
        ws.end();
      } catch (err) {
        ws.destroy();
        reject(err);
      }
    })();
  });

  const stat = await fsp.stat(filePath);
  return {
    id,
    filename: `${id}.ucczbak`,
    label: label ? String(label).slice(0, 120) : null,
    createdAt,
    sizeBytes: stat.size,
    counts,
    totalDocuments: Object.values(counts).reduce((a, b) => a + b, 0),
  };
}

async function listBackups() {
  await ensureBackupsDir();
  const names = await fsp.readdir(BACKUPS_DIR);
  const rows = [];
  for (const name of names) {
    if (!name.endsWith('.ucczbak')) continue;
    // Filename is the source of truth for id (manifest may still have an older id after upload).
    const id = name.replace(/\.ucczbak$/, '');
    const filePath = path.join(BACKUPS_DIR, name);
    const stat = await fsp.stat(filePath);
    let label = null;
    let createdAt = stat.mtime.toISOString();
    let sourceId = null;
    try {
      const first = await readFirstManifest(filePath);
      if (first) {
        label = first.label || null;
        createdAt = first.createdAt || createdAt;
        sourceId = first.id || null;
      }
    } catch {
      // ignore unreadable files
    }
    rows.push({
      id,
      sourceId,
      filename: name,
      label,
      createdAt,
      sizeBytes: stat.size,
    });
  }
  rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return rows;
}

async function readFirstManifest(filePath) {
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const obj = JSON.parse(trimmed);
      if (obj.type === 'manifest') return obj;
      break;
    }
  } finally {
    rl.close();
    stream.destroy();
  }
  return null;
}

async function getBackupMeta(id) {
  const filePath = backupFilePath(id);
  try {
    await fsp.access(filePath);
  } catch {
    const err = new Error('Backup not found');
    err.statusCode = 404;
    throw err;
  }
  const stat = await fsp.stat(filePath);
  const manifest = await readFirstManifest(filePath);
  return {
    id,
    filename: `${id}.ucczbak`,
    label: manifest?.label || null,
    createdAt: manifest?.createdAt || stat.mtime.toISOString(),
    sizeBytes: stat.size,
    path: filePath,
  };
}

async function deleteBackup(id) {
  const filePath = backupFilePath(id);
  try {
    await fsp.unlink(filePath);
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      const err = new Error('Backup not found');
      err.statusCode = 404;
      throw err;
    }
    throw e;
  }
  return { ok: true, id };
}

async function insertBatch(model, docs) {
  if (!docs.length) return;
  try {
    await model.insertMany(docs, { ordered: false });
  } catch (err) {
    // Ignore duplicate key noise when ordered:false; rethrow other failures
    if (err && err.writeErrors && err.writeErrors.length && err.insertedDocs) {
      return;
    }
    if (err && err.code === 11000) return;
    throw err;
  }
}

/**
 * Restore from an on-disk .ucczbak path.
 * Replaces data in collections present in the backup (deleteMany then insert).
 * Streams the file so documents are not all held in memory at once.
 * Snapshots SUPERADMIN accounts first so a failed/partial restore cannot lock you out.
 */
async function restoreFromFile(filePath, { safetyBackup = true } = {}) {
  let safety = null;
  if (safetyBackup) {
    safety = await createBackup({ label: 'auto-before-restore' });
  }

  const manifest = await readFirstManifest(filePath);
  if (!manifest || manifest.format !== FORMAT) {
    const err = new Error('Backup file missing or invalid manifest');
    err.statusCode = 400;
    throw err;
  }
  if (Number(manifest.version) !== VERSION) {
    const err = new Error(`Unsupported backup version: ${manifest.version}`);
    err.statusCode = 400;
    throw err;
  }

  const User = getModelByKey('User');
  const superadminSnapshot = await User.find({ role: 'SUPERADMIN' }).select('+password').lean();

  const keys = Array.isArray(manifest.collections) ? manifest.collections : [];
  // Wipe non-user collections first; wipe users last so a crash mid-wipe is less likely to lock out.
  const wipeOrder = [...keys.filter((k) => k !== 'User'), ...(keys.includes('User') ? ['User'] : [])];
  for (const key of wipeOrder) {
    try {
      const model = getModelByKey(key);
      await model.deleteMany({});
    } catch {
      // skip unknown models
    }
  }

  const restored = {};
  const buffers = new Map();
  let endCounts = null;

  const flush = async (key) => {
    const buf = buffers.get(key);
    if (!buf || !buf.length) return;
    let model;
    try {
      model = getModelByKey(key);
    } catch {
      buffers.set(key, []);
      return;
    }
    const chunk = buf.splice(0, buf.length);
    if (key === 'User') {
      const fallbackHash = await getFallbackPasswordHash();
      for (const doc of chunk) {
        if (!doc) continue;
        if (doc.role === 'SUPERADMIN') doc.isActive = true;
        if (!doc.password) doc.password = fallbackHash;
      }
    }
    await insertBatch(model, chunk);
    restored[key] = (restored[key] || 0) + chunk.length;
  };

  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });

  try {
    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let row;
      try {
        row = JSON.parse(trimmed);
      } catch {
        const err = new Error('Backup file is corrupt (invalid JSON line)');
        err.statusCode = 400;
        throw err;
      }

      if (row.type === 'doc') {
        const key = String(row.c || '');
        if (!key) continue;
        if (!buffers.has(key)) buffers.set(key, []);
        buffers.get(key).push(reviveValue(row.d));
        if (buffers.get(key).length >= BATCH_SIZE) {
          await flush(key);
        }
        continue;
      }

      if (row.type === 'end') {
        endCounts = row.counts || null;
      }
    }

    for (const key of buffers.keys()) {
      await flush(key);
    }
  } catch (err) {
    // If restore failed after wiping users, put SUPERADMINs back so the system stays reachable.
    const remaining = await User.countDocuments({ role: 'SUPERADMIN' });
    if (remaining === 0 && superadminSnapshot.length > 0) {
      await insertBatch(
        User,
        superadminSnapshot.map((u) => {
          const copy = { ...u, isActive: true };
          return copy;
        })
      );
    }
    throw err;
  }

  const superadminCount = await User.countDocuments({ role: 'SUPERADMIN' });
  if (superadminCount === 0 && superadminSnapshot.length > 0) {
    await insertBatch(
      User,
      superadminSnapshot.map((u) => ({ ...u, isActive: true }))
    );
    restored.User = (restored.User || 0) + superadminSnapshot.length;
  }

  return {
    ok: true,
    restored,
    totalDocuments: Object.values(restored).reduce((a, b) => a + b, 0),
    safetyBackup: safety,
    sourceManifest: {
      id: manifest.id || null,
      createdAt: manifest.createdAt || null,
      label: manifest.label || null,
      endCounts,
    },
  };
}

async function restoreBackupById(id, options) {
  const meta = await getBackupMeta(id);
  return restoreFromFile(meta.path, options);
}

async function saveUploadedBackup(tempPath, originalName) {
  await ensureBackupsDir();
  const base = String(originalName || 'upload')
    .replace(/\.ucczbak$/i, '')
    .replace(/[^a-zA-Z0-9._-]/g, '-')
    .slice(0, 80);
  const id = `${stampId()}-upload-${base || 'file'}`.slice(0, 120);
  const dest = backupFilePath(id);
  await fsp.rename(tempPath, dest);
  const manifest = await readFirstManifest(dest);
  if (!manifest || manifest.format !== FORMAT) {
    await fsp.unlink(dest).catch(() => {});
    const err = new Error('Uploaded file is not a valid UCCZ backup');
    err.statusCode = 400;
    throw err;
  }
  const stat = await fsp.stat(dest);
  return {
    id,
    filename: `${id}.ucczbak`,
    label: manifest.label || originalName || null,
    createdAt: manifest.createdAt || stat.mtime.toISOString(),
    sizeBytes: stat.size,
  };
}

module.exports = {
  FORMAT,
  VERSION,
  backupsDir,
  createBackup,
  listBackups,
  getBackupMeta,
  deleteBackup,
  restoreFromFile,
  restoreBackupById,
  saveUploadedBackup,
  backupFilePath,
  serializeValue,
  reviveValue,
};
