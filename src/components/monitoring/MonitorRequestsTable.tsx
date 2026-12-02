'use client';

import React from 'react';
import { formatBytes, RequestLogEntry } from '@/lib/supabase/supabaseMonitor';

interface MonitorRequestsTableProps {
  requests: RequestLogEntry[];
}

export const MonitorRequestsTable: React.FC<MonitorRequestsTableProps> = ({ requests }) => {
  return (
    <div className="bg-gradient-to-br from-slate-900/90 to-slate-950/90 border border-slate-800/80 rounded-3xl p-5 shadow-xl">
      <h3 className="text-sm font-bold text-white mb-3">
        Últimas Requisições ao Supabase (Sessão Atual)
      </h3>
      <div className="overflow-x-auto max-h-72 overflow-y-auto border border-slate-800/80 rounded-2xl">
        <table className="w-full text-left text-xs">
          <thead className="sticky top-0 bg-slate-900 text-slate-400 border-b border-slate-800/80">
            <tr>
              <th className="px-3.5 py-2.5 font-semibold">Hora</th>
              <th className="px-3.5 py-2.5 font-semibold">Método</th>
              <th className="px-3.5 py-2.5 font-semibold">Recurso</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">Status</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">Tempo</th>
              <th className="px-3.5 py-2.5 font-semibold text-right">Tamanho</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/50">
            {requests.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3.5 py-6 text-center text-slate-500">
                  Nenhuma requisição registrada nesta sessão.
                </td>
              </tr>
            ) : (
              requests.map((req) => {
                const isHeavy = req.bytes >= 500 * 1024;
                return (
                  <tr key={req.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="px-3.5 py-2 text-slate-400 whitespace-nowrap">
                      {new Date(req.timestamp).toLocaleTimeString('pt-BR')}
                    </td>
                    <td className="px-3.5 py-2 font-mono font-semibold text-slate-200 whitespace-nowrap">
                      {req.method}
                    </td>
                    <td className="px-3.5 py-2 font-mono text-slate-300 truncate max-w-[260px]">
                      {req.resource}
                    </td>
                    <td className="px-3.5 py-2 text-right">
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold text-[11px] ${
                          req.status >= 400
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        }`}
                      >
                        {req.status}
                      </span>
                    </td>
                    <td className="px-3.5 py-2 text-right text-slate-400 whitespace-nowrap">
                      {req.durationMs}ms
                    </td>
                    <td
                      className={`px-3.5 py-2 text-right font-semibold whitespace-nowrap ${
                        isHeavy ? 'text-amber-400' : 'text-slate-200'
                      }`}
                    >
                      {formatBytes(req.bytes)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
