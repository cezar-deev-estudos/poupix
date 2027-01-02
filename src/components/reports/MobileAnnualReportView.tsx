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
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Calendar,
  TrendingUp,
  TrendingDown,
  MinusCircle,
  Layers,
  Camera,
  Lock,
  Eye,
  Layers3,
  CalendarDays,
  PiggyBank,
  Wallet,
  Pencil,
  Check,
  X,
} from 'lucide-react';

const MONTH_SHORT_NAMES = [
  'JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN',
  'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'
];

interface MobileAnnualReportViewProps {
  onBack?: () => void;
  onEditTransaction?: (tx: Transaction) => void;
}

export const MobileAnnualReportView: React.FC<MobileAnnualReportViewProps> = ({ onBack, onEditTransaction }) => {
  const { transactions, categories, creditCards, accounts, selectedMonth, selectedYear: currentYear, userId } = useFinance();
  const [reportYear, setReportYear] = useState<number>(currentYear || new Date().getFullYear());
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({});
  const [expandedSubcategories, setExpandedSubcategories] = useState<Record<string, boolean>>({});
  const [expandedMonthDetails, setExpandedMonthDetails] = useState<Record<string, boolean>>({});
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
  // Padronização: Inicia no mês atual selecionado no sistema
  const [selectedMonthFilter, setSelectedMonthFilter] = useState<number | 'all'>(() => {
    return typeof selectedMonth === 'number' && selectedMonth >= 0 && selectedMonth <= 11
      ? selectedMonth
      : new Date().getMonth();
  });
  const monthBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    const key = selectedMonthFilter === 'all' ? 'all' : String(selectedMonthFilter);
    const el = monthBtnRefs.current[key];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [selectedMonthFilter, reportYear]);

  // Estado das Baselines / Snapshots Congelados (Supabase)
  const [baselines, setBaselines] = useState<AnnualBudgetBaseline[]>([]);
  const [selectedBaselineId, setSelectedBaselineId] = useState<string | null>(null);
  const [compareBaselineId, setCompareBaselineId] = useState<string | null>(null);
  const [isBaselineModalOpen, setIsBaselineModalOpen] = useState(false);
  const [baselineModalTab, setBaselineModalTab] = useState<'save' | 'manage'>('save');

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

  // Carregar snapshots do ano selecionado
  const loadYearBaselines = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await fetchBaselinesByYear(userId, reportYear);
      setBaselines(data);
      setSelectedBaselineId(prev => {
        if (!prev) return null;
        return data.some(b => b.id === prev) ? prev : null;
      });
    } catch (err) {
      console.error(err);
    }
  }, [userId, reportYear]);

  useEffect(() => {
    loadYearBaselines();
  }, [loadYearBaselines]);

  const activeBaseline = useMemo(() => {
    if (!selectedBaselineId) return null;
    return baselines.find(b => b.id === selectedBaselineId) || null;
  }, [baselines, selectedBaselineId]);

  const isCompareMode = activeTab === 'compare';

  // Baseline selecionada para comparação de desvios (marcada como padrão ou item salvo mais atual)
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

  // Mapa de lookup da baseline para cálculo de desvios instantâneo
  const compareLookup = useMemo(() => {
    if (!effectiveCompareBaseline) return null;
    const snap = effectiveCompareBaseline.matrixSnapshot;

    const catMap: Record<string, { monthly: number[]; total: number }> = {};
    const subMap: Record<string, { monthly: number[]; total: number }> = {};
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

  const toggleExpandSubcategory = (subId: string) => {
    setExpandedSubcategories(prev => ({ ...prev, [subId]: !prev[subId] }));
  };

  const toggleMonthDetails = (key: string) => {
    setExpandedMonthDetails(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleSection = (section: 'income' | 'expense' | 'investment' | 'accounts') => {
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
      Object.values(expandedSubcategories).some(Boolean) ||
      Object.values(expandedMonthDetails).some(Boolean);
    if (hasExpandedNodes) {
      setExpandedCategories({});
      setExpandedSubcategories({});
      setExpandedMonthDetails({});
    } else {
      setCollapsedSections({ income: true, expense: true, investment: true, accounts: true, investmentAccounts: true });
    }
  };

  // Cálculo em tempo real do Saldo Geral das Contas mês a mês separado em Corrente e Investimento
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
    const now = new Date();
    const defaultRefIdx = reportYear === now.getFullYear() ? now.getMonth() : 11;
    const activeIdx = selectedMonthFilter === 'all' ? defaultRefIdx : selectedMonthFilter;
    const maxVisibleAbsoluteMonth = now.getFullYear() * 12 + now.getMonth() + 1;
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
      activeIdx,
      activeTotal: totalByMonth[activeIdx] || 0,
      investmentActiveTotal: investmentVisibleByMonth[activeIdx] ? (investmentTotalByMonth[activeIdx] || 0) : 0,
      investmentAccumulatedActiveTotal:
        selectedMonthFilter === 'all'
          ? lastVisibleInvBal
          : (investmentAccumulatedByMonth[activeIdx] ?? lastVisibleInvBal),
    };
  }, [accounts, transactions, reportYear, selectedMonthFilter]);

  // Cálculo da matriz dinâmica para o ano selecionado
  const matrixData = useMemo(() => {
    const monthlyIncomeTotals: number[] = Array(12).fill(0);
    const monthlyExpenseTotals: number[] = Array(12).fill(0);
    const monthlyInvestmentTotals: number[] = Array(12).fill(0);
    const monthlyIncomePending: number[] = Array(12).fill(0);
    const monthlyExpensePending: number[] = Array(12).fill(0);
    const monthlyInvestmentPending: number[] = Array(12).fill(0);
    const catMonthTotals: Record<string, number[]> = {};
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

    const reconciled = reconcileAllDecreasingExpenses(transactions, creditCards, categories);

    reconciled.forEach(tx => {
      if (tx.ignoreInTotals) return;
      if (/^Pagamento de Fatura\s*-\s*/i.test(tx.description)) return;

      let txYear = 0;
      let txMonth = -1;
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
        txMonth = parseInt(mStr, 10) - 1;
      }

      if (txYear !== reportYear || txMonth < 0 || txMonth > 11) return;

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

  const getParentCategoryMonthTotal = (parentCat: Category, monthIdx: number) => {
    const parentVal = matrixData.catMonthTotals[parentCat.id]?.[monthIdx] || 0;
    const subs = activeCategories.filter(c => isSameId(c.parentId, parentCat.id));
    const subsVal = subs.reduce((sum, s) => sum + (matrixData.catMonthTotals[s.id]?.[monthIdx] || 0), 0);
    return parentVal + subsVal;
  };

  const getParentCategoryAnnualTotal = (parentCat: Category) => {
    let total = 0;
    for (let m = 0; m < 12; m++) {
      total += getParentCategoryMonthTotal(parentCat, m);
    }
    return total;
  };

  const getSubcategoryAnnualTotal = (subCat: Category) => {
    const monthly = matrixData.catMonthTotals[subCat.id] || [];
    return monthly.reduce((sum, v) => sum + v, 0);
  };

  const getNanoCategoryAnnualTotal = (subId: string, nanoKey: string) => {
    const monthly = matrixData.nanoMonthTotals[subId]?.[nanoKey] || [];
    return monthly.reduce((sum, v) => sum + v, 0);
  };

  const getVisibleNanosForYear = (sub: Category) => {
    if (!sub.nanoCategories || sub.nanoCategories.length === 0) return [];
    return sub.nanoCategories.filter(nano => {
      if (nano.active === false) return false;
      if (nano.year !== undefined && nano.year !== null) {
        return nano.year === reportYear;
      }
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

  // Hierarquia formatada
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

  // Snapshot Actions
  const handleSaveSnapshot = async (type: 'original' | 'revision', notes?: string) => {
    if (!userId) return;
    const buildCategoryTree = (t: 'income' | 'expense') => {
      const parents = activeCategories.filter(c => !c.parentId && c.type === t);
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
              return {
                name: nano.name,
                monthlyValues: MONTH_SHORT_NAMES.map((_, m) => matrixData.nanoMonthTotals[s.id]?.[nanoKey]?.[m] || 0),
                total: getNanoCategoryAnnualTotal(s.id, nanoKey),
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
        console.error('[MobileAnnualReportView] Falha no congelamento automático mensal:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [userId, reportYear, transactions.length]);

  const handleOverwriteSnapshot = async (id: string) => {
    if (!userId) return;
    const target = baselines.find(b => b.id === id);
    if (!target) return;

    const buildCategoryTree = (t: 'income' | 'expense') => {
      const parents = activeCategories.filter(c => !c.parentId && c.type === t);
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
              return {
                name: nano.name,
                monthlyValues: MONTH_SHORT_NAMES.map((_, m) => matrixData.nanoMonthTotals[s.id]?.[nanoKey]?.[m] || 0),
                total: getNanoCategoryAnnualTotal(s.id, nanoKey),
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

  const handleDeleteBaseline = async (id: string) => {
    await deleteBudgetBaseline(id);
    if (selectedBaselineId === id) {
      setSelectedBaselineId(null);
    }
    await loadYearBaselines();
  };

  const handleRenameBaseline = async (id: string, newTitle: string) => {
    await updateBudgetBaseline(id, { title: newTitle });
    await loadYearBaselines();
  };

  const handlePromoteToOriginal = async (id: string) => {
    if (!userId) return;
    await promoteBaselineToOriginal(userId, reportYear, id);
    await loadYearBaselines();
  };

  const handleToggleDefaultCompare = async (id: string | null) => {
    if (!userId) return;
    await setDefaultCompareBaseline(userId, reportYear, id);
    setCompareBaselineId(null);
    await loadYearBaselines();
  };

  // Helper para obter valor exibido (do mês filtrado ou anual)
  const getValueToDisplay = (monthlyValues: number[], totalAnnual: number) => {
    if (selectedMonthFilter === 'all') {
      return totalAnnual;
    }
    return monthlyValues[selectedMonthFilter] || 0;
  };

  // Helper para renderizar badge de desvio/variação comparativa no mobile
  const renderMobileDiffBadge = (
    currentVal: number,
    baseMonthlyValues: number[] | undefined,
    baseTotal: number | undefined,
    type: 'income' | 'expense' | 'net'
  ) => {
    if (!isCompareMode) return null;

    let baseVal: number | undefined;
    if (selectedMonthFilter === 'all') {
      baseVal = baseTotal;
    } else if (baseMonthlyValues) {
      baseVal = baseMonthlyValues[selectedMonthFilter];
    }

    if (baseVal === undefined) return null;

    const diff = currentVal - baseVal;
    const isZero = Math.abs(diff) < 0.01;

    let diffColor = 'text-slate-500';
    let indicator = '';

    if (!isZero) {
      if (type === 'expense') {
        if (diff > 0) {
          diffColor = 'text-rose-400 font-bold';
          indicator = '▲';
        } else {
          diffColor = 'text-emerald-400 font-bold';
          indicator = '▼';
        }
      } else {
        if (diff > 0) {
          diffColor = 'text-emerald-400 font-bold';
          indicator = '▲';
        } else {
          diffColor = 'text-rose-400 font-bold';
          indicator = '▼';
        }
      }
    }

    return (
      <span className={`text-[10px] tabular-nums flex items-center gap-0.5 justify-end ${diffColor}`}>
        {isZero ? (
          <span className="text-slate-500 text-[9px]">meta ok</span>
        ) : (
          <>
            <span>{diff > 0 ? `+${formatCurrency(diff)}` : formatCurrency(diff)}</span>
            <span className="text-[8px]">{indicator}</span>
          </>
        )}
      </span>
    );
  };

  // Helper para abrir o Drilldown Popover Mobile
  const handleOpenDrilldown = useCallback((
    e: React.MouseEvent<HTMLElement> | undefined,
    options: {
      parentCategory?: { id: string; name: string; color?: string; icon?: string };
      subcategory?: { id: string; name: string; color?: string; icon?: string };
      nanoName?: string;
      monthIndex?: number;
      amount: number;
    }
  ) => {
    if (e) {
      e.stopPropagation();
    }
    if (options.amount <= 0) return;

    const parentCat = options.parentCategory;
    const subCat = options.subcategory;
    const nanoName = options.nanoName;
    const mIdx = options.monthIndex;

    const anchorRect = e?.currentTarget ? {
      top: e.currentTarget.getBoundingClientRect().top,
      bottom: e.currentTarget.getBoundingClientRect().bottom,
      left: e.currentTarget.getBoundingClientRect().left,
      right: e.currentTarget.getBoundingClientRect().right,
      width: e.currentTarget.getBoundingClientRect().width,
      height: e.currentTarget.getBoundingClientRect().height,
    } : undefined;

    const reconciled = reconcileAllDecreasingExpenses(transactions, creditCards, categories);

    const filtered = reconciled.filter(tx => {
      if (tx.ignoreInTotals) return false;
      if (/^Pagamento de Fatura\s*-\s*/i.test(tx.description)) return false;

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

  // Resumo informativo de Despesas Previstas (restantes / decrescentes) no Mobile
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
    (e: React.MouseEvent) => {
      e.stopPropagation();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const isAll = selectedMonthFilter === 'all';
      const list = isAll ? forecastMonthlySummary.allTxs : forecastMonthlySummary.txsByMonth[selectedMonthFilter];
      const total = isAll ? forecastMonthlySummary.totalAnnual : forecastMonthlySummary.totals[selectedMonthFilter];
      if (list.length === 0) return;

      setDrilldownTarget({
        parentCategoryName: 'Despesas Previstas',
        categoryColor: '#f59e0b',
        categoryIcon: 'trending-down',
        monthName: isAll ? `Ano ${reportYear}` : `${MONTH_SHORT_NAMES[selectedMonthFilter]}/${reportYear}`,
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
    [forecastMonthlySummary, selectedMonthFilter, reportYear]
  );

  const isPaidForCurrentFilter = (paidArr?: { count: number; unpaid: number }[]) => {
    if (!paidArr) return false;
    if (selectedMonthFilter === 'all') {
      return paidArr.some(s => s.count > 0) && paidArr.every(s => s.unpaid === 0);
    }
    const st = paidArr[selectedMonthFilter];
    return Boolean(st && st.count > 0 && st.unpaid === 0);
  };

  const getSubPaidColorClass = (
    type: 'income' | 'expense' | 'investment',
    val: number,
    paidArr?: { count: number; unpaid: number }[]
  ) => {
    if (val > 0 && isPaidForCurrentFilter(paidArr)) {
      if (type === 'income') return 'text-emerald-400/70';
      if (type === 'expense') return 'text-rose-400/70';
      return 'text-sky-400/70';
    }
    return 'text-slate-200';
  };

  const hasForecastForCurrentFilter = (paidArr?: { count: number; unpaid: number; forecast: number }[]) => {
    if (!paidArr) return false;
    if (selectedMonthFilter === 'all') {
      return paidArr.some(s => s.forecast > 0);
    }
    return Boolean(paidArr[selectedMonthFilter]?.forecast > 0);
  };

  const getNanoPaidColorClass = (
    type: 'income' | 'expense' | 'investment',
    val: number,
    paidArr?: { count: number; unpaid: number; forecast: number }[]
  ) => {
    if (type === 'expense' && val > 0 && hasForecastForCurrentFilter(paidArr)) {
      return 'text-amber-400/75';
    }
    if (val > 0 && isPaidForCurrentFilter(paidArr)) {
      if (type === 'income') return 'text-emerald-400/55';
      if (type === 'expense') return 'text-rose-400/55';
      return 'text-sky-400/55';
    }
    return 'text-slate-300';
  };

  // Renderizador do detalhe mês a mês de uma linha
  const renderMonthDetailsGrid = (
    monthlyValues: number[],
    totalAnnual: number,
    context?: { parentCategory?: { id: string; name: string; color?: string; icon?: string }; subcategory?: { id: string; name: string; color?: string; icon?: string }; nanoName?: string },
    paidOptions?: { type: 'income' | 'expense' | 'investment'; paidArr?: { count: number; unpaid: number; forecast?: number; forecastAmount?: number }[]; level: 'subcategory' | 'nano' }
  ) => {
    return (
      <div className="grid grid-cols-4 gap-1 p-2 bg-slate-950/80 rounded-xl border border-slate-800/80 mt-1.5 animate-fadeIn">
        {MONTH_SHORT_NAMES.map((mName, mIdx) => {
          const val = monthlyValues[mIdx] || 0;
          const isCurrentSelected = selectedMonthFilter === mIdx;
          const st = paidOptions?.paidArr?.[mIdx];
          const isMonthPaid = Boolean(val > 0 && st && st.count > 0 && st.unpaid === 0);
          const isMonthForecast = Boolean(val > 0 && st && (st.forecast || 0) > 0);
          let valColorClass = val > 0 ? 'text-slate-200' : 'text-slate-600';
          if (isMonthForecast && paidOptions?.type === 'expense' && paidOptions.level === 'nano') {
            valColorClass = 'text-amber-400/75';
          } else if (isMonthPaid && paidOptions) {
            if (paidOptions.type === 'income') {
              valColorClass = paidOptions.level === 'subcategory' ? 'text-emerald-400/70' : 'text-emerald-400/55';
            } else if (paidOptions.type === 'expense') {
              valColorClass = paidOptions.level === 'subcategory' ? 'text-rose-400/70' : 'text-rose-400/55';
            } else {
              valColorClass = paidOptions.level === 'subcategory' ? 'text-sky-400/70' : 'text-sky-400/55';
            }
          }
          return (
            <div
              key={mName}
              onClick={(e) => {
                e.stopPropagation();
                if (val > 0) {
                  handleOpenDrilldown(e, {
                    ...context,
                    monthIndex: mIdx,
                    amount: val,
                  });
                } else {
                  setSelectedMonthFilter(mIdx);
                }
              }}
              className={`p-1 rounded flex flex-col items-center justify-center cursor-pointer transition-colors ${isCurrentSelected ? 'bg-teal-500/20 border border-teal-500/40' : 'hover:bg-slate-900'
                } ${val > 0 ? 'hover:bg-teal-500/10 active:scale-95' : ''}`}
              title={val > 0 ? `Ver lançamentos em ${mName}` : undefined}
            >
              <span className="text-[9px] text-slate-400 font-semibold">{mName}</span>
              <span className={`text-[10px] tabular-nums font-bold ${valColorClass}`}>
                {isMonthForecast &&
                  paidOptions?.type === 'expense' &&
                  paidOptions.level === 'nano' &&
                  (st?.forecastAmount || 0) > 0 &&
                  (reportYear < new Date().getFullYear() || (reportYear === new Date().getFullYear() && mIdx <= new Date().getMonth())) && (
                  <span className="text-[8.5px] text-amber-300/45 mr-0.5 font-normal">
                    ({(st?.forecastAmount || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                  </span>
                )}
                {val > 0 ? formatCurrency(val) : '-'}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="space-y-4 animate-fadeIn pb-16">
      {/* 1. Barra Superior Compacta Mobile */}
      <div className="bg-slate-900/80 border border-slate-800/80 rounded-2xl p-3 shadow-lg space-y-3">
        <div className="flex items-center justify-between gap-2">
          {/* Seletor de Ano */}
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-1.5 py-1">
            <button
              type="button"
              onClick={() => setReportYear(y => y - 1)}
              className="p-1 text-slate-400 hover:text-white rounded transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs font-bold text-white tabular-nums">{reportYear}</span>
            <button
              type="button"
              onClick={() => {
                setReportYear(y => y + 1);
                setSelectedMonthFilter(0);
              }}
              className="p-1 text-slate-400 hover:text-white rounded transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Botões Rápidos de Ação: Congelar e Visualizar */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setBaselineModalTab('save');
                setIsBaselineModalOpen(true);
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/40 cursor-pointer shadow-sm active:scale-95 transition-all"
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
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer shadow-sm active:scale-95 transition-all ${activeBaseline
                ? 'bg-amber-500/20 text-amber-300 border-amber-500/60 ring-1 ring-amber-500/40'
                : 'bg-slate-950 text-slate-300 border-slate-800'
                }`}
            >
              {activeBaseline ? (
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>{activeBaseline ? 'Congelado' : `Ver (${baselines.length})`}</span>
            </button>
          </div>
        </div>

        {/* Banner de Modo Comparativo no Mobile */}
        {isCompareMode && (
          <div className="p-2.5 rounded-xl bg-gradient-to-r from-amber-950/60 to-slate-900 border border-amber-500/50 text-amber-200 text-xs space-y-2 animate-fadeIn">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <span>⚖️ Comparativo de Desvios</span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                className="px-2 py-0.5 bg-slate-800 text-slate-300 rounded text-[10px] font-semibold"
              >
                Sair
              </button>
            </div>
            {baselines.length > 0 ? (
              <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1">
                <span className="text-[10px] text-slate-400">Meta:</span>
                <select
                  value={effectiveCompareBaseline?.id || ''}
                  onChange={(e) => setCompareBaselineId(e.target.value)}
                  className="bg-transparent text-amber-300 font-bold text-xs focus:outline-none cursor-pointer w-full"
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
              <p className="text-[10px] text-amber-400">Nenhuma foto congelada salva para comparar.</p>
            )}
          </div>
        )}

        {/* Banner de Versão Congelada Ativa no Mobile */}
        {activeBaseline && (
          <div className="p-2.5 rounded-xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs flex items-center justify-between gap-2 animate-fadeIn">
            <div className="flex items-center gap-2 min-w-0">
              <Lock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <div className="truncate">
                <span className="font-bold text-white block truncate">{activeBaseline.title}</span>
                <span className="text-[10px] text-amber-300/80">Foto Congelada (Somente Leitura)</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedBaselineId(null)}
              className="px-2 py-1 bg-slate-900 border border-slate-700 text-slate-200 rounded-lg text-[10px] font-semibold shrink-0 cursor-pointer"
            >
              Tempo Real
            </button>
          </div>
        )}

        {/* 2. Filtros de Aba (Completo / Receitas / Despesas / Comparativo) + Expandir / Recolher */}
        <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-slate-800/80">
          <div className="flex items-center bg-slate-950 border border-slate-800 p-0.5 rounded-xl text-[10px] shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('all')}
              className={`px-2 py-1 rounded-lg font-medium transition-all cursor-pointer ${activeTab === 'all' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400'
                }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('income')}
              className={`px-2 py-1 rounded-lg font-medium transition-all cursor-pointer ${activeTab === 'income' ? 'bg-emerald-500/20 text-emerald-300 font-semibold' : 'text-slate-400'
                }`}
            >
              Receitas
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('expense')}
              className={`px-2 py-1 rounded-lg font-medium transition-all cursor-pointer ${activeTab === 'expense' ? 'bg-rose-500/20 text-rose-300 font-semibold' : 'text-slate-400'
                }`}
            >
              Despesas
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('compare');
                setCompareBaselineId(null);
                if (selectedBaselineId) setSelectedBaselineId(null);
              }}
              className={`px-2 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${activeTab === 'compare' ? 'bg-amber-500/25 text-amber-300 border border-amber-500/50' : 'text-slate-400'
                }`}
            >
              <span>⚖️ Comparar</span>
            </button>
          </div>

          <div className="flex items-center gap-1 text-[10px] shrink-0">
            <button
              type="button"
              onClick={expandAll}
              className="px-2 py-1 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded-lg font-medium cursor-pointer"
            >
              Abrir
            </button>
            <button
              type="button"
              onClick={collapseAll}
              className="px-2 py-1 bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 rounded-lg font-medium cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>

        {/* 3. Carrossel Horizontal de Pílulas de Mês */}
        <div className="pt-2 border-t border-slate-800/60">
          <div className="text-[10px] text-slate-400 mb-1 flex items-center justify-between">
            <span className="flex items-center gap-1 font-semibold">
              <CalendarDays className="w-3 h-3 text-teal-400" />
              Exibir por Mês:
            </span>
            <span className="text-teal-400 font-bold">
              {selectedMonthFilter === 'all' ? `Ano ${reportYear} Completo` : MONTH_SHORT_NAMES[selectedMonthFilter]}
            </span>
          </div>
          <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[11px] no-scrollbar">
            <button
              ref={el => { monthBtnRefs.current['all'] = el; }}
              type="button"
              onClick={() => setSelectedMonthFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-bold shrink-0 transition-colors cursor-pointer ${selectedMonthFilter === 'all'
                ? 'bg-teal-500 text-slate-950 shadow-sm'
                : 'bg-slate-950 text-slate-400 border border-slate-800'
                }`}
            >
              Ano Todo
            </button>
            {MONTH_SHORT_NAMES.map((m, idx) => (
              <button
                key={m}
                ref={el => { monthBtnRefs.current[String(idx)] = el; }}
                type="button"
                onClick={() => setSelectedMonthFilter(idx)}
                className={`px-2 py-1 rounded-lg font-semibold shrink-0 transition-colors cursor-pointer ${selectedMonthFilter === idx
                  ? 'bg-teal-500 text-slate-950 shadow-sm'
                  : 'bg-slate-950 text-slate-400 border border-slate-800'
                  }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Card Editável: Renda Base do Ano */}
      <div className="bg-slate-900/60 border border-slate-800/80 hover:border-amber-500/40 rounded-2xl p-3 flex items-center justify-between transition-colors text-xs">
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
            <div className="flex items-center gap-1.5 mt-1">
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
                className="w-full bg-slate-950 border border-amber-500/60 rounded-lg px-2.5 py-1 text-sm font-bold text-amber-300 outline-none tabular-nums"
              />
              <button
                type="button"
                onClick={handleSaveBaseIncome}
                className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shrink-0"
                title="Salvar"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setIsEditingBaseIncome(false)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer shrink-0"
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
              title="Toque para definir ou alterar sua renda base mensal"
            >
              {currentYearBaseIncome > 0 ? formatCurrency(currentYearBaseIncome) : 'Definir...'}
            </button>
          )}
        </div>
        <Wallet className="w-6 h-6 text-amber-400/40 shrink-0" />
      </div>

      {/* 3. Seção Vertical: RECEITAS */}
      {(activeTab === 'all' || activeTab === 'income' || activeTab === 'compare') && (
        <div className="space-y-2">
          {/* Header da Seção de Receitas */}
          <button
            type="button"
            onClick={() => toggleSection('income')}
            className="w-full flex items-center justify-between p-2.5 rounded-xl bg-emerald-950/40 hover:bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-1.5 font-bold text-xs">
              {collapsedSections.income ? (
                <ChevronRight className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              <span>RECEITAS</span>
            </div>
            <div className="text-right">
              <span className="text-xs font-black tabular-nums text-emerald-400 block">
                {formatCurrency(
                  selectedMonthFilter === 'all'
                    ? totalAnnualIncome
                    : displayIncomeTotals[selectedMonthFilter] || 0
                )}
              </span>
              {!activeBaseline && (() => {
                const pendingVal =
                  selectedMonthFilter === 'all'
                    ? matrixData.monthlyIncomePending.reduce((a, b) => a + b, 0)
                    : matrixData.monthlyIncomePending[selectedMonthFilter] || 0;
                return pendingVal > 0.005 ? (
                  <span className="block text-[9.5px] font-normal text-emerald-200/60 tabular-nums leading-tight">
                    {pendingVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                ) : null;
              })()}
              {renderMobileDiffBadge(
                selectedMonthFilter === 'all'
                  ? totalAnnualIncome
                  : displayIncomeTotals[selectedMonthFilter] || 0,
                compareLookup?.incomeTotals,
                compareLookup?.summary.totalIncome,
                'income'
              )}
            </div>
          </button>

          {/* Lista Vertical de Categorias de Receita */}
          {!collapsedSections.income && (
          <div className="space-y-1.5">
            {displayIncomeCategories.map(cat => {
              const catVal = getValueToDisplay(cat.monthlyValues, cat.total);
              const isExpanded = Boolean(expandedCategories[cat.id]);
              const subs = cat.subcategories;
              const isDetailOpen = Boolean(expandedMonthDetails[`cat-${cat.id}`]);
              const baseCat = compareLookup?.catMap[cat.id];

              return (
                <div
                  key={cat.id}
                  className="bg-slate-900/70 border border-slate-800/80 rounded-xl overflow-hidden"
                >
                  {/* Linha Categoria Pai */}
                  <div
                    onClick={() => toggleExpand(cat.id)}
                    className="p-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {subs.length > 0 ? (
                        <span className="p-0.5 text-slate-400">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </span>
                      ) : (
                        <span className="w-3.5 inline-block text-center text-slate-600">•</span>
                      )}
                      <span className="font-semibold text-slate-200 text-xs truncate">{cat.name}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-right">
                        <span className="text-xs font-bold text-emerald-400 tabular-nums block">
                          {catVal > 0 ? formatCurrency(catVal) : '-'}
                        </span>
                        {renderMobileDiffBadge(catVal, baseCat?.monthly, baseCat?.total, 'income')}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMonthDetails(`cat-${cat.id}`);
                        }}
                        className="p-1 text-slate-500 hover:text-teal-400 rounded transition-colors"
                        title="Ver detalhe dos 12 meses"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Grid de 12 Meses da Categoria Pai (quando ativado) */}
                  {isDetailOpen && renderMonthDetailsGrid(cat.monthlyValues, cat.total)}

                  {/* Subcategorias de Receita */}
                  {isExpanded && subs.length > 0 && (
                    <div className="pl-4 pr-2 pb-2 pt-1 border-t border-slate-800/40 space-y-1 bg-slate-950/40">
                      {subs.map(sub => {
                        const subVal = getValueToDisplay(sub.monthlyValues, sub.total);
                        const hasNanos = sub.nanos && sub.nanos.length > 0;
                        const isSubExpanded = Boolean(expandedSubcategories[sub.id]);
                        const isSubDetailOpen = Boolean(expandedMonthDetails[`sub-${sub.id}`]);
                        const baseSub = compareLookup?.subMap[sub.id];

                        return (
                          <div key={sub.id} className="border border-slate-800/40 rounded-lg p-2 bg-slate-900/40">
                            <div
                              onClick={() => hasNanos && toggleExpandSubcategory(sub.id)}
                              className={`flex items-center justify-between gap-2 ${hasNanos ? 'cursor-pointer' : ''}`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {hasNanos ? (
                                  <span className="p-0.5 text-slate-400">
                                    {isSubExpanded ? (
                                      <ChevronDown className="w-3 h-3 text-emerald-400" />
                                    ) : (
                                      <ChevronRight className="w-3 h-3 text-slate-400" />
                                    )}
                                  </span>
                                ) : (
                                  <span className="w-3 inline-block text-center text-slate-600 text-xs">•</span>
                                )}
                                <span className="text-[11px] font-medium text-slate-300 truncate">{sub.name}</span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <div className="text-right">
                                  <span className={`text-[11px] font-semibold tabular-nums block ${getSubPaidColorClass('income', subVal, matrixData.catMonthPaidStatus[sub.id])}`}>
                                    {subVal > 0 ? formatCurrency(subVal) : '-'}
                                  </span>
                                  {renderMobileDiffBadge(subVal, baseSub?.monthly, baseSub?.total, 'income')}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleMonthDetails(`sub-${sub.id}`);
                                  }}
                                  className="p-1 text-slate-500 hover:text-teal-400 rounded transition-colors"
                                >
                                  <Calendar className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {/* Grid 12 Meses da Subcategoria */}
                            {isSubDetailOpen && renderMonthDetailsGrid(sub.monthlyValues, sub.total, { parentCategory: cat, subcategory: sub }, { type: 'income', paidArr: matrixData.catMonthPaidStatus[sub.id], level: 'subcategory' })}

                            {/* Nano-Categorias de Receita */}
                            {isSubExpanded && hasNanos && (
                              <div className="mt-1 pl-4 space-y-1 border-l-2 border-emerald-500/20 pt-1">
                                {sub.nanos.map(nano => {
                                  const nanoVal = getValueToDisplay(nano.monthlyValues, nano.total);
                                  const isNanoDetailOpen = Boolean(expandedMonthDetails[`nano-${sub.id}-${nano.name}`]);
                                  const nanoKey = normalizeKey(nano.name);
                                  const baseNano = compareLookup?.nanoMap[`${sub.id}_${nanoKey}`];
                                  const nanoStatusKey = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoKey] ? nanoKey : '_others';
                                  const nanoPaidArr = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoStatusKey];

                                  return (
                                    <div key={nano.name} className="py-0.5">
                                      <div className="flex items-center justify-between gap-1 text-[10px]">
                                        <span className="text-slate-400 italic truncate">↳ {nano.name}</span>
                                        <div className="flex items-center gap-1">
                                          <div className="text-right">
                                            <span className={`tabular-nums block ${getNanoPaidColorClass('income', nanoVal, nanoPaidArr)}`}>
                                              {nanoVal > 0 ? formatCurrency(nanoVal) : '-'}
                                            </span>
                                            {renderMobileDiffBadge(nanoVal, baseNano?.monthly, baseNano?.total, 'income')}
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => toggleMonthDetails(`nano-${sub.id}-${nano.name}`)}
                                            className="p-0.5 text-slate-600 hover:text-teal-400 rounded"
                                          >
                                            <Calendar className="w-2.5 h-2.5" />
                                          </button>
                                        </div>
                                      </div>
                                      {isNanoDetailOpen && renderMonthDetailsGrid(nano.monthlyValues, nano.total)}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {/* 4. Seção Vertical: DESPESAS */}
      {(activeTab === 'all' || activeTab === 'expense' || activeTab === 'compare') && (
        <div className="space-y-2">
          {/* Header da Seção de Despesas */}
          <button
            type="button"
            onClick={() => toggleSection('expense')}
            className="w-full flex items-center justify-between p-2.5 rounded-xl bg-rose-950/40 hover:bg-rose-950/60 border border-rose-500/30 text-rose-300 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-1.5 font-bold text-xs">
              {collapsedSections.expense ? (
                <ChevronRight className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-rose-400 shrink-0" />
              )}
              <TrendingDown className="w-4 h-4 text-rose-400" />
              <span>DESPESAS / CONTAS</span>
            </div>
            <div className="text-right">
              <span className="text-xs font-black tabular-nums text-rose-400 block">
                {formatCurrency(
                  selectedMonthFilter === 'all'
                    ? totalAnnualExpense
                    : displayExpenseTotals[selectedMonthFilter] || 0
                )}
              </span>
              {!activeBaseline && (() => {
                const pendingVal =
                  selectedMonthFilter === 'all'
                    ? matrixData.monthlyExpensePending.reduce((a, b) => a + b, 0)
                    : matrixData.monthlyExpensePending[selectedMonthFilter] || 0;
                return pendingVal > 0.005 ? (
                  <span className="block text-[9.5px] font-normal text-rose-200/60 tabular-nums leading-tight">
                    {pendingVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                ) : null;
              })()}
              {renderMobileDiffBadge(
                selectedMonthFilter === 'all'
                  ? totalAnnualExpense
                  : displayExpenseTotals[selectedMonthFilter] || 0,
                compareLookup?.expenseTotals,
                compareLookup?.summary.totalExpense,
                'expense'
              )}
            </div>
          </button>

          {/* Lista Vertical de Categorias de Despesa */}
          {!collapsedSections.expense && (
          <div className="space-y-1.5">
            {displayExpenseCategories.map(cat => {
              const catVal = getValueToDisplay(cat.monthlyValues, cat.total);
              const isExpanded = Boolean(expandedCategories[cat.id]);
              const subs = cat.subcategories;
              const isDetailOpen = Boolean(expandedMonthDetails[`cat-${cat.id}`]);
              const baseCat = compareLookup?.catMap[cat.id];

              return (
                <div
                  key={cat.id}
                  className="bg-slate-900/70 border border-slate-800/80 rounded-xl overflow-hidden"
                >
                  {/* Linha Categoria Pai */}
                  <div
                    onClick={() => toggleExpand(cat.id)}
                    className="p-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {subs.length > 0 ? (
                        <span className="p-0.5 text-slate-400">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-teal-400" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </span>
                      ) : (
                        <span className="w-3.5 inline-block text-center text-slate-600">•</span>
                      )}
                      <span className="font-semibold text-slate-200 text-xs truncate">{cat.name}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <div
                        onClick={(e) => {
                          e.stopPropagation();
                          if (catVal > 0) {
                            handleOpenDrilldown(e, {
                              parentCategory: cat,
                              monthIndex: typeof selectedMonthFilter === 'number' ? selectedMonthFilter : undefined,
                              amount: catVal,
                            });
                          }
                        }}
                        className={`text-right ${catVal > 0 ? 'cursor-pointer hover:opacity-80 active:scale-95' : ''}`}
                      >
                        <span className="text-xs font-bold text-rose-400 tabular-nums block">
                          {catVal > 0 ? formatCurrency(catVal) : '-'}
                        </span>
                        {renderMobileDiffBadge(catVal, baseCat?.monthly, baseCat?.total, 'expense')}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMonthDetails(`cat-${cat.id}`);
                        }}
                        className="p-1 text-slate-500 hover:text-teal-400 rounded transition-colors"
                        title="Ver detalhe dos 12 meses"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Grid de 12 Meses da Categoria Pai (quando ativado) */}
                  {isDetailOpen && renderMonthDetailsGrid(cat.monthlyValues, cat.total, { parentCategory: cat })}

                  {/* Subcategorias de Despesa */}
                  {isExpanded && subs.length > 0 && (
                    <div className="pl-4 pr-2 pb-2 pt-1 border-t border-slate-800/40 space-y-1 bg-slate-950/40">
                      {subs.map(sub => {
                        const subVal = getValueToDisplay(sub.monthlyValues, sub.total);
                        const hasNanos = sub.nanos && sub.nanos.length > 0;
                        const isSubExpanded = Boolean(expandedSubcategories[sub.id]);
                        const isSubDetailOpen = Boolean(expandedMonthDetails[`sub-${sub.id}`]);
                        const baseSub = compareLookup?.subMap[sub.id];

                        return (
                          <div key={sub.id} className="border border-slate-800/40 rounded-lg p-2 bg-slate-900/40">
                            <div
                              onClick={() => hasNanos && toggleExpandSubcategory(sub.id)}
                              className={`flex items-center justify-between gap-2 ${hasNanos ? 'cursor-pointer' : ''}`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {hasNanos ? (
                                  <span className="p-0.5 text-slate-400">
                                    {isSubExpanded ? (
                                      <ChevronDown className="w-3 h-3 text-teal-400" />
                                    ) : (
                                      <ChevronRight className="w-3 h-3 text-slate-400" />
                                    )}
                                  </span>
                                ) : (
                                  <span className="w-3 inline-block text-center text-slate-600 text-xs">•</span>
                                )}
                                <span className="text-[11px] font-medium text-slate-300 truncate">{sub.name}</span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <div
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (subVal > 0) {
                                      handleOpenDrilldown(e, {
                                        parentCategory: cat,
                                        subcategory: sub,
                                        monthIndex: typeof selectedMonthFilter === 'number' ? selectedMonthFilter : undefined,
                                        amount: subVal,
                                      });
                                    }
                                  }}
                                  className={`text-right ${subVal > 0 ? 'cursor-pointer hover:opacity-80 active:scale-95' : ''}`}
                                >
                                  <span className={`text-[11px] font-semibold tabular-nums block ${getSubPaidColorClass('expense', subVal, matrixData.catMonthPaidStatus[sub.id])}`}>
                                    {subVal > 0 ? formatCurrency(subVal) : '-'}
                                  </span>
                                  {renderMobileDiffBadge(subVal, baseSub?.monthly, baseSub?.total, 'expense')}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleMonthDetails(`sub-${sub.id}`);
                                  }}
                                  className="p-1 text-slate-500 hover:text-teal-400 rounded transition-colors"
                                >
                                  <Calendar className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {/* Grid 12 Meses da Subcategoria */}
                            {isSubDetailOpen && renderMonthDetailsGrid(sub.monthlyValues, sub.total, { parentCategory: cat, subcategory: sub }, { type: 'expense', paidArr: matrixData.catMonthPaidStatus[sub.id], level: 'subcategory' })}

                            {/* Nano-Categorias de Despesa */}
                            {isSubExpanded && hasNanos && (
                              <div className="mt-1 pl-4 space-y-1 border-l-2 border-teal-500/20 pt-1">
                                {sub.nanos.map(nano => {
                                  const nanoVal = getValueToDisplay(nano.monthlyValues, nano.total);
                                  const isNanoDetailOpen = Boolean(expandedMonthDetails[`nano-${sub.id}-${nano.name}`]);
                                  const nanoKey = normalizeKey(nano.name);
                                  const baseNano = compareLookup?.nanoMap[`${sub.id}_${nanoKey}`];
                                  const nanoStatusKey = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoKey] ? nanoKey : '_others';
                                  const nanoPaidArr = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoStatusKey];

                                  return (
                                    <div key={nano.name} className="py-0.5">
                                      <div className="flex items-center justify-between gap-1 text-[10px]">
                                        <span className="text-slate-400 italic truncate">↳ {nano.name}</span>
                                        <div className="flex items-center gap-1">
                                          <div
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              if (nanoVal > 0) {
                                                handleOpenDrilldown(e, {
                                                  parentCategory: cat,
                                                  subcategory: sub,
                                                  nanoName: nano.name,
                                                  monthIndex: typeof selectedMonthFilter === 'number' ? selectedMonthFilter : undefined,
                                                  amount: nanoVal,
                                                });
                                              }
                                            }}
                                            className={`text-right ${nanoVal > 0 ? 'cursor-pointer hover:opacity-80 active:scale-95' : ''}`}
                                          >
                                            <span className={`tabular-nums block ${getNanoPaidColorClass('expense', nanoVal, nanoPaidArr)}`}>
                                              {nanoVal > 0 ? formatCurrency(nanoVal) : '-'}
                                            </span>
                                            {renderMobileDiffBadge(nanoVal, baseNano?.monthly, baseNano?.total, 'expense')}
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => toggleMonthDetails(`nano-${sub.id}-${nano.name}`)}
                                            className="p-0.5 text-slate-600 hover:text-teal-400 rounded"
                                          >
                                            <Calendar className="w-2.5 h-2.5" />
                                          </button>
                                        </div>
                                      </div>
                                      {isNanoDetailOpen && renderMonthDetailsGrid(nano.monthlyValues, nano.total, { parentCategory: cat, subcategory: sub, nanoName: nano.name }, { type: 'expense', paidArr: nanoPaidArr, level: 'nano' })}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {/* 4.2 Faixa Informativa: DESPESAS PREVISTAS */}
      {(activeTab === 'all' || activeTab === 'expense' || activeTab === 'compare') && (() => {
        const forecastVal =
          selectedMonthFilter === 'all'
            ? forecastMonthlySummary.totalAnnual
            : forecastMonthlySummary.totals[selectedMonthFilter];
        const forecastCount =
          selectedMonthFilter === 'all'
            ? forecastMonthlySummary.allTxs.length
            : forecastMonthlySummary.txsByMonth[selectedMonthFilter].length;
        return (
          <button
            type="button"
            onClick={(e) => forecastVal > 0 && handleOpenForecastDrilldown(e)}
            className={`w-full flex items-center justify-between p-2.5 rounded-xl bg-amber-950/35 border border-amber-500/30 text-amber-300 transition-colors text-left ${
              forecastVal > 0 ? 'hover:bg-amber-950/55 cursor-pointer' : 'opacity-65 cursor-default'
            }`}
          >
            <div className="flex items-center gap-1.5 font-bold text-xs">
              <TrendingDown className="w-4 h-4 text-amber-400" />
              <span>DESPESAS PREVISTAS</span>
              {forecastCount > 0 && (
                <span className="text-[10px] font-medium px-1.5 py-0.2 rounded-full bg-amber-500/20 text-amber-300">
                  {forecastCount}
                </span>
              )}
            </div>
            <span className="text-xs font-black tabular-nums text-amber-400">
              {forecastVal > 0 ? formatCurrency(forecastVal) : 'R$ 0,00'}
            </span>
          </button>
        );
      })()}

      {/* 4.5 Seção Vertical: INVESTIMENTOS */}
      {(activeTab === 'all' || activeTab === 'investment' || activeTab === 'compare') && (
        <div className="space-y-2">
          {/* Header da Seção de Investimentos */}
          <button
            type="button"
            onClick={() => toggleSection('investment')}
            className="w-full flex items-center justify-between p-2.5 rounded-xl bg-sky-950/40 hover:bg-sky-950/60 border border-sky-500/30 text-sky-300 transition-colors cursor-pointer text-left"
          >
            <div className="flex items-center gap-1.5 font-bold text-xs">
              {collapsedSections.investment ? (
                <ChevronRight className="w-4 h-4 text-sky-400 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 text-sky-400 shrink-0" />
              )}
              <PiggyBank className="w-4 h-4 text-sky-400" />
              <span>INVESTIMENTOS</span>
            </div>
            <div className="text-right">
              <span className="text-xs font-black tabular-nums text-sky-400 block">
                {formatCurrency(
                  selectedMonthFilter === 'all'
                    ? totalAnnualInvestment
                    : displayInvestmentTotals[selectedMonthFilter] || 0
                )}
              </span>
              {!activeBaseline && (() => {
                const pendingVal =
                  selectedMonthFilter === 'all'
                    ? matrixData.monthlyInvestmentPending.reduce((a, b) => a + b, 0)
                    : matrixData.monthlyInvestmentPending[selectedMonthFilter] || 0;
                return pendingVal > 0.005 ? (
                  <span className="block text-[9.5px] font-normal text-sky-200/60 tabular-nums leading-tight">
                    {pendingVal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                ) : null;
              })()}
              {renderMobileDiffBadge(
                selectedMonthFilter === 'all'
                  ? totalAnnualInvestment
                  : displayInvestmentTotals[selectedMonthFilter] || 0,
                compareLookup?.investmentTotals,
                compareLookup?.summary.totalInvestment,
                'expense'
              )}
            </div>
          </button>

          {/* Lista Vertical de Categorias de Investimento */}
          {!collapsedSections.investment && (
          <div className="space-y-1.5">
            {displayInvestmentCategories.map(cat => {
              const catVal = getValueToDisplay(cat.monthlyValues, cat.total);
              const isExpanded = Boolean(expandedCategories[cat.id]);
              const subs = cat.subcategories;
              const isDetailOpen = Boolean(expandedMonthDetails[`cat-${cat.id}`]);
              const baseCat = compareLookup?.catMap[cat.id];

              return (
                <div
                  key={cat.id}
                  className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-2.5 transition-all"
                >
                  <div
                    onClick={() => toggleExpand(cat.id)}
                    className="flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {subs.length > 0 ? (
                        <span className="p-0.5 text-slate-400">
                          {isExpanded ? (
                            <ChevronDown className="w-3.5 h-3.5 text-sky-400" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                          )}
                        </span>
                      ) : (
                        <span className="w-3.5 inline-block" />
                      )}
                      <div className="min-w-0">
                        <span className="font-semibold text-white text-xs block truncate">
                          {cat.name}
                        </span>
                        {subs.length > 0 && !isExpanded && (
                          <span className="text-[10px] text-slate-400">
                            {subs.length} subcategorias
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span className="text-xs font-bold text-slate-200 tabular-nums block">
                          {catVal > 0 ? formatCurrency(catVal) : '-'}
                        </span>
                        {renderMobileDiffBadge(catVal, baseCat?.monthly, baseCat?.total, 'expense')}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMonthDetails(`cat-${cat.id}`);
                        }}
                        className="p-1 text-slate-400 hover:text-sky-400 rounded-lg bg-slate-800/60 transition-colors"
                        title="Ver 12 meses desta categoria"
                      >
                        <Calendar className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {isDetailOpen && renderMonthDetailsGrid(cat.monthlyValues, cat.total)}

                  {isExpanded && subs.length > 0 && (
                    <div className="mt-2 pl-4 space-y-1.5 border-l-2 border-amber-500/20 pt-1">
                      {subs.map(sub => {
                        const subVal = getValueToDisplay(sub.monthlyValues, sub.total);
                        const hasNanos = sub.nanos && sub.nanos.length > 0;
                        const isSubExpanded = Boolean(expandedSubcategories[sub.id]);
                        const isSubDetailOpen = Boolean(expandedMonthDetails[`sub-${sub.id}`]);
                        const baseSub = compareLookup?.subMap[sub.id];

                        return (
                          <div key={sub.id} className="border border-slate-800/40 rounded-lg p-2 bg-slate-900/40">
                            <div
                              onClick={() => hasNanos && toggleExpandSubcategory(sub.id)}
                              className={`flex items-center justify-between gap-2 ${hasNanos ? 'cursor-pointer' : ''}`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                {hasNanos ? (
                                  <span className="p-0.5 text-slate-400">
                                    {isSubExpanded ? (
                                      <ChevronDown className="w-3 h-3 text-amber-400" />
                                    ) : (
                                      <ChevronRight className="w-3 h-3 text-slate-400" />
                                    )}
                                  </span>
                                ) : (
                                  <span className="w-3 inline-block text-center text-slate-600 text-xs">•</span>
                                )}
                                <span className="text-[11px] font-medium text-slate-300 truncate">{sub.name}</span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <div className="text-right">
                                  <span className={`text-[11px] font-semibold tabular-nums block ${getSubPaidColorClass('investment', subVal, matrixData.catMonthPaidStatus[sub.id])}`}>
                                    {subVal > 0 ? formatCurrency(subVal) : '-'}
                                  </span>
                                  {renderMobileDiffBadge(subVal, baseSub?.monthly, baseSub?.total, 'expense')}
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleMonthDetails(`sub-${sub.id}`);
                                  }}
                                  className="p-1 text-slate-500 hover:text-amber-400 rounded transition-colors"
                                >
                                  <Calendar className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {isSubDetailOpen && renderMonthDetailsGrid(sub.monthlyValues, sub.total, { parentCategory: cat, subcategory: sub }, { type: 'investment', paidArr: matrixData.catMonthPaidStatus[sub.id], level: 'subcategory' })}

                            {isSubExpanded && hasNanos && (
                              <div className="mt-1 pl-4 space-y-1 border-l-2 border-amber-500/20 pt-1">
                                {sub.nanos.map(nano => {
                                  const nanoVal = getValueToDisplay(nano.monthlyValues, nano.total);
                                  const isNanoDetailOpen = Boolean(expandedMonthDetails[`nano-${sub.id}-${nano.name}`]);
                                  const nanoKey = normalizeKey(nano.name);
                                  const baseNano = compareLookup?.nanoMap[`${sub.id}_${nanoKey}`];
                                  const nanoStatusKey = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoKey] ? nanoKey : '_others';
                                  const nanoPaidArr = matrixData.nanoMonthPaidStatus[sub.id]?.[nanoStatusKey];

                                  return (
                                    <div key={nano.name} className="py-0.5">
                                      <div className="flex items-center justify-between gap-1 text-[10px]">
                                        <span className="text-slate-400 italic truncate">↳ {nano.name}</span>
                                        <div className="flex items-center gap-1">
                                          <div className="text-right">
                                            <span className={`tabular-nums block ${getNanoPaidColorClass('investment', nanoVal, nanoPaidArr)}`}>
                                              {nanoVal > 0 ? formatCurrency(nanoVal) : '-'}
                                            </span>
                                            {renderMobileDiffBadge(nanoVal, baseNano?.monthly, baseNano?.total, 'expense')}
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => toggleMonthDetails(`nano-${sub.id}-${nano.name}`)}
                                            className="p-0.5 text-slate-600 hover:text-amber-400 rounded"
                                          >
                                            <Calendar className="w-2.5 h-2.5" />
                                          </button>
                                        </div>
                                      </div>
                                      {isNanoDetailOpen && renderMonthDetailsGrid(nano.monthlyValues, nano.total, { parentCategory: cat, subcategory: sub, nanoName: nano.name }, { type: 'investment', paidArr: nanoPaidArr, level: 'nano' })}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {/* 5. Seção de FLUXO DE CAIXA E RESULTADO ANUAL */}
      {(activeTab === 'all' || activeTab === 'compare') && (
        <div className="space-y-2 pt-2 border-t border-slate-800">
          {/* Fluxo de Caixa Líquido Final */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MinusCircle className="w-4 h-4 text-teal-400 shrink-0" />
              <div>
                <span className="font-bold text-white text-xs block">SALDO TOTAL (LÍQUIDO FINAL)</span>
                <span className="text-[10px] text-slate-400">
                  {selectedMonthFilter === 'all' ? `Ano ${reportYear}` : MONTH_SHORT_NAMES[selectedMonthFilter]}
                </span>
              </div>
            </div>
            <div className="text-right">
              <span
                className={`text-xs font-black tabular-nums block ${(selectedMonthFilter === 'all'
                  ? totalAnnualCashFlow
                  : displayNetTotals[selectedMonthFilter] || 0) >= 0
                  ? 'text-emerald-400'
                  : 'text-rose-400'
                  }`}
              >
                {formatCurrency(
                  selectedMonthFilter === 'all'
                    ? totalAnnualCashFlow
                    : displayNetTotals[selectedMonthFilter] || 0
                )}
              </span>
              {renderMobileDiffBadge(
                selectedMonthFilter === 'all'
                  ? totalAnnualCashFlow
                  : displayNetTotals[selectedMonthFilter] || 0,
                compareLookup?.netTotals,
                compareLookup?.summary.netBalance,
                'net'
              )}
            </div>
          </div>

          {/* Saldo Acumulado */}
          <div className="bg-teal-950/30 border border-teal-500/20 rounded-xl p-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-teal-400 shrink-0" />
              <div>
                <span className="font-bold text-teal-300 text-xs block">FLUXO ACUMULADO</span>
                <span className="text-[10px] text-teal-400/80">
                  {selectedMonthFilter === 'all' ? `Até Dez/${reportYear}` : `Até ${MONTH_SHORT_NAMES[selectedMonthFilter]}/${reportYear}`}
                </span>
              </div>
            </div>
            <div className="text-right">
              <span
                className={`text-xs font-black tabular-nums block ${(selectedMonthFilter === 'all'
                  ? displayAccumulatedTotals[11] || 0
                  : displayAccumulatedTotals[selectedMonthFilter] || 0) >= 0
                  ? 'text-teal-300'
                  : 'text-rose-400'
                  }`}
              >
                {formatCurrency(
                  selectedMonthFilter === 'all'
                    ? displayAccumulatedTotals[11] || 0
                    : displayAccumulatedTotals[selectedMonthFilter] || 0
                )}
              </span>
              {(() => {
                let baseAcc: number | undefined;
                if (compareLookup?.netTotals) {
                  if (selectedMonthFilter === 'all') {
                    baseAcc = compareLookup.netTotals.reduce((a, b) => a + b, 0);
                  } else {
                    baseAcc = compareLookup.netTotals.slice(0, selectedMonthFilter + 1).reduce((a, b) => a + b, 0);
                  }
                }
                const curAcc = selectedMonthFilter === 'all'
                  ? (displayAccumulatedTotals[11] || 0)
                  : (displayAccumulatedTotals[selectedMonthFilter] || 0);

                return renderMobileDiffBadge(curAcc, undefined, baseAcc, 'net');
              })()}
            </div>
          </div>

          {/* Saldo Geral das Contas (Expansível com Sub-Contas) */}
          <div className="space-y-1.5 pt-1">
            <button
              type="button"
              onClick={() => toggleSection('accounts')}
              className="w-full bg-emerald-950/35 hover:bg-emerald-950/55 border border-emerald-500/35 rounded-xl p-3 flex items-center justify-between transition-colors cursor-pointer text-left"
            >
              <div className="flex items-center gap-2">
                {collapsedSections.accounts ? (
                  <ChevronRight className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <Wallet className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <span className="font-bold text-emerald-300 text-xs block">SALDO CONTA CORRENTE</span>
                  <span className="text-[10px] text-emerald-400/80">
                    {MONTH_SHORT_NAMES[accountsMonthlySummary.activeIdx]}/{reportYear} · {accountsMonthlySummary.rows.length}{' '}
                    {accountsMonthlySummary.rows.length === 1 ? 'conta' : 'contas'}
                  </span>
                </div>
              </div>
              <span
                className={`text-xs font-black tabular-nums ${
                  accountsMonthlySummary.activeTotal >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatCurrency(accountsMonthlySummary.activeTotal)}
              </span>
            </button>

            {!collapsedSections.accounts && (
              <div className="space-y-1 pl-2">
                {accountsMonthlySummary.rows.map(({ account: acc, monthlyBalances }) => {
                  const accBal = monthlyBalances[accountsMonthlySummary.activeIdx] || 0;
                  return (
                    <div
                      key={acc.id}
                      className="bg-slate-900/75 border border-slate-800/80 rounded-xl px-3 py-2.5 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: acc.color || '#10b981' }}
                        />
                        <span className="font-medium text-slate-200 truncate">{acc.name}</span>
                        {!acc.includeInTotal && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                            Fora do total
                          </span>
                        )}
                      </div>
                      <span
                        className={`font-bold tabular-nums shrink-0 ${
                          accBal > 0 ? 'text-emerald-400' : accBal < 0 ? 'text-rose-400' : 'text-slate-400'
                        }`}
                      >
                        {formatCurrency(accBal)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Saldo Geral Contas Investimento (Expansível com Sub-Contas) */}
          {accountsMonthlySummary.investmentRows.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <button
                type="button"
                onClick={() => setCollapsedSections(prev => ({ ...prev, investmentAccounts: !prev.investmentAccounts }))}
                className="w-full bg-sky-950/35 hover:bg-sky-950/55 border border-sky-500/35 rounded-xl p-3 flex items-center justify-between transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-2">
                  {collapsedSections.investmentAccounts ? (
                    <ChevronRight className="w-4 h-4 text-sky-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-sky-400 shrink-0" />
                  )}
                  <PiggyBank className="w-4 h-4 text-sky-400 shrink-0" />
                  <div>
                    <span className="font-bold text-sky-300 text-xs block">SALDO CONTA INVESTIMENTO</span>
                    <span className="text-[10px] text-sky-400/80">
                      {MONTH_SHORT_NAMES[accountsMonthlySummary.activeIdx]}/{reportYear} · {accountsMonthlySummary.investmentRows.length}{' '}
                      {accountsMonthlySummary.investmentRows.length === 1 ? 'conta' : 'contas'}
                    </span>
                  </div>
                </div>
                <span
                  className={`text-xs font-black tabular-nums ${
                    accountsMonthlySummary.investmentActiveTotal >= 0 ? 'text-sky-400' : 'text-rose-400'
                  }`}
                >
                  {formatCurrency(accountsMonthlySummary.investmentActiveTotal)}
                </span>
              </button>

              {!collapsedSections.investmentAccounts && (
                <div className="space-y-1 pl-2">
                  {accountsMonthlySummary.investmentRows.map(({ account: acc, monthlyBalances }) => {
                    const accBal = monthlyBalances[accountsMonthlySummary.activeIdx] || 0;
                    return (
                      <div
                        key={acc.id}
                        className="bg-slate-900/75 border border-slate-800/80 rounded-xl px-3 py-2.5 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: acc.color || '#0ea5e9' }}
                          />
                          <span className="font-medium text-slate-200 truncate">{acc.name}</span>
                        </div>
                        <span
                          className={`font-bold tabular-nums shrink-0 ${
                            accBal > 0 ? 'text-sky-400' : accBal < 0 ? 'text-rose-400' : 'text-slate-400'
                          }`}
                        >
                          {formatCurrency(accBal)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Card Final Mobile: INVESTIMENTO ACUMULADO */}
              <div className="bg-sky-950/25 border border-sky-500/30 rounded-xl p-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-sky-400 shrink-0" />
                  <div>
                    <span className="font-bold text-sky-300 text-xs block">INVESTIMENTO ACUMULADO</span>
                    <span className="text-[10px] text-sky-400/80">
                      Acumulado até {selectedMonthFilter === 'all' ? `DEZ/${reportYear}` : `${MONTH_SHORT_NAMES[accountsMonthlySummary.activeIdx]}/${reportYear}`}
                    </span>
                  </div>
                </div>
                <span
                  className={`text-xs font-black tabular-nums ${
                    accountsMonthlySummary.investmentAccumulatedActiveTotal >= 0 ? 'text-sky-300' : 'text-rose-400'
                  }`}
                >
                  {formatCurrency(accountsMonthlySummary.investmentAccumulatedActiveTotal)}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal de Baselines / Versões Congeladas */}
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

      {/* Popover Flutuante de Lançamentos Reais Mobile (Drilldown) */}
      <AnnualReportDrilldownPopover
        isOpen={Boolean(drilldownTarget)}
        onClose={() => setDrilldownTarget(null)}
        target={drilldownTarget}
        onEditTransaction={onEditTransaction}
      />
    </div>
  );
};

