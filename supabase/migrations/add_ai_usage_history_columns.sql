-- Adiciona colunas de histórico de perguntas/respostas na tabela ai_usage_logs
ALTER TABLE public.ai_usage_logs
  ADD COLUMN IF NOT EXISTS question TEXT,
  ADD COLUMN IF NOT EXISTS answer TEXT;

DROP POLICY IF EXISTS "Users can delete own ai usage logs" ON public.ai_usage_logs;
CREATE POLICY "Users can delete own ai usage logs"
  ON public.ai_usage_logs FOR DELETE
  USING (auth.uid() = user_id);
