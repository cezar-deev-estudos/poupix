-- =====================================================================
-- Poupix PRO - Extrato de Aportes nas Metas / Reservas
-- =====================================================================
-- Adiciona a coluna contributions (JSONB) na tabela public.goals para
-- armazenar o historico (data, valor, conta de origem e observacao)
-- de todos os valores guardados em cada reserva.
--
-- Execute este script uma unica vez no SQL Editor do Supabase.
-- =====================================================================

ALTER TABLE public.goals
  ADD COLUMN IF NOT EXISTS contributions JSONB NOT NULL DEFAULT '[]'::jsonb;
