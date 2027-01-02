'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { Category, AnnualBudgetBaseline, Transaction } from '@/types/finance';
import { formatCurrency } from '@/lib/utils';
import { reconcileAllDecreasingExpenses, getMatchingNanoName, normalizeKey } from '@/lib/decreasingExpenses';
import { getTransactionInvoicePeriod, isSameId } from '@/lib/invoiceHelpers';
import { calculateAccountMonthlyBalance } from '@/lib/accountBalance';
import { fetchBaselinesByYear, saveBudgetBaseline, updateBudgetBaseline, deleteBudgetBaseline, promoteBaselineToOriginal, setDefaultCompareBaseline } from '@/lib/supabase/baselineService';
import { loadUserPreferencesFromSupabase, upsertUserPreferencesToSupabase } from '@/lib/supabase/syncService';
import { BaselineManageModal } from './BaselineManageModal';
import { AnnualReportDrilldownPopover, DrilldownPopoverTarget } from './AnnualReportDrilldownPopover';
import {
  Table,
  ChevronDown,
  ChevronRight,
  Download,
  Calendar,
  Layers,
  TrendingUp,
  TrendingDown,
  MinusCircle,
  HelpCircle,
  Layers3,
  ChevronLeft,
  Camera,
  Lock,
  Eye,
  PiggyBank,
  Percent,
  Wallet,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Pencil,
  Check,
  X,
} from 'lucide-react';

const MONTH_SHORT_NAMES = [
  'JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN',
  'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'
];

interface AnnualMatrixReportViewProps {
  onBack?: () => void;
  onEditTransaction?: (tx: Transaction) => void;
}

export const AnnualMatrixReportView: React.FC<AnnualMatrixReportViewProps> = ({ onBack, onEditTransaction }) => {
  const { transactions, categories, creditCards, accounts, selectedMonth, selectedYear: currentYear, userId, updateCategory } = useFinance();
  const [draggingCategory, setDraggingCategory] = useState<{ id: string; group: 'income' | 'expense' | 'investment' } | null>(null);
  const [dragOverCategoryId, setDragOverCategoryId] = useState<string | null>(null);
  const [reportYear, setReportYear] = useState<number>(currentYear || new Date().getFullYear());
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [expandedSubcategories, setExpandedSubcategories] = useState<Record<string, boolean>>({});
  const [collapsedSections, setCollapsedSections] = useState<{
    income: boolean;
    expense: boolean;
    investment: boolean;
    accounts: boolean;
    investmentAccounts: boolean;
  }>({
    income: false,
    expense: false,
    investment: false,
    accounts: true,
    investmentAccounts: true,
  });
  const [activeTab, setActiveTab] = useState<'all' | 'expense' | 'income' | 'investment' | 'compare'>('all');
  const [drilldownTarget, setDrilldownTarget] = useState<DrilldownPopoverTarget | null>(null);
  const [showRevenuePercentages, setShowRevenuePercentages] = useState(false);

  // Estado das Baselines / Snapshots Congelados (armazenados no Supabase)
  const [baselines, setBaselines] = useState<AnnualBudgetBaseline[]>([]);
  const [selectedBaselineId, setSelectedBaselineId] = useState<string | null>(null);
  const [compareBaselineId, setCompareBaselineId] = useState<string | null>(null);
  const [isBaselineModalOpen, setIsBaselineModalOpen] = useState(false);
  const [baselineModalTab, setBaselineModalTab] = useState<'save' | 'manage'>('save');
  const [isLoadingBaselines, setIsLoadingBaselines] = useState(false);

  // Renda Base mensal por ano (persistida no Supabase em user_preferences.annual_base_incomes)
  const [annualBaseIncomes, setAnnualBaseIncomes] = useState<Record<string, number>>({});
  const [isEditingBaseIncome, setIsEditingBaseIncome] = useState(false);
  const [baseIncomeInput, setBaseIncomeInput] = useState('');

  useEffect(() => {
    if (!userId) return;
    loadUserPreferencesFromSupabase(userId).then(prefs => {
      if (prefs?.annual_base_incomes && typeof prefs.annual_base_incomes === 'object') {
        setAnnualBaseIncomes(prefs.annual_base_incomes);
      }
    });
  }, [userId]);

  const currentYearBaseIncome = Number(annualBaseIncomes[String(reportYear)] || 0);

  const handleStartEditBaseIncome = () => {
    setBaseIncomeInput(
      currentYearBaseIncome > 0
        ? currentYearBaseIncome.toFixed(2).replace('.', ',')
        : ''
    );
    setIsEditingBaseIncome(true);
  };

  const handleSaveBaseIncome = async () => {
    const cleaned = baseIncomeInput.replace(/\./g, '').replace(',', '.').replace(/[^\d.]/g, '');
    const parsed = parseFloat(cleaned);
    const nextValue = !isNaN(parsed) && parsed >= 0 ? Number(parsed.toFixed(2)) : 0;
    const nextMap = { ...annualBaseIncomes, [String(reportYear)]: nextValue };
    setAnnualBaseIncomes(nextMap);
    setIsEditingBaseIncome(false);
    if (userId) {
      await upsertUserPreferencesToSupabase(userId, { annual_base_incomes: nextMap });
    }
  };

  // Carregar snapshots do ano atual selecionado direto do Supabase
  const loadYearBaselines = useCallback(async () => {
    if (!userId) return;
    setIsLoadingBaselines(true);
    try {
      const data = await fetchBaselinesByYear(userId, reportYear);
      setBaselines(data);
      // Se a baseline selecionada anteriormente não pertencer a este ano, desmarca
      setSelectedBaselineId(prev => {
        if (!prev) return null;
        return data.some(b => b.id === prev) ? prev : null;
      });
    } catch (err) {
      console.error(err);
    } finally {
      setIsLoadingBaselines(false);
    }
  }, [userId, reportYear]);

  useEffect(() => {
    loadYearBaselines();
  }, [loadYearBaselines]);

  // Baseline atualmente selecionada para visualização de foto congelada
  const activeBaseline = useMemo(() => {
    if (!selectedBaselineId) return null;
    return baselines.find(b => b.id === selectedBaselineId) || null;
  }, [baselines, selectedBaselineId]);

  // Identificação do Mês Atual para destaque na matriz horizontal baseado estritamente na data real do sistema
  const realToday = new Date();
  const realCurrentYear = realToday.getFullYear();
  const realCurrentMonthIndex = realToday.getMonth();
  const isCurrentYear = reportYear === realCurrentYear;
  const currentMonthIndex = realCurrentMonthIndex;

  // Helper para estilizar a coluna do Mês Atual de forma consistente
  const getCurrentMonthColClass = (mIdx: number, extraClasses = '') => {
    if (!isCurrentYear || mIdx !== currentMonthIndex) {
      return extraClasses;
    }
    return `${extraClasses} bg-teal-500/10 border-x-2 border-teal-500/60 relative`;
  };

  const isCompareMode = activeTab === 'compare';

  // Baseline ativa para comparação (selecionada explicitamente, marcada como padrão ou o item salvo mais atual)
  const effectiveCompareBaseline = useMemo(() => {
    if (compareBaselineId) {
      const found = baselines.find(b => b.id === compareBaselineId);
      if (found) return found;
    }
    const defaultItem = baselines.find(b => b.isDefaultCompare);
    if (defaultItem) return defaultItem;
    const sorted = [...baselines].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    return sorted[0] || null;
  }, [baselines, compareBaselineId]);

  // Mapa de busca rápida por categoria/sub/nano na baseline comparativa
  const compareLookup = useMemo(() => {
    if (!effectiveCompareBaseline) return null;
    const snap = effectiveCompareBaseline.matrixSnapshot;
    
    // catId -> { monthly: number[], total: number }
    const catMap: Record<string, { monthly: number[]; total: number }> = {};
    // subId -> { monthly: number[], total: number }
    const subMap: Record<string, { monthly: number[]; total: number }> = {};
    // subId_nanoKey -> { monthly: number[], total: number }
    const nanoMap: Record<string, { monthly: number[]; total: number }> = {};

    const processCategories = (catList: typeof snap.incomeCategories) => {
      catList.forEach(c => {
        catMap[c.id] = { monthly: c.monthlyValues, total: c.total };
        c.subcategories.forEach(s => {
          subMap[s.id] = { monthly: s.monthlyValues, total: s.total };
          s.nanos.forEach(n => {
            const key = `${s.id}_${normalizeKey(n.name)}`;
            nanoMap[key] = { monthly: n.monthlyValues, total: n.total };
          });
        });
      });
    };

    processCategories(snap.incomeCategories);
    processCategories(snap.expenseCategories);
    if (snap.investmentCategories) {
      processCategories(snap.investmentCategories);
    }

    return {
      catMap,
      subMap,
      nanoMap,
      incomeTotals: snap.monthlyIncomeTotals,
      expenseTotals: snap.monthlyExpenseTotals,
      investmentTotals: snap.monthlyInvestmentTotals,
      netTotals: snap.monthlyNetTotals,
      summary: effectiveCompareBaseline.summaryTotals,
    };
  }, [effectiveCompareBaseline]);

  // Categorias ativas
  const activeCategories = useMemo(() => categories.filter(c => !c.isArchived), [categories]);
  const parentIncomeCategories = useMemo(() => activeCategories.filter(c => !c.parentId && c.type === 'income'), [activeCategories]);
  const parentExpenseCategories = useMemo(() => activeCategories.filter(c => !c.parentId && c.type === 'expense'), [activeCategories]);
  const parentInvestmentCategories = useMemo(() => activeCategories.filter(c => !c.parentId && c.type === 'investment'), [activeCategories]);

  const toggleExpand = (catId: string) => {
    setExpandedCategories(prev => ({ ...prev, [catId]: !prev[catId] }));
  };

  // Reordenação manual de categorias principais (persistida em categories.sort_order no Supabase)
  const persistCategoryOrder = (orderedIds: string[]) => {
    orderedIds.forEach((id, idx) => {
      const cat = categories.find(c => c.id === id);
      if (cat && cat.sortOrder !== idx) {
        updateCategory(id, { sortOrder: idx });
      }
    });
  };

  const handleMoveParentCategory = (
    list: Array<{ id: string }>,
    catId: string,
    direction: 'up' | 'down'
  ) => {
    const ids = list.map(c => c.id);
    const idx = ids.indexOf(catId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= ids.length) return;
    const nextIds = [...ids];
    [nextIds[idx], nextIds[targetIdx]] = [nextIds[targetIdx], nextIds[idx]];
    persistCategoryOrder(nextIds);
  };

  const handleDropParentCategory = (
    list: Array<{ id: string }>,
    sourceId: string,
    targetId: string
  ) => {
    if (!sourceId || sourceId === targetId) return;
    const ids = list.map(c => c.id);
    const fromIdx = ids.indexOf(sourceId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;
    const nextIds = [...ids];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    persistCategoryOrder(nextIds);
  };

  const toggleExpandSubcategory = (subId: string) => {
    setExpandedSubcategories(prev => ({ ...prev, [subId]: !prev[subId] }));
  };

  const toggleSection = (section: 'income' | 'expense' | 'investment' | 'accounts' | 'investmentAccounts') => {
    setCollapsedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const expandAll = () => {
    setCollapsedSections({ income: false, expense: false, investment: false, accounts: false, investmentAccounts: false });
    const nextCats: Record<string, boolean> = {};
    const nextSubs: Record<string, boolean> = {};
    activeCategories.forEach(c => {
      if (!c.parentId) {
        nextCats[c.id] = true;
      } else if (c.nanoCategories && c.nanoCategories.length > 0) {
        nextSubs[c.id] = true;
      }
    });
    setExpandedCategories(nextCats);
    setExpandedSubcategories(nextSubs);
  };

  const collapseAll = () => {
    const hasExpandedNodes =
      Object.values(expandedCategories).some(Boolean) ||
      Object.values(expandedSubcategories).some(Boolean);
    if (hasExpandedNodes) {
      setExpandedCategories({});
      setExpandedSubcategories({});
    } else {
      setCollapsedSections({ income: true, expense: true, investment: true, accounts: true, investmentAccounts: true });
    }
  };

  // Cálculo em tempo real do Saldo Geral das Contas mês a mês (JAN-DEZ) separado em Corrente e Investimento
  const accountsMonthlySummary = useMemo(() => {
    const activeAccs = accounts.filter(a => !a.isArchived);
    const totalByMonth: number[] = Array(12).fill(0);
    const investmentTotalByMonth: number[] = Array(12).fill(0);
    const checkingRows: { account: typeof activeAccs[number]; monthlyBalances: number[] }[] = [];
    const investmentRows: { account: typeof activeAccs[number]; monthlyBalances: number[] }[] = [];

    activeAccs.forEach(acc => {
      const monthlyBalances: number[] = [];
      for (let m = 0; m < 12; m++) {
        const { currentBalance } = calculateAccountMonthlyBalance(acc, transactions, reportYear, m);
        monthlyBalances.push(currentBalance);
        if (acc.type === 'investment') {
          investmentTotalByMonth[m] = Number((investmentTotalByMonth[m] + currentBalance).toFixed(2));
        } else if (acc.includeInTotal) {
          totalByMonth[m] = Number((totalByMonth[m] + currentBalance).toFixed(2));
        }
      }
      if (acc.type === 'investment') {
        investmentRows.push({ account: acc, monthlyBalances });
      } else {
        checkingRows.push({ account: acc, monthlyBalances });
      }
    });
    const refMonthIdx = isCurrentYear ? currentMonthIndex : 11;
    const nowDate = new Date();
    const maxVisibleAbsoluteMonth = nowDate.getFullYear() * 12 + nowDate.getMonth() + 1;
    const investmentVisibleByMonth: boolean[] = Array.from({ length: 12 }, (_, m) => (
      reportYear * 12 + m <= maxVisibleAbsoluteMonth
    ));
    const investmentAccumulatedByMonth: (number | null)[] = [];
    let lastVisibleInvBal = 0;
    for (let m = 0; m < 12; m++) {
      if (investmentVisibleByMonth[m]) {
        const val = investmentTotalByMonth[m] || 0;
        lastVisibleInvBal = val;
        investmentAccumulatedByMonth.push(val);
      } else {
        investmentAccumulatedByMonth.push(null);
      }
    }
    return {
      rows: checkingRows,
      investmentRows,
      totalByMonth,
      investmentTotalByMonth,
      investmentVisibleByMonth,
      investmentAccumulatedByMonth,
      closingTotal: totalByMonth[refMonthIdx] || 0,
      investmentClosingTotal: investmentVisibleByMonth[refMonthIdx]
        ? (investmentTotalByMonth[refMonthIdx] || 0)
        : lastVisibleInvBal,
      investmentAccumulatedTotal: lastVisibleInvBal,
      refMonthIdx,
    };
  }, [accounts, transactions, reportYear, isCurrentYear, currentMonthIndex]);

  // Mapa rápido de transações por Mês e por Categoria/Subcategoria
  // monthIndex (0..11) -> { [categoryId]: number }
  const matrixData = useMemo(() => {
    // Inicializa estrutura de 12 meses
    const monthlyIncomeTotals: number[] = Array(12).fill(0);
    const monthlyExpenseTotals: number[] = Array(12).fill(0);
    const monthlyInvestmentTotals: number[] = Array(12).fill(0);
    const monthlyIncomePending: number[] = Array(12).fill(0);
    const monthlyExpensePending: number[] = Array(12).fill(0);
    const monthlyInvestmentPending: number[] = Array(12).fill(0);
    const catMonthTotals: Record<string, number[]> = {};
    // nanoMonthTotals[subcategoryId][nanoKey] = [m0, m1, ..., m11]
    const nanoMonthTotals: Record<string, Record<string, number[]>> = {};
    const catMonthPaidStatus: Record<string, { count: number; unpaid: number; forecast: number; forecastAmount: number }[]> = {};
    const nanoMonthPaidStatus: Record<string, Record<string, { count: number; unpaid: number; forecast: number; forecastAmount: number }[]>> = {};

    const createEmptyPaidStatus = () => Array.from({ length: 12 }, () => ({ count: 0, unpaid: 0, forecast: 0, forecastAmount: 0 }));

    activeCategories.forEach(c => {
      catMonthTotals[c.id] = Array(12).fill(0);
      catMonthPaidStatus[c.id] = createEmptyPaidStatus();
      if (c.parentId && c.nanoCategories && c.nanoCategories.length > 0) {
        nanoMonthTotals[c.id] = {};
        nanoMonthPaidStatus[c.id] = {};
        c.nanoCategories.forEach(nano => {
          const nKey = normalizeKey(nano.name);
          nanoMonthTotals[c.id][nKey] = Array(12).fill(0);
          nanoMonthPaidStatus[c.id][nKey] = createEmptyPaidStatus();
        });
        nanoMonthTotals[c.id]['_others'] = Array(12).fill(0);
        nanoMonthPaidStatus[c.id]['_others'] = createEmptyPaidStatus();
      }
    });

    // Reconcilia despesas decrescentes com despesas do mesmo mês e mesma nanoTag
    const reconciled = reconcileAllDecreasingExpenses(transactions, creditCards, categories);

    reconciled.forEach(tx => {
      if (tx.ignoreInTotals) return;
      if (/^Pagamento de Fatura\s*-\s*/i.test(tx.description)) return;

      // Respeitar o período exato da fatura do cartão ou a data da transação
      let txYear = 0;
      let txMonth = -1; // 0..11
      let isEffectivelyPaid = Boolean(tx.paid);

      if (tx.creditCardId) {
        const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
        const invoicePeriod = getTransactionInvoicePeriod(tx, card);
        txYear = invoicePeriod.year;
        txMonth = invoicePeriod.month;
        isEffectivelyPaid = Boolean(tx.paid) || Boolean(card?.manualInvoiceStatus?.[invoicePeriod.periodKey] === 'paid');
      } else if (tx.date) {
        const [yStr, mStr] = tx.date.split('-');
        txYear = parseInt(yStr, 10);
        txMonth = parseInt(mStr, 10) - 1; // 0..11
      }

      if (txYear !== reportYear || txMonth < 0 || txMonth > 11) return;

      // Localiza a categoria da transação para saber se é investimento
      const matchedCat = activeCategories.find(c => isSameId(c.id, tx.categoryId));
      const isInvestmentCat = matchedCat?.type === 'investment' ||
        (matchedCat?.parentId && activeCategories.find(p => isSameId(p.id, matchedCat.parentId))?.type === 'investment');

      if (tx.type === 'transfer' && !tx.countTransferAsIncome) return;

      if (tx.type === 'income' || (tx.type === 'transfer' && tx.countTransferAsIncome)) {
        monthlyIncomeTotals[txMonth] += tx.amount;
        if (!isEffectivelyPaid && tx.amount > 0) monthlyIncomePending[txMonth] += tx.amount;
      } else if (isInvestmentCat) {
        monthlyInvestmentTotals[txMonth] += tx.amount;
        if (!isEffectivelyPaid && tx.amount > 0) monthlyInvestmentPending[txMonth] += tx.amount;
      } else if (tx.type === 'expense') {
        monthlyExpenseTotals[txMonth] += tx.amount;
        if (!isEffectivelyPaid && tx.amount > 0) monthlyExpensePending[txMonth] += tx.amount;
      }

      // Mapear com segurança a categoria/subcategoria usando isSameId
      const targetCatId = matchedCat?.id || tx.categoryId;
      if (catMonthTotals[targetCatId]) {
        catMonthTotals[targetCatId][txMonth] += tx.amount;
      }
      if (tx.amount > 0 && catMonthPaidStatus[targetCatId]) {
        catMonthPaidStatus[targetCatId][txMonth].count += 1;
        if (!isEffectivelyPaid) {
          catMonthPaidStatus[targetCatId][txMonth].unpaid += 1;
        }
      }

      // Se a categoria for subcategoria com nanos registradas, computar também na nano correspondente
      if (matchedCat && matchedCat.parentId && matchedCat.nanoCategories && matchedCat.nanoCategories.length > 0) {
        const subId = matchedCat.id;
        const subNanos = matchedCat.nanoCategories;
        const matchedNanoKey = getMatchingNanoName(tx, [matchedCat]);

        if (nanoMonthTotals[subId]) {
          const isKnownNano = matchedNanoKey && subNanos.some(n => normalizeKey(n.name) === matchedNanoKey);
          const resolvedNanoKey = isKnownNano && matchedNanoKey && nanoMonthTotals[subId][matchedNanoKey]
            ? matchedNanoKey
            : '_others';
          nanoMonthTotals[subId][resolvedNanoKey][txMonth] += tx.amount;
          if (tx.amount > 0 && nanoMonthPaidStatus[subId]?.[resolvedNanoKey]) {
            nanoMonthPaidStatus[subId][resolvedNanoKey][txMonth].count += 1;
            if (!isEffectivelyPaid) {
              nanoMonthPaidStatus[subId][resolvedNanoKey][txMonth].unpaid += 1;
            }
            if (tx.isDecreasing) {
              nanoMonthPaidStatus[subId][resolvedNanoKey][txMonth].forecast += 1;
              nanoMonthPaidStatus[subId][resolvedNanoKey][txMonth].forecastAmount += tx.amount;
            }
          }
        }
      }
    });

    // Calcular resultado operacional (receita - despesa), fluxo de caixa líquido (operacional - investimento) e acumulado
    const monthlyOperatingBalance: number[] = Array(12).fill(0);
    const monthlyCashFlow: number[] = Array(12).fill(0);
    const monthlyAccumulated: number[] = Array(12).fill(0);
    let runningAccumulated = 0;

    for (let m = 0; m < 12; m++) {
      monthlyOperatingBalance[m] = monthlyIncomeTotals[m] - monthlyExpenseTotals[m];
      monthlyCashFlow[m] = monthlyOperatingBalance[m] - monthlyInvestmentTotals[m];
      runningAccumulated += monthlyCashFlow[m];
      monthlyAccumulated[m] = runningAccumulated;
    }

    return {
      monthlyIncomeTotals,
      monthlyExpenseTotals,
      monthlyInvestmentTotals,
      monthlyIncomePending,
      monthlyExpensePending,
      monthlyInvestmentPending,
      monthlyOperatingBalance,
      catMonthTotals,
      nanoMonthTotals,
      catMonthPaidStatus,
      nanoMonthPaidStatus,
      monthlyCashFlow,
      monthlyAccumulated,
    };
  }, [transactions, creditCards, categories, activeCategories, reportYear]);

  // Obter valor somado de um mês para uma categoria pai (incluindo subcategorias filhas)
  const getParentCategoryMonthTotal = (parentCat: Category, monthIdx: number) => {
    const parentVal = matrixData.catMonthTotals[parentCat.id]?.[monthIdx] || 0;
    const subs = activeCategories.filter(c => isSameId(c.parentId, parentCat.id));
    const subsVal = subs.reduce((sum, s) => sum + (matrixData.catMonthTotals[s.id]?.[monthIdx] || 0), 0);
    return parentVal + subsVal;
  };

  // Obter total anual de uma categoria pai
  const getParentCategoryAnnualTotal = (parentCat: Category) => {
    let total = 0;
    for (let m = 0; m < 12; m++) {
      total += getParentCategoryMonthTotal(parentCat, m);
    }
    return total;
  };

  // Obter total anual de uma subcategoria
  const getSubcategoryAnnualTotal = (subCat: Category) => {
    const monthly = matrixData.catMonthTotals[subCat.id] || [];
    return monthly.reduce((sum, v) => sum + v, 0);
  };

  // Obter total anual de uma nano-categoria
  const getNanoCategoryAnnualTotal = (subId: string, nanoKey: string) => {
    const monthly = matrixData.nanoMonthTotals[subId]?.[nanoKey] || [];
    return monthly.reduce((sum, v) => sum + v, 0);
  };

  // Filtrar nano-categorias que devem aparecer no relatório anual:
  // - A nano deve estar ativa (active !== false)
  // - Se tiver ano definido (nano.year), deve ser igual ao reportYear
  // - OU se o próprio nome contiver ano (ex: "2026"), só exibe se for o reportYear selecionado ou se tiver movimentação real
  const getVisibleNanosForYear = (sub: Category) => {
    if (!sub.nanoCategories || sub.nanoCategories.length === 0) return [];
    return sub.nanoCategories.filter(nano => {
      // Se estiver desativada explicitamente, não exibe
      if (nano.active === false) return false;

      // Se tiver ano fixado específico (ex: 2026), só exibe no relatório daquele ano
      if (nano.year !== undefined && nano.year !== null) {
        return nano.year === reportYear;
      }

      // Se o próprio nome contiver indicação de ano (ex: "2026", "2027"), respeitar caso não seja o reportYear e tiver total 0
      const nanoKey = normalizeKey(nano.name);
      const nanoAnnual = getNanoCategoryAnnualTotal(sub.id, nanoKey);
      
      const yearMatch = nano.name.match(/\b(20\d\d)\b/);
      if (yearMatch) {
        const foundYear = parseInt(yearMatch[1], 10);
        if (foundYear !== reportYear && nanoAnnual === 0) {
          return false;
        }
      }

      return true;
    });
  };

  // Listener para disparo do botão "Exportar CSV" posicionado no header de Central de Relatórios
  useEffect(() => {
    const onExport = () => handleExportCSV();
    window.addEventListener('poupix:export-annual-matrix-csv', onExport);
    return () => window.removeEventListener('poupix:export-annual-matrix-csv', onExport);
  });

  // Exportar para CSV formatado em matriz horizontal
  const handleExportCSV = () => {
    const headers = ['Grupo / Categoria', ...MONTH_SHORT_NAMES, 'TOTAL ANUAL'];
    const rows: string[][] = [];

    // Receitas (Ordenadas do maior para o menor valor)
    rows.push(['--- RECEITAS ---', ...Array(13).fill('')]);
    [...parentIncomeCategories]
      .sort((a, b) => {
        const hasA = typeof a.sortOrder === 'number';
        const hasB = typeof b.sortOrder === 'number';
        if (hasA && hasB && a.sortOrder !== b.sortOrder) return (a.sortOrder as number) - (b.sortOrder as number);
        if (hasA && !hasB) return -1;
        if (!hasA && hasB) return 1;
        return getParentCategoryAnnualTotal(b) - getParentCategoryAnnualTotal(a);
      })
      .forEach(p => {
        const monthVals = MONTH_SHORT_NAMES.map((_, m) => getParentCategoryMonthTotal(p, m).toFixed(2).replace('.', ','));
        rows.push([`"${p.name}"`, ...monthVals, getParentCategoryAnnualTotal(p).toFixed(2).replace('.', ',')]);
        const subs = activeCategories
          .filter(c => isSameId(c.parentId, p.id))
          .sort((a, b) => getSubcategoryAnnualTotal(b) - getSubcategoryAnnualTotal(a));
        subs.forEach(s => {
        const subMonthVals = MONTH_SHORT_NAMES.map((_, m) => (matrixData.catMonthTotals[s.id]?.[m] || 0).toFixed(2).replace('.', ','));
        rows.push([`"   - ${s.name}"`, ...subMonthVals, getSubcategoryAnnualTotal(s).toFixed(2).replace('.', ',')]);
        const visibleNanos = getVisibleNanosForYear(s);
        if (visibleNanos.length > 0) {
          visibleNanos.forEach(nano => {
            const nanoKey = normalizeKey(nano.name);
            const nanoVals = MONTH_SHORT_NAMES.map((_, m) => (matrixData.nanoMonthTotals[s.id]?.[nanoKey]?.[m] || 0).toFixed(2).replace('.', ','));
            rows.push([`"      * ${nano.name}"`, ...nanoVals, getNanoCategoryAnnualTotal(s.id, nanoKey).toFixed(2).replace('.', ',')]);
          });
        }
      });
    });
    rows.push([
      '"TOTAL RECEITAS"',
      ...matrixData.monthlyIncomeTotals.map(v => v.toFixed(2).replace('.', ',')),
      matrixData.monthlyIncomeTotals.reduce((a, b) => a + b, 0).toFixed(2).replace('.', ',')
    ]);

    // Despesas
    rows.push(['--- DESPESAS ---', ...Array(13).fill('')]);
    parentExpenseCategories.forEach(p => {
      const monthVals = MONTH_SHORT_NAMES.map((_, m) => getParentCategoryMonthTotal(p, m).toFixed(2).replace('.', ','));
      rows.push([`"${p.name}"`, ...monthVals, getParentCategoryAnnualTotal(p).toFixed(2).replace('.', ',')]);
      const subs = activeCategories.filter(c => isSameId(c.parentId, p.id));
      subs.forEach(s => {
        const subMonthVals = MONTH_SHORT_NAMES.map((_, m) => (matrixData.catMonthTotals[s.id]?.[m] || 0).toFixed(2).replace('.', ','));
        rows.push([`"   - ${s.name}"`, ...subMonthVals, getSubcategoryAnnualTotal(s).toFixed(2).replace('.', ',')]);
        const visibleNanos = getVisibleNanosForYear(s);
        if (visibleNanos.length > 0) {
          visibleNanos.forEach(nano => {
            const nanoKey = normalizeKey(nano.name);
            const nanoVals = MONTH_SHORT_NAMES.map((_, m) => (matrixData.nanoMonthTotals[s.id]?.[nanoKey]?.[m] || 0).toFixed(2).replace('.', ','));
            rows.push([`"      * ${nano.name}"`, ...nanoVals, getNanoCategoryAnnualTotal(s.id, nanoKey).toFixed(2).replace('.', ',')]);
          });
        }
      });
    });
    rows.push([
      '"TOTAL DESPESAS"',
      ...matrixData.monthlyExpenseTotals.map(v => v.toFixed(2).replace('.', ',')),
      matrixData.monthlyExpenseTotals.reduce((a, b) => a + b, 0).toFixed(2).replace('.', ',')
    ]);

    // Fluxo de Caixa
    rows.push([
      '"BALANÇO DO MÊS (SALDO)"',
      ...matrixData.monthlyCashFlow.map(v => v.toFixed(2).replace('.', ',')),
      matrixData.monthlyCashFlow.reduce((a, b) => a + b, 0).toFixed(2).replace('.', ',')
    ]);
    rows.push([
      '"SALDO ACUMULADO"',
      ...matrixData.monthlyAccumulated.map(v => v.toFixed(2).replace('.', ',')),
      matrixData.monthlyAccumulated[11].toFixed(2).replace('.', ',')
    ]);

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map(r => r.join(';'))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Poupix_Matriz_Horizontal_${reportYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Totais Anuais para Cards de Resumo e Snapshot
  const currentAnnualIncome = matrixData.monthlyIncomeTotals.reduce((a, b) => a + b, 0);
  const currentAnnualExpense = matrixData.monthlyExpenseTotals.reduce((a, b) => a + b, 0);
  const currentAnnualInvestment = matrixData.monthlyInvestmentTotals.reduce((a, b) => a + b, 0);
  const currentAnnualCashFlow = currentAnnualIncome - currentAnnualExpense - currentAnnualInvestment;

  const totalAnnualIncome = activeBaseline
    ? activeBaseline.summaryTotals.totalIncome
    : currentAnnualIncome;

  const totalAnnualExpense = activeBaseline
    ? activeBaseline.summaryTotals.totalExpense
    : currentAnnualExpense;

  const totalAnnualInvestment = activeBaseline
    ? (activeBaseline.summaryTotals.totalInvestment || 0)
    : currentAnnualInvestment;

  const totalAnnualCashFlow = activeBaseline
    ? activeBaseline.summaryTotals.netBalance
    : currentAnnualCashFlow;

  // Helper para abrir o Popover Flutuante Drilldown com as transações da célula
  const handleOpenDrilldown = useCallback((
    e: React.MouseEvent<HTMLElement>,
    options: {
      parentCategory?: { id: string; name: string; color?: string; icon?: string };
      subcategory?: { id: string; name: string; color?: string; icon?: string };
      nanoName?: string;
      monthIndex?: number; // 0..11 ou undefined para o ano todo
      amount: number;
    }
  ) => {
    e.stopPropagation();
    if (options.amount <= 0) return;

    const parentCat = options.parentCategory;
    const subCat = options.subcategory;
    const nanoName = options.nanoName;
    const mIdx = options.monthIndex;

    const targetRect = e.currentTarget.getBoundingClientRect();
    const anchorRect = {
      top: targetRect.top,
      bottom: targetRect.bottom,
      left: targetRect.left,
      right: targetRect.right,
      width: targetRect.width,
      height: targetRect.height,
    };

    const reconciled = reconcileAllDecreasingExpenses(transactions, creditCards, categories);

    const filtered = reconciled.filter(tx => {
      if (tx.ignoreInTotals) return false;
      if (/^Pagamento de Fatura\s*-\s*/i.test(tx.description)) return false;

      // Filtro de Ano e Mês
      let txYear = 0;
      let txMonth = -1;
      if (tx.creditCardId) {
        const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
        const invoicePeriod = getTransactionInvoicePeriod(tx, card);
        txYear = invoicePeriod.year;
        txMonth = invoicePeriod.month;
      } else if (tx.date) {
        const [yStr, mStr] = tx.date.split('-');
        txYear = parseInt(yStr, 10);
        txMonth = parseInt(mStr, 10) - 1;
      }

      if (txYear !== reportYear) return false;
      if (mIdx !== undefined && txMonth !== mIdx) return false;

      // Filtro de Categoria/Subcategoria/Nano
      if (nanoName && subCat) {
        if (!isSameId(tx.categoryId, subCat.id)) return false;
        const fullSubCat = categories.find(c => isSameId(c.id, subCat.id));
        const matchedKey = fullSubCat ? getMatchingNanoName(tx, [fullSubCat]) : undefined;
        const targetKey = normalizeKey(nanoName);
        if (matchedKey !== targetKey) return false;
      } else if (subCat) {
        if (!isSameId(tx.categoryId, subCat.id)) return false;
      } else if (parentCat) {
        const subIds = new Set([parentCat.id, ...categories.filter(c => isSameId(c.parentId, parentCat.id)).map(c => c.id)]);
        if (!subIds.has(tx.categoryId)) return false;
      }

      return true;
    });

    const monthLabel = mIdx !== undefined ? `${MONTH_SHORT_NAMES[mIdx]}/${reportYear}` : `Ano ${reportYear}`;

    let compareInfo: DrilldownPopoverTarget['compareInfo'];
    if (isCompareMode && compareLookup && effectiveCompareBaseline) {
      let baseEntry: { monthly: number[]; total: number } | undefined;
      if (nanoName && subCat) {
        baseEntry = compareLookup.nanoMap[`${subCat.id}_${normalizeKey(nanoName)}`];
      } else if (subCat) {
        baseEntry = compareLookup.subMap[subCat.id];
      } else if (parentCat) {
        baseEntry = compareLookup.catMap[parentCat.id];
      }
      const baselineAmount = baseEntry
        ? (mIdx !== undefined ? (baseEntry.monthly[mIdx] || 0) : (baseEntry.total || 0))
        : 0;
      const targetCatId = subCat?.id || parentCat?.id;
      const isExpense = targetCatId
        ? categories.find(c => isSameId(c.id, targetCatId))?.type === 'expense'
        : false;
      compareInfo = {
        baselineTitle: effectiveCompareBaseline.title,
        baselineAmount,
        diffAmount: options.amount - baselineAmount,
        isExpense,
      };
    }

    setDrilldownTarget({
      parentCategoryName: parentCat?.name,
      subcategoryName: subCat?.name,
      nanoName,
      categoryColor: subCat?.color || parentCat?.color || '#14b8a6',
      categoryIcon: subCat?.icon || parentCat?.icon || 'tag',
      monthName: monthLabel,
      transactions: filtered,
      totalAmount: options.amount,
      anchorRect,
      compareInfo,
    });
  }, [transactions, creditCards, categories, reportYear, isCompareMode, compareLookup, effectiveCompareBaseline]);

  // Resumo informativo mês a mês de Despesas Previstas (restantes / decrescentes) do ano
  const forecastMonthlySummary = useMemo(() => {
    const reconciled = reconcileAllDecreasingExpenses(transactions, creditCards, categories);
    const totals = new Array<number>(12).fill(0);
    const txsByMonth: Transaction[][] = Array.from({ length: 12 }, () => []);
    const allTxs: Transaction[] = [];

    reconciled.forEach(tx => {
      if (tx.type !== 'expense' || !tx.isDecreasing || tx.ignoreInTotals) return;
      const amt = Number(tx.amount) || 0;
      if (amt <= 0) return;

      let y = 0;
      let m = -1;
      if (tx.creditCardId) {
        const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
        const p = getTransactionInvoicePeriod(tx, card);
        y = p.year;
        m = p.month;
      } else if (tx.date) {
        const [yy, mm] = tx.date.split('-').map(Number);
        y = yy;
        m = mm - 1;
      }
      if (y !== reportYear || m < 0 || m > 11) return;

      totals[m] = Number((totals[m] + amt).toFixed(2));
      txsByMonth[m].push(tx);
      allTxs.push(tx);
    });

    const totalAnnual = Number(totals.reduce((s, v) => s + v, 0).toFixed(2));
    return { totals, totalAnnual, txsByMonth, allTxs };
  }, [transactions, creditCards, categories, reportYear]);

  const handleOpenForecastDrilldown = useCallback(
    (e: React.MouseEvent, monthIdx?: number) => {
      e.stopPropagation();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const list = monthIdx !== undefined ? forecastMonthlySummary.txsByMonth[monthIdx] : forecastMonthlySummary.allTxs;
      const total = monthIdx !== undefined ? forecastMonthlySummary.totals[monthIdx] : forecastMonthlySummary.totalAnnual;
      if (list.length === 0) return;

      setDrilldownTarget({
        parentCategoryName: 'Despesas Previstas',
        categoryColor: '#f59e0b',
        categoryIcon: 'trending-down',
        monthName: monthIdx !== undefined ? `${MONTH_SHORT_NAMES[monthIdx]}/${reportYear}` : `Ano ${reportYear}`,
        transactions: list,
        totalAmount: total,
        anchorRect: {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        },
      });
    },
    [forecastMonthlySummary, reportYear]
  );

  // Helper para renderizar célula comparativa de desvio respeitando a regra tipográfica:
  // - category: Mantém como está (branco com ênfase)
  // - subcategory: Como está, porém sem o negrito (font-normal)
  // - nano: Cinza normal sem destaque (text-slate-400 font-normal)
  const renderCellWithDiff = (
    currentVal: number,
    baseVal: number | undefined,
    type: 'income' | 'expense' | 'investment' | 'net',
    level: 'category' | 'subcategory' | 'nano' = 'category',
    monthIdx?: number,
    targetPerc?: number,
    isFullyPaid?: boolean,
    hasForecast?: boolean,
    forecastRemaining?: number
  ) => {
    // Formatação do valor principal
    const formatValue = (val: number) => {
      if (type === 'net') {
        // Fluxo de caixa líquido ou acumulado pode ser positivo, negativo ou zero
        if (Math.abs(val) > 0.001) {
          return formatCurrency(val);
        }
        return 'R$ 0,00';
      }
      return val > 0 ? formatCurrency(val) : '-';
    };

    // Definição das classes de texto, tamanho e peso com distinção nítida por nível hierárquico
    // No nível principal (category), aplica-se a cor correspondente (verde para receitas, vermelho para despesas, azul claro para investimentos)
    let textClass = 'text-sm font-bold text-white';
    if (level === 'category') {
      if (type === 'income') {
        textClass = 'text-sm font-bold text-emerald-400';
      } else if (type === 'expense') {
        textClass = 'text-sm font-bold text-rose-400';
      } else if (type === 'investment') {
        textClass = 'text-sm font-bold text-sky-400';
      }
    } else if (level === 'subcategory') {
      if (isFullyPaid && currentVal > 0) {
        if (type === 'income') {
          textClass = 'text-[11.5px] font-normal text-emerald-400/70';
        } else if (type === 'expense') {
          textClass = 'text-[11.5px] font-normal text-rose-400/70';
        } else if (type === 'investment') {
          textClass = 'text-[11.5px] font-normal text-sky-400/70';
        } else {
          textClass = 'text-[11.5px] font-normal text-slate-300';
        }
      } else {
        textClass = 'text-[11.5px] font-normal text-slate-300';
      }
    } else if (level === 'nano') {
      if (type === 'expense' && hasForecast && currentVal > 0) {
        textClass = 'text-[10.5px] font-normal text-amber-400/75';
      } else if (isFullyPaid && currentVal > 0) {
        if (type === 'income') {
          textClass = 'text-[10.5px] font-normal text-emerald-400/55';
        } else if (type === 'expense') {
          textClass = 'text-[10.5px] font-normal text-rose-400/55';
        } else if (type === 'investment') {
          textClass = 'text-[10.5px] font-normal text-sky-400/55';
        } else {
          textClass = 'text-[10.5px] font-normal text-slate-500';
        }
      } else {
        textClass = 'text-[10.5px] font-normal text-slate-500';
      }
    }

    if (type === 'net') {
      textClass = `text-sm ${currentVal >= 0 ? 'text-emerald-400' : 'text-rose-400'} font-bold`;
    }

    if (!isCompareMode || baseVal === undefined) {
      const formatted = formatValue(currentVal);

      // Micro-badge vertical de Meta % quando o botão estiver ativo em células mensais de despesa/investimento
      let monthPercBadge = null;
      if (showRevenuePercentages && monthIdx !== undefined && currentVal > 0 && (type === 'expense' || type === 'investment')) {
        const referenceIncome =
          currentYearBaseIncome > 0
            ? currentYearBaseIncome
            : displayIncomeTotals[monthIdx] || 0;
        const referenceLabel =
          currentYearBaseIncome > 0
            ? `da Renda Base ${reportYear} (${formatCurrency(currentYearBaseIncome)})`
            : `da receita de ${MONTH_SHORT_NAMES[monthIdx]}`;
        if (referenceIncome > 0) {
          const actualPerc = (currentVal / referenceIncome) * 100;
          const hasTarget = typeof targetPerc === 'number' && targetPerc > 0;
          const isOverTarget = hasTarget && actualPerc > targetPerc;

          let badgeColor = 'text-slate-400 bg-slate-800/60 border-slate-700/60';
          let indicatorIcon = '●';

          if (hasTarget) {
            if (isOverTarget) {
              badgeColor = 'text-rose-300 bg-rose-950/60 border-rose-500/50';
              indicatorIcon = '▲';
            } else {
              badgeColor = 'text-emerald-300 bg-emerald-950/60 border-emerald-500/50';
              indicatorIcon = '●';
            }
          }

          monthPercBadge = (
            <span
              className={`text-[9px] font-semibold tracking-tight px-1 py-0.2 rounded border inline-flex items-center gap-0.5 mt-0.5 whitespace-nowrap ${badgeColor}`}
              title={
                hasTarget
                  ? `${actualPerc.toFixed(1)}% ${referenceLabel} (Meta: ${targetPerc}% - ${isOverTarget ? 'Acima' : 'Dentro'})`
                  : `${actualPerc.toFixed(1)}% ${referenceLabel}`
              }
            >
              <span>{actualPerc.toFixed(1)}%</span>
              <span className="text-[7px] leading-none">{indicatorIcon}</span>
            </span>
          );
        }
      }

      const forecastPrefix =
        level === 'nano' && type === 'expense' && hasForecast && currentVal > 0 && forecastRemaining && forecastRemaining > 0 ? (
          <span
            className="text-[9px] text-amber-300/45 mr-1 font-normal"
            title={`Restante previsto: ${formatCurrency(forecastRemaining)}`}
          >
            ({forecastRemaining.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
          </span>
        ) : null;

      if (monthPercBadge) {
        return (
          <div className="flex flex-col items-end leading-tight py-0.5 whitespace-nowrap">
            <span className={`tabular-nums ${textClass}`}>
              {forecastPrefix}
              {formatted === '-' ? <span className="text-slate-600 font-normal">-</span> : formatted}
            </span>
            {monthPercBadge}
          </div>
        );
      }

      return (
        <span className={`text-right tabular-nums whitespace-nowrap ${textClass}`}>
          {forecastPrefix}
          {formatted === '-' ? <span className="text-slate-600 font-normal">-</span> : formatted}
        </span>
      );
    }

    const diff = currentVal - baseVal;
    const isZero = Math.abs(diff) < 0.01;

    let diffColor = 'text-slate-500';
    let indicator = '';

    if (!isZero) {
      if (type === 'expense') {
        // Gastou a mais que o plano = ruim (vermelho)
        // Gastou a menos que o plano = economia (verde)
        if (diff > 0) {
          diffColor = 'text-rose-400 font-bold';
          indicator = '▲';
        } else {
          diffColor = 'text-emerald-400 font-bold';
          indicator = '▼';
        }
      } else {
        // Receitas ou Resultado Líquido: maior = bom (verde), menor = ruim (vermelho)
        if (diff > 0) {
          diffColor = 'text-emerald-400 font-bold';
          indicator = '▲';
        } else {
          diffColor = 'text-rose-400 font-bold';
          indicator = '▼';
        }
      }
    }

    const mainValText = formatValue(currentVal);

    // Se o valor principal for nulo/zero/traço mas tiver baseVal ou vice-versa, exibe em linha única ou compacto
    if (mainValText === '-') {
      return (
        <span className={`text-right tabular-nums whitespace-nowrap ${textClass}`}>
          <span className="text-slate-600 font-normal">-</span>
        </span>
      );
    }

    return (
      <div className="flex flex-col items-end leading-tight py-0.5 whitespace-nowrap">
        <span className={`tabular-nums ${textClass}`}>
          {mainValText}
        </span>
        <span className={`text-[9px] tabular-nums flex items-center gap-0.5 whitespace-nowrap ${diffColor}`}>
          {isZero ? (
            <span className="text-slate-500">meta ok</span>
          ) : (
            <>
              <span>{diff > 0 ? `+${formatCurrency(diff)}` : formatCurrency(diff)}</span>
              <span className="text-[8px]">{indicator}</span>
            </>
          )}
        </span>
      </div>
    );
  };
  const displayIncomeTotals = activeBaseline
    ? activeBaseline.matrixSnapshot.monthlyIncomeTotals
    : matrixData.monthlyIncomeTotals;

  const displayExpenseTotals = activeBaseline
    ? activeBaseline.matrixSnapshot.monthlyExpenseTotals
    : matrixData.monthlyExpenseTotals;

  const displayInvestmentTotals = activeBaseline
    ? (activeBaseline.matrixSnapshot.monthlyInvestmentTotals || Array(12).fill(0))
    : matrixData.monthlyInvestmentTotals;

  const displayOperatingTotals = useMemo(() => {
    return MONTH_SHORT_NAMES.map((_, m) => {
      const inc = displayIncomeTotals[m] || 0;
      const exp = displayExpenseTotals[m] || 0;
      return inc - exp;
    });
  }, [displayIncomeTotals, displayExpenseTotals]);

  const displayNetTotals = activeBaseline
    ? activeBaseline.matrixSnapshot.monthlyNetTotals
    : matrixData.monthlyCashFlow;

  const displayAccumulatedTotals = useMemo(() => {
    if (activeBaseline) {
      let acc = 0;
      return displayNetTotals.map(v => {
        acc += v;
        return acc;
      });
    }
    return matrixData.monthlyAccumulated;
  }, [activeBaseline, displayNetTotals, matrixData.monthlyAccumulated]);

  // Lista de Categorias de Receita
  const displayIncomeCategories = useMemo(() => {
    if (activeBaseline) {
      return activeBaseline.matrixSnapshot.incomeCategories;
    }
    return [...parentIncomeCategories]
      .sort((a, b) => {
        const hasA = typeof a.sortOrder === 'number';
        const hasB = typeof b.sortOrder === 'number';
        if (hasA && hasB && a.sortOrder !== b.sortOrder) return (a.sortOrder as number) - (b.sortOrder as number);
        if (hasA && !hasB) return -1;
        if (!hasA && hasB) return 1;
        return getParentCategoryAnnualTotal(b) - getParentCategoryAnnualTotal(a);
      })
      .map(cat => ({
        id: cat.id,
        name: cat.name,
        type: cat.type,
        color: cat.color,
        icon: cat.icon,
        targetRevenuePercentage: cat.targetRevenuePercentage,
        monthlyValues: MONTH_SHORT_NAMES.map((_, m) => getParentCategoryMonthTotal(cat, m)),
        total: getParentCategoryAnnualTotal(cat),
        subcategories: activeCategories
          .filter(c => isSameId(c.parentId, cat.id))
          .sort((a, b) => getSubcategoryAnnualTotal(b) - getSubcategoryAnnualTotal(a))
          .map(sub => ({
            id: sub.id,
            name: sub.name,
            color: sub.color,
            icon: sub.icon,
            monthlyValues: MONTH_SHORT_NAMES.map((_, m) => matrixData.catMonthTotals[sub.id]?.[m] || 0),
            total: getSubcategoryAnnualTotal(sub),
            nanos: getVisibleNanosForYear(sub)
              .map(nano => {
                const nanoKey = normalizeKey(nano.name);
                return {
                  name: nano.name,
                  monthlyValues: MONTH_SHORT_NAMES.map((_, m) => matrixData.nanoMonthTotals[sub.id]?.[nanoKey]?.[m] || 0),
                  total: getNanoCategoryAnnualTotal(sub.id, nanoKey),
                };
              })
              .sort((a, b) => b.total - a.total),
          })),
      }));
  }, [activeBaseline, parentIncomeCategories, activeCategories, matrixData, reportYear]);

  // Lista de Categorias de Despesa
  const displayExpenseCategories = useMemo(() => {
    if (activeBaseline) {
      return activeBaseline.matrixSnapshot.expenseCategories;
    }
    return [...parentExpenseCategories]
      .sort((a, b) => {
        const hasA = typeof a.sortOrder === 'number';
        const hasB = typeof b.sortOrder === 'number';
        if (hasA && hasB && a.sortOrder !== b.sortOrder) return (a.sortOrder as number) - (b.sortOrder as number);
        if (hasA && !hasB) return -1;
        if (!hasA && hasB) return 1;
        return getParentCategoryAnnualTotal(b) - getParentCategoryAnnualTotal(a);
      })
      .map(cat => ({
        id: cat.id,
        name: cat.name,
        type: cat.type,
        color: cat.color,
        icon: cat.icon,
        targetRevenuePercentage: cat.targetRevenuePercentage,
        monthlyValues: MONTH_SHORT_NAMES.map((_, m) => getParentCategoryMonthTotal(cat, m)),
        total: getParentCategoryAnnualTotal(cat),
        subcategories: activeCategories
          .filter(c => isSameId(c.parentId, cat.id))
          .sort((a, b) => getSubcategoryAnnualTotal(b) - getSubcategoryAnnualTotal(a))
          .map(sub => ({
            id: sub.id,
            name: sub.name,
            color: sub.color,
            icon: sub.icon,
            monthlyValues: MONTH_SHORT_NAMES.map((_, m) => matrixData.catMonthTotals[sub.id]?.[m] || 0),
            total: getSubcategoryAnnualTotal(sub),
            nanos: getVisibleNanosForYear(sub)
              .map(nano => {
                const nanoKey = normalizeKey(nano.name);
                return {
                  name: nano.name,
                  monthlyValues: MONTH_SHORT_NAMES.map((_, m) => matrixData.nanoMonthTotals[sub.id]?.[nanoKey]?.[m] || 0),
                  total: getNanoCategoryAnnualTotal(sub.id, nanoKey),
                };
              })
              .sort((a, b) => b.total - a.total),
          })),
      }));
  }, [activeBaseline, parentExpenseCategories, activeCategories, matrixData, reportYear]);

  // Lista de Categorias de Investimento
  const displayInvestmentCategories = useMemo(() => {
    if (activeBaseline && activeBaseline.matrixSnapshot.investmentCategories) {
      return activeBaseline.matrixSnapshot.investmentCategories;
    }
    return [...parentInvestmentCategories]
      .sort((a, b) => {
        const hasA = typeof a.sortOrder === 'number';
        const hasB = typeof b.sortOrder === 'number';
        if (hasA && hasB && a.sortOrder !== b.sortOrder) return (a.sortOrder as number) - (b.sortOrder as number);
        if (hasA && !hasB) return -1;
        if (!hasA && hasB) return 1;
        return getParentCategoryAnnualTotal(b) - getParentCategoryAnnualTotal(a);
      })
      .map(cat => ({
        id: cat.id,
        name: cat.name,
        type: cat.type,
        color: cat.color,
        icon: cat.icon,
        targetRevenuePercentage: cat.targetRevenuePercentage,
        monthlyValues: MONTH_SHORT_NAMES.map((_, m) => getParentCategoryMonthTotal(cat, m)),
        total: getParentCategoryAnnualTotal(cat),
        subcategories: activeCategories
          .filter(c => isSameId(c.parentId, cat.id))
          .sort((a, b) => getSubcategoryAnnualTotal(b) - getSubcategoryAnnualTotal(a))
          .map(sub => ({
            id: sub.id,
            name: sub.name,
            color: sub.color,
            icon: sub.icon,
            monthlyValues: MONTH_SHORT_NAMES.map((_, m) => matrixData.catMonthTotals[sub.id]?.[m] || 0),
            total: getSubcategoryAnnualTotal(sub),
            nanos: getVisibleNanosForYear(sub)
              .map(nano => {
                const nanoKey = normalizeKey(nano.name);
                return {
                  name: nano.name,
                  monthlyValues: MONTH_SHORT_NAMES.map((_, m) => matrixData.nanoMonthTotals[sub.id]?.[nanoKey]?.[m] || 0),
                  total: getNanoCategoryAnnualTotal(sub.id, nanoKey),
                };
              })
              .sort((a, b) => b.total - a.total),
          })),
      }));
  }, [activeBaseline, parentInvestmentCategories, activeCategories, matrixData, reportYear]);

  // Função para salvar snapshot da tela atual na nuvem
  const handleSaveSnapshot = async (type: 'original' | 'revision', notes?: string) => {
    if (!userId) return;

    // Constrói árvore estruturada com categorias, subcategorias e nanos
    const buildCategoryTree = (type: 'income' | 'expense') => {
      const parents = activeCategories.filter(c => !c.parentId && c.type === type);
      return parents.map(p => {
        const pMonthly = MONTH_SHORT_NAMES.map((_, m) => getParentCategoryMonthTotal(p, m));
        const pTotal = getParentCategoryAnnualTotal(p);
        const subs = activeCategories
          .filter(c => isSameId(c.parentId, p.id))
          .sort((a, b) => getSubcategoryAnnualTotal(b) - getSubcategoryAnnualTotal(a));
        
        const subItems = subs.map(s => {
          const sMonthly = MONTH_SHORT_NAMES.map((_, m) => matrixData.catMonthTotals[s.id]?.[m] || 0);
          const sTotal = getSubcategoryAnnualTotal(s);
          const visibleNanos = getVisibleNanosForYear(s);
          
          const nanoItems = visibleNanos
            .map(nano => {
              const nanoKey = normalizeKey(nano.name);
              const nMonthly = MONTH_SHORT_NAMES.map((_, m) => matrixData.nanoMonthTotals[s.id]?.[nanoKey]?.[m] || 0);
              const nTotal = getNanoCategoryAnnualTotal(s.id, nanoKey);
              return {
                name: nano.name,
                monthlyValues: nMonthly,
                total: nTotal,
              };
            })
            .sort((a, b) => b.total - a.total);

          return {
            id: s.id,
            name: s.name,
            color: s.color,
            icon: s.icon,
            monthlyValues: sMonthly,
            total: sTotal,
            nanos: nanoItems,
          };
        });

        return {
          id: p.id,
          name: p.name,
          type: p.type,
          color: p.color,
          icon: p.icon,
          monthlyValues: pMonthly,
          total: pTotal,
          subcategories: subItems,
        };
      });
    };

    const snapshotPayload = {
      incomeCategories: buildCategoryTree('income'),
      expenseCategories: buildCategoryTree('expense'),
      monthlyIncomeTotals: [...matrixData.monthlyIncomeTotals],
      monthlyExpenseTotals: [...matrixData.monthlyExpenseTotals],
      monthlyNetTotals: [...matrixData.monthlyCashFlow],
    };

    const existingRevisions = baselines.filter(b => b.type === 'revision');
    const revisionNumber = type === 'revision' ? (existingRevisions.length >= 12 ? 12 : existingRevisions.length + 1) : null;
    const title = type === 'original'
      ? `Plano Original ${reportYear}`
      : `Revisão - ${new Date().toLocaleDateString('pt-BR')}`;

    // Se já existe uma base original e estamos salvando como original, sobrescreve a existente
    const existingOriginal = baselines.find(b => b.type === 'original');
    if (type === 'original' && existingOriginal) {
      await updateBudgetBaseline(existingOriginal.id, {
        title,
        notes,
        matrixSnapshot: snapshotPayload,
        summaryTotals: {
          totalIncome: currentAnnualIncome,
          totalExpense: currentAnnualExpense,
          netBalance: currentAnnualCashFlow,
        },
      });
    } else {
      await saveBudgetBaseline(userId, {
        userId,
        year: reportYear,
        type,
        revisionNumber,
        title,
        notes,
        matrixSnapshot: snapshotPayload,
        summaryTotals: {
          totalIncome: currentAnnualIncome,
          totalExpense: currentAnnualExpense,
          netBalance: currentAnnualCashFlow,
        },
      });
    }

    await loadYearBaselines();
  };

  // Congelamento automático mensal (a partir do dia 01 de cada mês, 1x por mês)
  const autoMonthlySnapshotRef = useRef<string | null>(null);
  useEffect(() => {
    if (!userId || transactions.length === 0) return;
    const now = new Date();
    if (reportYear !== now.getFullYear()) return;
    const monthKey = `${userId}_${now.getFullYear()}_${now.getMonth()}`;
    if (autoMonthlySnapshotRef.current === monthKey) return;
    autoMonthlySnapshotRef.current = monthKey;

    let cancelled = false;
    (async () => {
      try {
        const existing = await fetchBaselinesByYear(userId, reportYear);
        if (cancelled) return;
        const alreadyHasThisMonth = existing.some(b => {
          const d = new Date(b.createdAt);
          return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
        });
        if (!alreadyHasThisMonth) {
          await handleSaveSnapshot('revision', 'Congelamento automático mensal');
        }
      } catch (err) {
        console.error('[AnnualMatrixReportView] Falha no congelamento automático mensal:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, reportYear, transactions.length]);

  // Atualizar snapshot existente com os dados atuais da tela
  const handleOverwriteSnapshot = async (id: string) => {
    if (!userId) return;
    const target = baselines.find(b => b.id === id);
    if (!target) return;

    // Reconstrói a árvore atual
    const buildCategoryTree = (type: 'income' | 'expense') => {
      const parents = activeCategories.filter(c => !c.parentId && c.type === type);
      return parents.map(p => {
        const pMonthly = MONTH_SHORT_NAMES.map((_, m) => getParentCategoryMonthTotal(p, m));
        const pTotal = getParentCategoryAnnualTotal(p);
        const subs = activeCategories
          .filter(c => isSameId(c.parentId, p.id))
          .sort((a, b) => getSubcategoryAnnualTotal(b) - getSubcategoryAnnualTotal(a));
        
        const subItems = subs.map(s => {
          const sMonthly = MONTH_SHORT_NAMES.map((_, m) => matrixData.catMonthTotals[s.id]?.[m] || 0);
          const sTotal = getSubcategoryAnnualTotal(s);
          const visibleNanos = getVisibleNanosForYear(s);
          
          const nanoItems = visibleNanos
            .map(nano => {
              const nanoKey = normalizeKey(nano.name);
              const nMonthly = MONTH_SHORT_NAMES.map((_, m) => matrixData.nanoMonthTotals[s.id]?.[nanoKey]?.[m] || 0);
              const nTotal = getNanoCategoryAnnualTotal(s.id, nanoKey);
              return {
                name: nano.name,
                monthlyValues: nMonthly,
                total: nTotal,
              };
            })
            .sort((a, b) => b.total - a.total);

          return {
            id: s.id,
            name: s.name,
            color: s.color,
            icon: s.icon,
            monthlyValues: sMonthly,
            total: sTotal,
            nanos: nanoItems,
          };
        });

        return {
          id: p.id,
          name: p.name,
          type: p.type,
          color: p.color,
          icon: p.icon,
          monthlyValues: pMonthly,
          total: pTotal,
          subcategories: subItems,
        };
      });
    };

    const snapshotPayload = {
      incomeCategories: buildCategoryTree('income'),
      expenseCategories: buildCategoryTree('expense'),
      monthlyIncomeTotals: [...matrixData.monthlyIncomeTotals],
      monthlyExpenseTotals: [...matrixData.monthlyExpenseTotals],
      monthlyNetTotals: [...matrixData.monthlyCashFlow],
    };

    await updateBudgetBaseline(id, {
      matrixSnapshot: snapshotPayload,
      summaryTotals: {
        totalIncome: currentAnnualIncome,
        totalExpense: currentAnnualExpense,
        netBalance: currentAnnualCashFlow,
      },
    });

    await loadYearBaselines();
  };

  // Excluir snapshot do Supabase
  const handleDeleteBaseline = async (id: string) => {
    await deleteBudgetBaseline(id);
    if (selectedBaselineId === id) {
      setSelectedBaselineId(null);
    }
    await loadYearBaselines();
  };

  // Renomear snapshot no Supabase
  const handleRenameBaseline = async (id: string, newTitle: string) => {
    await updateBudgetBaseline(id, { title: newTitle });
    await loadYearBaselines();
  };

  // Promover revisão para Base Original do ano
  const handlePromoteToOriginal = async (id: string) => {
    if (!userId) return;
    await promoteBaselineToOriginal(userId, reportYear, id);
    await loadYearBaselines();
  };

  // Definir (ou limpar) item padrão do modo Comparativo
  const handleToggleDefaultCompare = async (id: string | null) => {
    if (!userId) return;
    await setDefaultCompareBaseline(userId, reportYear, id);
    setCompareBaselineId(null);
    await loadYearBaselines();
  };

  return (
    <div className="space-y-4 animate-fadeIn">
      {/* Barra Superior de Controle do Relatório Horizontal */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 shadow-lg">
        {/* Esquerda: Título + Seletor de Ano */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-teal-500/10 border border-teal-500/20 text-teal-400 shrink-0">
              <Table className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <span>Demonstrativo Consolidado Anual</span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-teal-500/20 text-teal-300">
                  {reportYear}
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                Visão horizontal detalhada mês a mês de receitas, despesas e fluxo de caixa acumulado.
              </p>
            </div>
          </div>

          {/* Seletor de Ano */}
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-2 py-1">
            <button
              type="button"
              onClick={() => setReportYear(y => y - 1)}
              className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition-colors"
              title="Ano anterior"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-bold text-white tabular-nums">{reportYear}</span>
            <button
              type="button"
              onClick={() => setReportYear(y => y + 1)}
              className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition-colors"
              title="Próximo ano"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Direita: Filtros e Ações agrupados */}
        <div className="flex flex-wrap items-center xl:justify-end gap-2">

          {/* Grupo 1: Filtro de Visão (Completo | Receitas | Despesas | Investimentos) */}
          <div className="flex items-center bg-slate-950 border border-slate-800 p-0.5 rounded-xl text-xs gap-0.5">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer ${
                activeTab === 'all'
                  ? 'bg-slate-800 text-white font-semibold shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Completo
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('income')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer ${
                activeTab === 'income'
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Receitas
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('expense')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer ${
                activeTab === 'expense'
                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Despesas
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('investment')}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer ${
                activeTab === 'investment'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Investimentos
            </button>
          </div>

          {/* Grupo 2: Análises (Comparativo | % Metas) */}
          <div className="flex items-center bg-slate-950 border border-slate-800 p-0.5 rounded-xl text-xs gap-0.5">
            <button
              type="button"
              onClick={() => {
                setActiveTab('compare');
                setCompareBaselineId(null);
                if (selectedBaselineId) setSelectedBaselineId(null);
              }}
              className={`px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'compare'
                  ? 'bg-gradient-to-r from-amber-500/30 to-amber-600/30 text-amber-300 border border-amber-500/60 shadow-sm'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Comparar valores realizados em tempo real contra a meta congelada da Base/Revisão"
            >
              <span>Comparativo</span>
              {baselines.length > 0 && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowRevenuePercentages(prev => !prev)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer ${
                showRevenuePercentages
                  ? 'bg-sky-500/25 text-sky-300 border border-sky-500/60'
                  : 'text-slate-400 hover:text-white'
              }`}
              title="Exibir percentual de comprometimento da receita em cada mês e comparar com a meta"
            >
              <span>% Metas</span>
              {showRevenuePercentages && (
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
              )}
            </button>
          </div>

          {/* Grupo 3: Árvore (Expandir | Recolher) */}
          <div className="flex items-center bg-slate-950 border border-slate-800 p-0.5 rounded-xl text-xs gap-0.5">
            <button
              type="button"
              onClick={expandAll}
              className="px-3 py-1.5 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg font-medium transition-all cursor-pointer"
              title="Expandir todas as subcategorias"
            >
              Expandir
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="px-3 py-1.5 hover:bg-slate-800 text-slate-400 hover:text-white rounded-lg font-medium transition-all cursor-pointer"
              title="Recolher subcategorias"
            >
              Recolher
            </button>
          </div>

          {/* Grupo 4: Baselines (Congelar | Visualizar) */}
          <div className="flex items-center bg-slate-950 border border-slate-800 p-0.5 rounded-xl text-xs gap-0.5">
            <button
              type="button"
              onClick={() => {
                setBaselineModalTab('save');
                setIsBaselineModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border border-teal-500/40"
              title="Tirar uma foto congelada do planejamento atual deste ano"
            >
              <Camera className="w-3.5 h-3.5 text-teal-400" />
              <span>Congelar</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setBaselineModalTab('manage');
                setIsBaselineModalOpen(true);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium transition-all cursor-pointer ${
                activeBaseline
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/60 hover:bg-amber-500/30'
                  : 'hover:bg-slate-800 text-slate-400 hover:text-white'
              }`}
              title="Visualizar versões congeladas e revisões salvas"
            >
              {activeBaseline ? (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>
                {activeBaseline
                  ? (activeBaseline.type === 'original' ? 'Base Inicial' : String(new Date(activeBaseline.createdAt).getFullYear()))
                  : `Visualizar (${baselines.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Banner Informativo no Modo Comparativo */}
      {isCompareMode && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-gradient-to-r from-amber-950/40 via-slate-900 to-slate-900 border border-amber-500/40 text-amber-200 text-xs shadow-lg animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
              <span className="text-base">⚖️</span>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold text-white text-sm">
                  Modo Comparativo de Desvios
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40">
                  Tempo Real vs. Meta Congelada
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Valores em verde indicam economia em despesas ou superávit em receitas. Valores em vermelho indicam estouro orçamentário.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            {baselines.length > 0 ? (
              <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1">
                <span className="text-[11px] text-slate-400 font-medium">Comparar com:</span>
                <select
                  value={effectiveCompareBaseline?.id || ''}
                  onChange={(e) => setCompareBaselineId(e.target.value)}
                  className="bg-transparent text-amber-300 font-bold text-xs focus:outline-none cursor-pointer"
                >
                  {[...baselines]
                    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                    .map(b => (
                      <option key={b.id} value={b.id} className="bg-slate-900 text-white">
                        {b.title}
                      </option>
                    ))}
                </select>
              </div>
            ) : (
              <span className="text-[11px] text-amber-400 font-semibold px-2 py-1 bg-amber-500/10 rounded-lg border border-amber-500/30">
                Nenhuma foto congelada salva para comparar
              </span>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-semibold transition-colors cursor-pointer"
            >
              Sair
            </button>
          </div>
        </div>
      )}

      {/* Banner Informativo quando uma versão congelada estiver ativa */}
      {activeBaseline && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs shadow-lg animate-fadeIn">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-white text-sm">
                  {activeBaseline.title}
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/30 text-amber-300 border border-amber-500/50 uppercase">
                  Somente Leitura (Foto Congelada)
                </span>
              </div>
              <p className="text-[11px] text-amber-300/80 mt-0.5">
                {activeBaseline.notes || 'Snapshot histórico congelado para comparação anual.'} • Gravado em{' '}
                {new Date(activeBaseline.createdAt).toLocaleDateString('pt-BR')} às{' '}
                {new Date(activeBaseline.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
            <button
              type="button"
              onClick={() => setSelectedBaselineId(null)}
              className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-xl font-semibold transition-colors cursor-pointer"
            >
              Voltar ao Tempo Real
            </button>
            <button
              type="button"
              onClick={() => setIsBaselineModalOpen(true)}
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl font-bold transition-colors cursor-pointer"
            >
              Trocar Versão
            </button>
          </div>
        </div>
      )}

      {/* Cards de Resumo Anual no Topo da Planilha */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        {/* Card Editável: Renda Base do Ano */}
        <div className="bg-slate-900/60 border border-slate-800/80 hover:border-amber-500/40 rounded-2xl p-3 flex items-center justify-between transition-colors">
          <div className="min-w-0 flex-1 pr-2">
            <span className="text-slate-400 text-[11px] flex items-center gap-1.5">
              <span>Renda Base {reportYear}</span>
              {!isEditingBaseIncome && (
                <button
                  type="button"
                  onClick={handleStartEditBaseIncome}
                  className="text-slate-500 hover:text-amber-300 transition-colors cursor-pointer"
                  title={`Editar Renda Base de ${reportYear}`}
                >
                  <Pencil className="w-3 h-3" />
                </button>
              )}
            </span>
            {isEditingBaseIncome ? (
              <div className="flex items-center gap-1 mt-1">
                <input
                  type="text"
                  autoFocus
                  value={baseIncomeInput}
                  onChange={e => setBaseIncomeInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') handleSaveBaseIncome();
                    if (e.key === 'Escape') setIsEditingBaseIncome(false);
                  }}
                  placeholder="9.060,00"
                  className="w-full bg-slate-950 border border-amber-500/60 rounded-lg px-2 py-0.5 text-sm font-bold text-amber-300 outline-none tabular-nums"
                />
                <button
                  type="button"
                  onClick={handleSaveBaseIncome}
                  className="p-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shrink-0"
                  title="Salvar"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingBaseIncome(false)}
                  className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
                  title="Cancelar"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleStartEditBaseIncome}
                className="text-left text-base font-bold text-amber-300 hover:text-amber-200 transition-colors cursor-pointer block truncate tabular-nums"
                title="Clique para definir ou alterar sua renda base mensal"
              >
                {currentYearBaseIncome > 0 ? formatCurrency(currentYearBaseIncome) : 'Definir...'}
              </button>
            )}
          </div>
          <Wallet className="w-6 h-6 text-amber-400/40 shrink-0" />
        </div>

        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-3 flex items-center justify-between">
          <div>
            <span className="text-slate-400 text-[11px] block">Receitas Totais {reportYear}</span>
            <span className="text-base font-bold text-emerald-400">{formatCurrency(totalAnnualIncome)}</span>
            {isCompareMode && compareLookup && (
              <span className={`text-[10px] block font-semibold ${totalAnnualIncome >= compareLookup.summary.totalIncome ? 'text-emerald-400' : 'text-rose-400'}`}>
                {totalAnnualIncome >= compareLookup.summary.totalIncome ? '+' : ''}
                {formatCurrency(totalAnnualIncome - compareLookup.summary.totalIncome)} vs. meta
              </span>
            )}
          </div>
          <TrendingUp className="w-6 h-6 text-emerald-400/40" />
        </div>

        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-3 flex items-center justify-between">
          <div>
            <span className="text-slate-400 text-[11px] block">Despesas Totais {reportYear}</span>
            <span className="text-base font-bold text-rose-400">{formatCurrency(totalAnnualExpense)}</span>
            {isCompareMode && compareLookup && (
              <span className={`text-[10px] block font-semibold ${totalAnnualExpense <= compareLookup.summary.totalExpense ? 'text-emerald-400' : 'text-rose-400'}`}>
                {totalAnnualExpense > compareLookup.summary.totalExpense ? '+' : ''}
                {formatCurrency(totalAnnualExpense - compareLookup.summary.totalExpense)} vs. meta
              </span>
            )}
          </div>
          <TrendingDown className="w-6 h-6 text-rose-400/40" />
        </div>

        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-3 flex items-center justify-between">
          <div>
            <span className="text-slate-400 text-[11px] block">Investimentos Totais {reportYear}</span>
            <span className="text-base font-bold text-sky-400">{formatCurrency(totalAnnualInvestment)}</span>
            {isCompareMode && compareLookup && (
              <span className={`text-[10px] block font-semibold ${(totalAnnualInvestment) >= (compareLookup.summary.totalInvestment || 0) ? 'text-emerald-400' : 'text-sky-400'}`}>
                {(totalAnnualInvestment) >= (compareLookup.summary.totalInvestment || 0) ? '+' : ''}
                {formatCurrency(totalAnnualInvestment - (compareLookup.summary.totalInvestment || 0))} vs. meta
              </span>
            )}
          </div>
          <PiggyBank className="w-6 h-6 text-sky-400/40" />
        </div>

        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-3 flex items-center justify-between">
          <div>
            <span className="text-slate-400 text-[11px] block">Saldo Livre Final (Caixa)</span>
            <span className={`text-base font-bold ${totalAnnualCashFlow >= 0 ? 'text-teal-400' : 'text-rose-400'}`}>
              {formatCurrency(totalAnnualCashFlow)}
            </span>
            {isCompareMode && compareLookup && (
              <span className={`text-[10px] block font-semibold ${totalAnnualCashFlow >= compareLookup.summary.netBalance ? 'text-teal-400' : 'text-rose-400'}`}>
                {totalAnnualCashFlow >= compareLookup.summary.netBalance ? '+' : ''}
                {formatCurrency(totalAnnualCashFlow - compareLookup.summary.netBalance)} vs. meta
              </span>
            )}
          </div>
          <Layers className="w-6 h-6 text-teal-400/40" />
        </div>
      </div>

      {/* Grade Matricial Horizontal (Tabela com Colunas dos 12 Meses) */}
      <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl shadow-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse min-w-[1100px]">
            {/* Cabeçalho da Matriz */}
            <thead>
              <tr className="bg-slate-950 border-b border-slate-800 text-slate-300">
                <th className="p-3 sticky left-0 z-20 bg-slate-950 font-bold uppercase tracking-wider text-[11px] w-72 min-w-[285px] border-r border-slate-800/80 shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                  <div className="flex items-center justify-between">
                    <span>{reportYear} / Categorias</span>
                    <span className="text-[10px] text-sky-400/90 font-semibold lowercase tracking-normal">
                      meta %
                    </span>
                  </div>
                </th>
                {MONTH_SHORT_NAMES.map((m, mIdx) => {
                  const isCurrent = isCurrentYear && mIdx === currentMonthIndex;
                  return (
                    <th
                      key={m}
                      className={`p-2.5 text-right font-bold text-[11px] min-w-[80px] transition-colors ${
                        isCurrent
                          ? 'bg-teal-500/20 text-teal-300 border-x-2 border-teal-500/80 ring-1 ring-teal-500/50'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-end gap-1">
                        <span>{m}</span>
                        {isCurrent && (
                          <span className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse" title="Mês Atual" />
                        )}
                      </div>
                    </th>
                  );
                })}
                <th className="p-2.5 text-right font-bold text-[11px] min-w-[105px] bg-slate-900/90 text-teal-300 border-l border-slate-800">
                  TOTAL
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-800/40 text-slate-200">
              {/* ================= SEÇÃO: RECEITAS ================= */}
              {(activeTab === 'all' || activeTab === 'income' || activeTab === 'compare') && (
                <>
                  <tr
                    onClick={() => toggleSection('income')}
                    className="bg-emerald-950/40 hover:bg-emerald-950/60 text-emerald-300 font-bold border-t border-b border-emerald-500/30 cursor-pointer transition-colors select-none"
                    title={collapsedSections.income ? 'Expandir receitas' : 'Recolher receitas'}
                  >
                    <td className="p-2.5 pl-3 sticky left-0 z-10 bg-emerald-950/90 border-r border-slate-800 shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                      <div className="flex items-center gap-2">
                        {collapsedSections.income ? (
                          <ChevronRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                        <span>RECEITAS</span>
                      </div>
                    </td>
                    {displayIncomeTotals.map((tot, idx) => {
                      const pendingVal = !activeBaseline ? (matrixData.monthlyIncomePending[idx] || 0) : 0;
                      return (
                        <td key={idx} className={getCurrentMonthColClass(idx, 'p-2.5 text-right tabular-nums font-semibold align-top')}>
                          {renderCellWithDiff(tot, compareLookup?.incomeTotals[idx], 'income')}
                          {pendingVal > 0.005 && (
                            <span className="block text-[9.5px] font-normal text-emerald-200/60 leading-tight mt-0.5 whitespace-nowrap" title="Falta receber neste mês">
                              {pendingVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="p-2.5 text-right tabular-nums font-black text-emerald-400 bg-emerald-950/60 border-l border-slate-800 align-top">
                      {renderCellWithDiff(totalAnnualIncome, compareLookup?.summary.totalIncome, 'income')}
                      {!activeBaseline && matrixData.monthlyIncomePending.reduce((a, b) => a + b, 0) > 0.005 && (
                        <span className="block text-[9.5px] font-normal text-emerald-200/60 leading-tight mt-0.5 whitespace-nowrap" title="Total que falta receber no ano">
                          {matrixData.monthlyIncomePending.reduce((a, b) => a + b, 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      )}
                    </td>
                  </tr>

                  {/* Categorias de Receita */}
                  {!collapsedSections.income && displayIncomeCategories.map((cat, catIdx) => {
                    const annualTot = cat.total;
                    const subs = cat.subcategories;
                    const isExpanded = Boolean(expandedCategories[cat.id]);
                    const baseCat = compareLookup?.catMap[cat.id];
                    const canReorder = !activeBaseline && displayIncomeCategories.length > 1;
                    const isDragOver = dragOverCategoryId === cat.id && draggingCategory?.group === 'income';

                    return (
                      <React.Fragment key={cat.id}>
                        <tr
                          draggable={canReorder}
                          onDragStart={() => canReorder && setDraggingCategory({ id: cat.id, group: 'income' })}
                          onDragOver={(e) => {
                            if (canReorder && draggingCategory?.group === 'income') {
                              e.preventDefault();
                              setDragOverCategoryId(cat.id);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (canReorder && draggingCategory?.group === 'income') {
                              handleDropParentCategory(displayIncomeCategories, draggingCategory.id, cat.id);
                            }
                            setDraggingCategory(null);
                            setDragOverCategoryId(null);
                          }}
                          onDragEnd={() => {
                            setDraggingCategory(null);
                            setDragOverCategoryId(null);
                          }}
                          className={`hover:bg-slate-800/30 transition-colors group ${isDragOver ? 'border-t-2 border-t-emerald-400' : ''}`}
                        >
                          <td className="p-2.5 pl-3 sticky left-0 z-10 bg-slate-900/95 border-r border-slate-800 text-sm font-semibold text-white shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {canReorder && (
                                  <span
                                    className="text-slate-600 group-hover:text-slate-400 cursor-grab active:cursor-grabbing shrink-0 transition-colors"
                                    title="Arraste para reordenar"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </span>
                                )}
                                {subs.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => toggleExpand(cat.id)}
                                    className="p-0.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                    )}
                                  </button>
                                )}
                                <span className="truncate">{cat.name}</span>
                              </div>
                              {canReorder && (
                                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                  <button
                                    type="button"
                                    disabled={catIdx === 0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleMoveParentCategory(displayIncomeCategories, cat.id, 'up');
                                    }}
                                    className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                                    title="Mover para cima"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={catIdx === displayIncomeCategories.length - 1}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleMoveParentCategory(displayIncomeCategories, cat.id, 'down');
                                    }}
                                    className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                                    title="Mover para baixo"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          </td>
                          {MONTH_SHORT_NAMES.map((_, m) => {
                            const val = cat.monthlyValues[m] || 0;
                            return (
                              <td
                                key={m}
                                onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, monthIndex: m, amount: val })}
                                className={getCurrentMonthColClass(
                                  m,
                                  `p-2 text-right tabular-nums text-slate-300 ${val > 0 ? 'cursor-pointer hover:bg-slate-800/60 hover:text-white transition-colors' : ''}`
                                )}
                                title={val > 0 ? `Ver lançamentos de ${cat.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                              >
                                {renderCellWithDiff(val, baseCat?.monthly[m], 'income')}
                              </td>
                            );
                          })}
                          <td
                            onClick={(e) => annualTot > 0 && handleOpenDrilldown(e, { parentCategory: cat, amount: annualTot })}
                            className={`p-2 text-right tabular-nums font-bold text-white bg-slate-900/50 border-l border-slate-800 ${
                              annualTot > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                            }`}
                            title={annualTot > 0 ? `Ver lançamentos anuais de ${cat.name}` : undefined}
                          >
                            {renderCellWithDiff(annualTot, baseCat?.total, 'income')}
                          </td>
                        </tr>

                        {/* Subcategorias de Receita */}
                        {isExpanded && subs.map(sub => {
                          const subAnnual = sub.total;
                          const hasNanos = sub.nanos && sub.nanos.length > 0;
                          const isSubExpanded = Boolean(expandedSubcategories[sub.id]);
                          const baseSub = compareLookup?.subMap[sub.id];

                          return (
                            <React.Fragment key={sub.id}>
                              <tr className="bg-slate-950/40 hover:bg-slate-800/20 text-xs">
                                <td className="p-2 pl-9 sticky left-0 z-10 bg-slate-950/95 border-r border-slate-800 text-slate-400 font-normal shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                                  <div className="flex items-center gap-1.5">
                                    {hasNanos ? (
                                      <button
                                        type="button"
                                        onClick={() => toggleExpandSubcategory(sub.id)}
                                        className="p-0.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                        title={isSubExpanded ? "Recolher divisões" : "Expandir divisões"}
                                      >
                                        {isSubExpanded ? (
                                          <ChevronDown className="w-3 h-3 text-emerald-400" />
                                        ) : (
                                          <ChevronRight className="w-3 h-3 text-slate-400" />
                                        )}
                                      </button>
                                    ) : (
                                      <span className="w-3 inline-block text-center text-slate-600">•</span>
                                    )}
                                    <span className="truncate">{sub.name}</span>
                                  </div>
                                </td>
                                {MONTH_SHORT_NAMES.map((_, m) => {
                                  const val = sub.monthlyValues[m] || 0;
                                  const subMonthStatus = matrixData.catMonthPaidStatus[sub.id]?.[m];
                                  const isSubMonthFullyPaid = Boolean(subMonthStatus && subMonthStatus.count > 0 && subMonthStatus.unpaid === 0);
                                  return (
                                    <td
                                      key={m}
                                      onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, monthIndex: m, amount: val })}
                                      className={getCurrentMonthColClass(
                                        m,
                                        `p-2 text-right tabular-nums ${val > 0 ? 'cursor-pointer hover:bg-slate-800/60 hover:text-white transition-colors' : ''}`
                                      )}
                                      title={val > 0 ? `Ver lançamentos de ${sub.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                                    >
                                      {renderCellWithDiff(val, baseSub?.monthly[m], 'income', 'subcategory', undefined, undefined, isSubMonthFullyPaid)}
                                    </td>
                                  );
                                })}
                                <td
                                  onClick={(e) => subAnnual > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, amount: subAnnual })}
                                  className={`p-2 text-right tabular-nums bg-slate-950/60 border-l border-slate-800 ${
                                    subAnnual > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                                  }`}
                                  title={subAnnual > 0 ? `Ver lançamentos anuais de ${sub.name}` : undefined}
                                >
                                  {renderCellWithDiff(
                                    subAnnual,
                                    baseSub?.total,
                                    'income',
                                    'subcategory',
                                    undefined,
                                    undefined,
                                    Boolean(
                                      matrixData.catMonthPaidStatus[sub.id]?.some(s => s.count > 0) &&
                                      matrixData.catMonthPaidStatus[sub.id]?.every(s => s.unpaid === 0)
                                    )
                                  )}
                                </td>
                              </tr>

                              {/* Linhas das Nano-Categorias de Receita */}
                              {isSubExpanded && sub.nanos.map(nano => {
                                const nanoAnnual = nano.total;
                                const nanoKey = normalizeKey(nano.name);
                                const baseNano = compareLookup?.nanoMap[`${sub.id}_${nanoKey}`];
                                const nanoStatusKey = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoKey] ? nanoKey : '_others';
                                const nanoPaidArr = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoStatusKey];
                                const isNanoAnnualFullyPaid = Boolean(
                                  nanoPaidArr?.some(s => s.count > 0) && nanoPaidArr?.every(s => s.unpaid === 0)
                                );

                                return (
                                  <tr key={nano.name} className="bg-slate-950/70 hover:bg-slate-800/30 text-[11px] text-slate-500">
                                    <td className="p-1.5 pl-14 sticky left-0 z-10 bg-slate-950/95 border-r border-slate-800 italic shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                                      <span className="truncate">↳ {nano.name}</span>
                                    </td>
                                    {MONTH_SHORT_NAMES.map((_, m) => {
                                      const val = nano.monthlyValues[m] || 0;
                                      const nanoMonthStatus = nanoPaidArr?.[m];
                                      const isNanoMonthFullyPaid = Boolean(nanoMonthStatus && nanoMonthStatus.count > 0 && nanoMonthStatus.unpaid === 0);
                                      return (
                                        <td
                                          key={m}
                                          onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, nanoName: nano.name, monthIndex: m, amount: val })}
                                          className={getCurrentMonthColClass(
                                            m,
                                            `p-1.5 text-right tabular-nums ${val > 0 ? 'cursor-pointer hover:bg-slate-800/70 hover:text-white transition-colors' : ''}`
                                          )}
                                          title={val > 0 ? `Ver lançamentos de ${nano.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                                        >
                                          {renderCellWithDiff(val, baseNano?.monthly[m], 'income', 'nano', undefined, undefined, isNanoMonthFullyPaid)}
                                        </td>
                                      );
                                    })}
                                    <td
                                      onClick={(e) => nanoAnnual > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, nanoName: nano.name, amount: nanoAnnual })}
                                      className={`p-1.5 text-right tabular-nums bg-slate-950/80 border-l border-slate-800 ${
                                        nanoAnnual > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                                      }`}
                                      title={nanoAnnual > 0 ? `Ver lançamentos anuais de ${nano.name}` : undefined}
                                    >
                                      {renderCellWithDiff(nanoAnnual, baseNano?.total, 'income', 'nano', undefined, undefined, isNanoAnnualFullyPaid)}
                                    </td>
                                  </tr>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </>
              )}

              {/* ================= SEÇÃO: DESPESAS ================= */}
              {(activeTab === 'all' || activeTab === 'expense' || activeTab === 'compare') && (
                <>
                  <tr
                    onClick={() => toggleSection('expense')}
                    className="bg-rose-950/40 hover:bg-rose-950/60 text-rose-300 font-bold border-t border-b border-rose-500/30 cursor-pointer transition-colors select-none"
                    title={collapsedSections.expense ? 'Expandir despesas' : 'Recolher despesas'}
                  >
                    <td className="p-2.5 pl-3 sticky left-0 z-10 bg-rose-950/90 border-r border-slate-800 shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                      <div className="flex items-center gap-2">
                        {collapsedSections.expense ? (
                          <ChevronRight className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                        )}
                        <TrendingDown className="w-3.5 h-3.5 text-rose-400" />
                        <span>DESPESAS / CONTAS</span>
                      </div>
                    </td>
                    {displayExpenseTotals.map((tot, idx) => {
                      const pendingVal = !activeBaseline ? (matrixData.monthlyExpensePending[idx] || 0) : 0;
                      return (
                        <td key={idx} className={getCurrentMonthColClass(idx, 'p-2.5 text-right tabular-nums font-semibold align-top')}>
                          {renderCellWithDiff(tot, compareLookup?.expenseTotals[idx], 'expense')}
                          {pendingVal > 0.005 && (
                            <span className="block text-[9.5px] font-normal text-rose-200/60 leading-tight mt-0.5 whitespace-nowrap" title="Falta pagar neste mês">
                              {pendingVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="p-2.5 text-right tabular-nums font-black text-rose-400 bg-rose-950/60 border-l border-slate-800 align-top">
                      {renderCellWithDiff(totalAnnualExpense, compareLookup?.summary.totalExpense, 'expense')}
                      {!activeBaseline && matrixData.monthlyExpensePending.reduce((a, b) => a + b, 0) > 0.005 && (
                        <span className="block text-[9.5px] font-normal text-rose-200/60 leading-tight mt-0.5 whitespace-nowrap" title="Total que falta pagar no ano">
                          {matrixData.monthlyExpensePending.reduce((a, b) => a + b, 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      )}
                    </td>
                  </tr>

                  {/* Categorias de Despesas */}
                  {!collapsedSections.expense && displayExpenseCategories.map((cat, catIdx) => {
                    const annualTot = cat.total;
                    const subs = cat.subcategories;
                    const isExpanded = Boolean(expandedCategories[cat.id]);
                    const baseCat = compareLookup?.catMap[cat.id];
                    const canReorder = !activeBaseline && displayExpenseCategories.length > 1;
                    const isDragOver = dragOverCategoryId === cat.id && draggingCategory?.group === 'expense';

                    return (
                      <React.Fragment key={cat.id}>
                        <tr
                          draggable={canReorder}
                          onDragStart={() => canReorder && setDraggingCategory({ id: cat.id, group: 'expense' })}
                          onDragOver={(e) => {
                            if (canReorder && draggingCategory?.group === 'expense') {
                              e.preventDefault();
                              setDragOverCategoryId(cat.id);
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (canReorder && draggingCategory?.group === 'expense') {
                              handleDropParentCategory(displayExpenseCategories, draggingCategory.id, cat.id);
                            }
                            setDraggingCategory(null);
                            setDragOverCategoryId(null);
                          }}
                          onDragEnd={() => {
                            setDraggingCategory(null);
                            setDragOverCategoryId(null);
                          }}
                          className={`hover:bg-slate-800/30 transition-colors group ${isDragOver ? 'border-t-2 border-t-rose-400' : ''}`}
                        >
                          <td className="p-2.5 pl-3 sticky left-0 z-10 bg-slate-900/95 border-r border-slate-800 text-sm font-semibold text-white shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {canReorder && (
                                  <span
                                    className="text-slate-600 group-hover:text-slate-400 cursor-grab active:cursor-grabbing shrink-0 transition-colors"
                                    title="Arraste para reordenar"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </span>
                                )}
                                {subs.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => toggleExpand(cat.id)}
                                    className="p-0.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                  >
                                    {isExpanded ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-teal-400" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                                    )}
                                  </button>
                                )}
                                <span className="truncate">{cat.name}</span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                {canReorder && (
                                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <button
                                      type="button"
                                      disabled={catIdx === 0}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleMoveParentCategory(displayExpenseCategories, cat.id, 'up');
                                      }}
                                      className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                                      title="Mover para cima"
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={catIdx === displayExpenseCategories.length - 1}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleMoveParentCategory(displayExpenseCategories, cat.id, 'down');
                                      }}
                                      className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 disabled:opacity-25 cursor-pointer disabled:cursor-default"
                                      title="Mover para baixo"
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}
                                {cat.targetRevenuePercentage ? (
                                  <span className="inline-flex items-center justify-center w-11 text-[10.5px] font-bold text-sky-300 bg-sky-950/60 border border-sky-500/40 py-0.5 rounded shrink-0 shadow-sm tabular-nums" title={`Meta de ${cat.targetRevenuePercentage}% da receita mensal`}>
                                    {cat.targetRevenuePercentage}%
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-600 shrink-0 font-normal mr-1">-</span>
                                )}
                              </div>
                            </div>
                          </td>
                          {MONTH_SHORT_NAMES.map((_, m) => {
                            const val = cat.monthlyValues[m] || 0;
                            return (
                              <td
                                key={m}
                                onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, monthIndex: m, amount: val })}
                                className={getCurrentMonthColClass(
                                  m,
                                  `p-2 text-right tabular-nums text-slate-300 ${val > 0 ? 'cursor-pointer hover:bg-slate-800/60 hover:text-white transition-colors' : ''}`
                                )}
                                title={val > 0 ? `Ver lançamentos de ${cat.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                              >
                                {renderCellWithDiff(val, baseCat?.monthly[m], 'expense', 'category', m, cat.targetRevenuePercentage)}
                              </td>
                            );
                          })}
                          <td
                            onClick={(e) => annualTot > 0 && handleOpenDrilldown(e, { parentCategory: cat, amount: annualTot })}
                            className={`p-2 text-right tabular-nums font-bold text-white bg-slate-900/50 border-l border-slate-800 ${
                              annualTot > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                            }`}
                            title={annualTot > 0 ? `Ver lançamentos anuais de ${cat.name}` : undefined}
                          >
                            {renderCellWithDiff(annualTot, baseCat?.total, 'expense')}
                          </td>
                        </tr>

                        {/* Subcategorias de Despesa */}
                        {isExpanded && subs.map(sub => {
                          const subAnnual = sub.total;
                          const hasNanos = sub.nanos && sub.nanos.length > 0;
                          const isSubExpanded = Boolean(expandedSubcategories[sub.id]);
                          const baseSub = compareLookup?.subMap[sub.id];

                          return (
                            <React.Fragment key={sub.id}>
                              <tr className="bg-slate-950/40 hover:bg-slate-800/20 text-xs">
                                <td className="p-2 pl-9 sticky left-0 z-10 bg-slate-950/95 border-r border-slate-800 text-slate-400 font-normal shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                                  <div className="flex items-center gap-1.5">
                                    {hasNanos ? (
                                      <button
                                        type="button"
                                        onClick={() => toggleExpandSubcategory(sub.id)}
                                        className="p-0.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                        title={isSubExpanded ? "Recolher divisões" : "Expandir divisões"}
                                      >
                                        {isSubExpanded ? (
                                          <ChevronDown className="w-3 h-3 text-teal-400" />
                                        ) : (
                                          <ChevronRight className="w-3 h-3 text-slate-400" />
                                        )}
                                      </button>
                                    ) : (
                                      <span className="w-3 inline-block text-center text-slate-600">•</span>
                                    )}
                                    <span className="truncate">{sub.name}</span>
                                  </div>
                                </td>
                                {MONTH_SHORT_NAMES.map((_, m) => {
                                  const val = sub.monthlyValues[m] || 0;
                                  const subMonthStatus = matrixData.catMonthPaidStatus[sub.id]?.[m];
                                  const isSubMonthFullyPaid = Boolean(subMonthStatus && subMonthStatus.count > 0 && subMonthStatus.unpaid === 0);
                                  return (
                                    <td
                                      key={m}
                                      onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, monthIndex: m, amount: val })}
                                      className={getCurrentMonthColClass(
                                        m,
                                        `p-2 text-right tabular-nums ${val > 0 ? 'cursor-pointer hover:bg-slate-800/60 hover:text-white transition-colors' : ''}`
                                      )}
                                      title={val > 0 ? `Ver lançamentos de ${sub.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                                    >
                                      {renderCellWithDiff(val, baseSub?.monthly[m], 'expense', 'subcategory', undefined, undefined, isSubMonthFullyPaid)}
                                    </td>
                                  );
                                })}
                                <td
                                  onClick={(e) => subAnnual > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, amount: subAnnual })}
                                  className={`p-2 text-right tabular-nums bg-slate-950/60 border-l border-slate-800 ${
                                    subAnnual > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                                  }`}
                                  title={subAnnual > 0 ? `Ver lançamentos anuais de ${sub.name}` : undefined}
                                >
                                  {renderCellWithDiff(
                                    subAnnual,
                                    baseSub?.total,
                                    'expense',
                                    'subcategory',
                                    undefined,
                                    undefined,
                                    Boolean(
                                      matrixData.catMonthPaidStatus[sub.id]?.some(s => s.count > 0) &&
                                      matrixData.catMonthPaidStatus[sub.id]?.every(s => s.unpaid === 0)
                                    )
                                  )}
                                </td>
                              </tr>

                              {/* Linhas das Nano-Categorias de Despesa */}
                              {isSubExpanded && sub.nanos.map(nano => {
                                const nanoAnnual = nano.total;
                                const nanoKey = normalizeKey(nano.name);
                                const baseNano = compareLookup?.nanoMap[`${sub.id}_${nanoKey}`];
                                const nanoStatusKey = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoKey] ? nanoKey : '_others';
                                const nanoPaidArr = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoStatusKey];
                                const isNanoAnnualFullyPaid = Boolean(
                                  nanoPaidArr?.some(s => s.count > 0) && nanoPaidArr?.every(s => s.unpaid === 0)
                                );
                                const isNanoAnnualForecast = Boolean(nanoPaidArr?.some(s => s.forecast > 0));

                                return (
                                  <tr key={nano.name} className="bg-slate-950/70 hover:bg-slate-800/30 text-[11px] text-slate-500">
                                    <td className="p-1.5 pl-14 sticky left-0 z-10 bg-slate-950/95 border-r border-slate-800 italic shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                                      <span className="truncate">↳ {nano.name}</span>
                                    </td>
                                    {MONTH_SHORT_NAMES.map((_, m) => {
                                      const val = nano.monthlyValues[m] || 0;
                                      const nanoMonthStatus = nanoPaidArr?.[m];
                                      const isNanoMonthFullyPaid = Boolean(nanoMonthStatus && nanoMonthStatus.count > 0 && nanoMonthStatus.unpaid === 0);
                                      const isNanoMonthForecast = Boolean(nanoMonthStatus && nanoMonthStatus.forecast > 0);
                                      return (
                                        <td
                                          key={m}
                                          onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, nanoName: nano.name, monthIndex: m, amount: val })}
                                          className={getCurrentMonthColClass(
                                            m,
                                            `p-1.5 text-right tabular-nums ${val > 0 ? 'cursor-pointer hover:bg-slate-800/70 hover:text-white transition-colors' : ''}`
                                          )}
                                          title={val > 0 ? `Ver lançamentos de ${nano.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                                        >
                                          {renderCellWithDiff(
                                            val,
                                            baseNano?.monthly[m],
                                            'expense',
                                            'nano',
                                            undefined,
                                            undefined,
                                            isNanoMonthFullyPaid,
                                            isNanoMonthForecast,
                                            (reportYear < new Date().getFullYear() || (reportYear === new Date().getFullYear() && m <= new Date().getMonth()))
                                              ? nanoMonthStatus?.forecastAmount
                                              : undefined
                                          )}
                                        </td>
                                      );
                                    })}
                                    <td
                                      onClick={(e) => nanoAnnual > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, nanoName: nano.name, amount: nanoAnnual })}
                                      className={`p-1.5 text-right tabular-nums bg-slate-950/80 border-l border-slate-800 ${
                                        nanoAnnual > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                                      }`}
                                      title={nanoAnnual > 0 ? `Ver lançamentos anuais de ${nano.name}` : undefined}
                                    >
                                      {renderCellWithDiff(
                                        nanoAnnual,
                                        baseNano?.total,
                                        'expense',
                                        'nano',
                                        undefined,
                                        undefined,
                                        isNanoAnnualFullyPaid,
                                        isNanoAnnualForecast,
                                        reportYear < new Date().getFullYear()
                                          ? nanoPaidArr?.reduce((sum, s) => sum + s.forecastAmount, 0)
                                          : reportYear === new Date().getFullYear()
                                          ? nanoPaidArr?.slice(0, new Date().getMonth() + 1).reduce((sum, s) => sum + s.forecastAmount, 0)
                                          : undefined
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </>
              )}

              {/* ================= LINHA INFORMATIVA: DESPESAS PREVISTAS ================= */}
              {(activeTab === 'all' || activeTab === 'expense' || activeTab === 'compare') && (
                <tr
                  className="bg-gradient-to-r from-amber-950/55 to-slate-900/90 font-bold border-t border-amber-900/50 transition-colors select-none"
                  title="Linha informativa: soma das Despesas Previstas (restantes) em cada mês. Clique em um mês para listar os itens."
                >
                  <td className="p-3 pl-3 sticky left-0 z-10 bg-amber-950/85 border-r border-amber-900/70 text-amber-300 shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                    <div className="flex items-center gap-2 pl-5">
                      <TrendingDown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>DESPESAS PREVISTAS</span>
                    </div>
                  </td>
                  {forecastMonthlySummary.totals.map((val, mIdx) => (
                    <td
                      key={`forecast-${mIdx}`}
                      onClick={(e) => val > 0 && handleOpenForecastDrilldown(e, mIdx)}
                      className={`p-3 text-right tabular-nums transition-colors ${
                        val > 0
                          ? 'text-amber-400 hover:bg-amber-900/35 cursor-pointer'
                          : 'text-slate-600'
                      }`}
                      title={
                        val > 0
                          ? `Clique para ver ${forecastMonthlySummary.txsByMonth[mIdx].length} despesa(s) prevista(s) em ${MONTH_SHORT_NAMES[mIdx]}/${reportYear}`
                          : undefined
                      }
                    >
                      {val > 0 ? formatCurrency(val) : '-'}
                    </td>
                  ))}
                  <td
                    onClick={(e) => forecastMonthlySummary.totalAnnual > 0 && handleOpenForecastDrilldown(e)}
                    className={`p-3 text-right tabular-nums bg-amber-950/40 border-l border-amber-900/50 transition-colors ${
                      forecastMonthlySummary.totalAnnual > 0
                        ? 'text-amber-300 hover:bg-amber-900/40 cursor-pointer'
                        : 'text-slate-600'
                    }`}
                    title={
                      forecastMonthlySummary.totalAnnual > 0
                        ? `Clique para ver todas as ${forecastMonthlySummary.allTxs.length} despesas previstas em ${reportYear}`
                        : undefined
                    }
                  >
                    {forecastMonthlySummary.totalAnnual > 0 ? formatCurrency(forecastMonthlySummary.totalAnnual) : '-'}
                  </td>
                </tr>
              )}

              {/* ================= SEÇÃO: INVESTIMENTOS ================= */}
              {(activeTab === 'all' || activeTab === 'investment' || activeTab === 'compare') && (
                <>
                  <tr
                    onClick={() => toggleSection('investment')}
                    className="bg-gradient-to-r from-sky-950/60 to-slate-900/90 hover:from-sky-950/80 font-bold border-t-2 border-sky-900/60 cursor-pointer transition-colors select-none"
                    title={collapsedSections.investment ? 'Expandir investimentos' : 'Recolher investimentos'}
                  >
                    <td className="p-3 pl-3 sticky left-0 z-10 bg-sky-950/90 border-r border-sky-900/80 text-sky-300 shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                      <div className="flex items-center gap-2">
                        {collapsedSections.investment ? (
                          <ChevronRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        )}
                        <PiggyBank className="w-3.5 h-3.5 text-sky-400" />
                        <span>INVESTIMENTOS</span>
                      </div>
                    </td>
                    {displayInvestmentTotals.map((tot, idx) => {
                      const pendingVal = !activeBaseline ? (matrixData.monthlyInvestmentPending[idx] || 0) : 0;
                      return (
                        <td
                          key={idx}
                          className={getCurrentMonthColClass(
                            idx,
                            'p-2.5 text-right tabular-nums text-sky-400 font-bold align-top'
                          )}
                        >
                          {renderCellWithDiff(tot, compareLookup?.investmentTotals?.[idx], 'investment')}
                          {pendingVal > 0.005 && (
                            <span className="block text-[9.5px] font-normal text-sky-200/60 leading-tight mt-0.5 whitespace-nowrap" title="Falta aportar/pagar neste mês">
                              {pendingVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="p-2.5 text-right tabular-nums font-black text-sky-400 bg-sky-950/70 border-l border-sky-900/80 align-top">
                      {renderCellWithDiff(totalAnnualInvestment, compareLookup?.summary.totalInvestment, 'investment')}
                      {!activeBaseline && matrixData.monthlyInvestmentPending.reduce((a, b) => a + b, 0) > 0.005 && (
                        <span className="block text-[9.5px] font-normal text-sky-200/60 leading-tight mt-0.5 whitespace-nowrap" title="Total que falta aportar/pagar no ano">
                          {matrixData.monthlyInvestmentPending.reduce((a, b) => a + b, 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      )}
                    </td>
                  </tr>

                  {/* Linhas de Categorias de Investimento */}
                  {!collapsedSections.investment && displayInvestmentCategories.map(cat => {
                    const isExpanded = Boolean(expandedCategories[cat.id]);
                    const annualTot = cat.total;
                    const subs = cat.subcategories;
                    const baseCat = compareLookup?.catMap[cat.id];

                    return (
                      <React.Fragment key={cat.id}>
                        <tr
                          onClick={() => toggleExpand(cat.id)}
                          className="border-b border-slate-800/40 hover:bg-slate-800/30 transition-colors cursor-pointer group"
                        >
                          <td className="p-2.5 pl-6 sticky left-0 z-10 bg-slate-900/95 border-r border-slate-800 text-sm font-semibold text-white shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                            <div className="flex items-center justify-between gap-1">
                              <div className="flex items-center gap-2 min-w-0">
                                {subs.length > 0 ? (
                                  isExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0 group-hover:text-sky-400" />
                                  )
                                ) : (
                                  <span className="w-3.5 inline-block" />
                                )}
                                <span className="truncate">{cat.name}</span>
                              </div>
                              {cat.targetRevenuePercentage ? (
                                <span className="inline-flex items-center justify-center w-11 text-[10.5px] font-bold text-sky-300 bg-sky-950/60 border border-sky-500/40 py-0.5 rounded shrink-0 shadow-sm tabular-nums" title={`Meta de ${cat.targetRevenuePercentage}% da receita mensal`}>
                                  {cat.targetRevenuePercentage}%
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-600 shrink-0 font-normal mr-1">-</span>
                              )}
                            </div>
                          </td>
                          {MONTH_SHORT_NAMES.map((_, m) => {
                            const val = cat.monthlyValues[m] || 0;
                            return (
                              <td
                                key={m}
                                onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, monthIndex: m, amount: val })}
                                className={getCurrentMonthColClass(
                                  m,
                                  `p-2 text-right tabular-nums text-slate-300 ${val > 0 ? 'cursor-pointer hover:bg-slate-800/60 hover:text-white transition-colors' : ''}`
                                )}
                                title={val > 0 ? `Ver lançamentos de ${cat.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                              >
                                {renderCellWithDiff(val, baseCat?.monthly[m], 'investment', 'category', m, cat.targetRevenuePercentage)}
                              </td>
                            );
                          })}
                          <td
                            onClick={(e) => annualTot > 0 && handleOpenDrilldown(e, { parentCategory: cat, amount: annualTot })}
                            className={`p-2 text-right tabular-nums font-bold text-white bg-slate-900/50 border-l border-slate-800 ${
                              annualTot > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                            }`}
                            title={annualTot > 0 ? `Ver lançamentos anuais de ${cat.name}` : undefined}
                          >
                            {renderCellWithDiff(annualTot, baseCat?.total, 'investment')}
                          </td>
                        </tr>

                        {/* Subcategorias de Investimento */}
                        {isExpanded && subs.map(sub => {
                          const subAnnual = sub.total;
                          const hasNanos = sub.nanos && sub.nanos.length > 0;
                          const isSubExpanded = Boolean(expandedSubcategories[sub.id]);
                          const baseSub = compareLookup?.subMap[sub.id];

                          return (
                            <React.Fragment key={sub.id}>
                              <tr className="bg-slate-950/40 hover:bg-slate-800/20 text-xs">
                                <td className="p-2 pl-9 sticky left-0 z-10 bg-slate-950/95 border-r border-slate-800 text-slate-400 font-normal shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                                  <div className="flex items-center gap-1.5">
                                    {hasNanos ? (
                                      <button
                                        type="button"
                                        onClick={() => toggleExpandSubcategory(sub.id)}
                                        className="p-0.5 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                        title={isSubExpanded ? "Recolher divisões" : "Expandir divisões"}
                                      >
                                        {isSubExpanded ? (
                                          <ChevronDown className="w-3 h-3 text-amber-400" />
                                        ) : (
                                          <ChevronRight className="w-3 h-3 text-slate-400" />
                                        )}
                                      </button>
                                    ) : (
                                      <span className="w-3 inline-block text-center text-slate-600">•</span>
                                    )}
                                    <span className="truncate">{sub.name}</span>
                                  </div>
                                </td>
                                {MONTH_SHORT_NAMES.map((_, m) => {
                                  const val = sub.monthlyValues[m] || 0;
                                  const subMonthStatus = matrixData.catMonthPaidStatus[sub.id]?.[m];
                                  const isSubMonthFullyPaid = Boolean(subMonthStatus && subMonthStatus.count > 0 && subMonthStatus.unpaid === 0);
                                  return (
                                    <td
                                      key={m}
                                      onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, monthIndex: m, amount: val })}
                                      className={getCurrentMonthColClass(
                                        m,
                                        `p-2 text-right tabular-nums ${val > 0 ? 'cursor-pointer hover:bg-slate-800/60 hover:text-white transition-colors' : ''}`
                                      )}
                                      title={val > 0 ? `Ver lançamentos de ${sub.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                                    >
                                      {renderCellWithDiff(val, baseSub?.monthly[m], 'investment', 'subcategory', undefined, undefined, isSubMonthFullyPaid)}
                                    </td>
                                  );
                                })}
                                <td
                                  onClick={(e) => subAnnual > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, amount: subAnnual })}
                                  className={`p-2 text-right tabular-nums bg-slate-950/60 border-l border-slate-800 ${
                                    subAnnual > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                                  }`}
                                  title={subAnnual > 0 ? `Ver lançamentos anuais de ${sub.name}` : undefined}
                                >
                                  {renderCellWithDiff(
                                    subAnnual,
                                    baseSub?.total,
                                    'investment',
                                    'subcategory',
                                    undefined,
                                    undefined,
                                    Boolean(
                                      matrixData.catMonthPaidStatus[sub.id]?.some(s => s.count > 0) &&
                                      matrixData.catMonthPaidStatus[sub.id]?.every(s => s.unpaid === 0)
                                    )
                                  )}
                                </td>
                              </tr>

                              {/* Linhas das Nano-Categorias de Investimento */}
                              {isSubExpanded && sub.nanos.map(nano => {
                                const nanoAnnual = nano.total;
                                const nanoKey = normalizeKey(nano.name);
                                const baseNano = compareLookup?.nanoMap[`${sub.id}_${nanoKey}`];
                                const nanoStatusKey = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoKey] ? nanoKey : '_others';
                                const nanoPaidArr = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoStatusKey];
                                const isNanoAnnualFullyPaid = Boolean(
                                  nanoPaidArr?.some(s => s.count > 0) && nanoPaidArr?.every(s => s.unpaid === 0)
                                );

                                return (
                                  <tr key={nano.name} className="bg-slate-950/70 hover:bg-slate-800/30 text-[11px] text-slate-500">
                                    <td className="p-1.5 pl-14 sticky left-0 z-10 bg-slate-950/95 border-r border-slate-800 italic shadow-[2px_0_5px_rgba(0,0,0,0.5)]">
                                      <span className="truncate">↳ {nano.name}</span>
                                    </td>
                                    {MONTH_SHORT_NAMES.map((_, m) => {
                                      const val = nano.monthlyValues[m] || 0;
                                      const nanoMonthStatus = nanoPaidArr?.[m];
                                      const isNanoMonthFullyPaid = Boolean(nanoMonthStatus && nanoMonthStatus.count > 0 && nanoMonthStatus.unpaid === 0);
                                      return (
                                        <td
                                          key={m}
                                          onClick={(e) => val > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, nanoName: nano.name, monthIndex: m, amount: val })}
                                          className={getCurrentMonthColClass(
                                            m,
                                            `p-1.5 text-right tabular-nums ${val > 0 ? 'cursor-pointer hover:bg-slate-800/70 hover:text-white transition-colors' : ''}`
                                          )}
                                          title={val > 0 ? `Ver lançamentos de ${nano.name} em ${MONTH_SHORT_NAMES[m]}` : undefined}
                                        >
                                          {renderCellWithDiff(val, baseNano?.monthly[m], 'investment', 'nano', undefined, undefined, isNanoMonthFullyPaid)}
                                        </td>
                                      );
                                    })}
                                    <td
                                      onClick={(e) => nanoAnnual > 0 && handleOpenDrilldown(e, { parentCategory: cat, subcategory: sub, nanoName: nano.name, amount: nanoAnnual })}
                                      className={`p-1.5 text-right tabular-nums bg-slate-950/80 border-l border-slate-800 ${
                                        nanoAnnual > 0 ? 'cursor-pointer hover:bg-slate-800 hover:text-teal-300 transition-colors' : ''
                                      }`}
                                      title={nanoAnnual > 0 ? `Ver lançamentos anuais de ${nano.name}` : undefined}
                                    >
                                      {renderCellWithDiff(nanoAnnual, baseNano?.total, 'investment', 'nano', undefined, undefined, isNanoAnnualFullyPaid)}
                                    </td>
                                  </tr>
                                );
                              })}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </>
              )}

              {/* ================= SEÇÃO: RESULTADOS E FLUXO ================= */}
              {(activeTab === 'all' || activeTab === 'compare') && (
                <>
                  {/* Linha 1: Fluxo de Caixa Líquido do Mês (Após Investimentos) */}
                  <tr className="bg-slate-950/90 font-bold border-t-2 border-slate-700">
                    <td className="p-3 pl-3 sticky left-0 z-10 bg-slate-950 border-r border-slate-800 text-white shadow-[2px_0_5px_rgba(0,0,0,0.5)] whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="w-3.5 shrink-0" />
                        <MinusCircle className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                        <span className="whitespace-nowrap">BALANÇO DO MÊS (SALDO)</span>
                      </div>
                    </td>
                    {displayNetTotals.map((cf, idx) => (
                      <td
                        key={idx}
                        className={getCurrentMonthColClass(
                          idx,
                          `p-2.5 text-right tabular-nums font-bold ${cf >= 0 ? 'text-emerald-400' : 'text-rose-400'}`
                        )}
                      >
                        {renderCellWithDiff(cf, compareLookup?.netTotals[idx], 'net')}
                      </td>
                    ))}
                    <td
                      className={`p-2.5 text-right tabular-nums font-black border-l border-slate-800 ${
                        totalAnnualCashFlow >= 0 ? 'text-emerald-400 bg-emerald-950/40' : 'text-rose-400 bg-rose-950/40'
                      }`}
                    >
                      {renderCellWithDiff(totalAnnualCashFlow, compareLookup?.summary.netBalance, 'net')}
                    </td>
                  </tr>

                  {/* Linha 2: Saldo Acumulado */}
                  <tr className="bg-teal-950/30 font-bold border-t border-slate-800">
                    <td className="p-3 pl-3 sticky left-0 z-10 bg-teal-950/90 border-r border-slate-800 text-teal-300 shadow-[2px_0_5px_rgba(0,0,0,0.5)] whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="w-3.5 shrink-0" />
                        <Layers className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                        <span className="whitespace-nowrap">BALANÇO ACUMULADO</span>
                      </div>
                    </td>
                    {displayAccumulatedTotals.map((acc, idx) => {
                      // Obter acumulado da baseline
                      let baseAcc: number | undefined = undefined;
                      if (compareLookup?.netTotals) {
                        baseAcc = compareLookup.netTotals.slice(0, idx + 1).reduce((a, b) => a + b, 0);
                      }
                      return (
                        <td
                          key={idx}
                          className={getCurrentMonthColClass(
                            idx,
                            `p-2.5 text-right tabular-nums font-bold ${acc >= 0 ? 'text-teal-300' : 'text-rose-400'}`
                          )}
                        >
                          {renderCellWithDiff(acc, baseAcc, 'net')}
                        </td>
                      );
                    })}
                    <td
                      className={`p-2.5 text-right tabular-nums font-black border-l border-slate-800 ${
                        displayAccumulatedTotals[11] >= 0 ? 'text-teal-300 bg-teal-950/60' : 'text-rose-400 bg-rose-950/60'
                      }`}
                    >
                      {renderCellWithDiff(
                        displayAccumulatedTotals[11] || 0,
                        compareLookup?.netTotals ? compareLookup.netTotals.reduce((a, b) => a + b, 0) : undefined,
                        'net'
                      )}
                    </td>
                  </tr>

                  {/* ================= SEÇÃO: SALDO GERAL DAS CONTAS ================= */}
                  <tr
                    onClick={() => toggleSection('accounts')}
                    className="bg-emerald-950/35 hover:bg-emerald-950/55 font-bold border-t-2 border-emerald-500/40 cursor-pointer transition-colors select-none"
                    title={collapsedSections.accounts ? 'Expandir saldo por conta' : 'Recolher contas'}
                  >
                    <td className="p-3 pl-3 sticky left-0 z-10 bg-emerald-950/90 border-r border-slate-800 text-emerald-300 shadow-[2px_0_5px_rgba(0,0,0,0.5)] whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        {collapsedSections.accounts ? (
                          <ChevronRight className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <Wallet className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="whitespace-nowrap">SALDO CONTA CORRENTE</span>
                      </div>
                    </td>
                    {accountsMonthlySummary.totalByMonth.map((bal, idx) => (
                      <td
                        key={idx}
                        className={getCurrentMonthColClass(
                          idx,
                          `p-2.5 text-right tabular-nums font-bold ${
                            bal > 0 ? 'text-emerald-400' : bal < 0 ? 'text-rose-400' : 'text-slate-400'
                          }`
                        )}
                      >
                        {formatCurrency(bal)}
                      </td>
                    ))}
                    <td
                      className={`p-2.5 text-right tabular-nums font-black border-l border-slate-800 ${
                        accountsMonthlySummary.closingTotal >= 0
                          ? 'text-emerald-400 bg-emerald-950/60'
                          : 'text-rose-400 bg-rose-950/50'
                      }`}
                      title={`Saldo consolidado em ${MONTH_SHORT_NAMES[accountsMonthlySummary.refMonthIdx]}/${reportYear}`}
                    >
                      {formatCurrency(accountsMonthlySummary.closingTotal)}
                    </td>
                  </tr>

                  {/* Sub-linhas das Contas Individuais (Itaú, Dinheiro, Ticket, etc.) */}
                  {!collapsedSections.accounts &&
                    accountsMonthlySummary.rows.map(({ account: acc, monthlyBalances }) => {
                      const closingAccBal = monthlyBalances[accountsMonthlySummary.refMonthIdx] || 0;
                      return (
                        <tr
                          key={acc.id}
                          className="bg-slate-950/50 hover:bg-slate-800/35 transition-colors text-xs"
                        >
                          <td className="p-2.5 pl-9 sticky left-0 z-10 bg-slate-900/95 border-r border-slate-800 text-slate-200 font-medium shadow-[2px_0_5px_rgba(0,0,0,0.5)] whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: acc.color || '#10b981' }}
                              />
                              <span className="truncate">{acc.name}</span>
                              {!acc.includeInTotal && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-normal">
                                  Fora do total
                                </span>
                              )}
                            </div>
                          </td>
                          {monthlyBalances.map((val, mIdx) => (
                            <td
                              key={mIdx}
                              className={getCurrentMonthColClass(
                                mIdx,
                                `p-2 text-right tabular-nums font-medium ${
                                  val > 0
                                    ? 'text-emerald-400/90'
                                    : val < 0
                                      ? 'text-rose-400/90'
                                      : 'text-slate-500'
                                }`
                              )}
                            >
                              {val === 0 ? '-' : formatCurrency(val)}
                            </td>
                          ))}
                          <td
                            className={`p-2 text-right tabular-nums font-bold border-l border-slate-800 bg-slate-900/60 ${
                              closingAccBal > 0
                                ? 'text-emerald-400'
                                : closingAccBal < 0
                                  ? 'text-rose-400'
                                  : 'text-slate-400'
                            }`}
                          >
                            {formatCurrency(closingAccBal)}
                          </td>
                        </tr>
                      );
                    })}

                  {/* ================= SEÇÃO: SALDO CONTA INVESTIMENTO ================= */}
                  {accountsMonthlySummary.investmentRows.length > 0 && (
                    <>
                      <tr
                        onClick={() => toggleSection('investmentAccounts')}
                        className="bg-sky-950/35 hover:bg-sky-950/55 font-bold border-t-2 border-sky-500/40 cursor-pointer transition-colors select-none"
                        title={collapsedSections.investmentAccounts ? 'Expandir contas de investimento' : 'Recolher contas de investimento'}
                      >
                        <td className="p-3 pl-3 sticky left-0 z-10 bg-sky-950/90 border-r border-slate-800 text-sky-300 shadow-[2px_0_5px_rgba(0,0,0,0.5)] whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            {collapsedSections.investmentAccounts ? (
                              <ChevronRight className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            )}
                            <PiggyBank className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            <span className="whitespace-nowrap">SALDO CONTA INVESTIMENTO</span>
                          </div>
                        </td>
                        {accountsMonthlySummary.investmentTotalByMonth.map((bal, idx) => {
                          const isVisible = accountsMonthlySummary.investmentVisibleByMonth[idx];
                          return (
                            <td
                              key={idx}
                              className={getCurrentMonthColClass(
                                idx,
                                `p-2.5 text-right tabular-nums font-bold ${
                                  !isVisible
                                    ? 'text-slate-600'
                                    : bal > 0
                                      ? 'text-sky-400'
                                      : bal < 0
                                        ? 'text-rose-400'
                                        : 'text-slate-400'
                                }`
                              )}
                            >
                              {isVisible ? formatCurrency(bal) : '-'}
                            </td>
                          );
                        })}
                        <td
                          className={`p-2.5 text-right tabular-nums font-black border-l border-slate-800 ${
                            accountsMonthlySummary.investmentClosingTotal >= 0
                              ? 'text-sky-400 bg-sky-950/60'
                              : 'text-rose-400 bg-rose-950/50'
                          }`}
                          title={`Saldo de investimentos em ${MONTH_SHORT_NAMES[accountsMonthlySummary.refMonthIdx]}/${reportYear}`}
                        >
                          {formatCurrency(accountsMonthlySummary.investmentClosingTotal)}
                        </td>
                      </tr>

                      {!collapsedSections.investmentAccounts &&
                        accountsMonthlySummary.investmentRows.map(({ account: acc, monthlyBalances }) => {
                          const closingAccBal = monthlyBalances[accountsMonthlySummary.refMonthIdx] || 0;
                          return (
                            <tr
                              key={acc.id}
                              className="bg-slate-950/50 hover:bg-slate-800/35 transition-colors text-xs"
                            >
                              <td className="p-2.5 pl-9 sticky left-0 z-10 bg-slate-900/95 border-r border-slate-800 text-slate-200 font-medium shadow-[2px_0_5px_rgba(0,0,0,0.5)] whitespace-nowrap">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="w-2.5 h-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: acc.color || '#0ea5e9' }}
                                  />
                                  <span className="truncate">{acc.name}</span>
                                </div>
                              </td>
                              {monthlyBalances.map((val, mIdx) => {
                                const isVisible = accountsMonthlySummary.investmentVisibleByMonth[mIdx];
                                return (
                                  <td
                                    key={mIdx}
                                    className={getCurrentMonthColClass(
                                      mIdx,
                                      `p-2 text-right tabular-nums font-medium ${
                                        !isVisible
                                          ? 'text-slate-600'
                                          : val > 0
                                            ? 'text-sky-400/90'
                                            : val < 0
                                              ? 'text-rose-400/90'
                                              : 'text-slate-500'
                                      }`
                                    )}
                                  >
                                    {!isVisible || val === 0 ? '-' : formatCurrency(val)}
                                  </td>
                                );
                              })}
                              <td
                                className={`p-2 text-right tabular-nums font-bold border-l border-slate-800 bg-slate-900/60 ${
                                  closingAccBal > 0
                                    ? 'text-sky-400'
                                    : closingAccBal < 0
                                      ? 'text-rose-400'
                                      : 'text-slate-400'
                                }`}
                              >
                                {formatCurrency(closingAccBal)}
                              </td>
                            </tr>
                          );
                        })}

                      {/* Linha Final: INVESTIMENTO ACUMULADO */}
                      <tr className="bg-sky-950/25 font-bold border-t border-slate-800">
                        <td className="p-3 pl-3 sticky left-0 z-10 bg-sky-950/90 border-r border-slate-800 text-sky-300 shadow-[2px_0_5px_rgba(0,0,0,0.5)] whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span className="w-3.5 shrink-0" />
                            <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                            <span className="whitespace-nowrap">INVESTIMENTO ACUMULADO</span>
                          </div>
                        </td>
                        {accountsMonthlySummary.investmentAccumulatedByMonth.map((accVal, idx) => (
                          <td
                            key={idx}
                            className={getCurrentMonthColClass(
                              idx,
                              `p-2.5 text-right tabular-nums font-bold ${
                                accVal === null
                                  ? 'text-slate-600'
                                  : accVal > 0
                                    ? 'text-sky-300'
                                    : accVal < 0
                                      ? 'text-rose-400'
                                      : 'text-slate-400'
                              }`
                            )}
                          >
                            {accVal === null ? '-' : formatCurrency(accVal)}
                          </td>
                        ))}
                        <td
                          className={`p-2.5 text-right tabular-nums font-black border-l border-slate-800 ${
                            accountsMonthlySummary.investmentAccumulatedTotal >= 0
                              ? 'text-sky-300 bg-sky-950/60'
                              : 'text-rose-400 bg-rose-950/50'
                          }`}
                          title="Soma acumulada das contas de investimento no ano"
                        >
                          {formatCurrency(accountsMonthlySummary.investmentAccumulatedTotal)}
                        </td>
                      </tr>
                    </>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de Gerenciamento e Congelamento de Baselines */}
      <BaselineManageModal
        isOpen={isBaselineModalOpen}
        onClose={() => setIsBaselineModalOpen(false)}
        year={reportYear}
        baselines={baselines}
        activeBaselineId={selectedBaselineId}
        initialTab={baselineModalTab}
        onSelectBaseline={id => setSelectedBaselineId(id)}
        onSaveSnapshot={handleSaveSnapshot}
        onOverwriteSnapshot={handleOverwriteSnapshot}
        onDeleteBaseline={handleDeleteBaseline}
        onRenameBaseline={handleRenameBaseline}
        onPromoteToOriginal={handlePromoteToOriginal}
        onToggleDefaultCompare={handleToggleDefaultCompare}
      />

      {/* Card Flutuante Popover de Lançamentos Reais (Drilldown) */}
      <AnnualReportDrilldownPopover
        isOpen={Boolean(drilldownTarget)}
        onClose={() => setDrilldownTarget(null)}
        target={drilldownTarget}
        onEditTransaction={onEditTransaction}
      />
    </div>
  );
};

