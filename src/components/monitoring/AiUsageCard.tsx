'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, RefreshCw, Clock } from 'lucide-react';
import { AiUsageSummary, fetchAiUsageSummary } from '@/lib/supabase/aiUsageService';

const DAILY_FREE_REFERENCE_TOKENS = 250_000;

export const AiUsageCard: React.FC = () => {
  const [summary, setSummary] = useState<AiUsageSummary | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAiUsageSummary();
      setSummary(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const onUpdated = () => load();
    window.addEventListener('poupix:ai-usage-updated', onUpdated);
    return () => window.removeEventListener('poupix:ai-usage-updated', onUpdated);
  }, [load]);

  const todayPct = Math.min(
    100,
    Math.round(((summary?.todayTokens || 0) / DAILY_FREE_REFERENCE_TOKENS) * 100)
  );

  const scopeLabel = (scope: string) =>
    scope === 'all' ? 'Todos' : scope === 'year' ? 'Ano' : 'Mês';

  return (
    <div className="bg-slate-900/70 border border-slate-800/80 rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-500/30 text-violet-400 flex items-center justify-center shrink-0">
            <Cpu className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Consumo de Tokens — Agente AI Poupix</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Telemetria de uso do Gemini salva no Supabase.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 text-xs transition-colors cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Atualizar</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80">
          <div className="text-[11px] text-slate-400">Hoje</div>
          <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
            {(summary?.todayTokens || 0).toLocaleString('pt-BR')}
            <span className="text-[11px] font-normal text-slate-400 ml-1">tokens</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {summary?.todayRequests || 0} pergunta(s)
          </div>
        </div>

        <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80">
          <div className="text-[11px] text-slate-400">Neste Mês</div>
          <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
            {(summary?.monthTokens || 0).toLocaleString('pt-BR')}
            <span className="text-[11px] font-normal text-slate-400 ml-1">tokens</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {summary?.monthRequests || 0} pergunta(s)
          </div>
        </div>

        <div className="p-3 rounded-xl bg-slate-950/70 border border-slate-800/80">
          <div className="text-[11px] text-slate-400">Acumulado Total</div>
          <div className="text-lg font-semibold text-white tabular-nums mt-0.5">
            {(summary?.totalTokens || 0).toLocaleString('pt-BR')}
            <span className="text-[11px] font-normal text-slate-400 ml-1">tokens</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {(summary?.totalPromptTokens || 0).toLocaleString('pt-BR')} entrada /{' '}
            {(summary?.totalOutputTokens || 0).toLocaleString('pt-BR')} saída
          </div>
        </div>
      </div>

      {/* Barra de referência diária */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>Uso diário (referência gratuita: 250k tokens/dia)</span>
          <span className="tabular-nums text-violet-300">{todayPct}%</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-violet-500 transition-all"
            style={{ width: `${Math.max(todayPct, summary?.todayTokens ? 2 : 0)}%` }}
          />
        </div>
      </div>

      {summary && summary.recentLogs.length > 0 && (
        <div className="pt-2 border-t border-slate-800/80 space-y-1">
          <div className="text-[11px] font-medium text-slate-400">Últimas consultas</div>
          {summary.recentLogs.map(log => (
            <div
              key={log.id}
              className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-950/60 border border-slate-800/60 text-slate-300"
            >
              <div className="flex items-center gap-2">
                <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px]">
                  {scopeLabel(log.scope)}
                </span>
                <span className="tabular-nums">{log.totalTokens.toLocaleString('pt-BR')} tokens</span>
                <span className="text-slate-500 hidden sm:inline">
                  ({log.promptTokens} / {log.outputTokens})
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
