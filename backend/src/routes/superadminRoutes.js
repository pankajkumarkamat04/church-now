const express = require('express');
const { authenticate } = require('../middleware/auth');
const { requireSuperadminPanel, requireSuperadminOnly } = require('../middleware/roles');
const denominationAdminController = require('../controllers/denominationAdminController');
const { asyncHandler } = require('../utils/asyncHandler');
const {
  listChurches,
  getChurch,
  createChurch,
  updateChurch,
  deleteChurch,
  listUsers,
  listLeadershipRoster,
  getUser,
  updateUser,
  deleteUser,
  setUserStatus,
  listCouncils,
  getCouncil,
  listCouncilMembers,
  createCouncil,
  updateCouncil,
  deleteCouncil,
  createChurchAdmin,
  createSuperadminUser,
  createMemberUser,
  listPendingApprovals,
  approvePendingMember,
  rejectPendingMember,
} = require('../controllers/superadminController');
const frontendController = require('../controllers/frontendController');
const eventController = require('../controllers/eventController');
const mediaController = require('../controllers/mediaController');
const churchChangeController = require('../controllers/churchChangeController');
const paymentController = require('../controllers/paymentController');
const expenseController = require('../controllers/expenseController');
const procurementController = require('../controllers/procurementController');
const financeController = require('../controllers/financeController');
const assetController = require('../controllers/assetController');
const conferenceController = require('../controllers/conferenceController');
const mainChurchController = require('../controllers/mainChurchController');
const subChurchController = require('../controllers/subChurchController');
const pastorController = require('../controllers/pastorController');
const attendanceController = require('../controllers/attendanceController');
const serviceCouncilController = require('../controllers/serviceCouncilController');
const announcementController = require('../controllers/announcementController');
const systemSettingController = require('../controllers/systemSettingController');
const remittanceController = require('../controllers/remittanceController');
const churchLogoController = require('../controllers/churchLogoController');
const passwordAdminController = require('../controllers/passwordAdminController');
const ledgerController = require('../controllers/ledgerController');
const councilRegionController = require('../controllers/councilRegionController');
const officeRoleController = require('../controllers/officeRoleController');
const budgetController = require('../controllers/budgetController');
const globalPaymentController = require('../controllers/globalPaymentController');
const backupController = require('../controllers/backupController');

const router = express.Router();

function superadminFinanceReadOnly(_req, res) {
  res.status(403).json({
    message: 'Superadmin finance access is read-only.',
  });
}

router.use(authenticate, requireSuperadminPanel());

router.get('/denomination-admin', asyncHandler(denominationAdminController.getDenominationAdminStatus));
router.post('/denomination-admin/appoint', asyncHandler(denominationAdminController.appointDenominationAdmin));
router.delete('/denomination-admin', asyncHandler(denominationAdminController.revokeDenominationAdmin));

router.get('/churches', asyncHandler(listChurches));
router.post('/churches', asyncHandler(createChurch));
router.get('/main-churches', asyncHandler(mainChurchController.listMainChurches));
router.post('/main-churches', asyncHandler(mainChurchController.createMainChurch));
router.get('/main-churches/:id', asyncHandler(mainChurchController.getMainChurch));
router.put('/main-churches/:id', asyncHandler(mainChurchController.updateMainChurch));
router.delete('/main-churches/:id', asyncHandler(mainChurchController.deleteMainChurch));
router.get('/main-churches/:churchId/service-councils', asyncHandler(serviceCouncilController.listForMainChurch));
router.post('/main-churches/:churchId/service-councils', asyncHandler(serviceCouncilController.createForMainChurch));
router.put(
  '/main-churches/:churchId/service-councils/:serviceCouncilId',
  asyncHandler(serviceCouncilController.updateForMainChurch)
);
router.post(
  '/main-churches/:churchId/service-councils/:serviceCouncilId/services',
  asyncHandler(serviceCouncilController.addServiceToCouncil)
);
router.put(
  '/main-churches/:churchId/service-councils/:serviceCouncilId/services/:serviceId',
  asyncHandler(serviceCouncilController.updateServiceInCouncil)
);
router.delete(
  '/main-churches/:churchId/service-councils/:serviceCouncilId/services/:serviceId',
  asyncHandler(serviceCouncilController.removeServiceFromCouncil)
);
router.delete(
  '/main-churches/:churchId/service-councils/:serviceCouncilId',
  asyncHandler(serviceCouncilController.removeForMainChurch)
);
router.get('/sub-churches', asyncHandler(subChurchController.listSubChurches));
router.post('/sub-churches', asyncHandler(subChurchController.createSubChurch));
router.get('/sub-churches/:id', asyncHandler(subChurchController.getSubChurch));
router.put('/sub-churches/:id', asyncHandler(subChurchController.updateSubChurch));
router.delete('/sub-churches/:id', asyncHandler(subChurchController.deleteSubChurch));
router.get('/conferences', asyncHandler(conferenceController.listConferences));
router.get('/conferences/:conferenceId', asyncHandler(conferenceController.getConference));
router.post('/conferences', asyncHandler(conferenceController.createConference));
router.put('/conferences/:conferenceId', asyncHandler(conferenceController.updateConference));
router.patch(
  '/conferences/:conferenceId/leadership',
  asyncHandler(conferenceController.updateConferenceLeadership)
);
router.delete('/conferences/:conferenceId', asyncHandler(conferenceController.removeConference));

router.get('/media', asyncHandler(mediaController.list));
router.post('/media/upload', mediaController.upload.single('file'), asyncHandler(mediaController.uploadOne));
router.post(
  '/media/flyer-upload',
  mediaController.flyerUpload.single('file'),
  asyncHandler(mediaController.uploadOne)
);
router.post(
  '/media/announcement-upload',
  mediaController.announcementUpload.single('file'),
  asyncHandler(mediaController.uploadAnnouncementSuperadmin)
);
router.delete('/media/:fileName', asyncHandler(mediaController.remove));
router.get('/system-settings', asyncHandler(systemSettingController.getSystemSettings));
router.put('/system-settings', asyncHandler(systemSettingController.updateSystemSettings));
router.post(
  '/system-settings/logo',
  mediaController.upload.single('file'),
  asyncHandler(systemSettingController.uploadSystemLogo)
);
router.get('/announcements', asyncHandler(announcementController.listSuperadminAnnouncements));
router.post('/announcements', asyncHandler(announcementController.createSuperadminAnnouncement));
router.get('/payments/deposits', asyncHandler(paymentController.listSuperadminDepositHistory));
router.get('/payments', asyncHandler(paymentController.listSuperadminPayments));
router.get('/finance/summary', asyncHandler(financeController.getSuperadminFinanceSummary));
router.get('/finance/remittances/church', asyncHandler(remittanceController.listChurchRemittances));
router.get('/finance/remittances/church/:churchId/details', asyncHandler(remittanceController.getChurchRemittanceDetails));
router.get('/finance/remittances/history', asyncHandler(remittanceController.listRemittanceHistory));
router.get('/finance/remittances/audit', asyncHandler(remittanceController.listChurchRemittanceAudit));
router.post('/finance/remittances/church/:churchId', superadminFinanceReadOnly);
router.patch('/finance/remittances/church/entries/:entryId', superadminFinanceReadOnly);
router.delete('/finance/remittances/church/entries/:entryId', superadminFinanceReadOnly);
router.get('/finance/remittances/schools', asyncHandler(remittanceController.listSchoolRemittances));
router.get('/finance/remittances/schools/:schoolId/details', asyncHandler(remittanceController.getSchoolRemittanceDetails));
router.post('/finance/remittances/schools', superadminFinanceReadOnly);
router.patch('/finance/remittances/schools/:schoolId', superadminFinanceReadOnly);
router.post('/finance/remittances/schools/:schoolId/dues', superadminFinanceReadOnly);
router.patch('/finance/remittances/schools/dues/:dueId', superadminFinanceReadOnly);
router.delete('/finance/remittances/schools/dues/:dueId', superadminFinanceReadOnly);
router.post('/finance/remittances/schools/:schoolId/payments', superadminFinanceReadOnly);
router.delete('/finance/remittances/schools/payments/:paymentId', superadminFinanceReadOnly);
router.get('/assets', asyncHandler(assetController.listSuperadminAssets));
router.get('/expenses', asyncHandler(expenseController.listSuperadminExpenses));
router.get('/expenses/:expenseId', asyncHandler(expenseController.getSuperadminExpense));
router.post('/expenses', superadminFinanceReadOnly);
router.put('/expenses/:expenseId', superadminFinanceReadOnly);
router.post('/expenses/:expenseId/approval', superadminFinanceReadOnly);
router.delete('/expenses/:expenseId', superadminFinanceReadOnly);
router.get('/procurements', asyncHandler(procurementController.listSuperadminProcurements));
router.get('/procurements/:procurementId', asyncHandler(procurementController.getSuperadminProcurement));
router.get('/church-change-requests', asyncHandler(churchChangeController.listSuperadminChurchChangeRequests));
router.post(
  '/church-change-requests/:requestId/decision',
  asyncHandler(churchChangeController.decideChurchChangeRequest)
);
router.get('/churches/:churchId/events', asyncHandler(eventController.listSuperadmin));
router.get('/churches/:churchId/events/:eventId', asyncHandler(eventController.getSuperadmin));
router.post('/churches/:churchId/events', asyncHandler(eventController.createSuperadmin));
router.put('/churches/:churchId/events/:eventId', asyncHandler(eventController.updateSuperadmin));
router.delete('/churches/:churchId/events/:eventId', asyncHandler(eventController.removeSuperadmin));

router.post('/churches/:churchId/admins', asyncHandler(createChurchAdmin));

router.get('/churches/:id', asyncHandler(getChurch));
router.put('/churches/:id', asyncHandler(updateChurch));
router.delete('/churches/:id', asyncHandler(deleteChurch));
router.post(
  '/churches/:churchId/logo',
  mediaController.upload.single('file'),
  asyncHandler(churchLogoController.uploadChurchLogo)
);

router.get('/users', asyncHandler(listUsers));
router.get('/leadership-roster', asyncHandler(listLeadershipRoster));
router.get('/councils', asyncHandler(listCouncils));
router.get('/councils/:councilId/members', asyncHandler(listCouncilMembers));
router.get('/councils/:councilId/regions', asyncHandler(councilRegionController.listRegions));
router.post('/councils/:councilId/regions', asyncHandler(councilRegionController.createRegion));
router.get('/councils/:councilId', asyncHandler(getCouncil));
router.post('/councils', asyncHandler(createCouncil));
router.put('/councils/:councilId', asyncHandler(updateCouncil));
router.delete('/councils/:councilId', asyncHandler(deleteCouncil));
router.get('/council-regions', asyncHandler(councilRegionController.listRegions));
router.get('/council-regions/:regionId', asyncHandler(councilRegionController.getRegion));
router.put('/council-regions/:regionId', asyncHandler(councilRegionController.updateRegion));
router.delete('/council-regions/:regionId', asyncHandler(councilRegionController.deleteRegion));
router.get('/office-roles', asyncHandler(officeRoleController.listOfficeRoles));
router.post('/office-roles', asyncHandler(officeRoleController.createOfficeRole));
router.post(
  '/office-roles/ensure-council/:councilId',
  asyncHandler(officeRoleController.ensureCouncilRoles)
);
router.put('/office-roles/:roleId', asyncHandler(officeRoleController.updateOfficeRole));
router.delete('/office-roles/:roleId', asyncHandler(officeRoleController.deleteOfficeRole));
router.get('/office-assignments', asyncHandler(officeRoleController.listAssignments));
router.post('/office-assignments', asyncHandler(officeRoleController.createAssignment));
router.put('/office-assignments/:assignmentId', asyncHandler(officeRoleController.updateAssignment));
router.delete('/office-assignments/:assignmentId', asyncHandler(officeRoleController.deleteAssignment));
router.get('/pastor-members', asyncHandler(pastorController.listEligibleMembersForSuperadmin));
router.get('/pastor-members-all', asyncHandler(pastorController.listAllMembersForUpgradeForSuperadmin));
router.get('/sub-church-pastors', asyncHandler(pastorController.listSubChurchPastorsManagement));
router.get('/main-church/pastors-overview', asyncHandler(pastorController.listMainChurchPastorsOverview));
router.post('/pastors/unassign-local', asyncHandler(pastorController.unassignLocalSpiritualPastor));
router.post('/pastors/unassign', asyncHandler(pastorController.unassignPastorCompletely));
router.get('/attendance', asyncHandler(attendanceController.listMonthSuperadmin));
router.get('/attendance/:dateKey', asyncHandler(attendanceController.getDaySuperadmin));
router.put('/attendance/:dateKey', asyncHandler(attendanceController.saveDaySuperadmin));
router.get('/pastors', asyncHandler(pastorController.listPastorsForSuperadmin));
router.post('/pastors', asyncHandler(pastorController.createPastorForSuperadmin));
router.get('/pastors/:recordId', asyncHandler(pastorController.getPastorForSuperadmin));
router.put('/pastors/:recordId', asyncHandler(pastorController.updatePastorForSuperadmin));
router.post('/pastors/:recordId/toggle-active', asyncHandler(pastorController.togglePastorActiveForSuperadmin));
router.delete('/pastors/:recordId', asyncHandler(pastorController.deletePastorRecordForSuperadmin));
router.post('/members/:userId/upgrade-to-pastor', asyncHandler(pastorController.upgradeMemberToPastorForSuperadmin));
router.post('/members/:userId/grant-admin', asyncHandler(pastorController.grantAdminAccessForSuperadmin));
router.post('/members/:userId/revoke-admin', asyncHandler(pastorController.revokeAdminAccessForSuperadmin));
router.get('/pastor-terms', asyncHandler(pastorController.listSuperadminPastorTerms));
router.post('/pastor-terms/assign', asyncHandler(pastorController.assignPastorTerm));
router.post('/pastor-terms/:termId/renew', asyncHandler(pastorController.renewPastorTerm));
router.post('/pastor-terms/:termId/transfer', asyncHandler(pastorController.transferPastor));
router.delete('/pastor-terms/:termId', asyncHandler(pastorController.removeSpiritualLeader));
router.post('/members', asyncHandler(createMemberUser));
router.get('/pending-approvals', asyncHandler(listPendingApprovals));
router.patch('/members/:memberId/approve', asyncHandler(approvePendingMember));
router.patch('/members/:memberId/reject', asyncHandler(rejectPendingMember));
router.get('/users/:id', asyncHandler(getUser));
router.put('/users/:id', asyncHandler(updateUser));
router.patch('/users/:id/status', asyncHandler(setUserStatus));
router.post('/users/:id/reset-password', asyncHandler(passwordAdminController.superadminResetUserPassword));
router.delete('/users/:id', asyncHandler(deleteUser));
router.post('/users/superadmin', requireSuperadminOnly(), asyncHandler(createSuperadminUser));

router.get('/accounting/ledger', asyncHandler(ledgerController.getLedgerAccounts));
router.get('/accounting/ledger/entries', asyncHandler(ledgerController.getJournalEntries));
router.get('/accounting/ledger/cashbook-summary', asyncHandler(ledgerController.getCashBookSummary));
router.get('/accounting/ledger/:accountId', asyncHandler(ledgerController.getLedgerAccountById));
router.get('/accounting/ledger/:accountId/transactions', asyncHandler(ledgerController.getAccountTransactions));
router.post('/accounting/ledger', superadminFinanceReadOnly);
router.put('/accounting/ledger/:accountId', superadminFinanceReadOnly);
router.put('/accounting/ledger/entries/:entryId/verify', superadminFinanceReadOnly);
router.put('/accounting/ledger/entries/:entryId/reject', superadminFinanceReadOnly);

router.get('/accounting/budget', asyncHandler(budgetController.getBudgets));
router.get('/accounting/budget/summary', asyncHandler(budgetController.getBudgetSummary));
router.get('/accounting/budget/vs-actual', asyncHandler(budgetController.getBudgetVsActualReport));
router.get('/accounting/budget/:budgetId', asyncHandler(budgetController.getBudgetById));
router.post('/accounting/budget', asyncHandler(budgetController.createBudget));
router.post('/accounting/budget/consolidate', asyncHandler(budgetController.consolidateFromChurches));
router.put('/accounting/budget/:budgetId', asyncHandler(budgetController.updateBudget));
router.put('/accounting/budget/:budgetId/approve', asyncHandler(budgetController.approveBudget));
router.put('/accounting/budget/:budgetId/activate', asyncHandler(budgetController.activateBudget));
router.post('/accounting/budget/:budgetId/refresh-actuals', asyncHandler(budgetController.refreshBudgetActuals));

router.get('/accounting/global-payments/members', asyncHandler(globalPaymentController.listMembers));
router.get('/accounting/global-payments/members/:memberId', asyncHandler(globalPaymentController.getMemberFinancialSummary));
router.post('/accounting/global-payments/members/:memberId/deposit', superadminFinanceReadOnly);
router.post('/accounting/global-payments/members/:memberId/pay', superadminFinanceReadOnly);

/** System backup & restore — SUPERADMIN only (DIY NDJSON, no mongodump). */
router.get('/backups', requireSuperadminOnly(), asyncHandler(backupController.listBackups));
router.post('/backups', requireSuperadminOnly(), asyncHandler(backupController.createBackup));
router.post(
  '/backups/upload',
  requireSuperadminOnly(),
  backupController.ensureTempDir,
  backupController.upload.single('file'),
  asyncHandler(backupController.uploadBackup)
);
router.post(
  '/backups/restore-upload',
  requireSuperadminOnly(),
  backupController.ensureTempDir,
  backupController.upload.single('file'),
  asyncHandler(backupController.restoreUploaded)
);
router.get('/backups/:id', requireSuperadminOnly(), asyncHandler(backupController.getBackup));
router.get('/backups/:id/download', requireSuperadminOnly(), asyncHandler(backupController.downloadBackup));
router.delete('/backups/:id', requireSuperadminOnly(), asyncHandler(backupController.deleteBackup));
router.post('/backups/:id/restore', requireSuperadminOnly(), asyncHandler(backupController.restoreBackup));

module.exports = router;
