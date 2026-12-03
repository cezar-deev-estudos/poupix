-- ==============================================================================
-- Poupix PRO - Meta de Participacao na Receita (%) em Categorias
-- ==============================================================================
-- Garante a existencia da coluna target_revenue_percentage na tabela
-- public.categories para persistir a meta percentual de cada categoria
-- (Despesas e Investimentos) no Planejamento Anual.
--
-- Execute este script uma unica vez no SQL Editor do Supabase.
-- ==============================================================================

ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS target_revenue_percentage NUMERIC(5,2) DEFAULT NULL;
