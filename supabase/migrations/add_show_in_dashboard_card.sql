-- =====================================================================
-- Poupix PRO - Exibicao da Conta no Card "Contas" do Dashboard
-- =====================================================================
-- Adiciona a coluna show_in_dashboard_card na tabela public.accounts
-- para controlar quais contas aparecem no card Contas (Desktop e Mobile).
--
-- Execute este script uma unica vez no SQL Editor do Supabase.
-- =====================================================================

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS show_in_dashboard_card BOOLEAN NOT NULL DEFAULT TRUE;
