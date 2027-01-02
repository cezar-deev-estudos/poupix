import { getSupabaseClient } from './client'
import { Account, CreditCard, Category, Transaction, Goal, OpenFinanceConnection, UserProfile, Tag } from '@/types/finance'
import { isSameId } from '@/lib/invoiceHelpers'
import { getAuthMetadataSignature } from './syncDiff'
import { MonitorThresholds } from './supabaseMonitor'

// Cache em memória do último snapshot de user_metadata enviado ao Auth por usuário
const lastSyncedAuthMetadataByUser = new Map<string, string>()

export const resetAuthMetadataSyncCache = (userId?: string) => {
  if (userId) {
    lastSyncedAuthMetadataByUser.delete(ensureValidUUID(userId))
  } else {
    lastSyncedAuthMetadataByUser.clear()
  }
}

export interface CloudSyncResult {
  success: boolean
  message: string
  error?: string
}

// Helper para validar ou gerar UUID compatível com PostgreSQL
export const ensureValidUUID = (id?: string | null): string => {
  if (!id) return crypto.randomUUID()
  // Se já for um UUID válido no padrão standard
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  if (uuidRegex.test(id)) return id

  // Gerar um UUID determinístico simples baseado na string para manter referências entre contas/categorias/transações
  let hash = 0
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) - hash) + id.charCodeAt(i)
    hash |= 0
  }
  const hex = Math.abs(hash).toString(16).padStart(8, '0')
  return `00000000-0000-4000-8000-${hex.repeat(2).substring(0, 12)}`
}

// Helper resiliente para upsert de categorias: se alguma coluna opcional não existir no banco,
// remove APENAS a coluna reportada no erro do PostgreSQL/PostgREST, preservando target_revenue_percentage.
export const upsertCategoriesResilient = async (
  supabase: ReturnType<typeof getSupabaseClient>,
  categoriesPayload: Record<string, any>[]
): Promise<{ error: any | null }> => {
  if (!supabase || categoriesPayload.length === 0) return { error: null }

  let currentPayload = categoriesPayload
  for (let attempt = 0; attempt < 6; attempt++) {
    const { error } = await supabase.from('categories').upsert(currentPayload as any)
    if (!error) return { error: null }

    const msg = String(error.message || '')
    // Detecta o nome exato da coluna ausente em mensagens do PostgREST ou PostgreSQL
    const missingColMatch =
      msg.match(/Could not find the '([^']+)' column/i) ||
      msg.match(/column "([^"]+)" of relation "categories" does not exist/i) ||
      msg.match(/column categories\.([a-z0-9_]+) does not exist/i)

    if (missingColMatch && missingColMatch[1]) {
      const colToStrip = missingColMatch[1]
      if (colToStrip in currentPayload[0]) {
        currentPayload = currentPayload.map(row => {
          const copy = { ...row }
          delete copy[colToStrip]
          return copy
        })
        continue
      }
    }

    return { error }
  }

  return { error: null }
}

// 1. Sincronização Geral para Nuvem (Supabase)
export const syncAllToSupabase = async (data: {
  currentUser: UserProfile
  accounts: Account[]
  creditCards: CreditCard[]
  categories: Category[]
  tags?: Tag[]
  transactions: Transaction[]
  goals: Goal[]
  openFinanceConnections: OpenFinanceConnection[]
}, options?: {
  forceAuthMetadataSync?: boolean
}): Promise<CloudSyncResult> => {
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { success: false, message: 'Supabase não configurado.' }
  }

  const userId = ensureValidUUID(data.currentUser.id)

  try {
    // 1. Sincronizar Perfil
    const { error: profileErr } = await supabase.from('profiles').upsert({
      id: userId,
      email: data.currentUser.email,
      name: data.currentUser.name,
      avatar_url: data.currentUser.avatarUrl || null,
      role: data.currentUser.role,
      currency: data.currentUser.currency || 'BRL',
      monthly_income_target: data.currentUser.monthlyIncomeTarget || 0,
    } as any)
    if (profileErr) console.warn('[Supabase Sync] Erro no perfil:', profileErr.message)

    // 2. Sincronizar Categorias (Necessário antes das Transações por causa de FK)
    const validCategoryIds = new Set<string>()
    if (data.categories.length > 0) {
      const categoriesPayload = data.categories.map(cat => {
        const catUuid = ensureValidUUID(cat.id)
        validCategoryIds.add(catUuid)
        return {
          id: catUuid,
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
          auto_sum_subcategories: cat.autoSumSubcategories ?? false,
          nano_categories: cat.nanoCategories || [],
          sort_order: typeof cat.sortOrder === 'number' ? cat.sortOrder : null,
        }
      })
      const { error: catErr } = await upsertCategoriesResilient(supabase, categoriesPayload)
      if (catErr) {
        console.warn('[Supabase Sync] Erro ao sincronizar categorias:', catErr.message)
      }

      // Persistir também o mapa de tetos mensais e nano-categorias nos metadados do usuário para redundância e resiliência
      const monthlyMap: Record<string, Record<string, number>> = {};
      const nanoMap: Record<string, any[]> = {};
      data.categories.forEach(cat => {
        if (cat.monthlyBudgets && Object.keys(cat.monthlyBudgets).length > 0) {
          monthlyMap[cat.id] = cat.monthlyBudgets;
          monthlyMap[ensureValidUUID(cat.id)] = cat.monthlyBudgets;
        }
        if (cat.nanoCategories && cat.nanoCategories.length > 0) {
          nanoMap[cat.id] = cat.nanoCategories;
          nanoMap[ensureValidUUID(cat.id)] = cat.nanoCategories;
        }
      });

      if (Object.keys(monthlyMap).length > 0 || Object.keys(nanoMap).length > 0) {
        const authMetadataSig = getAuthMetadataSignature(monthlyMap, nanoMap);
        const shouldUpdateAuthMetadata =
          options?.forceAuthMetadataSync ||
          lastSyncedAuthMetadataByUser.get(userId) !== authMetadataSig;

        if (shouldUpdateAuthMetadata) {
          const { error: authMetaErr } = await supabase.auth.updateUser({
            data: {
              category_monthly_budgets: monthlyMap,
              category_nano_categories: nanoMap,
            }
          });
          if (authMetaErr) {
            console.warn('[Supabase Sync] Aviso ao atualizar user_metadata:', authMetaErr.message);
          } else {
            lastSyncedAuthMetadataByUser.set(userId, authMetadataSig);
          }
        }
      }
    }

    // 2.1. Sincronizar Tags
    if (data.tags && data.tags.length > 0) {
      const tagsPayload = data.tags.map(tag => ({
        id: ensureValidUUID(tag.id),
        user_id: userId,
        name: tag.name,
        color: tag.color || '#3B82F6',
        created_at: tag.createdAt || new Date().toISOString(),
      }))
      const { error: tagErr } = await supabase.from('tags').upsert(tagsPayload as any)
      if (tagErr) console.warn('[Supabase Sync] Erro em tags:', tagErr.message)
    }

    // 3. Sincronizar Contas
    const validAccountIds = new Set<string>()
    if (data.accounts.length > 0) {
      const accountsPayload = data.accounts.map(acc => {
        const accUuid = ensureValidUUID(acc.id)
        validAccountIds.add(accUuid)
        return {
          id: accUuid,
          user_id: userId,
          name: acc.name,
          type: acc.type,
          balance: acc.balance || 0,
          initial_balance: acc.initialBalance || 0,
          monthly_starting_balances: acc.monthlyStartingBalances || {},
          color: acc.color || '#10B981',
          institution: acc.institution || null,
          include_in_total: acc.includeInTotal ?? true,
          show_in_dashboard_card: acc.showInDashboardCard ?? true,
          created_at: acc.createdAt || new Date().toISOString(),
        }
      })
      const { error: accErr } = await supabase.from('accounts').upsert(accountsPayload as any)
      if (accErr) {
        const fallbackAccPayload = accountsPayload.map(({ monthly_starting_balances, show_in_dashboard_card, ...rest }: any) => rest)
        const { error: fbAccErr } = await supabase.from('accounts').upsert(fallbackAccPayload as any)
        if (fbAccErr) console.warn('[Supabase Sync] Erro em contas:', fbAccErr.message)
      }
    }

    // 4. Sincronizar Cartões
    const validCardIds = new Set<string>()
    if (data.creditCards.length > 0) {
      const cardsPayload = data.creditCards.map(c => {
        const directId = c.id
        const cardUuid = ensureValidUUID(c.id)
        validCardIds.add(directId)
        validCardIds.add(cardUuid)
        return {
          id: cardUuid,
          user_id: userId,
          name: c.name,
          limit_amount: c.limit || 0,
          closing_day: c.closingDay || 1,
          due_day: c.dueDay || 10,
          color: c.color || '#8B5CF6',
          brand: c.brand || 'mastercard',
          manual_invoice_status: c.manualInvoiceStatus || {},
          created_at: c.createdAt || new Date().toISOString(),
        }
      })
      const { error: cardErr } = await supabase.from('credit_cards').upsert(cardsPayload as any)
      if (cardErr) console.warn('[Supabase Sync] Erro em cartões:', cardErr.message)
    }

    // 5. Sincronizar Transações (Sanitizando FKs para evitar erro de violação)
    if (data.transactions.length > 0) {
      const txPayload = data.transactions.map(tx => {
        const accId = tx.accountId ? ensureValidUUID(tx.accountId) : null
        const destAccId = tx.destinationAccountId ? ensureValidUUID(tx.destinationAccountId) : null
        // Resiliência no cartão: preserva o ID direto do cartão ou UUID válido
        let cardId: string | null = null
        if (tx.creditCardId) {
          const directCardId = tx.creditCardId
          const uuidCardId = ensureValidUUID(tx.creditCardId)
          if (validCardIds.has(directCardId) || validCardIds.has(uuidCardId) || data.creditCards.some(c => isSameId(c.id, tx.creditCardId))) {
            cardId = uuidCardId
          } else {
            cardId = uuidCardId // Preserva mesmo se ainda não constar no cache local
          }
        }
        const catId = tx.categoryId ? ensureValidUUID(tx.categoryId) : null

        return {
          id: ensureValidUUID(tx.id),
          user_id: userId,
          account_id: accId && (validAccountIds.size === 0 || validAccountIds.has(accId)) ? accId : null,
          destination_account_id: destAccId && (validAccountIds.size === 0 || validAccountIds.has(destAccId)) ? destAccId : null,
          credit_card_id: cardId,
          category_id: catId && (validCategoryIds.size === 0 || validCategoryIds.has(catId)) ? catId : null,
          type: tx.type,
          amount: Number(tx.amount) || 0,
          description: tx.description || 'Lançamento',
          date: tx.date || new Date().toISOString().split('T')[0],
          paid: tx.paid ?? true,
          is_recurring: tx.isRecurring ?? false,
          recurring_period: tx.recurringPeriod || null,
          recurring_group_id: tx.recurringGroupId || null,
          installment_current: tx.installmentCurrent || null,
          installment_total: tx.installmentTotal || null,
          installment_group_id: tx.installmentGroupId || null,
          ignore_in_totals: tx.ignoreInTotals ?? false,
          count_transfer_as_income: tx.countTransferAsIncome ?? false,
          invoice_date: tx.invoiceDate || null,
          is_favorite: tx.isFavorite ?? false,
          is_fixed_cost: tx.isFixedCost ?? false,
          is_decreasing: tx.isDecreasing ?? false,
          initial_amount: tx.isDecreasing ? (tx.initialAmount !== undefined ? tx.initialAmount : tx.amount) : (tx.initialAmount ?? null),
          linked_decreasing_id: tx.linkedDecreasingId ? ensureValidUUID(tx.linkedDecreasingId) : null,
          attachment_url: tx.attachmentUrl || null,
          tags: tx.tags || [],
          notes: tx.notes || null,
          location: tx.location || null,
          created_at: tx.createdAt || new Date().toISOString(),
        }
      })
      const { error: txErr } = await supabase.from('transactions').upsert(txPayload as any)
      if (txErr) {
        console.warn('[Supabase Sync] Tentando fallback para transações essenciais:', txErr.message)
        // Fallback básico com colunas fundamentais
        const essentialPayload = data.transactions.map(tx => {
          const accId = tx.accountId ? ensureValidUUID(tx.accountId) : null
          const destAccId = tx.destinationAccountId ? ensureValidUUID(tx.destinationAccountId) : null
          const cardId = tx.creditCardId ? ensureValidUUID(tx.creditCardId) : null
          const catId = tx.categoryId ? ensureValidUUID(tx.categoryId) : null

          return {
            id: ensureValidUUID(tx.id),
            user_id: userId,
            account_id: accId && (validAccountIds.size === 0 || validAccountIds.has(accId)) ? accId : null,
            destination_account_id: destAccId && (validAccountIds.size === 0 || validAccountIds.has(destAccId)) ? destAccId : null,
            credit_card_id: cardId,
            category_id: catId && (validCategoryIds.size === 0 || validCategoryIds.has(catId)) ? catId : null,
            type: tx.type,
            amount: Number(tx.amount) || 0,
            description: tx.description || 'Lançamento',
            date: tx.date || new Date().toISOString().split('T')[0],
            paid: tx.paid ?? true,
            is_recurring: tx.isRecurring ?? false,
            recurring_period: tx.recurringPeriod || null,
            installment_current: tx.installmentCurrent || null,
            installment_total: tx.installmentTotal || null,
            created_at: tx.createdAt || new Date().toISOString(),
          }
        })
        const { error: fallbackErr } = await supabase.from('transactions').upsert(essentialPayload as any)
        if (fallbackErr) {
          console.error('[Supabase Sync] Falha crítica em transações:', fallbackErr.message)
        } else {
          console.log('[Supabase Sync] Transações sincronizadas via fallback essencial com sucesso!')
        }
      }
    }

    // 6. Sincronizar Metas
    if (data.goals.length > 0) {
      const goalsPayload = data.goals.map(g => ({
        id: ensureValidUUID(g.id),
        user_id: userId,
        name: g.name,
        target_amount: g.targetAmount || 0,
        current_amount: g.currentAmount || 0,
        target_date: g.targetDate || new Date().toISOString().split('T')[0],
        category: g.category || null,
        account_id: g.accountId && validAccountIds.has(ensureValidUUID(g.accountId)) ? ensureValidUUID(g.accountId) : null,
        color: g.color || '#06B6D4',
        icon: g.icon || 'Target',
        contributions: Array.isArray(g.contributions) ? g.contributions : [],
        completed: g.completed ?? false,
        created_at: g.createdAt || new Date().toISOString(),
      }))
      const { error: goalErr } = await supabase.from('goals').upsert(goalsPayload as any)
      if (goalErr) {
        const fallbackGoalsPayload = goalsPayload.map(({ contributions, ...rest }: any) => rest)
        const { error: fbGoalErr } = await supabase.from('goals').upsert(fallbackGoalsPayload as any)
        if (fbGoalErr) console.warn('[Supabase Sync] Erro em metas:', fbGoalErr.message)
      }
    }

    // 7. Sincronizar Conexões Open Finance
    if (data.openFinanceConnections && data.openFinanceConnections.length > 0) {
      const ofPayload = data.openFinanceConnections.map(o => ({
        id: ensureValidUUID(o.id),
        user_id: userId,
        institution_id: o.institutionId,
        institution_name: o.institutionName,
        status: o.status,
        last_sync_at: o.lastSyncAt,
        consent_expires_at: o.consentExpiresAt,
        synced_accounts_count: o.syncedAccountsCount,
        synced_cards_count: o.syncedCardsCount,
        auto_sync: o.autoSync,
        created_at: o.createdAt,
      }))
      const { error: ofErr } = await supabase.from('open_finance_connections').upsert(ofPayload as any)
      if (ofErr) console.warn('[Supabase Sync] Erro em conexões Open Finance:', ofErr.message)
    }

    return {
      success: true,
      message: 'Dados sincronizados com sucesso!',
    }
  } catch (error: any) {
    console.error('[Supabase Sync Error]', error)
    return {
      success: false,
      message: 'Erro ao sincronizar com o Supabase',
      error: error?.message || String(error),
    }
  }
}

// 2. Busca Todos os Dados da Nuvem e Converte para Tipos do App
export async function fetchReadOnlyOwnerId(viewerUserId: string): Promise<string | null> {
  const supabase = getSupabaseClient()
  if (!supabase || !viewerUserId) return null
  try {
    const { data, error } = await (supabase as any)
      .from('account_viewers')
      .select('owner_id, is_active')
      .eq('viewer_id', ensureValidUUID(viewerUserId))
      .eq('is_active', true)
      .limit(1)
      .maybeSingle()
    if (error || !data?.owner_id) return null
    return String(data.owner_id)
  } catch {
    return null
  }
}

// Helper com paginação automática para contornar o limite padrão de 1.000 linhas do PostgREST/Supabase
const fetchAllUserTransactions = async (
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  userId: string
): Promise<{ data: any[]; error: any | null }> => {
  const PAGE_SIZE = 1000
  const MAX_PAGES = 50
  const allRows: any[] = []

  for (let page = 0; page < MAX_PAGES; page++) {
    const from = page * PAGE_SIZE
    const to = from + PAGE_SIZE - 1
    const { data, error } = await supabase
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .order('id', { ascending: true })
      .range(from, to)

    if (error) {
      return { data: allRows, error }
    }
    if (!data || data.length === 0) break

    allRows.push(...data)
    if (data.length < PAGE_SIZE) break
  }

  return { data: allRows, error: null }
}

export const fetchAllFromSupabase = async (userId: string) => {
  const supabase = getSupabaseClient()
  if (!supabase) return null

  try {
    // Usando allSettled para que falhas em tabelas individuais (ex: open_finance_connections)
    // não bloqueiem a sincronização das demais tabelas
    const [accRes, cardRes, catRes, tagRes, txRes, goalRes, ofRes] = await Promise.allSettled([
      supabase.from('accounts').select('*').eq('user_id', userId),
      supabase.from('credit_cards').select('*').eq('user_id', userId),
      supabase.from('categories').select('*').eq('user_id', userId),
      supabase.from('tags').select('*').eq('user_id', userId),
      fetchAllUserTransactions(supabase, userId),
      supabase.from('goals').select('*').eq('user_id', userId),
      supabase.from('open_finance_connections').select('*').eq('user_id', userId),
    ])

    const getResData = (res: PromiseSettledResult<any>) => {
      if (res.status === 'fulfilled') return res.value.data || []
      return []
    }

    const accounts: Account[] = getResData(accRes).map((a: any) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      balance: Number(a.balance) || 0,
      initialBalance: Number(a.initial_balance) || 0,
      monthlyStartingBalances:
        a.monthly_starting_balances && typeof a.monthly_starting_balances === 'object'
          ? a.monthly_starting_balances
          : undefined,
      color: a.color,
      institution: a.institution || undefined,
      includeInTotal: a.include_in_total ?? true,
      showInDashboardCard: a.show_in_dashboard_card ?? true,
      createdAt: a.created_at,
    }))

    const creditCards: CreditCard[] = getResData(cardRes).map((c: any) => ({
      id: c.id,
      name: c.name,
      limit: Number(c.limit_amount) || 0,
      closingDay: c.closing_day,
      dueDay: c.due_day,
      color: c.color,
      brand: c.brand,
      manualInvoiceStatus: c.manual_invoice_status || undefined,
      createdAt: c.created_at,
    }))

    const categories: Category[] = getResData(catRes).map((cat: any) => ({
      id: cat.id,
      name: cat.name,
      type: cat.type,
      icon: cat.icon,
      color: cat.color,
      parentId: cat.parent_id || undefined,
      budgetLimit: cat.budget_limit ? Number(cat.budget_limit) : undefined,
      targetRevenuePercentage: cat.target_revenue_percentage !== null && cat.target_revenue_percentage !== undefined ? Number(cat.target_revenue_percentage) : undefined,
      isDefault: cat.is_default ?? false,
      isArchived: cat.is_archived ?? false,
      autoSumSubcategories: cat.auto_sum_subcategories ?? false,
      nanoCategories: Array.isArray(cat.nano_categories) && cat.nano_categories.length > 0 ? cat.nano_categories : undefined,
      sortOrder: cat.sort_order !== null && cat.sort_order !== undefined ? Number(cat.sort_order) : undefined,
    }))

    const tags: Tag[] = getResData(tagRes).map((t: any) => ({
      id: t.id,
      name: t.name,
      color: t.color || '#3B82F6',
      createdAt: t.created_at,
    }))

    const transactions: Transaction[] = getResData(txRes).map((t: any) => ({
      id: t.id,
      description: t.description,
      amount: Number(t.amount) || 0,
      date: t.date,
      type: t.type,
      categoryId: t.category_id || '',
      accountId: t.account_id || undefined,
      destinationAccountId: t.destination_account_id || undefined,
      creditCardId: t.credit_card_id || undefined,
      paid: t.paid ?? false,
      isRecurring: t.is_recurring ?? false,
      recurringPeriod: t.recurring_period || undefined,
      recurringGroupId: t.recurring_group_id || undefined,
      installmentCurrent: t.installment_current || undefined,
      installmentTotal: t.installment_total || undefined,
      installmentGroupId: t.installment_group_id || undefined,
      ignoreInTotals: t.ignore_in_totals ?? false,
      countTransferAsIncome: t.count_transfer_as_income ?? false,
      invoiceDate: t.invoice_date || undefined,
      isFavorite: t.is_favorite ?? false,
      isFixedCost: t.is_fixed_cost ?? false,
      isDecreasing: t.is_decreasing ?? false,
      initialAmount: t.initial_amount !== null && t.initial_amount !== undefined ? Number(t.initial_amount) : undefined,
      linkedDecreasingId: t.linked_decreasing_id || undefined,
      attachmentUrl: t.attachment_url || undefined,
      tags: t.tags || [],
      notes: t.notes || undefined,
      location: t.location || undefined,
      createdAt: t.created_at,
    }))

    const goals: Goal[] = getResData(goalRes).map((g: any) => ({
      id: g.id,
      name: g.name,
      targetAmount: Number(g.target_amount) || 0,
      currentAmount: Number(g.current_amount) || 0,
      targetDate: g.target_date,
      category: g.category || undefined,
      accountId: g.account_id || undefined,
      color: g.color,
      icon: g.icon,
      contributions: Array.isArray(g.contributions) ? g.contributions : [],
      completed: g.completed ?? false,
      createdAt: g.created_at,
    }))

    const openFinanceConnections: OpenFinanceConnection[] = getResData(ofRes).map((o: any) => ({
      id: o.id,
      institutionId: o.institution_id,
      institutionName: o.institution_name,
      status: o.status,
      lastSyncAt: o.last_sync_at,
      consentExpiresAt: o.consent_expires_at,
      syncedAccountsCount: o.syncedAccountsCount || 1,
      syncedCardsCount: o.syncedCardsCount || 1,
      autoSync: o.auto_sync ?? true,
      createdAt: o.created_at,
    }))

    return {
      accounts,
      creditCards,
      categories,
      tags,
      transactions,
      goals,
      openFinanceConnections,
    }
  } catch (err) {
    console.error('[Supabase Fetch Error]', err)
    return null
  }
}

// 3. Exclusão Direta de Transações no Supabase
export const deleteTransactionFromSupabase = async (
  txId: string,
  recurringGroupId?: string,
  installmentGroupId?: string,
  mode: 'single' | 'following' | 'all' = 'single',
  userId?: string,
  deletedIds?: string[]
) => {
  const supabase = getSupabaseClient()
  if (!supabase) return

  try {
    let effectiveUserId = userId ? ensureValidUUID(userId) : undefined

    // Se o userId não veio passado, tenta obter o ID do usuário autenticado atual na sessão Supabase
    if (!effectiveUserId) {
      const { data: { user } } = await supabase.auth.getUser()
      if (user?.id) {
        effectiveUserId = ensureValidUUID(user.id)
      }
    }

    // Se temos uma lista explícita de IDs a excluir, apaga todos via 'in'
    if (deletedIds && deletedIds.length > 0) {
      const allUuids = Array.from(new Set(deletedIds.flatMap(id => [id, ensureValidUUID(id)])))
      let query = supabase.from('transactions').delete()
      if (effectiveUserId) query = query.eq('user_id', effectiveUserId)
      const { error: delErr } = await query.in('id', allUuids)
      if (delErr) console.error('[Supabase Delete Tx In Error]:', delErr)
    }

    // Se a exclusão for por grupo de parcelamento ou recorrência, garante remoção adicional no Supabase pelo group_id
    if (mode === 'all') {
      let groupQuery = supabase.from('transactions').delete()
      if (effectiveUserId) groupQuery = groupQuery.eq('user_id', effectiveUserId)

      if (recurringGroupId) {
        const { error: delErr } = await groupQuery.eq('recurring_group_id', recurringGroupId)
        if (delErr) console.error('[Supabase Delete Tx Recurring All Error]:', delErr)
      } else if (installmentGroupId) {
        const { error: delErr } = await groupQuery.eq('installment_group_id', installmentGroupId)
        if (delErr) console.error('[Supabase Delete Tx Installment All Error]:', delErr)
      }
      return
    }

    if (!deletedIds || deletedIds.length === 0) {
      const uuid = ensureValidUUID(txId)
      let query = supabase.from('transactions').delete()
      if (effectiveUserId) query = query.eq('user_id', effectiveUserId)
      const { error: delErr } = uuid === txId
        ? await query.eq('id', uuid)
        : await query.or(`id.eq.${uuid},id.eq.${txId}`)
      if (delErr) console.error('[Supabase Delete Tx Single Error]:', delErr)
    }
  } catch (err) {
    console.error('[Supabase Delete Tx Exception]', err)
  }
}

// 4. Salvar / Atualizar Transações Imediatamente no Supabase (Direto e Atômico)
export const upsertTransactionsDirectlyToSupabase = async (
  txs: Transaction[],
  userId: string
): Promise<void> => {
  const supabase = getSupabaseClient()
  if (!supabase || !userId || txs.length === 0) return

  try {
    const userUuid = ensureValidUUID(userId)
    const payload = txs.map(tx => {
      const cardId = tx.creditCardId ? ensureValidUUID(tx.creditCardId) : null
      return {
        id: ensureValidUUID(tx.id),
        user_id: userUuid,
        account_id: tx.accountId ? ensureValidUUID(tx.accountId) : null,
        destination_account_id: tx.destinationAccountId ? ensureValidUUID(tx.destinationAccountId) : null,
        credit_card_id: cardId,
        category_id: tx.categoryId ? ensureValidUUID(tx.categoryId) : null,
        type: tx.type,
        amount: Number(tx.amount) || 0,
        description: tx.description || 'Lançamento',
        date: tx.date || new Date().toISOString().split('T')[0],
        paid: tx.paid ?? true,
        is_recurring: tx.isRecurring ?? false,
        recurring_period: tx.recurringPeriod || null,
        recurring_group_id: tx.recurringGroupId || null,
        installment_current: tx.installmentCurrent || null,
        installment_total: tx.installmentTotal || null,
        installment_group_id: tx.installmentGroupId || null,
        ignore_in_totals: tx.ignoreInTotals ?? false,
        count_transfer_as_income: tx.countTransferAsIncome ?? false,
        invoice_date: tx.invoiceDate || null,
        is_favorite: tx.isFavorite ?? false,
        is_fixed_cost: tx.isFixedCost ?? false,
        is_decreasing: tx.isDecreasing ?? false,
        initial_amount: tx.isDecreasing ? (tx.initialAmount !== undefined ? tx.initialAmount : tx.amount) : (tx.initialAmount ?? null),
        linked_decreasing_id: tx.linkedDecreasingId ? ensureValidUUID(tx.linkedDecreasingId) : null,
        attachment_url: tx.attachmentUrl || null,
        tags: tx.tags || [],
        notes: tx.notes || null,
        location: tx.location || null,
        created_at: tx.createdAt || new Date().toISOString(),
      }
    })

    const { error } = await supabase.from('transactions').upsert(payload as any)
    if (error) {
      console.warn('[Supabase Direct Tx Upsert] Falha inicial, tentando fallback:', error.message)
      const fallbackPayload = payload.map(({ recurring_group_id, ...rest }) => rest)
      const { error: fbErr } = await supabase.from('transactions').upsert(fallbackPayload as any)
      if (fbErr) {
        console.error('[Supabase Direct Tx Upsert Fallback Error]:', fbErr.message)
      }
    }
  } catch (err) {
    console.error('[Supabase Direct Tx Upsert Exception]:', err)
  }
}

// 4. Upsert Direto de Cartão de Crédito no Supabase (incluindo manual_invoice_status)
export const upsertCreditCardDirectlyToSupabase = async (
  card: CreditCard,
  userId: string
) => {
  const supabase = getSupabaseClient()
  if (!supabase || !userId) return

  try {
    const cardUuid = ensureValidUUID(card.id)
    const payload = {
      id: cardUuid,
      user_id: ensureValidUUID(userId),
      name: card.name,
      limit_amount: card.limit || 0,
      closing_day: card.closingDay || 1,
      due_day: card.dueDay || 10,
      color: card.color || '#8B5CF6',
      brand: card.brand || 'mastercard',
      manual_invoice_status: card.manualInvoiceStatus || {},
      created_at: card.createdAt || new Date().toISOString(),
    }
    const { error } = await supabase.from('credit_cards').upsert(payload as any)
    if (error) {
      console.warn('[Supabase Direct Card Upsert] Erro:', error.message)
    }
  } catch (err) {
    console.error('[Supabase Direct Card Upsert Exception]:', err)
  }
}

// 4.1 Upsert Direto de Conta no Supabase (incluindo monthly_starting_balances)
export const upsertAccountDirectlyToSupabase = async (
  account: Account,
  userId: string
): Promise<void> => {
  const supabase = getSupabaseClient()
  if (!supabase || !userId) return

  try {
    const payload = {
      id: ensureValidUUID(account.id),
      user_id: ensureValidUUID(userId),
      name: account.name,
      type: account.type,
      balance: account.balance || 0,
      initial_balance: account.initialBalance || 0,
      monthly_starting_balances: account.monthlyStartingBalances || {},
      color: account.color || '#10B981',
      institution: account.institution || null,
      include_in_total: account.includeInTotal ?? true,
      created_at: account.createdAt || new Date().toISOString(),
    }
    const { error } = await supabase.from('accounts').upsert(payload as any)
    if (error) {
      const { monthly_starting_balances, ...fallbackPayload } = payload
      const { error: fbErr } = await supabase.from('accounts').upsert(fallbackPayload as any)
      if (fbErr) console.warn('[Supabase Direct Account Upsert] Erro:', fbErr.message)
    }
  } catch (err) {
    console.error('[Supabase Direct Account Upsert Exception]:', err)
  }
}

// 5. Exclusão Direta de Entidades (Contas, Cartões, Categorias, Tags, Metas)
export const deleteEntityFromSupabase = async (
  table: 'accounts' | 'credit_cards' | 'categories' | 'tags' | 'goals',
  id: string,
  userId?: string
) => {
  const supabase = getSupabaseClient()
  if (!supabase) return

  try {
    const uuid = ensureValidUUID(id)
    let query = supabase.from(table).delete()
    if (userId) {
      query = query.eq('user_id', ensureValidUUID(userId))
    }
    if (uuid === id) {
      await query.eq('id', uuid)
    } else {
      await query.or(`id.eq.${uuid},id.eq.${id}`)
    }
  } catch (err) {
    console.error(`[Supabase Delete ${table} Error]`, err)
  }
}


// ==============================================================================
// 5. Preferências do Usuário (Tabela: user_preferences)
// ==============================================================================
export interface UserPreferencesRecord {
  theme?: string;
  language?: string;
  currency?: string;
  receive_notifications?: boolean;
  financial_alerts?: boolean;
  dashboard_layout_desktop?: any;
  dashboard_layout_mobile?: any;
  budgets_layout_columns?: string;
  group_by_card?: boolean;
  desktop_category_order?: string[];
  mobile_category_order?: string[];
  collapsed_categories?: string[];
  default_privacy_mode?: boolean;
  auto_open_keypad_on_mobile?: boolean;
  app_lock_enabled?: boolean;
  app_lock_pin_hash?: string | null;
  app_lock_biometrics_enabled?: boolean;
  app_lock_timeout_minutes?: number;
  last_active_tab?: string;
  last_active_report_subtab?: string;
  monitor_thresholds?: MonitorThresholds;
  annual_base_incomes?: Record<string, number>;
}

export const loadUserPreferencesFromSupabase = async (
  userId: string
): Promise<UserPreferencesRecord | null> => {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return null;

  try {
    const { data, error } = await supabase
      .from('user_preferences')
      .select('*')
      .eq('user_id', ensureValidUUID(userId))
      .maybeSingle();

    if (error) {
      console.warn('[Supabase Sync] Erro ao carregar preferências do usuário:', error.message);
      return null;
    }
    return data as UserPreferencesRecord | null;
  } catch (err) {
    console.error('[Supabase Sync Exception loadUserPreferences]:', err);
    return null;
  }
};

export const upsertUserPreferencesToSupabase = async (
  userId: string,
  prefs: Partial<UserPreferencesRecord>
): Promise<void> => {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return;

  try {
    const payload = {
      user_id: ensureValidUUID(userId),
      ...prefs,
      updated_at: new Date().toISOString(),
    };

    const { error } = await supabase.from('user_preferences').upsert(payload as any);
    if (error) {
      console.warn('[Supabase Sync] Erro ao salvar preferências:', error.message);
    }
  } catch (err) {
    console.error('[Supabase Sync Exception upsertUserPreferences]:', err);
  }
};

// ==============================================================================
// 6. Filtros Salvos de Transações (Tabela: saved_transaction_filters)
// ==============================================================================
export const loadSavedFiltersFromSupabase = async (userId: string) => {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return [];

  try {
    const { data, error } = await supabase
      .from('saved_transaction_filters')
      .select('*')
      .eq('user_id', ensureValidUUID(userId))
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('[Supabase Sync] Erro ao carregar filtros salvos:', error.message);
      return [];
    }

    return (data || []).map((row: any) => ({
      id: row.id,
      name: row.name,
      scope: row.scope || 'monthly',
      year: row.year ?? undefined,
      month: row.month ?? undefined,
      type: row.type ?? undefined,
      status: row.status ?? undefined,
      categoryId: row.category_id ?? undefined,
      subCategoryId: row.sub_category_id ?? undefined,
      accountId: row.account_id ?? undefined,
      creditCardId: row.credit_card_id ?? undefined,
      tag: row.tag ?? undefined,
      searchQuery: row.search_query ?? undefined,
      startDate: row.start_date ?? undefined,
      endDate: row.end_date ?? undefined,
      createdAt: row.created_at,
    }));
  } catch (err) {
    console.error('[Supabase Sync Exception loadSavedFilters]:', err);
    return [];
  }
};

export const upsertSavedFilterToSupabase = async (userId: string, filter: any) => {
  const supabase = getSupabaseClient();
  if (!supabase || !userId) return;

  try {
    const payload = {
      id: ensureValidUUID(filter.id),
      user_id: ensureValidUUID(userId),
      name: filter.name,
      scope: filter.scope || 'monthly',
      year: filter.year ?? null,
      month: filter.month ?? null,
      type: filter.type ?? null,
      status: filter.status ?? null,
      category_id: filter.categoryId ? ensureValidUUID(filter.categoryId) : null,
      sub_category_id: filter.subCategoryId ? ensureValidUUID(filter.subCategoryId) : null,
      account_id: filter.accountId ? ensureValidUUID(filter.accountId) : null,
      credit_card_id: filter.creditCardId ? ensureValidUUID(filter.creditCardId) : null,
      tag: filter.tag ?? null,
      search_query: filter.searchQuery ?? null,
      start_date: filter.startDate ?? null,
      end_date: filter.endDate ?? null,
      created_at: filter.createdAt || new Date().toISOString(),
    };

    const { error } = await supabase.from('saved_transaction_filters').upsert(payload as any);
    if (error) {
      console.warn('[Supabase Sync] Erro ao salvar filtro:', error.message);
    }
  } catch (err) {
    console.error('[Supabase Sync Exception upsertSavedFilter]:', err);
  }
};

export const deleteSavedFilterFromSupabase = async (userId: string, filterId: string) => {
  const supabase = getSupabaseClient();
  if (!supabase || !userId || !filterId) return;

  try {
    const uuid = ensureValidUUID(filterId);
    await supabase
      .from('saved_transaction_filters')
      .delete()
      .eq('user_id', ensureValidUUID(userId))
      .eq('id', uuid);
  } catch (err) {
    console.error('[Supabase Sync Exception deleteSavedFilter]:', err);
  }
};
