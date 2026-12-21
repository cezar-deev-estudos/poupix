import { describe, it, expect } from 'vitest';
import { calculateCashFlowProjections } from '@/lib/cashflow';
import { Transaction } from '@/types/finance';

describe('Cash Flow Projections Engine', () => {
  const now = new Date();
  const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const mockTransactions: Transaction[] = [
    {
      id: 'tx-1',
      description: 'Salário Mensal',
      amount: 8000,
      date: `${currentYearMonth}-05`,
      type: 'income',
      categoryId: 'cat-salario',
      paid: true,
      isRecurring: true,
      recurringPeriod: 'monthly',
      createdAt: `${currentYearMonth}-01`,
    },
    {
      id: 'tx-2',
      description: 'Aluguel Fixo',
      amount: 2500,
      date: `${currentYearMonth}-10`,
      type: 'expense',
      categoryId: 'cat-moradia',
      paid: true,
      isRecurring: true,
      recurringPeriod: 'monthly',
      createdAt: `${currentYearMonth}-01`,
    },
  ];

  it('deve calcular 6 meses de projeção de fluxo de caixa', () => {
    const initialBalance = 5000;
    const projections = calculateCashFlowProjections(
      initialBalance,
      mockTransactions,
      6
    );

    expect(projections).toHaveLength(6);
    expect(projections[0].projectedIncome).toBe(8000);
    expect(projections[0].projectedExpense).toBe(2500);
    expect(projections[0].netFlow).toBe(5500);
    expect(projections[0].accumulatedBalance).toBe(10500);
  });

  it('deve ignorar ignoreInTotals e Pagamento de Fatura para alinhar com o Relatório Anual', () => {
    const txs: Transaction[] = [
      {
        id: 'inc-1',
        description: 'Salário',
        amount: 5000,
        date: '2027-01-05',
        type: 'income',
        categoryId: 'cat-sal',
        paid: false,
        createdAt: '2027-01-01',
      },
      {
        id: 'exp-1',
        description: 'Aluguel',
        amount: 2000,
        date: '2027-01-10',
        type: 'expense',
        categoryId: 'cat-mor',
        paid: false,
        createdAt: '2027-01-01',
      },
      {
        id: 'ign-1',
        description: 'Despesa Ignorada',
        amount: 579.38,
        date: '2027-01-12',
        type: 'expense',
        categoryId: 'cat-mor',
        paid: false,
        ignoreInTotals: true,
        createdAt: '2027-01-01',
      },
      {
        id: 'inv-1',
        description: 'Pagamento de Fatura - Itaú',
        amount: 900,
        date: '2027-01-15',
        type: 'expense',
        categoryId: 'cat-mor',
        paid: false,
        createdAt: '2027-01-01',
      },
    ];

    const projections = calculateCashFlowProjections(1000, txs, 12, 2027);
    expect(projections[0].projectedIncome).toBe(5000);
    expect(projections[0].projectedExpense).toBe(2000);
    expect(projections[0].netFlow).toBe(3000);
    expect(projections[0].accumulatedBalance).toBe(4000);
  });
});
