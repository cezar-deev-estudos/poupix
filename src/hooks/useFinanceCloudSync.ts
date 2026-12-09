'use client';

import { useEffect, useRef, useCallback } from 'react';
import { User } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/supabase/client';
import { fetchAllFromSupabase, resetAuthMetadataSyncCache, syncAllToSupabase } from '@/lib/supabase/syncService';
import { buildTransactionSnapshotMap, getDirtyTransactions, getTransactionSyncSignature } from '@/lib/supabase/syncDiff';
import { Account, CreditCard, Category, Transaction, Goal, OpenFinanceConnection, UserProfile, Tag } from '@/types/finance';

interface UseFinanceCloudSyncProps {
  user: User | null;
  effectiveUserId?: string;
  isReadOnly?: boolean;
  currentUser: UserProfile;
  accounts: Account[];
  creditCards: CreditCard[];
  categories: Category[];
  tags: Tag[];
  transactions: Transaction[];
  goals: Goal[];
  openFinanceConnections: OpenFinanceConnection[];
  isInitialized: boolean;
  onCloudDataLoaded: (data: {
    accounts?: Account[];
    creditCards?: CreditCard[];
    categories?: Category[];
    tags?: Tag[];
    transactions?: Transaction[];
    goals?: Goal[];
    openFinanceConnections?: OpenFinanceConnection[];
  }, isForce?: boolean) => void;
}

export function useFinanceCloudSync({
  user,
  effectiveUserId,
  isReadOnly = false,
  currentUser,
  accounts,
  creditCards,
  categories,
  tags,
  transactions,
  goals,
  openFinanceConnections,
  isInitialized,
  onCloudDataLoaded,
}: UseFinanceCloudSyncProps) {
  const isFirstSyncDone = useRef(false);
  const isApplyingRemoteData = useRef(false);
  const isSyncingToCloud = useRef(false);
  const syncTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const lastSyncTimestampRef = useRef<number>(0);
  const hasPendingLocalChangesRef = useRef<boolean>(false);
  // Timestamp até o qual o loadCloudData deve ser bloqueado após um sync ou mutação local
  const blockRemoteFetchUntilRef = useRef<number>(0);

  // --- CIRCUITO DE EMERGÊNCIA (CIRCUIT BREAKER ANTI-LOOP) ---
  // Rastreia timestamps das últimas sincronizações para evitar rajadas e loops
  const syncHistoryTimestampsRef = useRef<number[]>([]);
  const isCircuitBreakerTrippedRef = useRef<boolean>(false);
  const circuitBreakerCooldownUntilRef = useRef<number>(0);

  // Armazena um fingerprint dos últimos dados enviados com sucesso para nunca reenviar dados idênticos
  const lastSyncedFingerprintRef = useRef<string>('');
  const lastSyncedTableFingerprintsRef = useRef<{
    accounts: string;
    cards: string;
    categories: string;
    tags: string;
    goals: string;
    openFinance: string;
  }>({
    accounts: '',
    cards: '',
    categories: '',
    tags: '',
    goals: '',
    openFinance: '',
  });
  const lastLoadedUserIdRef = useRef<string | null>(null);
  // Mapa de assinatura das transações já confirmadas na nuvem para envio estritamente diferencial
  const lastSyncedTxSnapshotsRef = useRef<Map<string, string>>(new Map());

  // Mantém referência sempre fresca do callback para evitar re-criação de loadCloudData
  const onCloudDataLoadedRef = useRef(onCloudDataLoaded);
  onCloudDataLoadedRef.current = onCloudDataLoaded;

  // Verifica se é seguro carregar dados da nuvem agora
  const canFetchFromCloud = useCallback((force: boolean): boolean => {
    if (force) return true;
    // Bloqueia se há alterações locais em fila ou gravação em andamento
    if (hasPendingLocalChangesRef.current) return false;
    if (isSyncingToCloud.current) return false;
    if (syncTimeoutRef.current !== null) return false;
    // Bloqueia se ainda estamos dentro do cooldown pós-sync ou pós-edição (15 segundos)
    if (Date.now() < blockRemoteFetchUntilRef.current) return false;
    // Throttle mínimo de 45 segundos entre buscas bem-sucedidas para economizar cota do Supabase
    if (Date.now() - lastSyncTimestampRef.current < 45000) return false;
    return true;
  }, []);

  // Função centralizada para carregar os dados mais recentes do Supabase
  const loadCloudData = useCallback(async (force: boolean = false) => {
    const targetUserId = effectiveUserId || user?.id;
    if (!targetUserId) return;
    if (!canFetchFromCloud(force)) return;

    if (force) {
      // Cancela qualquer envio pendente para não sobrescrever a nuvem com dados antigos locais
      if (syncTimeoutRef.current) {
        clearTimeout(syncTimeoutRef.current);
        syncTimeoutRef.current = null;
      }
      hasPendingLocalChangesRef.current = false;
      blockRemoteFetchUntilRef.current = 0;
    }

    try {
      const cloudData = await fetchAllFromSupabase(targetUserId);
      if (!cloudData) return;

      // Verifica novamente após o await
      if (!canFetchFromCloud(force)) return;

      isApplyingRemoteData.current = true;
      if (cloudData.transactions) {
        lastSyncedTxSnapshotsRef.current = buildTransactionSnapshotMap(cloudData.transactions);
      }
      onCloudDataLoadedRef.current(cloudData, force);
      isFirstSyncDone.current = true;
      lastSyncTimestampRef.current = Date.now();

      // Libera a flag após o React aplicar as atualizações de estado
      setTimeout(() => {
        isApplyingRemoteData.current = false;
      }, 500);
    } catch (err) {
      console.error('[CloudSync] Erro ao buscar dados da nuvem:', err);
      isApplyingRemoteData.current = false;
    }
  }, [user, effectiveUserId, canFetchFromCloud]);

  // Mantém loadCloudData e canFetchFromCloud em ref para o listener e timers
  const loadCloudDataRef = useRef(loadCloudData);
  loadCloudDataRef.current = loadCloudData;
  const canFetchRef = useRef(canFetchFromCloud);
  canFetchRef.current = canFetchFromCloud;

  // Referência para cancelar timeout de busca por Realtime
  const realtimeFetchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // 1. Carregamento inicial + Realtime sob demanda + Revalidação prudente por visibilidade
  useEffect(() => {
    if (!user) {
      isFirstSyncDone.current = false;
      lastLoadedUserIdRef.current = null;
      lastSyncedFingerprintRef.current = '';
      lastSyncedTableFingerprintsRef.current = {
        accounts: '',
        cards: '',
        categories: '',
        tags: '',
        goals: '',
        openFinance: '',
      };
      lastSyncedTxSnapshotsRef.current.clear();
      resetAuthMetadataSyncCache();
      return;
    }

    const targetUid = effectiveUserId || user.id;
    // Carregamento inicial forçado apenas quando o usuário alvo muda (evita duplicação)
    if (lastLoadedUserIdRef.current !== targetUid) {
      lastLoadedUserIdRef.current = targetUid;
      loadCloudDataRef.current(true);
    }

    const supabase = getSupabaseClient();
    let channel: any = null;

    if (supabase) {
      const realtimeUserId = effectiveUserId || user.id;
      // Inscrição no Realtime por tabela de transações com debounce de 4s e proteção anti-eco
      channel = supabase
        .channel(`finance-sync-${realtimeUserId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${realtimeUserId}` },
          () => {
            // Anti-eco: ignora eventos de Realtime se o próprio cliente realizou mutações nos últimos 15s
            if (Date.now() < blockRemoteFetchUntilRef.current) {
              return;
            }

            // Se houver alteração local em fila ou sincronização ativa/recente, ignora o Realtime
            if (canFetchRef.current(false)) {
              if (realtimeFetchTimeoutRef.current) clearTimeout(realtimeFetchTimeoutRef.current);
              realtimeFetchTimeoutRef.current = setTimeout(() => {
                if (canFetchRef.current(false)) {
                  loadCloudDataRef.current();
                }
              }, 4000);
            }
          }
        )
        .subscribe((status: string) => {
          if (status === 'SUBSCRIBED') {
            console.log('[CloudSync] Realtime conectado');
          }
        });
    }

    // Revalidação com a nuvem quando o app voltar ao primeiro plano de forma suave e espaçada
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const timeSinceLastSync = Date.now() - lastSyncTimestampRef.current;
        if (timeSinceLastSync > 30000 && canFetchRef.current(false)) {
          loadCloudDataRef.current();
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (realtimeFetchTimeoutRef.current) clearTimeout(realtimeFetchTimeoutRef.current);
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [user?.id, effectiveUserId]);

  // 2. Debounced Auto-Sync ao alterar dados locais com verificação de fingerprint (1500ms)
  useEffect(() => {
    if (!user || isReadOnly || !isInitialized || !isFirstSyncDone.current) return;
    // Não dispara sync se estamos aplicando dados vindos da nuvem
    if (isApplyingRemoteData.current) return;

    // Gera um resumo completo e leve (fingerprint) dos dados locais para saber se realmente mudou algo
    const accountsSummary = accounts
      .map(a => `${a.id}:${a.name}:${a.balance}:${a.initialBalance}:${JSON.stringify(a.monthlyStartingBalances || {})}:${a.includeInTotal ? '1' : '0'}:${a.showInDashboardCard === false ? '0' : '1'}:${a.isArchived ? '1' : '0'}`)
      .join(';');
    const cardsSummary = creditCards
      .map(c => `${c.id}:${c.name}:${c.limit}:${c.closingDay}:${c.dueDay}:${JSON.stringify(c.manualInvoiceStatus || {})}:${c.isArchived ? '1' : '0'}`)
      .join(';');
    const categoriesBudgetSummary = categories
      .map(c => `${c.id}:${c.name}:${c.budgetLimit || 0}:${c.targetRevenuePercentage ?? ''}:${c.isArchived ? '1' : '0'}:${JSON.stringify(c.monthlyBudgets || {})}:${JSON.stringify(c.nanoCategories || [])}`)
      .join(';');
    const transactionsChecksum = transactions.map(getTransactionSyncSignature).join(';');
    const goalsSummary = goals
      .map(g => `${g.id}:${g.name}:${g.targetAmount}:${g.currentAmount}:${JSON.stringify(g.contributions || [])}:${g.completed ? '1' : '0'}`)
      .join(';');
    const tagsSummary = tags.map(t => `${t.id}:${t.name}:${t.color}`).join(';');
    const openFinanceSummary = openFinanceConnections.map(o => `${o.id}:${o.status}:${o.lastSyncAt}`).join(';');
    const currentFingerprint = `${accountsSummary}|${cardsSummary}|${categoriesBudgetSummary}|${tagsSummary}|${transactionsChecksum}|${goalsSummary}|${openFinanceSummary}`;

    // Na primeira passagem pós-carregamento, apenas memoriza os fingerprints atuais sem reenviar tudo
    if (!lastSyncedFingerprintRef.current) {
      lastSyncedFingerprintRef.current = currentFingerprint;
      lastSyncedTableFingerprintsRef.current = {
        accounts: accountsSummary,
        cards: cardsSummary,
        categories: categoriesBudgetSummary,
        tags: tagsSummary,
        goals: goalsSummary,
        openFinance: openFinanceSummary,
      };
      return;
    }

    // Se o fingerprint for idêntico ao último sincronizado com sucesso, não faz nada
    if (lastSyncedFingerprintRef.current === currentFingerprint) {
      return;
    }

    // Verificação do Disjuntor (Circuit Breaker)
    const now = Date.now();
    if (isCircuitBreakerTrippedRef.current) {
      if (now < circuitBreakerCooldownUntilRef.current) {
        console.warn('[CloudSync Safety] Circuit Breaker ativo. Sincronização automática temporariamente suspensa para proteger sua cota do Supabase.');
        return;
      } else {
        // Cooldown expirou, desarma o disjuntor com cautela
        isCircuitBreakerTrippedRef.current = false;
        syncHistoryTimestampsRef.current = [];
        console.log('[CloudSync Safety] Circuit Breaker resetado.');
      }
    }

    // Limpa histórico mais antigo que 60 segundos
    syncHistoryTimestampsRef.current = syncHistoryTimestampsRef.current.filter(t => now - t < 60000);

    // Se houver mais de 15 disparos em 60s, aciona o disjuntor de emergência por 2 minutos
    if (syncHistoryTimestampsRef.current.length >= 15) {
      isCircuitBreakerTrippedRef.current = true;
      circuitBreakerCooldownUntilRef.current = now + 120000;
      console.error('[CloudSync Safety] ⚠️ ALERTA: Detectada alta frequência de sincronização (>15/min). Disjuntor de emergência ativado por 2 minutos para evitar estouro de cotas!');
      return;
    }

    hasPendingLocalChangesRef.current = true;
    if (realtimeFetchTimeoutRef.current) {
      clearTimeout(realtimeFetchTimeoutRef.current);
    }

    if (syncTimeoutRef.current) {
      clearTimeout(syncTimeoutRef.current);
    }

    // Debounce seguro de 2500ms para acumular edições e não bombardear o banco
    syncTimeoutRef.current = setTimeout(async () => {
      syncTimeoutRef.current = null;
      isSyncingToCloud.current = true;
      syncHistoryTimestampsRef.current.push(Date.now());
      try {
        const prevTables = lastSyncedTableFingerprintsRef.current;
        // Envia apenas as transações novas ou efetivamente alteradas desde o último sync confirmado
        const dirtyTransactions = getDirtyTransactions(transactions, lastSyncedTxSnapshotsRef.current);

        // Envia APENAS as tabelas cujo fingerprint mudou desde o último sync confirmado
        const result = await syncAllToSupabase({
          currentUser,
          accounts: accountsSummary !== prevTables.accounts ? accounts : [],
          creditCards: cardsSummary !== prevTables.cards ? creditCards : [],
          categories: categoriesBudgetSummary !== prevTables.categories ? categories : [],
          tags: tagsSummary !== prevTables.tags ? tags : [],
          transactions: dirtyTransactions,
          goals: goalsSummary !== prevTables.goals ? goals : [],
          openFinanceConnections: openFinanceSummary !== prevTables.openFinance ? openFinanceConnections : [],
        });

        if (result.success) {
          lastSyncTimestampRef.current = Date.now();
          lastSyncedFingerprintRef.current = currentFingerprint;
          lastSyncedTableFingerprintsRef.current = {
            accounts: accountsSummary,
            cards: cardsSummary,
            categories: categoriesBudgetSummary,
            tags: tagsSummary,
            goals: goalsSummary,
            openFinance: openFinanceSummary,
          };
          lastSyncedTxSnapshotsRef.current = buildTransactionSnapshotMap(transactions);
          // Cooldown de 15s após envio para impedir qualquer re-fetch de eco imediato
          blockRemoteFetchUntilRef.current = Date.now() + 15000;
          console.log(`[CloudSync] Dados sincronizados com a nuvem com sucesso (${dirtyTransactions.length} transações enviadas)`);
        } else {
          console.warn('[CloudSync] Sincronização retornou erro; snapshot preservado para nova tentativa:', result.error || result.message);
        }
      } catch (err) {
        console.error('[CloudSync] Falha no auto-sync:', err);
      } finally {
        isSyncingToCloud.current = false;
        hasPendingLocalChangesRef.current = false;
      }
    }, 1500);

    return () => {
      if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    };
  }, [user, isInitialized, currentUser, accounts, creditCards, categories, tags, transactions, goals, openFinanceConnections]);

  const refreshFromCloud = useCallback(async () => {
    await loadCloudDataRef.current(true);
  }, []);

  const notifyDirectMutation = useCallback(() => {
    blockRemoteFetchUntilRef.current = Date.now() + 15000;
    lastSyncTimestampRef.current = Date.now();
  }, []);

  return { refreshFromCloud, notifyDirectMutation };
}
