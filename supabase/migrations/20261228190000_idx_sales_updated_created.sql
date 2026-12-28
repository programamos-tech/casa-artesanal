-- La lista de ventas ordena por updated_at, created_at y muestra 20 por página.
-- Sin este índice Postgres arma los ítems y pagos de TODAS las ventas de la tienda antes de cortar.
CREATE INDEX IF NOT EXISTS idx_sales_updated_created
  ON public.sales (updated_at DESC, created_at DESC);
