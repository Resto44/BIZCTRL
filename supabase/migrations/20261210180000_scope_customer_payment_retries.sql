-- Guard both installed versions before modifying either function. CREATE OR REPLACE preserves grants.
DO $$ BEGIN
  IF md5(pg_get_functiondef('public.erp_record_customer_debt_payment(jsonb)'::regprocedure)) <> '7040924461530bb6bb6c6c4d8ace2466' THEN RAISE EXCEPTION 'Unexpected erp_record_customer_debt_payment version'; END IF;
  IF md5(pg_get_functiondef('public.erp_record_customer_receivable_payment(jsonb)'::regprocedure)) <> 'bc8605ff5f59b6342b8375f2eabfc56e' THEN RAISE EXCEPTION 'Unexpected erp_record_customer_receivable_payment version'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.erp_record_customer_debt_payment(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_debt_id uuid := NULLIF(BTRIM(COALESCE(p_payload ->> 'debt_id', '')), '')::uuid;
  v_request_id uuid := COALESCE(NULLIF(BTRIM(COALESCE(p_payload ->> 'request_id', '')), '')::uuid, gen_random_uuid());
  v_amount numeric := GREATEST(COALESCE(NULLIF(p_payload ->> 'amount', '')::numeric, 0), 0);
  v_date date := COALESCE(NULLIF(p_payload ->> 'date', '')::date, CURRENT_DATE);
  v_method text := lower(COALESCE(NULLIF(BTRIM(p_payload ->> 'payment_method'), ''), 'cash'));
  v_notes text := NULLIF(BTRIM(COALESCE(p_payload ->> 'notes', '')), '');
  v_debt public.debt_records%ROWTYPE;
  v_payment public.debt_payments%ROWTYPE;
  v_new_paid numeric;
  v_new_remaining numeric;
  v_customer_cache jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'SALES_CLOSING_AUTH_REQUIRED';
  END IF;
  IF v_debt_id IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'CUSTOMER_DEBT_PAYMENT_INVALID';
  END IF;

  SELECT * INTO v_debt
    FROM public.debt_records
   WHERE id = v_debt_id
     AND party_type = 'customer'
     AND type = 'receivable'
   FOR UPDATE;
  IF NOT FOUND OR v_debt.customer_id IS NULL THEN
    RAISE EXCEPTION 'CUSTOMER_DEBT_PAYMENT_INVALID';
  END IF;
  IF public.erp_can_write_scope(v_debt.restaurant_id, v_debt.branch_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'SALES_CLOSING_PERMISSION_DENIED';
  END IF;
  SELECT * INTO v_payment
    FROM public.debt_payments
   WHERE request_id = v_request_id
   LIMIT 1;
  IF FOUND THEN
    IF v_payment.debt_id IS DISTINCT FROM v_debt.id
       OR v_payment.customer_id IS DISTINCT FROM v_debt.customer_id
       OR v_payment.restaurant_id IS DISTINCT FROM v_debt.restaurant_id
       OR v_payment.branch_id IS DISTINCT FROM v_debt.branch_id
       OR v_payment.amount IS DISTINCT FROM v_amount
       OR v_payment.payment_method IS DISTINCT FROM v_method
       OR v_payment.notes IS DISTINCT FROM v_notes
       OR (p_payload->>'date' IS NOT NULL AND v_payment.date IS DISTINCT FROM v_date) THEN
      RAISE EXCEPTION 'CUSTOMER_PAYMENT_REQUEST_CONFLICT';
    END IF;
    SELECT public.erp_refresh_customer_receivable_cache(v_payment.customer_id) INTO v_customer_cache;
    RETURN jsonb_build_object('payment', to_jsonb(v_payment), 'idempotent', true, 'customer_position', v_customer_cache);
  END IF;

  IF v_debt.status IN ('paid', 'written_off') OR COALESCE(v_debt.remaining_amount, 0) <= 0 THEN
    RAISE EXCEPTION 'CUSTOMER_DEBT_PAYMENT_SETTLED';
  END IF;
  IF v_amount > COALESCE(v_debt.remaining_amount, 0) THEN
    RAISE EXCEPTION 'CUSTOMER_DEBT_PAYMENT_EXCEEDS_REMAINING';
  END IF;

  v_new_paid := COALESCE(v_debt.paid_amount, 0) + v_amount;
  v_new_remaining := GREATEST(COALESCE(v_debt.total_amount, 0) - v_new_paid, 0);

  UPDATE public.debt_records
     SET paid_amount = v_new_paid,
         remaining_amount = v_new_remaining,
         status = CASE WHEN v_new_remaining = 0 THEN 'paid' ELSE 'partial' END,
         updated_date = now()
   WHERE id = v_debt.id
   RETURNING * INTO v_debt;

  INSERT INTO public.debt_payments (
    debt_id, customer_id, amount, date, payment_method, notes, party_name,
    party_phone, restaurant_id, branch, branch_id, tenant_id, request_id,
    recorded_by, recorded_by_name, created_by, created_date, updated_date
  ) VALUES (
    v_debt.id, v_debt.customer_id, v_amount, v_date, v_method, v_notes, v_debt.party_name,
    v_debt.party_phone, v_debt.restaurant_id, v_debt.branch, v_debt.branch_id,
    COALESCE(v_debt.tenant_id, v_debt.restaurant_id::text), v_request_id,
    auth.uid()::text, auth.uid()::text, auth.uid()::text, now(), now()
  ) RETURNING * INTO v_payment;

  -- Preserve the existing Customer Management collection history from the same
  -- request. The request_id unique index makes retries idempotent.
  INSERT INTO public.customer_collections (
    debt_id, customer_id, customer_name, amount, date, payment_method, notes,
    branch, branch_id, restaurant_id, tenant_id, request_id, created_by, created_date, updated_date
  ) VALUES (
    v_debt.id, v_debt.customer_id, v_debt.party_name, v_amount, v_date, v_method, v_notes,
    v_debt.branch, v_debt.branch_id, v_debt.restaurant_id,
    COALESCE(v_debt.tenant_id, v_debt.restaurant_id::text), v_request_id, auth.uid()::text, now(), now()
  );

  -- Treasury receives the repayment as a collection, not as sales revenue.
  INSERT INTO public.wallet_transactions (
    transaction_date, transaction_type, direction, wallet, branch, branch_id,
    amount, payment_method, description, reference_id, auto_generated,
    recorded_by, created_by, created_date, updated_date, restaurant_id, tenant_id
  ) VALUES (
    v_date,
    CASE WHEN v_method IN ('cash', 'cash_on_delivery', 'cod') THEN 'credit_collection_cash' ELSE 'credit_collection_network' END,
    'in',
    CASE WHEN v_method IN ('cash', 'cash_on_delivery', 'cod') THEN 'branch_cash' ELSE 'owner_network' END,
    v_debt.branch, v_debt.branch_id, v_amount, v_method,
    'Customer debt repayment', v_payment.id::text, true,
    auth.uid()::text, auth.uid()::text, now(), now(), v_debt.restaurant_id,
    COALESCE(v_debt.tenant_id, v_debt.restaurant_id::text)
  );

  SELECT public.erp_refresh_customer_receivable_cache(v_debt.customer_id) INTO v_customer_cache;
  RETURN jsonb_build_object('payment', to_jsonb(v_payment), 'debt', to_jsonb(v_debt), 'idempotent', false, 'customer_position', v_customer_cache);
END;
$function$
;

CREATE OR REPLACE FUNCTION public.erp_record_customer_receivable_payment(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_restaurant_id uuid := NULLIF(BTRIM(COALESCE(p_payload ->> 'restaurant_id', '')), '')::uuid;
  v_branch_id uuid := NULLIF(BTRIM(COALESCE(p_payload ->> 'branch_id', '')), '')::uuid;
  v_customer_id uuid := NULLIF(BTRIM(COALESCE(p_payload ->> 'customer_id', '')), '')::uuid;
  v_branch text := NULLIF(BTRIM(COALESCE(p_payload ->> 'branch', '')), '');
  v_request_id uuid := COALESCE(NULLIF(BTRIM(COALESCE(p_payload ->> 'request_id', '')), '')::uuid, gen_random_uuid());
  v_amount numeric := NULLIF(BTRIM(COALESCE(p_payload ->> 'amount', '')), '')::numeric;
  v_date date := COALESCE(NULLIF(p_payload ->> 'date', '')::date, CURRENT_DATE);
  v_method text := lower(COALESCE(NULLIF(BTRIM(p_payload ->> 'payment_method'), ''), 'cash'));
  v_notes text := NULLIF(BTRIM(COALESCE(p_payload ->> 'notes', '')), '');
  v_customer public.customers%ROWTYPE;
  v_debt public.debt_records%ROWTYPE;
  v_payment public.debt_payments%ROWTYPE;
  v_cached jsonb;
  v_total_open numeric := 0;
  v_remaining_to_apply numeric;
  v_applied numeric;
  v_new_paid numeric;
  v_new_remaining numeric;
  v_child_request_id uuid;
  v_existing_wallet_id uuid;
  v_payment_rows jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'SALES_CLOSING_AUTH_REQUIRED';
  END IF;
  IF v_restaurant_id IS NULL OR v_branch_id IS NULL OR v_branch IS NULL
     OR v_customer_id IS NULL OR v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'CUSTOMER_DEBT_PAYMENT_INVALID';
  END IF;

  v_method := CASE v_method
    WHEN 'network' THEN 'card'
    WHEN 'pos' THEN 'card'
    WHEN 'online_payment' THEN 'online'
    WHEN 'digital' THEN 'online'
    WHEN 'bank' THEN 'bank_transfer'
    WHEN 'transfer' THEN 'bank_transfer'
    ELSE v_method
  END;
  IF v_method NOT IN ('cash', 'card', 'bank_transfer', 'online', 'wallet') THEN
    RAISE EXCEPTION 'CUSTOMER_DEBT_PAYMENT_METHOD_INVALID';
  END IF;

  SELECT * INTO v_customer
    FROM public.customers
   WHERE id = v_customer_id
     AND restaurant_id = v_restaurant_id
     AND COALESCE(is_active, true) = true
     AND (branch_id IS NULL OR branch_id = v_branch_id OR branch IS NULL OR branch = v_branch)
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SALES_CLOSING_CREDIT_CUSTOMER_INVALID';
  END IF;
  IF public.erp_can_write_scope(v_restaurant_id, v_branch_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'SALES_CLOSING_PERMISSION_DENIED';
  END IF;

  SELECT id INTO v_existing_wallet_id
    FROM public.wallet_transactions
   WHERE settlement_request_id = v_request_id
   LIMIT 1;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.wallet_transactions w
      WHERE w.id = v_existing_wallet_id AND w.restaurant_id = v_restaurant_id
        AND w.branch_id = v_branch_id AND w.customer_id = v_customer_id
        AND w.amount = v_amount AND w.payment_method = v_method
        AND (p_payload->>'date' IS NULL OR w.transaction_date = v_date)
    ) THEN
      RAISE EXCEPTION 'CUSTOMER_PAYMENT_REQUEST_CONFLICT';
    END IF;
    SELECT COALESCE(jsonb_agg(to_jsonb(payment) ORDER BY payment.created_date), '[]'::jsonb)
      INTO v_payment_rows
      FROM public.debt_payments AS payment
     WHERE payment.restaurant_id = v_restaurant_id AND payment.branch_id = v_branch_id
       AND payment.customer_id = v_customer_id
       AND payment.request_id IN (
         SELECT (substr(md5(v_request_id::text || ':' || debt.id::text), 1, 32))::uuid
           FROM public.debt_records AS debt
          WHERE debt.customer_id = v_customer_id
            AND debt.restaurant_id = v_restaurant_id
            AND (debt.branch_id = v_branch_id OR (debt.branch_id IS NULL AND debt.branch = v_branch))
       );
    IF jsonb_array_length(v_payment_rows) = 0 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(v_payment_rows) AS row_data
      WHERE (row_data->>'notes') IS DISTINCT FROM v_notes
    ) THEN
      RAISE EXCEPTION 'CUSTOMER_PAYMENT_REQUEST_CONFLICT';
    END IF;
    SELECT public.erp_refresh_customer_receivable_cache(v_customer_id) INTO v_cached;
    RETURN jsonb_build_object(
      'payment', COALESCE(v_payment_rows -> 0, '{}'::jsonb),
      'payments', v_payment_rows,
      'idempotent', true,
      'customer_position', v_cached
    );
  END IF;

  FOR v_debt IN
    SELECT *
      FROM public.debt_records
     WHERE customer_id = v_customer_id
       AND restaurant_id = v_restaurant_id
       AND party_type = 'customer'
       AND type = 'receivable'
       AND (branch_id = v_branch_id OR (branch_id IS NULL AND branch = v_branch))
       AND COALESCE(remaining_amount, 0) > 0
       AND status NOT IN ('paid', 'written_off')
     ORDER BY due_date NULLS LAST, date, created_date, id
     FOR UPDATE
  LOOP
    v_total_open := v_total_open + GREATEST(COALESCE(v_debt.remaining_amount, 0), 0);
  END LOOP;

  IF v_total_open <= 0 THEN
    RAISE EXCEPTION 'CUSTOMER_DEBT_PAYMENT_SETTLED';
  END IF;
  IF v_amount > v_total_open THEN
    RAISE EXCEPTION 'CUSTOMER_DEBT_PAYMENT_EXCEEDS_REMAINING';
  END IF;

  v_remaining_to_apply := v_amount;
  FOR v_debt IN
    SELECT *
      FROM public.debt_records
     WHERE customer_id = v_customer_id
       AND restaurant_id = v_restaurant_id
       AND party_type = 'customer'
       AND type = 'receivable'
       AND (branch_id = v_branch_id OR (branch_id IS NULL AND branch = v_branch))
       AND COALESCE(remaining_amount, 0) > 0
       AND status NOT IN ('paid', 'written_off')
     ORDER BY due_date NULLS LAST, date, created_date, id
     FOR UPDATE
  LOOP
    EXIT WHEN v_remaining_to_apply <= 0;
    v_applied := LEAST(v_remaining_to_apply, GREATEST(COALESCE(v_debt.remaining_amount, 0), 0));
    v_new_paid := COALESCE(v_debt.paid_amount, 0) + v_applied;
    v_new_remaining := GREATEST(COALESCE(v_debt.total_amount, 0) - v_new_paid, 0);

    UPDATE public.debt_records
       SET paid_amount = v_new_paid,
           remaining_amount = v_new_remaining,
           status = CASE WHEN v_new_remaining = 0 THEN 'paid' ELSE 'partial' END,
           updated_date = now()
     WHERE id = v_debt.id
     RETURNING * INTO v_debt;

    v_child_request_id := (substr(md5(v_request_id::text || ':' || v_debt.id::text), 1, 32))::uuid;
    INSERT INTO public.debt_payments (
      debt_id, customer_id, amount, date, payment_method, notes, party_name,
      party_phone, restaurant_id, branch, branch_id, tenant_id, request_id,
      recorded_by, recorded_by_name, created_by, created_date, updated_date
    ) VALUES (
      v_debt.id, v_customer_id, v_applied, v_date, v_method, v_notes, v_debt.party_name,
      v_debt.party_phone, v_restaurant_id, v_branch, v_branch_id,
      COALESCE(v_debt.tenant_id, v_restaurant_id::text), v_child_request_id,
      auth.uid()::text, auth.uid()::text, auth.uid()::text, now(), now()
    ) RETURNING * INTO v_payment;

    INSERT INTO public.customer_collections (
      debt_id, customer_id, customer_name, amount, date, payment_method, notes,
      branch, branch_id, restaurant_id, tenant_id, request_id, created_by, created_date, updated_date
    ) VALUES (
      v_debt.id, v_customer_id, v_debt.party_name, v_applied, v_date, v_method, v_notes,
      v_branch, v_branch_id, v_restaurant_id, COALESCE(v_debt.tenant_id, v_restaurant_id::text),
      v_child_request_id, auth.uid()::text, now(), now()
    );

    v_payment_rows := v_payment_rows || jsonb_build_array(to_jsonb(v_payment));
    v_remaining_to_apply := v_remaining_to_apply - v_applied;
  END LOOP;

  INSERT INTO public.wallet_transactions (
    transaction_date, transaction_type, direction, wallet, branch, branch_id,
    amount, payment_method, description, reference_id, auto_generated,
    recorded_by, created_by, created_date, updated_date, restaurant_id, tenant_id,
    settlement_request_id, customer_id
  ) VALUES (
    v_date,
    CASE WHEN v_method = 'cash' THEN 'credit_collection_cash' ELSE 'credit_collection_network' END,
    'in', CASE WHEN v_method = 'cash' THEN 'branch_cash' ELSE 'owner_network' END,
    v_branch, v_branch_id, v_amount, v_method, 'Customer debt repayment', v_request_id::text, true,
    auth.uid()::text, auth.uid()::text, now(), now(), v_restaurant_id,
    COALESCE(v_customer.tenant_id, v_restaurant_id::text), v_request_id, v_customer_id
  );

  -- Collection trigger owns cash posting, including the settlement total.
  -- Do not also post the aggregate here: that would count the same money twice.

  SELECT public.erp_refresh_customer_receivable_cache(v_customer_id) INTO v_cached;
  RETURN jsonb_build_object(
    'payment', COALESCE(v_payment_rows -> 0, '{}'::jsonb),
    'payments', v_payment_rows,
    'idempotent', false,
    'customer_position', v_cached
  );
END;
$function$
;
