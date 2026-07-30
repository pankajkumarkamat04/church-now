/** Finance summary transaction row (matches API + FinanceReportsClient). */
export type FinanceTx = {
  id: string;
  kind: string;
  paymentType: string;
  paymentWay: string;
  paymentLineBreakdown?: Array<{ paymentType: string; amount: number }> | null;
  amount: number;
  currency: string;
  displayCurrency?: string;
  fxUsdPerUnit?: number | null;
  amountDisplayTotal?: number | null;
  date: string | null;
  party: string;
  /** Linked member user id when payment is tied to a user account. */
  partyUserId?: string | null;
  /** Resolved expected annual tithe USD (member override or church default). */
  expectedYearlyTitheUsd?: number | null;
  description: string;
  status: string;
  reference: string;
  receiptNumber?: string | null;
  paymentMethod?: string | null;
  churchId: string | null;
  churchName: string | null;
};
