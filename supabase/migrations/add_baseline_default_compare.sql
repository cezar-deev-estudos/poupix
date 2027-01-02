-- Adiciona flag de item padrão para o modo Comparativo por ano
ALTER TABLE public.annual_budget_baselines
ADD COLUMN IF NOT EXISTS is_default_compare BOOLEAN NOT NULL DEFAULT FALSE;
