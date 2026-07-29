'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { FinanceSectionNav } from '@/components/finance/FinanceSectionNav';
import { useAuth } from '@/contexts/AuthContext';
import {
  activateBudget,
  approveBudget,
  fetchBudgetById,
  formatUsd,
  refreshBudgetActuals,
  updateBudget,
} from '@/lib/accounting';
import type { Budget, BudgetCategory } from '@/lib/accountingTypes';

const field =
  'w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 outline-none focus:border-violet-500 focus:ring-1 focus:ring-violet-500/20';

export default function SuperadminBudgetDetailPage() {
  const params = useParams();
  const budgetId = String(params.budgetId || '');
  const searchParams = useSearchParams();
  const churchId = searchParams.get('churchId') || '';
  const ownerType = searchParams.get('ownerType') || '';
  const ownerId = searchParams.get('ownerId') || '';
  const owner =
    ownerType && ownerId
      ? { ownerType, ownerId }
      : churchId
        ? { ownerType: 'CHURCH', ownerId: churchId }
        : undefined;
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [budget, setBudget] = useState<Budget | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [newIncomeCat, setNewIncomeCat] = useState('');
  const [newIncomeAmt, setNewIncomeAmt] = useState('');
  const [newExpenseCat, setNewExpenseCat] = useState('');
  const [newExpenseAmt, setNewExpenseAmt] = useState('');

  const load = useCallback(async () => {
    if (!token || !budgetId || !owner) return;
    setBusy(true);
    setErr(null);
    try {
      const row = await fetchBudgetById(token, budgetId, 'superadmin', undefined, owner);
      setBudget(row);
      const refreshed = await refreshBudgetActuals(token, budgetId, 'superadmin', undefined, owner);
      setBudget(refreshed);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load budget');
    } finally {
      setBusy(false);
    }
  }, [token, budgetId, owner?.ownerType, owner?.ownerId]);

  useEffect(() => {
    if (!loading && (!user || !['SUPERADMIN', 'CHURCH_ADMIN'].includes(user.role))) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (token && budgetId && owner) void load();
  }, [token, budgetId, load, owner]);

  async function saveCategories(next: Partial<Budget>) {
    if (!token || !budget || !owner) return;
    setBusy(true);
    setErr(null);
    try {
      const updated = await updateBudget(
        token,
        budget._id,
        {
          incomeCategories: next.incomeCategories ?? budget.incomeCategories,
          expenseCategories: next.expenseCategories ?? budget.expenseCategories,
        },
        'superadmin',
        owner
      );
      setBudget(updated);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  }

  function addIncomeRow() {
    if (!budget || !newIncomeCat.trim()) return;
    const row: BudgetCategory = {
      category: newIncomeCat.trim().toUpperCase(),
      budgetedAmount: Number(newIncomeAmt || 0),
      actualAmount: 0,
      variance: 0,
    };
    void saveCategories({ incomeCategories: [...budget.incomeCategories, row] });
    setNewIncomeCat('');
    setNewIncomeAmt('');
  }

  function addExpenseRow() {
    if (!budget || !newExpenseCat.trim()) return;
    const row: BudgetCategory = {
      category: newExpenseCat.trim(),
      budgetedAmount: Number(newExpenseAmt || 0),
      actualAmount: 0,
      variance: 0,
    };
    void saveCategories({ expenseCategories: [...budget.expenseCategories, row] });
    setNewExpenseCat('');
    setNewExpenseAmt('');
  }

  function removeIncome(category: string) {
    if (!budget) return;
    void saveCategories({
      incomeCategories: budget.incomeCategories.filter((c) => c.category !== category),
    });
  }

  function removeExpense(category: string) {
    if (!budget) return;
    void saveCategories({
      expenseCategories: budget.expenseCategories.filter((c) => c.category !== category),
    });
  }

  async function onRefreshActuals() {
    if (!token || !budget || !owner) return;
    setBusy(true);
    try {
      const updated = await refreshBudgetActuals(token, budget._id, 'superadmin', undefined, owner);
      setBudget(updated);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Refresh failed');
    } finally {
      setBusy(false);
    }
  }

  async function onApprove() {
    if (!token || !budget || !owner) return;
    setBusy(true);
    try {
      await approveBudget(token, budget._id, 'superadmin', owner);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Approve failed');
    } finally {
      setBusy(false);
    }
  }

  async function onActivate() {
    if (!token || !budget || !owner) return;
    setBusy(true);
    try {
      await activateBudget(token, budget._id, 'superadmin', owner);
      await load();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Activate failed');
    } finally {
      setBusy(false);
    }
  }

  if (!budget && !err && busy) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="size-8 animate-spin text-violet-600" />
      </div>
    );
  }

  return (
    <div className="dashboard-page w-full min-w-0">
      <FinanceSectionNav variant="superadmin" />
      <Link
        href="/dashboard/superadmin/finance/budget"
        className="text-sm font-medium text-violet-700 hover:text-violet-900"
      >
        ← Back to budgets
      </Link>

      {!owner ? (
        <p className="mt-4 text-sm text-neutral-600">
          Missing owner context. Open this budget from the budget list.
        </p>
      ) : null}

      {err ? (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>
      ) : null}

      {budget ? (
        <>
          <div className="mt-3 mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold text-neutral-900">{budget.name}</h1>
              <p className="text-sm text-neutral-600">
                {budget.year} · {budget.period} · {budget.status}
                {budget.ownerType ? ` · ${budget.ownerType}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void onRefreshActuals()}
                disabled={busy}
                className="cursor-pointer rounded-lg border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-50 disabled:opacity-60"
              >
                Refresh actuals
              </button>
              {budget.status === 'Draft' ? (
                <button
                  type="button"
                  onClick={() => void onApprove()}
                  disabled={busy}
                  className="cursor-pointer rounded-lg bg-violet-600 px-3 py-2 text-sm text-white hover:bg-violet-500 disabled:opacity-60"
                >
                  Approve
                </button>
              ) : null}
              {budget.status === 'Approved' ? (
                <button
                  type="button"
                  onClick={() => void onActivate()}
                  disabled={busy}
                  className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-2 text-sm text-white hover:bg-emerald-500 disabled:opacity-60"
                >
                  Activate
                </button>
              ) : null}
            </div>
          </div>

          <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs text-neutral-500">Net budget</p>
              <p className="text-xl font-semibold">{formatUsd(budget.netBudget)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs text-neutral-500">Net actual</p>
              <p className="text-xl font-semibold">{formatUsd(budget.netActual)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs text-neutral-500">Income actual</p>
              <p className="text-xl font-semibold text-emerald-800">{formatUsd(budget.totalActualIncome)}</p>
            </div>
            <div className="rounded-xl border bg-white p-4">
              <p className="text-xs text-neutral-500">Expense actual</p>
              <p className="text-xl font-semibold text-red-800">{formatUsd(budget.totalActualExpense)}</p>
            </div>
          </div>

          <div className="mb-6 grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <h2 className="mb-3 font-semibold">Income categories</h2>
              <p className="mb-3 text-xs text-neutral-500">
                Use payment type codes (TITHE, BUILDING, etc.) for automatic actuals.
              </p>
              <div className="space-y-2">
                {budget.incomeCategories.map((cat) => (
                  <div
                    key={cat.category}
                    className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm"
                  >
                    <span>{cat.category}</span>
                    <span className="flex items-center gap-2">
                      <span>
                        {formatUsd(cat.budgetedAmount)} / {formatUsd(cat.actualAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeIncome(cat.category)}
                        disabled={busy}
                        className="cursor-pointer text-xs text-red-700 hover:underline disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </span>
                  </div>
                ))}
                {budget.incomeCategories.length === 0 ? (
                  <p className="text-sm text-neutral-500">No income lines yet.</p>
                ) : null}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  className={field}
                  placeholder="Category (e.g. TITHE)"
                  value={newIncomeCat}
                  onChange={(e) => setNewIncomeCat(e.target.value)}
                />
                <input
                  className={`${field} max-w-[120px]`}
                  type="number"
                  placeholder="Amount"
                  value={newIncomeAmt}
                  onChange={(e) => setNewIncomeAmt(e.target.value)}
                />
                <button
                  type="button"
                  onClick={addIncomeRow}
                  disabled={busy}
                  className="cursor-pointer rounded-lg bg-violet-600 px-3 py-2 text-sm text-white hover:bg-violet-500 disabled:opacity-60"
                >
                  Add
                </button>
              </div>
            </section>

            <section className="rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
              <h2 className="mb-3 font-semibold">Expense categories</h2>
              <p className="mb-3 text-xs text-neutral-500">Match expense category labels for automatic actuals.</p>
              <div className="space-y-2">
                {budget.expenseCategories.map((cat) => (
                  <div
                    key={cat.category}
                    className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm"
                  >
                    <span>{cat.category}</span>
                    <span className="flex items-center gap-2">
                      <span>
                        {formatUsd(cat.budgetedAmount)} / {formatUsd(cat.actualAmount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeExpense(cat.category)}
                        disabled={busy}
                        className="cursor-pointer text-xs text-red-700 hover:underline disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </span>
                  </div>
                ))}
                {budget.expenseCategories.length === 0 ? (
                  <p className="text-sm text-neutral-500">No expense lines yet.</p>
                ) : null}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <input
                  className={field}
                  placeholder="Category"
                  value={newExpenseCat}
                  onChange={(e) => setNewExpenseCat(e.target.value)}
                />
                <input
                  className={`${field} max-w-[120px]`}
                  type="number"
                  placeholder="Amount"
                  value={newExpenseAmt}
                  onChange={(e) => setNewExpenseAmt(e.target.value)}
                />
                <button
                  type="button"
                  onClick={addExpenseRow}
                  disabled={busy}
                  className="cursor-pointer rounded-lg bg-violet-600 px-3 py-2 text-sm text-white hover:bg-violet-500 disabled:opacity-60"
                >
                  Add
                </button>
              </div>
            </section>
          </div>
        </>
      ) : null}
    </div>
  );
}
