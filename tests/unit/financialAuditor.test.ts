import { describe, it, expect } from 'vitest';
import { runAnnualFinancialAudit, runMonthlyFinancialAudit } from '@/lib/financialAuditor';
import { Account, Category, CreditCard, Transaction } from '@/types/finance';

const baseAccounts: Account[] = [
  {
    id: 'acc-itau',
    name: 'Itaú',
    type: 'checking',
    balance: 2000,
    initialBalance: 0,
    color: '#f97316',
    includeInTotal: true,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const baseCategories: Category[] = [
  {
    id: 'cat-prev',
    name: 'Previdência',
    type: 'investment',
    icon: 'PiggyBank',
    color: '#0ea5e9',
    nanoCategories: [{ id: 'n-vgbl', name: 'VGBL' }],
  },
];

const baseCards: CreditCard[] = [
  {
    id: 'card-carrefour',
    name: 'Carrefour',
    brand: 'mastercard',
    color: '#3b82f6',
    limit: 5000,
    closingDay: 2,
    dueDay: 11,
    manualInvoiceStatus: { '2026-12': 'paid' },
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const makeTx = (overrides: Partial<Transaction>): Transaction => ({
  id: 'tx-1',
  description: 'Teste',
  amount: 100,
  date: '2026-12-10',
  type: 'expense',
  categoryId: 'cat-prev',
  accountId: 'acc-itau',
  paid: true,
  createdAt: '2026-12-10T00:00:00Z',
  ...overrides,
});

describe('runMonthlyFinancialAudit', () => {
  it('detects duplicate transactions on the same date and adjustment duplicates', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', description: 'VGBL - 2026', amount: 200, date: '2026-12-15' }),
      makeTx({ id: '2', description: 'Aporte VGBL', amount: 200, date: '2026-12-15' }),
      makeTx({ id: '3', description: 'Manutenção', amount: 69.9, date: '2026-12-08' }),
      makeTx({ id: '4', description: 'Ajuste de Saldo', amount: 69.9, date: '2026-12-17' }),
    ];

    const report = runMonthlyFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: [],
      categories: baseCategories,
      year: 2026,
      month: 11,
    });

    expect(report.status).toBe('warning');
    expect(report.findings.filter(f => f.type === 'possible_duplicate')).toHaveLength(2);
  });

  it('detects orphan transactions without account or card', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', description: 'Sem Conta', accountId: undefined, creditCardId: undefined }),
    ];

    const report = runMonthlyFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: [],
      categories: baseCategories,
      year: 2026,
      month: 11,
    });

    expect(report.findings.some(f => f.type === 'orphan_account')).toBe(true);
  });

  it('detects missing category when description matches a known nano-category', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', description: 'VGBL', categoryId: '' }),
    ];

    const report = runMonthlyFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: [],
      categories: baseCategories,
      year: 2026,
      month: 11,
    });

    expect(report.findings.some(f => f.type === 'missing_category_with_nano')).toBe(true);
  });

  it('detects paid credit card invoice without matching debit in account', () => {
    const txs: Transaction[] = [
      makeTx({
        id: '1',
        description: 'Compra Cartão',
        amount: 350,
        date: '2026-11-20',
        invoiceDate: '2026-12-11',
        accountId: undefined,
        creditCardId: 'card-carrefour',
        paid: true,
      }),
    ];

    const report = runMonthlyFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: baseCards,
      categories: baseCategories,
      year: 2026,
      month: 11,
    });

    expect(report.findings.some(f => f.type === 'invoice_payment_mismatch')).toBe(true);
  });

  it('filters out findings that were dismissed by the user', () => {
    const txs: Transaction[] = [
      makeTx({ id: 'a1', description: 'Lanche', amount: 15, date: '2026-12-13' }),
      makeTx({ id: 'a2', description: 'Lanche', amount: 15, date: '2026-12-13' }),
    ];

    const initial = runMonthlyFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: [],
      categories: baseCategories,
      year: 2026,
      month: 11,
    });
    expect(initial.findings).toHaveLength(1);

    const afterDismiss = runMonthlyFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: [],
      categories: baseCategories,
      year: 2026,
      month: 11,
      dismissedFindingIds: [initial.findings[0].id],
    });
    expect(afterDismiss.status).toBe('ok');
    expect(afterDismiss.findings).toHaveLength(0);
  });

  it('audits all 12 months of a year and detects duplicates across months', () => {
    const txs: Transaction[] = [
      makeTx({ id: 'f1', description: 'Financiamento (15/60)', amount: 1590.95, date: '2027-08-15' }),
      makeTx({ id: 'f2', description: 'Financiamento', amount: 1590.95, date: '2027-08-15' }),
      makeTx({ id: 'f3', description: 'Seguro', amount: 270.1, date: '2027-03-10' }),
    ];

    const annual = runAnnualFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: [],
      categories: baseCategories,
      year: 2027,
    });

    expect(annual.periodKey).toBe('2027');
    expect(annual.totalTransactionsChecked).toBe(3);
    expect(annual.status).toBe('warning');
    expect(annual.findings.filter(f => f.type === 'possible_duplicate')).toHaveLength(1);
    expect(annual.findings[0].date).toBe('2027-08-15');
  });

  it('does not flag credit card installments with different invoiceDate or installment number as duplicates', () => {
    const txs: Transaction[] = [
      makeTx({
        id: 'p1',
        description: 'Remédio - Cezar (2/6)',
        amount: 110.56,
        date: '2026-12-02',
        invoiceDate: '2027-01-20',
        accountId: undefined,
        creditCardId: 'card-carrefour',
        installmentCurrent: 2,
        installmentTotal: 6,
      }),
      makeTx({
        id: 'p2',
        description: 'Remédio - Cezar (3/6)',
        amount: 110.56,
        date: '2026-12-02',
        invoiceDate: '2027-02-20',
        accountId: undefined,
        creditCardId: 'card-carrefour',
        installmentCurrent: 3,
        installmentTotal: 6,
      }),
    ];

    const report = runMonthlyFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: baseCards,
      categories: baseCategories,
      year: 2027,
      month: 0,
    });

    expect(report.findings.filter(f => f.type === 'possible_duplicate')).toHaveLength(0);
  });

  it('detects duplicate transactions up to 5 days apart when description and value match', () => {
    const txs: Transaction[] = [
      makeTx({ id: 's1', description: 'Seguro de Vida - Itaú', amount: 20, date: '2027-01-10' }),
      makeTx({ id: 's2', description: 'Seguro de Vida - Itaú', amount: 20, date: '2027-01-15' }),
      makeTx({ id: 's3', description: 'Outro Gasto', amount: 20, date: '2027-01-11' }),
      makeTx({ id: 's4', description: 'Seguro de Vida - Itaú', amount: 20, date: '2027-01-25' }),
    ];

    const report = runMonthlyFinancialAudit({
      transactions: txs,
      accounts: baseAccounts,
      creditCards: [],
      categories: baseCategories,
      year: 2027,
      month: 0,
    });

    const dups = report.findings.filter(f => f.type === 'possible_duplicate');
    expect(dups).toHaveLength(1);
    expect(dups[0].title).toContain('Seguro de Vida - Itaú');
  });
});
