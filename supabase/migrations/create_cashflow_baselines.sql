-- =====================================================================
-- Poupix PRO - Projecoes Congeladas de Fluxo de Caixa (Baselines)
-- =====================================================================
-- Permite congelar a curva de projecao de fluxo de caixa por ano e
-- comparar visualmente a curva atual (tempo real) com a curva congelada.
--
-- Execute este script uma unica vez no SQL Editor do Supabase.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.cashflow_baselines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  year INTEGER NOT NULL,
  title TEXT NOT NULL,
  points JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cashflow_baselines_user_year
  ON public.cashflow_baselines(user_id, year DESC);

ALTER TABLE public.cashflow_baselines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage their own cashflow baselines" ON public.cashflow_baselines;
CREATE POLICY "Users manage their own cashflow baselines"
  ON public.cashflow_baselines
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Read-only viewers can select cashflow_baselines" ON public.cashflow_baselines;
CREATE POLICY "Read-only viewers can select cashflow_baselines"
  ON public.cashflow_baselines
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.account_viewers av
      WHERE av.owner_id = user_id
        AND av.viewer_id = auth.uid()
        AND av.is_active = TRUE
    )
  );
