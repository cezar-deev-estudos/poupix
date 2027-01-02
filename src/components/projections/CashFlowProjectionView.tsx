'use client';

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { calculateCashFlowProjections } from '@/lib/cashflow';
import {
  CashflowBaseline,
  fetchCashflowBaselines,
  saveCashflowBaseline,
  deleteCashflowBaseline,
} from '@/lib/supabase/cashflowBaselineService';
import {
  TrendingUp,
  Wallet,
  Calendar,
  Layers,
  Sparkles,
  Camera,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Lock,
  Loader2,
  X,
} from 'lucide-react';
import {
  ComposedChart,
  Area,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';

type ProjectionMode = '6m' | '12m' | 'year';

export const CashFlowProjectionView: React.FC = () => {
  const { summary, transactions, creditCards, categories, userId, isReadOnly } = useFinance();
  const [mode, setMode] = useState<ProjectionMode>('year');
  const [selectedYear, setSelectedYear] = useState<number>(() => new Date().getFullYear());

  // Baselines congeladas no Supabase
  const [baselines, setBaselines] = useState<CashflowBaseline[]>([]);
  const [selectedBaselineId, setSelectedBaselineId] = useState<string>('');
  const [isFreezeModalOpen, setIsFreezeModalOpen] = useState(false);
  const [freezeTitle, setFreezeTitle] = useState('');
  const [isSavingFreeze, setIsSavingFreeze] = useState(false);
  const [freezeError, setFreezeError] = useState<string | null>(null);

  const loadBaselines = useCallback(async () => {
    if (!userId) return;
    const list = await fetchCashflowBaselines(userId);
    setBaselines(list);
    setSelectedBaselineId(prev => {
      if (prev && list.some(b => b.id === prev)) return prev;
      const forYear = list.find(b => b.year === selectedYear);
      return forYear?.id || list[0]?.id || '';
    });
  }, [userId, selectedYear]);

  useEffect(() => {
    loadBaselines();
  }, [loadBaselines]);

  // Projeção atual (tempo real)
  const projections = useMemo(() => {
    if (mode === 'year') {
      return calculateCashFlowProjections(summary.totalBalance, transactions, 12, selectedYear, creditCards, categories);
    }
    return calculateCashFlowProjections(summary.totalBalance, transactions, mode === '6m' ? 6 : 12, undefined, creditCards, categories);
  }, [summary.totalBalance, transactions, creditCards, categories, mode, selectedYear]);

  const activeBaseline = useMemo(
    () => baselines.find(b => b.id === selectedBaselineId) || null,
    [baselines, selectedBaselineId]
  );

  // Mapa rápido periodKey -> accumulatedBalance da linha congelada
  const baselinePointMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeBaseline) return map;
    activeBaseline.points.forEach(pt => {
      map.set(pt.periodKey, pt.accumulatedBalance);
    });
    return map;
  }, [activeBaseline]);

  // Dados combinados para os gráficos (Curva Atual + Curva Congelada)
  const chartData = useMemo(() => {
    return projections.map(p => {
      const periodKey = `${p.year}-${String(p.month + 1).padStart(2, '0')}`;
      const frozenVal = baselinePointMap.has(periodKey) ? baselinePointMap.get(periodKey) : undefined;
      return {
        name: p.label,
        periodKey,
        Receitas: p.projectedIncome,
        Despesas: p.projectedExpense + p.projectedCardInvoice,
        SaldoAtual: p.accumulatedBalance,
        SaldoCongelado: frozenVal,
      };
    });
  }, [projections, baselinePointMap]);

  const endProjectedBalance = projections[projections.length - 1]?.accumulatedBalance || 0;
  const balanceGrowth = endProjectedBalance - summary.totalBalance;
  const avgMonthlySavings = projections.length > 0 ? balanceGrowth / projections.length : 0;

  const handleConfirmFreeze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId || isReadOnly) return;
    setIsSavingFreeze(true);
    setFreezeError(null);
    try {
      const yearRef = mode === 'year' ? selectedYear : projections[0]?.year || new Date().getFullYear();
      const points = projections.map(p => ({
        periodKey: `${p.year}-${String(p.month + 1).padStart(2, '0')}`,
        label: p.label,
        accumulatedBalance: Number(p.accumulatedBalance.toFixed(2)),
        netFlow: Number(p.netFlow.toFixed(2)),
      }));
      const res = await saveCashflowBaseline(
        userId,
        yearRef,
        freezeTitle.trim() || `Projeção ${yearRef}`,
        points
      );
      if (!res.ok) {
        setFreezeError(res.error || 'Erro ao congelar projeção.');
        return;
      }
      setIsFreezeModalOpen(false);
      setFreezeTitle('');
      await loadBaselines();
      if (res.baseline?.id) setSelectedBaselineId(res.baseline.id);
    } finally {
      setIsSavingFreeze(false);
    }
  };

  const handleDeleteBaseline = async (id: string) => {
    if (isReadOnly) return;
    const ok = await deleteCashflowBaseline(id);
    if (ok) {
      setBaselines(prev => prev.filter(b => b.id !== id));
      if (selectedBaselineId === id) setSelectedBaselineId('');
    }
  };

  const formatBRL = (val: number) =>
    `R$ ${val.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="space-y-4 md:space-y-6 pb-8">
      {/* 1. Barra de Controles (Minimalista no Mobile, Completa no Desktop) */}
      <div className="bg-gradient-to-r from-blue-950/40 via-indigo-950/30 to-slate-900 border border-blue-500/20 rounded-2xl md:rounded-3xl p-3.5 md:p-5 shadow-xl space-y-3">
        <div className="hidden md:flex items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-1.5 text-blue-400 font-semibold text-[11px] uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Projeção Financeira Inteligente</span>
            </div>
            <h2 className="text-xl font-black text-white">Previsão de Fluxo de Caixa</h2>
          </div>
        </div>

        {/* Linha de Controles: Período + Ano + Congelar + Comparar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Seletor de Modo: 6M / 12M / Por Ano */}
          <div className="flex items-center gap-1 bg-slate-950/80 border border-slate-800 p-1 rounded-xl text-xs">
            <button
              type="button"
              onClick={() => setMode('6m')}
              className={`px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                mode === '6m' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              6M
            </button>
            <button
              type="button"
              onClick={() => setMode('12m')}
              className={`px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                mode === '12m' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              12M
            </button>
            <button
              type="button"
              onClick={() => setMode('year')}
              className={`px-2.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
                mode === 'year' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Por Ano
            </button>
          </div>

          {/* Seletor de Ano (quando modo Por Ano ativo) */}
          {mode === 'year' && (
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl px-1.5 py-1">
              <button
                type="button"
                onClick={() => setSelectedYear(y => y - 1)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-bold text-white tabular-nums">{selectedYear}</span>
              <button
                type="button"
                onClick={() => setSelectedYear(y => y + 1)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Ações de Congelamento */}
          <div className="flex items-center gap-1.5 ml-auto">
            {baselines.length > 0 && (
              <div className="flex items-center gap-1 bg-slate-950 border border-amber-500/30 rounded-xl px-2 py-1">
                <Lock className="w-3 h-3 text-amber-400 shrink-0" />
                <select
                  value={selectedBaselineId}
                  onChange={e => setSelectedBaselineId(e.target.value)}
                  className="bg-transparent text-amber-300 text-[11px] font-semibold focus:outline-none cursor-pointer max-w-[130px] sm:max-w-[180px]"
                  title="Selecionar projeção congelada para comparar"
                >
                  <option value="" className="bg-slate-900 text-slate-300">Sem comparação</option>
                  {baselines.map(b => (
                    <option key={b.id} value={b.id} className="bg-slate-900 text-white">
                      {b.title} ({b.year})
                    </option>
                  ))}
                </select>
                {activeBaseline && !isReadOnly && (
                  <button
                    type="button"
                    onClick={() => handleDeleteBaseline(activeBaseline.id)}
                    className="p-0.5 text-slate-500 hover:text-rose-400 cursor-pointer"
                    title="Excluir esta projeção congelada"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {!isReadOnly && (
              <button
                type="button"
                onClick={() => {
                  const refY = mode === 'year' ? selectedYear : new Date().getFullYear();
                  setFreezeTitle(`Início ${refY}`);
                  setFreezeError(null);
                  setIsFreezeModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border border-teal-500/40 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-teal-400" />
                <span>Congelar</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Mini-KPIs Compactos (3 colunas lado a lado até no Mobile para o Gráfico subir!) */}
      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="bg-slate-900/50 border border-slate-800/80 rounded-2xl p-2.5 md:p-4">
          <div className="flex items-center justify-between text-slate-400 mb-0.5">
            <span className="text-[10px] md:text-xs truncate">Saldo Atual</span>
            <Wallet className="w-3.5 h-3.5 text-emerald-400 hidden sm:block" />
          </div>
          <div className="text-xs sm:text-base md:text-xl font-bold text-white tabular-nums truncate">
            {formatBRL(summary.totalBalance)}
          </div>
        </div>

        <div className="bg-slate-900/50 border border-slate-800/80 rounded-2xl p-2.5 md:p-4">
          <div className="flex items-center justify-between text-slate-400 mb-0.5">
            <span className="text-[10px] md:text-xs truncate">
              Previsto ({mode === 'year' ? selectedYear : mode.toUpperCase()})
            </span>
            <TrendingUp className="w-3.5 h-3.5 text-blue-400 hidden sm:block" />
          </div>
          <div className="text-xs sm:text-base md:text-xl font-bold text-blue-400 tabular-nums truncate">
            {formatBRL(endProjectedBalance)}
          </div>
          <span className="text-[9.5px] md:text-[11px] text-emerald-400/90 tabular-nums block truncate">
            {balanceGrowth >= 0 ? '+' : ''}
            {formatBRL(balanceGrowth)}
          </span>
        </div>

        <div className="bg-slate-900/50 border border-slate-800/80 rounded-2xl p-2.5 md:p-4">
          <div className="flex items-center justify-between text-slate-400 mb-0.5">
            <span className="text-[10px] md:text-xs truncate">Média/mês</span>
            <Layers className="w-3.5 h-3.5 text-indigo-400 hidden sm:block" />
          </div>
          <div className="text-xs sm:text-base md:text-xl font-bold text-white tabular-nums truncate">
            {formatBRL(avgMonthlySavings)}
          </div>
        </div>
      </div>

      {/* 3. Gráfico Principal (Curva Atual Azul vs Linha Congelada Âmbar) */}
      <div className="bg-slate-900/50 border border-slate-800/80 rounded-2xl md:rounded-3xl p-4 md:p-6 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm md:text-base font-bold text-white">Curva de Acúmulo de Saldo Previsto</h3>
            <p className="text-[11px] text-slate-400">
              {activeBaseline
                ? `Comparando Projeção Atual (Azul) vs "${activeBaseline.title}" (Âmbar)`
                : 'Evolução do saldo projetado mês a mês'}
            </p>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-blue-400 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
              Atual
            </span>
            {activeBaseline && (
              <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                <span className="w-2.5 h-0.5 bg-amber-400 inline-block" />
                Congelado
              </span>
            )}
          </div>
        </div>

        <div className="h-[240px] md:h-[300px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="colorSaldoAtual" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis dataKey="name" stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
              <YAxis
                stroke="#64748b"
                fontSize={10}
                tickLine={false}
                axisLine={false}
                tickFormatter={v => `R$ ${(v / 1000).toFixed(0)}k`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '14px',
                  fontSize: '12px',
                  color: '#fff',
                }}
                formatter={(value: any, name: any) => [
                  formatBRL(Number(value) || 0),
                  name === 'SaldoAtual' ? 'Projeção Atual' : 'Projeção Congelada',
                ]}
              />
              <Area
                type="monotone"
                dataKey="SaldoAtual"
                stroke="#3B82F6"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#colorSaldoAtual)"
              />
              {activeBaseline && (
                <Line
                  type="monotone"
                  dataKey="SaldoCongelado"
                  stroke="#F59E0B"
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={{ r: 3, fill: '#F59E0B' }}
                  connectNulls
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 4. Gráfico de Barras: Entradas vs Saídas */}
      <div className="bg-slate-900/50 border border-slate-800/80 rounded-2xl md:rounded-3xl p-4 md:p-6 shadow-xl space-y-3">
        <div>
          <h3 className="text-sm md:text-base font-bold text-white">Entradas vs. Saídas Projetadas</h3>
          <p className="text-[11px] text-slate-400">Receitas, despesas e faturas futuras mês a mês</p>
        </div>

        <div className="h-[220px] md:h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
              <XAxis dataKey="name" stroke="#64748b" fontSize={10} tickLine={false} axisLine={false} />
              <YAxis
                stroke="#64748b"
                fontSize={10}
                tickLine={false}
                axisLine={false}
                tickFormatter={v => `R$ ${(v / 1000).toFixed(0)}k`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '14px',
                  fontSize: '12px',
                  color: '#fff',
                }}
                formatter={(value: any) => formatBRL(Number(value) || 0)}
              />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar dataKey="Receitas" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={24} />
              <Bar dataKey="Despesas" fill="#F43F5E" radius={[6, 6, 0, 0]} maxBarSize={24} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* 5. Detalhamento Mensal (Cards minimalistas no Mobile / Tabela no Desktop) */}
      <div className="bg-slate-900/50 border border-slate-800/80 rounded-2xl md:rounded-3xl p-4 md:p-6 shadow-xl space-y-3">
        <h3 className="text-sm md:text-base font-bold text-white">Detalhamento Mensal da Projeção</h3>

        {/* Mobile: Lista de Cards Compactos */}
        <div className="md:hidden space-y-2">
          {projections.map((p, idx) => {
            const pKey = `${p.year}-${String(p.month + 1).padStart(2, '0')}`;
            const frozenVal = baselinePointMap.get(pKey);
            return (
              <div
                key={idx}
                className="p-3 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    {p.label}
                  </span>
                  <span className="font-bold text-blue-400 tabular-nums">
                    {formatBRL(p.accumulatedBalance)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <span className="text-emerald-400">+{formatBRL(p.projectedIncome)}</span>
                  <span className="text-rose-400">-{formatBRL(p.projectedExpense + p.projectedCardInvoice)}</span>
                  <span className={p.netFlow >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                    {p.netFlow >= 0 ? '+' : ''}
                    {formatBRL(p.netFlow)}
                  </span>
                </div>
                {frozenVal !== undefined && (
                  <div className="flex items-center justify-between text-[10px] pt-1 border-t border-slate-800/70 tabular-nums">
                    <span className="text-amber-400/90">Congelado: {formatBRL(frozenVal)}</span>
                    <span
                      className={
                        p.accumulatedBalance - frozenVal >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      Dif: {p.accumulatedBalance - frozenVal >= 0 ? '+' : ''}
                      {formatBRL(p.accumulatedBalance - frozenVal)}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Desktop: Tabela Completa */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 font-semibold">Mês/Ano</th>
                <th className="py-2.5 font-semibold text-right">Receitas</th>
                <th className="py-2.5 font-semibold text-right">Despesas</th>
                <th className="py-2.5 font-semibold text-right">Faturas</th>
                <th className="py-2.5 font-semibold text-right">Fluxo Líquido</th>
                <th className="py-2.5 font-semibold text-right">Saldo Projetado</th>
                {activeBaseline && (
                  <th className="py-2.5 font-semibold text-right text-amber-400">Congelado</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50 tabular-nums">
              {projections.map((p, idx) => {
                const pKey = `${p.year}-${String(p.month + 1).padStart(2, '0')}`;
                const frozenVal = baselinePointMap.get(pKey);
                return (
                  <tr key={idx} className="hover:bg-slate-800/30 transition-colors">
                    <td className="py-2.5 font-semibold text-white flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-500" />
                      {p.label}
                    </td>
                    <td className="py-2.5 text-right text-emerald-400">+{formatBRL(p.projectedIncome)}</td>
                    <td className="py-2.5 text-right text-slate-300">-{formatBRL(p.projectedExpense)}</td>
                    <td className="py-2.5 text-right text-amber-400">-{formatBRL(p.projectedCardInvoice)}</td>
                    <td
                      className={`py-2.5 text-right font-semibold ${
                        p.netFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {p.netFlow >= 0 ? '+' : ''}
                      {formatBRL(p.netFlow)}
                    </td>
                    <td className="py-2.5 text-right font-bold text-blue-400">
                      {formatBRL(p.accumulatedBalance)}
                    </td>
                    {activeBaseline && (
                      <td className="py-2.5 text-right font-semibold text-amber-300">
                        {frozenVal !== undefined ? formatBRL(frozenVal) : '-'}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de Congelar Projeção */}
      {isFreezeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setIsFreezeModalOpen(false)}
        >
          <div
            className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-sm p-5 space-y-4 shadow-2xl"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Camera className="w-4 h-4 text-teal-400" />
                Congelar Projeção
              </h3>
              <button
                type="button"
                onClick={() => setIsFreezeModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Salva a curva atual como referência no Supabase para comparar com a evolução real ao longo do ano.
            </p>
            <form onSubmit={handleConfirmFreeze} className="space-y-3">
              <div>
                <label className="text-xs text-slate-400 font-medium block mb-1">Nome da Projeção Congelada</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ex: Início 2027"
                  value={freezeTitle}
                  onChange={e => setFreezeTitle(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm text-white focus:border-teal-500 focus:outline-none"
                />
              </div>
              {freezeError && (
                <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-500/30 rounded-xl p-2.5">
                  {freezeError}
                </p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setIsFreezeModalOpen(false)}
                  className="px-4 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingFreeze}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-60"
                >
                  {isSavingFreeze && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Salvar Congelamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
