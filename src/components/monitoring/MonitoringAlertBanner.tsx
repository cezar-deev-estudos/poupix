'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Activity, X } from 'lucide-react';
import { supabaseMonitor, formatBytes, MonitorSnapshot } from '@/lib/supabase/supabaseMonitor';

interface MonitoringAlertBannerProps {
  onOpenMonitoring: () => void;
}

export const MonitoringAlertBanner: React.FC<MonitoringAlertBannerProps> = ({
  onOpenMonitoring,
}) => {
  const [snapshot, setSnapshot] = useState<MonitorSnapshot | null>(null);

  useEffect(() => {
    setSnapshot(supabaseMonitor.getSnapshot());
    return supabaseMonitor.subscribe(() => {
      setSnapshot(supabaseMonitor.getSnapshot());
    });
  }, []);

  if (!snapshot) return null;

  const activeAlerts = snapshot.alerts.filter(a => !a.dismissed);
  if (activeAlerts.length === 0) return null;

  const limitGB = snapshot.thresholds.monthlyLimitGB || 5;
  const limitBytes = limitGB * 1024 * 1024 * 1024;
  const usedPercent = Math.min(100, (snapshot.monthBytes / limitBytes) * 100);
  const remainingBytes = Math.max(0, limitBytes - snapshot.monthBytes);
  const latestAlert = activeAlerts[0];
  const isCritical = activeAlerts.some(a => a.severity === 'critical') || usedPercent >= 80;

  return (
    <div
      className={`rounded-2xl p-3.5 sm:p-4 border shadow-lg transition-all ${
        isCritical
          ? 'bg-rose-950/45 border-rose-500/40 text-rose-100'
          : 'bg-amber-950/35 border-amber-500/40 text-amber-100'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertTriangle
            className={`w-4 h-4 shrink-0 mt-0.5 ${
              isCritical ? 'text-rose-400' : 'text-amber-400'
            }`}
          />
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold">
                {latestAlert.title}
                {activeAlerts.length > 1 ? ` (+${activeAlerts.length - 1})` : ''}
              </span>
              <span className="text-[11px] opacity-85">{latestAlert.message}</span>
            </div>

            {/* Orientação de distância até o limite mensal */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
              <span>
                Mês ({snapshot.monthKey}):{' '}
                <strong className="text-white tabular-nums">{formatBytes(snapshot.monthBytes)}</strong> de{' '}
                <strong className="text-white tabular-nums">{limitGB} GB</strong> ({usedPercent.toFixed(1)}%)
              </span>
              <span className="text-emerald-300 font-medium tabular-nums">
                Faltam {formatBytes(remainingBytes)} para o limite do mês
              </span>
            </div>

            {/* Barra visual de progresso do mês */}
            <div className="w-full max-w-md h-1.5 rounded-full bg-slate-950/80 overflow-hidden border border-slate-800/80">
              <div
                className={`h-full rounded-full transition-all ${
                  usedPercent >= 80
                    ? 'bg-rose-500'
                    : usedPercent >= 50
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.max(2, usedPercent)}%` }}
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={onOpenMonitoring}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5 text-sky-400" />
            <span>Monitoramento</span>
          </button>
          <button
            type="button"
            onClick={() => supabaseMonitor.dismissAllAlerts()}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer"
            title="Dispensar alertas"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
