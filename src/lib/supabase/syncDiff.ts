import { Transaction } from '@/types/finance';

/**
 * Lightweight non-cryptographic FNV-1a 32-bit hash for strings (such as base64 attachments)
 * so snapshot maps stay small in memory while reliably detecting content changes.
 */
export function hashStringFNV1a(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

/**
 * Produces a deterministic signature covering all Supabase-persisted fields of a Transaction.
 * Large strings like attachmentUrl are hashed instead of stored verbatim.
 */
export function getTransactionSyncSignature(tx: Transaction): string {
  const attachmentSig = tx.attachmentUrl
    ? `${tx.attachmentUrl.length}:${hashStringFNV1a(tx.attachmentUrl)}`
    : '';
  const tagsSig = tx.tags && tx.tags.length > 0 ? tx.tags.join(',') : '';

  return [
    tx.id,
    tx.type,
    Number(tx.amount) || 0,
    tx.description || '',
    tx.date || '',
    tx.paid ? '1' : '0',
    tx.accountId || '',
    tx.destinationAccountId || '',
    tx.creditCardId || '',
    tx.categoryId || '',
    tx.invoiceDate || '',
    tx.isRecurring ? '1' : '0',
    tx.recurringPeriod || '',
    tx.recurringGroupId || '',
    tx.installmentCurrent ?? '',
    tx.installmentTotal ?? '',
    tx.installmentGroupId || '',
    tx.ignoreInTotals ? '1' : '0',
    tx.isFavorite ? '1' : '0',
    tx.isFixedCost ? '1' : '0',
    tx.isDecreasing ? '1' : '0',
    tx.initialAmount ?? '',
    tx.linkedDecreasingId || '',
    tx.notes || '',
    tagsSig,
    attachmentSig,
  ].join('|');
}

/**
 * Builds an ID -> signature map representing the last confirmed cloud state.
 */
export function buildTransactionSnapshotMap(transactions: Transaction[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const tx of transactions) {
    map.set(tx.id, getTransactionSyncSignature(tx));
  }
  return map;
}

/**
 * Returns only transactions that are new or whose persisted fields changed
 * compared to the last confirmed cloud snapshot.
 */
export function getDirtyTransactions(
  transactions: Transaction[],
  lastSyncedSnapshots: Map<string, string>
): Transaction[] {
  const dirty: Transaction[] = [];
  for (const tx of transactions) {
    const prevSig = lastSyncedSnapshots.get(tx.id);
    const currentSig = getTransactionSyncSignature(tx);
    if (prevSig !== currentSig) {
      dirty.push(tx);
    }
  }
  return dirty;
}

/**
 * Produces a stable signature for category monthly budgets & nano-categories
 * stored in Supabase auth user_metadata so redundant auth.updateUser calls are skipped.
 */
export function getAuthMetadataSignature(
  monthlyMap: Record<string, Record<string, number>>,
  nanoMap: Record<string, unknown[]>
): string {
  const serialized = JSON.stringify({
    monthly: sortObjectKeys(monthlyMap),
    nano: sortObjectKeys(nanoMap),
  });
  return `${serialized.length}:${hashStringFNV1a(serialized)}`;
}

function sortObjectKeys<T>(record: Record<string, T>): Record<string, T> {
  const sorted: Record<string, T> = {};
  for (const key of Object.keys(record).sort()) {
    const val = record[key];
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      sorted[key] = sortObjectKeys(val as Record<string, unknown>) as T;
    } else {
      sorted[key] = val;
    }
  }
  return sorted;
}
