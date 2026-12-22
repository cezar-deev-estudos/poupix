'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { runAnnualFinancialAudit, runMonthlyFinancialAudit } from '@/lib/financialAuditor';
import { calculateAccountMonthlyBalance } from '@/lib/accountBalance';
import { getTransactionInvoicePeriod, isSameId } from '@/lib/invoiceHelpers';
import { Bot, Send, Loader2, Trash2, AlertCircle, History, X } from 'lucide-react';
import { SimpleMarkdown } from './SimpleMarkdown';
import {
  AiUsageLogEntry,
  deleteAiSearch,
  fetchRecentAiSearches,
  logAiUsage,
} from '@/lib/supabase/aiUsageService';

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  tokens?: {
    promptTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
}

export const AiAuditorChatCard: React.FC = () => {
  const {
    transactions,
    accounts,
    creditCards,
    categories,
    selectedMonth,
    selectedYear,
    userId,
  } = useFinance();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [recentSearches, setRecentSearches] = useState<AiUsageLogEntry[]>([]);
  const [input, setInput] = useState('');
  const [scope, setScope] = useState<'all' | 'month' | 'year'>('all');
  const [targetYear, setTargetYear] = useState<number>(selectedYear);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const loadRecent = () => {
      fetchRecentAiSearches(5).then(list => {
        if (mounted) setRecentSearches(list);
      });
    };
    loadRecent();
    window.addEventListener('poupix:ai-usage-updated', loadRecent);
    return () => {
      mounted = false;
      window.removeEventListener('poupix:ai-usage-updated', loadRecent);
    };
  }, []);

  const periodKey =
    scope === 'all'
      ? 'Todos os períodos'
      : scope === 'year'
      ? String(targetYear)
      : `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`;

  const availableYears = useMemo(() => {
    const years = new Set<number>([selectedYear, selectedYear + 1]);
    transactions.forEach(t => {
      const y = Number((t.invoiceDate || t.date || '').slice(0, 4));
      if (y >= 2020 && y <= 2100) years.add(y);
    });
    return Array.from(years).sort((a, b) => a - b);
  }, [transactions, selectedYear]);

  // Monta o contexto compactado (todos, mensal ou anual) para envio seguro e econômico em tokens
  const compactContext = useMemo(() => {
    if (scope === 'all') {
      const accountsSummary = accounts
        .filter(a => !a.isArchived)
        .map(acc => {
          const res = calculateAccountMonthlyBalance(acc, transactions, selectedYear, selectedMonth);
          return {
            name: acc.name,
            type: acc.type,
            balance: Number(res.currentBalance.toFixed(2)),
          };
        });

      const monthMap = new Map<string, { month: string; income: number; expense: number; investment: number; txCount: number }>();
      const yearMap = new Map<number, { year: number; income: number; expense: number; investment: number; txCount: number }>();
      const catTotals = new Map<string, { name: string; type: string; total: number }>();

      transactions.forEach(tx => {
        if (tx.ignoreInTotals || tx.type === 'transfer') return;
        if (/^Pagamento de Fatura\s*-\s*/i.test(tx.description || '')) return;

        let y = 0;
        let mKey = '';
        if (tx.creditCardId) {
          const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
          const p = getTransactionInvoicePeriod(tx, card);
          y = p.year;
          mKey = `${p.year}-${String(p.month + 1).padStart(2, '0')}`;
        } else if (tx.date) {
          y = Number(tx.date.slice(0, 4));
          mKey = tx.date.slice(0, 7);
        }
        if (!y || !mKey) return;

        const amt = Number(tx.amount) || 0;
        const cat = categories.find(c => c.id === tx.categoryId);
        const catType = tx.type === 'income' ? 'income' : cat?.type === 'investment' ? 'investment' : 'expense';

        const mEntry = monthMap.get(mKey) || { month: mKey, income: 0, expense: 0, investment: 0, txCount: 0 };
        mEntry.txCount++;
        if (catType === 'income') mEntry.income += amt;
        else if (catType === 'investment') mEntry.investment += amt;
        else mEntry.expense += amt;
        monthMap.set(mKey, mEntry);

        const yEntry = yearMap.get(y) || { year: y, income: 0, expense: 0, investment: 0, txCount: 0 };
        yEntry.txCount++;
        if (catType === 'income') yEntry.income += amt;
        else if (catType === 'investment') yEntry.investment += amt;
        else yEntry.expense += amt;
        yearMap.set(y, yEntry);

        const catName = cat?.name || 'Geral';
        const cKey = `${catType}:${catName}`;
        const cEntry = catTotals.get(cKey) || { name: catName, type: catType, total: 0 };
        cEntry.total += amt;
        catTotals.set(cKey, cEntry);
      });

      const yearlySummary = Array.from(yearMap.values())
        .sort((a, b) => a.year - b.year)
        .map(y => ({
          ...y,
          income: Number(y.income.toFixed(2)),
          expense: Number(y.expense.toFixed(2)),
          investment: Number(y.investment.toFixed(2)),
          balance: Number((y.income - y.expense - y.investment).toFixed(2)),
        }));

      const monthlySummary = Array.from(monthMap.values())
        .sort((a, b) => a.month.localeCompare(b.month))
        .map(m => ({
          ...m,
          income: Number(m.income.toFixed(2)),
          expense: Number(m.expense.toFixed(2)),
          investment: Number(m.investment.toFixed(2)),
          balance: Number((m.income - m.expense - m.investment).toFixed(2)),
        }));

      const categoriesAnnualSummary = Array.from(catTotals.values())
        .map(c => ({ ...c, total: Number(c.total.toFixed(2)) }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 35);

      const allFindings = availableYears.flatMap(y =>
        runAnnualFinancialAudit({ transactions, accounts, creditCards, categories, year: y }).findings
      );

      return {
        mode: 'all' as const,
        periodKey: 'Todos os períodos',
        accountsSummary,
        yearlySummary,
        monthlySummary,
        categoriesAnnualSummary,
        auditStatus: allFindings.length > 0 ? 'warning' : 'ok',
        auditFindings: allFindings.slice(0, 30).map(f => ({
          title: f.title,
          description: f.description,
          amount: f.amount,
          date: f.date,
        })),
      };
    }

    if (scope === 'year') {
      const annualAudit = runAnnualFinancialAudit({
        transactions,
        accounts,
        creditCards,
        categories,
        year: targetYear,
      });

      const monthlySummary = Array.from({ length: 12 }, (_, m) => {
        const key = `${targetYear}-${String(m + 1).padStart(2, '0')}`;
        let income = 0;
        let expense = 0;
        let investment = 0;
        let txCount = 0;

        transactions.forEach(tx => {
          if (tx.ignoreInTotals || tx.type === 'transfer') return;
          if (/^Pagamento de Fatura\s*-\s*/i.test(tx.description || '')) return;
          const inMonth = tx.creditCardId
            ? (() => {
                const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
                const p = getTransactionInvoicePeriod(tx, card);
                return p.year === targetYear && p.month === m;
              })()
            : Boolean(tx.date && tx.date.startsWith(key));
          if (!inMonth) return;

          txCount++;
          const amt = Number(tx.amount) || 0;
          const cat = categories.find(c => c.id === tx.categoryId);
          if (tx.type === 'income') income += amt;
          else if (cat?.type === 'investment') investment += amt;
          else expense += amt;
        });

        return {
          month: key,
          income: Number(income.toFixed(2)),
          expense: Number(expense.toFixed(2)),
          investment: Number(investment.toFixed(2)),
          balance: Number((income - expense - investment).toFixed(2)),
          txCount,
        };
      });

      const catTotals = new Map<string, { name: string; type: string; total: number }>();
      transactions.forEach(tx => {
        if (tx.ignoreInTotals || tx.type === 'transfer') return;
        if (/^Pagamento de Fatura\s*-\s*/i.test(tx.description || '')) return;
        const txYear = tx.creditCardId
          ? getTransactionInvoicePeriod(tx, creditCards.find(c => isSameId(c.id, tx.creditCardId))).year
          : Number((tx.date || '').slice(0, 4));
        if (txYear !== targetYear) return;

        const cat = categories.find(c => c.id === tx.categoryId);
        const catName = cat?.name || 'Geral';
        const catType = tx.type === 'income' ? 'income' : cat?.type === 'investment' ? 'investment' : 'expense';
        const key = `${catType}:${catName}`;
        const prev = catTotals.get(key) || { name: catName, type: catType, total: 0 };
        prev.total += Number(tx.amount) || 0;
        catTotals.set(key, prev);
      });

      const categoriesAnnualSummary = Array.from(catTotals.values())
        .map(c => ({ ...c, total: Number(c.total.toFixed(2)) }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 30);

      return {
        mode: 'annual' as const,
        periodKey: String(targetYear),
        totalTransactionsChecked: annualAudit.totalTransactionsChecked,
        monthlySummary,
        categoriesAnnualSummary,
        auditStatus: annualAudit.status,
        auditFindings: annualAudit.findings.map(f => ({
          title: f.title,
          description: f.description,
          amount: f.amount,
          date: f.date,
        })),
      };
    }

    const audit = runMonthlyFinancialAudit({
      transactions,
      accounts,
      creditCards,
      categories,
      year: selectedYear,
      month: selectedMonth,
    });

    const accountsSummary = accounts
      .filter(a => !a.isArchived)
      .map(acc => {
        const res = calculateAccountMonthlyBalance(acc, transactions, selectedYear, selectedMonth);
        return {
          name: acc.name,
          type: acc.type,
          balance: Number(res.currentBalance.toFixed(2)),
        };
      });

    const monthTxs = transactions
      .filter(tx => {
        if (tx.ignoreInTotals) return false;
        if (tx.creditCardId) {
          const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
          const p = getTransactionInvoicePeriod(tx, card);
          return p.year === selectedYear && p.month === selectedMonth;
        }
        return Boolean(tx.date && tx.date.startsWith(periodKey));
      })
      .map(tx => {
        const acc = accounts.find(a => isSameId(a.id, tx.accountId));
        const card = creditCards.find(c => isSameId(c.id, tx.creditCardId));
        const cat = categories.find(c => c.id === tx.categoryId);
        return {
          date: tx.date,
          desc: tx.description,
          amount: Number(tx.amount),
          type: tx.type,
          paid: Boolean(tx.paid),
          origin: card ? `Cartão ${card.name}` : acc?.name || 'Sem conta',
          category: cat?.name || 'Geral',
          notes: tx.notes ? tx.notes.slice(0, 60) : undefined,
        };
      });

    return {
      mode: 'monthly' as const,
      periodKey,
      accountsSummary,
      auditStatus: audit.status,
      auditFindings: audit.findings.map(f => ({
        title: f.title,
        description: f.description,
        amount: f.amount,
        date: f.date,
      })),
      transactions: monthTxs,
    };
  }, [transactions, accounts, creditCards, categories, selectedYear, selectedMonth, periodKey, scope, targetYear, availableYears]);

  const handleSend = async (customQuestion?: string) => {
    const q = (customQuestion ?? input).trim();
    if (!q || isLoading) return;

    setErrorMsg(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: q,
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!customQuestion) setInput('');
    setIsLoading(true);

    try {
      const res = await fetch('/api/ai-auditor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          history: messages.slice(-6).map(m => ({ role: m.role, text: m.text })),
          context: compactContext,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error || 'Não foi possível consultar o Agente de IA.');
        return;
      }

      const aiMsg: ChatMessage = {
        id: `m-${Date.now()}`,
        role: 'model',
        text: data.answer,
        tokens: data.usage,
      };
      setMessages(prev => [...prev, aiMsg]);

      if (userId) {
        logAiUsage({
          userId,
          model: data.model || 'gemini-3.5-flash-lite',
          scope,
          promptTokens: data.usage?.promptTokens || 0,
          outputTokens: data.usage?.outputTokens || 0,
          totalTokens: data.usage?.totalTokens || 0,
          question: q,
          answer: data.answer,
        }).then(() => {
          window.dispatchEvent(new Event('poupix:ai-usage-updated'));
        });
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro de conexão ao consultar o Agente de IA.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="bg-slate-900/70 border border-slate-800/80 rounded-2xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-white">
            Agente AI Poupix
          </h3>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="inline-flex items-center rounded-xl bg-slate-950 border border-slate-800 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setScope('all')}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                scope === 'all' ? 'bg-indigo-600/30 text-indigo-200 font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setScope('month')}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                scope === 'month' ? 'bg-indigo-600/30 text-indigo-200 font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Mês
            </button>
            <button
              type="button"
              onClick={() => setScope('year')}
              className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                scope === 'year' ? 'bg-indigo-600/30 text-indigo-200 font-medium' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Ano Inteiro
            </button>
          </div>
          {scope === 'year' && (
            <select
              value={targetYear}
              onChange={e => setTargetYear(Number(e.target.value))}
              className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-white outline-none focus:border-indigo-500 cursor-pointer"
              aria-label="Ano da análise de IA"
            >
              {availableYears.map(y => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([]);
                setErrorMsg(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white text-xs transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpar</span>
            </button>
          )}
        </div>
      </div>

      {/* Últimas pesquisas salvas no Supabase */}
      {messages.length === 0 && recentSearches.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <History className="w-3 h-3 text-indigo-400" />
            <span>Últimas pesquisas</span>
          </div>
          <div className="space-y-1">
            {recentSearches.map(item => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-950/70 hover:bg-indigo-950/35 border border-slate-800 hover:border-indigo-500/40 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (!item.question) return;
                    setMessages([
                      { id: `u-${item.id}`, role: 'user', text: item.question },
                      {
                        id: `m-${item.id}`,
                        role: 'model',
                        text: item.answer || '',
                        tokens: item.totalTokens
                          ? {
                              promptTokens: item.promptTokens,
                              outputTokens: item.outputTokens,
                              totalTokens: item.totalTokens,
                            }
                          : undefined,
                      },
                    ]);
                  }}
                  className="flex-1 text-left text-[11px] text-slate-300 hover:text-indigo-200 truncate cursor-pointer"
                  title={item.question}
                >
                  {item.question}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteAiSearch(item.id);
                    setRecentSearches(prev => prev.filter(s => s.id !== item.id));
                  }}
                  className="p-1 text-slate-500 hover:text-rose-400 transition-colors cursor-pointer shrink-0"
                  title="Remover do histórico"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Histórico do Chat */}
      {messages.length > 0 && (
        <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
          {messages.map(msg => (
            <div
              key={msg.id}
              className={`p-3 rounded-xl text-xs leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-indigo-950/40 border border-indigo-500/30 text-indigo-100 ml-8 whitespace-pre-wrap'
                  : 'bg-slate-950/80 border border-slate-800 text-slate-200 mr-4'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5 text-[10px] text-slate-400">
                <span className="font-semibold">
                  {msg.role === 'user' ? 'Você' : 'Agente Poupix (Gemini)'}
                </span>
                {msg.tokens && msg.tokens.totalTokens > 0 && (
                  <span className="text-slate-500 tabular-nums">
                    {msg.tokens.totalTokens.toLocaleString('pt-BR')} tokens ({msg.tokens.promptTokens} entrada / {msg.tokens.outputTokens} saída)
                  </span>
                )}
              </div>
              {msg.role === 'model' ? <SimpleMarkdown content={msg.text} /> : <div>{msg.text}</div>}
            </div>
          ))}
          {isLoading && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
              <span>Analisando lançamentos de {periodKey}...</span>
            </div>
          )}
        </div>
      )}

      {/* Erro / Aviso de chave */}
      {errorMsg && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-950/35 border border-rose-500/35 text-xs text-rose-200">
          <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Campo de Pergunta */}
      <form
        onSubmit={e => {
          e.preventDefault();
          handleSend();
        }}
        className="flex flex-col gap-2"
      >
        <textarea
          rows={3}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSend();
            }
          }}
          placeholder='Ex: "Meu saldo real no Itaú é R$ 2.053,81, ache a diferença..."'
          disabled={isLoading}
          className="w-full bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none transition-colors resize-none leading-relaxed"
        />
        <button
          type="submit"
          disabled={isLoading || !input.trim()}
          className="w-full sm:w-auto sm:self-end inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
        >
          {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Investigar</span>
        </button>
      </form>
    </div>
  );
};
