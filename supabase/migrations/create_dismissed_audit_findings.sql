-- Tabela para armazenar alertas do Auditor Financeiro ignorados/dispensados pelo usuário
CREATE TABLE IF NOT EXISTS public.dismissed_audit_findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL,
  period_key TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, finding_id)
);

CREATE INDEX IF NOT EXISTS idx_dismissed_audit_findings_user
  ON public.dismissed_audit_findings (user_id, created_at DESC);

ALTER TABLE public.dismissed_audit_findings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own dismissed audit findings" ON public.dismissed_audit_findings;
CREATE POLICY "Users can view own dismissed audit findings"
  ON public.dismissed_audit_findings FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own dismissed audit findings" ON public.dismissed_audit_findings;
CREATE POLICY "Users can insert own dismissed audit findings"
  ON public.dismissed_audit_findings FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own dismissed audit findings" ON public.dismissed_audit_findings;
CREATE POLICY "Users can delete own dismissed audit findings"
  ON public.dismissed_audit_findings FOR DELETE
  USING (auth.uid() = user_id);
