import { describe, it, expect } from 'vitest';
import { Category, NanoCategory, Transaction } from '@/types/finance';
import { findBestMatchingNano, getMatchingNanoName } from '@/lib/decreasingExpenses';
import { resolveCategoryIdByNano } from '@/hooks/useTransactionsManager';

const uberNanos: NanoCategory[] = [
  { id: 'n-uber', name: 'Uber', budgetLimit: 150 },
  { id: 'n-uber-aline', name: 'Uber - Aline Trabalho', budgetLimit: 100 },
];

const uberSubcategory: Category = {
  id: 'sub-uber',
  name: 'Uber',
  type: 'expense',
  icon: 'Car',
  color: '#3b82f6',
  parentId: 'cat-transporte',
  nanoCategories: uberNanos,
};

const makeTx = (description: string, tags?: string[]): Transaction => ({
  id: 'tx-1',
  description,
  amount: 25.95,
  date: '2026-11-20',
  type: 'expense',
  categoryId: 'sub-uber',
  paid: false,
  tags,
  createdAt: '2026-11-20T10:00:00.000Z',
});

describe('findBestMatchingNano & getMatchingNanoName - Specificity Priority', () => {
  it('matches "Uber - Aline Trabalho" to the specific nano instead of generic "Uber"', () => {
    const tx = makeTx('Uber - Aline Trabalho');
    const matched = findBestMatchingNano(tx, uberNanos);

    expect(matched?.id).toBe('n-uber-aline');
    expect(getMatchingNanoName(tx, [uberSubcategory])).toBe('uber - aline trabalho');
  });

  it('matches prefixed descriptions like "Uber - Aline Trabalho (Volta)" to the most specific nano', () => {
    const tx = makeTx('Uber - Aline Trabalho (Volta)');
    const matched = findBestMatchingNano(tx, uberNanos);

    expect(matched?.id).toBe('n-uber-aline');
  });

  it('still matches plain "Uber" and "Uber Centro" to the generic "Uber" nano', () => {
    expect(findBestMatchingNano(makeTx('Uber'), uberNanos)?.id).toBe('n-uber');
    expect(findBestMatchingNano(makeTx('Uber Centro'), uberNanos)?.id).toBe('n-uber');
  });

  it('prioritizes explicit nano tag even when description differs', () => {
    const tx = makeTx('Corrida 99', ['Uber - Aline Trabalho']);
    expect(findBestMatchingNano(tx, uberNanos)?.id).toBe('n-uber-aline');
  });

  it('matches "Uber - Aline Trabalho" even when stored in notes under generic "Uber" description', () => {
    const tx: Transaction = {
      ...makeTx('Uber'),
      notes: 'Uber - Aline Trabalho',
    };
    const matched = findBestMatchingNano(tx, uberNanos);

    expect(matched?.id).toBe('n-uber-aline');
    expect(getMatchingNanoName(tx, [uberSubcategory])).toBe('uber - aline trabalho');
  });

  it('keeps generic "Uber" when notes hold an unrelated detail like "RPG"', () => {
    const tx: Transaction = {
      ...makeTx('Uber'),
      notes: 'RPG',
    };
    expect(findBestMatchingNano(tx, uberNanos)?.id).toBe('n-uber');
  });

  it('returns null when no nano matches', () => {
    const tx = makeTx('RPG');
    expect(findBestMatchingNano(tx, uberNanos)).toBeNull();
  });

  it('auto-links parent subcategory when categoryId is empty and description matches a nano-category', () => {
    const categories: Category[] = [
      {
        id: 'cat-supermercado',
        name: 'Supemercados',
        type: 'expense',
        icon: 'ShoppingCart',
        color: '#f97316',
        nanoCategories: [
          { id: 'n-carrefour', name: 'Cartão Carrefour' },
        ],
      },
      {
        id: 'cat-almoco',
        name: 'Lanche/Almoço',
        type: 'expense',
        icon: 'Utensils',
        color: '#f97316',
        nanoCategories: [
          { id: 'n-almoco-fora', name: 'Almoço - Fora' },
        ],
      },
    ];

    expect(resolveCategoryIdByNano('Cartão Carrefour', '', categories, 'expense')).toBe('cat-supermercado');
    expect(resolveCategoryIdByNano('Almoço - Fora (1/3)', 'cat-inexistente', categories, 'expense')).toBe('cat-almoco');
    expect(resolveCategoryIdByNano('Almoço - Fora', 'cat-supermercado', categories, 'expense')).toBe('cat-supermercado');
  });
});
