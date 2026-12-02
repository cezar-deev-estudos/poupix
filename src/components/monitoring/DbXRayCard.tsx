'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  Paperclip,
  Receipt,
  RefreshCw,
} from 'lucide-react';
import { formatBytes } from '@/lib/supabase/supabaseMonitor';

export interface TableUsageRow {
  table_name: string;
  row_count: number;
  total_bytes: number;
  table_bytes: number;
  extra_bytes: number;
}

export interface TopTransactionRow {
  id: string;
  description: string;
  category_name: string;
  date: string;
  has_attachment: boolean;
  payload_bytes: number;
}

export interface DbUsageStats {
  database_size_bytes: number;
  free_plan_db_limit_bytes: number;
  tables: TableUsageRow[];
  top_transactions: TopTransactionRow[];
  transactions_count: number;
  attachments_count: number;
  accounts_count: number;
  cards_count: number;
  cron_runs_count: number;
  checked_at: string;
}

interface DbXRayCardProps {
  dbStats: DbUsageStats | null;
  loading: boolean;
  rpcMissing: boolean;
  dbError: string | null;
}

const RPC_INSTALL_SQL = `-- Execute no SQL Editor do Supabase (arquivo: supabase/migrations/create_db_usage_stats_rpc.sql)
ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS monitor_thresholds JSONB DEFAULT '{"dailyWarningMB":30,"dailyCriticalMB":100,"monthlyLimitGB":5,"maxRequestsPerMinute":35,"singleRequestWarningMB":2}'::jsonb;

CREATE OR REPLACE FUNCTION public.get_db_usage_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $func$
DECLARE
  v_db_size bigint;
  v_tables jsonb;
  v_top_transactions jsonb;
  v_transactions_count bigint := 0;
  v_attachments_count bigint := 0;
  v_accounts_count bigint := 0;
  v_cards_count bigint := 0;
  v_cron_runs_count bigint := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT pg_database_size(current_database()) INTO v_db_size;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'table_name', relname,
        'row_count', n_live_tup,
        'total_bytes', pg_total_relation_size(relid),
        'table_bytes', pg_relation_size(relid),
        'extra_bytes', GREATEST(pg_total_relation_size(relid) - pg_relation_size(relid), 0)
      )
      ORDER BY pg_total_relation_size(relid) DESC
    ),
    '[]'::jsonb
  ) INTO v_tables
  FROM pg_stat_user_tables
  WHERE schemaname = 'public';

  SELECT COALESCE(jsonb_agg(t), '[]'::jsonb) INTO v_top_transactions
  FROM (
    SELECT
      tx.id,
      COALESCE(tx.description, 'Sem descricao') AS description,
      COALESCE(cat.name, 'Geral') AS category_name,
      tx.date,
      (tx.attachment_url IS NOT NULL AND tx.attachment_url <> '') AS has_attachment,
      (octet_length(COALESCE(tx.attachment_url, '')) + octet_length(COALESCE(tx.notes, '')) + octet_length(COALESCE(tx.description, ''))) AS payload_bytes
    FROM public.transactions tx
    LEFT JOIN public.categories cat ON cat.id = tx.category_id
    WHERE tx.user_id = auth.uid()
    ORDER BY (octet_length(COALESCE(tx.attachment_url, '')) + octet_length(COALESCE(tx.notes, '')) + octet_length(COALESCE(tx.description, ''))) DESC
    LIMIT 5
  ) t;

  SELECT COUNT(*), COUNT(*) FILTER (WHERE attachment_url IS NOT NULL AND attachment_url <> '')
  INTO v_transactions_count, v_attachments_count
  FROM public.transactions WHERE user_id = auth.uid();

  SELECT COUNT(*) INTO v_accounts_count FROM public.accounts WHERE user_id = auth.uid();
  SELECT COUNT(*) INTO v_cards_count FROM public.credit_cards WHERE user_id = auth.uid();

  BEGIN
    EXECUTE 'SELECT COUNT(*) FROM cron.job_run_details' INTO v_cron_runs_count;
  EXCEPTION WHEN OTHERS THEN
    v_cron_runs_count := 0;
  END;

  RETURN jsonb_build_object(
    'database_size_bytes', v_db_size,
    'free_plan_db_limit_bytes', 524288000,
    'tables', v_tables,
    'top_transactions', v_top_transactions,
    'transactions_count', v_transactions_count,
    'attachments_count', v_attachments_count,
    'accounts_count', v_accounts_count,
    'cards_count', v_cards_count,
    'cron_runs_count', v_cron_runs_count,
    'checked_at', now()
  );
END;
$func$;

REVOKE ALL ON FUNCTION public.get_db_usage_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_db_usage_stats() TO authenticated;`;

export const DbXRayCard: React.FC<DbXRayCardProps> = ({
  dbStats,
  loading,
  rpcMissing,
  dbError,
}) => {
  const [copiedSql, setCopiedSql] = useState(false);

  const dbLimitBytes = dbStats?.free_plan_db_limit_bytes || 500 * 1024 * 1024;
  const dbPct = dbStats ? Math.min(100, (dbStats.database_size_bytes / dbLimitBytes) * 100) : 0;

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(RPC_INSTALL_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  return (
    <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
          <Database className="w-4 h-4 text-sky-400" />
          Raio-X Real do Banco PostgreSQL (Supabase)
        </h3>
        {dbStats?.checked_at && (
          <span className="text-[11px] text-slate-400">
            Atualizado às {new Date(dbStats.checked_at).toLocaleTimeString('pt-BR')}
          </span>
        )}
      </div>

      {rpcMissing ? (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 text-xs sm:text-sm text-amber-200 space-y-3">
          <div className="font-semibold flex items-center gap-2 text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Função SQL de diagnóstico ainda não instalada no Supabase
          </div>
          <p className="text-slate-300 leading-relaxed">
            Para exibir o tamanho real do banco (MB de 500 MB), o peso por tabela e os maiores comprovantes aqui dentro, execute o script{' '}
            <code className="px-1.5 py-0.5 rounded bg-slate-900 text-amber-300 font-mono text-[11px]">
              supabase/migrations/create_db_usage_stats_rpc.sql
            </code>{' '}
            no <span className="font-semibold text-white">SQL Editor</span> do Supabase e depois clique em <span className="font-semibold text-white">Atualizar Banco</span>.
          </p>
          <button
            type="button"
            onClick={handleCopySql}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors cursor-pointer"
          >
            {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedSql ? 'Script SQL copiado!' : 'Copiar Script SQL'}
          </button>
        </div>
      ) : dbError ? (
        <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-300">
          Erro ao consultar banco: {dbError}
        </div>
      ) : loading && !dbStats ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin text-sky-400" />
          Consultando tamanho das tabelas...
        </div>
      ) : dbStats ? (
        <div className="space-y-5">
          {/* Barra geral de espaço */}
          <div className="p-4 rounded-2xl bg-slate-900/70 border border-slate-800/80">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <span className="font-semibold text-slate-100">
                Espaço Total do Banco: {formatBytes(dbStats.database_size_bytes)} / {formatBytes(dbLimitBytes)}
              </span>
              <span
                className={`font-bold ${
                  dbPct >= 80 ? 'text-rose-400' : dbPct >= 60 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {dbPct.toFixed(1)}%
              </span>
            </div>
            <div className="w-full h-2.5 bg-slate-800 rounded-full mt-2.5 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  dbPct >= 80 ? 'bg-rose-500' : dbPct >= 60 ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.max(dbPct, dbStats.database_size_bytes > 0 ? 1.5 : 0)}%` }}
              />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-3 text-xs text-slate-400">
              <span>Transações: <span className="text-slate-200 font-medium">{dbStats.transactions_count}</span></span>
              <span>Comprovantes anexados: <span className="text-slate-200 font-medium">{dbStats.attachments_count}</span></span>
              <span>Contas: <span className="text-slate-200 font-medium">{dbStats.accounts_count}</span></span>
              <span>Cartões: <span className="text-slate-200 font-medium">{dbStats.cards_count}</span></span>
              <span>Histórico cron: <span className="text-slate-200 font-medium">{dbStats.cron_runs_count}</span></span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Tamanho por Tabela */}
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Tamanho por Tabela
              </h4>
              <div className="overflow-x-auto border border-slate-800/80 rounded-2xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800/80">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Tabela</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Linhas</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Tamanho Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {dbStats.tables.map((t) => (
                      <tr key={t.table_name} className="hover:bg-slate-800/40 transition-colors">
                        <td className="px-3.5 py-2 font-mono text-slate-200">
                          {t.table_name}
                        </td>
                        <td className="px-3.5 py-2 text-right text-slate-400">
                          {t.row_count}
                        </td>
                        <td className="px-3.5 py-2 text-right font-semibold text-white">
                          {formatBytes(t.total_bytes)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Top 5 Maiores Lançamentos / Comprovantes */}
            <div>
              <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-sky-400" />
                Top 5 Maiores Lançamentos / Comprovantes
              </h4>
              <div className="overflow-x-auto border border-slate-800/80 rounded-2xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900/90 text-slate-400 border-b border-slate-800/80">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Descrição</th>
                      <th className="px-3.5 py-2.5 font-semibold">Categoria</th>
                      <th className="px-3.5 py-2.5 font-semibold text-right">Peso</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/50">
                    {dbStats.top_transactions.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3.5 py-6 text-center text-slate-500">
                          Nenhum lançamento encontrado.
                        </td>
                      </tr>
                    ) : (
                      dbStats.top_transactions.map((tx) => {
                        const isHeavy = tx.payload_bytes >= 500 * 1024;
                        return (
                          <tr key={tx.id} className="hover:bg-slate-800/40 transition-colors">
                            <td className="px-3.5 py-2 text-slate-200 max-w-[190px]">
                              <div className="flex items-center gap-1.5 truncate">
                                {tx.has_attachment && (
                                  <Paperclip className="w-3 h-3 text-sky-400 shrink-0" />
                                )}
                                <span className="truncate">{tx.description}</span>
                              </div>
                            </td>
                            <td className="px-3.5 py-2 text-slate-400 truncate max-w-[120px]">
                              {tx.category_name}
                            </td>
                            <td
                              className={`px-3.5 py-2 text-right font-semibold whitespace-nowrap ${
                                isHeavy ? 'text-amber-400' : 'text-slate-200'
                              }`}
                            >
                              {formatBytes(tx.payload_bytes)}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};
