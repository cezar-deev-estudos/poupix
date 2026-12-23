'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { FinanceProvider, useFinance } from '@/context/FinanceContext';
import { Transaction } from '@/types/finance';
import { Sidebar, ActiveTab } from '@/components/layout/Sidebar';
import { MonthSelector } from '@/components/layout/MonthSelector';
import { SummaryCards } from '@/components/dashboard/SummaryCards';
import { CategoryExpenseChart } from '@/components/dashboard/CategoryExpenseChart';
import { CashflowHistoryChart } from '@/components/dashboard/CashflowHistoryChart';
import { TransactionList } from '@/components/transactions/TransactionList';
import { TransactionsView } from '@/components/transactions/TransactionsView';
import { MobileTransactionsView } from '@/components/transactions/MobileTransactionsView';
import { NewTransactionModal } from '@/components/transactions/NewTransactionModal';
import { CardsView } from '@/components/cards/CardsView';
import { MobileCardsView } from '@/components/cards/MobileCardsView';
import { AccountsView } from '@/components/accounts/AccountsView';
import { MobileAccountsView } from '@/components/accounts/MobileAccountsView';
import { BudgetsView } from '@/components/budgets/BudgetsView';
import { GoalsView } from '@/components/goals/GoalsView';
import { TagsView } from '@/components/tags/TagsView';
import { CashFlowProjectionView } from '@/components/projections/CashFlowProjectionView';
import { OpenFinanceView } from '@/components/openfinance/OpenFinanceView';
import { ReportsView } from '@/components/reports/ReportsView';
import { VaultView } from '@/components/vault/VaultView';
import { SettingsView } from '@/components/settings/SettingsView';
import { UsersManagementView } from '@/components/users/UsersManagementView';
import { MonitoringView } from '@/components/monitoring/MonitoringView';
import { FloatingAiAssistant } from '@/components/monitoring/FloatingAiAssistant';
import { MonitoringAlertBanner } from '@/components/monitoring/MonitoringAlertBanner';
import { BackupAlertBanner } from '@/components/settings/BackupAlertBanner';
import { AuditAlertBanner } from '@/components/dashboard/AuditAlertBanner';
import { TransactionModal, TransactionFlowType } from '@/components/transactions/modal/TransactionModal';
import { BankStatementImporterModal } from '@/components/importer/BankStatementImporterModal';
import { AlertsDrawer } from '@/components/alerts/AlertsDrawer';
import { PendingAlertsView, AlertTabFilter } from '@/components/alerts/PendingAlertsView';
import { MobillsMobileHome } from '@/components/dashboard/MobillsMobileHome';
import { MobileMonthlyBalanceView } from '@/components/dashboard/MobileMonthlyBalanceView';
import { DesktopMonthlyBalanceView } from '@/components/dashboard/DesktopMonthlyBalanceView';
import { CreditCardsDashboardCard } from '@/components/dashboard/CreditCardsDashboardCard';
import { AccountsDashboardCard } from '@/components/dashboard/AccountsDashboardCard';
import { CategoryIncomeChart } from '@/components/dashboard/CategoryIncomeChart';
import { MonthlyBalanceCard } from '@/components/dashboard/MonthlyBalanceCard';
import { PendingAlertsCards } from '@/components/dashboard/PendingAlertsCards';
import {
  DashboardLayoutPreferences,
  DEFAULT_DASHBOARD_LAYOUT,
  DashboardCardId,
  mergeDashboardLayout,
} from '@/types/settings';
import { loadUserPreferencesFromSupabase, upsertUserPreferencesToSupabase } from '@/lib/supabase/syncService';
import { Plus, ArrowRight, CloudDownload, Bell, Check, Loader2, Eye, EyeOff } from 'lucide-react';

function DashboardContent() {
  const { unreadAlertsCount, refreshFromCloud, isPrivacyMode, togglePrivacyMode, userId, isReadOnly } = useFinance();

  // Inicialização inteligente da aba ativa com cache local para abertura instantânea sem recarregar no dashboard
  const [activeTab, setActiveTabState] = useState<ActiveTab>(() => {
    if (typeof window !== 'undefined') {
      const cached = (sessionStorage.getItem('poupix_last_active_tab') || localStorage.getItem('poupix_last_active_tab')) as ActiveTab | null;
      if (cached && [
        'dashboard', 'transactions', 'cards', 'accounts', 'budgets', 'goals',
        'tags', 'projections', 'openfinance', 'reports', 'vault', 'users', 'monitoring', 'settings',
        'monthly-balance', 'pending-alerts'
      ].includes(cached)) {
        return cached;
      }
    }
    return 'dashboard';
  });

  // Função centralizada para definir a aba ativa com persistência no Supabase e em cache
  const setActiveTab = (tab: ActiveTab) => {
    setActiveTabState(tab);
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('poupix_last_active_tab', tab);
      localStorage.setItem('poupix_last_active_tab', tab);
    }
    if (userId && !isReadOnly) {
      upsertUserPreferencesToSupabase(userId, {
        last_active_tab: tab,
      }).catch(err => console.error('Erro ao sincronizar aba ativa no Supabase:', err));
    }
  };

  // Carregar aba salva no Supabase assim que o userId estiver disponível
  useEffect(() => {
    if (!userId) return;
    loadUserPreferencesFromSupabase(userId).then(prefs => {
      if (prefs?.last_active_tab) {
        const savedTab = prefs.last_active_tab as ActiveTab;
        if ([
          'dashboard', 'transactions', 'cards', 'accounts', 'budgets', 'goals',
          'tags', 'projections', 'openfinance', 'reports', 'vault', 'users', 'monitoring', 'settings',
          'monthly-balance', 'pending-alerts'
        ].includes(savedTab)) {
          setActiveTabState(savedTab);
          if (typeof window !== 'undefined') {
            sessionStorage.setItem('poupix_last_active_tab', savedTab);
            localStorage.setItem('poupix_last_active_tab', savedTab);
          }
        }
      }
    }).catch(err => console.error(err));
  }, [userId]);

  const [selectedTxFilter, setSelectedTxFilter] = useState<'all' | 'income' | 'expense' | 'transfer'>('all');
  const [selectedTxStatusFilter, setSelectedTxStatusFilter] = useState<'all' | 'pending' | 'paid' | 'forecast'>('all');
  const [selectedDetailCardId, setSelectedDetailCardId] = useState<string | null>(null);
  const [pendingAlertsTab, setPendingAlertsTab] = useState<AlertTabFilter>('closed_invoices');
  const [isNewTxModalOpen, setIsNewTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [txModalFlow, setTxModalFlow] = useState<TransactionFlowType>('expense');
  const [txModalCreditCardId, setTxModalCreditCardId] = useState<string | null>(null);
  const [isImporterOpen, setIsImporterOpen] = useState(false);
  const [isAlertsDrawerOpen, setIsAlertsDrawerOpen] = useState(false);
  const [isDownloadingCloud, setIsDownloadingCloud] = useState(false);
  const [downloadSuccess, setDownloadSuccess] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const [dashboardLayout, setDashboardLayout] = useState<DashboardLayoutPreferences>(DEFAULT_DASHBOARD_LAYOUT);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('mobills_dashboard_layout');
      if (saved) {
        setDashboardLayout(mergeDashboardLayout(saved));
      }
    } catch {
      // fallback
    }
  }, [activeTab]);

  // Pilha de histórico de abas navegadas
  const [tabHistory, setTabHistory] = useState<ActiveTab[]>(() => [activeTab]);

  // Mantém refs dos estados para o listener global de popstate sem recriá-lo
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const tabHistoryRef = useRef(tabHistory);
  tabHistoryRef.current = tabHistory;

  const modalsOpenRef = useRef({
    isNewTxModalOpen,
    isImporterOpen,
    isAlertsDrawerOpen,
    selectedDetailCardId,
  });
  modalsOpenRef.current = {
    isNewTxModalOpen,
    isImporterOpen,
    isAlertsDrawerOpen,
    selectedDetailCardId,
  };

  // Garante que o histórico do navegador tenha pelo menos uma entrada nossa para interceptar o popstate
  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (!window.history.state?.poupix) {
        window.history.replaceState({ poupix: true, tab: activeTabRef.current }, '');
      }
    }
  }, []);

  // Interceptador global do botão "Voltar" nativo do celular (popstate)
  // REGRA DE OURO (solicitada pelo usuário):
  // 1. Fecha modais ou drawers caso estejam abertos.
  // 2. Se a tela de relatórios ou qualquer outra tela estiver aberta, ELA PERMANECE ABERTA.
  //    NÃO fechar a tela ao voltar ou ao alternar entre apps do celular. Só fecha se o usuário explicitamente fechar ou trocar de aba.
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.history.pushState({ poupix: true, tab: activeTabRef.current }, '');
    }

    const handlePopState = () => {
      // 1. Se houver modal ou drawer aberto, fecha o modal primeiro
      const { isNewTxModalOpen, isImporterOpen, isAlertsDrawerOpen, selectedDetailCardId } = modalsOpenRef.current;
      if (isNewTxModalOpen || isImporterOpen || isAlertsDrawerOpen || selectedDetailCardId) {
        if (isNewTxModalOpen) {
          setIsNewTxModalOpen(false);
          setEditingTx(null);
          setTxModalCreditCardId(null);
        }
        if (isImporterOpen) setIsImporterOpen(false);
        if (isAlertsDrawerOpen) setIsAlertsDrawerOpen(false);
        if (selectedDetailCardId) setSelectedDetailCardId(null);

        // Reinsere estado para manter a barreira ativa e nunca sair do app
        window.history.pushState({ poupix: true, tab: activeTabRef.current }, '');
        return;
      }

      // 2. A tela ativa NÃO fecha ao voltar e NÃO volta para o dashboard sozinha:
      // Mantém a tela atual aberta de forma fixa e permanente
      window.history.pushState({ poupix: true, tab: activeTabRef.current }, '');
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleOpenNewTransaction = (flow: TransactionFlowType = 'expense', defaultCardId?: string) => {
    setTxModalFlow(flow);
    setTxModalCreditCardId(defaultCardId || null);
    setIsNewTxModalOpen(true);
    if (typeof window !== 'undefined') {
      window.history.pushState({ poupix: true, modal: 'new-tx' }, '');
    }
  };

  const handleNavigateTab = (
    tab: ActiveTab,
    filterType?: 'all' | 'income' | 'expense' | 'transfer',
    cardId?: string,
    statusFilter?: 'all' | 'pending' | 'paid' | 'forecast'
  ) => {
    if (tab === 'pending-alerts') {
      if (cardId === 'overdue_invoices' || cardId === 'closed_invoices' || cardId === 'reminders') {
        setPendingAlertsTab(cardId);
      }
    }

    if (filterType) {
      setSelectedTxFilter(filterType);
    } else if (tab === 'transactions') {
      setSelectedTxFilter('all');
    }

    if (statusFilter) {
      setSelectedTxStatusFilter(statusFilter);
    } else if (tab === 'transactions' && !statusFilter) {
      setSelectedTxStatusFilter('all');
    }

    if (cardId && tab !== 'pending-alerts') {
      setSelectedDetailCardId(cardId);
    } else if (tab !== 'cards') {
      setSelectedDetailCardId(null);
    }

    if (tab === 'dashboard' && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      document.documentElement.scrollTo({ top: 0, behavior: 'smooth' });
    }

    if (tab !== activeTab) {
      setTabHistory(prev => [...prev, tab]);
      setActiveTab(tab);
      if (typeof window !== 'undefined') {
        window.history.pushState({ poupix: true, tab }, '');
      }
    }
  };

  const handleGoBack = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.back();
    }
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col md:flex-row antialiased selection:bg-emerald-500 selection:text-slate-950 pb-20 md:pb-6">
      {/* Sidebar de Navegação */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={handleNavigateTab}
        onOpenNewTransaction={isReadOnly ? () => {} : handleOpenNewTransaction}
        onOpenImporter={isReadOnly ? () => {} : () => setIsImporterOpen(true)}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(prev => !prev)}
      />

      {/* Área Principal de Conteúdo (Expande para 100% da largura em relatórios ou quando sidebar recolhida) */}
      <main
        className={`flex-1 min-w-0 w-full px-2 py-3 sm:p-6 lg:p-8 space-y-4 sm:space-y-6 transition-all duration-300 ${
          activeTab === 'reports' || isSidebarCollapsed ? 'max-w-none' : 'max-w-7xl mx-auto'
        } ${
          activeTab !== 'transactions' && activeTab !== 'reports' ? 'md:[zoom:0.9]' : ''
        }`}
      >
        {isReadOnly && (
          <div className="flex items-center justify-between gap-2 px-4 py-2 rounded-2xl bg-sky-950/60 border border-sky-500/40 text-sky-200 text-xs">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-sky-400 shrink-0" />
              <span>
                <strong>Modo Somente Leitura</strong> — Acesso autorizado apenas para consulta. Edições e exclusões estão bloqueadas.
              </span>
            </div>
          </div>
        )}
        {activeTab === 'dashboard' && (
          <>
            <MonitoringAlertBanner onOpenMonitoring={() => handleNavigateTab('monitoring')} />
            <BackupAlertBanner onOpenSettings={() => handleNavigateTab('settings')} />
            <AuditAlertBanner onOpenMonitoring={() => handleNavigateTab('monitoring')} />
          </>
        )}

        {/* Top Header com Seletor de Período & Ações Globais (Apenas no Desktop) */}
        <header className="hidden md:flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-900">
          <div>
            <h2 className="text-2xl font-bold text-white tracking-tight flex items-center gap-2">
              {activeTab === 'dashboard' && 'Visão Geral'}
              {activeTab === 'transactions' && 'Extrato de Transações'}
              {activeTab === 'cards' && 'Cartões de Crédito'}
              {activeTab === 'accounts' && 'Contas & Carteiras'}
              {activeTab === 'budgets' && 'Planejamento'}
              {activeTab === 'goals' && 'Metas & Sonhos'}
              {activeTab === 'tags' && 'Tags & Etiquetas'}
              {activeTab === 'projections' && 'Projeção de Fluxo de Caixa'}
              {activeTab === 'openfinance' && 'Hub Open Finance'}
              {activeTab === 'reports' && 'Relatórios & Exportação'}
              {activeTab === 'users' && 'Usuários & Perfis'}
              {activeTab === 'monitoring' && 'Monitoramento'}
              {activeTab === 'settings' && 'Configurações do Sistema'}
            </h2>
            <p className="text-xs text-slate-400">Gerenciamento financeiro pessoal em tempo real</p>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
            {/* Botão Baixar da Nuvem */}
            <button
              onClick={async () => {
                if (isDownloadingCloud) return;
                setIsDownloadingCloud(true);
                setDownloadSuccess(false);
                try {
                  await refreshFromCloud();
                  setDownloadSuccess(true);
                  setTimeout(() => setDownloadSuccess(false), 2500);
                } catch (e) {
                  console.error('Falha ao baixar da nuvem:', e);
                } finally {
                  setIsDownloadingCloud(false);
                }
              }}
              disabled={isDownloadingCloud}
              className={`hidden sm:flex items-center gap-1.5 px-3.5 py-2 border rounded-xl text-xs font-semibold transition-all cursor-pointer shadow-sm disabled:opacity-60 ${
                downloadSuccess
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white hover:border-emerald-500/40'
              }`}
              title="Recarrega as informações oficiais do banco de dados na nuvem"
            >
              {isDownloadingCloud ? (
                <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
              ) : downloadSuccess ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <CloudDownload className="w-4 h-4 text-emerald-400" />
              )}
              <span>
                {isDownloadingCloud
                  ? 'Baixando...'
                  : downloadSuccess
                  ? 'Nuvem Atualizada!'
                  : 'Baixar da Nuvem'}
              </span>
            </button>

            {/* Modo Privacidade */}
            <button
              onClick={togglePrivacyMode}
              title={isPrivacyMode ? 'Desativar Modo Privacidade' : 'Ativar Modo Privacidade'}
              className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white rounded-xl transition-all cursor-pointer"
            >
              {isPrivacyMode ? <EyeOff className="w-4 h-4 text-emerald-400" /> : <Eye className="w-4 h-4" />}
            </button>

            {/* Sininho de Notificações / Alertas */}
            <button
              onClick={() => setIsAlertsDrawerOpen(true)}
              className="relative p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white rounded-xl transition-all cursor-pointer"
              title="Notificações e Alertas"
            >
              <Bell className="w-4 h-4" />
              {unreadAlertsCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 bg-rose-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center animate-pulse">
                  {unreadAlertsCount}
                </span>
              )}
            </button>

            {/* Seletor de Mês/Ano */}
            <MonthSelector />
          </div>
        </header>

        {/* Visualização Condicional por Aba */}
        {activeTab === 'dashboard' && (
          <>
            {/* Versão Mobile / Tablet (Mobills Standard) */}
            <div className="block md:hidden">
              <MobillsMobileHome
                onNavigateTab={handleNavigateTab}
                onOpenNewTransaction={handleOpenNewTransaction}
                onOpenAlerts={() => setIsAlertsDrawerOpen(true)}
                dashboardLayout={dashboardLayout}
              />
            </div>

            {/* Versão Desktop */}
            <div className="hidden md:block space-y-6">
              {/* Cards de Métricas Principais com Navegação Rápida */}
              <SummaryCards onNavigateTab={handleNavigateTab} />

              {/* Cards de Pendências e Alertas no Desktop */}
              <PendingAlertsCards onNavigateTab={handleNavigateTab} />

              {/* Gráficos e Cards em Grid de 2 Colunas com Ordem Customizada */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                {/* Coluna Esquerda Customizada */}
                <div className="space-y-6">
                  {dashboardLayout.leftColumn
                    .filter(id => Boolean(dashboardLayout.enabled[id]))
                    .map(id => {
                      if (id === 'categoryExpenseChart') return <CategoryExpenseChart key={id} />;
                      if (id === 'categoryIncomeChart') return <CategoryIncomeChart key={id} />;
                      if (id === 'monthlyBalanceCard') return <MonthlyBalanceCard key={id} onNavigateTab={handleNavigateTab} />;
                      if (id === 'creditCardInfo') {
                        return (
                          <CreditCardsDashboardCard
                            key={id}
                            onNavigateTab={handleNavigateTab}
                            onOpenNewTransaction={handleOpenNewTransaction}
                          />
                        );
                      }
                      if (id === 'accountsList') {
                        return (
                          <AccountsDashboardCard
                            key={id}
                            onNavigateTab={handleNavigateTab}
                            onOpenNewTransaction={handleOpenNewTransaction}
                          />
                        );
                      }
                      if (id === 'monthlyBalanceChart') return <CashflowHistoryChart key={id} />;
                      if (id === 'recentTransactions') {
                        return (
                          <div key={id} className="bg-slate-900/40 border border-slate-800/80 rounded-3xl p-6 shadow-xl space-y-4">
                            <div className="flex items-center justify-between">
                              <div>
                                <h3 className="font-bold text-white text-base">Últimos Lançamentos</h3>
                                <p className="text-xs text-slate-400">Atividades recentes registradas</p>
                              </div>
                              <button
                                onClick={() => handleNavigateTab('transactions', 'all')}
                                className="flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 font-semibold transition-colors cursor-pointer"
                              >
                                Ver todas
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <TransactionList limit={5} showAllRecent />
                          </div>
                        );
                      }
                      return null;
                    })}
                </div>

                {/* Coluna Direita Customizada */}
                <div className="space-y-6">
                  {dashboardLayout.rightColumn
                    .filter(id => Boolean(dashboardLayout.enabled[id]))
                    .map(id => {
                      if (id === 'categoryExpenseChart') return <CategoryExpenseChart key={id} />;
                      if (id === 'categoryIncomeChart') return <CategoryIncomeChart key={id} />;
                      if (id === 'monthlyBalanceCard') return <MonthlyBalanceCard key={id} onNavigateTab={handleNavigateTab} />;
                      if (id === 'creditCardInfo') {
                        return (
                          <CreditCardsDashboardCard
                            key={id}
                            onNavigateTab={handleNavigateTab}
                            onOpenNewTransaction={handleOpenNewTransaction}
                          />
                        );
                      }
                      if (id === 'accountsList') {
                        return (
                          <AccountsDashboardCard
                            key={id}
                            onNavigateTab={handleNavigateTab}
                            onOpenNewTransaction={handleOpenNewTransaction}
                          />
                        );
                      }
                      if (id === 'monthlyBalanceChart') return <CashflowHistoryChart key={id} />;
                      if (id === 'recentTransactions') {
                        return (
                          <div key={id} className="bg-slate-900/40 border border-slate-800/80 rounded-3xl p-6 shadow-xl space-y-4">
                            <div className="flex items-center justify-between">
                              <div>
                                <h3 className="font-bold text-white text-base">Últimos Lançamentos</h3>
                                <p className="text-xs text-slate-400">Atividades recentes registradas</p>
                              </div>
                              <button
                                onClick={() => handleNavigateTab('transactions', 'all')}
                                className="flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 font-semibold transition-colors cursor-pointer"
                              >
                                Ver todas
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <TransactionList limit={5} showAllRecent />
                          </div>
                        );
                      }
                      return null;
                    })}
                </div>
              </div>

              {/* Botão Gerenciar Tela Inicial */}
              <div className="pt-6 pb-2 flex flex-col items-center justify-center">
                <button
                  type="button"
                  onClick={() => handleNavigateTab('settings')}
                  className="flex flex-col items-center gap-2 group cursor-pointer text-slate-400 hover:text-white transition-colors"
                >
                  <div className="w-12 h-12 rounded-2xl border-2 border-slate-600 group-hover:border-purple-400 flex items-center justify-center transition-colors">
                    <div className="w-6 h-6 border-2 border-current rounded-md relative flex items-center justify-center">
                      <div className="w-1.5 h-3 bg-current rounded-sm absolute left-1" />
                      <div className="w-1.5 h-1.5 bg-current rounded-sm absolute right-1 top-1" />
                    </div>
                  </div>
                  <span className="text-[11px] font-bold tracking-wider uppercase text-slate-400 group-hover:text-purple-400 transition-colors">
                    GERENCIAR TELA INICIAL
                  </span>
                </button>
              </div>
            </div>
          </>
        )}

        {activeTab === 'transactions' && (
          <>
            <div className="block md:hidden">
              <MobileTransactionsView
                initialTypeFilter={selectedTxFilter}
                initialStatusFilter={selectedTxStatusFilter}
              />
            </div>
            <div className="hidden md:block">
              <TransactionsView
                initialTypeFilter={selectedTxFilter}
                initialStatusFilter={selectedTxStatusFilter}
              />
            </div>
          </>
        )}

        {activeTab === 'cards' && (
          <>
            <div className="block md:hidden">
              <MobileCardsView
                initialCardId={selectedDetailCardId}
                onBack={handleGoBack}
                onNavigateToTransactions={() => handleNavigateTab('transactions', 'all')}
              />
            </div>
            <div className="hidden md:block">
              <CardsView
                initialCardId={selectedDetailCardId}
                onNavigateToTransactions={() => handleNavigateTab('transactions', 'all')}
              />
            </div>
          </>
        )}
        {activeTab === 'accounts' && (
          <>
            <div className="block md:hidden">
              <MobileAccountsView
                onBack={handleGoBack}
                onNavigateToTransactions={accId => handleNavigateTab('transactions', 'all')}
              />
            </div>
            <div className="hidden md:block">
              <AccountsView onNavigateToTransactions={accId => handleNavigateTab('transactions', 'all')} />
            </div>
          </>
        )}
        {activeTab === 'budgets' && <BudgetsView />}
        {activeTab === 'goals' && <GoalsView />}
        {activeTab === 'tags' && <TagsView />}
        {activeTab === 'projections' && <CashFlowProjectionView />}
        {activeTab === 'openfinance' && <OpenFinanceView />}
        {activeTab === 'reports' && (
          <ReportsView
            onBack={handleGoBack}
            onOpenNewTransaction={handleOpenNewTransaction}
            onEditTransaction={tx => {
              setEditingTx(tx);
              setTxModalFlow(tx.type === 'transfer' ? 'transfer' : tx.creditCardId ? 'creditCard' : tx.type);
              setIsNewTxModalOpen(true);
            }}
          />
        )}
        {activeTab === 'vault' && <VaultView />}
        {activeTab === 'users' && <UsersManagementView />}
        {activeTab === 'monitoring' && <MonitoringView />}
        {activeTab === 'settings' && <SettingsView />}
        {activeTab === 'monthly-balance' && (
          <>
            <div className="block md:hidden">
              <MobileMonthlyBalanceView
                onBack={handleGoBack}
                onEditTransaction={tx => {
                  setEditingTx(tx);
                  setTxModalFlow(tx.type === 'transfer' ? 'transfer' : tx.creditCardId ? 'creditCard' : tx.type);
                  setIsNewTxModalOpen(true);
                }}
              />
            </div>
            <div className="hidden md:block">
              <DesktopMonthlyBalanceView
                onBack={handleGoBack}
                onOpenNewTransaction={handleOpenNewTransaction}
                onEditTransaction={tx => {
                  setEditingTx(tx);
                  setTxModalFlow(tx.type === 'transfer' ? 'transfer' : tx.creditCardId ? 'creditCard' : tx.type);
                  setIsNewTxModalOpen(true);
                }}
              />
            </div>
          </>
        )}
        {activeTab === 'pending-alerts' && (
          <PendingAlertsView
            initialFilter={pendingAlertsTab}
            onBack={handleGoBack}
            onNavigateTab={handleNavigateTab}
            onOpenAlertsDrawer={() => setIsAlertsDrawerOpen(true)}
          />
        )}
      </main>

      {/* Modais e Drawers Globais */}
      <TransactionModal
        isOpen={isNewTxModalOpen}
        onClose={() => {
          setIsNewTxModalOpen(false);
          setEditingTx(null);
          setTxModalCreditCardId(null);
        }}
        flowType={txModalFlow}
        transactionToEdit={editingTx}
        defaultCreditCardId={txModalCreditCardId}
      />

      <BankStatementImporterModal
        isOpen={isImporterOpen}
        onClose={() => setIsImporterOpen(false)}
      />

      <AlertsDrawer
        isOpen={isAlertsDrawerOpen}
        onClose={() => setIsAlertsDrawerOpen(false)}
        onNavigateTab={(tab) => {
          setActiveTab(tab);
          setIsAlertsDrawerOpen(false);
        }}
      />

      <FloatingAiAssistant />

    </div>
  );
}

import { AuthProvider, useAuth } from '@/context/AuthContext';
import { AuthView } from '@/components/auth/AuthView';
import { AppLockProvider } from '@/context/AppLockContext';
import { AppLockOverlay } from '@/components/security/AppLockOverlay';

function AppGate() {
  const [isMounted, setIsMounted] = useState(false);
  const { user, isDemoMode, loading } = useAuth();

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted || loading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center space-y-4">
        <div className="w-10 h-10 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-semibold text-slate-400">Iniciando Poupix PRO...</span>
      </div>
    );
  }

  // Se não estiver autenticado e não estiver em Modo Demonstração, renderizar tela de Login/Cadastro
  if (!user && !isDemoMode) {
    return <AuthView />;
  }

  return (
    <AppLockProvider>
      <FinanceProvider>
        <DashboardContent />
        <AppLockOverlay />
      </FinanceProvider>
    </AppLockProvider>
  );
}

export default function Home() {
  return (
    <AuthProvider>
      <AppGate />
    </AuthProvider>
  );
}


