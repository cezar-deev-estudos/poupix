'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { useFinance } from '@/context/FinanceContext';
import {
  ReadOnlyViewer,
  listReadOnlyViewers,
  addReadOnlyViewerByEmail,
  toggleReadOnlyViewer,
  removeReadOnlyViewer,
} from '@/lib/supabase/readOnlyViewerService';
import { Eye, Plus, Trash2, ShieldCheck, Loader2, Mail, AlertCircle, CheckCircle2 } from 'lucide-react';

export const ReadOnlyAccessCard: React.FC = () => {
  const { userId, isReadOnly } = useFinance();
  const [viewers, setViewers] = useState<ReadOnlyViewer[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadViewers = useCallback(async () => {
    if (!userId || isReadOnly) return;
    setLoading(true);
    try {
      const list = await listReadOnlyViewers(userId);
      setViewers(list);
    } finally {
      setLoading(false);
    }
  }, [userId, isReadOnly]);

  useEffect(() => {
    loadViewers();
  }, [loadViewers]);

  if (isReadOnly || !userId) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = emailInput.trim().toLowerCase();
    if (!cleaned || !cleaned.includes('@')) {
      setFeedback({ type: 'error', text: 'Digite um e-mail válido.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await addReadOnlyViewerByEmail(cleaned);
      if (!res.ok) {
        setFeedback({ type: 'error', text: res.error || 'Não foi possível autorizar este e-mail.' });
        return;
      }
      setEmailInput('');
      setFeedback({ type: 'success', text: `Acesso somente leitura habilitado para ${cleaned}.` });
      await loadViewers();
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (viewer: ReadOnlyViewer) => {
    const nextState = !viewer.isActive;
    setViewers(prev => prev.map(v => (v.id === viewer.id ? { ...v, isActive: nextState } : v)));
    const ok = await toggleReadOnlyViewer(viewer.id, nextState);
    if (!ok) {
      setViewers(prev => prev.map(v => (v.id === viewer.id ? { ...v, isActive: !nextState } : v)));
      setFeedback({ type: 'error', text: 'Falha ao atualizar status no Supabase.' });
    }
  };

  const handleRemove = async (viewer: ReadOnlyViewer) => {
    setViewers(prev => prev.filter(v => v.id !== viewer.id));
    const ok = await removeReadOnlyViewer(viewer.id);
    if (!ok) {
      await loadViewers();
      setFeedback({ type: 'error', text: 'Falha ao remover acesso no Supabase.' });
    }
  };

  return (
    <div className="bg-slate-900/70 border border-sky-500/20 rounded-3xl p-6 space-y-5 shadow-xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sky-400 text-xs font-semibold uppercase tracking-wider">
            <Eye className="w-4 h-4" />
            <span>Acesso Somente Leitura (Assistente de IA / Consulta)</span>
          </div>
          <h3 className="text-lg font-bold text-white">Gerenciar Visualizadores Autorizados</h3>
          <p className="text-xs text-slate-400 max-w-2xl">
            Autorize um e-mail (ex: assistente de IA como Muse) para consultar seus saldos, transações e relatórios.
            Edições e exclusões ficam 100% bloqueadas no banco de dados (RLS).
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-950/60 border border-sky-500/30 text-sky-300 text-xs font-medium shrink-0 self-start">
          <ShieldCheck className="w-4 h-4 text-sky-400" />
          <span>Proteção RLS Ativa</span>
        </div>
      </div>

      {/* Formulário para adicionar e-mail */}
      <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="email"
            required
            placeholder="E-mail da conta do assistente (ex: muse@seuemail.com)"
            value={emailInput}
            onChange={e => setEmailInput(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-xs transition-colors cursor-pointer shrink-0"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
          <span>Autorizar Consulta</span>
        </button>
      </form>

      {feedback && (
        <div
          className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs border ${
            feedback.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-950/40 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Lista de visualizadores */}
      <div className="space-y-2">
        {loading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            <span>Carregando acessos autorizados...</span>
          </div>
        ) : viewers.length === 0 ? (
          <div className="py-6 px-4 rounded-2xl bg-slate-950/50 border border-slate-800/80 text-center text-xs text-slate-400">
            Nenhum assistente ou usuário somente leitura autorizado ainda.
          </div>
        ) : (
          viewers.map(viewer => (
            <div
              key={viewer.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800/80"
            >
              <div className="min-w-0 flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    viewer.isActive
                      ? 'bg-sky-500/15 text-sky-400 border border-sky-500/30'
                      : 'bg-slate-800 text-slate-500 border border-slate-700'
                  }`}
                >
                  <Eye className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-white truncate">{viewer.viewerEmail || viewer.viewerId}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                        viewer.isActive
                          ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}
                    >
                      {viewer.isActive ? 'Habilitado' : 'Desabilitado'}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500 block">Somente Leitura (SELECT)</span>
                </div>
              </div>

              <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggle(viewer)}
                  className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer ${
                    viewer.isActive ? 'bg-emerald-500' : 'bg-slate-700'
                  }`}
                  title={viewer.isActive ? 'Desabilitar acesso' : 'Habilitar acesso'}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                      viewer.isActive ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>

                <button
                  type="button"
                  onClick={() => handleRemove(viewer)}
                  className="p-2 rounded-xl text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                  title="Remover acesso definitivamente"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
