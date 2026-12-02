import { describe, it, expect } from 'vitest';
import { Transaction } from '@/types/finance';
import {
  buildTransactionSnapshotMap,
  getAuthMetadataSignature,
  getDirtyTransactions,
  getTransactionSyncSignature,
} from '@/lib/supabase/syncDiff';

const makeTx = (overrides: Partial<Transaction> = {}): Transaction => ({
  id: 'tx-1',
  description: 'Supermercado',
  amount: 250.5,
  date: '2026-11-10',
  type: 'expense',
  categoryId: 'cat-1',
  accountId: 'acc-itau',
  paid: true,
  createdAt: '2026-11-10T10:00:00.000Z',
  ...overrides,
});

describe('syncDiff - Differential Cloud Sync', () => {
  it('returns empty dirty list when no transaction changed after initial snapshot', () => {
    const txs = [
      makeTx({ id: 'tx-1', amount: 100 }),
      makeTx({ id: 'tx-2', amount: 200, attachmentUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' }),
    ];

    const snapshots = buildTransactionSnapshotMap(txs);
    const dirty = getDirtyTransactions(txs, snapshots);

    expect(dirty).toHaveLength(0);
  });

  it('detects only the modified transaction across all persisted fields including attachment and notes', () => {
    const tx1 = makeTx({ id: 'tx-1', description: 'Aluguel', amount: 1500 });
    const tx2 = makeTx({ id: 'tx-2', description: 'Holerite', type: 'income', amount: 8000 });
    const tx3 = makeTx({ id: 'tx-3', description: 'Internet', amount: 120, paid: false });

    const snapshots = buildTransactionSnapshotMap([tx1, tx2, tx3]);

    // Edit only tx2 attachment and tx3 paid status
    const updatedTx2 = { ...tx2, attachmentUrl: 'data:image/jpeg;base64,NEW_HOLERITE_CONTENT' };
    const updatedTx3 = { ...tx3, paid: true, notes: 'Pago via PIX' };

    const dirty = getDirtyTransactions([tx1, updatedTx2, updatedTx3], snapshots);

    expect(dirty.map(t => t.id)).toEqual(['tx-2', 'tx-3']);
  });

  it('includes all newly generated installment transactions in a single diff', () => {
    const existing = [makeTx({ id: 'tx-existing' })];
    const snapshots = buildTransactionSnapshotMap(existing);

    const installments = Array.from({ length: 12 }, (_, idx) =>
      makeTx({
        id: `tx-parcel-${idx + 1}`,
        description: `Notebook (${idx + 1}/12)`,
        amount: 300,
        creditCardId: 'card-inter',
        installmentCurrent: idx + 1,
        installmentTotal: 12,
        installmentGroupId: 'group-1',
        paid: idx === 0,
      })
    );

    const dirty = getDirtyTransactions([...installments, ...existing], snapshots);

    expect(dirty).toHaveLength(12);
    expect(dirty.some(t => t.id === 'tx-existing')).toBe(false);
  });

  it('preserves dirty transactions when previous sync failed and snapshot was not updated', () => {
    const initial = [makeTx({ id: 'tx-1', amount: 100 })];
    const snapshots = buildTransactionSnapshotMap(initial);

    const edited = [makeTx({ id: 'tx-1', amount: 150 })];

    // First attempt detects change
    expect(getDirtyTransactions(edited, snapshots)).toHaveLength(1);
    // Simulate failed sync (snapshots not refreshed) -> second attempt still detects change
    expect(getDirtyTransactions(edited, snapshots)).toHaveLength(1);
    // Simulate successful sync -> snapshots refreshed -> no longer dirty
    const nextSnapshots = buildTransactionSnapshotMap(edited);
    expect(getDirtyTransactions(edited, nextSnapshots)).toHaveLength(0);
  });

  it('changes transaction signature when attachment content changes with same length', () => {
    const txA = makeTx({ attachmentUrl: 'data:image/jpeg;base64,AAAAAA' });
    const txB = makeTx({ attachmentUrl: 'data:image/jpeg;base64,AAAAAB' });

    expect(getTransactionSyncSignature(txA)).not.toBe(getTransactionSyncSignature(txB));
  });

  it('generates identical auth metadata signature regardless of key order and changes on update', () => {
    const sig1 = getAuthMetadataSignature(
      { 'cat-b': { '2026-11': 500 }, 'cat-a': { '2026-11': 300 } },
      { 'cat-a': [{ id: 'n1', name: 'Mercado', budgetLimit: 300 }] }
    );
    const sig2 = getAuthMetadataSignature(
      { 'cat-a': { '2026-11': 300 }, 'cat-b': { '2026-11': 500 } },
      { 'cat-a': [{ id: 'n1', name: 'Mercado', budgetLimit: 300 }] }
    );
    const sig3 = getAuthMetadataSignature(
      { 'cat-a': { '2026-11': 350 }, 'cat-b': { '2026-11': 500 } },
      { 'cat-a': [{ id: 'n1', name: 'Mercado', budgetLimit: 300 }] }
    );

    expect(sig1).toBe(sig2);
    expect(sig1).not.toBe(sig3);
  });
});
