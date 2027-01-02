import { Category, CreditCard, Transaction, CashFlowMonthProjection } from '@/types/finance';
import { getTransactionInvoicePeriod, isSameId } from './invoiceHelpers';
import { reconcileAllDecreasingExpenses } from './decreasingExpenses';

const MONTH_NAMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const INVOICE_PAYMENT_REGEX = /^Pagamento de Fatura\s*-\s*/i;

/**
 * Calcula a projeção de fluxo de caixa mês a mês para até N meses futuros.
 * Leva em conta:
 * 1. Saldo atual total das contas
 * 2. Transações já agendadas e parceladas nos meses futuros
 * 3. Transações recorrentes (salário, assinaturas, aluguel)
 * 4. Média de receitas e despesas variáveis
 */
export function calculateCashFlowProjections(
  currentBalance: number,
  transactions: Transaction[],
  projectionMonthsCount: number = 12,
  targetCalendarYear?: number,
  creditCards: CreditCard[] = [],
  categories: Category[] = []
): CashFlowMonthProjection[] {
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  // Mesma reconciliação de despesas previstas/decrescentes usada na Matriz Horizontal Anual
  const reconciledTransactions = reconcileAllDecreasingExpenses(transactions, creditCards, categories);

  const validTransactions = reconciledTransactions.filter(
    t => !t.ignoreInTotals && (t.type !== 'transfer' || t.countTransferAsIncome) && !INVOICE_PAYMENT_REGEX.test(t.description || '')
  );

  // 1. Identificar transações recorrentes ativas
  const recurringIncomes = validTransactions.filter(t => t.type === 'income' && t.isRecurring);
  const recurringExpenses = validTransactions.filter(t => t.type === 'expense' && t.isRecurring);

  const recurringIncomeTotal = recurringIncomes.reduce((sum, t) => sum + t.amount, 0);
  const recurringExpenseTotal = recurringExpenses.reduce((sum, t) => sum + t.amount, 0);

  // 2. Média histórica de receitas/despesas não recorrentes do mês atual
  const nonRecurringIncomes = validTransactions.filter(t => t.type === 'income' && !t.isRecurring && !t.installmentTotal);
  const nonRecurringExpenses = validTransactions.filter(t => t.type === 'expense' && !t.isRecurring && !t.installmentTotal && !t.creditCardId);

  const baseExtraIncome = nonRecurringIncomes.reduce((sum, t) => sum + t.amount, 0);
  const baseExtraExpense = nonRecurringExpenses.reduce((sum, t) => sum + t.amount, 0);

  const projections: CashFlowMonthProjection[] = [];
  let runningBalance = currentBalance;

  const totalSteps = targetCalendarYear ? 12 : projectionMonthsCount;

  for (let i = 0; i < totalSteps; i++) {
    const targetMonthIndex = targetCalendarYear ? i : (currentMonth + i) % 12;
    const targetYear = targetCalendarYear ? targetCalendarYear : currentYear + Math.floor((currentMonth + i) / 12);
    const monthLabel = `${MONTH_NAMES[targetMonthIndex]}/${String(targetYear).slice(2)}`;

    // Buscar transações reais já cadastradas para este mês/ano específico (mesma regra do Relatório Anual)
    const monthTxs = validTransactions.filter(t => {
      if (t.creditCardId) {
        const card = creditCards.find(c => isSameId(c.id, t.creditCardId));
        const period = getTransactionInvoicePeriod(t, card);
        return period.year === targetYear && period.month === targetMonthIndex;
      }
      if (!t.date) return false;
      const [tY, tM] = t.date.split('-').map(Number);
      return tY === targetYear && tM - 1 === targetMonthIndex;
    });

    // Separar por tipo
    let realIncome = 0;
    let realExpense = 0;
    let realCardInvoice = 0;

    monthTxs.forEach(t => {
      if (t.type === 'income' || (t.type === 'transfer' && t.countTransferAsIncome)) {
        realIncome += t.amount;
      } else if (t.type === 'expense') {
        if (t.creditCardId) {
          realCardInvoice += t.amount;
        } else {
          realExpense += t.amount;
        }
      }
    });

    // Se for um mês futuro com poucos dados registrados, projetar com base nas recorrências
    let projectedIncome = realIncome;
    let projectedExpense = realExpense;
    let projectedCardInvoice = realCardInvoice;

    if (i > 0) {
      // Se não houver receita registrada, aplicar receita recorrente + estimativa base
      if (projectedIncome === 0) {
        projectedIncome = Math.max(recurringIncomeTotal, baseExtraIncome > 0 ? baseExtraIncome : 4500);
      }
      // Se não houver despesa registrada, aplicar despesa recorrente estimada
      if (projectedExpense === 0 && recurringExpenseTotal > 0) {
        projectedExpense = recurringExpenseTotal;
      }
    }

    const totalMonthOutflows = projectedExpense + projectedCardInvoice;
    const netFlow = projectedIncome - totalMonthOutflows;
    runningBalance += netFlow;

    projections.push({
      month: targetMonthIndex,
      year: targetYear,
      label: monthLabel,
      projectedIncome,
      projectedExpense,
      projectedCardInvoice,
      netFlow,
      accumulatedBalance: runningBalance,
    });
  }

  return projections;
}
