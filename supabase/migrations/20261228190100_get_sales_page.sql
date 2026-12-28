-- Página de la lista de ventas en un solo viaje: total, ventas con ítems y pagos,
-- crédito y traslado asociados. Solo lectura.
CREATE OR REPLACE FUNCTION public.get_sales_page(
  p_store_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $function$
DECLARE
  c_main constant uuid := '00000000-0000-0000-0000-000000000001';
  v_store uuid := COALESCE(p_store_id, c_main);
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 20), 1), 200);
  v_offset integer := GREATEST(COALESCE(p_offset, 0), 0);
  v_total bigint;
  v_rows jsonb;
BEGIN
  SELECT count(*) INTO v_total
  FROM public.sales s
  WHERE (s.store_id = v_store OR (v_store = c_main AND s.store_id IS NULL))
    AND (p_from IS NULL OR s.created_at >= p_from)
    AND (p_to IS NULL OR s.created_at <= p_to);

  -- Primero se eligen las ventas de la página; los detalles se buscan solo para esas.
  WITH page AS MATERIALIZED (
    SELECT s.*
    FROM public.sales s
    WHERE (s.store_id = v_store OR (v_store = c_main AND s.store_id IS NULL))
      AND (p_from IS NULL OR s.created_at >= p_from)
      AND (p_to IS NULL OR s.created_at <= p_to)
    ORDER BY s.updated_at DESC, s.created_at DESC, s.id
    LIMIT v_limit OFFSET v_offset
  )
  SELECT COALESCE(jsonb_agg(
    to_jsonb(p) || jsonb_build_object(
      'sale_items', it.items,
      'sale_payments', pay.payments,
      'credit', cr.credit,
      'transfer', tr.transfer,
      -- Cliente de otra tienda sin traslado enlazado: la app lo busca por cercanía de fecha.
      'transfer_lookup', tr.transfer IS NULL AND EXISTS (
        SELECT 1 FROM public.clients c
        WHERE c.id = p.client_id
          AND c.store_id IS NOT NULL
          AND c.store_id <> COALESCE(p.store_id, c_main)
      )
    )
    ORDER BY p.updated_at DESC, p.created_at DESC, p.id
  ), '[]'::jsonb) INTO v_rows
  FROM page p
  LEFT JOIN LATERAL (
    SELECT COALESCE(jsonb_agg(
      to_jsonb(i) || jsonb_build_object(
        'product_reference_code',
        COALESCE(
          NULLIF(NULLIF(i.product_reference_code, ''), 'N/A'),
          -- Subconsulta y no JOIN: un JOIN puede cambiar el orden de los ítems en el ticket.
          (SELECT NULLIF(pr.reference, '') FROM public.products pr WHERE pr.id = i.product_id),
          'N/A'
        )
      )
    ), '[]'::jsonb) AS items
    FROM public.sale_items i
    WHERE i.sale_id = p.id
  ) it ON true
  LEFT JOIN LATERAL (
    SELECT COALESCE(jsonb_agg(to_jsonb(sp)), '[]'::jsonb) AS payments
    FROM public.sale_payments sp
    WHERE sp.sale_id = p.id
  ) pay ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_build_object('id', c.id, 'client_name', c.client_name, 'status', c.status) AS credit
    FROM public.credits c
    WHERE c.sale_id = p.id AND p.payment_method = 'credit'
    ORDER BY c.created_at DESC
    LIMIT 1
  ) cr ON true
  LEFT JOIN LATERAL (
    SELECT jsonb_build_object('id', t.id, 'transfer_number', t.transfer_number) AS transfer
    FROM public.stock_transfers t
    WHERE t.sale_id = p.id
    ORDER BY t.created_at DESC
    LIMIT 1
  ) tr ON true;

  RETURN jsonb_build_object('total', v_total, 'sales', v_rows);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.get_sales_page(uuid, integer, integer, timestamptz, timestamptz)
  TO anon, authenticated, service_role;
