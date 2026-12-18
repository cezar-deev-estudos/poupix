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
 * Computes effective net flow (income - expense) for an account within a date range [startStr, endStr).
 */
function computeEffectiveNetFlowInRange(
  accountId: string,
  transactions: Transaction[],
  startStr: string,
  endStr: string
): { totalIncome: number; totalExpense: number } {
  let totalIncome = 0;
  let totalExpense = 0;

  for (const tx of transactions) {
    if (tx.creditCardId) continue;
    if (!tx.paid) continue;
    if (!tx.date || tx.date < startStr || tx.date >= endStr) continue;

    if (tx.type === 'income' && isSameId(tx.accountId, accountId)) {
      totalIncome += Number(tx.amount) || 0;
    } else if (tx.type === 'expense') {
      if (isSameId(tx.accountId, accountId)) {
        totalExpense += Number(tx.amount) || 0;
      } else if (
        tx.destinationAccountId &&
        !isSameId(tx.accountId, tx.destinationAccountId) &&
        isSameId(tx.destinationAccountId, accountId)
      ) {
        totalIncome += Number(tx.amount) || 0;
      }
    } else if (tx.type === 'transfer') {
      if (isSameId(tx.accountId, accountId)) {
        totalExpense += Number(tx.amount) || 0;
      } else if (isSameId(tx.destinationAccountId, accountId)) {
        totalIncome += Number(tx.amount) || 0;
      }
    }
  }

  return { totalIncome, totalExpense };
}

/**
 * Resolves the starting balance for a given month:
 * 1. If the user explicitly configured "Iniciando o Mês" for this month, uses it.
 * 2. Otherwise, carries over automatically from the most recent prior configured month
 *    (adding all effective transactions between that anchor month and the current month).
 * 3. If no prior anchor exists, defaults to 0.
 */
function resolveEffectiveStartingBalance(
  account: Account,
  transactions: Transaction[],
  periodKey: string,
  selectedMonthStartStr: string
): number {
  const balances = account.monthlyStartingBalances;
  if (!balances) return 0;

  if (Object.prototype.hasOwnProperty.call(balances, periodKey)) {
    const parsed = Number(balances[periodKey]);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  // Find the most recent prior anchor key strictly before periodKey (lexicographical YYYY-MM works)
  const priorKeys = Object.keys(balances)
    .filter(k => /^\d{4}-\d{2}$/.test(k) && k < periodKey && Number.isFinite(Number(balances[k])))
    .sort();

  if (priorKeys.length === 0) return 0;

  const anchorKey = priorKeys[priorKeys.length - 1];
  const anchorBalance = Number(balances[anchorKey]) || 0;
  const anchorStartStr = `${anchorKey}-01`;
  const { totalIncome, totalExpense } = computeEffectiveNetFlowInRange(
    account.id,
    transactions,
    anchorStartStr,
    selectedMonthStartStr
  );

  return Number((anchorBalance + totalIncome - totalExpense).toFixed(2));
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
  const selectedMonthStartStr = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const nextMonthYear = month === 11 ? year + 1 : year;
  const nextMonthMonth = month === 11 ? 1 : month + 2;
  const nextMonthStartStr = `${nextMonthYear}-${String(nextMonthMonth).padStart(2, '0')}-01`;

  const startingBalance = resolveEffectiveStartingBalance(
    account,
    transactions,
    periodKey,
    selectedMonthStartStr
  );

  const { totalIncome: totalIncomeMonth, totalExpense: totalExpenseMonth } =
    computeEffectiveNetFlowInRange(account.id, transactions, selectedMonthStartStr, nextMonthStartStr);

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
