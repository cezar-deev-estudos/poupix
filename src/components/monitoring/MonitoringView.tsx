'use client';

import React, { useEffect, useState, useCallback } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Gauge,
  HardDrive,
  RefreshCw,
  Sliders,
  Trash2,
} from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase/client';
import {
  supabaseMonitor,
  formatBytes,
  MonitorSnapshot,
  MonitorThresholds,
} from '@/lib/supabase/supabaseMonitor';
import {
  loadUserPreferencesFromSupabase,
  upsertUserPreferencesToSupabase,
} from '@/lib/supabase/syncService';
import { useFinance } from '@/context/FinanceContext';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { AuditStatusCard } from '@/components/settings/AuditStatusCard';
import { AiAuditorChatCard } from '@/components/monitoring/AiAuditorChatCard';
import { AiUsageCard } from '@/components/monitoring/AiUsageCard';
import { DbXRayCard, DbUsageStats } from './DbXRayCard';
import { MonitorRequestsTable } from './MonitorRequestsTable';

export const MonitoringView: React.FC = () => {
  const { userId } = useFinance();
  const [snapshot, setSnapshot] = useState<MonitorSnapshot>(() => supabaseMonitor.getSnapshot());
  const [dbStats, setDbStats] = useState<DbUsageStats | null>(null);
  const [loadingDbStats, setLoadingDbStats] = useState(false);
  const [rpcMissing, setRpcMissing] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);

  // Threshold editor state
  const [dailyWarningMB, setDailyWarningMB] = useState(snapshot.thresholds.dailyWarningMB);
  const [dailyCriticalMB, setDailyCriticalMB] = useState(snapshot.thresholds.dailyCriticalMB);
  const [maxReqPerMin, setMaxReqPerMin] = useState(snapshot.thresholds.maxRequestsPerMinute);
  const [singleReqMB, setSingleReqMB] = useState(snapshot.thresholds.singleRequestWarningMB);

  // Feedback & confirmation modal
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);

  useEffect(() => {
    return supabaseMonitor.subscribe(() => {
      setSnapshot(supabaseMonitor.getSnapshot());
    });
  }, []);

  // Carrega regras de alerta persistidas na tabela user_preferences do Supabase
  useEffect(() => {
    if (!userId) return;
    loadUserPreferencesFromSupabase(userId)
      .then((prefs) => {
        if (prefs?.monitor_thresholds) {
          const t = prefs.monitor_thresholds;
          supabaseMonitor.updateThresholds(t);
          setDailyWarningMB(t.dailyWarningMB ?? 30);
          setDailyCriticalMB(t.dailyCriticalMB ?? 100);
          setMaxReqPerMin(t.maxRequestsPerMinute ?? 35);
          setSingleReqMB(t.singleRequestWarningMB ?? 2);
        }
      })
      .catch(() => {
        // Fallback silencioso para limites locais
      });
  }, [userId]);

  const fetchDbStats = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (!supabase) {
      setDbError('Supabase não configurado neste ambiente.');
      return;
    }

    setLoadingDbStats(true);
    setDbError(null);
    setRpcMissing(false);
    try {
      const { data, error } = await (supabase as any).rpc('get_db_usage_stats');
      if (error) {
        if (
          error.message?.includes('get_db_usage_stats') ||
          error.message?.includes('Could not find the function') ||
          error.code === 'PGRST202'
        ) {
          setRpcMissing(true);
        } else {
          setDbError(error.message);
        }
        return;
      }
      setDbStats(data as DbUsageStats);
    } catch (err: any) {
      setDbError(err?.message || 'Erro ao consultar métricas do banco.');
    } finally {
      setLoadingDbStats(false);
    }
  }, []);

  useEffect(() => {
    fetchDbStats();
  }, [fetchDbStats]);

  const showToastFeedback = (msg: string) => {
    setSavedFeedback(msg);
    setTimeout(() => setSavedFeedback(null), 3000);
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextThresholds: MonitorThresholds = {
      dailyWarningMB: Math.max(1, Number(dailyWarningMB) || 30),
      dailyCriticalMB: Math.max(5, Number(dailyCriticalMB) || 100),
      monthlyLimitGB: snapshot.thresholds.monthlyLimitGB || 5,
      maxRequestsPerMinute: Math.max(5, Number(maxReqPerMin) || 35),
      singleRequestWarningMB: Math.max(0.5, Number(singleReqMB) || 2),
    };

    supabaseMonitor.updateThresholds(nextThresholds);
    if (userId) {
      await upsertUserPreferencesToSupabase(userId, {
        monitor_thresholds: nextThresholds,
      });
    }
    showToastFeedback('Regras de alerta salvas com sucesso!');
  };

  const handleConfirmResetLocal = () => {
    supabaseMonitor.resetLocalStats();
    setIsResetModalOpen(false);
    showToastFeedback('Contadores locais reiniciados.');
  };

  const todayMB = snapshot.todayBytes / (1024 * 1024);
  const todayPct = Math.min(100, (todayMB / Math.max(1, snapshot.thresholds.dailyCriticalMB)) * 100);
  const monthGB = snapshot.monthBytes / (1024 * 1024 * 1024);
  const monthPct = Math.min(100, (monthGB / Math.max(1, snapshot.thresholds.monthlyLimitGB)) * 100);

  const sortedResources = Object.entries(snapshot.byResource)
    .sort(([, a], [, b]) => b.bytes - a.bytes)
    .slice(0, 10);

  const activeAlerts = snapshot.alerts.filter((a) => !a.dismissed);

  return (
    <div className="space-y-6 pb-20 md:pb-6">
      {/* Header do Painel */}
      <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-5 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-sky-400" />
            Monitoramento de Consumo & Alertas do Banco
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Acompanhe o tráfego em tempo real sem gastar cota extra e receba alertas imediatos se algum recurso consumir acima do normal.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchDbStats}
            disabled={loadingDbStats}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white transition-colors cursor-pointer shadow-md shadow-sky-600/20"
          >
            <RefreshCw className={`w-4 h-4 ${loadingDbStats ? 'animate-spin' : ''}`} />
            Atualizar Banco
          </button>
          <button
            type="button"
            onClick={() => setIsResetModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-200 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4 text-slate-400" />
            Zerar Local
          </button>
        </div>
      </div>

      {/* Auditor Financeiro Automático (Nível 1) */}
      <AuditStatusCard />

      {/* Agente Investigador de IA - Gemini (Nível 2) */}
      <AiAuditorChatCard />

      {/* Telemetria de Consumo de Tokens da IA */}
      <AiUsageCard />

      {/* Feedback Toast Inline */}
      {savedFeedback && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium">
          <Check className="w-4 h-4 shrink-0" />
          <span>{savedFeedback}</span>
        </div>
      )}

      {/* Alertas Ativos de Consumo Anormal */}
      {activeAlerts.length > 0 && (
        <div className="bg-rose-950/30 border border-rose-500/30 rounded-3xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              Alertas de Consumo Anormal ({activeAlerts.length})
            </h3>
            <button
              type="button"
              onClick={() => supabaseMonitor.dismissAllAlerts()}
              className="text-xs font-medium text-rose-300 hover:text-rose-200 hover:underline cursor-pointer"
            >
              Dispensar todos
            </button>
          </div>
          <div className="space-y-2">
            {activeAlerts.map((alert) => (
              <div
                key={alert.id}
                className="flex items-start justify-between gap-3 bg-slate-900/80 rounded-2xl p-3 border border-rose-500/20"
              >
                <div className="text-xs sm:text-sm">
                  <div className="font-semibold text-white">{alert.title}</div>
                  <div className="text-slate-300 mt-0.5">{alert.message}</div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {new Date(alert.timestamp).toLocaleTimeString('pt-BR')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => supabaseMonitor.dismissAlert(alert.id)}
                  className="text-xs text-slate-400 hover:text-white shrink-0 cursor-pointer"
                >
                  Dispensar
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4 Cards de KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Tráfego na Sessão */}
        <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-4 shadow-xl">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Tráfego na Sessão</span>
            <Activity className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">
            {formatBytes(snapshot.sessionBytes)}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            {snapshot.sessionRequests} requisições nesta aba
          </div>
        </div>

        {/* Tráfego Hoje */}
        <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-4 shadow-xl">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Tráfego Hoje ({snapshot.todayDate})</span>
            <Gauge className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">
            {formatBytes(snapshot.todayBytes)}
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full mt-2.5 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                todayMB >= snapshot.thresholds.dailyCriticalMB
                  ? 'bg-rose-500'
                  : todayMB >= snapshot.thresholds.dailyWarningMB
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${todayPct}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-400 mt-1.5">
            {snapshot.todayRequests} reqs · alerta em {snapshot.thresholds.dailyWarningMB} MB
          </div>
        </div>

        {/* Mês Local */}
        <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-4 shadow-xl">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Mês Local ({snapshot.monthKey})</span>
            <HardDrive className="w-4 h-4 text-sky-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-2">
            {formatBytes(snapshot.monthBytes)}
          </div>
          <div className="w-full h-1.5 bg-slate-800 rounded-full mt-2.5 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                monthPct >= 75 ? 'bg-rose-500' : monthPct >= 40 ? 'bg-amber-500' : 'bg-sky-500'
              }`}
              style={{ width: `${Math.max(monthPct, snapshot.monthBytes > 0 ? 2 : 0)}%` }}
            />
          </div>
          <div className="text-[11px] text-slate-400 mt-1.5">
            {monthPct.toFixed(2)}% da cota de {snapshot.thresholds.monthlyLimitGB} GB (este navegador)
          </div>
        </div>

        {/* Taxa (Último Minuto) */}
        <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-4 shadow-xl">
          <div className="flex items-center justify-between text-xs font-medium text-slate-400">
            <span>Taxa (Último Minuto)</span>
            <CheckCircle2
              className={`w-4 h-4 ${
                snapshot.requestsLastMinute >= snapshot.thresholds.maxRequestsPerMinute
                  ? 'text-rose-400'
                  : 'text-emerald-400'
              }`}
            />
          </div>
          <div className="text-2xl font-bold text-white mt-2">
            {snapshot.requestsLastMinute}{' '}
            <span className="text-sm font-normal text-slate-400">req/min</span>
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Limite de pico: {snapshot.thresholds.maxRequestsPerMinute} req/min
          </div>
        </div>
      </div>

      {/* Raio-X Real do Banco PostgreSQL */}
      <DbXRayCard
        dbStats={dbStats}
        loading={loadingDbStats}
        rpcMissing={rpcMissing}
        dbError={dbError}
      />

      {/* Consumo por Endpoint + Regras de Alerta */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Consumo por Endpoint */}
        <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-5 shadow-xl">
          <h3 className="text-sm font-bold text-white mb-4">
            Consumo por Endpoint (Mês Atual - Navegador)
          </h3>
          {sortedResources.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              Nenhuma requisição registrada ainda.
            </p>
          ) : (
            <div className="space-y-3">
              {sortedResources.map(([resource, info]) => {
                const pct = snapshot.monthBytes > 0 ? (info.bytes / snapshot.monthBytes) * 100 : 0;
                return (
                  <div key={resource} className="text-xs">
                    <div className="flex items-center justify-between mb-1 gap-2">
                      <span className="font-mono text-slate-300 truncate max-w-[65%]">
                        {resource}
                      </span>
                      <span className="font-semibold text-white whitespace-nowrap">
                        {formatBytes(info.bytes)} ({info.requests}x)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-sky-500 rounded-full transition-all"
                        style={{ width: `${Math.max(pct, 2)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Regras de Alerta */}
        <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-5 shadow-xl">
          <h3 className="text-sm font-bold text-white mb-4 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-sky-400" />
            Regras de Alerta de Consumo Fora do Comum
          </h3>
          <form onSubmit={handleSaveThresholds} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block">
                <span className="font-medium text-slate-300">Aviso diário (MB)</span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={dailyWarningMB}
                  onChange={(e) => setDailyWarningMB(Number(e.target.value))}
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-slate-700/80 text-white outline-none focus:border-sky-500 transition-colors"
                />
              </label>

              <label className="block">
                <span className="font-medium text-slate-300">Crítico diário (MB)</span>
                <input
                  type="number"
                  min={5}
                  step={5}
                  value={dailyCriticalMB}
                  onChange={(e) => setDailyCriticalMB(Number(e.target.value))}
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-slate-700/80 text-white outline-none focus:border-sky-500 transition-colors"
                />
              </label>

              <label className="block">
                <span className="font-medium text-slate-300">Pico máximo (req/min)</span>
                <input
                  type="number"
                  min={5}
                  step={1}
                  value={maxReqPerMin}
                  onChange={(e) => setMaxReqPerMin(Number(e.target.value))}
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-slate-700/80 text-white outline-none focus:border-sky-500 transition-colors"
                />
              </label>

              <label className="block">
                <span className="font-medium text-slate-300">Consulta única pesada (MB)</span>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={singleReqMB}
                  onChange={(e) => setSingleReqMB(Number(e.target.value))}
                  className="mt-1.5 w-full px-3.5 py-2.5 rounded-xl bg-slate-900/90 border border-slate-700/80 text-white outline-none focus:border-sky-500 transition-colors"
                />
              </label>
            </div>

            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold transition-colors cursor-pointer shadow-md shadow-sky-600/20"
            >
              Salvar Regras de Alerta
            </button>
          </form>
        </div>
      </div>

      {/* Log de Últimas Requisições */}
      <MonitorRequestsTable requests={snapshot.recentRequests} />

      {/* Modal Customizado de Confirmação para Zerar Contadores */}
      <ConfirmModal
        isOpen={isResetModalOpen}
        title="Zerar Estatísticas Locais"
        message="Isso limpará os contadores locais de tráfego deste navegador (não altera nenhum dado no Supabase). Deseja continuar?"
        confirmLabel="Sim, Zerar Contadores"
        cancelLabel="Cancelar"
        variant="warning"
        onConfirm={handleConfirmResetLocal}
        onCancel={() => setIsResetModalOpen(false)}
      />
    </div>
  );
};
