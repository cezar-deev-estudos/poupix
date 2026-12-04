'use client';

import React, { useMemo } from 'react';
import { Goal } from '@/types/finance';
import { X, Calendar, ReceiptText, Trash2, Wallet } from 'lucide-react';

interface GoalStatementModalProps {
  goal: Goal | null;
  onClose: () => void;
  onDeleteContribution: (goalId: string, contributionId: string) => void;
}

export const GoalStatementModal: React.FC<GoalStatementModalProps> = ({
  goal,
  onClose,
  onDeleteContribution,
}) => {
  const sortedContributions = useMemo(() => {
    if (!goal?.contributions) return [];
    return [...goal.contributions].sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [goal]);

  if (!goal) return null;

  const totalRegistered = sortedContributions.reduce((sum, item) => sum + item.amount, 0);

  const formatDateBR = (isoDate: string) => {
    if (!isoDate) return '-';
    const parts = isoDate.split('-');
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg max-h-[85vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold">
              <ReceiptText className="w-4 h-4 shrink-0" />
              <span>Extrato da Reserva</span>
            </div>
            <h3 className="text-base font-bold text-white truncate mt-0.5">{goal.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            title="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Resumo */}
        <div className="px-6 py-3 bg-slate-950/60 border-b border-slate-800/80 flex items-center justify-between text-xs">
          <div>
            <span className="text-slate-400 block">Total Guardado</span>
            <span className="text-base font-bold text-emerald-400 tabular-nums">
              R$ {goal.currentAmount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="text-right">
            <span className="text-slate-400 block">Lançamentos no Extrato</span>
            <span className="text-sm font-semibold text-slate-200 tabular-nums">
              {sortedContributions.length} {sortedContributions.length === 1 ? 'registro' : 'registros'}
              {sortedContributions.length > 0 && (
                <span className="text-slate-400 font-normal">
                  {' '}• R$ {totalRegistered.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                </span>
              )}
            </span>
          </div>
        </div>

        {/* Lista de Aportes */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {sortedContributions.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <ReceiptText className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-300 font-medium">Nenhum aporte registrado no extrato ainda</p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Os próximos valores adicionados em &quot;Guardar Dinheiro&quot; aparecerão aqui automaticamente com data e valor.
              </p>
            </div>
          ) : (
            sortedContributions.map(item => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-950/70 border border-slate-800/80 hover:border-slate-700 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <span className="inline-flex items-center gap-1 text-slate-400 tabular-nums">
                      <Calendar className="w-3.5 h-3.5 text-emerald-400/80" />
                      {formatDateBR(item.date)}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-slate-800/90 text-slate-300 border border-slate-700/70">
                      <Wallet className="w-2.5 h-2.5 text-slate-400" />
                      {item.accountName || 'Sem debitar conta'}
                    </span>
                  </div>
                  {item.note && (
                    <p className="text-xs text-slate-400 truncate">{item.note}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-sm font-semibold text-emerald-400 tabular-nums">
                    + R$ {item.amount.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteContribution(goal.id, item.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                    title="Remover este aporte do extrato"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
