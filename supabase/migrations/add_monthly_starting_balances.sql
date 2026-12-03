-- ==============================================================================
-- Poupix PRO - Saldo "Iniciando o Mes" por Conta e Competencia
-- ==============================================================================
-- Adiciona a coluna JSONB monthly_starting_balances na tabela public.accounts
-- para armazenar o valor inicial de cada mes (positivo, negativo ou zero),
-- no formato: { "2026-12": 150.00, "2026-11": -200.00 }.
-- Respeita integralmente as politicas de RLS existentes de public.accounts.
--
-- Execute este script uma unica vez no SQL Editor do Supabase.
-- ==============================================================================

ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS monthly_starting_balances JSONB DEFAULT '{}'::jsonb;
