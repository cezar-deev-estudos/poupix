-- ==============================================================================
-- Poupix PRO - Monitoramento do Banco PostgreSQL (Supabase)
-- ==============================================================================
-- 1) Adiciona coluna JSONB monitor_thresholds em public.user_preferences
--    para persistir as Regras de Alerta de Consumo do usuario (respeitando RLS).
-- 2) Cria a funcao RPC leve public.get_db_usage_stats() (~1-2 KB por chamada)
--    para o painel Raio-X Real do Banco (espaco total, peso por tabela e
--    Top 5 maiores lancamentos/comprovantes).
--
-- Execute este script uma unica vez no SQL Editor do painel Supabase.
-- ==============================================================================

-- 1. Coluna para persistencia das regras de alerta do monitor por usuario
ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS monitor_thresholds JSONB DEFAULT '{
    "dailyWarningMB": 30,
    "dailyCriticalMB": 100,
    "monthlyLimitGB": 5,
    "maxRequestsPerMinute": 35,
    "singleRequestWarningMB": 2
  }'::jsonb;

-- 2. RPC leve de diagnostico de uso do banco
CREATE OR REPLACE FUNCTION public.get_db_usage_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $func$
DECLARE
  v_db_size bigint;
  v_tables jsonb;
  v_top_transactions jsonb;
  v_transactions_count bigint := 0;
  v_attachments_count bigint := 0;
  v_accounts_count bigint := 0;
  v_cards_count bigint := 0;
  v_cron_runs_count bigint := 0;
BEGIN
  -- Garantir que apenas usuarios autenticados possam consultar
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- 1. Tamanho total do banco PostgreSQL
  SELECT pg_database_size(current_database()) INTO v_db_size;

  -- 2. Tamanho por tabela no schema public
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'table_name', relname,
        'row_count', n_live_tup,
        'total_bytes', pg_total_relation_size(relid),
        'table_bytes', pg_relation_size(relid),
        'extra_bytes', GREATEST(pg_total_relation_size(relid) - pg_relation_size(relid), 0)
      )
      ORDER BY pg_total_relation_size(relid) DESC
    ),
    '[]'::jsonb
  )
  INTO v_tables
  FROM pg_stat_user_tables
  WHERE schemaname = 'public';

  -- 3. Top 5 maiores lancamentos / comprovantes do usuario atual
  SELECT COALESCE(
    jsonb_agg(t),
    '[]'::jsonb
  )
  INTO v_top_transactions
  FROM (
    SELECT
      tx.id,
      COALESCE(tx.description, 'Sem descricao') AS description,
      COALESCE(cat.name, 'Geral') AS category_name,
      tx.date,
      (tx.attachment_url IS NOT NULL AND tx.attachment_url <> '') AS has_attachment,
      (
        octet_length(COALESCE(tx.attachment_url, '')) +
        octet_length(COALESCE(tx.notes, '')) +
        octet_length(COALESCE(tx.description, ''))
      ) AS payload_bytes
    FROM public.transactions tx
    LEFT JOIN public.categories cat ON cat.id = tx.category_id
    WHERE tx.user_id = auth.uid()
    ORDER BY (
      octet_length(COALESCE(tx.attachment_url, '')) +
      octet_length(COALESCE(tx.notes, '')) +
      octet_length(COALESCE(tx.description, ''))
    ) DESC
    LIMIT 5
  ) t;

  -- 4. Metricas de resumo do usuario
  SELECT
    COUNT(*),
    COUNT(*) FILTER (WHERE attachment_url IS NOT NULL AND attachment_url <> '')
  INTO v_transactions_count, v_attachments_count
  FROM public.transactions
  WHERE user_id = auth.uid();

  SELECT COUNT(*) INTO v_accounts_count
  FROM public.accounts
  WHERE user_id = auth.uid();

  SELECT COUNT(*) INTO v_cards_count
  FROM public.credit_cards
  WHERE user_id = auth.uid();

  -- 5. Contagem de historico do pg_cron (caso a extensao esteja ativa)
  BEGIN
    EXECUTE 'SELECT COUNT(*) FROM cron.job_run_details' INTO v_cron_runs_count;
  EXCEPTION WHEN OTHERS THEN
    v_cron_runs_count := 0;
  END;

  RETURN jsonb_build_object(
    'database_size_bytes', v_db_size,
    'free_plan_db_limit_bytes', 524288000, -- 500 MB
    'tables', v_tables,
    'top_transactions', v_top_transactions,
    'transactions_count', v_transactions_count,
    'attachments_count', v_attachments_count,
    'accounts_count', v_accounts_count,
    'cards_count', v_cards_count,
    'cron_runs_count', v_cron_runs_count,
    'checked_at', now()
  );
END;
$func$;

REVOKE ALL ON FUNCTION public.get_db_usage_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_db_usage_stats() TO authenticated;
