'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileDown, Loader2, Table2 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useSystemSettings } from '@/contexts/SystemSettingsContext';
import {
  churchToReportBranding,
  systemToReportBranding,
  type ChurchBrandingSource,
} from '@/lib/reportBranding';
import { FinanceSectionNav } from '@/components/finance/FinanceSectionNav';
import {
  DISPLAY_CURRENCY_OPTIONS,
  type DisplayCurrency,
  fetchPublicCurrencyRates,
  normalizeDisplayCurrencyInput,
  type PublicCurrencyRates,
  usdToDisplayAmount,
} from '@/lib/currency';
import { labelForPaymentType, PAYMENT_OPTION_LABELS, PAYMENT_OPTIONS } from '@/lib/payments';
import { paymentTypeLabelsMap, useAdminPaymentTypes } from '@/lib/paymentTypes';
import {
  downloadFinanceReportPdf,
  downloadFinanceReportSpreadsheet,
  type FinanceReportExportInput,
} from '@/lib/financeReportExport';
import type { FinanceTx } from '@/lib/financeTypes';
import { Pagination } from '@/components/ui/Pagination';
import {
  daysBetweenIsoDates,
  daysInDateRange,
  expectedTitheForPeriod,
  titheActivityLabel,
  titheActivityStatus,
} from '@/lib/titheActivity';

export type { FinanceTx } from '@/lib/financeTypes';

const TX_PAGE_DEFAULT = 50;

type MemberActivityFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

function emptyPaymentOptionTotals(codes: string[]): Record<string, number> {
  return Object.fromEntries(codes.map((k) => [k, 0]));
}

function addBreakdownToTotals(
  totals: Record<string, number>,
  breakdown: Array<{ paymentType: string; amount: number }> | null | undefined
) {
  if (!breakdown?.length) return;
  for (const line of breakdown) {
    const key = String(line.paymentType || '').trim().toUpperCase();
    if (!key) continue;
    if (!(key in totals)) totals[key] = 0;
    totals[key] += Number(line.amount) || 0;
  }
}

function paymentCodesFromTransactions(
  rows: FinanceTx[],
  defaults: readonly string[] = PAYMENT_OPTIONS
): string[] {
  const set = new Set<string>(defaults);
  for (const r of rows) {
    if (r.kind !== 'PAYMENT') continue;
    for (const line of r.paymentLineBreakdown || []) {
      const code = String(line.paymentType || '').trim().toUpperCase();
      if (code) set.add(code);
    }
  }
  return [...set];
}

type MemberRosterRow = {
  userId: string;
  memberId: string;
  fullName: string;
  expectedYearlyTitheUsd: number;
  churchId: string;
  churchName: string | null;
};

type Summary = {
  churchId: string | null;
  from: string | null;
  to: string | null;
  byCurrency: Record<
    string,
    { payments: number; expenses: number; incomeTotal: number; net: number }
  >;
  counts: { payments: number; expenses: number };
  incomeByChurch?: Array<{ churchId: string | null; churchName: string; totalIncome: number }>;
  /** Present on single-church summaries — used to seed $0 Income-by-payer rows. */
  memberRoster?: MemberRosterRow[];
  transactions: FinanceTx[];
  transactionMeta: { total: number; returned: number; truncated: boolean };
};

type DateRangePreset = 'CUSTOM' | 'TODAY' | 'LAST_7_DAYS' | 'LAST_30_DAYS' | 'THIS_MONTH';

function formatDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function resolvePresetRange(preset: DateRangePreset): { from: string; to: string } | null {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === 'TODAY') {
    const day = formatDateInputValue(end);
    return { from: day, to: day };
  }
  if (preset === 'LAST_7_DAYS') {
    const start = new Date(end);
    start.setDate(start.getDate() - 6);
    return { from: formatDateInputValue(start), to: formatDateInputValue(end) };
  }
  if (preset === 'LAST_30_DAYS') {
    const start = new Date(end);
    start.setDate(start.getDate() - 29);
    return { from: formatDateInputValue(start), to: formatDateInputValue(end) };
  }
  if (preset === 'THIS_MONTH') {
    const start = new Date(end.getFullYear(), end.getMonth(), 1);
    return { from: formatDateInputValue(start), to: formatDateInputValue(end) };
  }
  return null;
}

const KINDS = [
  { id: 'PAYMENT', label: 'Payment' },
  { id: 'EXPENSE', label: 'Expense' },
] as const;

const PIE_COLORS = ['#0ea5e9', '#10b981', '#a855f7', '#f97316'];

type Props = {
  variant: 'admin' | 'superadmin';
  /** Superadmin: church list for optional filter */
  churches?: { _id: string; name: string }[];
};

function exportPeriodText(s: Summary): string {
  if (!s.from && !s.to) return 'All dates';
  const a = s.from
    ? new Date(`${s.from}T12:00:00`).toLocaleDateString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '…';
  const b = s.to
    ? new Date(`${s.to}T12:00:00`).toLocaleDateString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '…';
  return `${a} → ${b}`;
}

function exportScopeLabel(
  s: Summary,
  variant: 'admin' | 'superadmin',
  churches: { _id: string; name: string }[]
): string {
  if (s.churchId && churches.length) {
    const id = String(s.churchId);
    const c = churches.find((x) => String(x._id) === id);
    if (c?.name) return c.name;
  }
  if (s.churchId) return 'Single congregation';
  return variant === 'superadmin' ? 'All churches' : 'Your congregation';
}

export function FinanceReportsClient({ variant, churches = [] }: Props) {
  const { user, token, loading } = useAuth();
  const { settings } = useSystemSettings();
  const router = useRouter();
  const [churchId, setChurchId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rangePreset, setRangePreset] = useState<DateRangePreset>('CUSTOM');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [txPage, setTxPage] = useState(1);
  const [txPageSize, setTxPageSize] = useState(TX_PAGE_DEFAULT);
  const [kindToggles, setKindToggles] = useState<Record<string, boolean>>({
    PAYMENT: true,
    EXPENSE: true,
  });
  const [search, setSearch] = useState('');
  const [activityFilter, setActivityFilter] = useState<MemberActivityFilter>('ALL');
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('USD');
  const [rates, setRates] = useState<PublicCurrencyRates | null>(null);
  const [adminChurch, setAdminChurch] = useState<ChurchBrandingSource | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const { types: adminPaymentTypes } = useAdminPaymentTypes(variant === 'admin' ? token : null);

  const btnClass =
    variant === 'admin'
      ? 'inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-60'
      : 'inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-60';
  const spinClass = variant === 'admin' ? 'text-sky-600' : 'text-violet-600';
  const labelClass = variant === 'admin' ? 'text-sky-700' : 'text-violet-700';
  const exportBtnClass =
    variant === 'admin'
      ? 'inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs font-medium text-sky-900 shadow-sm hover:bg-sky-50 disabled:opacity-40'
      : 'inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-white px-3 py-2 text-xs font-medium text-violet-900 shadow-sm hover:bg-violet-50 disabled:opacity-40';

  const fetchSummary = useCallback(async () => {
    if (!token) return;
    setBusy(true);
    setErr(null);
    try {
      const q = new URLSearchParams();
      if (from) q.set('from', from);
      if (to) q.set('to', to);
      if (variant === 'superadmin' && churchId) q.set('churchId', churchId);
      const qs = q.toString();
      const path = variant === 'admin' ? '/api/admin/finance/summary' : '/api/superadmin/finance/summary';
      const s = await apiFetch<Summary>(`${path}${qs ? `?${qs}` : ''}`, { token });
      setSummary(s);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      setBusy(false);
    }
  }, [token, from, to, churchId, variant]);

  useEffect(() => {
    fetchPublicCurrencyRates()
      .then(setRates)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (variant !== 'admin' || !token) return;
    apiFetch<ChurchBrandingSource>('/api/admin/church', { token })
      .then(setAdminChurch)
      .catch(() => setAdminChurch(null));
  }, [variant, token]);

  useEffect(() => {
    if (variant === 'admin' && (!user || user.role !== 'ADMIN')) {
      router.replace('/login');
    }
    if (variant === 'superadmin' && (!user || user.role !== 'SUPERADMIN')) {
      router.replace('/login');
    }
  }, [variant, user, loading, router]);

  useEffect(() => {
    if (!user || !token) return;
    if (variant === 'admin' && user.role !== 'ADMIN') return;
    if (variant === 'superadmin' && user.role !== 'SUPERADMIN') return;
    void fetchSummary();
    // Only load on auth readiness; use Apply to refetch with new dates / church.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, token, variant]);

  const filteredRows = useMemo(() => {
    const raw = summary?.transactions;
    const rows = Array.isArray(raw) ? raw : [];
    return rows.filter((r) => {
      if (!kindToggles[r.kind]) return false;
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        r.party.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.paymentWay.toLowerCase().includes(q) ||
        r.paymentType.toLowerCase().includes(q) ||
        (r.churchName && r.churchName.toLowerCase().includes(q)) ||
        (r.status && r.status.toLowerCase().includes(q))
      );
    });
  }, [summary, kindToggles, search]);

  const paymentColumnCodes = useMemo(() => {
    if (variant === 'admin') {
      return adminPaymentTypes.length
        ? adminPaymentTypes.map((t) => t.code)
        : [...PAYMENT_OPTIONS];
    }
    return paymentCodesFromTransactions(filteredRows);
  }, [variant, adminPaymentTypes, filteredRows]);

  const paymentTypeLabels = useMemo(() => {
    if (variant === 'admin' && adminPaymentTypes.length) {
      return paymentTypeLabelsMap(adminPaymentTypes);
    }
    return { ...PAYMENT_OPTION_LABELS } as Record<string, string>;
  }, [variant, adminPaymentTypes]);

  const showChurchCol = variant === 'superadmin' && !churchId;
  const churchIncomeRows = useMemo(() => {
    if (variant !== 'superadmin' || churchId) return [];
    return (summary?.incomeByChurch || []).slice();
  }, [variant, summary, churchId]);

  const incomeMatrix = useMemo(() => {
    if (!kindToggles.PAYMENT) {
      return { rows: [], columnTotals: emptyPaymentOptionTotals(paymentColumnCodes), grandTotal: 0 };
    }
    const payRows = (filteredRows || []).filter((r) => r.kind === 'PAYMENT');
    const periodDays =
      daysInDateRange(from || summary?.from, to || summary?.to) ??
      daysBetweenIsoDates(payRows.map((r) => r.date));

    const seedRoster = !showChurchCol && Array.isArray(summary?.memberRoster) ? summary!.memberRoster! : [];

    const byKey = new Map<
      string,
      {
        party: string;
        partyUserId: string | null;
        memberId: string;
        churchName: string | null;
        churchId: string | null;
        totals: Record<string, number>;
        expectedYearlyTitheUsd: number;
      }
    >();

    for (const m of seedRoster) {
      const partyUserId = String(m.userId);
      const ck = `user:${partyUserId}`;
      byKey.set(ck, {
        party: String(m.fullName || '—').trim() || '—',
        partyUserId,
        memberId: String(m.memberId || ''),
        churchName: m.churchName || null,
        churchId: m.churchId || null,
        totals: emptyPaymentOptionTotals(paymentColumnCodes),
        expectedYearlyTitheUsd: Number(m.expectedYearlyTitheUsd) || 0,
      });
    }

    for (const r of payRows) {
      const partyUserId = r.partyUserId ? String(r.partyUserId) : null;
      const partyKey = partyUserId
        ? `user:${partyUserId}`
        : `name:${String(r.party || '').trim()}`;
      const ck =
        variant === 'superadmin' && showChurchCol
          ? `${r.churchId || r.churchName || ''}::${partyKey}`
          : partyKey;
      if (!byKey.has(ck)) {
        byKey.set(ck, {
          party: String(r.party || '').trim() || '—',
          partyUserId,
          memberId: '',
          churchName: r.churchName || null,
          churchId: r.churchId || null,
          totals: emptyPaymentOptionTotals(paymentColumnCodes),
          expectedYearlyTitheUsd: Number(r.expectedYearlyTitheUsd) || 0,
        });
      }
      const agg = byKey.get(ck)!;
      addBreakdownToTotals(agg.totals, r.paymentLineBreakdown);
      const rowExpected = Number(r.expectedYearlyTitheUsd) || 0;
      if (rowExpected > agg.expectedYearlyTitheUsd) agg.expectedYearlyTitheUsd = rowExpected;
      if (r.party && (!agg.party || agg.party === '—')) agg.party = String(r.party).trim();
      if (!agg.partyUserId && partyUserId) agg.partyUserId = partyUserId;
    }

    const sorted = [...byKey.values()].sort((a, b) => {
      const ca = String(a.churchName || '').localeCompare(String(b.churchName || ''), undefined, {
        sensitivity: 'base',
      });
      if (ca !== 0) return ca;
      const mid = String(a.memberId || '').localeCompare(String(b.memberId || ''), undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      if (mid !== 0) return mid;
      return a.party.localeCompare(b.party, undefined, { sensitivity: 'base' });
    });

    const rows = sorted.map((row) => {
      let rowTotal = 0;
      for (const opt of paymentColumnCodes) rowTotal += row.totals[opt] || 0;
      const tithePaidUsd = Number(row.totals.TITHE) || 0;
      const expectedForPeriodUsd = expectedTitheForPeriod(row.expectedYearlyTitheUsd, periodDays);
      const activityStatus = titheActivityStatus(tithePaidUsd, expectedForPeriodUsd);
      return {
        ...row,
        rowTotal,
        tithePaidUsd,
        expectedForPeriodUsd,
        activityStatus,
      };
    });

    const columnTotals = emptyPaymentOptionTotals(paymentColumnCodes);
    let grandTotal = 0;
    for (const row of rows) {
      for (const opt of paymentColumnCodes) {
        columnTotals[opt] += row.totals[opt] || 0;
      }
      grandTotal += row.rowTotal;
    }

    return { rows, columnTotals, grandTotal };
  }, [
    filteredRows,
    kindToggles.PAYMENT,
    variant,
    showChurchCol,
    paymentColumnCodes,
    from,
    to,
    summary?.from,
    summary?.to,
    summary?.memberRoster,
  ]);

  const activityCounts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    let unknown = 0;
    let activeIncome = 0;
    let inactiveIncome = 0;
    for (const row of incomeMatrix.rows) {
      if (row.activityStatus === 'ACTIVE') {
        active += 1;
        activeIncome += row.rowTotal;
      } else if (row.activityStatus === 'INACTIVE') {
        inactive += 1;
        inactiveIncome += row.rowTotal;
      } else {
        unknown += 1;
      }
    }
    return { active, inactive, unknown, activeIncome, inactiveIncome };
  }, [incomeMatrix.rows]);

  const displayIncomeMatrix = useMemo(() => {
    if (activityFilter === 'ALL') return incomeMatrix;
    const rows = incomeMatrix.rows.filter((row) => row.activityStatus === activityFilter);
    const columnTotals = emptyPaymentOptionTotals(paymentColumnCodes);
    let grandTotal = 0;
    for (const row of rows) {
      for (const opt of paymentColumnCodes) {
        columnTotals[opt] += row.totals[opt] || 0;
      }
      grandTotal += row.rowTotal;
    }
    return { rows, columnTotals, grandTotal };
  }, [incomeMatrix, activityFilter, paymentColumnCodes]);

  /** Payment rows belonging to members matching the Active/Inactive filter. */
  const activityFilteredRows = useMemo(() => {
    if (activityFilter === 'ALL') return filteredRows;
    const allowedUserIds = new Set<string>();
    const allowedNames = new Set<string>();
    for (const row of displayIncomeMatrix.rows) {
      if (row.partyUserId) allowedUserIds.add(row.partyUserId);
      else allowedNames.add(`${row.churchId || ''}::${row.party}`);
    }
    return filteredRows.filter((r) => {
      if (r.kind !== 'PAYMENT') return true;
      if (r.partyUserId && allowedUserIds.has(String(r.partyUserId))) return true;
      const nameKey = `${r.churchId || ''}::${String(r.party || '').trim()}`;
      return allowedNames.has(nameKey);
    });
  }, [filteredRows, activityFilter, displayIncomeMatrix.rows]);

  const txTotalPages = Math.max(1, Math.ceil(activityFilteredRows.length / txPageSize));
  const pagedRows = useMemo(
    () => activityFilteredRows.slice((txPage - 1) * txPageSize, txPage * txPageSize),
    [activityFilteredRows, txPage, txPageSize]
  );

  const amountBarData = useMemo(() => {
    const m: Record<string, number> = { PAYMENT: 0, EXPENSE: 0 };
    for (const r of activityFilteredRows) {
      const amt =
        rates && displayCurrency !== 'USD'
          ? usdToDisplayAmount(r.amount, displayCurrency, rates.foreignPerUsd)
          : r.amount;
      m[r.kind] = (m[r.kind] || 0) + amt;
    }
    return KINDS.map((k) => ({
      name: k.label,
      amount: m[k.id] ?? 0,
      kind: k.id,
    })).filter((d) => kindToggles[d.kind]);
  }, [activityFilteredRows, displayCurrency, kindToggles, rates]);

  const countPieData = useMemo(() => {
    const m: Record<string, number> = { PAYMENT: 0, EXPENSE: 0 };
    for (const r of activityFilteredRows) {
      m[r.kind] = (m[r.kind] || 0) + 1;
    }
    return KINDS.filter((k) => kindToggles[k.id]).map((k) => ({
      name: k.label,
      value: m[k.id] ?? 0,
    }));
  }, [activityFilteredRows, kindToggles]);

  const summaryForDisplay = useMemo(() => {
    if (activityFilter === 'ALL') {
      const usd = summary?.byCurrency?.USD;
      if (!usd) return summary?.byCurrency || {};
      if (!rates || displayCurrency === 'USD') return { USD: usd };
      const mul = rates.foreignPerUsd[displayCurrency];
      if (!mul || !Number.isFinite(mul)) return { USD: usd };
      return {
        [displayCurrency]: {
          payments: usd.payments * mul,
          expenses: usd.expenses * mul,
          incomeTotal: usd.incomeTotal * mul,
          net: usd.net * mul,
        },
      };
    }
    let payments = 0;
    let expenses = 0;
    for (const r of activityFilteredRows) {
      const amt = Number(r.amount) || 0;
      if (r.kind === 'PAYMENT') payments += amt;
      else if (r.kind === 'EXPENSE') expenses += amt;
    }
    const usd = { payments, expenses, incomeTotal: payments, net: payments - expenses };
    if (!rates || displayCurrency === 'USD') return { USD: usd };
    const mul = rates.foreignPerUsd[displayCurrency];
    if (!mul || !Number.isFinite(mul)) return { USD: usd };
    return {
      [displayCurrency]: {
        payments: usd.payments * mul,
        expenses: usd.expenses * mul,
        incomeTotal: usd.incomeTotal * mul,
        net: usd.net * mul,
      },
    };
  }, [summary, displayCurrency, rates, activityFilter, activityFilteredRows]);

  const activityFilterLabel =
    activityFilter === 'ACTIVE'
      ? 'Active members only'
      : activityFilter === 'INACTIVE'
        ? 'Inactive members only'
        : 'All members';

  /** Expenditure grouped by expense category (`paymentWay` on expense lines), USD. */
  const expenditureByCategory = useMemo(() => {
    if (!kindToggles.EXPENSE) {
      return { rows: [], totalUsd: 0 };
    }
    const m = new Map<string, number>();
    for (const r of filteredRows) {
      if (r.kind !== 'EXPENSE') continue;
      const cat = String(r.paymentWay || 'General').trim() || 'General';
      m.set(cat, (m.get(cat) || 0) + (Number(r.amount) || 0));
    }
    const rows = [...m.entries()]
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => String(a.category).localeCompare(String(b.category), undefined, { sensitivity: 'base' }));
    const totalUsd = rows.reduce((s, row) => s + row.amount, 0);
    return { rows, totalUsd };
  }, [filteredRows, kindToggles.EXPENSE]);

  const getAmountDisplay = useCallback(
    (r: FinanceTx) => {
      if (rates && displayCurrency !== 'USD') {
        return usdToDisplayAmount(r.amount, displayCurrency, rates.foreignPerUsd);
      }
      return r.amount;
    },
    [rates, displayCurrency]
  );

  const reportBranding = useMemo(() => {
    if (variant === 'admin') {
      return churchToReportBranding(adminChurch, settings);
    }
    const scopedId = churchId || summary?.churchId || '';
    if (scopedId && churches.length) {
      const match = churches.find((c) => String(c._id) === String(scopedId));
      if (match) return churchToReportBranding(match, settings);
    }
    return systemToReportBranding(settings);
  }, [variant, adminChurch, settings, churchId, summary?.churchId, churches]);

  const financeExportPayload = useMemo((): FinanceReportExportInput | null => {
    if (!summary) return null;
    const periodBase = exportPeriodText(summary);
    return {
      variant,
      scopeLabel: exportScopeLabel(summary, variant, churches),
      periodText: `${periodBase} · ${activityFilterLabel}`,
      displayCurrency,
      showChurchCol,
      branding: reportBranding,
      paymentOptions: paymentColumnCodes,
      paymentOptionLabels: paymentTypeLabels,
      incomeIncluded: kindToggles.PAYMENT ?? true,
      incomeMatrix: displayIncomeMatrix,
      expenseIncluded: kindToggles.EXPENSE ?? true,
      expenditureByCategory,
      summaryForDisplay,
      transactionRows: activityFilteredRows,
      getAmountDisplay,
    };
  }, [
    summary,
    variant,
    churches,
    reportBranding,
    displayCurrency,
    showChurchCol,
    kindToggles.PAYMENT,
    kindToggles.EXPENSE,
    displayIncomeMatrix,
    expenditureByCategory,
    summaryForDisplay,
    activityFilteredRows,
    getAmountDisplay,
    paymentColumnCodes,
    paymentTypeLabels,
    activityFilterLabel,
  ]);

  if (!user || (variant === 'admin' && user.role !== 'ADMIN') || (variant === 'superadmin' && user.role !== 'SUPERADMIN')) {
    return null;
  }

  function formatUsdAnalysis(n: number) {
    if (!Number.isFinite(n)) return '—';
    const rounded = Math.round((n + Number.EPSILON) * 100) / 100;
    if (Math.abs(rounded - Math.round(rounded)) < 1e-9) return String(Math.round(rounded));
    return rounded.toFixed(2);
  }

  function formatDashboardAmount(usdAmount: number) {
    const v =
      rates && displayCurrency !== 'USD'
        ? usdToDisplayAmount(usdAmount, displayCurrency, rates.foreignPerUsd)
        : usdAmount;
    return formatUsdAnalysis(v);
  }

  return (
    <div className="dashboard-page w-full min-w-0">
      <FinanceSectionNav variant={variant} />
      <div className="mb-6">
        <p className={`text-xs font-semibold uppercase tracking-wide ${labelClass}`}>Unified finance</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-neutral-900 sm:text-3xl">Reports</h1>
        <p className="mt-2 max-w-2xl text-sm text-neutral-600">
          Payment summary covers tithe, building, roof, gazaland, UTC, thanks, music, xmas, and harvest — one ledger for all
          congregation income lines.
        </p>
      </div>

      <div className="mb-6 space-y-4 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          {variant === 'superadmin' ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600">Church (optional)</label>
              <select
                value={churchId}
                onChange={(e) => setChurchId(e.target.value)}
                className="w-full min-w-0 sm:min-w-[200px] sm:max-w-xs rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              >
                <option value="">All churches</option>
                {churches.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">Range</label>
            <select
              value={rangePreset}
              onChange={(e) => {
                const next = e.target.value as DateRangePreset;
                setRangePreset(next);
                const resolved = resolvePresetRange(next);
                if (resolved) {
                  setFrom(resolved.from);
                  setTo(resolved.to);
                }
              }}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            >
              <option value="CUSTOM">Custom</option>
              <option value="TODAY">Today</option>
              <option value="LAST_7_DAYS">Last 7 days</option>
              <option value="LAST_30_DAYS">Last 30 days</option>
              <option value="THIS_MONTH">This month</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">From</label>
            <input
              type="date"
              value={from}
              onChange={(e) => {
                setRangePreset('CUSTOM');
                setFrom(e.target.value);
              }}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-600">To</label>
            <input
              type="date"
              value={to}
              onChange={(e) => {
                setRangePreset('CUSTOM');
                setTo(e.target.value);
              }}
              className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
          </div>
          <button type="button" onClick={() => void fetchSummary()} disabled={busy} className={btnClass}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            Apply
          </button>
        </div>
        <div>
          <p className="mb-2 text-xs font-medium text-neutral-600">Filters</p>
          <div className="flex flex-wrap gap-3">
            {KINDS.map((k) => (
              <label key={k.id} className="inline-flex items-center gap-1.5 text-sm text-neutral-700">
                <input
                  type="checkbox"
                  checked={kindToggles[k.id] ?? true}
                  onChange={(e) => { setKindToggles((s) => ({ ...s, [k.id]: e.target.checked })); setTxPage(1); }}
                />
                {k.label}
              </label>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600">Member status</label>
              <select
                value={activityFilter}
                onChange={(e) => {
                  setActivityFilter(e.target.value as MemberActivityFilter);
                  setTxPage(1);
                }}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              >
                <option value="ALL">All members</option>
                <option value="ACTIVE">Active only</option>
                <option value="INACTIVE">Inactive only</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600">Search</label>
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setTxPage(1); }}
                placeholder="Party, description, type…"
                className="w-full min-w-0 sm:min-w-[200px] sm:max-w-xs rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-600">Display currency</label>
              <select
                value={displayCurrency}
                onChange={(e) => setDisplayCurrency(normalizeDisplayCurrencyInput(e.target.value))}
                className="rounded-lg border border-neutral-300 px-3 py-2 text-sm"
              >
                {DISPLAY_CURRENCY_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-neutral-200 pt-4">
            <span className="mr-1 text-xs font-medium text-neutral-600">Export</span>
            <button
              type="button"
              className={exportBtnClass}
              disabled={busy || exportBusy || !financeExportPayload}
              onClick={() => {
                if (!financeExportPayload) return;
                setExportBusy(true);
                void downloadFinanceReportPdf(financeExportPayload)
                  .catch((e) => setErr(e instanceof Error ? e.message : 'PDF export failed'))
                  .finally(() => setExportBusy(false));
              }}
            >
              <FileDown className="size-3.5 shrink-0" aria-hidden />
              {exportBusy ? 'Preparing PDF…' : 'Download PDF'}
            </button>
            <button
              type="button"
              className={exportBtnClass}
              disabled={busy || exportBusy || !financeExportPayload}
              onClick={() => {
                if (financeExportPayload) downloadFinanceReportSpreadsheet(financeExportPayload);
              }}
            >
              <Table2 className="size-3.5 shrink-0" aria-hidden />
              Download spreadsheet (.xlsx)
            </button>
          </div>
        </div>
      </div>

      {err ? <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p> : null}
      {busy && !summary ? (
        <div className="flex justify-center py-12">
          <Loader2 className={`size-8 animate-spin ${spinClass}`} />
        </div>
      ) : summary ? (
        <>
          <p className="mb-2 text-sm text-neutral-600 dark:text-neutral-400">
            {summary.churchId
              ? 'Single church'
              : variant === 'superadmin'
                ? 'All churches'
                : 'Your church'}
            {' — '}
            {summary.from || summary.to ? `${summary.from || '—'} to ${summary.to || '—'}` : 'all dates'}
            {summary.transactionMeta?.truncated ? (
              <span className="ml-2 text-amber-800">
                ({summary.transactionMeta.returned}/{summary.transactionMeta.total} rows loaded.)
              </span>
            ) : null}
          </p>

          {kindToggles.PAYMENT ? (
            <>
            <div
              className={
                variant === 'admin'
                  ? 'mb-6 overflow-hidden rounded-xl border-2 border-sky-200 bg-gradient-to-br from-sky-50/90 to-white shadow-sm dark:border-sky-800 dark:from-sky-950/40 dark:to-neutral-900 dark:shadow-black/20'
                  : 'mb-6 overflow-hidden rounded-xl border-2 border-violet-200 bg-gradient-to-br from-violet-50/90 to-white shadow-sm dark:border-violet-800 dark:from-violet-950/40 dark:to-neutral-900 dark:shadow-black/20'
              }
            >
              <div
                className={
                  variant === 'admin'
                    ? 'border-b border-sky-100 bg-sky-100/80 px-4 py-3 dark:border-sky-900 dark:bg-sky-950/50'
                    : 'border-b border-violet-100 bg-violet-100/80 px-4 py-3 dark:border-violet-900 dark:bg-violet-950/50'
                }
              >
                <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100">Payment summary</h2>
                <p className="mt-1 text-xs text-neutral-600 dark:text-neutral-400">
                  Unified totals by payment category ({displayCurrency}).
                </p>
              </div>
              <div className="grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-3">
                {paymentColumnCodes.map((opt) => (
                  <div
                    key={opt}
                    className="flex items-center justify-between gap-3 rounded-lg border border-neutral-200/80 bg-white px-3 py-2.5 shadow-sm dark:border-neutral-700 dark:bg-neutral-800/90 dark:shadow-none"
                  >
                    <div>
                      <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                        {labelForPaymentType(opt, paymentTypeLabels)}
                      </p>
                      <p className="text-[10px] font-medium uppercase tracking-wide text-neutral-400 dark:text-neutral-500">
                        {opt}
                      </p>
                    </div>
                    <p className="text-sm font-semibold tabular-nums text-emerald-900 dark:text-emerald-300">
                      {formatDashboardAmount(displayIncomeMatrix.columnTotals[opt] || 0)}
                    </p>
                  </div>
                ))}
              </div>
              <div
                className={
                  variant === 'admin'
                    ? 'flex flex-wrap items-center justify-between gap-2 border-t border-sky-100 bg-sky-50/50 px-4 py-3 dark:border-sky-900 dark:bg-sky-950/30'
                    : 'flex flex-wrap items-center justify-between gap-2 border-t border-violet-100 bg-violet-50/50 px-4 py-3 dark:border-violet-900 dark:bg-violet-950/30'
                }
              >
                <span className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                  Total unified income ({displayCurrency})
                </span>
                <span className="text-lg font-bold tabular-nums text-emerald-950 dark:text-emerald-300">
                  {formatDashboardAmount(displayIncomeMatrix.grandTotal)}
                </span>
              </div>
            </div>
            {churchIncomeRows.length > 0 ? (
              <div className="mb-6 table-scroll overflow-x-auto rounded-xl border border-violet-300 bg-white shadow-sm dark:border-violet-800 dark:bg-neutral-900 dark:shadow-black/20">
                <div className="border-b border-violet-100 bg-violet-50 px-4 py-2 dark:border-violet-900 dark:bg-violet-950/40">
                  <h2 className="text-sm font-semibold text-violet-900 dark:text-violet-200">Total income by church (USD)</h2>
                </div>
                <table className="w-full min-w-[520px] text-sm text-neutral-800 dark:text-neutral-200">
                  <thead className="text-neutral-600 dark:text-neutral-400">
                    <tr>
                      <th className="border-b border-neutral-200 px-4 py-2 text-left font-medium dark:border-neutral-700">
                        Church
                      </th>
                      <th className="border-b border-neutral-200 px-4 py-2 text-right font-medium dark:border-neutral-700">
                        Total income (USD)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {churchIncomeRows.map((row) => (
                      <tr key={row.churchId || row.churchName} className="border-t border-neutral-100 dark:border-neutral-800">
                        <td className="px-4 py-2">{row.churchName}</td>
                        <td className="px-4 py-2 text-right font-semibold tabular-nums text-emerald-800 dark:text-emerald-300">
                          {formatUsdAnalysis(row.totalIncome)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <div
              className={
                variant === 'admin'
                  ? 'mb-8 table-scroll overflow-x-auto rounded-xl border-2 border-sky-800 bg-white shadow-lg dark:border-sky-700 dark:bg-neutral-900 dark:shadow-black/30'
                  : 'mb-8 table-scroll overflow-x-auto rounded-xl border-2 border-neutral-800 bg-white shadow-lg dark:border-neutral-600 dark:bg-neutral-900 dark:shadow-black/30'
              }
            >
              <div
                className={
                  variant === 'admin'
                    ? 'border-b border-sky-200 bg-sky-50 px-4 py-3 dark:border-sky-900 dark:bg-sky-950/50'
                    : 'border-b border-neutral-200 bg-neutral-100 px-4 py-3 dark:border-neutral-700 dark:bg-neutral-800'
                }
              >
                <h2 className="text-base font-bold text-neutral-900 dark:text-neutral-100">Income by payer (USD)</h2>
                <p className="mt-1 text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  {exportPeriodText(summary)} · {activityFilterLabel}
                </p>
                <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
                  Status uses tithe only: <strong className="text-neutral-700 dark:text-neutral-200">Active</strong> when
                  tithe paid is at least 50% of expected yearly tithe (prorated to this period). Set expected amounts on
                  the church (default) or member profile.
                </p>
                <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    Active {activityCounts.active} · ${formatUsdAnalysis(activityCounts.activeIncome)}
                  </span>
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                    Inactive {activityCounts.inactive} · ${formatUsdAnalysis(activityCounts.inactiveIncome)}
                  </span>
                  {activityCounts.unknown > 0 ? (
                    <span className="rounded-full bg-neutral-100 px-2.5 py-1 font-medium text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                      No expected set {activityCounts.unknown}
                    </span>
                  ) : null}
                </div>
              </div>
              {displayIncomeMatrix.rows.length === 0 ? (
                <p className="px-4 py-8 text-center text-sm text-neutral-500 dark:text-neutral-400">
                  {activityFilter === 'ALL'
                    ? (summary?.memberRoster?.length
                        ? <>Enable <strong>Payment</strong> above to list members, or widen dates.</>
                        : <>No members or payment rows in this scope (enable <strong>Payment</strong>, or select a church / widen dates).</>)
                    : `No ${activityFilter === 'ACTIVE' ? 'active' : 'inactive'} members in this range.`}
                </p>
              ) : (
                <table className="w-full min-w-[1100px] border-collapse text-left text-xs text-neutral-800 sm:text-sm dark:text-neutral-200">
                  <thead>
                    <tr className="border-b border-neutral-300 bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800">
                      <th className="sticky left-0 z-10 border-r border-neutral-200 bg-neutral-50 px-3 py-2 font-semibold text-neutral-900 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100">
                        Payer / member
                      </th>
                      {showChurchCol ? (
                        <th className="min-w-[140px] border-r border-neutral-200 px-2 py-2 font-semibold text-neutral-900 dark:border-neutral-700 dark:text-neutral-100">
                          Church
                        </th>
                      ) : null}
                      {paymentColumnCodes.map((opt) => (
                        <th
                          key={opt}
                          className="max-w-[96px] px-1 py-2 text-center text-[11px] font-bold leading-tight text-neutral-800 dark:text-neutral-200"
                        >
                          <span className="block">{labelForPaymentType(opt, paymentTypeLabels)}</span>
                          <span className="block font-normal uppercase tracking-tight text-neutral-500 dark:text-neutral-400">
                            {opt}
                          </span>
                        </th>
                      ))}
                      <th className="whitespace-nowrap border-l border-neutral-200 px-3 py-2 text-right font-bold uppercase text-neutral-900 dark:border-neutral-700 dark:text-neutral-100">
                        Total USD
                      </th>
                      <th className="whitespace-nowrap border-l border-neutral-200 px-3 py-2 text-center font-bold uppercase text-neutral-900 dark:border-neutral-700 dark:text-neutral-100">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayIncomeMatrix.rows.map((row, idx) => {
                      const statusAccent =
                        row.activityStatus === 'ACTIVE'
                          ? 'border-l-4 border-l-emerald-500'
                          : row.activityStatus === 'INACTIVE'
                            ? 'border-l-4 border-l-amber-500'
                            : 'border-l-4 border-l-neutral-300 dark:border-l-neutral-600';
                      const zebra =
                        idx % 2 === 0
                          ? 'bg-white dark:bg-neutral-900'
                          : 'bg-neutral-50 dark:bg-neutral-800/80';
                      const stickyBg =
                        idx % 2 === 0
                          ? 'bg-white dark:bg-neutral-900'
                          : 'bg-neutral-50 dark:bg-neutral-800';
                      return (
                        <tr
                          key={`${row.churchName ?? ''}:${row.partyUserId || row.party}`}
                          className={`border-b border-neutral-100 dark:border-neutral-800 ${zebra} ${statusAccent}`}
                        >
                          <td
                            className={`sticky left-0 z-10 max-w-[220px] border-r border-neutral-100 px-3 py-1.5 font-medium text-neutral-900 dark:border-neutral-800 dark:text-neutral-100 ${stickyBg}`}
                          >
                            {row.memberId ? (
                              <span className="block">
                                <span className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                                  {row.memberId}
                                </span>
                                <span className="mt-0.5 block">{row.party}</span>
                              </span>
                            ) : (
                              row.party
                            )}
                          </td>
                          {showChurchCol ? (
                            <td className="max-w-[140px] border-r border-neutral-100 px-2 py-1.5 text-neutral-700 dark:border-neutral-800 dark:text-neutral-300">
                              {row.churchName || '—'}
                            </td>
                          ) : null}
                          {paymentColumnCodes.map((opt) => {
                            const v = row.totals[opt] || 0;
                            return (
                              <td
                                key={opt}
                                className="whitespace-nowrap px-1 py-1.5 text-right tabular-nums text-neutral-800 dark:text-neutral-200"
                              >
                                {formatUsdAnalysis(v)}
                              </td>
                            );
                          })}
                          <td className="whitespace-nowrap border-l border-neutral-200 px-3 py-1.5 text-right font-semibold tabular-nums text-neutral-900 dark:border-neutral-700 dark:text-neutral-100">
                            {formatUsdAnalysis(row.rowTotal)}
                          </td>
                          <td className="whitespace-nowrap border-l border-neutral-200 px-3 py-1.5 text-center dark:border-neutral-700">
                            {row.activityStatus === 'ACTIVE' ? (
                              <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                                Active
                              </span>
                            ) : row.activityStatus === 'INACTIVE' ? (
                              <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-300">
                                Inactive
                              </span>
                            ) : (
                              <span
                                className="text-xs text-neutral-400 dark:text-neutral-500"
                                title="Set expected yearly tithe on church or member"
                              >
                                {titheActivityLabel(row.activityStatus)}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr
                      className={
                        variant === 'admin' ? 'bg-sky-950 text-white' : 'bg-neutral-900 text-white'
                      }
                    >
                      <td
                        colSpan={showChurchCol ? 2 : 1}
                        className="sticky left-0 z-10 px-3 py-2.5 font-bold uppercase tracking-wide"
                      >
                        Total income USD
                        {activityFilter !== 'ALL'
                          ? ` (${activityFilter === 'ACTIVE' ? 'active' : 'inactive'})`
                          : ''}
                      </td>
                      {paymentColumnCodes.map((opt) => (
                        <td key={opt} className="whitespace-nowrap px-1 py-2.5 text-right text-sm font-bold tabular-nums">
                          {formatUsdAnalysis(displayIncomeMatrix.columnTotals[opt] || 0)}
                        </td>
                      ))}
                      <td className="whitespace-nowrap border-l border-white/20 px-3 py-2.5 text-right text-base font-bold tabular-nums">
                        {formatUsdAnalysis(displayIncomeMatrix.grandTotal)}
                      </td>
                      <td className="border-l border-white/20 px-3 py-2.5" />
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
            </>
          ) : null}

          {kindToggles.EXPENSE ? (
            <div
              className={
                variant === 'admin'
                  ? 'mb-8 table-scroll overflow-x-auto rounded-xl border border-sky-300 bg-white shadow-sm'
                  : 'mb-8 table-scroll overflow-x-auto rounded-xl border border-neutral-300 bg-white shadow-sm'
              }
            >
              <div
                className={
                  variant === 'admin' ? 'border-b border-sky-100 bg-sky-50/80 px-4 py-2' : 'border-b border-neutral-100 bg-neutral-50 px-4 py-2'
                }
              >
                <h2 className="text-sm font-semibold text-neutral-900">Expenditure by category (USD)</h2>
              </div>
              {expenditureByCategory.rows.length === 0 ? (
                <p className="px-4 py-6 text-center text-sm text-neutral-500">No expenses in range.</p>
              ) : (
                <table className="w-full min-w-[420px] text-sm">
                  <thead className="text-neutral-600">
                    <tr>
                      <th className="border-b border-neutral-200 px-4 py-2 text-left font-medium">Category</th>
                      <th className="border-b border-neutral-200 px-4 py-2 text-right font-medium">USD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenditureByCategory.rows.map((row) => (
                      <tr key={row.category} className="border-t border-neutral-100">
                        <td className="px-4 py-2">{row.category}</td>
                        <td className="px-4 py-2 text-right tabular-nums text-orange-900">{formatUsdAnalysis(row.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-neutral-100 font-semibold text-neutral-900">
                      <td className="px-4 py-2">Total expenditure USD</td>
                      <td className="px-4 py-2 text-right tabular-nums">{formatUsdAnalysis(expenditureByCategory.totalUsd)}</td>
                    </tr>
                  </tfoot>
                </table>
              )}
            </div>
          ) : null}

          {variant === 'admin' ? (
          <div className="mb-6 grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-neutral-900">Amount by payment type ({displayCurrency})</h2>
              <p className="mt-0.5 text-xs text-neutral-500">Converted from USD totals using current rates (dashboard display).</p>
              <div className="mt-2 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={amountBarData} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" className="text-neutral-200" />
                    <XAxis dataKey="name" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip formatter={(v) => (typeof v === 'number' ? v.toFixed(2) : v)} />
                    <Bar
                      dataKey="amount"
                      name={`Amount (${displayCurrency})`}
                      fill={variant === 'admin' ? '#0ea5e9' : '#7c3aed'}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="min-w-0 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <h2 className="text-sm font-semibold text-neutral-900">Transactions by type (count)</h2>
              <div className="mt-2 h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={countPieData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      outerRadius={88}
                      label={({ name, value }) => `${name}: ${value}`}
                    >
                      {countPieData.map((_, i) => (
                        <Cell key={String(i)} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
          ) : null}

          <div className="mb-6 table-scroll overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <div className="border-b border-neutral-100 bg-neutral-50 px-4 py-2">
              <h2 className="text-sm font-semibold text-neutral-900">Totals (USD)</h2>
            </div>
            <table className="w-full min-w-[600px] text-left text-sm">
                <thead className="text-neutral-600">
                  <tr>
                    <th className="px-4 py-2 font-medium">Currency</th>
                    <th className="px-4 py-2 font-medium">Payments (income)</th>
                    <th className="px-4 py-2 font-medium">Expenses</th>
                    <th className="px-4 py-2 font-medium">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(summaryForDisplay).map(([cur, v]) => (
                    <tr key={cur} className="border-t border-neutral-100">
                      <td className="px-4 py-2 font-medium">{cur}</td>
                      <td className="px-4 py-2 text-emerald-800">{v.incomeTotal.toFixed(2)}</td>
                      <td className="px-4 py-2 text-orange-800">{v.expenses.toFixed(2)}</td>
                      <td className={`px-4 py-2 font-medium ${variant === 'admin' ? 'text-sky-900' : 'text-violet-900'}`}>
                        {v.net.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            {Object.keys(summaryForDisplay).length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-neutral-500">No summary totals in this range.</p>
            ) : null}
          </div>

          <div className="table-scroll overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <div className="border-b border-neutral-100 bg-neutral-50 px-4 py-2">
              <h2 className="text-sm font-semibold text-neutral-900">Payment &amp; expense lines</h2>
              <p className="text-xs text-neutral-500">
                {activityFilteredRows.length} rows · Server {summary.transactionMeta?.returned}
                {activityFilter !== 'ALL' ? ` · ${activityFilterLabel}` : ''}
                {summary.transactionMeta && summary.transactionMeta.total !== summary.transactionMeta.returned
                  ? ` / ${summary.transactionMeta.total}`
                  : ''}
              </p>
            </div>
            <div className="max-h-[min(70vh,720px)] overflow-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="sticky top-0 z-10 bg-white shadow-sm text-neutral-600">
                  <tr>
                    <th className="px-3 py-2 font-medium">Date</th>
                    {showChurchCol ? <th className="px-3 py-2 font-medium">Church</th> : null}
                    <th className="px-3 py-2 font-medium">Payment type</th>
                    <th className="px-3 py-2 font-medium">Payment way / channel</th>
                    <th className="px-3 py-2 font-medium">Party / payee</th>
                    <th className="px-3 py-2 font-medium">Description</th>
                    <th className="px-3 py-2 font-medium">Status / source</th>
                    <th className="px-3 py-2 text-right font-medium">Amount</th>
                    <th className="px-3 py-2 font-medium">Currency</th>
                    <th className="px-3 py-2 font-mono text-xs font-medium">Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedRows.map((r) => (
                    <tr key={r.id} className="border-t border-neutral-100 hover:bg-neutral-50/80">
                      <td className="whitespace-nowrap px-3 py-2 text-neutral-800">
                        {r.date ? new Date(r.date).toLocaleString() : '—'}
                      </td>
                      {showChurchCol ? (
                        <td className="max-w-[140px] truncate px-3 py-2 text-neutral-700" title={r.churchName || ''}>
                          {r.churchName || '—'}
                        </td>
                      ) : null}
                      <td className="px-3 py-2 font-medium text-neutral-900">{r.paymentType}</td>
                      <td className="max-w-[180px] px-3 py-2 text-neutral-700" title={r.paymentWay}>
                        {r.paymentWay}
                      </td>
                      <td className="max-w-[160px] truncate px-3 py-2 text-neutral-800" title={r.party}>
                        {r.party}
                      </td>
                      <td className="max-w-[220px] truncate px-3 py-2 text-neutral-600" title={r.description}>
                        {r.description}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-neutral-600">{r.status}</td>
                      <td
                        className={`px-3 py-2 text-right tabular-nums ${
                          r.kind === 'EXPENSE' ? 'text-orange-800' : 'text-emerald-900'
                        }`}
                      >
                        {r.kind === 'EXPENSE' ? '−' : ''}
                        {(rates && displayCurrency !== 'USD'
                          ? usdToDisplayAmount(r.amount, displayCurrency, rates.foreignPerUsd)
                          : r.amount
                        ).toFixed(2)}
                      </td>
                      <td className="px-3 py-2">{displayCurrency}</td>
                      <td className="px-3 py-2 font-mono text-xs text-neutral-500">{r.reference.slice(0, 12)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {activityFilteredRows.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-neutral-500">No rows match the current filters.</p>
            ) : null}
            <Pagination
              page={txPage}
              totalPages={txTotalPages}
              total={activityFilteredRows.length}
              limit={txPageSize}
              onPageChange={setTxPage}
              onPageSizeChange={(n) => {
                setTxPageSize(n);
                setTxPage(1);
              }}
            />
          </div>
        </>
      ) : null}
    </div>
  );
}
