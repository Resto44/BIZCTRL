-- Isolated BizCTRL-ERP-Test only. Requires the candidate helper in this session.
-- This tests the helper only, not the canonical finalization RPC. No fixture writes are retained.
DO $fixture$
DECLARE r uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); a2 uuid:=gen_random_uuid(); rid uuid:=gen_random_uuid(); result jsonb; s public.cash_shortages; scenario text; expected_error text; owner_open numeric; selected jsonb; actual_err text;
BEGIN
 BEGIN
 FOREACH scenario IN ARRAY ARRAY['branch_wallet','owner_wallet','cash_zero','cash_positive_insufficient','cash_negative','cash_mixed','cash_missing','retail','yesterday'] LOOP
  r:=gen_random_uuid(); b:=gen_random_uuid(); c:=gen_random_uuid(); u:=gen_random_uuid(); a:=gen_random_uuid(); a2:=gen_random_uuid(); rid:=gen_random_uuid(); expected_error:=null; actual_err:=null;
  owner_open:= case scenario when 'cash_positive_insufficient' then 100 when 'cash_negative' then -1 when 'owner_wallet' then 500 else 0 end;
  INSERT INTO auth.users(id,email) VALUES(u,'shortage-candidate-'||u::text||'@example.invalid');
  INSERT INTO public.restaurants(id,org_id,name,currency,business_type,business_mode) VALUES(r,r::text,'STAGING ONLY - selected shortage fixture','SAR',case when scenario='retail' then 'retail' else 'restaurant' end,(case when scenario='retail' then 'retail' else 'restaurant' end)::public.business_mode_type);
  INSERT INTO public.branches(id,restaurant_id,branch_key,name) VALUES(b,r,'STAGING-'||b::text,'Staging branch');
  INSERT INTO public.erp_memberships(user_id,restaurant_id,role,status) VALUES(u,r,'owner','approved');
  INSERT INTO public.subscriptions(restaurant_id,subscription_status) VALUES(r,'FREE');
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  IF NOT public.erp_can_write_scope(r,b) OR NOT public.treasury_account_is_owner(r) THEN RAISE EXCEPTION 'Fixture scope failed'; END IF;
  INSERT INTO public.daily_sales(id,restaurant_id,branch_id,branch,date,shift,cashier_id,closing_state,closing_version,expected_cash,actual_cash,cash_difference) VALUES(c,r::text,b,'STAGING-'||b::text,(now() at time zone 'Asia/Riyadh')::date - case when scenario='yesterday' then 1 else 0 end,'Morning',u,'finalized',1,345,25,-320);
  INSERT INTO public.cash_shortages(restaurant_id,branch_id,branch,closing_id,expected_amount,actual_amount,shortage_amount,type,status,owner_settlement_required) VALUES(r,b,'STAGING-'||b::text,c,345,25,320,'Shortage','Pending',320);
  IF scenario IN ('branch_wallet','retail','yesterday') THEN 
   INSERT INTO public.treasury_accounts(id,restaurant_id,branch_id,branch_key,account_name,account_type,currency,opening_balance) VALUES(a,r,b,'STAGING-'||b::text,'Staging branch wallet','cash','SAR',500);
   selected:=jsonb_build_object('source','restaurant','account_id',a,'currency','SAR','amount',320,'confirmed',true);
  ELSE
   IF scenario <> 'cash_missing' THEN
    INSERT INTO public.treasury_accounts(id,restaurant_id,account_name,account_type,currency,opening_balance) VALUES(a,r,'Staging owner wallet','cash','SAR',0);
    IF owner_open <> 0 THEN
      INSERT INTO public.wallet_transactions(restaurant_id,wallet,direction,amount,account_id,transaction_type) VALUES(r,'owner_cash',case when owner_open>0 then 'in' else 'out' end,abs(owner_open),a,'test_fixture');
    END IF;
   END IF;
   IF scenario='cash_mixed' THEN 
    INSERT INTO public.treasury_accounts(id,restaurant_id,account_name,account_type,currency,opening_balance) VALUES(a2,r,'Staging second owner wallet','cash','SAR',0);
    INSERT INTO public.wallet_transactions(restaurant_id,wallet,direction,amount,account_id,transaction_type) VALUES(r,'owner_cash','out',1,a2,'test_fixture');
   END IF;
   selected:=jsonb_build_object('source',case when scenario='owner_wallet' then 'treasury' else 'owner' end,'account_id',case when scenario='owner_wallet' then a else null end,'currency','SAR','amount',320,'confirmed',true);
  END IF;
  expected_error:=case when scenario in ('cash_positive_insufficient','cash_negative','cash_mixed','cash_missing') then 'SHORTAGE_OWNER_WALLET_CHECK_REQUIRED' when scenario='retail' then 'SHORTAGE_RESTAURANT_SCOPE_REQUIRED' when scenario='yesterday' then 'SHORTAGE_DATE_REVIEW_REQUIRED' else null end;
  BEGIN
   result:=public.erp_apply_selected_counted_shortage(c,rid,selected);
  EXCEPTION WHEN OTHERS THEN actual_err:=SQLERRM;
  END;
  IF actual_err IS DISTINCT FROM expected_error THEN RAISE EXCEPTION 'Case %, expected %, got %',scenario,expected_error,actual_err; END IF;
  SELECT * INTO s FROM public.cash_shortages WHERE closing_id=c;
  IF s.shortage_amount<>320 OR s.actual_amount<>25 OR s.expected_amount<>345 OR (SELECT cash_difference FROM public.daily_sales WHERE id=c)<>-320 THEN RAISE EXCEPTION 'Original values changed: %',scenario; END IF;
  IF expected_error IS NULL THEN
   IF result->>'status' IS DISTINCT FROM 'Resolved' OR s.status IS DISTINCT FROM 'Resolved' THEN RAISE EXCEPTION 'Missing settlement for %: %',scenario,result; END IF;
   IF scenario='cash_zero' AND (s.owner_payment_amount<>320 OR s.owner_payment_movement_id IS NULL OR s.wallet_payment_amount<>0) THEN RAISE EXCEPTION 'Owner receipt invariant'; END IF;
   IF scenario IN ('branch_wallet','owner_wallet') AND (s.wallet_payment_amount<>320 OR s.wallet_payment_transaction_id IS NULL OR s.owner_payment_amount<>0) THEN RAISE EXCEPTION 'Wallet debit invariant'; END IF;
   actual_err:=null;
   BEGIN PERFORM public.erp_apply_selected_counted_shortage(c,rid,selected); EXCEPTION WHEN OTHERS THEN actual_err:=SQLERRM; END;
   IF actual_err IS DISTINCT FROM 'SHORTAGE_ALREADY_SETTLED_OR_PARTIAL' THEN RAISE EXCEPTION 'Duplicate not blocked for %: %',scenario,actual_err; END IF;
  ELSE
   IF s.status IS DISTINCT FROM 'Pending' OR s.wallet_payment_amount<>0 OR s.owner_payment_amount<>0 THEN RAISE EXCEPTION 'Rejected case wrote settlement: %',scenario; END IF;
  END IF;
 END LOOP;

 RAISE EXCEPTION USING ERRCODE='P9876',MESSAGE='Assertions passed; roll back all fixtures';
 EXCEPTION WHEN SQLSTATE 'P9876' THEN NULL;
 END;
END $fixture$;
SELECT 'PASS: selected-shortage helper, nine cases; fixture writes rolled back' as outcome;
