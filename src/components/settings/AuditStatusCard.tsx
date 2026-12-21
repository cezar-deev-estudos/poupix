'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { runAnnualFinancialAudit, runMonthlyFinancialAudit, AuditFinding, AuditReport } from '@/lib/financialAuditor';
import {
  AuditLogEntry,
  DismissedAuditFinding,
  dismissAuditFinding,
  fetchDismissedAuditFindings,
  fetchRecentAuditLogs,
  restoreDismissedAuditFinding,
  saveAuditLog,
} from '@/lib/supabase/auditLogService';
import { ShieldCheck, AlertTriangle, RefreshCw, Clock, CheckCircle2, Wand2, EyeOff, RotateCcw } from 'lucide-react';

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
  const [dismissedFindings, setDismissedFindings] = useState<DismissedAuditFinding[]>([]);
  const [showDismissed, setShowDismissed] = useState(false);
  const [scope, setScope] = useState<'month' | 'year'>('month');
  const [targetYear, setTargetYear] = useState<number>(selectedYear);
  const [liveReport, setLiveReport] = useState<AuditReport | null>(null);
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [fixedCountToast, setFixedCountToast] = useState<number | null>(null);

  const dismissedIdsSet = new Set(dismissedFindings.map(d => d.findingId));
  const currentPeriodKey =
    scope === 'year'
      ? String(targetYear)
      : `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`;

  const availableYears = useMemo(() => {
    const years = new Set<number>([selectedYear, selectedYear + 1]);
    transactions.forEach(t => {
      const y = Number((t.invoiceDate || t.date || '').slice(0, 4));
      if (y >= 2020 && y <= 2100) years.add(y);
    });
    return Array.from(years).sort((a, b) => a - b);
  }, [transactions, selectedYear]);

  const loadData = async () => {
    const [logsData, dismissedData] = await Promise.all([
      fetchRecentAuditLogs(6),
      fetchDismissedAuditFindings(),
    ]);
    setLogs(logsData);
    setDismissedFindings(dismissedData);
  };

  useEffect(() => {
    loadData();
  }, []);

  const executeAudit = (txList: typeof transactions, customDismissedIds?: Set<string>) => {
    const ignored = customDismissedIds ?? dismissedIdsSet;
    return scope === 'year'
      ? runAnnualFinancialAudit({
          transactions: txList,
          accounts,
          creditCards,
          categories,
          year: targetYear,
          dismissedFindingIds: ignored,
        })
      : runMonthlyFinancialAudit({
          transactions: txList,
          accounts,
          creditCards,
          categories,
          year: selectedYear,
          month: selectedMonth,
          dismissedFindingIds: ignored,
        });
  };

  const handleRunAudit = async (customDismissedIds?: Set<string>) => {
    setIsRunning(true);
    try {
      const report = executeAudit(transactions, customDismissedIds);
      setLiveReport(report);
      setSelectedLogId(null);
      if (userId) {
        await saveAuditLog(userId, report, 'manual');
        const updatedLogs = await fetchRecentAuditLogs(6);
        setLogs(updatedLogs);
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleDismissFinding = async (finding: AuditFinding) => {
    if (!userId) return;
    const saved = await dismissAuditFinding(userId, finding, activePeriod || currentPeriodKey);
    const nextList = saved
      ? [saved, ...dismissedFindings.filter(d => d.findingId !== finding.id)]
      : [
          {
            id: `local-${finding.id}`,
            userId,
            findingId: finding.id,
            periodKey: activePeriod || currentPeriodKey,
            title: finding.title,
            createdAt: new Date().toISOString(),
          },
          ...dismissedFindings.filter(d => d.findingId !== finding.id),
        ];
    setDismissedFindings(nextList);
    const nextSet = new Set(nextList.map(d => d.findingId));
    await handleRunAudit(nextSet);
  };

  const handleRestoreFinding = async (findingId: string) => {
    if (!userId) return;
    await restoreDismissedAuditFinding(userId, findingId);
    const nextList = dismissedFindings.filter(d => d.findingId !== findingId);
    setDismissedFindings(nextList);
    const nextSet = new Set(nextList.map(d => d.findingId));
    await handleRunAudit(nextSet);
  };

  const selectedLog = selectedLogId ? logs.find(l => l.id === selectedLogId) || null : null;
  const rawFindings = selectedLog
    ? selectedLog.findings
    : liveReport
    ? liveReport.findings
    : logs[0]?.findings || [];
  const activeFindings = selectedLog
    ? rawFindings
    : rawFindings.filter(f => !dismissedIdsSet.has(f.id));
  const activeStatus = selectedLog
    ? selectedLog.status
    : activeFindings.length > 0
    ? 'warning'
    : 'ok';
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
      const report = executeAudit(patchedTxs);
      setLiveReport(report);
      setFixedCountToast(updatedIds.size);
      setTimeout(() => setFixedCountToast(null), 4000);

      if (userId) {
        await saveAuditLog(userId, report, 'manual');
        const updatedLogs = await fetchRecentAuditLogs(6);
        setLogs(updatedLogs);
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
          <div className="inline-flex items-center rounded-xl bg-slate-950 border border-slate-800 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setScope('month')}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                scope === 'month' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Mês
            </button>
            <button
              type="button"
              onClick={() => setScope('year')}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                scope === 'year' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Ano Inteiro
            </button>
          </div>
          {scope === 'year' && (
            <select
              value={targetYear}
              onChange={e => setTargetYear(Number(e.target.value))}
              className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-500 cursor-pointer"
              aria-label="Ano da auditoria"
            >
              {availableYears.map(y => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}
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
            onClick={() => handleRunAudit()}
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
                className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                  item.severity === 'error'
                    ? 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                    : item.severity === 'warning'
                    ? 'bg-amber-950/30 border-amber-500/30 text-amber-200'
                    : 'bg-sky-950/30 border-sky-500/30 text-sky-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-semibold flex items-center gap-2 flex-wrap">
                    <span>{item.title}</span>
                    {item.date && activePeriod.length === 4 && (
                      <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-950/70 border border-current/20">
                        {item.date.slice(0, 7)}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] opacity-85 mt-0.5">{item.description}</div>
                </div>
                {!selectedLog && userId && (
                  <button
                    type="button"
                    onClick={() => handleDismissFinding(item)}
                    disabled={isRunning}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-950/60 hover:bg-slate-900 border border-current/25 text-[11px] font-medium shrink-0 transition-colors cursor-pointer disabled:opacity-50"
                    title="Marcar como revisado e não exibir mais este alerta"
                  >
                    <EyeOff className="w-3 h-3" />
                    <span>Ignorar</span>
                  </button>
                )}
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

      {/* Alertas ignorados pelo usuário (com opção de restaurar) */}
      {dismissedFindings.length > 0 && (
        <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
          <button
            type="button"
            onClick={() => setShowDismissed(prev => !prev)}
            className="text-[11px] font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <EyeOff className="w-3 h-3" />
            <span>
              {showDismissed ? 'Ocultar' : 'Ver'} alertas ignorados ({dismissedFindings.length})
            </span>
          </button>
          {showDismissed && (
            <div className="space-y-1">
              {dismissedFindings.map(d => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-slate-800/60 text-slate-400"
                >
                  <span className="truncate">
                    <span className="text-slate-500 mr-1.5">[{d.periodKey}]</span>
                    {d.title}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRestoreFinding(d.findingId)}
                    disabled={isRunning}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] shrink-0 cursor-pointer transition-colors"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                    <span>Restaurar</span>
                  </button>
                </div>
              ))}
            </div>
          )}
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
