'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { canAccessMemberPortal, getDefaultDashboardPath, useAuth } from '@/contexts/AuthContext';
import { labelForPaymentType, PAYMENT_OPTION_LABELS } from '@/lib/payments';

type PaymentLine = { paymentType: string; amount: number };

type PaymentRow = {
  _id: string;
  amount: number;
  currency: string;
  note?: string;
  paidAt?: string;
  createdAt?: string;
  source?: string;
  receiptNumber?: string;
  paymentLines?: PaymentLine[];
};

type ActivityRow = {
  id: string;
  kind: 'Payment';
  sortTime: number;
  amount: number;
  currency: string;
  summary: string;
  dateLabel: string;
  receiptLabel: string;
};

function parseTime(d?: string | null): number {
  if (!d) return 0;
  const t = new Date(d).getTime();
  return Number.isFinite(t) ? t : 0;
}

function paymentSummary(r: PaymentRow): string {
  const lines = Array.isArray(r.paymentLines) ? r.paymentLines.filter((l) => Number(l.amount) > 0) : [];
  if (lines.length > 0) {
    return lines
      .map((line) => {
        const label = labelForPaymentType(String(line.paymentType || ''), PAYMENT_OPTION_LABELS);
        return `${label} ${Number(line.amount).toFixed(2)}`;
      })
      .join(', ');
  }
  if (r.note && String(r.note).trim()) return String(r.note).trim();
  return 'Payment';
}

export default function MemberFinanceRecordsPage() {
  const { user, token, loading } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [payments, setPayments] = useState<PaymentRow[]>([]);

  const load = useCallback(async () => {
    if (!token) return;
    setErr(null);
    setBusy(true);
    try {
      const p = await apiFetch<PaymentRow[]>('/api/member/payments', { token });
      setPayments(p);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load records');
    } finally {
      setBusy(false);
    }
  }, [token]);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace('/login');
      return;
    }
    if (!canAccessMemberPortal(user)) {
      router.replace(getDefaultDashboardPath(user));
    }
  }, [loading, user, router]);

  useEffect(() => {
    if (user && canAccessMemberPortal(user) && token) {
      load();
    }
  }, [user, token, load]);

  const totalsByType = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of payments) {
      const lines = Array.isArray(r.paymentLines) ? r.paymentLines : [];
      if (lines.length > 0) {
        for (const line of lines) {
          const code = String(line.paymentType || '').toUpperCase();
          if (!code) continue;
          map.set(code, (map.get(code) || 0) + (Number(line.amount) || 0));
        }
      } else if (Number(r.amount) > 0) {
        map.set('PAYMENT', (map.get('PAYMENT') || 0) + Number(r.amount));
      }
    }
    return [...map.entries()]
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([code, amount]) => ({
        code,
        label: labelForPaymentType(code, PAYMENT_OPTION_LABELS),
        amount,
      }));
  }, [payments]);

  const activity = useMemo(() => {
    const rows: ActivityRow[] = [];
    for (const r of payments) {
      const t = parseTime(r.paidAt) || parseTime(r.createdAt);
      rows.push({
        id: `p-${r._id}`,
        kind: 'Payment',
        sortTime: t,
        amount: r.amount,
        currency: r.currency,
        summary: paymentSummary(r),
        dateLabel: r.paidAt ? new Date(r.paidAt).toLocaleDateString() : '—',
        receiptLabel: r.receiptNumber ? String(r.receiptNumber) : '—',
      });
    }
    rows.sort((a, b) => b.sortTime - a.sortTime);
    return rows;
  }, [payments]);

  if (!user || !canAccessMemberPortal(user)) return null;

  return (
    <div className="dashboard-page w-full min-w-0">
      <h1 className="text-2xl font-semibold text-neutral-900">My finance records</h1>
      <p className="mt-1 text-sm text-neutral-600">
        All payments for your account at your church, newest first. Only you can
        see these entries.
      </p>
      <div className="mt-4 flex flex-wrap gap-3 text-sm">
        <Link
          href="/dashboard/member/payments"
          className="rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-neutral-700 shadow-sm hover:bg-neutral-50"
        >
          Make payment
        </Link>
      </div>
      {err ? (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>
      ) : null}
      {busy ? (
        <div className="mt-8 flex items-center justify-center gap-2 text-sm text-neutral-500">
          <Loader2 className="size-5 animate-spin" />
          Loading…
        </div>
      ) : (
        <>
          {totalsByType.length > 0 ? (
            <div className="mt-6 flex flex-wrap gap-2 text-xs">
              {totalsByType.map((t) => (
                <span
                  key={t.code}
                  className="rounded-full border border-neutral-200 bg-white px-3 py-1.5 font-medium text-neutral-800 shadow-sm"
                >
                  {t.label} · USD {t.amount.toFixed(2)}
                </span>
              ))}
            </div>
          ) : null}
          <div className="mt-4 table-scroll overflow-x-auto rounded-xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-neutral-50 text-neutral-600">
                <tr>
                  <th className="px-4 py-2 font-medium">Date</th>
                  <th className="px-4 py-2 font-medium">Breakdown</th>
                  <th className="px-4 py-2 font-medium">Amount</th>
                  <th className="px-4 py-2 font-medium">Receipt</th>
                </tr>
              </thead>
              <tbody>
                {activity.map((r) => (
                  <tr key={r.id} className="border-t border-neutral-100">
                    <td className="px-4 py-2 text-neutral-600">{r.dateLabel}</td>
                    <td className="px-4 py-2 text-neutral-700">{r.summary}</td>
                    <td className="px-4 py-2 tabular-nums">USD {r.amount.toFixed(2)}</td>
                    <td className="px-4 py-2 text-neutral-600">{r.receiptLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {activity.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-neutral-500">No finance activity yet.</p>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
