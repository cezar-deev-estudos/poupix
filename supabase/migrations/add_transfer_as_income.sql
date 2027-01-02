-- Permite marcar transferências específicas (ex: resgate de reserva) para contar como receita no balanço e relatórios
ALTER TABLE public.transactions
ADD COLUMN IF NOT EXISTS count_transfer_as_income BOOLEAN NOT NULL DEFAULT FALSE;
