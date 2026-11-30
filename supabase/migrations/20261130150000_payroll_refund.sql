-- A client must not create a refund-shaped transaction without a linked payroll reversal.
CREATE OR REPLACE FUNCTION payroll_private.guard_wallet() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP<>'INSERT' AND (OLD.reference_id LIKE 'payroll:%' OR OLD.transaction_type='owner_salary_refund') THEN RAISE EXCEPTION 'PAYROLL_TREASURY_IMMUTABLE'; END IF;
 IF TG_OP<>'DELETE' AND (NEW.reference_id LIKE 'payroll:%' OR NEW.transaction_type='owner_salary_refund') AND current_user IN ('authenticated','anon') THEN RAISE EXCEPTION 'PAYROLL_USE_SETTLEMENT_RPC'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $$;
-- Compensating owner payroll refund; actual money returned, no deletion or new expense.
CREATE UNIQUE INDEX IF NOT EXISTS payroll_reversal_original_unique ON public.wallet_transactions(reference_id) WHERE transaction_type='owner_salary_refund' AND reference_id LIKE 'payroll:reverse:%';
CREATE OR REPLACE FUNCTION payroll_private.reverse_payment(p_run uuid,p_payment uuid,p_request uuid,p_reason text,p_confirm boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.payroll_runs; original public.wallet_transactions; prior public.wallet_transactions; a public.treasury_accounts; actor text; remaining_paid numeric; ref text;
BEGIN
 IF auth.uid() IS NULL OR p_run IS NULL OR p_payment IS NULL OR p_request IS NULL OR p_confirm IS DISTINCT FROM true OR length(trim(coalesce(p_reason,'')))<8 OR length(p_reason)>300 THEN RAISE EXCEPTION 'PAYROLL_REFUND_INVALID'; END IF;
 SELECT * INTO STRICT r FROM public.payroll_runs WHERE id=p_run FOR UPDATE;
 IF NOT coalesce(public.treasury_account_is_owner(r.restaurant_id),false) THEN RAISE EXCEPTION 'PAYROLL_OWNER_ONLY' USING ERRCODE='42501'; END IF;
 IF r.settlement_currency IS NULL OR r.branch_id IS NULL THEN RAISE EXCEPTION 'PAYROLL_LEGACY_RECONCILIATION_REQUIRED'; END IF;
 SELECT * INTO STRICT original FROM public.wallet_transactions WHERE id=p_payment AND restaurant_id=r.restaurant_id AND branch_id=r.branch_id AND reference_id='payroll:'||r.id::text AND transaction_type='owner_salary_payment' AND direction='out' AND currency=r.settlement_currency AND amount>0 AND auto_generated IS TRUE;
 ref:='payroll:reverse:'||original.id::text;
 SELECT * INTO prior FROM public.wallet_transactions WHERE id=p_request;
 IF FOUND THEN
  IF prior.reference_id=ref AND prior.restaurant_id=r.restaurant_id AND prior.transaction_type='owner_salary_refund' AND prior.description='Payroll refund / '||trim(p_reason) THEN RETURN to_jsonb(r); END IF;
  RAISE EXCEPTION 'PAYROLL_REQUEST_CONFLICT';
 END IF;
 SELECT * INTO prior FROM public.wallet_transactions WHERE reference_id=ref AND transaction_type='owner_salary_refund';
 IF FOUND THEN
  IF prior.restaurant_id=r.restaurant_id AND prior.description='Payroll refund / '||trim(p_reason) THEN RETURN to_jsonb(r); END IF;
  RAISE EXCEPTION 'PAYROLL_ALREADY_REFUNDED';
 END IF;
 IF r.status NOT IN ('finalized','paid') OR original.amount>r.treasury_paid_amount THEN RAISE EXCEPTION 'PAYROLL_REFUND_BALANCE_INVALID'; END IF;
 SELECT * INTO STRICT a FROM public.treasury_accounts WHERE id=original.account_id AND restaurant_id=r.restaurant_id AND currency=r.settlement_currency AND is_active AND branch_id IS NULL AND branch_key IS NULL FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.wallet_transactions t WHERE t.account_id=a.id AND t.restaurant_id=r.restaurant_id AND t.currency IS NOT NULL AND t.currency<>a.currency) THEN RAISE EXCEPTION 'PAYROLL_ACCOUNT_CURRENCY_CONFLICT'; END IF;
 actor:=auth.uid()::text;
 INSERT INTO public.wallet_transactions(id,restaurant_id,branch_id,branch,account_id,currency,transaction_date,transaction_type,direction,wallet,amount,payment_method,description,reference_id,auto_generated,created_by,recorded_by)
 VALUES(p_request,r.restaurant_id,r.branch_id,original.branch,a.id,a.currency,(now() AT TIME ZONE 'Asia/Riyadh')::date,'owner_salary_refund','in',original.wallet,original.amount,original.payment_method,'Payroll refund / '||trim(p_reason),ref,true,actor,actor);
 remaining_paid:=r.treasury_paid_amount-original.amount;
 UPDATE public.payroll_runs SET treasury_paid_amount=remaining_paid,treasury_paid_at=CASE WHEN remaining_paid=0 THEN NULL ELSE treasury_paid_at END,status='finalized' WHERE id=r.id RETURNING * INTO STRICT r;
 RETURN to_jsonb(r);
END; $$;
REVOKE ALL ON FUNCTION payroll_private.reverse_payment(uuid,uuid,uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION payroll_private.reverse_payment(uuid,uuid,uuid,text,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.erp_reverse_payroll_payment(p_run uuid,p_payment uuid,p_request uuid,p_reason text,p_confirm boolean)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT payroll_private.reverse_payment(p_run,p_payment,p_request,p_reason,p_confirm); $$;
REVOKE ALL ON FUNCTION public.erp_reverse_payroll_payment(uuid,uuid,uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_reverse_payroll_payment(uuid,uuid,uuid,text,boolean) TO authenticated;
