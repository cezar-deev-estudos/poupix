import { Account, Transaction } from '@/types/finance';
import { isSameId } from './invoiceHelpers';

export interface AccountMonthlyBalanceResult {
  periodKey: string;
  startingBalance: number;
  totalIncomeMonth: number;
  totalExpenseMonth: number;
  monthNetFlow: number;
  currentBalance: number;
}

/**
 * Formats year + 0-indexed month into "YYYY-MM".
 */
export function getAccountPeriodKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/**
 * Returns the user-configured "Iniciando o Mês" balance for a given account and month (defaults to 0).
 */
export function getAccountMonthlyStartingBalance(
  account: Pick<Account, 'monthlyStartingBalances'> | null | undefined,
  year: number,
  month: number
): number {
  if (!account?.monthlyStartingBalances) return 0;
  const periodKey = getAccountPeriodKey(year, month);
  const raw = account.monthlyStartingBalances[periodKey];
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Calculates the exact monthly balance of an account:
 * currentBalance = startingBalance + effectiveIncomeOfMonth - effectiveExpenseOfMonth
 */
export function calculateAccountMonthlyBalance(
  account: Account,
  transactions: Transaction[],
  year: number,
  month: number
): AccountMonthlyBalanceResult {
  const periodKey = getAccountPeriodKey(year, month);
  const startingBalance = getAccountMonthlyStartingBalance(account, year, month);

  const selectedMonthStartStr = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const nextMonthYear = month === 11 ? year + 1 : year;
  const nextMonthMonth = month === 11 ? 1 : month + 2;
  const nextMonthStartStr = `${nextMonthYear}-${String(nextMonthMonth).padStart(2, '0')}-01`;

  let totalIncomeMonth = 0;
  let totalExpenseMonth = 0;

  for (const tx of transactions) {
    if (tx.creditCardId) continue;
    if (!tx.paid) continue;
    if (!tx.date || tx.date < selectedMonthStartStr || tx.date >= nextMonthStartStr) continue;

    if (tx.type === 'income' && isSameId(tx.accountId, account.id)) {
      totalIncomeMonth += Number(tx.amount) || 0;
    } else if (tx.type === 'expense' && isSameId(tx.accountId, account.id)) {
      totalExpenseMonth += Number(tx.amount) || 0;
    } else if (tx.type === 'transfer') {
      if (isSameId(tx.accountId, account.id)) {
        totalExpenseMonth += Number(tx.amount) || 0;
      } else if (isSameId(tx.destinationAccountId, account.id)) {
        totalIncomeMonth += Number(tx.amount) || 0;
      }
    }
  }

  const monthNetFlow = Number((totalIncomeMonth - totalExpenseMonth).toFixed(2));
  const currentBalance = Number((startingBalance + monthNetFlow).toFixed(2));

  return {
    periodKey,
    startingBalance,
    totalIncomeMonth: Number(totalIncomeMonth.toFixed(2)),
    totalExpenseMonth: Number(totalExpenseMonth.toFixed(2)),
    monthNetFlow,
    currentBalance,
  };
}
