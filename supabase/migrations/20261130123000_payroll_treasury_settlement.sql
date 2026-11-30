-- Payroll settlement v1: owner Treasury only; no expense accrual or bank initiation.
BEGIN;
ALTER TABLE public.payroll_runs ADD COLUMN IF NOT EXISTS settlement_currency text;
ALTER TABLE public.payroll_runs ADD COLUMN IF NOT EXISTS treasury_paid_amount numeric NOT NULL DEFAULT 0;
ALTER TABLE public.payroll_runs ADD COLUMN IF NOT EXISTS treasury_paid_at timestamptz;
CREATE SCHEMA IF NOT EXISTS payroll_private;
REVOKE ALL ON SCHEMA payroll_private FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA payroll_private TO authenticated;
CREATE OR REPLACE FUNCTION payroll_private.guard_run() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE e public.employees; cur text;
BEGIN
 IF TG_OP='DELETE' THEN
   IF OLD.status IN ('finalized','paid') THEN RAISE EXCEPTION 'PAYROLL_FINALIZED_IMMUTABLE'; END IF;
   RETURN OLD;
 END IF;
 IF TG_OP='UPDATE' AND OLD.settlement_currency IS NULL AND OLD.status IN ('finalized','paid') THEN RAISE EXCEPTION 'PAYROLL_LEGACY_RECONCILIATION_REQUIRED'; END IF;
 IF TG_OP='UPDATE' AND OLD.settlement_currency IS NOT NULL AND OLD.status IN ('finalized','paid') THEN
   IF current_user IN ('authenticated','anon') THEN RAISE EXCEPTION 'PAYROLL_USE_SETTLEMENT_RPC'; END IF;
   IF (to_jsonb(NEW)-ARRAY['status','treasury_paid_amount','treasury_paid_at','updated_date']) IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','treasury_paid_amount','treasury_paid_at','updated_date']) THEN RAISE EXCEPTION 'PAYROLL_FINALIZED_IMMUTABLE'; END IF;
   RETURN NEW;
 END IF;
 IF NEW.treasury_paid_amount<>0 OR NEW.treasury_paid_at IS NOT NULL THEN RAISE EXCEPTION 'PAYROLL_USE_SETTLEMENT_RPC'; END IF;
 IF NEW.status='paid' THEN RAISE EXCEPTION 'PAYROLL_USE_SETTLEMENT_RPC'; END IF;
 IF NEW.status IS NULL OR NEW.status NOT IN ('draft','finalized') THEN RAISE EXCEPTION 'PAYROLL_STATUS_INVALID'; END IF;
 IF NEW.status='finalized' AND (TG_OP='INSERT' OR OLD.status='draft') THEN
   IF NOT public.treasury_account_is_owner(NEW.restaurant_id) THEN RAISE EXCEPTION 'PAYROLL_OWNER_ONLY'; END IF;
   SELECT * INTO STRICT e FROM public.employees WHERE id=NEW.employee_id AND restaurant_id=NEW.restaurant_id;
   IF e.branch_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=e.branch_id AND b.restaurant_id=NEW.restaurant_id) THEN RAISE EXCEPTION 'PAYROLL_ASSIGN_BRANCH_FIRST'; END IF;
   SELECT upper(currency) INTO cur FROM public.restaurants WHERE id=NEW.restaurant_id;
   IF cur IS NULL OR cur !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'PAYROLL_CURRENCY_REQUIRED'; END IF;
   IF NEW.final_salary IS NULL OR NEW.final_salary<0 OR NEW.final_salary<>round(NEW.final_salary,2) OR
      NEW.final_salary<>greatest(0,round(coalesce(NEW.base_salary,0)+coalesce(NEW.bonuses,0)-coalesce(NEW.deductions,0)-coalesce(NEW.advances,0),2)) THEN RAISE EXCEPTION 'PAYROLL_AMOUNT_INVALID'; END IF;
   NEW.branch_id:=e.branch_id; NEW.settlement_currency:=cur;
 ELSE
   IF NEW.settlement_currency IS NOT NULL THEN RAISE EXCEPTION 'PAYROLL_CURRENCY_SERVER_ASSIGNED'; END IF;
 END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS payroll_guard_run ON public.payroll_runs;
CREATE TRIGGER payroll_guard_run BEFORE INSERT OR UPDATE OR DELETE ON public.payroll_runs FOR EACH ROW EXECUTE FUNCTION payroll_private.guard_run();
CREATE OR REPLACE FUNCTION payroll_private.guard_wallet() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 IF TG_OP<>'INSERT' AND OLD.reference_id LIKE 'payroll:%' THEN RAISE EXCEPTION 'PAYROLL_TREASURY_IMMUTABLE'; END IF;
 IF TG_OP<>'DELETE' AND NEW.reference_id LIKE 'payroll:%' AND current_user IN ('authenticated','anon') THEN RAISE EXCEPTION 'PAYROLL_USE_SETTLEMENT_RPC'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS payroll_guard_wallet ON public.wallet_transactions;
CREATE TRIGGER payroll_guard_wallet BEFORE INSERT OR UPDATE OR DELETE ON public.wallet_transactions FOR EACH ROW EXECUTE FUNCTION payroll_private.guard_wallet();
CREATE OR REPLACE FUNCTION payroll_private.record_payment(p_run uuid,p_account uuid,p_amount numeric,p_request uuid,p_reference text,p_confirm boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.payroll_runs; a public.treasury_accounts; w public.wallet_transactions; balance numeric; v_branch_key text; actor text; amount_paid numeric; method text; wallet_key text;
BEGIN
 IF auth.uid() IS NULL OR p_run IS NULL OR p_account IS NULL OR p_request IS NULL OR p_confirm IS DISTINCT FROM true OR p_amount IS NULL OR p_amount<=0 OR p_amount>10000000 OR p_amount<>round(p_amount,2) OR length(trim(coalesce(p_reference,'')))<3 OR length(p_reference)>200 THEN RAISE EXCEPTION 'PAYROLL_PAYMENT_INVALID'; END IF;
 SELECT * INTO STRICT r FROM public.payroll_runs WHERE id=p_run FOR UPDATE;
 IF NOT public.treasury_account_is_owner(r.restaurant_id) THEN RAISE EXCEPTION 'PAYROLL_OWNER_ONLY' USING ERRCODE='42501'; END IF;
 IF r.settlement_currency IS NULL OR r.branch_id IS NULL THEN RAISE EXCEPTION 'PAYROLL_LEGACY_RECONCILIATION_REQUIRED'; END IF;
 SELECT * INTO w FROM public.wallet_transactions WHERE id=p_request;
 IF FOUND THEN
   IF w.restaurant_id=r.restaurant_id AND w.reference_id='payroll:'||r.id::text AND w.account_id=p_account AND w.amount=p_amount AND w.description='Payroll '||r.month||' / '||trim(p_reference) THEN RETURN to_jsonb(r); END IF;
   RAISE EXCEPTION 'PAYROLL_REQUEST_CONFLICT';
 END IF;
 -- Reopening a dialog after a lost response must not replay the same receipt.
 SELECT * INTO w FROM public.wallet_transactions WHERE restaurant_id=r.restaurant_id AND reference_id='payroll:'||r.id::text AND description='Payroll '||r.month||' / '||trim(p_reference);
 IF FOUND THEN
   IF w.account_id=p_account AND w.amount=p_amount THEN RETURN to_jsonb(r); END IF;
   RAISE EXCEPTION 'PAYROLL_RECEIPT_ALREADY_USED';
 END IF;
 IF r.status<>'finalized' OR p_amount>r.final_salary-r.treasury_paid_amount THEN RAISE EXCEPTION 'PAYROLL_EXCEEDS_REMAINING'; END IF;
 SELECT * INTO STRICT a FROM public.treasury_accounts WHERE id=p_account AND restaurant_id=r.restaurant_id AND is_active AND currency=r.settlement_currency AND branch_id IS NULL AND branch_key IS NULL AND (legacy_wallet_key IS NULL OR legacy_wallet_key IN ('owner_cash','owner_network')) AND account_type IN ('cash','bank','digital_wallet') FOR UPDATE;
 SELECT b.branch_key INTO STRICT v_branch_key FROM public.branches b WHERE b.id=r.branch_id AND b.restaurant_id=r.restaurant_id;
 SELECT a.opening_balance+coalesce(sum(CASE WHEN t.direction='in' THEN t.amount WHEN t.direction='out' THEN -t.amount ELSE 0 END),0) INTO balance FROM public.wallet_transactions t WHERE t.account_id=a.id AND t.restaurant_id=r.restaurant_id;
 IF balance IS NULL OR balance<p_amount THEN RAISE EXCEPTION 'PAYROLL_INSUFFICIENT_FUNDS'; END IF;
 IF EXISTS(SELECT 1 FROM public.wallet_transactions t WHERE t.account_id=a.id AND t.restaurant_id=r.restaurant_id AND t.currency IS NOT NULL AND t.currency<>a.currency) THEN RAISE EXCEPTION 'PAYROLL_ACCOUNT_CURRENCY_CONFLICT'; END IF;
 actor:=auth.uid()::text; method:=CASE WHEN a.account_type='cash' THEN 'cash' ELSE 'bank_transfer' END; wallet_key:=coalesce(a.legacy_wallet_key,CASE WHEN a.account_type='cash' THEN 'owner_cash' ELSE 'owner_network' END);
 INSERT INTO public.wallet_transactions(id,restaurant_id,branch_id,branch,account_id,currency,transaction_date,transaction_type,direction,wallet,amount,payment_method,description,reference_id,auto_generated,created_by,recorded_by)
 VALUES(p_request,r.restaurant_id,r.branch_id,v_branch_key,a.id,a.currency,(now() AT TIME ZONE 'Asia/Riyadh')::date,'owner_salary_payment','out',wallet_key,p_amount,method,'Payroll '||r.month||' / '||trim(p_reference),'payroll:'||r.id::text,true,actor,actor);
 amount_paid:=r.treasury_paid_amount+p_amount;
 UPDATE public.payroll_runs SET treasury_paid_amount=amount_paid,treasury_paid_at=now(),status=CASE WHEN amount_paid=final_salary THEN 'paid' ELSE 'finalized' END WHERE id=r.id RETURNING * INTO STRICT r;
 RETURN to_jsonb(r);
END; $$;
REVOKE ALL ON FUNCTION payroll_private.record_payment(uuid,uuid,numeric,uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION payroll_private.record_payment(uuid,uuid,numeric,uuid,text,boolean) TO authenticated;
CREATE OR REPLACE FUNCTION public.erp_record_payroll_payment(p_run uuid,p_account uuid,p_amount numeric,p_request uuid,p_reference text,p_confirm boolean) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT payroll_private.record_payment(p_run,p_account,p_amount,p_request,p_reference,p_confirm); $$;
REVOKE ALL ON FUNCTION public.erp_record_payroll_payment(uuid,uuid,numeric,uuid,text,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_record_payroll_payment(uuid,uuid,numeric,uuid,text,boolean) TO authenticated;
COMMIT;
