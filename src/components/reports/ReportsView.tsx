'use client';

import React, { useState, useEffect } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { loadUserPreferencesFromSupabase, upsertUserPreferencesToSupabase } from '@/lib/supabase/syncService';
import { Transaction } from '@/types/finance';
import { TransactionFlowType } from '../transactions/modal/TransactionModal';
import { DesktopMonthlyBalanceView } from '../dashboard/DesktopMonthlyBalanceView';
import { MobileMonthlyBalanceView } from '../dashboard/MobileMonthlyBalanceView';
import { AnnualMatrixReportView } from './AnnualMatrixReportView';
import { MobileAnnualReportView } from './MobileAnnualReportView';
import {
  FileText,
  Download,
  FileSpreadsheet,
  Database,
  Calendar,
  Layers,
  ArrowDownLeft,
  ArrowUpRight,
  Printer,
  Scale,
  BarChart3,
  Table,
} from 'lucide-react';

interface ReportsViewProps {
  onEditTransaction?: (tx: Transaction) => void;
  onOpenNewTransaction?: (flowType?: TransactionFlowType) => void;
  onBack?: () => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  onEditTransaction,
  onOpenNewTransaction,
  onBack,
}) => {
  const { summary, filteredTransactions, selectedMonth, selectedYear, categories, accounts, exportDatabaseBackup, userId } = useFinance();
  
  // Inicialização inteligente com fallback para sessionStorage para evitar qualquer piscada
  const [activeTab, setActiveTabState] = useState<'balance' | 'matrix' | 'statement'>(() => {
    if (typeof window !== 'undefined') {
      const cached = sessionStorage.getItem('poupix_active_report_subtab') as 'balance' | 'matrix' | 'statement' | null;
      if (cached && ['balance', 'matrix', 'statement'].includes(cached)) {
        return cached;
      }
    }
    return 'matrix';
  });

  // Atualizar e persistir no Supabase e no cache de sessão
  const handleSelectTab = (tab: 'balance' | 'matrix' | 'statement') => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('poupix_active_report_subtab', tab);
    }
    if (userId) {
      upsertUserPreferencesToSupabase(userId, {
        last_active_report_subtab: tab,
      }).catch(err => console.error('Falha ao persistir sub-aba no Supabase:', err));
    }
  };

  // Carregar preferência salva no Supabase na montagem
  useEffect(() => {
    if (!userId) return;
    loadUserPreferencesFromSupabase(userId).then(prefs => {
      if (prefs?.last_active_report_subtab) {
        const saved = prefs.last_active_report_subtab as 'balance' | 'matrix' | 'statement';
        if (['balance', 'matrix', 'statement'].includes(saved)) {
          setActiveTabState(saved);
          if (typeof window !== 'undefined') {
            sessionStorage.setItem('poupix_active_report_subtab', saved);
          }
        }
      }
    }).catch(err => console.error(err));
  }, [userId]);

  const [reportType, setReportType] = useState<'monthly' | 'categories' | 'accounts'>('monthly');

  const monthNames = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

  // Gerar CSV das transações do mês
  const handleExportCSV = () => {
    const headers = ['Data', 'Descricao', 'Tipo', 'Categoria', 'Valor (R$)', 'Status', 'Tags'];
    const rows = filteredTransactions.map(t => {
      const cat = categories.find(c => c.id === t.categoryId);
      return [
        t.date,
        `"${t.description.replace(/"/g, '""')}"`,
        t.type === 'income' ? 'Receita' : t.type === 'expense' ? 'Despesa' : 'Transferencia',
        `"${cat?.name || 'Geral'}"`,
        t.amount.toFixed(2).replace('.', ','),
        t.paid ? 'Efetivado' : 'Pendente',
        `"${(t.tags || []).join(', ')}"`,
      ];
    });

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map(r => r.join(';'))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Poupix_Relatorio_${monthNames[selectedMonth]}_${selectedYear}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Exportar backup completo JSON
  const handleExportJSON = () => {
    const jsonString = exportDatabaseBackup();
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Poupix_Backup_Geral_${new Date().toISOString().split('T')[0]}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Impressão / Salvar em PDF via janela nativa
  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* 1. Barra de Abas Superiores do Módulo de Relatórios */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-900/60 border border-slate-800/80 rounded-3xl p-3 shadow-lg">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-2xl bg-teal-500/10 border border-teal-500/20 text-teal-400">
            <BarChart3 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white tracking-tight">Central de Relatórios</h2>
            <p className="text-[11px] text-slate-400">Análise de balanço mensal, fluxo e exportações</p>
          </div>
        </div>

        {/* Ações + Alternador de Abas Superiores */}
        <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
          {activeTab === 'matrix' && (
            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('poupix:export-annual-matrix-csv'))}
              className="hidden md:flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-semibold shadow transition-colors cursor-pointer"
              title="Exportar planilha completa em CSV"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Exportar CSV</span>
            </button>
          )}

          {/* Mobile: lista de seleção compacta para economizar espaço vertical */}
          <select
            value={activeTab}
            onChange={(e) => handleSelectTab(e.target.value as 'balance' | 'matrix' | 'statement')}
            aria-label="Selecionar tipo de relatório"
            className="sm:hidden w-full bg-slate-950/90 border border-emerald-500/40 rounded-xl px-3 py-2 text-xs font-semibold text-emerald-300 outline-none focus:border-emerald-400 cursor-pointer"
          >
            <option value="matrix">Matriz Horizontal Anual</option>
            <option value="balance">Balanço Mensal</option>
            <option value="statement">Demonstrativo &amp; Exportação</option>
          </select>

          {/* Desktop: abas horizontais */}
          <div className="hidden sm:flex flex-wrap items-center bg-slate-950/80 border border-slate-800 p-1 rounded-2xl text-xs gap-1">
          <button
            type="button"
            onClick={() => handleSelectTab('matrix')}
            className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl font-semibold transition-all cursor-pointer ${
              activeTab === 'matrix'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-md shadow-emerald-500/20 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Table className="w-4 h-4" />
            <span className="hidden sm:inline">Matriz Horizontal Anual</span>
            <span className="inline sm:hidden">Matriz Anual</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectTab('balance')}
            className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl font-semibold transition-all cursor-pointer ${
              activeTab === 'balance'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-md shadow-emerald-500/20 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Scale className="w-4 h-4" />
            <span>Balanço Mensal</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectTab('statement')}
            className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 rounded-xl font-semibold transition-all cursor-pointer ${
              activeTab === 'statement'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-md shadow-emerald-500/20 font-bold'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span className="hidden sm:inline">Demonstrativo & Exportação</span>
            <span className="inline sm:hidden">Exportação</span>
          </button>
          </div>
        </div>
      </div>

      {/* Conteúdo da Aba 0: Matriz Anual (Desktop Horizontal + Mobile Vertical) */}
      {activeTab === 'matrix' && (
        <div>
          <div className="hidden md:block" style={{ zoom: 0.7 }}>
            <AnnualMatrixReportView onBack={onBack} onEditTransaction={onEditTransaction} />
          </div>
          <div className="block md:hidden">
            <MobileAnnualReportView onBack={onBack} onEditTransaction={onEditTransaction} />
          </div>
        </div>
      )}

      {/* Conteúdo da Aba 1: Balanço Mensal */}
      {activeTab === 'balance' && (
        <div>
          <div className="block md:hidden">
            <MobileMonthlyBalanceView
              onBack={onBack || (() => {})}
              onEditTransaction={onEditTransaction}
            />
          </div>
          <div className="hidden md:block">
            <DesktopMonthlyBalanceView
              onBack={onBack || (() => {})}
              onEditTransaction={onEditTransaction}
              onOpenNewTransaction={onOpenNewTransaction}
            />
          </div>
        </div>
      )}

      {/* Conteúdo da Aba 2: Demonstrativo & Exportação (Tela Original Preservada) */}
      {activeTab === 'statement' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Top Banner de Relatórios */}
          <div className="bg-gradient-to-r from-teal-950/40 via-emerald-950/30 to-slate-900 border border-teal-500/20 rounded-3xl p-6 shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-teal-400 font-semibold text-xs uppercase tracking-wider">
                <FileText className="w-4 h-4" />
                <span>Central de Exportação & Auditoria</span>
              </div>
              <h2 className="text-2xl font-black text-white">Relatórios Financeiros Consolidados</h2>
              <p className="text-xs text-slate-400 max-w-xl">
                Exporte demonstrativos analíticos completos em formato Excel/CSV, gere PDFs para impressão ou faça backup total dos seus dados.
              </p>
            </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-2 px-4 py-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-2xl text-xs font-semibold shadow-lg transition-all cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
            <span>Exportar CSV</span>
          </button>
          <button
            onClick={handleExportJSON}
            className="flex items-center gap-2 px-4 py-3 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 rounded-2xl text-xs font-semibold shadow-lg transition-all cursor-pointer"
          >
            <Database className="w-4 h-4 text-blue-400" />
            <span>Backup JSON</span>
          </button>
          <button
            onClick={handlePrint}
            className="flex items-center gap-2 px-5 py-3 bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 font-bold rounded-2xl text-xs shadow-lg shadow-emerald-500/20 transition-all cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir / PDF</span>
          </button>
        </div>
      </div>

      {/* Demonstrativo Resumido do Mês (DRE Pessoal) */}
      <div className="bg-slate-900/40 border border-slate-800/80 rounded-3xl p-6 shadow-xl space-y-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <h3 className="text-base font-bold text-white">
              Demonstrativo de Resultados — {monthNames[selectedMonth]} de {selectedYear}
            </h3>
            <p className="text-xs text-slate-400">Resumo analítico de fluxo de caixa</p>
          </div>
          <span className="text-xs text-slate-400 bg-slate-800 px-3 py-1 rounded-full">
            {filteredTransactions.length} lançamentos contabilizados
          </span>
        </div>

        {/* Grade de Indicadores do Mês */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
          <div className="bg-slate-950/60 border border-slate-800 p-4 rounded-2xl space-y-1">
            <span className="text-slate-400 block font-medium">Receitas Efetivadas</span>
            <span className="text-base font-black text-emerald-400">
              R$ {summary.monthlyIncome.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="bg-slate-950/60 border border-slate-800 p-4 rounded-2xl space-y-1">
            <span className="text-slate-400 block font-medium">Despesas & Contas</span>
            <span className="text-base font-black text-rose-400">
              R$ {summary.monthlyExpense.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="bg-slate-950/60 border border-slate-800 p-4 rounded-2xl space-y-1">
            <span className="text-slate-400 block font-medium">Faturas de Cartões</span>
            <span className="text-base font-black text-amber-400">
              R$ {summary.creditCardTotalInvoice.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="bg-slate-950/60 border border-slate-800 p-4 rounded-2xl space-y-1">
            <span className="text-slate-400 block font-medium">Economia Líquida</span>
            <span className={`text-base font-black ${summary.monthlySavings >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
              R$ {summary.monthlySavings.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>

        {/* Tabela de Extrato do Relatório */}
        <div className="overflow-x-auto pt-2">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/80 border-b border-slate-800 text-slate-400">
              <tr>
                <th className="p-3">Data</th>
                <th className="p-3">Descrição</th>
                <th className="p-3">Categoria</th>
                <th className="p-3">Conta / Cartão</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Valor Líquido</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {filteredTransactions.map(tx => {
                const cat = categories.find(c => c.id === tx.categoryId);
                const acc = accounts.find(a => a.id === tx.accountId);

                return (
                  <tr key={tx.id} className="hover:bg-slate-800/30">
                    <td className="p-3 text-slate-400">{tx.date.split('-').reverse().join('/')}</td>
                    <td className="p-3 font-semibold text-white">{tx.description}</td>
                    <td className="p-3 text-slate-300">{cat?.name || 'Geral'}</td>
                    <td className="p-3 text-slate-400">{acc?.name || 'Cartão'}</td>
                    <td className="p-3">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                        tx.paid ? 'bg-emerald-500/10 text-emerald-400' : 'bg-amber-500/10 text-amber-400'
                      }`}>
                        {tx.paid ? 'Efetivado' : 'Pendente'}
                      </span>
                    </td>
                    <td className={`p-3 text-right font-bold ${
                      tx.type === 'income' ? 'text-emerald-400' : 'text-rose-400'
                    }`}>
                      {tx.type === 'income' ? '+' : '-'} R$ {tx.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )}
</div>
  );
};
