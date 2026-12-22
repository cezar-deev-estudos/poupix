'use client';

import React from 'react';
import { PoupixLogo } from '../ui/PoupixLogo';
import {
  X,
  LayoutGrid,
  CreditCard,
  Wallet,
  PieChart,
  Tag as TagIcon,
  RefreshCw,
  ShieldCheck,
  ArrowLeftRight,
  Users,
  Settings,
  UploadCloud,
  CloudDownload,
  Check,
  Loader2,
  Eye,
  EyeOff,
  Sun,
  Moon,
  LogOut,
  Sparkles,
  KeyRound,
  Activity,
} from 'lucide-react';
import { ActiveTab } from './Sidebar';
import { useFinance } from '@/context/FinanceContext';
import { useAuth } from '@/context/AuthContext';

interface MobileMoreDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onOpenImporter: () => void;
}

export const MobileMoreDrawer: React.FC<MobileMoreDrawerProps> = ({
  isOpen,
  onClose,
  activeTab,
  onSelectTab,
  onOpenImporter,
}) => {
  const { isPrivacyMode, togglePrivacyMode, theme, toggleTheme, currentUser, refreshFromCloud } = useFinance();
  const { user, isDemoMode, signOut, exitDemoMode } = useAuth();
  const [isDownloading, setIsDownloading] = React.useState(false);
  const [downloadSuccess, setDownloadSuccess] = React.useState(false);

  if (!isOpen) return null;

  const handleSelect = (tab: ActiveTab) => {
    onSelectTab(tab);
    onClose();
  };

  const handleLogout = async () => {
    onClose();
    if (isDemoMode) {
      exitDemoMode();
    } else {
      await signOut();
    }
  };

  const menuItems: { id: ActiveTab; label: string; icon: React.ReactNode; color: string; desc: string }[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutGrid className="w-5 h-5 text-emerald-400" />,
      color: 'bg-emerald-500/10 border-emerald-500/20',
      desc: 'Visão geral, saldos e resumo do mês',
    },
    {
      id: 'transactions',
      label: 'Transações',
      icon: <ArrowLeftRight className="w-5 h-5 text-slate-300" />,
      color: 'bg-slate-800/60 border-slate-700/60',
      desc: 'Extrato completo de receitas e despesas',
    },
    {
      id: 'cards',
      label: 'Cartões de Crédito',
      icon: <CreditCard className="w-5 h-5 text-cyan-400" />,
      color: 'bg-cyan-500/10 border-cyan-500/20',
      desc: 'Faturas, limites e vencimentos',
    },
    {
      id: 'accounts',
      label: 'Contas',
      icon: <Wallet className="w-5 h-5 text-emerald-400" />,
      color: 'bg-emerald-500/10 border-emerald-500/20',
      desc: 'Bancos, saldos e transferências',
    },
    {
      id: 'budgets',
      label: 'Planejamento',
      icon: <PieChart className="w-5 h-5 text-amber-400" />,
      color: 'bg-amber-500/10 border-amber-500/20',
      desc: 'Orçamentos, metas de gastos e nano-categorias',
    },
    {
      id: 'goals',
      label: 'Metas & Sonhos',
      icon: <Sparkles className="w-5 h-5 text-emerald-400" />,
      color: 'bg-emerald-500/10 border-emerald-500/20',
      desc: 'Reservas, objetivos e extrato de aportes',
    },
    {
      id: 'tags',
      label: 'Tags & Etiquetas',
      icon: <TagIcon className="w-5 h-5 text-amber-400" />,
      color: 'bg-amber-500/10 border-amber-500/20',
      desc: 'Gerenciar marcadores de lançamentos',
    },
    {
      id: 'projections',
      label: 'Projeção Futura',
      icon: <RefreshCw className="w-5 h-5 text-indigo-400" />,
      color: 'bg-indigo-500/10 border-indigo-500/20',
      desc: 'Fluxo de caixa projetado nos próximos meses',
    },
    {
      id: 'openfinance',
      label: 'Open Finance',
      icon: <ShieldCheck className="w-5 h-5 text-purple-400" />,
      color: 'bg-purple-500/10 border-purple-500/20',
      desc: 'Conexões bancárias automáticas',
    },
    {
      id: 'reports',
      label: 'Relatórios',
      icon: <ArrowLeftRight className="w-5 h-5 text-teal-400" />,
      color: 'bg-teal-500/10 border-teal-500/20',
      desc: 'Exportação completa de dados e relatórios',
    },
    {
      id: 'vault',
      label: 'Cofre de Senhas',
      icon: <KeyRound className="w-5 h-5 text-emerald-400" />,
      color: 'bg-emerald-500/10 border-emerald-500/20',
      desc: 'Senhas, bancos, cartões e acessos seguros',
    },
    {
      id: 'users',
      label: 'Usuários & Perfis',
      icon: <Users className="w-5 h-5 text-blue-400" />,
      color: 'bg-blue-500/10 border-blue-500/20',
      desc: 'Gerenciar membros da família e acessos',
    },
    {
      id: 'monitoring',
      label: 'Monitoramento',
      icon: <Activity className="w-5 h-5 text-sky-400" />,
      color: 'bg-sky-500/10 border-sky-500/20',
      desc: 'Auditor automático, IA e raio-X do Supabase',
    },
    {
      id: 'settings',
      label: 'Configurações & Backup',
      icon: <Settings className="w-5 h-5 text-slate-400" />,
      color: 'bg-slate-800/40 border-slate-700/40',
      desc: 'Supabase, exportação JSON e preferências',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/80 backdrop-blur-md animate-fadeIn md:hidden">
      <div
        className="bg-[#181d28] border-t border-slate-800 rounded-t-3xl p-5 shadow-2xl max-h-[85vh] overflow-y-auto space-y-5 animate-slideUp"
      >
        {/* Barra Superior / Puxador e Botão Fechar */}
        <div className="flex items-center justify-between pb-2 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-500/20 border border-teal-500/30 flex items-center justify-center text-[#32BCAD]">
              <PoupixLogo className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Mais Opções</h3>
              <p className="text-[11px] text-slate-400">Acesse todos os recursos do Poupix PRO</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Atalhos Rápidos (Importar, Privacidade, Tema) */}
        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={async () => {
              if (isDownloading) return;
              setIsDownloading(true);
              setDownloadSuccess(false);
              try {
                await refreshFromCloud();
                setDownloadSuccess(true);
                setTimeout(() => {
                  setDownloadSuccess(false);
                  onClose();
                }, 1500);
              } catch (e) {
                console.error('Falha ao baixar da nuvem:', e);
              } finally {
                setIsDownloading(false);
              }
            }}
            disabled={isDownloading}
            className={`p-3 rounded-2xl border flex flex-col items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60 ${
              downloadSuccess
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                : 'bg-slate-900 border-slate-800 text-slate-300 hover:text-white hover:border-emerald-500/40'
            }`}
          >
            {isDownloading ? (
              <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
            ) : downloadSuccess ? (
              <Check className="w-5 h-5 text-emerald-400" />
            ) : (
              <CloudDownload className="w-5 h-5 text-emerald-400" />
            )}
            <span className="text-[10px] font-semibold text-center">
              {isDownloading ? 'Baixando...' : downloadSuccess ? 'Atualizado!' : 'Baixar da Nuvem'}
            </span>
          </button>

          <button
            type="button"
            onClick={togglePrivacyMode}
            className="p-3 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col items-center gap-1.5 text-slate-300 hover:text-white hover:border-emerald-500/40 transition-all cursor-pointer"
          >
            {isPrivacyMode ? (
              <EyeOff className="w-5 h-5 text-emerald-400" />
            ) : (
              <Eye className="w-5 h-5 text-slate-400" />
            )}
            <span className="text-[10px] font-semibold text-center">
              {isPrivacyMode ? 'Privacidade: ON' : 'Privacidade: OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="p-3 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col items-center gap-1.5 text-slate-300 hover:text-white hover:border-emerald-500/40 transition-all cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="w-5 h-5 text-amber-400" />
            ) : (
              <Moon className="w-5 h-5 text-indigo-400" />
            )}
            <span className="text-[10px] font-semibold text-center">
              {theme === 'dark' ? 'Modo Escuro' : 'Modo Claro'}
            </span>
          </button>
        </div>

        {/* Lista Completa de Módulos */}
        <div className="space-y-2 pt-1">
          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider px-1 block">
            Módulos do Sistema
          </span>

          <div className="grid grid-cols-1 gap-2">
            {menuItems.map(item => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    isActive
                      ? 'bg-purple-500/15 border-purple-500/50 text-white shadow-sm'
                      : 'bg-slate-900/80 border-slate-800/80 text-slate-300 hover:bg-slate-850 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${item.color}`}
                    >
                      {item.icon}
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-white block truncate">{item.label}</span>
                      <span className="text-[10px] text-slate-400 block truncate">{item.desc}</span>
                    </div>
                  </div>

                  <span className="text-slate-500 text-xs font-bold pr-1">➔</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Perfil & Logout no Rodapé do Drawer */}
        <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-xs font-black text-emerald-400 shrink-0">
              {isDemoMode ? '🎭' : (user?.email?.[0] || currentUser.name[0] || 'U').toUpperCase()}
            </div>
            <div className="min-w-0">
              <span className="text-xs font-bold text-white block truncate">
                {isDemoMode ? 'Modo Demonstração' : (user?.user_metadata?.full_name || currentUser.name)}
              </span>
              <span className="text-[10px] text-slate-400 block truncate">
                {isDemoMode ? 'Dados de exemplo' : (user?.email || currentUser.email)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 hover:bg-rose-500/20 text-xs font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </div>
    </div>
  );
};
