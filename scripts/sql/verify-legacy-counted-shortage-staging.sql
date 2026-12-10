-- Run only against the isolated staging database after restoring the required schema.
-- All fixture writes occur inside a deliberately rolled-back subtransaction.
DO $test$
DECLARE r uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); result jsonb; s public.cash_shortages;
BEGIN
 BEGIN
  INSERT INTO auth.users(id,email) VALUES(u,'shortage-test-'||u::text||'@example.invalid');
  INSERT INTO public.restaurants(id,org_id,name,currency,business_type,business_mode) VALUES(r,r::text,'STAGING ONLY - shortage fixture','SAR','restaurant','restaurant');
  INSERT INTO public.branches(id,restaurant_id,branch_key,name) VALUES(b,r,'STAGING-'||b::text,'Staging branch');
  INSERT INTO public.erp_memberships(user_id,restaurant_id,role,status) VALUES(u,r,'owner','approved');
  INSERT INTO public.subscriptions(restaurant_id,subscription_status) VALUES(r,'FREE');
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  IF NOT public.erp_can_write_scope(r,b) OR NOT public.treasury_account_is_owner(r) THEN RAISE EXCEPTION 'Fixture scope failed'; END IF;
  INSERT INTO public.daily_sales(id,restaurant_id,branch_id,branch,date,shift,cashier_id,closing_state,closing_version,expected_cash,actual_cash,cash_difference) VALUES(c,r::text,b,'STAGING-'||b::text,current_date,'Morning',u,'finalized',1,345,25,-320);
  INSERT INTO public.treasury_accounts(id,restaurant_id,branch_id,branch_key,account_name,account_type,currency) VALUES(a,r,b,'STAGING-'||b::text,'Staging branch wallet','cash','SAR');
  INSERT INTO public.wallet_transactions(restaurant_id,branch_id,branch,wallet,direction,amount,account_id,transaction_type) VALUES(r,b,'STAGING-'||b::text,'branch_cash','in',100,a,'test_fixture');
  INSERT INTO public.cash_shortages(restaurant_id,branch_id,branch,closing_id,expected_amount,actual_amount,shortage_amount,type,status,owner_settlement_required) VALUES(r,b,'STAGING-'||b::text,c,345,25,320,'Shortage','Pending',320);
  result:=public.erp_apply_sales_closing_wallet_settlement(c,gen_random_uuid());
  SELECT * INTO s FROM public.cash_shortages WHERE closing_id=c;
  IF s.wallet_payment_amount<>100 OR s.owner_settlement_required<>220 OR s.shortage_amount<>320 OR s.status<>'Pending' THEN RAISE EXCEPTION 'Legacy allocation failed: %',result; END IF;
  result:=public.erp_apply_sales_closing_wallet_settlement(c,gen_random_uuid());
  IF (SELECT count(*) FROM public.wallet_transactions WHERE reference_id=c::text AND transaction_type='closing_settlement')<>1 THEN RAISE EXCEPTION 'Duplicate wallet debit'; END IF;
  RAISE EXCEPTION USING ERRCODE='P9876',MESSAGE='Fixture assertions passed; roll back fixture';
 EXCEPTION WHEN SQLSTATE 'P9876' THEN NULL;
 END;
END $test$;
SELECT 'PASS: legacy auto-debit 100, remainder 220, original shortage 320, duplicate prevented; test fixture rolled back' AS result;
