-- Synthetic customers only. Run in a complete non-production database.
begin;
do $$
declare u uuid:=gen_random_uuid(); r uuid; b uuid; bk text; payload jsonb; cust uuid:=gen_random_uuid(); debt uuid; receipt jsonb; replay jsonb; req uuid;
begin
insert into auth.users(id,email,raw_user_meta_data) values(u,'bizqa-'||u||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"QA","company_name":"Synthetic QA","branch_name":"QA"}');
r:=gen_random_uuid(); b:=gen_random_uuid();
insert into public.restaurants(id,org_id,name,business_type) values(r,r::text,'Synthetic QA','retail');
insert into public.branches(id,restaurant_id,branch_key,name) values(b,r,b::text,'QA branch');
insert into public.erp_memberships(user_id,restaurant_id,branch_id,role,status) values(u,r,b,'owner','approved');
insert into public.profiles(id,restaurant_id,organization_id,branch_id,role) values(u,r,r,b,'owner') on conflict(id) do update set restaurant_id=r,organization_id=r,branch_id=b,role='owner';
insert into public.subscriptions(restaurant_id,subscription_status,plan,trial_end) values(r,'TRIAL','growth_40',current_date+7);
select branch_key into strict bk from public.branches where id=b;
perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','email','bizqa-'||u||'@example.invalid')::text,true);
insert into public.customers(id,restaurant_id,branch_id,branch,name) values(cust,r,b,bk,'QA customer');
set local role authenticated;
for i in 1..50 loop
debt:=gen_random_uuid(); req:=gen_random_uuid();
insert into public.debt_records(id,restaurant_id,branch_id,branch,type,party_type,party_name,customer_id,date,total_amount,paid_amount,remaining_amount,status) values(debt,r,b,bk,'receivable','customer','QA customer',cust,current_date,4,0,4,'open');
payload:=jsonb_build_object('request_id',req,'debt_id',debt,'restaurant_id',r,'branch_id',b,'branch',bk,'customer_id',cust,'amount',4,'date',current_date,'payment_method','cash');
if i%2=0 then
 receipt:=public.erp_record_customer_debt_payment(payload); replay:=public.erp_record_customer_debt_payment(payload);
else
 receipt:=public.erp_record_customer_receivable_payment(payload); replay:=public.erp_record_customer_receivable_payment(payload);
end if;
begin
  if i%2=0 then perform public.erp_record_customer_debt_payment(payload || '{"amount":3}'::jsonb);
  else perform public.erp_record_customer_receivable_payment(payload || '{"amount":3}'::jsonb); end if;
  raise exception 'Changed payment accepted';
exception when raise_exception then
  if sqlerrm is distinct from 'CUSTOMER_PAYMENT_REQUEST_CONFLICT' then raise; end if;
end;
reset role;
if replay->>'idempotent' is distinct from 'true' or (replay->'customer_position'->>'outstanding_balance')::numeric is distinct from 0 or (select sum(amount) from public.debt_payments where debt_id=debt) is distinct from 4 or (select count(*) from public.debt_payments where debt_id=debt)<>1 or (select remaining_amount from public.debt_records where id=debt) is distinct from 0 then raise exception 'Customer reconciliation failed'; end if;
set local role authenticated;
end loop;
reset role;
if (select sum(amount) from public.wallet_transactions where restaurant_id=r) is distinct from 200 or (select sum(amount) from public.customer_collections where restaurant_id=r) is distinct from 200 then raise exception 'Treasury or customer collection mismatch'; end if;
if (select coalesce(sum(amount),0) from public.cash_movements where restaurant_id=r and movement_type='customer_debt_collection' and not is_reversed) is distinct from 200 then raise exception 'Cash movement reconciliation failed'; end if;
if (select coalesce(sum(customer_debt_collection),0) from public.daily_cash_settlements where restaurant_id=r) is distinct from 200 then raise exception 'Drawer settlement mismatch'; end if;
end $$; select 50 as reconciled_customers,50 as replays,200 as collections; rollback;