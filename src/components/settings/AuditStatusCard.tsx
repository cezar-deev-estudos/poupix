'use client';

import React, { useEffect, useState } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { runMonthlyFinancialAudit, AuditReport } from '@/lib/financialAuditor';
import { AuditLogEntry, fetchRecentAuditLogs, saveAuditLog } from '@/lib/supabase/auditLogService';
import { ShieldCheck, AlertTriangle, RefreshCw, Clock, CheckCircle2, Wand2 } from 'lucide-react';

export const AuditStatusCard: React.FC = () => {
  const {
    transactions,
    accounts,
    creditCards,
    categories,
    selectedMonth,
    selectedYear,
    userId,
    updateTransaction,
  } = useFinance();

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [liveReport, setLiveReport] = useState<AuditReport | null>(null);
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [fixedCountToast, setFixedCountToast] = useState<number | null>(null);

  const loadLogs = async () => {
    const data = await fetchRecentAuditLogs(6);
    setLogs(data);
  };

  useEffect(() => {
    loadLogs();
  }, []);

  const handleRunAudit = async () => {
    setIsRunning(true);
    try {
      const report = runMonthlyFinancialAudit({
        transactions,
        accounts,
        creditCards,
        categories,
        year: selectedYear,
        month: selectedMonth,
      });
      setLiveReport(report);
      if (userId) {
        await saveAuditLog(userId, report, 'manual');
        await loadLogs();
      }
    } finally {
      setIsRunning(false);
    }
  };

  const selectedLog = selectedLogId ? logs.find(l => l.id === selectedLogId) || null : null;
  const activeFindings = selectedLog
    ? selectedLog.findings
    : liveReport
    ? liveReport.findings
    : logs[0]?.findings || [];
  const activeStatus = selectedLog
    ? selectedLog.status
    : liveReport
    ? liveReport.status
    : logs[0]?.status || 'ok';
  const activePeriod = selectedLog
    ? selectedLog.periodKey
    : liveReport
    ? liveReport.periodKey
    : logs[0]?.periodKey || '';

  const fixableCategoryFindings = activeFindings.filter(
    f => f.type === 'missing_category_with_nano' && f.suggestedCategoryId && f.transactionIds?.[0]
  );

  const handleAutoFixCategories = async () => {
    if (fixableCategoryFindings.length === 0) return;
    setIsRunning(true);
    try {
      const updatedIds = new Map<string, string>();
      fixableCategoryFindings.forEach(f => {
        const txId = f.transactionIds?.[0];
        if (txId && f.suggestedCategoryId) {
          updateTransaction(txId, { categoryId: f.suggestedCategoryId }, 'single');
          updatedIds.set(txId, f.suggestedCategoryId);
        }
      });

      // Re-executa auditoria com as categorias já aplicadas localmente
      const patchedTxs = transactions.map(t =>
        updatedIds.has(t.id) ? { ...t, categoryId: updatedIds.get(t.id)! } : t
      );
      const report = runMonthlyFinancialAudit({
        transactions: patchedTxs,
        accounts,
        creditCards,
        categories,
        year: selectedYear,
        month: selectedMonth,
      });
      setLiveReport(report);
      setFixedCountToast(updatedIds.size);
      setTimeout(() => setFixedCountToast(null), 4000);

      if (userId) {
        await saveAuditLog(userId, report, 'manual');
        await loadLogs();
      }
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <div className="bg-slate-900/70 border border-slate-800/80 rounded-2xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
              activeFindings.length > 0
                ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
                : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
            }`}
          >
            {activeFindings.length > 0 ? (
              <AlertTriangle className="w-5 h-5" />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              Auditor Financeiro Automático
              {activePeriod && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">
                  {activePeriod}
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Detecta duplicidades, ajustes repetidos, itens sem conta/categoria e divergências em faturas.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {fixableCategoryFindings.length > 0 && (
            <button
              type="button"
              onClick={handleAutoFixCategories}
              disabled={isRunning}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
              title="Vincular automaticamente as categorias conhecidas nos itens em Geral"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Corrigir categorias ({fixableCategoryFindings.length})</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleRunAudit}
            disabled={isRunning}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRunning ? 'animate-spin' : ''}`} />
            <span>{isRunning ? 'Auditando...' : 'Auditar Agora'}</span>
          </button>
        </div>
      </div>

      {fixedCountToast !== null && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-950/35 border border-emerald-500/35 text-xs text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{fixedCountToast} categoria(s) corrigida(s) automaticamente e sincronizada(s)!</span>
        </div>
      )}

      {/* Resultado atual / último resultado */}
      {activeFindings.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-amber-300">
            {activeFindings.length} {activeFindings.length === 1 ? 'alerta encontrado' : 'alertas encontrados'}:
          </p>
          <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
            {activeFindings.map(item => (
              <div
                key={item.id}
                className={`p-3 rounded-xl border text-xs ${
                  item.severity === 'error'
                    ? 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                    : item.severity === 'warning'
                    ? 'bg-amber-950/30 border-amber-500/30 text-amber-200'
                    : 'bg-sky-950/30 border-sky-500/30 text-sky-200'
                }`}
              >
                <div className="font-semibold">{item.title}</div>
                <div className="text-[11px] opacity-85 mt-0.5">{item.description}</div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-emerald-950/25 border border-emerald-500/25 text-xs text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            {liveReport
              ? `Nenhuma inconsistência encontrada nas ${liveReport.totalTransactionsChecked} transações de ${liveReport.periodKey}.`
              : activeStatus === 'ok'
              ? 'Nenhuma inconsistência registrada na última auditoria.'
              : 'Clique em "Auditar Agora" para verificar o mês atual.'}
          </span>
        </div>
      )}

      {/* Histórico recente (clicável para inspecionar auditorias anteriores) */}
      {logs.length > 0 && (
        <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-400">
              Últimas auditorias registradas (clique para ver os itens)
            </span>
            {selectedLog && (
              <button
                type="button"
                onClick={() => setSelectedLogId(null)}
                className="text-[10px] text-sky-400 hover:text-sky-300 cursor-pointer"
              >
                Voltar para mais recente
              </button>
            )}
          </div>
          <div className="space-y-1">
            {logs.slice(0, 6).map(log => {
              const isSelected = selectedLogId === log.id || (!selectedLogId && !liveReport && logs[0]?.id === log.id);
              return (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => setSelectedLogId(log.id)}
                  className={`w-full flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-sky-950/40 border-sky-500/40 text-white'
                      : 'bg-slate-950/60 border-slate-800/60 text-slate-300 hover:border-slate-700 hover:bg-slate-900/70'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        log.status === 'warning' ? 'bg-amber-400' : 'bg-emerald-400'
                      }`}
                    />
                    <span>{log.periodKey}</span>
                    <span className="text-slate-500">•</span>
                    <span className="text-slate-400">
                      {log.source === 'github_actions' ? 'Automática (03h)' : 'Manual'}
                    </span>
                    <span className="text-slate-500">•</span>
                    <span>
                      {log.findingsCount === 0
                        ? 'Tudo certo'
                        : `${log.findingsCount} alerta(s)`}
                    </span>
                  </div>
                  <span className="text-slate-500 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {new Date(log.createdAt).toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
