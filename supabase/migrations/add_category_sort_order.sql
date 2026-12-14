-- Adiciona coluna opcional "sort_order" para ordenação manual das categorias no Relatório Anual
ALTER TABLE public.categories
  ADD COLUMN IF NOT EXISTS sort_order INTEGER;

COMMENT ON COLUMN public.categories.sort_order IS 'Ordem manual de exibição da categoria nos relatórios';
