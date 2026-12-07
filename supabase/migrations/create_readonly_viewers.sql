-- =====================================================================
-- Poupix PRO - Acesso Somente Leitura (Read-Only Viewers via RLS)
-- =====================================================================
-- Permite conceder acesso 100% SOMENTE CONSULTA (SELECT) dos seus dados
-- para outro usuario autenticado (ex: assistente de IA como Muse),
-- com gerenciamento direto pela tela Usuarios & Perfis.
--
-- Execute este script no SQL Editor do Supabase.
-- =====================================================================

-- 1. Tabela de vinculo Dono -> Visualizador Somente Leitura
CREATE TABLE IF NOT EXISTS public.account_viewers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  viewer_email TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (owner_id, viewer_id)
);

ALTER TABLE public.account_viewers
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_account_viewers_viewer_id ON public.account_viewers(viewer_id);
CREATE INDEX IF NOT EXISTS idx_account_viewers_owner_id ON public.account_viewers(owner_id);

ALTER TABLE public.account_viewers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owners manage their viewers" ON public.account_viewers;
CREATE POLICY "Owners manage their viewers"
  ON public.account_viewers
  FOR ALL
  USING (auth.uid() = owner_id)
  WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Viewers can read their own link" ON public.account_viewers;
CREATE POLICY "Viewers can read their own link"
  ON public.account_viewers
  FOR SELECT
  USING (auth.uid() = viewer_id);

-- 2. Funcao auxiliar para verificar se auth.uid() e viewer ATIVO do target_user_id
CREATE OR REPLACE FUNCTION public.is_readonly_viewer_of(target_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $func$
  SELECT EXISTS (
    SELECT 1
    FROM public.account_viewers av
    WHERE av.owner_id = target_user_id
      AND av.viewer_id = auth.uid()
      AND av.is_active = TRUE
  );
$func$;

GRANT EXECUTE ON FUNCTION public.is_readonly_viewer_of(UUID) TO authenticated;

-- 3. RPC segura para o dono adicionar um visualizador somente leitura pelo e-mail
CREATE OR REPLACE FUNCTION public.add_readonly_viewer_by_email(p_email TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $rpc$
DECLARE
  v_owner_id UUID := auth.uid();
  v_target_id UUID;
  v_clean_email TEXT := LOWER(TRIM(p_email));
  v_row public.account_viewers;
BEGIN
  IF v_owner_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Usuario nao autenticado.');
  END IF;

  IF v_clean_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Informe um e-mail valido.');
  END IF;

  SELECT id INTO v_target_id
  FROM auth.users
  WHERE LOWER(email) = v_clean_email
  LIMIT 1;

  IF v_target_id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', 'Nenhum usuario encontrado com este e-mail. Crie a conta primeiro no Supabase Authentication ou na tela de cadastro.'
    );
  END IF;

  IF v_target_id = v_owner_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Voce nao pode adicionar seu proprio e-mail como somente leitura.');
  END IF;

  INSERT INTO public.account_viewers (owner_id, viewer_id, viewer_email, is_active)
  VALUES (v_owner_id, v_target_id, v_clean_email, TRUE)
  ON CONFLICT (owner_id, viewer_id)
  DO UPDATE SET is_active = TRUE, viewer_email = EXCLUDED.viewer_email
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'ok', true,
    'viewer', jsonb_build_object(
      'id', v_row.id,
      'owner_id', v_row.owner_id,
      'viewer_id', v_row.viewer_id,
      'viewer_email', v_row.viewer_email,
      'is_active', v_row.is_active,
      'created_at', v_row.created_at
    )
  );
END;
$rpc$;

GRANT EXECUTE ON FUNCTION public.add_readonly_viewer_by_email(TEXT) TO authenticated;

-- 4. Politicas SOMENTE SELECT nas tabelas do Poupix PRO
DO $pol$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'accounts',
    'credit_cards',
    'categories',
    'tags',
    'transactions',
    'goals',
    'annual_budget_baselines',
    'open_finance_connections'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      EXECUTE format('DROP POLICY IF EXISTS "Read-only viewers can select %I" ON public.%I;', tbl, tbl);
      EXECUTE format(
        'CREATE POLICY "Read-only viewers can select %I" ON public.%I FOR SELECT USING (public.is_readonly_viewer_of(user_id));',
        tbl, tbl
      );
    END IF;
  END LOOP;
END;
$pol$;
