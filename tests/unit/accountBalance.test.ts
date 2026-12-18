import { describe, it, expect } from 'vitest';
import { Account, Transaction } from '@/types/finance';
import {
  calculateAccountMonthlyBalance,
  getAccountMonthlyStartingBalance,
  getAccountPeriodKey,
} from '@/lib/accountBalance';

const makeAccount = (overrides: Partial<Account> = {}): Account => ({
  id: 'acc-itau',
  name: 'Itaú',
  type: 'checking',
  balance: 9999, // Legacy stored value must be ignored in favor of monthly calculation
  initialBalance: 0,
  color: '#f97316',
  includeInTotal: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

const makeTx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-1',
  description: 'Lançamento',
  amount: 100,
  date: '2026-12-02',
  type: 'expense',
  categoryId: 'cat-1',
  accountId: 'acc-itau',
  paid: true,
  createdAt: '2026-12-02T10:00:00.000Z',
  ...overrides,
});

describe('accountBalance - Monthly Balance & Iniciando o Mês', () => {
  it('computes monthly balance starting at R$ 0,00 when no starting value is set', () => {
    const acc = makeAccount();
    const txs: Transaction[] = [
      makeTx({ id: '1', type: 'income', amount: 1613.54, date: '2026-12-01', paid: true }),
      makeTx({ id: '2', type: 'expense', amount: 713.05, date: '2026-12-02', paid: true }),
      // Pending transaction must not affect current balance
      makeTx({ id: '3', type: 'expense', amount: 500, date: '2026-12-10', paid: false }),
      // Credit card purchase must not affect account balance directly
      makeTx({ id: '4', type: 'expense', amount: 300, date: '2026-12-02', creditCardId: 'card-1', paid: true }),
      // Previous month transaction must not leak into December
      makeTx({ id: '5', type: 'income', amount: 5000, date: '2026-11-25', paid: true }),
    ];

    const res = calculateAccountMonthlyBalance(acc, txs, 2026, 11); // December (0-indexed 11)
    expect(res.periodKey).toBe('2026-12');
    expect(res.startingBalance).toBe(0);
    expect(res.totalIncomeMonth).toBe(1613.54);
    expect(res.totalExpenseMonth).toBe(713.05);
    expect(res.monthNetFlow).toBe(900.49);
    expect(res.currentBalance).toBe(900.49);
  });

  it('adds positive "Iniciando o Mês" value to the monthly balance', () => {
    const acc = makeAccount({
      monthlyStartingBalances: { '2026-12': 500.0 },
    });
    const txs = [
      makeTx({ id: '1', type: 'income', amount: 1613.54, date: '2026-12-01', paid: true }),
      makeTx({ id: '2', type: 'expense', amount: 713.05, date: '2026-12-02', paid: true }),
    ];

    const res = calculateAccountMonthlyBalance(acc, txs, 2026, 11);
    expect(res.startingBalance).toBe(500);
    expect(res.monthNetFlow).toBe(900.49);
    expect(res.currentBalance).toBe(1400.49);
  });

  it('subtracts negative "Iniciando o Mês" value from the monthly balance', () => {
    const acc = makeAccount({
      monthlyStartingBalances: { '2026-12': -1000.49 },
    });
    const txs = [
      makeTx({ id: '1', type: 'income', amount: 1613.54, date: '2026-12-01', paid: true }),
      makeTx({ id: '2', type: 'expense', amount: 713.05, date: '2026-12-02', paid: true }),
    ];

    const res = calculateAccountMonthlyBalance(acc, txs, 2026, 11);
    expect(res.startingBalance).toBe(-1000.49);
    expect(res.monthNetFlow).toBe(900.49);
    expect(res.currentBalance).toBe(-100);
  });

  it('handles transfers in and out and isolates starting balances per month', () => {
    const acc = makeAccount({
      monthlyStartingBalances: {
        '2026-11': 200,
        '2026-12': -50,
      },
    });
    const txs: Transaction[] = [
      makeTx({
        id: 't1',
        type: 'transfer',
        amount: 300,
        accountId: 'acc-other',
        destinationAccountId: 'acc-itau',
        date: '2026-12-05',
        paid: true,
      }),
      makeTx({
        id: 't2',
        type: 'transfer',
        amount: 120,
        accountId: 'acc-itau',
        destinationAccountId: 'acc-other',
        date: '2026-12-06',
        paid: true,
      }),
    ];

    expect(getAccountPeriodKey(2026, 10)).toBe('2026-11');
    expect(getAccountMonthlyStartingBalance(acc, 2026, 10)).toBe(200);
    expect(getAccountMonthlyStartingBalance(acc, 2026, 11)).toBe(-50);

    const resDec = calculateAccountMonthlyBalance(acc, txs, 2026, 11);
    expect(resDec.totalIncomeMonth).toBe(300);
    expect(resDec.totalExpenseMonth).toBe(120);
    expect(resDec.currentBalance).toBe(130); // -50 + 300 - 120
  });

  it('carries over closing balance automatically from Dec/2026 into Jan/2027 and Feb/2027', () => {
    const acc = makeAccount({
      monthlyStartingBalances: {
        '2026-12': 1000,
      },
    });
    const txs: Transaction[] = [
      makeTx({ id: 'd1', type: 'income', amount: 500, date: '2026-12-10', paid: true }),
      makeTx({ id: 'j1', type: 'expense', amount: 200, date: '2027-01-15', paid: true }),
    ];

    const resJan = calculateAccountMonthlyBalance(acc, txs, 2027, 0); // Jan/2027
    expect(resJan.startingBalance).toBe(1500);
    expect(resJan.currentBalance).toBe(1300);

    const resFeb = calculateAccountMonthlyBalance(acc, txs, 2027, 1); // Feb/2027
    expect(resFeb.startingBalance).toBe(1300);
    expect(resFeb.currentBalance).toBe(1300);
  });

  it('debits origin account and credits destination account on paid investment expense', () => {
    const itau = makeAccount({ id: 'acc-itau', monthlyStartingBalances: { '2026-12': 1000 } });
    const prev = makeAccount({ id: 'acc-prev', type: 'investment', monthlyStartingBalances: { '2026-12': 2340.61 } });
    const txs: Transaction[] = [
      makeTx({
        id: 'inv-1',
        type: 'expense',
        amount: 200,
        accountId: 'acc-itau',
        destinationAccountId: 'acc-prev',
        date: '2026-12-15',
        paid: true,
      }),
    ];

    const resItau = calculateAccountMonthlyBalance(itau, txs, 2026, 11);
    const resPrev = calculateAccountMonthlyBalance(prev, txs, 2026, 11);
    expect(resItau.totalExpenseMonth).toBe(200);
    expect(resItau.currentBalance).toBe(800);
    expect(resPrev.totalIncomeMonth).toBe(200);
    expect(resPrev.currentBalance).toBeCloseTo(2540.61, 2);
  });
});
