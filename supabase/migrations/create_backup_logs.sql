-- =====================================================================
-- Poupix PRO - Historico e Monitoramento de Backups Automaticos
-- =====================================================================
-- Registra cada execucao do backup diario automatico (GitHub Actions)
-- para exibicao visual em Configuracoes -> Backup & Nuvem e alertas
-- na Tela Inicial (concluido / atrasado / falhou).
--
-- Execute este script uma unica vez no SQL Editor do Supabase.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.backup_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status TEXT NOT NULL CHECK (status IN ('success', 'error')),
  tables_count INTEGER NOT NULL DEFAULT 0,
  records_count INTEGER NOT NULL DEFAULT 0,
  file_name TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_backup_logs_created_at ON public.backup_logs(created_at DESC);

ALTER TABLE public.backup_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view backup logs" ON public.backup_logs;
CREATE POLICY "Authenticated users can view backup logs"
  ON public.backup_logs
  FOR SELECT
  TO authenticated
  USING (true);
