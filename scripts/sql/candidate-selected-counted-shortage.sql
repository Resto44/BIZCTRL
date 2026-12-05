-- Candidate for isolated testing; not wired into production finalization.
-- Wallet settlement covers the recorded shortage, not a new sale or a new physical count.
CREATE OR REPLACE FUNCTION public.erp_apply_selected_counted_shortage(
 p_closing_id uuid, p_request_id uuid, p_selection jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE
 c public.daily_sales; s public.cash_shortages; a public.treasury_accounts;
 v_source text:=p_selection->>'source'; v_account uuid:=NULLIF(p_selection->>'account_id','')::uuid;
 v_amount numeric; v_balance numeric; v_owner_all_zero boolean; v_owner_count integer;
 v_currency text; v_business_mode text; v_debit uuid; v_result jsonb;
BEGIN
 IF auth.uid() IS NULL OR p_request_id IS NULL OR p_selection->'confirmed' IS DISTINCT FROM 'true'::jsonb
 OR v_source IS NULL OR v_source NOT IN ('restaurant','treasury','owner')
 THEN RAISE EXCEPTION 'SHORTAGE_SELECTION_INVALID'; END IF;
 SELECT * INTO c FROM public.daily_sales WHERE id=p_closing_id FOR UPDATE;
 IF NOT FOUND OR c.closing_state<>'finalized' THEN RAISE EXCEPTION 'SHORTAGE_FINALIZED_REQUIRED'; END IF;
 IF NOT public.treasury_account_is_owner(c.restaurant_id::uuid)
 OR NOT public.erp_can_write_scope(c.restaurant_id::uuid,c.branch_id)
 THEN RAISE EXCEPTION 'SHORTAGE_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|','sales_closing_wallet',c.restaurant_id,c.branch_id::text),0));
 SELECT * INTO s FROM public.cash_shortages WHERE closing_id=c.id AND type='Shortage' FOR UPDATE;
 IF NOT FOUND OR s.shortage_amount<=0 OR s.restaurant_id IS DISTINCT FROM c.restaurant_id::uuid OR s.branch_id IS DISTINCT FROM c.branch_id
 OR s.shortage_amount IS DISTINCT FROM -c.cash_difference THEN RAISE EXCEPTION 'SHORTAGE_SCOPE_OR_AMOUNT_CHANGED'; END IF;
 IF c.date IS DISTINCT FROM (now() AT TIME ZONE 'Asia/Riyadh')::date
 THEN RAISE EXCEPTION 'SHORTAGE_DATE_REVIEW_REQUIRED'; END IF;
 v_amount:=s.shortage_amount;
 IF (p_selection->>'amount')::numeric IS DISTINCT FROM v_amount THEN RAISE EXCEPTION 'SHORTAGE_AMOUNT_CHANGED'; END IF;
 IF s.status='Resolved' OR s.wallet_payment_amount<>0 OR s.owner_payment_amount<>0
 OR EXISTS(SELECT 1 FROM public.wallet_transactions WHERE reference_id=c.id::text AND transaction_type='closing_settlement')
 THEN RAISE EXCEPTION 'SHORTAGE_ALREADY_SETTLED_OR_PARTIAL'; END IF;
 SELECT r.currency,coalesce(nullif(r.business_mode::text,''),r.business_type) INTO v_currency,v_business_mode
 FROM public.restaurants r WHERE r.id=c.restaurant_id::uuid;
 IF v_business_mode IS DISTINCT FROM 'restaurant' THEN RAISE EXCEPTION 'SHORTAGE_RESTAURANT_SCOPE_REQUIRED'; END IF;
 IF v_currency IS NULL OR v_currency IS DISTINCT FROM p_selection->>'currency' THEN RAISE EXCEPTION 'SHORTAGE_CURRENCY_CHANGED'; END IF;
 -- Lock the account rows in consistent order before computing the ledger balance.
 PERFORM 1 FROM public.treasury_accounts ta WHERE ta.restaurant_id=c.restaurant_id::uuid AND ta.currency=v_currency AND ta.is_active ORDER BY ta.id FOR UPDATE;
 IF v_source='owner' THEN
  IF v_account IS NOT NULL THEN RAISE EXCEPTION 'SHORTAGE_SELECTION_INVALID'; END IF;
  SELECT count(*),bool_and(x.balance IS NOT DISTINCT FROM 0) INTO v_owner_count,v_owner_all_zero FROM (
   SELECT ta.id,ta.opening_balance+coalesce(sum(CASE WHEN w.direction='in' THEN w.amount WHEN w.direction='out' THEN -w.amount ELSE 0 END),0) balance
   FROM public.treasury_accounts ta LEFT JOIN public.wallet_transactions w ON w.account_id=ta.id AND w.restaurant_id=ta.restaurant_id
   WHERE ta.restaurant_id=c.restaurant_id::uuid AND ta.is_active AND ta.currency=v_currency AND ta.branch_id IS NULL AND ta.branch_key IS NULL AND ta.account_type IN ('cash','bank','digital_wallet')
   GROUP BY ta.id) x;
  IF v_owner_count=0 OR v_owner_all_zero IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'SHORTAGE_OWNER_WALLET_CHECK_REQUIRED'; END IF;
  IF s.owner_settlement_required IS DISTINCT FROM v_amount THEN RAISE EXCEPTION 'SHORTAGE_AMOUNT_CHANGED'; END IF;
  v_result:=public.erp_record_sales_closing_owner_payment(c.id,p_request_id);
 ELSE
  SELECT * INTO a FROM public.treasury_accounts ta WHERE ta.id=v_account AND ta.restaurant_id=c.restaurant_id::uuid AND ta.is_active AND ta.currency=v_currency
   AND ((v_source='restaurant' AND (ta.branch_id=c.branch_id OR (ta.branch_id IS NULL AND ta.branch_key=c.branch)) AND ta.account_type IN ('cash','petty_cash'))
   OR (v_source='treasury' AND ta.branch_id IS NULL AND ta.branch_key IS NULL AND ta.account_type IN ('cash','bank','digital_wallet')));
  IF NOT FOUND THEN RAISE EXCEPTION 'SHORTAGE_WALLET_SCOPE_INVALID'; END IF;
  SELECT a.opening_balance+coalesce(sum(CASE WHEN direction='in' THEN amount WHEN direction='out' THEN -amount ELSE 0 END),0) INTO v_balance
   FROM public.wallet_transactions WHERE account_id=a.id AND restaurant_id=a.restaurant_id;
  IF v_balance<v_amount THEN RAISE EXCEPTION 'SHORTAGE_WALLET_INSUFFICIENT'; END IF;
  INSERT INTO public.wallet_transactions(transaction_date,transaction_type,flow_type,direction,wallet,branch,branch_id,amount,payment_method,description,reference_id,auto_generated,restaurant_id,account_id,settlement_request_id,currency,recorded_by,created_by)
  VALUES(c.date,'closing_settlement','closing_settlement','out',CASE WHEN v_source='restaurant' THEN 'branch_cash' ELSE coalesce(a.legacy_wallet_key,'owner_cash') END,c.branch,c.branch_id,v_amount,'cash','Selected counted shortage settlement',c.id::text,true,a.restaurant_id,a.id,p_request_id,v_currency,auth.uid()::text,auth.uid()::text) RETURNING id INTO v_debit;
  UPDATE public.cash_shortages SET wallet_payment_amount=v_amount,wallet_payment_transaction_id=v_debit,owner_settlement_required=0,
   responsible_party=CASE WHEN v_source='restaurant' THEN 'branch_wallet' ELSE 'owner' END,status='Resolved',reviewed_by=auth.uid()::text,reviewed_at=now(),updated_date=now()
   WHERE id=s.id;
  v_result:=jsonb_build_object('amount',v_amount,'status','Resolved','wallet_transaction_id',v_debit);
 END IF;
 INSERT INTO public.sales_closing_audit_log(closing_id,restaurant_id,actor_id,actor_role,action,request_id,new_value)
 VALUES(c.id,c.restaurant_id,auth.uid(),'owner','selected_counted_shortage_settled',p_request_id,jsonb_build_object('source',v_source,'account_id',v_account,'amount',v_amount,'original_difference',c.cash_difference,'result',v_result));
 INSERT INTO public.sales_closing_settlement_snapshots(closing_id,closing_version,settlement_snapshot)
 VALUES(c.id,c.closing_version,jsonb_build_object('source',v_source,'required_funding',v_amount,'settlement_status','Resolved','result',v_result));
 RETURN v_result||jsonb_build_object('source',v_source,'original_shortage',v_amount);
END $fn$;
REVOKE ALL ON FUNCTION public.erp_apply_selected_counted_shortage(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated;
