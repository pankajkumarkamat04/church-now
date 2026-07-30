const { Payment } = require('../models/Payment');
const Expense = require('../models/Expense');
const MemberBalanceDeposit = require('../models/MemberBalanceDeposit');
const Church = require('../models/Church');
const User = require('../models/User');
const { MEMBER_LIST_SORT } = require('../utils/memberId');
const { churchPeopleFilter } = require('../utils/churchPaymentFlow');

const MAX_TRANSACTION_ROWS = 3500;
const postedExpenseFilter = { $or: [{ approvalStage: 'POSTED' }, { approvalStatus: 'APPROVED' }] };

function resolveExpectedYearlyTithe(userExpected, churchExpected) {
  const fromUser = Number(userExpected);
  if (Number.isFinite(fromUser) && fromUser > 0) return fromUser;
  const fromChurch = Number(churchExpected);
  if (Number.isFinite(fromChurch) && fromChurch > 0) return fromChurch;
  return 0;
}

async function churchExpectedMapForIds(churchIds) {
  const ids = [...new Set((churchIds || []).map(String).filter(Boolean))];
  if (ids.length === 0) return new Map();
  const rows = await Church.find({ _id: { $in: ids } }).select('expectedYearlyTitheUsd').lean();
  return new Map(rows.map((c) => [String(c._id), Number(c.expectedYearlyTitheUsd) || 0]));
}

function mapPaymentRow(p, churchLabel, churchExpectedById) {
  const breakdown = Array.isArray(p.paymentLines)
    ? p.paymentLines
        .map((line) => [line.paymentType, line.amount])
        .filter(([, v]) => Number(v) > 0)
    : [];
  const option = breakdown.length === 1 ? String(breakdown[0][0] || 'PAYMENT').toUpperCase() : 'PAYMENT';
  const type = breakdown.length > 1 ? 'Combined payment' : option.charAt(0) + option.slice(1).toLowerCase();
  const breakdownText =
    breakdown.length > 0
      ? breakdown.map(([k, v]) => `${k}:${Number(v).toFixed(2)}`).join(', ')
      : '';
  const churchId = p.church
    ? String(typeof p.church === 'object' && p.church._id ? p.church._id : p.church)
    : null;
  const churchExpected = churchId && churchExpectedById ? churchExpectedById.get(churchId) || 0 : 0;
  const userExpected = p.user && typeof p.user === 'object' ? p.user.expectedYearlyTitheUsd : 0;
  return {
    id: `payment-${p._id}`,
    kind: 'PAYMENT',
    paymentType: type,
    paymentWay: p.source || '—',
    /** Per-option USD amounts — used for congregation income matrices / reports */
    paymentLineBreakdown:
      breakdown.length > 0
        ? breakdown.map(([pt, amt]) => ({
            paymentType: String(pt || '').toUpperCase(),
            amount: Number(amt) || 0,
          }))
        : null,
    amount: Number(p.amount || 0),
    currency: 'USD',
    displayCurrency: String(p.displayCurrency || 'USD').toUpperCase(),
    fxUsdPerUnit: p.fxUsdPerUnit != null ? Number(p.fxUsdPerUnit) : null,
    amountDisplayTotal: p.amountDisplayTotal != null ? Number(p.amountDisplayTotal) : null,
    date: p.paidAt ? new Date(p.paidAt).toISOString() : null,
    party: (p.user && p.user.fullName) || (p.user && p.user.email) || p.donorName || p.donorEmail || '—',
    partyUserId: p.user && p.user._id ? String(p.user._id) : null,
    expectedYearlyTitheUsd: resolveExpectedYearlyTithe(userExpected, churchExpected),
    description: (p.note && String(p.note).trim()) || breakdownText || `${type} payment`,
    status: breakdown.length > 1 ? 'COMBINED' : option,
    reference: String(p._id),
    receiptNumber: p.receiptNumber ? String(p.receiptNumber) : null,
    paymentMethod: p.paymentMethod ? String(p.paymentMethod) : null,
    churchId,
    churchName: churchLabel || (p.church && p.church.name) || null,
  };
}

function mapExpenseRow(e, churchLabel) {
  return {
    id: `expense-${e._id}`,
    kind: 'EXPENSE',
    paymentType: 'Expense',
    paymentWay: e.category ? String(e.category) : 'General',
    amount: Number(e.amount || 0),
    currency: 'USD',
    displayCurrency: String(e.displayCurrency || 'USD').toUpperCase(),
    fxUsdPerUnit: e.fxUsdPerUnit != null ? Number(e.fxUsdPerUnit) : null,
    amountDisplayTotal: e.amountDisplayTotal != null ? Number(e.amountDisplayTotal) : null,
    date: e.expenseDate ? new Date(e.expenseDate).toISOString() : null,
    party: e.title || 'Church',
    description: e.description ? String(e.description).slice(0, 200) : e.title,
    status: e.category || '—',
    reference: String(e._id),
    receiptNumber: e.receiptNumber ? String(e.receiptNumber) : null,
    churchId: e.church ? String(e.church) : null,
    churchName: churchLabel || (e.church && e.church.name) || null,
  };
}

function mapDepositRow(d, churchLabel) {
  return {
    id: `deposit-${d._id}`,
    kind: 'DEPOSIT',
    paymentType: 'Wallet deposit',
    paymentWay: d.paymentMethod ? String(d.paymentMethod) : 'Cash',
    amount: Number(d.amount || 0),
    currency: 'USD',
    displayCurrency: String(d.displayCurrency || 'USD').toUpperCase(),
    fxUsdPerUnit: d.fxUsdPerUnit != null ? Number(d.fxUsdPerUnit) : null,
    amountDisplayTotal: d.amountDisplay != null ? Number(d.amountDisplay) : null,
    date: d.depositedAt ? new Date(d.depositedAt).toISOString() : null,
    party: (d.member && d.member.fullName) || (d.member && d.member.email) || '—',
    description: 'Treasurer wallet deposit',
    status: 'DEPOSIT',
    reference: String(d._id),
    receiptNumber: d.receiptNumber ? String(d.receiptNumber) : null,
    churchId: d.church ? String(d.church) : null,
    churchName: churchLabel || (d.church && d.church.name) || null,
  };
}

function filterKinds(rows, kindsParam) {
  if (!kindsParam || !String(kindsParam).trim()) return rows;
  const set = new Set(
    String(kindsParam)
      .split(',')
      .map((k) => k.trim().toUpperCase())
      .filter(Boolean)
  );
  if (set.size === 0) return rows;
  return rows.filter((r) => set.has(r.kind));
}

async function buildTransactionRowsForChurch(churchId, fromStr, toStr, kindsParam) {
  const payQ = { church: churchId, ...buildDateRange('paidAt', fromStr, toStr) };
  const expQ = { church: churchId, ...postedExpenseFilter, ...buildDateRange('expenseDate', fromStr, toStr) };
  const depQ = { church: churchId, ...buildDateRange('depositedAt', fromStr, toStr) };

  const [payments, exps, deposits] = await Promise.all([
    Payment.find(payQ)
      .populate('user', 'fullName email expectedYearlyTitheUsd')
      .select(
        'amount currency displayCurrency fxUsdPerUnit amountDisplayTotal paidAt paymentLines note user church source donorName donorEmail paymentMethod receiptNumber'
      )
      .lean(),
    Expense.find(expQ)
      .select(
        'title amount currency displayCurrency fxUsdPerUnit amountDisplayTotal expenseDate category description church receiptNumber'
      )
      .lean(),
    MemberBalanceDeposit.find(depQ)
      .populate('member', 'fullName email')
      .select('amount currency displayCurrency fxUsdPerUnit amountDisplay depositedAt member church paymentMethod receiptNumber')
      .lean(),
  ]);

  const churchExpectedById = await churchExpectedMapForIds([
    churchId,
    ...payments.map((p) => (p.church ? String(p.church) : '')),
  ]);

  const rows = [];
  for (const p of payments) rows.push(mapPaymentRow(p, null, churchExpectedById));
  for (const e of exps) rows.push(mapExpenseRow(e, null));
  for (const d of deposits) rows.push(mapDepositRow(d, null));

  rows.sort((a, b) => {
    const ta = a.date ? new Date(a.date).getTime() : 0;
    const tb = b.date ? new Date(b.date).getTime() : 0;
    return tb - ta;
  });

  const filtered = filterKinds(rows, kindsParam);
  const total = filtered.length;
  const truncated = total > MAX_TRANSACTION_ROWS;
  const out = truncated ? filtered.slice(0, MAX_TRANSACTION_ROWS) : filtered;
  return { transactions: out, transactionMeta: { total, returned: out.length, truncated } };
}

async function buildTransactionRowsAllChurches(fromStr, toStr, kindsParam) {
  const payQ = { ...buildDateRange('paidAt', fromStr, toStr) };
  const expQ = { ...postedExpenseFilter, ...buildDateRange('expenseDate', fromStr, toStr) };
  const depQ = { ...buildDateRange('depositedAt', fromStr, toStr) };

  const [payments, exps, deposits] = await Promise.all([
    Payment.find(payQ)
      .populate('user', 'fullName email expectedYearlyTitheUsd')
      .populate('church', 'name expectedYearlyTitheUsd')
      .select(
        'amount currency displayCurrency fxUsdPerUnit amountDisplayTotal paidAt paymentLines note user church source donorName donorEmail paymentMethod receiptNumber'
      )
      .lean(),
    Expense.find(expQ)
      .populate('church', 'name')
      .select(
        'title amount currency displayCurrency fxUsdPerUnit amountDisplayTotal expenseDate category description church receiptNumber'
      )
      .lean(),
    MemberBalanceDeposit.find(depQ)
      .populate('member', 'fullName email')
      .populate('church', 'name')
      .select('amount currency displayCurrency fxUsdPerUnit amountDisplay depositedAt member church paymentMethod receiptNumber')
      .lean(),
  ]);

  const churchExpectedById = new Map();
  for (const p of payments) {
    if (p.church && typeof p.church === 'object' && p.church._id) {
      churchExpectedById.set(String(p.church._id), Number(p.church.expectedYearlyTitheUsd) || 0);
    }
  }

  const rows = [];
  for (const p of payments) {
    const name = p.church && p.church.name;
    rows.push(mapPaymentRow(p, name, churchExpectedById));
  }
  for (const e of exps) {
    const name = e.church && e.church.name;
    rows.push(mapExpenseRow(e, name));
  }
  for (const d of deposits) {
    const name = d.church && d.church.name;
    rows.push(mapDepositRow(d, name));
  }

  rows.sort((a, b) => {
    const ta = a.date ? new Date(a.date).getTime() : 0;
    const tb = b.date ? new Date(b.date).getTime() : 0;
    return tb - ta;
  });

  const filtered = filterKinds(rows, kindsParam);
  const total = filtered.length;
  const truncated = total > MAX_TRANSACTION_ROWS;
  const out = truncated ? filtered.slice(0, MAX_TRANSACTION_ROWS) : filtered;
  return { transactions: out, transactionMeta: { total, returned: out.length, truncated } };
}

function churchId(req) {
  return req.user?.church;
}

function buildDateRange(field, fromStr, toStr) {
  if (!fromStr && !toStr) return {};
  const range = {};
  if (fromStr) range.$gte = new Date(fromStr);
  if (toStr) {
    const t = new Date(toStr);
    t.setHours(23, 59, 59, 999);
    range.$lte = t;
  }
  return Object.keys(range).length ? { [field]: range } : {};
}

function ensureUsdBucket(buckets) {
  if (!buckets.USD) {
    buckets.USD = {
      payments: 0,
      expenses: 0,
    };
  }
}

function addTotals(buckets) {
  const byCurrency = {};
  for (const [cur, v] of Object.entries(buckets)) {
    const income = v.payments;
    const net = income - v.expenses;
    byCurrency[cur] = {
      ...v,
      incomeTotal: income,
      net,
    };
  }
  return byCurrency;
}

/**
 * Active congregation people for Income-by-payer seeding (single-church reports).
 * Sorted by memberId so zero-payment rows still appear in ID order.
 */
async function buildMemberRosterForChurch(churchId) {
  const church = await Church.findById(churchId).select('name expectedYearlyTitheUsd').lean();
  const churchExpected = Number(church?.expectedYearlyTitheUsd) || 0;
  const churchName = church?.name || null;
  const rows = await User.find({ ...churchPeopleFilter(churchId), isActive: true })
    .sort(MEMBER_LIST_SORT)
    .select('fullName email memberId expectedYearlyTitheUsd')
    .lean();
  return rows.map((u) => ({
    userId: String(u._id),
    memberId: u.memberId ? String(u.memberId) : '',
    fullName: String(u.fullName || u.email || '—').trim() || '—',
    expectedYearlyTitheUsd: resolveExpectedYearlyTithe(u.expectedYearlyTitheUsd, churchExpected),
    churchId: String(churchId),
    churchName,
  }));
}

async function aggregateForChurch(churchId, fromStr, toStr) {
  const payQ = { church: churchId, ...buildDateRange('paidAt', fromStr, toStr) };
  const expQ = { church: churchId, ...postedExpenseFilter, ...buildDateRange('expenseDate', fromStr, toStr) };

  const [payments, exps, payC, expC] = await Promise.all([
    Payment.find(payQ).select('amount'),
    Expense.find(expQ).select('amount'),
    Payment.countDocuments(payQ),
    Expense.countDocuments(expQ),
  ]);

  const buckets = {};
  for (const p of payments) {
    ensureUsdBucket(buckets);
    buckets.USD.payments += Number(p.amount || 0);
  }
  for (const e of exps) {
    ensureUsdBucket(buckets);
    buckets.USD.expenses += Number(e.amount || 0);
  }

  return {
    byCurrency: addTotals(buckets),
    counts: {
      payments: payC,
      expenses: expC,
    },
  };
}

async function getAdminFinanceSummary(req, res) {
  const cid = churchId(req);
  if (!cid) return res.status(400).json({ message: 'No church assigned' });
  const { from, to, kinds } = req.query;
  const [data, tx, memberRoster] = await Promise.all([
    aggregateForChurch(cid, from, to),
    buildTransactionRowsForChurch(cid, from, to, kinds),
    buildMemberRosterForChurch(cid),
  ]);
  return res.json({
    churchId: String(cid),
    from: from || null,
    to: to || null,
    memberRoster,
    ...data,
    ...tx,
  });
}

async function getSuperadminFinanceSummary(req, res) {
  const { churchId, from, to, kinds } = req.query;
  if (churchId) {
    const id = String(churchId).trim();
    const [data, tx, memberRoster] = await Promise.all([
      aggregateForChurch(id, from, to),
      buildTransactionRowsForChurch(id, from, to, kinds),
      buildMemberRosterForChurch(id),
    ]);
    return res.json({
      churchId: id,
      from: from || null,
      to: to || null,
      memberRoster,
      ...data,
      ...tx,
    });
  }

  const payQ = { ...buildDateRange('paidAt', from, to) };
  const expQ = { ...postedExpenseFilter, ...buildDateRange('expenseDate', from, to) };

  const [
    payments,
    exps,
    payC,
    expC,
    tx,
  ] = await Promise.all([
    Payment.find(payQ).select('amount'),
    Expense.find(expQ).select('amount'),
    Payment.countDocuments(payQ),
    Expense.countDocuments(expQ),
    buildTransactionRowsAllChurches(from, to, kinds),
  ]);

  const buckets = {};
  for (const p of payments) {
    ensureUsdBucket(buckets);
    buckets.USD.payments += Number(p.amount || 0);
  }
  for (const e of exps) {
    ensureUsdBucket(buckets);
    buckets.USD.expenses += Number(e.amount || 0);
  }

  const incomeByChurchRaw = await Payment.aggregate([
    { $match: payQ },
    {
      $group: {
        _id: '$church',
        totalIncome: { $sum: '$amount' },
      },
    },
    { $sort: { totalIncome: -1 } },
  ]);
  const churchIds = incomeByChurchRaw.map((row) => row._id).filter(Boolean);
  const churchRows = await Church.find({ _id: { $in: churchIds } }).select('name').lean();
  const churchNameById = new Map(churchRows.map((c) => [String(c._id), c.name || 'Unnamed church']));
  const incomeByChurch = incomeByChurchRaw.map((row) => ({
    churchId: row._id ? String(row._id) : null,
    churchName: row._id ? churchNameById.get(String(row._id)) || 'Unknown church' : 'Unknown church',
    totalIncome: Number(row.totalIncome || 0),
  }));

  return res.json({
    churchId: null,
    from: from || null,
    to: to || null,
    byCurrency: addTotals(buckets),
    counts: {
      payments: payC,
      expenses: expC,
    },
    incomeByChurch,
    ...tx,
  });
}

module.exports = {
  getAdminFinanceSummary,
  getSuperadminFinanceSummary,
};
