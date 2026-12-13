-- Adiciona coluna opcional "location" (Local da compra/lançamento) na tabela transactions
ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS location TEXT;

COMMENT ON COLUMN public.transactions.location IS 'Local ou estabelecimento opcional vinculado à transação';
