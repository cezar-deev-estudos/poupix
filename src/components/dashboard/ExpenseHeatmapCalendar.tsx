'use client';

import React, { useMemo } from 'react';
import { Transaction } from '@/types/finance';
import { Flame, Info } from 'lucide-react';
import { formatCurrency } from '@/lib/utils';
import { useFinance } from '@/context/FinanceContext';
import { getTransactionInvoicePeriod, isSameId } from '@/lib/invoiceHelpers';

interface ExpenseHeatmapCalendarProps {
  transactions: Transaction[];
  year: number;
  month: number; // 0 a 11
  selectedDate?: string | null;
  onSelectDate?: (dateStr: string) => void;
  compact?: boolean;
}

const WEEKDAYS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

export const ExpenseHeatmapCalendar: React.FC<ExpenseHeatmapCalendarProps> = ({
  transactions,
  year,
  month,
  selectedDate,
  onSelectDate,
  compact = false,
}) => {
  const { creditCards, transactions: allTransactions } = useFinance();

  // 1. Agrupar despesas e receitas por dia (YYYY-MM-DD)
  const { dailyTotals, dailyIncomes, maxExpense, weekendRatio, activeDaysCount, totalMonthExpenses } = useMemo(() => {
    const totals: Record<string, number> = {};
    const incomes: Record<string, number> = {};
    let max = 0;
    let weekendSum = 0;
    let weekendDays = 0;
    let weekdaySum = 0;
    let weekdayDays = 0;
    let totalAll = 0;

    const periodKey = `${year}-${String(month + 1).padStart(2, '0')}`;
    const cardPaidDateMap = new Map<string, string>();
    creditCards.forEach(card => {
      const invoicePaidDesc = `pagamento de fatura - ${card.name.toLowerCase()}`;
      const debitTx = allTransactions.find(
        tx =>
          !tx.creditCardId &&
          tx.description.toLowerCase() === invoicePaidDesc &&
          (tx.date.startsWith(periodKey) || tx.notes?.includes(periodKey))
      );
      if (debitTx?.date) {
        cardPaidDateMap.set(card.id, debitTx.date.split('T')[0]);
      }
    });

    transactions.forEach(t => {
      if (t.ignoreInTotals) return;
      if (!t.creditCardId && /^Pagamento de Fatura\s*-\s*/i.test(t.description || '')) return;

      let dateStr = '';

      if (t.creditCardId) {
        // Despesas de Cartão de Crédito incidem na data efetiva do pagamento (se paga) ou no vencimento da fatura
        const card = creditCards.find(c => isSameId(c.id, t.creditCardId));
        const invoicePeriod = getTransactionInvoicePeriod(t, card);
        // Garantir que a fatura pertence ao mês e ano visualizados no calendário
        if (invoicePeriod.year !== year || invoicePeriod.month !== month) return;

        const isPaid = card?.manualInvoiceStatus?.[periodKey] === 'paid' || t.paid;
        const paidDate = isPaid && card ? cardPaidDateMap.get(card.id) : undefined;
        const dueDay = card?.dueDay || 10;
        dateStr = paidDate || `${year}-${String(month + 1).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;
      } else {
        // Transações de conta/carteira utilizam a data de lançamento
        dateStr = t.date ? t.date.split('T')[0] : '';
        if (!dateStr) return;

        const [y, m] = dateStr.split('-').map(Number);
        if (y !== year || m !== month + 1) return;
      }

      if (t.type === 'income') {
        incomes[dateStr] = (incomes[dateStr] || 0) + t.amount;
        return;
      }

      // Considerar apenas despesas (exceto ignoradas se houver flag)
      if (t.type === 'expense' || t.creditCardId) {
        totals[dateStr] = (totals[dateStr] || 0) + t.amount;
        totalAll += t.amount;
      }
    });

    Object.entries(totals).forEach(([dateStr, amount]) => {
      if (amount > max) max = amount;
      const d = new Date(`${dateStr}T12:00:00`);
      const dayOfWeek = d.getDay();
      if (dayOfWeek === 0 || dayOfWeek === 6) {
        weekendSum += amount;
        weekendDays++;
      } else {
        weekdaySum += amount;
        weekdayDays++;
      }
    });

    const avgWeekend = weekendDays > 0 ? weekendSum / weekendDays : 0;
    const avgWeekday = weekdayDays > 0 ? weekdaySum / weekdayDays : 0;
    const ratio = avgWeekday > 0 ? avgWeekend / avgWeekday : 0;

    return {
      dailyTotals: totals,
      dailyIncomes: incomes,
      maxExpense: max,
      weekendRatio: ratio,
      activeDaysCount: Object.keys(totals).length,
      totalMonthExpenses: totalAll,
    };
  }, [transactions, allTransactions, year, month, creditCards]);

  // 2. Construir matriz de dias do mês (com offset inicial)
  const calendarDays = useMemo(() => {
    const firstDay = new Date(year, month, 1).getDay(); // 0 = Domingo
    const totalDays = new Date(year, month + 1, 0).getDate();

    const days: Array<{
      dayNumber: number | null;
      dateStr: string | null;
      amount: number;
      incomeAmount: number;
      isToday: boolean;
      isPast: boolean;
      level: 0 | 1 | 2 | 3 | 4;
    }> = [];

    // Células vazias antes do dia 1
    for (let i = 0; i < firstDay; i++) {
      days.push({ dayNumber: null, dateStr: null, amount: 0, incomeAmount: 0, isToday: false, isPast: false, level: 0 });
    }

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    for (let d = 1; d <= totalDays; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const amount = dailyTotals[dateStr] || 0;
      const incomeAmount = dailyIncomes[dateStr] || 0;
      let level: 0 | 1 | 2 | 3 | 4 = 0;

      if (amount > 0 && maxExpense > 0) {
        const ratio = amount / maxExpense;
        if (ratio < 0.15) level = 1;
        else if (ratio < 0.45) level = 2;
        else if (ratio < 0.75) level = 3;
        else level = 4;
      }

      days.push({
        dayNumber: d,
        dateStr,
        amount,
        incomeAmount,
        isToday: dateStr === todayStr,
        isPast: dateStr < todayStr,
        level,
      });
    }

    return days;
  }, [year, month, dailyTotals, dailyIncomes, maxExpense]);

  // Cores idênticas ao design do app (sólidas para hoje/futuro; translúcidas com borda para dias passados)
  const getLevelStyle = (level: number, isSelected: boolean, isPast: boolean) => {
    if (isPast && level > 0) {
      switch (level) {
        case 1:
          return 'bg-[#7c3f1b]/25 border border-[#9a552c]/55 hover:bg-[#7c3f1b]/45';
        case 2:
          return 'bg-[#d95d13]/25 border border-[#e6732d]/55 hover:bg-[#d95d13]/45';
        case 3:
          return 'bg-[#ea580c]/25 border border-[#f97316]/60 hover:bg-[#ea580c]/45';
        case 4:
          return 'bg-[#e11d74]/25 border border-[#f43f8e]/60 hover:bg-[#e11d74]/45';
      }
    }
    switch (level) {
      case 1:
        return 'bg-[#7c3f1b] border-transparent hover:brightness-110';
      case 2:
        return 'bg-[#d95d13] border-transparent hover:brightness-110';
      case 3:
        return 'bg-[#ea580c] shadow-md shadow-orange-950/40 border-transparent hover:brightness-110';
      case 4:
        return 'bg-[#e11d74] shadow-md shadow-pink-950/50 border-transparent hover:brightness-110';
      default:
        return isSelected
          ? 'bg-slate-800'
          : 'bg-slate-900/40 text-slate-600 hover:text-slate-400 border-transparent';
    }
  };

  const formatShortAmount = (val: number) => {
    if (val === 0) return '';
    if (val >= 1000) {
      return `${(val / 1000).toFixed(1).replace('.0', '')}k`;
    }
    return Math.round(val).toString();
  };

  return (
    <div className={`bg-[#181b24] border border-slate-800/90 rounded-3xl shadow-2xl text-slate-100 ${compact ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5'}`}>
      {/* Cabeçalho do Card */}
      <div className={`flex items-center justify-between ${compact ? 'mb-2.5' : 'mb-4'}`}>
        <div className="flex items-center gap-2">
          <div className={`${compact ? 'w-7 h-7 rounded-lg' : 'w-8 h-8 rounded-xl'} bg-orange-500/15 border border-orange-500/30 flex items-center justify-center text-orange-400 shadow-inner`}>
            <Flame className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} fill-orange-400/30 stroke-[2.5]`} />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-white tracking-tight flex items-center gap-1.5">
              Mapa de calor
            </h4>
            <span className="text-[10px] sm:text-[11px] text-orange-400/90 font-medium block">
              gasto por dia
            </span>
          </div>
        </div>

        {totalMonthExpenses > 0 && (
          <div className="text-right">
            <span className="text-[9px] sm:text-[10px] text-slate-500 block uppercase font-medium">Total do mês</span>
            <span className="text-xs font-bold text-white">
              {formatCurrency(totalMonthExpenses)}
            </span>
          </div>
        )}
      </div>

      {/* Grade dos Dias da Semana */}
      <div className={`grid grid-cols-7 ${compact ? 'gap-1 text-center mb-1' : 'gap-1.5 sm:gap-2 text-center mb-2'}`}>
        {WEEKDAYS.map((w, idx) => (
          <div key={idx} className={`${compact ? 'text-[10px]' : 'text-[11px]'} font-bold text-slate-500 py-0.5`}>
            {w}
          </div>
        ))}
      </div>

      {/* Grade de Células do Calendário */}
      <div className={`grid grid-cols-7 ${compact ? 'gap-1' : 'gap-1.5 sm:gap-2'}`}>
        {calendarDays.map((cell, idx) => {
          if (!cell.dayNumber) {
            return <div key={`empty-${idx}`} className="aspect-square" />;
          }

          const isSelected = selectedDate === cell.dateStr;
          const levelClass = getLevelStyle(cell.level, isSelected, cell.isPast);

          return (
            <button
              key={cell.dateStr}
              type="button"
              onClick={() => cell.dateStr && onSelectDate?.(cell.dateStr)}
              className={`group relative aspect-square rounded-xl sm:rounded-2xl flex flex-col justify-between ${compact ? 'p-1' : 'p-1 sm:p-1.5'} transition-all duration-150 cursor-pointer ${levelClass} ${
                isSelected
                  ? 'ring-2 ring-white ring-offset-2 ring-offset-[#181b24] scale-105 z-10'
                  : cell.isToday
                  ? 'ring-1.5 ring-slate-400'
                  : ''
              }`}
            >
              {/* Linha Superior: Número do dia à esquerda e Crédito (verde) à direita */}
              <div className="w-full flex items-center justify-between leading-none">
                <span
                  className={`inline-flex items-center justify-center rounded-full border transition-all ${
                    compact
                      ? 'w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6 text-[9px] sm:text-[10px] md:text-[12px]'
                      : 'w-4.5 h-4.5 sm:w-5.5 sm:h-5.5 md:w-6.5 md:h-6.5 text-[10px] sm:text-[11px] md:text-[13px]'
                  } font-bold ${
                    cell.level > 0
                      ? 'border-white/30 bg-black/20 text-white/95 shadow-sm'
                      : 'border-slate-700/60 bg-slate-900/40 text-slate-500'
                  }`}
                >
                  {cell.dayNumber}
                </span>

                {cell.incomeAmount > 0 && (
                  <span
                    className={`${compact ? 'text-[8px] sm:text-[9px] md:text-[12.5px]' : 'text-[8.5px] sm:text-[9.5px] md:text-[13.5px]'} font-normal text-emerald-400 text-right tracking-tight drop-shadow-sm`}
                    title={`Crédito: ${formatCurrency(cell.incomeAmount)}`}
                  >
                    +{formatShortAmount(cell.incomeAmount)}
                  </span>
                )}
              </div>

              {/* Linha Inferior: Valor de despesas (sempre branco) */}
              {cell.amount > 0 ? (
                <span className={`${compact ? 'text-[8.5px] sm:text-[9.5px] md:text-[13.5px]' : 'text-[9px] sm:text-[10px] md:text-[14px]'} font-normal text-white text-right tracking-tight leading-none truncate drop-shadow-sm`}>
                  {formatShortAmount(cell.amount)}
                </span>
              ) : (
                <span className="h-1.5 md:h-2.5" />
              )}
            </button>
          );
        })}
      </div>

      {/* Rodapé com Legenda e Insight Comportamental */}
      <div className={`${compact ? 'mt-2.5 pt-2' : 'mt-4 pt-3.5'} border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-xs`}>
        {/* Legenda de Intensidade */}
        <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] text-slate-400">
          <span>menos</span>
          <span className="w-2 h-2 rounded-full bg-[#7c3f1b]" />
          <span className="w-2 h-2 rounded-full bg-[#d95d13]" />
          <span className="w-2 h-2 rounded-full bg-[#ea580c]" />
          <span className="w-2 h-2 rounded-full bg-[#e11d74]" />
          <span>mais</span>
        </div>

        {/* Insight Inteligente */}
        {weekendRatio > 1.2 ? (
          <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-orange-950/40 border border-orange-500/30 text-orange-300 text-[10px] sm:text-[11px] font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-orange-400 animate-pulse" />
            <span>fins de semana: {weekendRatio.toFixed(1)}x mais caros</span>
          </div>
        ) : activeDaysCount > 0 ? (
          <div className="text-[10px] sm:text-[11px] text-slate-400">
            <span className="font-semibold text-slate-300">{activeDaysCount}</span> dias com gastos no mês
          </div>
        ) : null}
      </div>
    </div>
  );
};
