'use client';

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Account,
  Category,
  NanoCategory,
  CreditCard,
  Transaction,
  FinancialSummary,
  Goal,
  AlertNotification,
  OpenFinanceConnection,
  Tag,
  UserProfile,
} from '@/types/finance';
import {
  INITIAL_ACCOUNTS,
  INITIAL_CATEGORIES,
  INITIAL_CREDIT_CARDS,
  INITIAL_TRANSACTIONS,
  INITIAL_GOALS,
  INITIAL_TAGS,
  INITIAL_USERS,
} from '@/data/initialData';
import { generateSmartAlerts } from '@/lib/alerts';
import {
  INITIAL_OPEN_FINANCE_CONNECTIONS,
  simulateOpenFinanceSyncTransactions,
  simulatePendingBankTransactions,
  DEFAULT_SYNC_SETTINGS,
} from '@/lib/openFinance';
import { PendingBankTransaction, OpenFinanceSyncSettings } from '@/types/finance';
import { useAuth } from './AuthContext';
import { useFinanceCloudSync } from '@/hooks/useFinanceCloudSync';
import { transactionManager } from '@/hooks/useTransactionsManager';
import { entityManager } from '@/hooks/useEntityManager';
import { normalizeTransactionsInvoiceDates, getTransactionInvoicePeriod, isSameId, repairCorruptedInstallmentDates, reconcileCardInvoicesPaidStatus } from '@/lib/invoiceHelpers';
import { reconcileAllDecreasingExpenses } from '@/lib/decreasingExpenses';
import { calculateAccountMonthlyBalance } from '@/lib/accountBalance';
import { getSupabaseClient } from '@/lib/supabase/client';
import { ensureValidUUID, upsertTransactionsDirectlyToSupabase, upsertCreditCardDirectlyToSupabase, upsertAccountDirectlyToSupabase, upsertCategoriesResilient, loadUserPreferencesFromSupabase, upsertUserPreferencesToSupabase, fetchReadOnlyOwnerId } from '@/lib/supabase/syncService';

interface FinanceContextType {
  users: UserProfile[];
  currentUser: UserProfile;
  switchUser: (userId: string) => void;
  addUser: (user: Omit<UserProfile, 'id' | 'createdAt'>) => void;
  updateUser: (id: string, user: Partial<UserProfile>) => void;
  deleteUser: (id: string) => void;
  accounts: Account[];
  creditCards: CreditCard[];
  categories: Category[];
  tags: Tag[];
  transactions: Transaction[];
  goals: Goal[];
  alerts: AlertNotification[];
  openFinanceConnections: OpenFinanceConnection[];
  pendingBankTransactions: import('@/types/finance').PendingBankTransaction[];
  theme: 'dark' | 'light';
  toggleTheme: () => void;
  isPrivacyMode: boolean;
  togglePrivacyMode: () => void;
  groupByCard: boolean;
  toggleGroupByCard: () => void;
  unreadAlertsCount: number;
  selectedMonth: number;
  selectedYear: number;
  setSelectedMonth: (month: number) => void;
  setSelectedYear: (year: number) => void;
  addTransaction: (tx: Omit<Transaction, 'id' | 'createdAt'>) => void;
  importTransactions: (txs: Omit<Transaction, 'id' | 'createdAt'>[]) => void;
  updateTransaction: (id: string, tx: Partial<Transaction>, mode?: 'single' | 'following' | 'all') => void;
  updateTransactionsBatch: (ids: string[], tx: Partial<Transaction>) => void;
  deleteTransaction: (id: string, mode?: 'single' | 'following' | 'all') => void;
  addAccount: (acc: Omit<Account, 'id' | 'createdAt'>) => void;
  updateAccount: (id: string, acc: Partial<Account>) => void;
  deleteAccount: (id: string) => void;
  addCreditCard: (card: Omit<CreditCard, 'id' | 'createdAt'>) => void;
  updateCreditCard: (id: string, card: Partial<CreditCard>) => void;
  deleteCreditCard: (id: string) => void;
  addCategory: (cat: Omit<Category, 'id'>) => void;
  updateCategory: (id: string, cat: Partial<Category>) => void;
  deleteCategory: (id: string) => void;
  reorderCategories: (orderedCategories: Category[], device?: 'desktop' | 'mobile') => void;
  collapsedCategories: string[];
  toggleCollapsedCategory: (categoryId: string) => void;
  collapseAllCategories: (categoryIds: string[]) => void;
  expandAllCategories: () => void;
  setCategoryMonthlyBudget: (categoryId: string, year: number, month: number, amount: number) => void;
  applyDefaultBudgetsToMonth: (year: number, month: number) => void;
  replicateBudgetsToYear: (sourceYear: number, sourceMonth: number, targetYear: number) => void;
  addTag: (tag: Omit<Tag, 'id' | 'createdAt'>) => void;
  updateTag: (id: string, tag: Partial<Tag>) => void;
  deleteTag: (id: string) => void;
  addGoal: (goal: Omit<Goal, 'id' | 'createdAt'>) => void;
  updateGoal: (id: string, goal: Partial<Goal>) => void;
  deleteGoal: (id: string) => void;
  contributeToGoal: (goalId: string, amount: number, sourceAccountId?: string, date?: string, note?: string) => void;
  deleteGoalContribution: (goalId: string, contributionId: string) => void;
  connectBank: (institutionId: string, institutionName: string, itemId?: string) => void;
  syncBankConnection: (connectionId: string) => void;
  disconnectBank: (connectionId: string) => void;
  updateBankSyncSettings: (connectionId: string, settings: Partial<import('@/types/finance').OpenFinanceSyncSettings>) => void;
  approveBankTransaction: (pendingId: string, overrides?: Partial<Transaction>) => void;
  discardBankTransaction: (pendingId: string) => void;
  linkBankTransaction: (pendingId: string, existingTxId: string) => void;
  approveAllBankTransactions: () => void;
  exportDatabaseBackup: () => string;
  importDatabaseBackup: (jsonString: string) => boolean;
  markAlertAsRead: (alertId: string) => void;
  markAllAlertsAsRead: () => void;
  summary: FinancialSummary;
  filteredTransactions: Transaction[];
  resetToDefaults: () => void;
  refreshFromCloud: () => Promise<void>;
  userId?: string;
  isReadOnly: boolean;
}

const FinanceContext = createContext<FinanceContextType | undefined>(undefined);

export const FinanceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isDemoMode } = useAuth();
  const now = new Date();

  const [selectedMonth, setSelectedMonth] = useState<number>(now.getMonth());
  const [selectedYear, setSelectedYear] = useState<number>(now.getFullYear());
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string>('user-cezar');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [creditCards, setCreditCards] = useState<CreditCard[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [openFinanceConnections, setOpenFinanceConnections] = useState<OpenFinanceConnection[]>([]);
  const [pendingBankTransactions, setPendingBankTransactions] = useState<PendingBankTransaction[]>([]);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [isPrivacyMode, setIsPrivacyMode] = useState<boolean>(false);
  const [groupByCard, setGroupByCard] = useState<boolean>(false);
  const [readAlertIds, setReadAlertIds] = useState<string[]>([]);
  const [collapsedCategories, setCollapsedCategories] = useState<string[]>([]);
  const [isInitialized, setIsInitialized] = useState(false);
  const [readOnlyOwnerId, setReadOnlyOwnerId] = useState<string | null>(null);

  const isReadOnly = Boolean(readOnlyOwnerId);
  const effectiveUserId = readOnlyOwnerId || user?.id;

  useEffect(() => {
    let active = true;
    if (!user?.id) {
      setReadOnlyOwnerId(null);
      return;
    }
    fetchReadOnlyOwnerId(user.id).then(ownerId => {
      if (active) setReadOnlyOwnerId(ownerId);
    });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const userStoragePrefix = user ? `mobills_user_${user.id}_` : isDemoMode ? 'mobills_demo_' : 'mobills_';

  // 1. Carregamento LocalStorage Inicial
  useEffect(() => {
    try {
      const savedAccounts = localStorage.getItem(`${userStoragePrefix}accounts`);
      const savedCards = localStorage.getItem(`${userStoragePrefix}cards`);
      const savedCategories = localStorage.getItem(`${userStoragePrefix}categories`);
      const savedTags = localStorage.getItem(`${userStoragePrefix}tags`);
      const savedTransactions = localStorage.getItem(`${userStoragePrefix}transactions`);
      const savedGoals = localStorage.getItem(`${userStoragePrefix}goals`);
      const savedReadAlerts = localStorage.getItem(`${userStoragePrefix}read_alerts`);
      const savedOpenFinance = localStorage.getItem(`${userStoragePrefix}open_finance`);
      const savedPendingBank = localStorage.getItem(`${userStoragePrefix}pending_bank_txs`);
      const savedAppPrefs = localStorage.getItem('mobills_app_preferences');
      let defaultPrivacy = false;
      if (savedAppPrefs) {
        try {
          const parsedPrefs = JSON.parse(savedAppPrefs);
          if (parsedPrefs.defaultPrivacyMode !== undefined) {
            defaultPrivacy = Boolean(parsedPrefs.defaultPrivacyMode);
          }
        } catch {}
      }
      const savedPrivacy = localStorage.getItem('mobills_privacy_mode');
      const savedTheme = localStorage.getItem('mobills_theme') as 'dark' | 'light' | null;

      if (defaultPrivacy) {
        setIsPrivacyMode(true);
      } else if (savedPrivacy !== null) {
        setIsPrivacyMode(JSON.parse(savedPrivacy));
      }

      const savedGroupByCard = localStorage.getItem(`${userStoragePrefix}group_by_card`);
      const isMobileDevice = typeof window !== 'undefined' ? window.innerWidth < 768 : false;
      const deviceOrderKey = isMobileDevice ? 'category_order_mobile' : 'category_order_desktop';
      const savedDeviceOrder = localStorage.getItem(`${userStoragePrefix}${deviceOrderKey}`);
      const initialDeviceOrderIds: string[] | null = savedDeviceOrder ? JSON.parse(savedDeviceOrder) : null;

      const sortCategoriesByDeviceOrder = (cats: Category[], orderIds: string[] | null) => {
        if (!orderIds || orderIds.length === 0) return cats;
        const indexMap = new Map<string, number>();
        orderIds.forEach((id, idx) => indexMap.set(id, idx));
        return [...cats].sort((a, b) => {
          const idxA = indexMap.has(a.id) ? indexMap.get(a.id)! : 99999;
          const idxB = indexMap.has(b.id) ? indexMap.get(b.id)! : 99999;
          return idxA - idxB;
        });
      };

      if (user) {
        // Limpar caches antigos do localStorage para garantir 100% Supabase First
        if (typeof window !== 'undefined') {
          try {
            const keysToRemove = [
              `${userStoragePrefix}accounts`,
              `${userStoragePrefix}cards`,
              `${userStoragePrefix}categories`,
              `${userStoragePrefix}tags`,
              `${userStoragePrefix}transactions`,
              `${userStoragePrefix}goals`,
              `${userStoragePrefix}open_finance`,
              `${userStoragePrefix}pending_bank_txs`,
              `${userStoragePrefix}group_by_card`,
            ];
            keysToRemove.forEach(k => localStorage.removeItem(k));
          } catch {}
        }

        const authProfile: UserProfile = {
          id: user.id,
          name: user.user_metadata?.full_name || user.email?.split('@')[0] || 'Usuário',
          email: user.email || '',
          role: 'admin',
          currency: 'BRL',
          createdAt: user.created_at || new Date().toISOString(),
        };

        setUsers([authProfile]);
        setCurrentUserId(user.id);

        // Inicializa com listas vazias no usuário autenticado;
        // O useFinanceCloudSync buscará 100% dos dados reais do Supabase na inicialização
        setAccounts([]);
        setCreditCards([]);
        setCategories([]);
        setTags([]);
        setTransactions([]);
        setGoals([]);
        setOpenFinanceConnections([]);

        // Carregar preferências persistidas no Supabase
        loadUserPreferencesFromSupabase(user.id).then(prefs => {
          if (!prefs) return;
          if (prefs.group_by_card !== undefined) {
            setGroupByCard(Boolean(prefs.group_by_card));
          }
          if (prefs.theme) {
            setTheme(prefs.theme as 'dark' | 'light');
          }
          if (prefs.default_privacy_mode !== undefined) {
            setIsPrivacyMode(Boolean(prefs.default_privacy_mode));
          }
          const cloudOrder = isMobileDevice ? prefs.mobile_category_order : prefs.desktop_category_order;
          if (cloudOrder && cloudOrder.length > 0) {
            setCategories(prev => sortCategoriesByDeviceOrder(prev, cloudOrder));
          }
          if (Array.isArray(prefs.collapsed_categories)) {
            setCollapsedCategories(prefs.collapsed_categories);
          }
        });

        if (user.user_metadata?.group_by_card !== undefined) {
          setGroupByCard(Boolean(user.user_metadata.group_by_card));
        }
      } else {
        const savedDeletedIds = localStorage.getItem('mobills_deleted_tx_ids');
        const activeTombstones = savedDeletedIds ? new Set<string>(JSON.parse(savedDeletedIds)) : new Set<string>();

        const loadedCards: CreditCard[] = savedCards ? JSON.parse(savedCards) : INITIAL_CREDIT_CARDS;
        const rawTxs: Transaction[] = savedTransactions ? JSON.parse(savedTransactions) : INITIAL_TRANSACTIONS;
        const filteredTxs = rawTxs.filter(t => !activeTombstones.has(t.id) && !activeTombstones.has(ensureValidUUID(t.id)));
        const normalizedTxs = normalizeTransactionsInvoiceDates(filteredTxs, loadedCards);
        const rawCats: Category[] = savedCategories ? JSON.parse(savedCategories) : INITIAL_CATEGORIES;

        setUsers(INITIAL_USERS);
        setCurrentUserId(INITIAL_USERS[0]?.id || 'user-cezar');
        setAccounts(savedAccounts ? JSON.parse(savedAccounts) : INITIAL_ACCOUNTS);
        setCreditCards(loadedCards);
        setCategories(sortCategoriesByDeviceOrder(rawCats, initialDeviceOrderIds));
        setTags(savedTags ? JSON.parse(savedTags) : INITIAL_TAGS);
        setTransactions(normalizedTxs);
        setGoals(savedGoals ? JSON.parse(savedGoals) : INITIAL_GOALS);
        const rawSavedOF: OpenFinanceConnection[] = savedOpenFinance ? JSON.parse(savedOpenFinance) : INITIAL_OPEN_FINANCE_CONNECTIONS;
        const cleanOF = rawSavedOF.filter(
          (c, idx, arr) => idx === arr.findIndex(item => item.institutionName.toLowerCase() === c.institutionName.toLowerCase())
        );
        setOpenFinanceConnections(cleanOF);
        if (savedPendingBank) {
          setPendingBankTransactions(JSON.parse(savedPendingBank));
        }
        if (savedGroupByCard !== null) {
          setGroupByCard(JSON.parse(savedGroupByCard));
        }
      }

      if (savedPendingBank) {
        setPendingBankTransactions(JSON.parse(savedPendingBank));
      }
      
      const cloudReadAlerts: string[] | null = user?.user_metadata?.read_alert_ids;
      if (Array.isArray(cloudReadAlerts)) {
        setReadAlertIds(cloudReadAlerts);
      } else {
        setReadAlertIds(savedReadAlerts ? JSON.parse(savedReadAlerts) : []);
      }

      setIsPrivacyMode(savedPrivacy ? JSON.parse(savedPrivacy) : false);
      if (savedTheme) setTheme(savedTheme);
    } catch (e) {
      console.error('[FinanceContext] Erro ao carregar localStorage:', e);
    } finally {
      setIsInitialized(true);
    }
  }, [user, isDemoMode, userStoragePrefix]);

  // 2. Persistência de tema e modo de privacidade na interface
  useEffect(() => {
    if (!isInitialized) return;
    
    // Salva apenas configurações puras de interface local (sem dados financeiros sensíveis)
    if (typeof window !== 'undefined') {
      localStorage.setItem('mobills_privacy_mode', JSON.stringify(isPrivacyMode));
      localStorage.setItem('mobills_theme', theme);
    }

    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
    } else {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
    }
  }, [isPrivacyMode, theme, isInitialized]);

  const toggleGroupByCard = useCallback(async () => {
    const nextVal = !groupByCard;
    setGroupByCard(nextVal);
    try {
      localStorage.setItem(`${userStoragePrefix}group_by_card`, JSON.stringify(nextVal));
      if (user?.id) {
        // Persistência oficial na tabela user_preferences
        upsertUserPreferencesToSupabase(user.id, { group_by_card: nextVal });

        const supabase = getSupabaseClient();
        if (supabase) {
          await supabase.auth.updateUser({
            data: { group_by_card: nextVal }
          });
        }
      }
    } catch (err) {
      console.error('[FinanceContext] Erro ao salvar groupByCard no Supabase:', err);
    }
  }, [groupByCard, user, userStoragePrefix]);

  const currentUser = useMemo(() => {
    return users.find(u => u.id === currentUserId) || users[0] || {
      id: 'user-default',
      name: 'Usuário Poupix',
      email: 'usuario@poupix.com',
      role: 'admin',
      currency: 'BRL',
      createdAt: new Date().toISOString(),
    };
  }, [users, currentUserId]);

  // Referência estável para creditCards para evitar que handleCloudDataLoaded seja recriado a cada sincronização
  const creditCardsRef = useRef(creditCards);
  creditCardsRef.current = creditCards;

  // Tombstones de IDs excluídos recentemente persistidos no localStorage para evitar que buscas em nuvem ressuscitem transações apagadas
  const deletedTransactionIdsRef = useRef<Set<string>>(
    (() => {
      if (typeof window !== 'undefined') {
        try {
          const saved = localStorage.getItem('mobills_deleted_tx_ids');
          if (saved) return new Set<string>(JSON.parse(saved));
        } catch {}
      }
      return new Set<string>();
    })()
  );

  const handleTransactionDeleted = useCallback((deletedIds: string[]) => {
    deletedIds.forEach(id => {
      deletedTransactionIdsRef.current.add(id);
      deletedTransactionIdsRef.current.add(ensureValidUUID(id));
    });

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          'mobills_deleted_tx_ids',
          JSON.stringify(Array.from(deletedTransactionIdsRef.current))
        );
      } catch {}
    }

    // Limpa os tombstones após 30 minutos
    setTimeout(() => {
      deletedIds.forEach(id => {
        deletedTransactionIdsRef.current.delete(id);
        deletedTransactionIdsRef.current.delete(ensureValidUUID(id));
      });
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(
            'mobills_deleted_tx_ids',
            JSON.stringify(Array.from(deletedTransactionIdsRef.current))
          );
        } catch {}
      }
    }, 30 * 60 * 1000);
  }, []);

  // 3. Callback de dados vindos da nuvem (Supabase)
  const handleCloudDataLoaded = useCallback((cloudData: {
    accounts?: Account[];
    creditCards?: CreditCard[];
    categories?: Category[];
    tags?: Tag[];
    transactions?: Transaction[];
    goals?: Goal[];
    openFinanceConnections?: OpenFinanceConnection[];
  }, isForce?: boolean) => {
    let currentCards = creditCardsRef.current;
    if (cloudData.accounts !== undefined) {
      setAccounts(prevLocalAccounts => {
        const localStartMap = new Map<string, Record<string, number>>();
        prevLocalAccounts.forEach(a => {
          if (a.monthlyStartingBalances && Object.keys(a.monthlyStartingBalances).length > 0) {
            localStartMap.set(a.id, a.monthlyStartingBalances);
          }
        });
        return (cloudData.accounts || []).map(cloudAcc => ({
          ...cloudAcc,
          monthlyStartingBalances:
            cloudAcc.monthlyStartingBalances && Object.keys(cloudAcc.monthlyStartingBalances).length > 0
              ? cloudAcc.monthlyStartingBalances
              : localStartMap.get(cloudAcc.id),
        }));
      });
    }
    if (cloudData.creditCards !== undefined) {
      setCreditCards(prevLocalCards => {
        const localStatusMap = new Map<string, Record<string, 'open' | 'closed' | 'paid'>>();
        prevLocalCards.forEach(c => {
          if (c.manualInvoiceStatus) {
            localStatusMap.set(c.id, c.manualInvoiceStatus);
          }
        });
        const mergedCards = (cloudData.creditCards || []).map(cloudCard => {
          const preservedStatus = cloudCard.manualInvoiceStatus || localStatusMap.get(cloudCard.id);
          return {
            ...cloudCard,
            manualInvoiceStatus: preservedStatus,
          };
        });
        currentCards = mergedCards;
        return mergedCards;
      });
    }
    if (cloudData.categories !== undefined && cloudData.categories.length > 0) {
      setCategories(prevLocalCats => {
        const localArchivedMap = new Map<string, boolean>();
        const localMonthlyBudgetsMap = new Map<string, Record<string, number>>();
        const localNanoCategoriesMap = new Map<string, NanoCategory[]>();

        prevLocalCats.forEach(cat => {
          if (cat.isArchived !== undefined) {
            localArchivedMap.set(cat.id, cat.isArchived);
            localArchivedMap.set(ensureValidUUID(cat.id), cat.isArchived);
          }
          if (cat.monthlyBudgets && Object.keys(cat.monthlyBudgets).length > 0) {
            localMonthlyBudgetsMap.set(cat.id, cat.monthlyBudgets);
            localMonthlyBudgetsMap.set(ensureValidUUID(cat.id), cat.monthlyBudgets);
          }
          if (cat.nanoCategories && cat.nanoCategories.length > 0) {
            localNanoCategoriesMap.set(cat.id, cat.nanoCategories);
            localNanoCategoriesMap.set(ensureValidUUID(cat.id), cat.nanoCategories);
          }
        });

        // Tetos mensais persistidos na nuvem em user_metadata
        const cloudMonthlyBudgets = (user?.user_metadata?.category_monthly_budgets || {}) as Record<string, Record<string, number>>;
        const cloudNanoCategories = (user?.user_metadata?.category_nano_categories || {}) as Record<string, NanoCategory[]>;

        const mergedCats = cloudData.categories!.map(cloudCat => {
          const catId = cloudCat.id;
          const catUuid = ensureValidUUID(cloudCat.id);

          // Se na nuvem for true, mantém true; se na nuvem for false mas localmente for true, preserva o true local
          const localStatus = localArchivedMap.get(catId) ?? localArchivedMap.get(catUuid);
          const effectiveArchived = cloudCat.isArchived || (localStatus ?? false);

          // Mesclar tetos mensais: nuvem (user_metadata) + local + cloudCat (se houver)
          const localMonthly = localMonthlyBudgetsMap.get(catId) || localMonthlyBudgetsMap.get(catUuid) || {};
          const metaMonthly = cloudMonthlyBudgets[catId] || cloudMonthlyBudgets[catUuid] || {};
          const effectiveMonthlyBudgets = {
            ...metaMonthly,
            ...localMonthly,
            ...(cloudCat.monthlyBudgets || {}),
          };

          // Mesclar nano-categorias: cloudCat + local + nuvem (user_metadata)
          const localNanos = localNanoCategoriesMap.get(catId) || localNanoCategoriesMap.get(catUuid) || [];
          const metaNanos = cloudNanoCategories[catId] || cloudNanoCategories[catUuid] || [];
          const effectiveNanos = (cloudCat.nanoCategories && cloudCat.nanoCategories.length > 0)
            ? cloudCat.nanoCategories
            : (localNanos.length > 0 ? localNanos : metaNanos);

          // Compatibilidade e migração: se o nome for Investimentos ou subcategoria dele, define type como 'investment'
          let effectiveType = cloudCat.type;
          const isInvestName = cloudCat.name?.toLowerCase().includes('investimento');
          if (isInvestName && effectiveType !== 'investment') {
            effectiveType = 'investment';
          }

          return {
            ...cloudCat,
            type: effectiveType,
            isArchived: effectiveArchived,
            monthlyBudgets: Object.keys(effectiveMonthlyBudgets).length > 0 ? effectiveMonthlyBudgets : undefined,
            nanoCategories: effectiveNanos.length > 0 ? effectiveNanos : undefined,
          };
        });

        // Ordenar com base no dispositivo ativo
        const isMobileDevice = typeof window !== 'undefined' ? window.innerWidth < 768 : false;
        const deviceKey = isMobileDevice ? 'category_order_mobile' : 'category_order_desktop';
        let savedOrderIds: string[] | null = null;
        if (user?.user_metadata?.[deviceKey] && Array.isArray(user.user_metadata[deviceKey])) {
          savedOrderIds = user.user_metadata[deviceKey];
        } else if (typeof window !== 'undefined') {
          const cached = localStorage.getItem(`${userStoragePrefix}${deviceKey}`);
          if (cached) {
            try { savedOrderIds = JSON.parse(cached); } catch {}
          }
        }

        if (savedOrderIds && savedOrderIds.length > 0) {
          const indexMap = new Map<string, number>();
          savedOrderIds.forEach((id, idx) => {
            indexMap.set(id, idx);
            indexMap.set(ensureValidUUID(id), idx);
          });
          return [...mergedCats].sort((a, b) => {
            const idxA = indexMap.has(a.id) ? indexMap.get(a.id)! : 99999;
            const idxB = indexMap.has(b.id) ? indexMap.get(b.id)! : 99999;
            return idxA - idxB;
          });
        }

        // Auto-migração em cascata de subcategorias vinculadas à categoria pai de investimento
        const investParentIds = new Set(
          mergedCats.filter(c => c.type === 'investment' && !c.parentId).map(c => c.id)
        );
        const finalCats = mergedCats.map(c => {
          if (c.parentId && investParentIds.has(c.parentId) && c.type !== 'investment') {
            return { ...c, type: 'investment' as const };
          }
          return c;
        });

        // Persiste no Supabase caso alguma categoria tenha sido migrada para 'investment'
        if (user?.id) {
          const migratedCats = finalCats.filter(fc => {
            const original = cloudData.categories?.find(cc => cc.id === fc.id);
            return original && original.type !== fc.type;
          });
          if (migratedCats.length > 0) {
            persistMonthlyBudgetsToCloud(finalCats);
          }
        }

        return finalCats;
      });
    }
    if (cloudData.tags !== undefined) setTags(cloudData.tags);
    if (cloudData.transactions !== undefined) {
      if (isForce) {
        // Na sincronização forçada pelo usuário, limpa tombstones para baixar 100% dos dados da nuvem
        deletedTransactionIdsRef.current.clear();
        if (typeof window !== 'undefined') {
          localStorage.removeItem('mobills_deleted_tx_ids');
        }
      }

      // Filtra transações que foram excluídas recentemente pelo usuário (se não for force)
      const tombstones = deletedTransactionIdsRef.current;
      const validCloudTxs = isForce 
        ? cloudData.transactions 
        : cloudData.transactions.filter(t => !tombstones.has(t.id) && !tombstones.has(ensureValidUUID(t.id)));
      const normalizedCloudTxs = normalizeTransactionsInvoiceDates(validCloudTxs, currentCards);

      // Repara automaticamente parcelas que tenham ficado presas na mesma data por edições anteriores em lote
      const { repaired, hasChanges } = repairCorruptedInstallmentDates(normalizedCloudTxs);
      
      // Auto-reparo de contas órfãs / vazias: vincula transações sem conta à conta Itaú oficial
      const itauAccount = (cloudData.accounts || accounts).find(a => 
        a.name.toLowerCase().includes('itaú') || a.name.toLowerCase().includes('itau')
      ) || (cloudData.accounts || accounts)[0];

      let hasOrphanAccountFix = false;
      const auditedTxs = repaired.map(t => {
        const hasValidAcc = (cloudData.accounts || accounts).some(a => isSameId(a.id, t.accountId));
        if (!hasValidAcc && itauAccount) {
          hasOrphanAccountFix = true;
          return {
            ...t,
            accountId: itauAccount.id,
          };
        }
        return t;
      });

      // Auto-cura de faturas pagas: se o cartão estiver marcado como pago para a competência,
      // força as transações da fatura como paid: true e persiste correções no Supabase
      const {
        reconciled: finalTxs,
        hasChanges: hasInvoicePaidFix,
        changedTransactions: invoiceFixedTxs,
      } = reconcileCardInvoicesPaidStatus(auditedTxs, currentCards);

      if ((hasChanges || hasOrphanAccountFix || hasInvoicePaidFix) && user?.id) {
        // Envia as transações corrigidas para persistência no Supabase
        const changedTxs = auditedTxs.filter(t => {
          const original = normalizedCloudTxs.find(o => o.id === t.id);
          return original && (original.date !== t.date || original.accountId !== t.accountId);
        });
        const allTxsToSync = [...changedTxs, ...invoiceFixedTxs];
        if (allTxsToSync.length > 0) {
          upsertTransactionsDirectlyToSupabase(allTxsToSync, user.id);
        }
      }

      // O Supabase é a Fonte Única da Verdade para todos os dispositivos e telas conectadas.
      // Substitui diretamente o estado local pelas transações oficiais da nuvem.
      setTransactions(finalTxs);
    }
    if (cloudData.goals !== undefined) setGoals(cloudData.goals);
    if (cloudData.openFinanceConnections !== undefined && cloudData.openFinanceConnections.length > 0) {
      setOpenFinanceConnections(cloudData.openFinanceConnections);
    }
  }, [user?.user_metadata, userStoragePrefix]);

  // 4. Hook de Sincronização em Nuvem (Debounced & Auto-Fetch)
  const { refreshFromCloud, notifyDirectMutation } = useFinanceCloudSync({
    user,
    effectiveUserId,
    isReadOnly,
    currentUser,
    accounts,
    creditCards,
    categories,
    tags,
    transactions,
    goals,
    openFinanceConnections,
    isInitialized,
    onCloudDataLoaded: handleCloudDataLoaded,
  });

  // Filtros de Transações por Período
  const filteredTransactions = useMemo(() => {
    // 1. Reconciliação do status de faturas pagas no cartão
    const { reconciled: cardReconciled } = reconcileCardInvoicesPaidStatus(transactions, creditCards);

    // 2. Reconcilia despesas decrescentes com despesas do mesmo mês e mesma nanoTag
    const reconciled = reconcileAllDecreasingExpenses(cardReconciled, creditCards, categories);

    return reconciled.filter(t => {
      if (t.creditCardId) {
        const card = creditCards.find(c => isSameId(c.id, t.creditCardId));
        const { year, month } = getTransactionInvoicePeriod(t, card);
        return year === selectedYear && month === selectedMonth;
      }
      if (!t.date) return false;
      const [tYear, tMonth] = t.date.split('-').map(Number);
      return tYear === selectedYear && (tMonth - 1) === selectedMonth;
    });
  }, [transactions, selectedYear, selectedMonth, creditCards, categories]);

  // Alertas Inteligentes
  const alerts = useMemo(() => {
    const raw = generateSmartAlerts(creditCards, transactions, categories, goals, selectedMonth, selectedYear);
    return raw.map(a => ({ ...a, isRead: readAlertIds.includes(a.id) }));
  }, [creditCards, transactions, categories, goals, selectedMonth, selectedYear, readAlertIds]);

  const unreadAlertsCount = alerts.filter(a => !a.isRead).length;

  // Saldo de cada conta calculado deterministicamente para o mês selecionado:
  // Iniciando o Mês + Entradas efetivadas do mês - Saídas efetivadas do mês
  const computedAccounts = useMemo(() => {
    return accounts.map(acc => ({
      ...acc,
      balance: calculateAccountMonthlyBalance(acc, transactions, selectedYear, selectedMonth).currentBalance,
    }));
  }, [accounts, transactions, selectedYear, selectedMonth]);

  // Resumo Financeiro
  const summary: FinancialSummary = useMemo(() => {
    let monthlyIncome = 0;
    let monthlyExpense = 0;
    let expectedMonthlyIncome = 0;
    let expectedMonthlyExpense = 0;
    let creditCardTotalInvoice = 0;

    filteredTransactions.forEach(t => {
      if (t.ignoreInTotals) return;
      if (/^Pagamento de Fatura\s*-\s*/i.test(t.description)) return;
      if (t.type === 'income' || (t.type === 'transfer' && t.countTransferAsIncome)) {
        expectedMonthlyIncome += t.amount;
        monthlyIncome += t.amount;
      } else if (t.type === 'expense') {
        expectedMonthlyExpense += t.amount;
        monthlyExpense += t.amount;
        if (t.creditCardId) creditCardTotalInvoice += t.amount;
      }
    });

    const totalBalance = computedAccounts
      .filter(a => !a.isArchived && a.includeInTotal)
      .reduce((sum, a) => sum + (a.balance || 0), 0);

    return {
      totalBalance,
      monthlyIncome,
      monthlyExpense,
      expectedMonthlyIncome,
      expectedMonthlyExpense,
      monthlySavings: monthlyIncome - monthlyExpense,
      creditCardTotalInvoice,
    };
  }, [filteredTransactions, computedAccounts]);

  const toggleCollapsedCategory = useCallback((categoryId: string) => {
    setCollapsedCategories(prev => {
      const isCollapsed = prev.includes(categoryId);
      const next = isCollapsed ? prev.filter(id => id !== categoryId) : [...prev, categoryId];

      if (user?.id) {
        upsertUserPreferencesToSupabase(user.id, {
          collapsed_categories: next,
        });
      }

      return next;
    });
  }, [user]);

  const collapseAllCategories = useCallback((categoryIds: string[]) => {
    setCollapsedCategories(categoryIds);
    if (user?.id) {
      upsertUserPreferencesToSupabase(user.id, {
        collapsed_categories: categoryIds,
      });
    }
  }, [user]);

  const expandAllCategories = useCallback(() => {
    setCollapsedCategories([]);
    if (user?.id) {
      upsertUserPreferencesToSupabase(user.id, {
        collapsed_categories: [],
      });
    }
  }, [user]);

  const handleReorderCategories = useCallback(async (orderedCategories: Category[], explicitDevice?: 'desktop' | 'mobile') => {
    setCategories(orderedCategories);

    // Determinar se a ação foi em desktop ou mobile
    const isMobile = explicitDevice
      ? explicitDevice === 'mobile'
      : (typeof window !== 'undefined' ? window.innerWidth < 768 : false);
    const deviceKey = isMobile ? 'category_order_mobile' : 'category_order_desktop';
    const orderIds = orderedCategories.map(c => c.id);

    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem(`${userStoragePrefix}${deviceKey}`, JSON.stringify(orderIds));
      }

      if (user?.id) {
        // Persistência oficial na tabela user_preferences
        upsertUserPreferencesToSupabase(user.id, {
          [isMobile ? 'mobile_category_order' : 'desktop_category_order']: orderIds,
        });

        const supabase = getSupabaseClient();
        if (supabase) {
          await supabase.auth.updateUser({
            data: { [deviceKey]: orderIds }
          });
        }
      }
    } catch (err) {
      console.error(`[FinanceContext] Erro ao salvar ${deviceKey}:`, err);
    }
  }, [user, userStoragePrefix]);

  // Função para persistir mapa de tetos mensais e nano-categorias no Supabase user_metadata e na tabela categories
  const persistMonthlyBudgetsToCloud = useCallback(async (updatedCategories: Category[]) => {
    const monthlyMap: Record<string, Record<string, number>> = {};
    const nanoMap: Record<string, NanoCategory[]> = {};

    updatedCategories.forEach(cat => {
      if (cat.monthlyBudgets && Object.keys(cat.monthlyBudgets).length > 0) {
        monthlyMap[cat.id] = cat.monthlyBudgets;
        monthlyMap[ensureValidUUID(cat.id)] = cat.monthlyBudgets;
      }
      if (cat.nanoCategories && cat.nanoCategories.length > 0) {
        nanoMap[cat.id] = cat.nanoCategories;
        nanoMap[ensureValidUUID(cat.id)] = cat.nanoCategories;
      }
    });

    try {
      if (user) {
        const supabase = getSupabaseClient();
        if (supabase) {
          // 1. Atualiza metadados do usuário no Supabase Auth
          await supabase.auth.updateUser({
            data: {
              category_monthly_budgets: monthlyMap,
              category_nano_categories: nanoMap,
            }
          });
          if (user.user_metadata) {
            user.user_metadata.category_monthly_budgets = monthlyMap;
            user.user_metadata.category_nano_categories = nanoMap;
          }

          // 2. Persiste imediatamente na tabela de categorias do Supabase
          const userId = ensureValidUUID(user.id);
          const categoriesPayload = updatedCategories.map(cat => ({
            id: ensureValidUUID(cat.id),
            user_id: userId,
            name: cat.name,
            type: cat.type,
            icon: cat.icon || 'Tag',
            color: cat.color || '#64748B',
            parent_id: cat.parentId ? ensureValidUUID(cat.parentId) : null,
            budget_limit: cat.budgetLimit || null,
            target_revenue_percentage: typeof cat.targetRevenuePercentage === 'number' ? cat.targetRevenuePercentage : null,
            is_default: cat.isDefault ?? false,
            is_archived: cat.isArchived ?? false,
            nano_categories: cat.nanoCategories || [],
          }));

          const { error: catErr } = await upsertCategoriesResilient(supabase, categoriesPayload);
          if (catErr) {
            console.warn('[FinanceContext] Erro ao persistir categorias no Supabase:', catErr.message);
          }
        }
      }
    } catch (err) {
      console.error('[FinanceContext] Erro ao sincronizar metadados de categorias com a nuvem:', err);
    }
  }, [user]);

  return (
    <FinanceContext.Provider
      value={{
        accounts: computedAccounts,
        creditCards,
        categories,
        tags,
        transactions,
        goals,
        alerts,
        openFinanceConnections,
        theme,
        toggleTheme: () => {
          setTheme(prev => {
            const next = prev === 'dark' ? 'light' : 'dark';
            if (user?.id) {
              upsertUserPreferencesToSupabase(user.id, { theme: next });
            }
            return next;
          });
        },
        isPrivacyMode,
        togglePrivacyMode: () => setIsPrivacyMode(prev => !prev),
        groupByCard,
        toggleGroupByCard,
        unreadAlertsCount,
        users,
        currentUser,
        switchUser: setCurrentUserId,
        addUser: data => setUsers(prev => [...prev, { ...data, id: 'user-' + Date.now(), createdAt: new Date().toISOString() }]),
        updateUser: (id, up) => setUsers(prev => prev.map(u => (u.id === id ? { ...u, ...up } : u))),
        deleteUser: id => setUsers(prev => prev.filter(u => u.id !== id)),
        selectedMonth,
        selectedYear,
        setSelectedMonth,
        setSelectedYear,
        addTransaction: tx => {
          transactionManager.addTransaction(tx, setTransactions, setAccounts, creditCards, categories, user?.id);
          notifyDirectMutation();
          if (user?.id) {
            // Persiste imediatamente na nuvem garantindo os dados da nova transação
            setTransactions(currentTxs => {
              const latestTx = currentTxs.find(t => 
                t.description === tx.description && 
                t.amount === tx.amount && 
                t.date === tx.date &&
                t.accountId === tx.accountId
              ) || currentTxs[0];
              if (latestTx && user?.id) {
                upsertTransactionsDirectlyToSupabase([latestTx], user.id);
              }
              return currentTxs;
            });
          }
        },
        importTransactions: txs => {
          transactionManager.importTransactions(txs, setTransactions, setAccounts, categories);
          notifyDirectMutation();
        },
        updateTransaction: (id, up, mode = 'single') => {
          transactionManager.updateTransaction(id, up, mode, transactions, setTransactions, setAccounts, creditCards, categories, user?.id);
          notifyDirectMutation();
          if (user?.id) {
            // Persiste imediatamente a transação alterada diretamente no Supabase
            setTransactions(currentTxs => {
              const updatedItems = currentTxs.filter(t => {
                if (mode === 'single') return t.id === id;
                const orig = transactions.find(o => o.id === id);
                if (!orig) return t.id === id;
                if (orig.recurringGroupId && t.recurringGroupId === orig.recurringGroupId) return true;
                if (orig.installmentGroupId && t.installmentGroupId === orig.installmentGroupId) return true;
                return t.id === id;
              });
              if (updatedItems.length > 0 && user?.id) {
                upsertTransactionsDirectlyToSupabase(updatedItems, user.id);
              }
              return currentTxs;
            });
          }
        },
        updateTransactionsBatch: (ids, up) => {
          transactionManager.updateTransactionsBatch(ids, up, transactions, setTransactions, setAccounts);
          notifyDirectMutation();
          if (user?.id) {
            setTransactions(currentTxs => {
              const idsSet = new Set(ids);
              const updatedItems = currentTxs.filter(t => idsSet.has(t.id));
              if (updatedItems.length > 0 && user?.id) {
                upsertTransactionsDirectlyToSupabase(updatedItems, user.id);
              }
              return currentTxs;
            });
          }
        },
        deleteTransaction: (id, mode = 'single') => transactionManager.deleteTransaction(id, mode, transactions, setTransactions, handleTransactionDeleted, currentUserId, setAccounts, creditCards, categories),
        addAccount: acc => {
          entityManager.addAccount(acc, setAccounts);
          notifyDirectMutation();
        },
        updateAccount: (id, up) => {
          entityManager.updateAccount(id, up, setAccounts);
          notifyDirectMutation();
          if (user?.id) {
            setAccounts(currentAccounts => {
              const updatedAcc = currentAccounts.find(a => a.id === id);
              if (updatedAcc && user?.id) {
                upsertAccountDirectlyToSupabase(updatedAcc, user.id);
              }
              return currentAccounts;
            });
          }
        },
        deleteAccount: id => {
          entityManager.deleteAccount(id, setAccounts);
          notifyDirectMutation();
        },
        addCreditCard: card => {
          entityManager.addCreditCard(card, setCreditCards);
          notifyDirectMutation();
        },
        updateCreditCard: (id, up) => {
          entityManager.updateCreditCard(id, up, setCreditCards);
          notifyDirectMutation();
          if (user?.id) {
            setCreditCards(currentCards => {
              const updatedCard = currentCards.find(c => c.id === id);
              if (updatedCard && user?.id) {
                upsertCreditCardDirectlyToSupabase(updatedCard, user.id);
              }
              return currentCards;
            });
          }
        },
        deleteCreditCard: id => {
          entityManager.deleteCreditCard(id, setCreditCards);
          notifyDirectMutation();
        },
        addCategory: cat => {
          entityManager.addCategory(cat, setCategories);
          if (cat.monthlyBudgets && Object.keys(cat.monthlyBudgets).length > 0) {
            setCategories(prev => {
              persistMonthlyBudgetsToCloud(prev);
              return prev;
            });
          }
        },
        updateCategory: (id, up) => {
          entityManager.updateCategory(id, up, setCategories);
          notifyDirectMutation();
          if (user?.id && (up.targetRevenuePercentage !== undefined || up.sortOrder !== undefined)) {
            const supabase = getSupabaseClient();
            if (supabase) {
              const directUpdate: Record<string, any> = {};
              if (up.targetRevenuePercentage !== undefined) {
                directUpdate.target_revenue_percentage =
                  typeof up.targetRevenuePercentage === 'number' ? up.targetRevenuePercentage : null;
              }
              if (up.sortOrder !== undefined) {
                directUpdate.sort_order = typeof up.sortOrder === 'number' ? up.sortOrder : null;
              }
              (supabase as any)
                .from('categories')
                .update(directUpdate)
                .eq('id', ensureValidUUID(id))
                .eq('user_id', ensureValidUUID(user.id))
                .then(({ error }: any) => {
                  if (error) {
                    console.warn('[FinanceContext] Erro ao atualizar target_revenue_percentage:', error.message);
                  }
                });
            }
          }
          setCategories(prev => {
            if (
              up.monthlyBudgets !== undefined ||
              up.nanoCategories !== undefined ||
              up.targetRevenuePercentage !== undefined
            ) {
              persistMonthlyBudgetsToCloud(prev);
            }
            return [...prev];
          });
        },
        deleteCategory: id => entityManager.deleteCategory(id, setCategories),
        reorderCategories: handleReorderCategories,
        collapsedCategories,
        toggleCollapsedCategory,
        collapseAllCategories,
        expandAllCategories,
        setCategoryMonthlyBudget: (categoryId, year, month, amount) => {
          const periodKey = `${year}-${String(month + 1).padStart(2, '0')}`;
          setCategories(prev => {
            const nextList = prev.map(c => {
              if (c.id !== categoryId) return c;
              const nextMonthly = { ...(c.monthlyBudgets || {}) };
              if (amount <= 0) {
                delete nextMonthly[periodKey];
              } else {
                nextMonthly[periodKey] = amount;
              }
              return { ...c, monthlyBudgets: nextMonthly };
            });
            persistMonthlyBudgetsToCloud(nextList);
            return nextList;
          });
        },
        applyDefaultBudgetsToMonth: (year, month) => {
          const periodKey = `${year}-${String(month + 1).padStart(2, '0')}`;
          setCategories(prev => {
            const nextList = prev.map(c => {
              if (c.type !== 'expense') return c;
              const defaultBudget = c.budgetLimit || 0;
              const nextMonthly = { ...(c.monthlyBudgets || {}) };
              if (defaultBudget > 0) {
                nextMonthly[periodKey] = defaultBudget;
              } else {
                delete nextMonthly[periodKey];
              }
              return { ...c, monthlyBudgets: nextMonthly };
            });
            persistMonthlyBudgetsToCloud(nextList);
            return nextList;
          });
        },
        replicateBudgetsToYear: (sourceYear, sourceMonth, targetYear) => {
          const sourceKey = `${sourceYear}-${String(sourceMonth + 1).padStart(2, '0')}`;
          setCategories(prev => {
            const nextList = prev.map(c => {
              if (c.type !== 'expense') return c;
              const sourceAmount =
                c.monthlyBudgets && typeof c.monthlyBudgets[sourceKey] === 'number'
                  ? c.monthlyBudgets[sourceKey]
                  : c.budgetLimit || 0;

              const nextMonthly = { ...(c.monthlyBudgets || {}) };
              for (let m = 1; m <= 12; m++) {
                const targetKey = `${targetYear}-${String(m).padStart(2, '0')}`;
                if (sourceAmount > 0) {
                  nextMonthly[targetKey] = sourceAmount;
                } else {
                  delete nextMonthly[targetKey];
                }
              }
              return { ...c, monthlyBudgets: nextMonthly };
            });
            persistMonthlyBudgetsToCloud(nextList);
            return nextList;
          });
        },
        addTag: tag => entityManager.addTag(tag, setTags),
        updateTag: (id, up) => entityManager.updateTag(id, up, tags, setTags, setTransactions),
        deleteTag: id => entityManager.deleteTag(id, tags, setTags, setTransactions),
        addGoal: goal => entityManager.addGoal(goal, setGoals),
        updateGoal: (id, up) => entityManager.updateGoal(id, up, setGoals),
        deleteGoal: id => entityManager.deleteGoal(id, setGoals),
        contributeToGoal: (goalId, amount, sourceAccountId, date, note) => {
          const accName = sourceAccountId
            ? accounts.find(a => a.id === sourceAccountId)?.name
            : undefined;
          const contributionDate = date || new Date().toISOString().split('T')[0];
          const newContribution = {
            id: `gc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            date: contributionDate,
            amount,
            accountId: sourceAccountId || undefined,
            accountName: accName,
            note: note?.trim() || undefined,
            createdAt: new Date().toISOString(),
          };

          setGoals(prev =>
            prev.map(g => {
              if (g.id !== goalId) return g;
              const nextCurrent = Number((g.currentAmount + amount).toFixed(2));
              const nextContributions = [newContribution, ...(g.contributions || [])];
              return {
                ...g,
                currentAmount: nextCurrent,
                contributions: nextContributions,
                completed: nextCurrent >= g.targetAmount,
              };
            })
          );
          if (sourceAccountId) {
            setAccounts(prev => prev.map(acc => (acc.id === sourceAccountId ? { ...acc, balance: acc.balance - amount } : acc)));
          }
          notifyDirectMutation();
        },
        deleteGoalContribution: (goalId, contributionId) => {
          setGoals(prev =>
            prev.map(g => {
              if (g.id !== goalId) return g;
              const target = (g.contributions || []).find(c => c.id === contributionId);
              if (!target) return g;
              const nextContributions = (g.contributions || []).filter(c => c.id !== contributionId);
              const nextCurrent = Math.max(0, Number((g.currentAmount - target.amount).toFixed(2)));
              return {
                ...g,
                currentAmount: nextCurrent,
                contributions: nextContributions,
                completed: nextCurrent >= g.targetAmount,
              };
            })
          );
          notifyDirectMutation();
        },
        pendingBankTransactions,
        connectBank: (id, name, itemId) => {
          const newConnId = 'of-conn-' + Date.now();
          const resolvedItemId = itemId || (id.startsWith('pluggy-') ? id.replace('pluggy-', '') : undefined);
          const newConnection: OpenFinanceConnection = {
            id: newConnId,
            institutionId: id,
            institutionName: name,
            itemId: resolvedItemId,
            status: 'connected',
            lastSyncAt: new Date().toISOString(),
            consentExpiresAt: new Date(Date.now() + 365 * 864e5).toISOString(),
            syncedAccountsCount: 2,
            syncedCardsCount: 1,
            autoSync: true,
            settings: { ...DEFAULT_SYNC_SETTINGS },
            createdAt: new Date().toISOString(),
          };

          setOpenFinanceConnections(prev => {
            const filtered = prev.filter(c => c.institutionName.toLowerCase() !== name.toLowerCase());
            return [...filtered, newConnection];
          });
        },
        updateBankSyncSettings: (connId, newSettings) => {
          setOpenFinanceConnections(prev =>
            prev.map(c =>
              c.id === connId
                ? { ...c, settings: { ...(c.settings || DEFAULT_SYNC_SETTINGS), ...newSettings } }
                : c
            )
          );
        },
        syncBankConnection: async id => {
          setOpenFinanceConnections(prev => prev.map(c => (c.id === id ? { ...c, status: 'syncing' } : c)));

          const conn = openFinanceConnections.find(c => c.id === id);
          if (!conn) return;

          const settings = conn.settings || DEFAULT_SYNC_SETTINGS;
          const targetAcc = accounts.find(a => a.name.toLowerCase().includes(conn.institutionName.toLowerCase())) || accounts[0];
          const targetCard = creditCards.find(c => c.name.toLowerCase().includes(conn.institutionName.toLowerCase())) || creditCards[0];

          // Se for uma conexão real Pluggy (id prefixado com 'pluggy-' ou com itemId definido)
          const rawItemId = conn.itemId || (conn.institutionId.startsWith('pluggy-') ? conn.institutionId.replace('pluggy-', '') : undefined);
          const isRealPluggy = Boolean(rawItemId) || conn.institutionName.toLowerCase().includes('ita');
          if (isRealPluggy) {
            try {
              const res = await fetch('/api/openfinance/sync', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  itemId: rawItemId || 'ea052172-2e4a-40e8-8dca-f7d1174f4aaf',
                  connectionId: conn.id,
                  institutionName: conn.institutionName,
                  targetAccountId: targetAcc?.id,
                  targetCardId: targetCard?.id,
                }),
              });

              if (res.ok) {
                const data = await res.json();
                if (data.pendingTransactions && data.pendingTransactions.length > 0) {
                  const shouldRequireApproval = settings.requireApproval !== false;
                  if (shouldRequireApproval) {
                    setPendingBankTransactions(prev => {
                      const existingIds = new Set(prev.map(p => p.bankTransactionId));
                      const newItems = data.pendingTransactions.filter((p: PendingBankTransaction) => !existingIds.has(p.bankTransactionId));
                      const merged = [...newItems, ...prev];
                      try {
                        localStorage.setItem(`${userStoragePrefix}pending_bank_txs`, JSON.stringify(merged));
                      } catch {}
                      return merged;
                    });
                  } else {
                    const toImport = data.pendingTransactions.map((p: PendingBankTransaction) => ({
                      description: p.description,
                      amount: p.amount,
                      date: p.date,
                      type: p.type,
                      categoryId: p.suggestedCategoryId,
                      accountId: p.accountId,
                      creditCardId: p.creditCardId,
                      paid: true,
                      notes: `Importado via Open Finance (${p.institutionName})`,
                      tags: ['open-finance', 'pluggy'],
                    }));
                    transactionManager.importTransactions(toImport, setTransactions, setAccounts, categories);
                  }
                }

                if (settings.syncBalance && typeof data.updatedBalance === 'number') {
                  const itauBalance = data.updatedBalance;
                  setAccounts(prev => {
                    const existingItau = prev.find(a =>
                      a.name.toLowerCase().includes('itaú') ||
                      a.name.toLowerCase().includes('itau') ||
                      (a.institution && a.institution.toLowerCase().includes('itau'))
                    );
                    if (existingItau) {
                      return prev.map(a => a.id === existingItau.id ? { ...a, balance: itauBalance } : a);
                    } else if (prev.length > 0) {
                      // Atualiza a primeira conta disponível como conta principal
                      return prev.map((a, i) => i === 0 ? { ...a, balance: itauBalance } : a);
                    } else {
                      // Se não houver conta cadastrada, cria a conta do Itaú com o saldo
                      return [{
                        id: 'acc-itau-' + Date.now(),
                        name: 'Itaú Unibanco',
                        type: 'checking',
                        balance: itauBalance,
                        initialBalance: itauBalance,
                        color: '#EC7000',
                        institution: 'Itaú Unibanco',
                        includeInTotal: true,
                        createdAt: new Date().toISOString(),
                      }];
                    }
                  });
                }
              }
            } catch (err) {
              console.error('[OpenFinance Real Sync Error]:', err);
            }

            setOpenFinanceConnections(prev =>
              prev.map(c => (c.id === id ? { ...c, status: 'connected', lastSyncAt: new Date().toISOString() } : c))
            );
            return;
          }

          // Fallback para conexões simuladas
          setTimeout(() => {
            if (settings.requireApproval) {
              const pendingItems = simulatePendingBankTransactions(conn, targetAcc?.id, targetCard?.id);
              setPendingBankTransactions(prev => {
                const existingIds = new Set(prev.map(p => p.bankTransactionId));
                const newItems = pendingItems.filter(p => !existingIds.has(p.bankTransactionId));
                return [...newItems, ...prev];
              });
            } else {
              const simTxs = simulateOpenFinanceSyncTransactions(conn.institutionName, targetAcc?.id);
              transactionManager.importTransactions(simTxs, setTransactions, setAccounts, categories);
            }

            if (settings.syncBalance && targetAcc) {
              setAccounts(prev =>
                prev.map(a =>
                  a.id === targetAcc.id
                    ? { ...a, balance: a.balance + (Math.floor(Math.random() * 50) + 10) }
                    : a
                )
              );
            }

            setOpenFinanceConnections(prev =>
              prev.map(c => (c.id === id ? { ...c, status: 'connected', lastSyncAt: new Date().toISOString() } : c))
            );
          }, 1200);
        },
        approveBankTransaction: (pendingId, overrides) => {
          const item = pendingBankTransactions.find(p => p.id === pendingId);
          if (!item) return;

          const newTx: Omit<Transaction, 'id' | 'createdAt'> = {
            description: overrides?.description || item.description,
            amount: overrides?.amount !== undefined ? overrides.amount : item.amount,
            date: overrides?.date || item.date,
            type: overrides?.type || item.type,
            categoryId: overrides?.categoryId || item.suggestedCategoryId,
            accountId: overrides?.accountId || item.accountId,
            creditCardId: overrides?.creditCardId || item.creditCardId,
            paid: true,
            notes: `Importado via Open Finance (${item.institutionName})`,
            tags: ['open-finance', 'conciliado'],
          };

          transactionManager.addTransaction(newTx, setTransactions, setAccounts);
          setPendingBankTransactions(prev => prev.filter(p => p.id !== pendingId));
        },
        discardBankTransaction: pendingId => {
          setPendingBankTransactions(prev => prev.filter(p => p.id !== pendingId));
        },
        linkBankTransaction: (pendingId, existingTxId) => {
          const item = pendingBankTransactions.find(p => p.id === pendingId);
          if (!item) return;

          // Marca a transação manual existente como conciliada via nota/tag
          transactionManager.updateTransaction(
            existingTxId,
            {
              paid: true,
              notes: `Conciliado com extrato Open Finance (${item.institutionName})`,
            },
            'single',
            transactions,
            setTransactions
          );

          setPendingBankTransactions(prev => prev.filter(p => p.id !== pendingId));
        },
        approveAllBankTransactions: () => {
          if (pendingBankTransactions.length === 0) return;

          const txsToImport: Omit<Transaction, 'id' | 'createdAt'>[] = pendingBankTransactions.map(item => ({
            description: item.description,
            amount: item.amount,
            date: item.date,
            type: item.type,
            categoryId: item.suggestedCategoryId,
            accountId: item.accountId,
            creditCardId: item.creditCardId,
            paid: true,
            notes: `Importado via Open Finance (${item.institutionName})`,
            tags: ['open-finance', 'conciliado'],
          }));

          transactionManager.importTransactions(txsToImport, setTransactions, setAccounts, categories);
          setPendingBankTransactions([]);
        },
        disconnectBank: id => setOpenFinanceConnections(prev => prev.filter(c => c.id !== id)),
        exportDatabaseBackup: () => JSON.stringify({ version: '3.1.0', exportedAt: new Date().toISOString(), accounts, creditCards, categories, tags, transactions, goals, openFinanceConnections }, null, 2),
        importDatabaseBackup: jsonStr => {
          try {
            const data = JSON.parse(jsonStr);
            if (!data.accounts || !data.transactions) return false;
            setAccounts(data.accounts || []);
            setCreditCards(data.creditCards || []);
            setCategories(data.categories || []);
            if (Array.isArray(data.tags)) setTags(data.tags);
            setTransactions(data.transactions || []);
            setGoals(data.goals || []);
            setOpenFinanceConnections(data.openFinanceConnections || []);
            return true;
          } catch {
            return false;
          }
        },
        markAlertAsRead: (alertId: string) => {
          setReadAlertIds(prev => {
            if (prev.includes(alertId)) return prev;
            const next = [...prev.slice(-49), alertId];
            if (user) {
              const supabase = getSupabaseClient();
              if (supabase) {
                supabase.auth.updateUser({
                  data: { read_alert_ids: next }
                }).catch(err => console.warn('[Supabase] Falha ao sincronizar alerta lido:', err));
              }
            }
            return next;
          });
        },
        markAllAlertsAsRead: () => {
          const allIds = Array.from(new Set([...readAlertIds, ...alerts.map(a => a.id)])).slice(-50);
          setReadAlertIds(allIds);
          if (user) {
            const supabase = getSupabaseClient();
            if (supabase) {
              supabase.auth.updateUser({
                data: { read_alert_ids: allIds }
              }).catch(err => console.warn('[Supabase] Falha ao sincronizar todos os alertas lidos:', err));
            }
          }
        },
        summary,
        filteredTransactions,
        refreshFromCloud,
        userId: effectiveUserId,
        isReadOnly,
        resetToDefaults: () => {
          setAccounts(INITIAL_ACCOUNTS);
          setCreditCards(INITIAL_CREDIT_CARDS);
          setCategories(INITIAL_CATEGORIES);
          setTransactions(INITIAL_TRANSACTIONS);
          setGoals(INITIAL_GOALS);
          setOpenFinanceConnections(INITIAL_OPEN_FINANCE_CONNECTIONS);
          setReadAlertIds([]);
        },
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
};

export const useFinance = () => {
  const context = useContext(FinanceContext);
  if (!context) throw new Error('useFinance deve ser usado dentro de um FinanceProvider');
  return context;
};
