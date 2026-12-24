-- Adiciona coluna para armazenar Renda Base mensal por ano (ex: {"2026": 8500, "2027": 9060})
ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS annual_base_incomes JSONB NOT NULL DEFAULT '{}'::jsonb;
