/**
 * Explicit list of Mongoose models included in system backups.
 * Uses existing mongoose models only — no mongodump / mongoexport.
 */

require('../models/Announcement');
require('../models/Asset');
require('../models/AttendanceSession');
require('../models/Budget');
require('../models/Church');
require('../models/ChurchChangeRequest');
require('../models/ChurchPaymentType');
require('../models/ChurchRemittance');
require('../models/ChurchRemittanceAudit');
require('../models/Conference');
require('../models/CouncilRegion');
require('../models/Event');
require('../models/Expense');
require('../models/GlobalCouncil');
require('../models/JournalEntry');
require('../models/LedgerAccount');
require('../models/MemberBalanceDeposit');
require('../models/OfficeAssignment');
require('../models/OfficeRoleDefinition');
require('../models/PastorRecord');
require('../models/PastorTerm');
const { Payment } = require('../models/Payment');
require('../models/Procurement');
require('../models/SchoolProfile');
require('../models/SchoolRemittanceDue');
require('../models/SchoolRemittancePayment');
require('../models/SchoolRemittanceSchool');
require('../models/SystemSetting');
require('../models/TransactionDeletionRequest');
require('../models/User');

const mongoose = require('mongoose');

/** Stable keys used in backup files (not necessarily Mongo collection names). */
const BACKUP_MODEL_KEYS = [
  'SystemSetting',
  'Conference',
  'Church',
  'GlobalCouncil',
  'CouncilRegion',
  'User',
  'ChurchPaymentType',
  'OfficeRoleDefinition',
  'OfficeAssignment',
  'PastorRecord',
  'PastorTerm',
  'Payment',
  'MemberBalanceDeposit',
  'Expense',
  'Budget',
  'LedgerAccount',
  'JournalEntry',
  'Asset',
  'Procurement',
  'Event',
  'Announcement',
  'AttendanceSession',
  'ChurchChangeRequest',
  'ChurchRemittance',
  'ChurchRemittanceAudit',
  'SchoolProfile',
  'SchoolRemittanceSchool',
  'SchoolRemittanceDue',
  'SchoolRemittancePayment',
  'TransactionDeletionRequest',
];

function getModelByKey(key) {
  if (key === 'Payment') return Payment;
  if (!mongoose.models[key]) {
    throw new Error(`Backup registry missing model: ${key}`);
  }
  return mongoose.models[key];
}

function getBackupTargets() {
  return BACKUP_MODEL_KEYS.map((key) => {
    const model = getModelByKey(key);
    return {
      key,
      model,
      collectionName: model.collection.name,
    };
  });
}

module.exports = {
  BACKUP_MODEL_KEYS,
  getBackupTargets,
  getModelByKey,
};
