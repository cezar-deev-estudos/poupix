'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Database, X } from 'lucide-react';
import { fetchRecentBackupLogs, BackupLogEntry } from './BackupStatusCard';

interface BackupAlertBannerProps {
  onOpenSettings: () => void;
}

const DISMISS_KEY = 'poupix_backup_banner_dismissed_date';

export const BackupAlertBanner: React.FC<BackupAlertBannerProps> = ({ onOpenSettings }) => {
  const [latest, setLatest] = useState<BackupLogEntry | null>(null);
  const [checked, setChecked] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    try {
      if (localStorage.getItem(DISMISS_KEY) === todayKey) {
        setDismissed(true);
      }
    } catch {}

    fetchRecentBackupLogs(1).then(list => {
      setLatest(list[0] || null);
      setChecked(true);
    });
  }, []);

  if (!checked || dismissed) return null;

  // Se ainda não há nenhum registro na tabela (SQL ainda não rodado ou 1º backup pendente), não polui a tela
  if (!latest) return null;

  const hoursSince = (Date.now() - new Date(latest.createdAt).getTime()) / (1000 * 60 * 60);
  const isError = latest.status === 'error';
  const isOverdue = hoursSince > 26;

  const handleDismissToday = () => {
    const todayKey = new Date().toISOString().slice(0, 10);
    try {
      localStorage.setItem(DISMISS_KEY, todayKey);
    } catch {}
    setDismissed(true);
  };

  const formattedTime = new Date(latest.createdAt).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });

  if (isError || isOverdue) {
    return (
      <div className="rounded-2xl p-3.5 border bg-rose-950/45 border-rose-500/40 text-rose-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg">
        <div className="flex items-center gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>
            <strong>{isError ? 'Falha no Backup Automático' : 'Backup Diário Atrasado'}</strong> —{' '}
            {isError
              ? `O último backup (${formattedTime}) falhou.`
              : `Último backup registrado em ${formattedTime} (há mais de 26h).`}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-white cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-rose-400" />
            <span>Ver Backup</span>
          </button>
          <button
            type="button"
            onClick={handleDismissToday}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800/80 cursor-pointer"
            title="Dispensar hoje"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl px-3.5 py-2.5 border bg-emerald-950/30 border-emerald-500/30 text-emerald-200 flex items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2 min-w-0">
        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
        <span className="truncate">
          <strong>Backup diário em dia</strong> — último realizado em {formattedTime} ({latest.recordsCount} registros).
        </span>
      </div>
      <button
        type="button"
        onClick={handleDismissToday}
        className="p-1 rounded-lg text-emerald-300/70 hover:text-white hover:bg-emerald-900/50 cursor-pointer shrink-0"
        title="Dispensar aviso hoje"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
