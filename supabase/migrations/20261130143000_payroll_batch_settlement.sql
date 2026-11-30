-- Payroll batch settlement: same owner Treasury account and currency, all or nothing.
CREATE UNIQUE INDEX IF NOT EXISTS payroll_runs_unique_employee_month ON public.payroll_runs(restaurant_id,employee_id,month);
CREATE OR REPLACE FUNCTION payroll_private.record_batch(p_restaurant uuid,p_account uuid,p_items jsonb,p_reference text,p_confirm boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE item jsonb; item_count integer; result jsonb:='[]'::jsonb; rid uuid; r public.payroll_runs; aid public.treasury_accounts;
BEGIN
 IF auth.uid() IS NULL OR NOT coalesce(public.treasury_account_is_owner(p_restaurant),false) THEN RAISE EXCEPTION 'PAYROLL_OWNER_ONLY' USING ERRCODE='42501'; END IF;
 IF p_confirm IS DISTINCT FROM true OR p_account IS NULL OR p_reference IS NULL OR length(trim(p_reference))<3 OR length(trim(p_reference))>150 OR jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'PAYROLL_BATCH_INVALID'; END IF;
 item_count:=jsonb_array_length(p_items);
 IF item_count<1 OR item_count>100 THEN RAISE EXCEPTION 'PAYROLL_BATCH_SIZE'; END IF;
 IF (SELECT count(DISTINCT x->>'run_id') FROM jsonb_array_elements(p_items) x)<>item_count OR (SELECT count(DISTINCT x->>'request_id') FROM jsonb_array_elements(p_items) x)<>item_count THEN RAISE EXCEPTION 'PAYROLL_BATCH_DUPLICATE'; END IF;
 -- Lock payroll rows in the same order across competing batches, before the first account debit.
 FOR rid IN SELECT (x->>'run_id')::uuid FROM jsonb_array_elements(p_items) x ORDER BY (x->>'run_id')::uuid LOOP
   SELECT * INTO STRICT r FROM public.payroll_runs WHERE id=rid AND restaurant_id=p_restaurant FOR UPDATE;
   IF r.settlement_currency IS NULL OR r.branch_id IS NULL THEN RAISE EXCEPTION 'PAYROLL_LEGACY_RECONCILIATION_REQUIRED'; END IF;
 END LOOP;
 SELECT * INTO STRICT aid FROM public.treasury_accounts WHERE id=p_account AND restaurant_id=p_restaurant AND is_active AND branch_id IS NULL AND branch_key IS NULL FOR UPDATE;
 -- Each call validates amount, currency, remaining debt, receipt, owner and available balance.
 -- An error from any call rolls back the entire batch; no exception is swallowed.
 FOR item IN SELECT value FROM jsonb_array_elements(p_items) ORDER BY (value->>'run_id')::uuid LOOP
   result:=result||jsonb_build_array(payroll_private.record_payment((item->>'run_id')::uuid,p_account,(item->>'amount')::numeric,(item->>'request_id')::uuid,trim(p_reference)||' / '||(item->>'run_id'),true));
 END LOOP;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION payroll_private.record_batch(uuid,uuid,jsonb,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION payroll_private.record_batch(uuid,uuid,jsonb,text,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.erp_record_payroll_batch(p_restaurant uuid,p_account uuid,p_items jsonb,p_reference text,p_confirm boolean)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT payroll_private.record_batch(p_restaurant,p_account,p_items,p_reference,p_confirm); $$;
REVOKE ALL ON FUNCTION public.erp_record_payroll_batch(uuid,uuid,jsonb,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_record_payroll_batch(uuid,uuid,jsonb,text,boolean) TO authenticated;
