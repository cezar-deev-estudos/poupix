'use client';

import React, { useEffect, useState } from 'react';
import { Bot, X } from 'lucide-react';
import { AiAuditorChatCard } from './AiAuditorChatCard';

export const FloatingAiAssistant: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  return (
    <>
      {/* Botão flutuante discreto (Desktop e Mobile) */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => setIsOpen(true)}
          title="Abrir Agente Investigador de IA (Gemini)"
          aria-label="Abrir Agente Investigador de IA"
          className="fixed bottom-24 right-4 md:bottom-6 md:right-6 z-40 w-12 h-12 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-950/60 border border-indigo-400/30 flex items-center justify-center transition-all hover:scale-105 active:scale-95 cursor-pointer"
        >
          <Bot className="w-5 h-5" />
        </button>
      )}

      {/* Drawer flutuante sobre a tela atual (mantém histórico montado ao abrir/fechar) */}
      <div
        className={`fixed inset-0 z-50 transition-opacity duration-200 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        aria-hidden={!isOpen}
      >
        <div
          className="absolute inset-0 bg-slate-950/60 backdrop-blur-[2px]"
          onClick={() => setIsOpen(false)}
        />
        <div
          className={`absolute top-0 right-0 h-full w-full sm:w-[540px] max-w-full bg-slate-950 border-l border-slate-800 shadow-2xl flex flex-col transition-transform duration-200 ${
            isOpen ? 'translate-x-0' : 'translate-x-full'
          }`}
        >
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800/80 shrink-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Bot className="w-4 h-4 text-indigo-400" />
              <span>Assistente IA • Poupix PRO</span>
            </div>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              title="Fechar (Esc)"
              aria-label="Fechar assistente de IA"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4">
            <AiAuditorChatCard />
          </div>
        </div>
      </div>
    </>
  );
};
