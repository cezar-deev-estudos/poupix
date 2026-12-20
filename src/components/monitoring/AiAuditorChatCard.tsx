'use client';

import React, { useMemo, useState } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { runMonthlyFinancialAudit } from '@/lib/financialAuditor';
import { calculateAccountMonthlyBalance } from '@/lib/accountBalance';
import { getTransactionInvoicePeriod, isSameId } from '@/lib/invoiceHelpers';
import { Bot, Send, Loader2, Trash2, Sparkles, AlertCircle } from 'lucide-react';
import { SimpleMarkdown } from './SimpleMarkdown';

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

const QUICK_PROMPTS = [
  'Explique os alertas encontrados pela auditoria deste mês e o que devo revisar.',
  'Meu saldo real no Itaú é R$ 0,00. Onde está a diferença em relação ao Poupix?',
  'Quais são os 5 maiores gastos deste mês e há algum valor fora do padrão?',
];

export const AiAuditorChatCard: React.FC = () => {
  const {
    transactions,
    accounts,
    creditCards,
    categories,
    selectedMonth,
    selectedYear,
  } = useFinance();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const periodKey = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`;

  // Monta o contexto compactado do mês para envio seguro e econômico em tokens
  const compactContext = useMemo(() => {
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
  }, [transactions, accounts, creditCards, categories, selectedYear, selectedMonth, periodKey]);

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
    } catch (err: any) {
      setErrorMsg(err?.message || 'Erro de conexão ao consultar o Agente de IA.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="bg-slate-900/70 border border-slate-800/80 rounded-2xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
            <Bot className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              Agente Investigador de IA (Gemini)
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-indigo-300">
                Nível 2 • {periodKey}
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Pergunte em linguagem natural sobre diferenças de saldo, duplicidades ou gastos do mês ({compactContext.transactions.length} lançamentos no contexto).
            </p>
          </div>
        </div>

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

      {/* Perguntas rápidas */}
      {messages.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {QUICK_PROMPTS.map((prompt, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                if (prompt.includes('R$ 0,00')) {
                  setInput(prompt);
                } else {
                  handleSend(prompt);
                }
              }}
              className="text-left text-[11px] px-3 py-1.5 rounded-xl bg-slate-950/70 hover:bg-indigo-950/40 border border-slate-800 hover:border-indigo-500/40 text-slate-300 hover:text-indigo-200 transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <Sparkles className="w-3 h-3 text-indigo-400 shrink-0" />
              <span>{prompt}</span>
            </button>
          ))}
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
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder='Ex: "Meu saldo real no Itaú é R$ 2.053,81, ache a diferença..."'
          disabled={isLoading}
          className="flex-1 bg-slate-950 border border-slate-800 focus:border-indigo-500 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 outline-none transition-colors"
        />
        <button
          type="submit"
          disabled={isLoading || !input.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
        >
          {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>Investigar</span>
        </button>
      </form>
    </div>
  );
};
