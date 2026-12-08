'use client';

import React from 'react';
import { useFinance } from '@/context/FinanceContext';
import { formatCurrency } from '@/lib/utils';
import { BankBadge } from '@/components/accounts/BankBadge';
import { ArrowRight, Plus } from 'lucide-react';
import { ActiveTab } from '@/components/layout/Sidebar';

interface AccountsDashboardCardProps {
  onNavigateTab: (tab: ActiveTab) => void;
  onOpenNewTransaction?: (flow?: 'expense' | 'income' | 'creditCard' | 'transfer') => void;
}

export const AccountsDashboardCard: React.FC<AccountsDashboardCardProps> = ({
  onNavigateTab,
  onOpenNewTransaction,
}) => {
  const { accounts, isPrivacyMode, isReadOnly } = useFinance();

  const activeAccounts = accounts
    .filter(a => !a.isArchived && a.showInDashboardCard !== false)
    .sort((a, b) => (b.balance || 0) - (a.balance || 0));
  const totalAllAccounts = activeAccounts.reduce((sum, a) => sum + (a.balance || 0), 0);
  const totalInvestment = activeAccounts
    .filter(a => a.type === 'investment')
    .reduce((sum, a) => sum + (a.balance || 0), 0);
  const totalChecking = totalAllAccounts - totalInvestment;

  const displayVal = (val: number) => (isPrivacyMode ? 'R$ ••••••' : formatCurrency(val));

  const getTypeLabel = (type: string) => {
    switch (type) {
      case 'checking': return 'Conta Corrente';
      case 'investment': return 'Investimento';
      case 'savings': return 'Poupança';
      case 'wallet': return 'Dinheiro';
      case 'meal_voucher': return 'Vale Alimentação';
      default: return 'Outros';
    }
  };

  return (
    <div className="bg-slate-900/40 border border-slate-800/80 rounded-3xl p-6 shadow-xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-bold text-white text-base">Contas</h3>
          <p className="text-xs text-slate-400">Saldos individuais de todas as contas ativas</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigateTab('accounts')}
          className="flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 font-semibold transition-colors cursor-pointer"
        >
          Ver todas
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-3">
        {activeAccounts.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">Nenhuma conta cadastrada.</p>
        ) : (
          activeAccounts.map(acc => (
            <div
              key={acc.id}
              onClick={() => onNavigateTab('accounts')}
              className="flex items-center justify-between gap-3 p-2.5 -mx-2 rounded-2xl hover:bg-slate-800/40 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <BankBadge institution={acc.institution} name={acc.name} color={acc.color} size="sm" />
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-white truncate">{acc.name}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-md shrink-0 ${
                        acc.type === 'investment'
                          ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                          : acc.type === 'meal_voucher'
                            ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                            : 'bg-slate-800 text-slate-400 border border-slate-700/60'
                      }`}
                    >
                      {getTypeLabel(acc.type)}
                    </span>
                  </div>
                  <span
                    className={`text-xs font-semibold tabular-nums block ${
                      acc.balance >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {displayVal(acc.balance)}
                  </span>
                </div>
              </div>

              {!isReadOnly && onOpenNewTransaction && (
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onOpenNewTransaction('expense');
                  }}
                  className="w-7 h-7 rounded-full bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-400 hover:bg-purple-500/30 transition-colors cursor-pointer shrink-0"
                  title="Novo lançamento"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Rodapé Total de todas as contas listadas */}
      <div className="pt-3 border-t border-slate-800 space-y-1.5">
        {totalInvestment !== 0 && (
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Corrente: {displayVal(totalChecking)}</span>
            <span className="text-sky-400/90">Investimentos: {displayVal(totalInvestment)}</span>
          </div>
        )}
        <div className="flex items-center justify-between text-sm font-bold">
          <span className="text-slate-400">Total</span>
          <span className="text-white tabular-nums">{displayVal(totalAllAccounts)}</span>
        </div>
      </div>
    </div>
  );
};
