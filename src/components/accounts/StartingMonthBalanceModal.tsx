'use client';

import React, { useEffect, useState } from 'react';
import { Account } from '@/types/finance';
import { formatCurrency } from '@/lib/utils';
import { Flag, Minus, Plus, RotateCcw, X } from 'lucide-react';

interface StartingMonthBalanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: Account;
  monthLabel: string;
  year: number;
  currentStartingBalance: number;
  onSave: (newValue: number) => void;
}

export const StartingMonthBalanceModal: React.FC<StartingMonthBalanceModalProps> = ({
  isOpen,
  onClose,
  account,
  monthLabel,
  year,
  currentStartingBalance,
  onSave,
}) => {
  const [isNegative, setIsNegative] = useState<boolean>(currentStartingBalance < 0);
  const [amountInput, setAmountInput] = useState<string>('');

  useEffect(() => {
    if (isOpen) {
      setIsNegative(currentStartingBalance < 0);
      const absVal = Math.abs(currentStartingBalance);
      setAmountInput(absVal > 0 ? absVal.toFixed(2).replace('.', ',') : '');
    }
  }, [isOpen, currentStartingBalance]);

  if (!isOpen) return null;

  const parseValue = (): number => {
    const cleaned = amountInput.replace(/[^\d.,]/g, '').replace(',', '.');
    const num = parseFloat(cleaned);
    if (!Number.isFinite(num) || num === 0) return 0;
    const rounded = Number(Math.abs(num).toFixed(2));
    return isNegative ? -rounded : rounded;
  };

  const previewValue = parseValue();

  const handleInputChange = (raw: string) => {
    if (raw.includes('-')) {
      setIsNegative(true);
    } else if (raw.includes('+')) {
      setIsNegative(false);
    }
    const sanitized = raw.replace(/[^\d.,]/g, '');
    setAmountInput(sanitized);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(previewValue);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-[#18181b] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
              <Flag className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Iniciando o Mês</h3>
              <p className="text-xs text-slate-400">
                {account.name} · {monthLabel} {year}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          Defina o valor com que a conta inicia este mês (positivo, negativo ou R$ 0,00). Ele aparecerá como abertura no extrato e será somado ao saldo do mês.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Seletor de Sinal (+ / -) */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setIsNegative(false)}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border text-xs font-semibold transition-all cursor-pointer ${
                !isNegative
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300 shadow-sm'
                  : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Plus className="w-4 h-4" />
              <span>Saldo Positivo</span>
            </button>
            <button
              type="button"
              onClick={() => setIsNegative(true)}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-2xl border text-xs font-semibold transition-all cursor-pointer ${
                isNegative
                  ? 'bg-rose-500/15 border-rose-500/50 text-rose-300 shadow-sm'
                  : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <Minus className="w-4 h-4" />
              <span>Saldo Negativo</span>
            </button>
          </div>

          {/* Campo de Valor */}
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Valor de Abertura (R$)
            </label>
            <div className="relative">
              <span
                className={`absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold ${
                  isNegative ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {isNegative ? '- R$' : '+ R$'}
              </span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                value={amountInput}
                onChange={(e) => handleInputChange(e.target.value)}
                autoFocus
                className="w-full bg-slate-950 border border-slate-700/80 focus:border-indigo-500 rounded-2xl pl-16 pr-4 py-3 text-base font-bold text-white outline-none transition-colors"
              />
            </div>
          </div>

          {/* Preview do Valor Aplicado */}
          <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-slate-900/80 border border-slate-800 text-xs">
            <span className="text-slate-400">Valor inicial aplicado ao extrato:</span>
            <span
              className={`text-sm font-bold ${
                previewValue > 0
                  ? 'text-emerald-400'
                  : previewValue < 0
                    ? 'text-rose-400'
                    : 'text-slate-300'
              }`}
            >
              {previewValue > 0 ? `+ ${formatCurrency(previewValue)}` : formatCurrency(previewValue)}
            </span>
          </div>

          {/* Ações */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setIsNegative(false);
                setAmountInput('');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-xs font-medium text-slate-300 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Zerar</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-300 transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors cursor-pointer shadow-lg shadow-emerald-500/20"
              >
                Salvar
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
