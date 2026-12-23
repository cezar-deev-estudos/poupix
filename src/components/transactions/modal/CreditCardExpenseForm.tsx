'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useFinance } from '@/context/FinanceContext';
import { Transaction } from '@/types/finance';
import { getLocalDateString } from '@/lib/utils';
import { calculateDefaultInvoiceDueDate } from '@/lib/invoiceHelpers';
import { MoneyInput } from './MoneyInput';
import { QuickDateSelector } from './QuickDateSelector';
import { TagsChipSelector } from './TagsChipSelector';
import { DescriptionInputAutocomplete, SuggestionItem } from './DescriptionInputAutocomplete';
import { CategorySelectorDropdown } from './CategorySelectorDropdown';
import { CreditCardSelectorDropdown } from './CreditCardSelectorDropdown';
import { LocationInputAutocomplete } from './LocationInputAutocomplete';
import { FileText, Heart, Receipt, ChevronDown, Pin, RefreshCw, Trash2, Copy } from 'lucide-react';

interface CreditCardExpenseFormProps {
  initialData?: Transaction | null;
  defaultCreditCardId?: string | null;
  onSave: (data: Omit<Transaction, 'id' | 'createdAt'>, createAnother?: boolean) => void;
  onCancel: () => void;
  onDelete?: () => void;
  onClone?: () => void;
  onToggleDetails?: (isExpanded: boolean) => void;
}

export const CreditCardExpenseForm: React.FC<CreditCardExpenseFormProps> = ({
  initialData,
  defaultCreditCardId,
  onSave,
  onCancel,
  onDelete,
  onClone,
  onToggleDetails,
}) => {
  const { categories, creditCards } = useFinance();

  const expenseCategories = categories.filter(c => c.type === 'expense' || c.type === 'investment');
  const defaultCatId = expenseCategories[0]?.id || '';
  const initialSelectedCardId = initialData?.creditCardId || defaultCreditCardId || '';

  const [amount, setAmount] = useState(initialData?.amount ? initialData.amount.toString() : '');
  const [date, setDate] = useState(initialData?.date || getLocalDateString());
  const [description, setDescription] = useState(initialData?.description || '');
  const [isFavorite, setIsFavorite] = useState(initialData?.isFavorite ?? false);
  const [categoryId, setCategoryId] = useState(initialData?.categoryId || '');
  const [creditCardId, setCreditCardId] = useState(initialSelectedCardId);
  const [ignoreInTotals, setIgnoreInTotals] = useState(initialData?.ignoreInTotals ?? false);
  const [isFixedCost, setIsFixedCost] = useState(initialData?.isFixedCost ?? false);

  const selectedCategory = categories.find(c => c.id === categoryId);
  const currentNanoCategories = selectedCategory?.nanoCategories || [];

  // Coluna "Mais detalhes"
  const [showMoreDetails, setShowMoreDetails] = useState(false);
  const [tags, setTags] = useState<string[]>(initialData?.tags || []);
  const [notes, setNotes] = useState(initialData?.notes || '');
  const [location, setLocation] = useState(initialData?.location || '');
  const [isRecurring, setIsRecurring] = useState(initialData?.isRecurring ?? false);
  const [isInstallment, setIsInstallment] = useState(!!initialData?.installmentTotal);
  const [installmentTotal, setInstallmentTotal] = useState(initialData?.installmentTotal || 2);

  const [showValidation, setShowValidation] = useState(false);

  useEffect(() => {
    if (initialData) {
      setAmount(initialData.amount ? initialData.amount.toString() : '');
      setDate(initialData.date || getLocalDateString());
      setDescription(initialData.description || '');
      setIsFavorite(Boolean(initialData.isFavorite));
      setCategoryId(initialData.categoryId ?? '');
      setCreditCardId(initialData.creditCardId || initialSelectedCardId);
      setIgnoreInTotals(Boolean(initialData.ignoreInTotals));
      setIsFixedCost(Boolean(initialData.isFixedCost));
      setTags(initialData.tags || []);
      setNotes(initialData.notes || '');
      setLocation(initialData.location || '');
      setIsRecurring(Boolean(initialData.isRecurring));
      setIsInstallment(Boolean(initialData.installmentTotal));
      setInstallmentTotal(initialData.installmentTotal || 2);
    }
  }, [initialData, defaultCatId, initialSelectedCardId]);

  const selectedCard = creditCards.find(c => c.id === creditCardId);

  const defaultInvoice = useMemo(() => {
    return calculateDefaultInvoiceDueDate(date, selectedCard);
  }, [date, selectedCard]);

  const invoiceOptions = useMemo(() => {
    if (!selectedCard) return [];
    const options: { label: string; value: string }[] = [];
    const dueDay = selectedCard.dueDay || 10;
    const closingDay = selectedCard.closingDay || 3;

    // Data base da compra
    const [baseYear, baseMonth, baseDay] = date.split('-').map(Number);
    const seenValues = new Set<string>();

    const formatOption = (invDate: Date, isoValue: string) => {
      const formatted = invDate.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
      return { label: formatted, value: isoValue };
    };

    // 1. Fatura do mês atual da compra
    const currentMonthInvDate = new Date(baseYear, baseMonth - 1, dueDay);
    const currentMonthIso = `${currentMonthInvDate.getFullYear()}-${String(currentMonthInvDate.getMonth() + 1).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;
    const currentPeriodKey = `${currentMonthInvDate.getFullYear()}-${String(currentMonthInvDate.getMonth() + 1).padStart(2, '0')}`;
    
    const isCurrentPaid = selectedCard.manualInvoiceStatus?.[currentPeriodKey] === 'paid';
    const isCurrentReopened = selectedCard.manualInvoiceStatus?.[currentPeriodKey] === 'open';
    const isPastClosing = baseDay > closingDay;

    // Se a fatura atual não foi paga E (ainda não fechou OU foi reaberta manualmente), pode ser listada
    if (!isCurrentPaid && (!isPastClosing || isCurrentReopened)) {
      seenValues.add(currentMonthIso);
      options.push(formatOption(currentMonthInvDate, currentMonthIso));
    }

    // 2. Fatura do mês seguinte da compra
    const nextMonthInvDate = new Date(baseYear, baseMonth, dueDay);
    const nextMonthIso = `${nextMonthInvDate.getFullYear()}-${String(nextMonthInvDate.getMonth() + 1).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;
    const nextPeriodKey = `${nextMonthInvDate.getFullYear()}-${String(nextMonthInvDate.getMonth() + 1).padStart(2, '0')}`;
    const isNextPaid = selectedCard.manualInvoiceStatus?.[nextPeriodKey] === 'paid';

    // O mês seguinte só é incluído se a fatura atual já fechou/está paga OU como próxima fatura aberta válida
    if (!isNextPaid) {
      if (!seenValues.has(nextMonthIso)) {
        seenValues.add(nextMonthIso);
        options.push(formatOption(nextMonthInvDate, nextMonthIso));
      }
    }

    // 3. Garante que a defaultInvoice calculada esteja presente
    if (defaultInvoice.invoiceDueDateStr && !seenValues.has(defaultInvoice.invoiceDueDateStr)) {
      const [dY, dM, dD] = defaultInvoice.invoiceDueDateStr.split('-').map(Number);
      const dDate = new Date(dY, dM - 1, dD);
      options.unshift(formatOption(dDate, defaultInvoice.invoiceDueDateStr));
      seenValues.add(defaultInvoice.invoiceDueDateStr);
    }

    // 4. Se for edição de transação antiga com invoiceDate prévio, preserva essa opção
    if (initialData?.invoiceDate && !seenValues.has(initialData.invoiceDate)) {
      const [iY, iM, iD] = initialData.invoiceDate.split('-').map(Number);
      const iDate = new Date(iY, iM - 1, iD);
      options.unshift(formatOption(iDate, initialData.invoiceDate));
      seenValues.add(initialData.invoiceDate);
    }

    return options;
  }, [selectedCard, date, defaultInvoice, initialData]);

  const [invoiceDate, setInvoiceDate] = useState(initialData?.invoiceDate || defaultInvoice.invoiceDueDateStr || '');

  // Atualiza automaticamente o vencimento da fatura padrão quando o cartão selecionado ou a data mudar (para novos lançamentos)
  useEffect(() => {
    if (!initialData && selectedCard && defaultInvoice.invoiceDueDateStr) {
      setInvoiceDate(defaultInvoice.invoiceDueDateStr);
    }
  }, [selectedCard, date, defaultInvoice.invoiceDueDateStr, initialData]);

  const toggleDetails = () => {
    const nextState = !showMoreDetails;
    setShowMoreDetails(nextState);
    if (onToggleDetails) {
      onToggleDetails(nextState);
    }
  };

  const handleSubmit = (createAnother: boolean = false) => {
    setShowValidation(true);
    const numAmount = parseFloat(amount.replace(',', '.'));
    if (isNaN(numAmount) || numAmount <= 0 || !description.trim() || !categoryId || !creditCardId || !selectedCard) {
      return;
    }

    onSave(
      {
        description: description.trim(),
        amount: numAmount,
        date,
        type: 'expense',
        categoryId,
        creditCardId: selectedCard.id,
        paid: false,
        ignoreInTotals,
        isFixedCost,
        isFavorite,
        invoiceDate: invoiceDate || invoiceOptions[0]?.value,
        tags: tags.length > 0 ? tags : undefined,
        notes: notes.trim() || undefined,
        location: location.trim() || undefined,
        isRecurring,
        recurringPeriod: isRecurring ? 'monthly' : undefined,
        installmentTotal: isInstallment ? Number(installmentTotal) : undefined,
      },
      createAnother
    );

    if (createAnother) {
      // Mantém os dados preenchidos na tela conforme solicitado pelo usuário
      setShowValidation(false);
    }
  };

  const isFormValid = parseFloat(amount.replace(',', '.')) > 0 && description.trim().length > 0 && Boolean(categoryId) && Boolean(creditCardId);

  return (
    <form
      onSubmit={e => {
        e.preventDefault();
        handleSubmit(false);
      }}
      className="p-6 flex flex-col justify-between min-h-[420px]"
    >
      {/* Container de Campos (1 ou 2 Colunas) */}
      <div className={`grid grid-cols-1 ${showMoreDetails ? 'md:grid-cols-2 gap-8' : 'gap-4'} transition-all`}>
        {/* Coluna Principal */}
        <div className="space-y-4">
          {/* Valor com Calculadora */}
          <MoneyInput
            value={amount}
            onChange={setAmount}
            variant="cyan"
            showError={showValidation}
            autoOpenKeypadOnMobile={!initialData}
          />

          {/* Seletor Rápido de Data + Toggle Despesa Fixa (DF) */}
          <div className="flex items-center justify-between gap-2">
            <QuickDateSelector value={date} onChange={setDate} variant="cyan" />
            <button
              type="button"
              onClick={() => setIsFixedCost(!isFixedCost)}
              className={`px-3 py-1 rounded-full text-xs font-bold transition-all cursor-pointer border shrink-0 ${
                isFixedCost
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/50 shadow-sm shadow-amber-500/20 ring-1 ring-amber-500/30'
                  : 'bg-slate-900/80 text-slate-400 hover:text-slate-200 border-slate-800'
              }`}
              title={isFixedCost ? 'Despesa Fixa (Essencial) Ativada' : 'Marcar como Despesa Fixa (DF)'}
            >
              DF {isFixedCost ? '✓' : ''}
            </button>
          </div>

          {/* Categoria com Dropdown Customizado */}
          <CategorySelectorDropdown
            categories={expenseCategories}
            selectedCategoryId={categoryId}
            onSelectCategory={setCategoryId}
            variant="cyan"
            showError={showValidation && !categoryId}
          />

          {/* Descrição com Autocomplete Inteligente (Preenche Categoria e Cartão) */}
          <DescriptionInputAutocomplete
            value={description}
            onChange={setDescription}
            onSelectSuggestion={(suggestion: SuggestionItem) => {
              if (suggestion.categoryId) setCategoryId(suggestion.categoryId);
              if (suggestion.creditCardId) setCreditCardId(suggestion.creditCardId);
            }}
            type="creditCard"
            isFavorite={isFavorite}
            onToggleFavorite={() => setIsFavorite(!isFavorite)}
            variant="cyan"
            nanoCategories={currentNanoCategories.length > 0 ? currentNanoCategories : undefined}
            selectedCategoryId={categoryId || undefined}
            selectedYear={date ? parseInt(date.substring(0, 4), 10) : undefined}
          />

          {/* Cartão de Crédito com Dropdown Customizado */}
          <CreditCardSelectorDropdown
            creditCards={creditCards}
            selectedCardId={creditCardId}
            onSelectCard={setCreditCardId}
            showError={showValidation && !creditCardId}
          />

          {/* Local com Autocomplete de locais anteriores */}
          <LocationInputAutocomplete value={location} onChange={setLocation} />

          {/* Seletor de Fatura / Vencimento */}
          <div className="space-y-1 border-b border-slate-800/80 pb-2">
            <label className="text-[11px] text-slate-400 flex items-center gap-1">
              <Receipt className="w-3 h-3 text-cyan-400" />
              Fatura de Vencimento
            </label>
            <div className="relative">
              <select
                value={selectedCard ? (invoiceDate || invoiceOptions[0]?.value || '') : ''}
                onChange={e => setInvoiceDate(e.target.value)}
                disabled={!selectedCard}
                className={`w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs appearance-none focus:outline-none focus:border-cyan-500 transition-colors ${
                  !selectedCard ? 'text-slate-500 cursor-not-allowed opacity-90' : 'text-white cursor-pointer'
                }`}
              >
                {!selectedCard ? (
                  <option value="" disabled>
                    Selecione o Cartão de Crédito
                  </option>
                ) : (
                  invoiceOptions.map(opt => (
                    <option key={opt.value} value={opt.value}>
                      Fatura: {opt.label}
                    </option>
                  ))
                )}
              </select>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          {/* Observação (Altura de 1 linha) */}
          <div className="flex items-center gap-2 border-b border-slate-800/80 pb-2">
            <FileText className="w-4 h-4 text-slate-500 shrink-0" />
            <input
              type="text"
              placeholder="Observação..."
              value={notes}
              onChange={e => setNotes(e.target.value)}
              className="w-full bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          {/* Botão de Alternância Mais Detalhes */}
          <div className="pt-2">
            <button
              type="button"
              onClick={toggleDetails}
              className="text-xs font-bold text-slate-300 hover:text-white transition-colors cursor-pointer inline-flex items-center gap-1"
            >
              {showMoreDetails ? 'Menos detalhes <' : 'Mais detalhes >'}
            </button>
          </div>
        </div>

        {/* Coluna Expandida ("Mais Detalhes") */}
        {showMoreDetails && (
          <div className="space-y-4 md:border-l md:border-slate-800 md:pl-8 pt-4 md:pt-0 animate-fadeIn">
            {/* Tags em Chips */}
            <TagsChipSelector tags={tags} onChange={setTags} />

            {/* Switch Ignorar Transação */}
            <div className="flex items-center justify-between py-1">
              <span className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
                <span className="text-slate-500">ℹ️</span>
                Ignorar transação
              </span>
              <button
                type="button"
                onClick={() => setIgnoreInTotals(!ignoreInTotals)}
                className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                  ignoreInTotals ? 'bg-cyan-500' : 'bg-slate-800'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-slate-950 transition-transform ${
                    ignoreInTotals ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Despesa Fixa */}
            <div className="flex items-center justify-between py-2 border-t border-slate-800/80">
              <span className="text-xs text-slate-300 flex items-center gap-2">
                <Pin className="w-3.5 h-3.5 text-slate-500" />
                Despesa fixa
              </span>
              <button
                type="button"
                onClick={() => setIsRecurring(!isRecurring)}
                className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                  isRecurring ? 'bg-cyan-500' : 'bg-slate-800'
                }`}
              >
                <span
                  className={`block w-4 h-4 rounded-full bg-slate-950 transition-transform ${
                    isRecurring ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Parcelado */}
            <div className="space-y-2 border-t border-slate-800/80 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300 flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 text-slate-500" />
                  Parcelado
                </span>
                <button
                  type="button"
                  onClick={() => setIsInstallment(!isInstallment)}
                  className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer ${
                    isInstallment ? 'bg-cyan-500' : 'bg-slate-800'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-slate-950 transition-transform ${
                      isInstallment ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {isInstallment && (
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="number"
                    min={2}
                    max={72}
                    value={installmentTotal}
                    onChange={e => setInstallmentTotal(parseInt(e.target.value) || 2)}
                    className="w-16 bg-slate-950 border border-slate-800 rounded-xl px-2 py-1 text-center text-xs text-white"
                  />
                  <span className="text-xs text-slate-400">vezes nas faturas</span>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Ações do Rodapé na Base */}
      <div className="w-full flex items-center justify-between gap-3 pt-6 mt-6 border-t border-slate-800">
        <div className="flex items-center gap-2">
          {initialData && onDelete && (() => {
            const isSeries = Boolean(initialData.recurringGroupId || initialData.installmentGroupId);
            const isDeleteDisabled = Boolean(initialData.paid) && !isSeries;
            return (
              <button
                type="button"
                disabled={isDeleteDisabled}
                onClick={() => !isDeleteDisabled && onDelete()}
                title={
                  isDeleteDisabled
                    ? 'Fatura já paga. Reabra a fatura para excluir.'
                    : isSeries && initialData.paid
                    ? 'Excluir parcelas pendentes desta compra (parcelas pagas são mantidas)'
                    : 'Excluir este lançamento'
                }
                className={`p-2.5 rounded-xl border transition-all flex items-center justify-center group ${
                  isDeleteDisabled
                    ? 'bg-slate-800/40 text-slate-600 border-slate-800 opacity-50 cursor-not-allowed'
                    : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border-rose-500/20 cursor-pointer'
                }`}
              >
                <Trash2 className="w-4 h-4 group-hover:scale-110 transition-transform" />
              </button>
            );
          })()}
          {initialData && onClone && (
            <button
              type="button"
              onClick={onClone}
              title="Clonar este lançamento para alterar a data/fatura e salvar como novo"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800/70 hover:bg-slate-700/80 text-slate-300 hover:text-white border border-slate-700/70 text-xs font-semibold transition-all cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>CLONAR</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!isFormValid}
            onClick={() => handleSubmit(true)}
            className={`text-xs font-bold px-3 py-2 transition-colors rounded-xl ${
              isFormValid
                ? 'text-slate-300 hover:text-white hover:bg-slate-800/80 cursor-pointer'
                : 'text-slate-600 cursor-not-allowed'
            }`}
          >
            SALVAR E CRIAR NOVA
          </button>

          <button
            type="submit"
            disabled={!isFormValid}
            className={`px-6 py-2.5 rounded-xl text-xs font-bold transition-all ${
              isFormValid
                ? 'bg-cyan-500 hover:bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/25 cursor-pointer font-bold'
                : 'bg-slate-800 text-slate-500 cursor-not-allowed'
            }`}
          >
            SALVAR
          </button>
        </div>
      </div>
    </form>
  );
};
