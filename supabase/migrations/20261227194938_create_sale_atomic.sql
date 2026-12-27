-- Crea una venta completa en una sola transacción: caja, número, stock, ítems y cobro.
-- Si algo falla no queda nada guardado. Aplicar ANTES de publicar la app que la usa.
-- SECURITY INVOKER: no da permisos nuevos sobre las tablas.
CREATE OR REPLACE FUNCTION public.create_sale_atomic(p_sale jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  main_id constant uuid := '00000000-0000-0000-0000-000000000001';
  v_id uuid := COALESCE(NULLIF(p_sale->>'id', '')::uuid, gen_random_uuid());
  v_store uuid := COALESCE(NULLIF(p_sale->>'store_id', '')::uuid, main_id);
  v_status text := COALESCE(NULLIF(p_sale->>'status', ''), 'completed');
  v_draft boolean := v_status = 'draft';
  v_client uuid := NULLIF(btrim(p_sale->>'client_id'), '')::uuid;
  v_client_name text := NULLIF(btrim(p_sale->>'client_name'), '');
  v_method text := COALESCE(NULLIF(p_sale->>'payment_method', ''), 'pending');
  v_total numeric := COALESCE((p_sale->>'total')::numeric, 0);
  v_items jsonb := COALESCE(NULLIF(p_sale->'items', 'null'::jsonb), '[]'::jsonb);
  v_payments jsonb := COALESCE(NULLIF(p_sale->'payments', 'null'::jsonb), '[]'::jsonb);
  v_sale public.sales;
  v_opened timestamptz;
  v_stock jsonb := '{}'::jsonb;
  v_from_store int;
  v_from_warehouse int;
  r record;
BEGIN
  -- Mismo candado que usa allocate_next_invoice_number; se suelta al terminar la venta.
  PERFORM pg_advisory_xact_lock(hashtext('invoice-seq:' || v_store::text));

  -- Reintento de una venta que sí se guardó pero cuya respuesta se perdió.
  SELECT * INTO v_sale FROM public.sales WHERE id = v_id;
  IF FOUND THEN
    IF COALESCE(v_sale.store_id, main_id) <> v_store THEN
      RAISE EXCEPTION 'La venta ya existe en otra tienda.';
    END IF;
    RETURN jsonb_build_object(
      'sale', to_jsonb(v_sale),
      'items', (SELECT COALESCE(jsonb_agg(to_jsonb(i)), '[]'::jsonb)
                FROM public.sale_items i WHERE i.sale_id = v_id),
      'stock', v_stock,
      'replayed', true);
  END IF;

  IF NOT v_draft THEN
    IF v_client IS NULL OR v_client_name IS NULL THEN
      RAISE EXCEPTION 'Debes seleccionar un cliente para facturar.';
    END IF;
    IF v_method = 'pending' THEN
      RAISE EXCEPTION 'Debes seleccionar un método de pago para facturar.';
    END IF;
    IF jsonb_array_length(v_items) = 0 THEN
      RAISE EXCEPTION 'La factura no tiene productos.';
    END IF;
    IF v_method = 'mixed' AND jsonb_array_length(v_payments) = 0 THEN
      RAISE EXCEPTION 'Falta el detalle del pago mixto.';
    END IF;

    -- FOR SHARE: la caja no se puede cerrar a mitad de la venta.
    SELECT opened_at INTO v_opened
    FROM public.cash_sessions
    WHERE store_id = v_store AND status = 'open'
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'CASH_MUST_OPEN';
    END IF;
    IF (v_opened AT TIME ZONE 'America/Bogota')::date < (now() AT TIME ZONE 'America/Bogota')::date THEN
      RAISE EXCEPTION 'CASH_MUST_CLOSE';
    END IF;
  END IF;

  INSERT INTO public.sales (
    id, client_id, client_name, total, subtotal, tax, transport_price, discount, discount_type,
    status, payment_method, invoice_number, seller_id, seller_name, seller_email, store_id, notes
  ) VALUES (
    v_id, v_client, COALESCE(v_client_name, 'Sin cliente'), v_total,
    COALESCE((p_sale->>'subtotal')::numeric, 0),
    COALESCE((p_sale->>'tax')::numeric, 0),
    COALESCE((p_sale->>'transport_price')::numeric, 0),
    COALESCE((p_sale->>'discount')::numeric, 0),
    COALESCE(NULLIF(p_sale->>'discount_type', ''), 'amount'),
    v_status, v_method, public.allocate_next_invoice_number(v_store),
    p_sale->>'seller_id', p_sale->>'seller_name', p_sale->>'seller_email',
    v_store, NULLIF(btrim(p_sale->>'notes'), '')
  ) RETURNING * INTO v_sale;

  IF NOT v_draft THEN
    -- Orden fijo por producto para que dos ventas no se bloqueen entre sí.
    FOR r IN
      SELECT (i->>'product_id')::uuid AS product_id,
             min(i->>'product_name') AS product_name,
             sum((i->>'quantity')::int)::int AS qty,
             0 AS store_qty, 0 AS warehouse_qty
      FROM jsonb_array_elements(v_items) i
      GROUP BY 1 ORDER BY 1
    LOOP
      IF v_store = main_id THEN
        SELECT COALESCE(stock_store, 0), COALESCE(stock_warehouse, 0)
        INTO r.store_qty, r.warehouse_qty
        FROM public.products WHERE id = r.product_id FOR UPDATE;
      ELSE
        SELECT quantity, 0 INTO r.store_qty, r.warehouse_qty
        FROM public.store_stock
        WHERE store_id = v_store AND product_id = r.product_id FOR UPDATE;
      END IF;

      IF NOT FOUND OR r.store_qty + r.warehouse_qty < r.qty THEN
        RAISE EXCEPTION 'No hay suficiente stock para el producto: %', COALESCE(r.product_name, 'desconocido');
      END IF;

      v_from_store := LEAST(GREATEST(r.store_qty, 0), r.qty);
      v_from_warehouse := r.qty - v_from_store;

      IF v_store = main_id THEN
        UPDATE public.products
        SET stock_store = r.store_qty - v_from_store,
            stock_warehouse = r.warehouse_qty - v_from_warehouse
        WHERE id = r.product_id;
      ELSE
        UPDATE public.store_stock
        SET quantity = r.store_qty - v_from_store, location = 'local'
        WHERE store_id = v_store AND product_id = r.product_id;
      END IF;

      v_stock := v_stock || jsonb_build_object(r.product_id::text, jsonb_build_object(
        'storeDeduction', v_from_store,
        'warehouseDeduction', v_from_warehouse,
        'previousStoreStock', r.store_qty,
        'previousWarehouseStock', r.warehouse_qty,
        'newStoreStock', r.store_qty - v_from_store,
        'newWarehouseStock', r.warehouse_qty - v_from_warehouse));
    END LOOP;
  END IF;

  INSERT INTO public.sale_items (
    sale_id, product_id, product_name, product_reference_code,
    quantity, unit_price, discount, discount_type, total
  )
  SELECT v_id, (i->>'product_id')::uuid, i->>'product_name',
         NULLIF(i->>'product_reference_code', ''),
         (i->>'quantity')::int, (i->>'unit_price')::numeric,
         COALESCE((i->>'discount')::numeric, 0),
         COALESCE(NULLIF(i->>'discount_type', ''), 'amount'),
         (i->>'total')::numeric
  FROM jsonb_array_elements(v_items) i;

  IF NOT v_draft THEN
    IF v_method = 'mixed' THEN
      INSERT INTO public.sale_payments (sale_id, payment_type, amount)
      SELECT v_id, p->>'payment_type', (p->>'amount')::numeric
      FROM jsonb_array_elements(v_payments) p;
    ELSIF v_method = 'credit' THEN
      INSERT INTO public.credits (
        sale_id, client_id, client_name, invoice_number, total_amount, paid_amount,
        pending_amount, status, due_date, last_payment_amount, created_by, created_by_name, store_id
      ) VALUES (
        v_id, v_client, v_client_name, v_sale.invoice_number, v_total, 0,
        v_total, 'pending', NULLIF(p_sale->>'due_date', '')::timestamptz, NULL,
        NULLIF(p_sale->>'created_by', '')::uuid, p_sale->>'created_by_name', v_store);
    ELSE
      INSERT INTO public.sale_payments (sale_id, payment_type, amount)
      VALUES (v_id, v_method, v_total);
      INSERT INTO public.payments (
        sale_id, client_id, client_name, invoice_number,
        total_amount, paid_amount, pending_amount, status
      ) VALUES (
        v_id, v_client, v_client_name, v_sale.invoice_number, v_total,
        CASE WHEN v_method = 'cash' THEN v_total ELSE 0 END,
        CASE WHEN v_method = 'cash' THEN 0 ELSE v_total END,
        CASE WHEN v_method = 'cash' THEN 'completed' ELSE 'pending' END);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'sale', to_jsonb(v_sale),
    'items', (SELECT COALESCE(jsonb_agg(to_jsonb(i)), '[]'::jsonb)
              FROM public.sale_items i WHERE i.sale_id = v_id),
    'stock', v_stock,
    'replayed', false);
END;
$function$;

GRANT EXECUTE ON FUNCTION public.create_sale_atomic(jsonb) TO anon, authenticated, service_role;
