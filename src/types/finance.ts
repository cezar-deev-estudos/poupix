export type TransactionType = 'expense' | 'income' | 'transfer';

export type AccountType = 'checking' | 'savings' | 'wallet' | 'investment' | 'meal_voucher' | 'other';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balance: number;
  initialBalance: number;
  monthlyStartingBalances?: Record<string, number>; // Ex: { "2026-12": 150.00, "2026-11": -200.00 }
  color: string;
  institution?: string;
  includeInTotal: boolean;
  showInDashboardCard?: boolean; // Controla se a conta aparece no card Contas do Dashboard (padrão: true)
  isArchived?: boolean;
  createdAt: string;
}

export interface CreditCard {
  id: string;
  name: string;
  brand: 'visa' | 'mastercard' | 'elo' | 'amex' | 'hipercard' | 'other';
  color: string;
  limit: number;
  closingDay: number;
  dueDay: number;
  currentInvoiceTotal?: number;
  isArchived?: boolean;
  manualInvoiceStatus?: Record<string, 'open' | 'closed' | 'paid'>; // Ex: { "2026-09": "open" }
  createdAt: string;
}

export interface NanoCategory {
  id: string;
  name: string;
  budgetLimit?: number; // Teto de gastos opcional específico da nano-categoria
  year?: number | null; // Ano específico de vigência (ex: 2026, 2027) ou null para todos os anos
  active?: boolean; // Se está habilitada (default: true)
  createdAt?: string;
}

export type CategoryType = 'expense' | 'income' | 'investment';

export interface Category {
  id: string;
  name: string;
  type: CategoryType;
  icon: string;
  color: string;
  budgetLimit?: number; // Teto de gastos mensal padrão recorrente
  monthlyBudgets?: Record<string, number>; // Tetos específicos por mês no formato "YYYY-MM": valor
  targetRevenuePercentage?: number; // Meta percentual de participação na receita mensal (ex: 20 para 20%)
  parentId?: string; // ID da categoria pai para subcategorias
  nanoCategories?: NanoCategory[]; // Nano-categorias / despesas frequentes vinculadas
  isDefault?: boolean;
  isArchived?: boolean;
  autoSumSubcategories?: boolean; // Se verdadeiro, calcula automaticamente o teto somando as subcategorias filhas
  sortOrder?: number; // Ordem manual de exibição nos relatórios
}

/**
 * Retorna o teto de gastos efetivo de uma categoria para um determinado mês e ano.
 * Prioriza o teto específico do mês ("YYYY-MM"); caso não haja, faz fallback para o padrão (budgetLimit).
 */
export function getCategoryBudgetForPeriod(
  cat: Category,
  year: number,
  month: number
): { amount: number; isCustomMonth: boolean } {
  const periodKey = `${year}-${String(month + 1).padStart(2, '0')}`;
  if (cat.monthlyBudgets && typeof cat.monthlyBudgets[periodKey] === 'number') {
    return { amount: cat.monthlyBudgets[periodKey], isCustomMonth: true };
  }
  return { amount: cat.budgetLimit || 0, isCustomMonth: false };
}

export interface Tag {
  id: string;
  name: string;
  color?: string;
  createdAt: string;
}

export interface Transaction {
  id: string;
  description: string;
  amount: number;
  date: string; // ISO date YYYY-MM-DD
  type: TransactionType;
  categoryId: string;
  accountId?: string; // Para despesa/receita de conta corrente
  destinationAccountId?: string; // Para transferências
  countTransferAsIncome?: boolean; // Permite que uma transferência conte como receita (ex: resgate de reserva)
  creditCardId?: string; // Se foi lançado no cartão de crédito
  paid: boolean;
  tags?: string[];
  notes?: string;
  location?: string; // Local ou estabelecimento opcional da transação
  isRecurring?: boolean;
  recurringPeriod?: 'daily' | 'weekly' | 'monthly' | 'yearly';
  recurringGroupId?: string; // ID do grupo da despesa fixa
  installmentCurrent?: number;
  installmentTotal?: number;
  installmentGroupId?: string;
  ignoreInTotals?: boolean; // Ignorar transação em cálculos e relatórios
  invoiceDate?: string; // Data de vencimento da fatura do cartão
  isFavorite?: boolean; // Transação marcada como favorita
  isFixedCost?: boolean; // DF - Despesa Fixa / Gasto essencial para reserva de emergência
  isDecreasing?: boolean; // Despesa decrescente (reserva mensal que diminui conforme novos lançamentos da mesma nano)
  initialAmount?: number; // Valor original de partida da reserva decrescente
  linkedDecreasingId?: string; // ID da despesa decrescente vinculada para estorno automático na exclusão
  attachmentUrl?: string; // Comprovante ou imagem anexada
  createdAt: string;
}

export interface Invoice {
  creditCardId: string;
  month: number; // 0-11
  year: number;
  totalAmount: number;
  closingDate: string;
  dueDate: string;
  status: 'open' | 'closed' | 'paid';
  transactions: Transaction[];
}

export interface FinancialSummary {
  totalBalance: number;
  monthlyIncome: number;
  monthlyExpense: number;
  expectedMonthlyIncome: number;
  expectedMonthlyExpense: number;
  monthlySavings: number;
  creditCardTotalInvoice: number;
}

// ---- FASE 2: TIPOS ADICIONAIS ----

export interface GoalContribution {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number;
  accountId?: string;
  accountName?: string;
  note?: string;
  createdAt: string;
}

export interface Goal {
  id: string;
  name: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: string; // YYYY-MM-DD
  color: string;
  icon: string;
  category?: string;
  accountId?: string; // Conta associada à reserva da meta (opcional)
  contributions?: GoalContribution[]; // Extrato de aportes guardados
  completed: boolean;
  createdAt: string;
}

export type AlertType = 'card_due' | 'expense_due' | 'budget_warning' | 'budget_exceeded' | 'goal_reached';

export interface AlertNotification {
  id: string;
  type: AlertType;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'danger' | 'success';
  date: string;
  isRead: boolean;
  actionUrl?: string;
  relatedId?: string;
}

export interface CashFlowMonthProjection {
  month: number; // 0-11
  year: number;
  label: string; // "Out/26", "Nov/26"
  projectedIncome: number;
  projectedExpense: number;
  projectedCardInvoice: number;
  netFlow: number; // Income - (Expense + Card)
  accumulatedBalance: number;
}

export interface ImportedTransactionPreview {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number;
  type: TransactionType;
  suggestedCategoryId: string;
  selected: boolean;
  fitId?: string; // ID único bancário do OFX/FITID para evitar duplicatas
}

// ---- FASE 3: OPEN FINANCE & RELATÓRIOS AVANÇADOS ----

export type OpenFinanceStatus = 'connected' | 'syncing' | 'error' | 'disconnected';

export interface BankInstitution {
  id: string;
  name: string;
  code: string;
  logo: string;
  primaryColor: string;
  type: 'bank' | 'fintech' | 'broker';
  supportsCreditCards: boolean;
  supportsInvestments: boolean;
}

export interface OpenFinanceSyncSettings {
  syncBalance: boolean;
  syncTransactions: boolean;
  syncCreditCard: boolean;
  requireApproval: boolean; // se true, vai para a fila de conciliação antes de efetivar
}

export interface OpenFinanceConnection {
  id: string;
  institutionId: string;
  institutionName: string;
  itemId?: string; // ID real do item na Pluggy (Open Finance)
  status: OpenFinanceStatus;
  lastSyncAt: string;
  consentExpiresAt: string;
  syncedAccountsCount: number;
  syncedCardsCount: number;
  autoSync: boolean;
  settings?: OpenFinanceSyncSettings;
  createdAt: string;
}

export interface PendingBankTransaction {
  id: string;
  connectionId: string;
  institutionId: string;
  institutionName: string;
  bankTransactionId: string; // ID único do banco para idempotência
  date: string; // YYYY-MM-DD
  description: string;
  amount: number;
  type: TransactionType;
  suggestedCategoryId: string;
  categoryConfidence?: 'high' | 'medium' | 'low';
  accountId?: string;
  creditCardId?: string;
  status: 'pending_review' | 'approved' | 'discarded';
  matchedExistingTxId?: string; // Se o sistema detectou uma transação manual equivalente
  createdAt: string;
}

export interface ExportReportOptions {
  month: number;
  year: number;
  format: 'csv' | 'json';
  includeCategories: boolean;
  includeAccounts: boolean;
}

// ---- CONTROLE DE USUÁRIOS & PERFIL ----

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  role: 'admin' | 'member' | 'guest';
  currency: string;
  monthlyIncomeTarget?: number;
  createdAt: string;
}

// ---- FILTROS SALVOS DE TRANSAÇÕES ----

export interface SavedTransactionFilter {
  id: string;
  name: string;
  searchQuery?: string;
  scope?: 'month' | 'year'; // mês atual ou ano inteiro
  year?: number;
  type?: 'all' | 'expense' | 'income' | 'transfer' | 'creditCard';
  status?: 'all' | 'paid' | 'pending';
  categoryId?: string;
  subcategoryId?: string;
  accountId?: string;
  tag?: string;
  startDate?: string;
  endDate?: string;
  createdAt: string;
}

// ---- BASELINES E SNAPSHOTS DO ORÇAMENTO ANUAL ----

export interface AnnualMatrixNanoItem {
  name: string;
  monthlyValues: number[];
  total: number;
}

export interface AnnualMatrixSubcategoryItem {
  id: string;
  name: string;
  color: string;
  icon?: string;
  monthlyValues: number[];
  total: number;
  nanos: AnnualMatrixNanoItem[];
}

export interface AnnualMatrixCategoryItem {
  id: string;
  name: string;
  type: CategoryType;
  color: string;
  icon?: string;
  targetRevenuePercentage?: number;
  monthlyValues: number[];
  total: number;
  subcategories: AnnualMatrixSubcategoryItem[];
}

export interface AnnualMatrixSnapshotData {
  incomeCategories: AnnualMatrixCategoryItem[];
  expenseCategories: AnnualMatrixCategoryItem[];
  investmentCategories?: AnnualMatrixCategoryItem[];
  monthlyIncomeTotals: number[];
  monthlyExpenseTotals: number[];
  monthlyInvestmentTotals?: number[];
  monthlyNetTotals: number[];
}

export interface AnnualBudgetBaseline {
  id: string;
  userId: string;
  year: number;
  type: 'original' | 'revision';
  revisionNumber?: number | null;
  title: string;
  notes?: string | null;
  matrixSnapshot: AnnualMatrixSnapshotData;
  summaryTotals: {
    totalIncome: number;
    totalExpense: number;
    totalInvestment?: number;
    netBalance: number;
  };
  isDefaultCompare?: boolean;
  createdAt: string;
  updatedAt: string;
}
