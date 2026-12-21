import { Account, Category, CreditCard, Transaction } from '@/types/finance';
import { getTransactionInvoicePeriod, isInvoicePeriodPaid, isSameId } from './invoiceHelpers';

export type AuditFindingType =
  | 'possible_duplicate'
  | 'orphan_account'
  | 'missing_category_with_nano'
  | 'invoice_payment_mismatch';

export type AuditSeverity = 'warning' | 'error' | 'info';

export interface AuditFinding {
  id: string;
  type: AuditFindingType;
  severity: AuditSeverity;
  title: string;
  description: string;
  amount?: number;
  date?: string;
  transactionIds?: string[];
  suggestedCategoryId?: string;
}

export interface AuditReport {
  periodKey: string;
  checkedAt: string;
  totalTransactionsChecked: number;
  status: 'ok' | 'warning';
  findings: AuditFinding[];
}

/**
 * Executa auditoria determinística sobre as transações de um mês (YYYY-MM).
 * Módulo puro (sem dependência de React/Supabase) — reutilizável na UI, testes e automações.
 */
export function runMonthlyFinancialAudit(params: {
  transactions: Transaction[];
  accounts: Account[];
  creditCards: CreditCard[];
  categories: Category[];
  year: number;
  month: number; // 0-11
  dismissedFindingIds?: string[] | Set<string>;
}): AuditReport {
  const { transactions, accounts, creditCards, categories, year, month, dismissedFindingIds } = params;
  const dismissedSet =
    dismissedFindingIds instanceof Set
      ? dismissedFindingIds
      : new Set(dismissedFindingIds || []);
  const periodKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  const findings: AuditFinding[] = [];

  const getCategoryPath = (categoryId?: string): string => {
    if (!categoryId) return 'Geral';
    const cat = categories.find(c => isSameId(c.id, categoryId));
    if (!cat) return 'Geral';
    if (cat.parentId) {
      const parent = categories.find(c => isSameId(c.id, cat.parentId));
      return parent ? `${parent.name} > ${cat.name}` : cat.name;
    }
    return cat.name;
  };

  const getOriginLabel = (tx: Transaction): string => {
    if (tx.creditCardId) {
      const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
      return card ? `Cartão ${card.name}` : 'Cartão';
    }
    const acc = accounts.find(a => isSameId(a.id, tx.accountId));
    return acc?.name || 'Sem conta';
  };

  // Transações do mês selecionado (conta pela data; cartão pela fatura)
  const monthTxs = transactions.filter(tx => {
    if (tx.ignoreInTotals) return false;
    if (tx.creditCardId) {
      const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
      const p = getTransactionInvoicePeriod(tx, card);
      return p.year === year && p.month === month;
    }
    return Boolean(tx.date && tx.date.startsWith(periodKey));
  });

  // 1. Possíveis duplicidades: mesmo valor + mesma conta/cartão + mesma data OU mesmo valor com Ajuste de Saldo
  const seenPairs = new Set<string>();
  const nonInvoiceDebitTxs = monthTxs.filter(
    t => !/^Pagamento de Fatura\s*-\s*/i.test(t.description || '') && !t.isDecreasing
  );

  for (let i = 0; i < nonInvoiceDebitTxs.length; i++) {
    for (let j = i + 1; j < nonInvoiceDebitTxs.length; j++) {
      const a = nonInvoiceDebitTxs[i];
      const b = nonInvoiceDebitTxs[j];
      if (a.type !== b.type) continue;
      if (Math.abs((Number(a.amount) || 0) - (Number(b.amount) || 0)) > 0.009) continue;
      if ((Number(a.amount) || 0) <= 0) continue;

      const sameOrigin = a.creditCardId
        ? isSameId(a.creditCardId, b.creditCardId)
        : !b.creditCardId && isSameId(a.accountId, b.accountId);
      if (!sameOrigin) continue;

      // Compras parceladas ou com faturas (invoiceDate) diferentes nunca são duplicidade entre si
      if (a.creditCardId && b.creditCardId) {
        if (a.invoiceDate && b.invoiceDate && a.invoiceDate !== b.invoiceDate) continue;
        if (
          a.installmentCurrent &&
          b.installmentCurrent &&
          a.installmentCurrent !== b.installmentCurrent
        ) {
          continue;
        }
        const instA = (a.description || '').match(/\((\d+)\/(\d+)\)/);
        const instB = (b.description || '').match(/\((\d+)\/(\d+)\)/);
        if (instA && instB && instA[1] !== instB[1]) continue;
      }

      const sameDate = a.date === b.date;
      const diffDays =
        a.date && b.date
          ? Math.round(
              Math.abs(new Date(`${a.date}T12:00:00Z`).getTime() - new Date(`${b.date}T12:00:00Z`).getTime()) /
                86400000
            )
          : 999;
      const sameDesc =
        (a.description || '').trim().toLowerCase() !== '' &&
        (a.description || '').trim().toLowerCase() === (b.description || '').trim().toLowerCase();
      const nearDateSameDesc = diffDays >= 1 && diffDays <= 5 && sameDesc;
      const involvesAdjustment =
        /ajuste de saldo/i.test(a.description || '') || /ajuste de saldo/i.test(b.description || '');

      if (sameDate || nearDateSameDesc || involvesAdjustment) {
        const pairKey = [a.id, b.id].sort().join(':');
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        const catA = getCategoryPath(a.categoryId);
        const catB = getCategoryPath(b.categoryId);
        const catLabel = catA === catB ? catA : `${catA} / ${catB}`;
        const originLabel = getOriginLabel(a);
        const noteA = (a.notes || '').trim();
        const noteB = (b.notes || '').trim();
        const notesSuffix =
          noteA || noteB
            ? ` • Obs: "${noteA || 'sem obs'}" / "${noteB || 'sem obs'}"`
            : '';

        findings.push({
          id: `dup-${pairKey}`,
          type: 'possible_duplicate',
          severity: 'warning',
          title: involvesAdjustment
            ? `Possível compensação duplicada (${a.description} / ${b.description})`
            : `Possível lançamento duplicado (${a.description})`,
          description: sameDate
            ? `Dois lançamentos de R$ ${Number(a.amount).toFixed(2).replace('.', ',')} na mesma data (${a.date}): "${a.description}" e "${b.description}" • ${catLabel} • ${originLabel}${notesSuffix}.`
            : nearDateSameDesc
            ? `Dois lançamentos idênticos de R$ ${Number(a.amount).toFixed(2).replace('.', ',')} com ${diffDays} ${diffDays === 1 ? 'dia' : 'dias'} de diferença (${a.date} e ${b.date}): "${a.description}" • ${catLabel} • ${originLabel}${notesSuffix}.`
            : `Lançamento "${a.description}" (${a.date}) e "${b.description}" (${b.date}) possuem o mesmo valor de R$ ${Number(a.amount).toFixed(2).replace('.', ',')} • ${catLabel} • ${originLabel}${notesSuffix}.`,
          amount: Number(a.amount),
          date: a.date,
          transactionIds: [a.id, b.id],
        });
      }
    }
  }

  // 2. Lançamentos órfãos (sem conta e sem cartão)
  const validAccountIds = new Set(accounts.map(a => a.id));
  const validCardIds = new Set(creditCards.map(c => c.id));
  for (const tx of monthTxs) {
    if (tx.type === 'transfer') continue;
    const hasAcc = Boolean(tx.accountId && validAccountIds.has(tx.accountId));
    const hasCard = Boolean(tx.creditCardId && validCardIds.has(tx.creditCardId));
    if (!hasAcc && !hasCard) {
      findings.push({
        id: `orphan-${tx.id}`,
        type: 'orphan_account',
        severity: 'error',
        title: `Lançamento sem conta/cartão (${tx.description})`,
        description: `O lançamento "${tx.description}" (${tx.date}) não está vinculado a nenhuma conta ou cartão ativo.`,
        amount: Number(tx.amount),
        date: tx.date,
        transactionIds: [tx.id],
      });
    }
  }

  // 3. Transações sem categoria válida (caindo em "Geral") que possuem nano-categoria correspondente
  const validCategoryIds = new Set(categories.map(c => c.id));
  const nanoNameToCat = new Map<string, { id: string; name: string }>();
  categories.forEach(cat => {
    if (cat.isArchived) return;
    (cat.nanoCategories || []).forEach(n => {
      if (n.active !== false) {
        nanoNameToCat.set(n.name.trim().toLowerCase(), { id: cat.id, name: cat.name });
      }
    });
  });

  for (const tx of monthTxs) {
    if (tx.type === 'transfer') continue;
    if (/^Pagamento de Fatura\s*-\s*/i.test(tx.description || '')) continue;
    const hasValidCat = Boolean(tx.categoryId && validCategoryIds.has(tx.categoryId));
    if (!hasValidCat) {
      const cleanDesc = (tx.description || '').replace(/\s*\(\d+\/\d+\)\s*$/, '').trim().toLowerCase();
      const suggestedCat = nanoNameToCat.get(cleanDesc);
      if (suggestedCat) {
        findings.push({
          id: `cat-${tx.id}`,
          type: 'missing_category_with_nano',
          severity: 'info',
          title: `Item em "Geral" com categoria conhecida (${tx.description})`,
          description: `"${tx.description}" (${tx.date}) está sem categoria, mas corresponde à subcategoria "${suggestedCat.name}".`,
          amount: Number(tx.amount),
          date: tx.date,
          transactionIds: [tx.id],
          suggestedCategoryId: suggestedCat.id,
        });
      }
    }
  }

  // 4. Faturas de cartão marcadas como pagas sem débito correspondente ou com valor divergente
  const activeCards = creditCards.filter(c => !c.isArchived);
  for (const card of activeCards) {
    const cardTxs = monthTxs.filter(t => isSameId(t.creditCardId, card.id));
    if (cardTxs.length === 0) continue;
    if (!isInvoicePeriodPaid(card, transactions, year, month)) continue;

    const invoiceTotal = cardTxs.reduce(
      (sum, t) => sum + (t.type === 'expense' ? Number(t.amount) : -Number(t.amount)),
      0
    );
    if (invoiceTotal <= 0) continue;

    const expectedDesc = `pagamento de fatura - ${card.name.toLowerCase()}`;
    const debitTx = transactions.find(
      t =>
        !t.creditCardId &&
        (t.description || '').toLowerCase() === expectedDesc &&
        (t.date.startsWith(periodKey) || (t.notes || '').includes(periodKey))
    );

    if (!debitTx) {
      findings.push({
        id: `inv-missing-${card.id}-${periodKey}`,
        type: 'invoice_payment_mismatch',
        severity: 'warning',
        title: `Fatura paga sem débito na conta (${card.name})`,
        description: `A fatura de ${card.name} (${periodKey}) está paga (R$ ${invoiceTotal.toFixed(2).replace('.', ',')}), mas não há lançamento "Pagamento de Fatura - ${card.name}" debitado na conta.`,
        amount: invoiceTotal,
      });
    } else if (Math.abs(Number(debitTx.amount) - invoiceTotal) > 0.05) {
      findings.push({
        id: `inv-diff-${card.id}-${periodKey}`,
        type: 'invoice_payment_mismatch',
        severity: 'warning',
        title: `Divergência no valor pago da fatura (${card.name})`,
        description: `Fatura de ${card.name} soma R$ ${invoiceTotal.toFixed(2).replace('.', ',')}, mas o débito na conta está em R$ ${Number(debitTx.amount).toFixed(2).replace('.', ',')}.`,
        amount: Math.abs(Number(debitTx.amount) - invoiceTotal),
        date: debitTx.date,
        transactionIds: [debitTx.id],
      });
    }
  }

  const activeFindings =
    dismissedSet.size > 0
      ? findings.filter(f => !dismissedSet.has(f.id))
      : findings;

  return {
    periodKey,
    checkedAt: new Date().toISOString(),
    totalTransactionsChecked: monthTxs.length,
    status: activeFindings.length > 0 ? 'warning' : 'ok',
    findings: activeFindings,
  };
}

/**
 * Executa auditoria determinística nos 12 meses de um ano inteiro (ex.: 2027).
 */
export function runAnnualFinancialAudit(params: {
  transactions: Transaction[];
  accounts: Account[];
  creditCards: CreditCard[];
  categories: Category[];
  year: number;
  dismissedFindingIds?: string[] | Set<string>;
}): AuditReport {
  const { transactions, accounts, creditCards, categories, year, dismissedFindingIds } = params;
  const seenIds = new Set<string>();
  const allFindings: AuditFinding[] = [];
  let totalChecked = 0;

  for (let month = 0; month < 12; month++) {
    const monthly = runMonthlyFinancialAudit({
      transactions,
      accounts,
      creditCards,
      categories,
      year,
      month,
      dismissedFindingIds,
    });
    totalChecked += monthly.totalTransactionsChecked;
    for (const f of monthly.findings) {
      if (!seenIds.has(f.id)) {
        seenIds.add(f.id);
        allFindings.push(f);
      }
    }
  }

  allFindings.sort((a, b) => (a.date || '').localeCompare(b.date || ''));

  return {
    periodKey: String(year),
    checkedAt: new Date().toISOString(),
    totalTransactionsChecked: totalChecked,
    status: allFindings.length > 0 ? 'warning' : 'ok',
    findings: allFindings,
  };
}
