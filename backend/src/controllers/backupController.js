const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const multer = require('multer');
const backupService = require('../services/backupService');

const upload = multer({
  dest: path.join(process.cwd(), 'uploads', 'backup-temp'),
  limits: { fileSize: 512 * 1024 * 1024 }, // 512 MB
  fileFilter: (_req, file, cb) => {
    const name = String(file.originalname || '').toLowerCase();
    if (name.endsWith('.ucczbak') || name.endsWith('.json') || name.endsWith('.ndjson')) {
      return cb(null, true);
    }
    cb(new Error('Upload a .ucczbak backup file'));
  },
});

async function ensureTempDir(_req, _res, next) {
  try {
    await fsp.mkdir(path.join(process.cwd(), 'uploads', 'backup-temp'), { recursive: true });
    next();
  } catch (err) {
    next(err);
  }
}

async function listBackups(_req, res) {
  const backups = await backupService.listBackups();
  return res.json({
    format: backupService.FORMAT,
    version: backupService.VERSION,
    backups,
  });
}

async function createBackup(req, res) {
  const label = req.body?.label ? String(req.body.label).trim() : '';
  const result = await backupService.createBackup({ label: label || null });
  return res.status(201).json(result);
}

async function getBackup(req, res) {
  const meta = await backupService.getBackupMeta(req.params.id);
  return res.json(meta);
}

async function downloadBackup(req, res) {
  const meta = await backupService.getBackupMeta(req.params.id);
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Content-Disposition', `attachment; filename="${meta.filename}"`);
  res.setHeader('Content-Length', String(meta.sizeBytes));
  const stream = fs.createReadStream(meta.path);
  stream.on('error', (err) => {
    if (!res.headersSent) {
      res.status(500).json({ message: err.message || 'Failed to download backup' });
    } else {
      res.destroy(err);
    }
  });
  stream.pipe(res);
}

async function deleteBackup(req, res) {
  const result = await backupService.deleteBackup(req.params.id);
  return res.json(result);
}

async function restoreBackup(req, res) {
  const confirm = String(req.body?.confirm || '').trim();
  if (confirm !== 'RESTORE') {
    return res.status(400).json({
      message: 'Type RESTORE in the confirm field to proceed. This replaces database data.',
    });
  }
  const safetyBackup = req.body?.safetyBackup !== false;
  const result = await backupService.restoreBackupById(req.params.id, { safetyBackup });
  return res.json(result);
}

async function uploadBackup(req, res) {
  if (!req.file?.path) {
    return res.status(400).json({ message: 'Backup file is required' });
  }
  try {
    const saved = await backupService.saveUploadedBackup(req.file.path, req.file.originalname);
    return res.status(201).json(saved);
  } catch (err) {
    await fsp.unlink(req.file.path).catch(() => {});
    throw err;
  }
}

async function restoreUploaded(req, res) {
  const confirm = String(req.body?.confirm || '').trim();
  if (confirm !== 'RESTORE') {
    if (req.file?.path) await fsp.unlink(req.file.path).catch(() => {});
    return res.status(400).json({
      message: 'Type RESTORE in the confirm field to proceed. This replaces database data.',
    });
  }
  if (!req.file?.path) {
    return res.status(400).json({ message: 'Backup file is required' });
  }
  const safetyBackup = String(req.body?.safetyBackup || 'true') !== 'false';
  try {
    const saved = await backupService.saveUploadedBackup(req.file.path, req.file.originalname);
    const result = await backupService.restoreBackupById(saved.id, { safetyBackup });
    return res.json({ uploaded: saved, ...result });
  } catch (err) {
    await fsp.unlink(req.file.path).catch(() => {});
    throw err;
  }
}

module.exports = {
  upload,
  ensureTempDir,
  listBackups,
  createBackup,
  getBackup,
  downloadBackup,
  deleteBackup,
  restoreBackup,
  uploadBackup,
  restoreUploaded,
};
