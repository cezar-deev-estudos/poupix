'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { getSupabaseClient } from '@/lib/supabase/client';
import { CheckCircle2, AlertTriangle, Clock, Database, RefreshCw, Loader2 } from 'lucide-react';

export interface BackupLogEntry {
  id: string;
  status: 'success' | 'error';
  tablesCount: number;
  recordsCount: number;
  fileName?: string;
  errorMessage?: string;
  createdAt: string;
}

export async function fetchRecentBackupLogs(limit: number = 7): Promise<BackupLogEntry[]> {
  const supabase = getSupabaseClient();
  if (!supabase) return [];
  try {
    const { data, error } = await (supabase as any)
      .from('backup_logs')
      .select('id, status, tables_count, records_count, file_name, error_message, created_at')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !Array.isArray(data)) return [];

    return data.map((row: any) => ({
      id: String(row.id),
      status: row.status === 'error' ? 'error' : 'success',
      tablesCount: Number(row.tables_count) || 0,
      recordsCount: Number(row.records_count) || 0,
      fileName: row.file_name || undefined,
      errorMessage: row.error_message || undefined,
      createdAt: String(row.created_at),
    }));
  } catch {
    return [];
  }
}

export const BackupStatusCard: React.FC = () => {
  const [logs, setLogs] = useState<BackupLogEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchRecentBackupLogs(7);
      setLogs(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const latest = logs[0] || null;
  const hoursSinceLast = latest
    ? (Date.now() - new Date(latest.createdAt).getTime()) / (1000 * 60 * 60)
    : null;

  const isHealthy = Boolean(latest && latest.status === 'success' && hoursSinceLast !== null && hoursSinceLast <= 26);
  const isError = Boolean(latest && latest.status === 'error');
  const isOverdue = Boolean(!latest || (hoursSinceLast !== null && hoursSinceLast > 26));

  const formatDateTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="bg-slate-900/60 border border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
            <Database className="w-4 h-4" />
            <span>Backup Diário Automático (GitHub Actions)</span>
          </div>
          <p className="text-xs text-slate-400">
            Execução automática todos os dias às 03:00 BRT com retenção de 30 dias no GitHub.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
              loading
                ? 'bg-slate-800 text-slate-400 border-slate-700'
                : isHealthy
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                  : isError
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
            }`}
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isHealthy ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5" />
            )}
            <span>
              {loading ? 'Verificando...' : isHealthy ? 'Em dia' : isError ? 'Último falhou' : 'Aguardando / Atrasado'}
            </span>
          </span>

          <button
            type="button"
            onClick={loadLogs}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer"
            title="Atualizar status dos backups"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Histórico dos últimos 7 backups */}
      {loading ? (
        <div className="py-4 text-center text-xs text-slate-400">Carregando histórico de backups...</div>
      ) : logs.length === 0 ? (
        <div className="p-4 rounded-2xl bg-slate-950/60 border border-slate-800/80 text-xs text-slate-400 space-y-1">
          <p className="text-slate-300 font-medium">Nenhum backup automático registrado ainda.</p>
          <p>
            Após rodar o SQL <code className="text-sky-300">create_backup_logs.sql</code> no Supabase e executar o workflow no GitHub Actions, o histórico aparecerá aqui automaticamente.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {logs.map(log => (
            <div
              key={log.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {log.status === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <span className="text-slate-200 font-medium block truncate">
                    {log.status === 'success'
                      ? `${log.fileName || 'Backup concluído'} (${log.tablesCount} tabelas · ${log.recordsCount} registros)`
                      : `Falha no backup: ${log.errorMessage || 'Erro desconhecido'}`}
                  </span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 tabular-nums shrink-0">
                <Clock className="w-3 h-3" />
                {formatDateTime(log.createdAt)}
              </span>
            </div>
          ))}
          {isOverdue && latest && (
            <p className="text-[11px] text-amber-300 pt-1">
              O último backup tem mais de 26 horas. Verifique a aba Actions no GitHub.
            </p>
          )}
        </div>
      )}
    </div>
  );
};
