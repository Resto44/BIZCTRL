-- Isolated ERP test database only. All synthetic records and grants roll back.
begin;
grant execute on function public.erp_apply_sales_closing_wallet_settlement(uuid,uuid),public.erp_record_sales_closing_owner_payment(uuid,uuid) to authenticated;
do $$
declare u uuid:=gen_random_uuid(); r uuid; b uuid; bk text; c uuid:=gen_random_uuid(); sibling uuid:=gen_random_uuid(); result jsonb;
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
insert into public.branches(id,restaurant_id,branch_key,name) values(sibling,r,sibling::text,'QA sibling');
insert into public.daily_sales(id,restaurant_id,branch_id,branch,date,closing_version,closing_state) values(c,r::text,b,bk,current_date,1,'finalized');
insert into public.cash_shortages(restaurant_id,closing_id,branch_id,branch,date,type,shortage_amount,owner_payment_amount) values(r,c,b,bk,current_date,'Shortage',36,0);
insert into public.wallet_transactions(restaurant_id,branch_id,branch,wallet,direction,amount,transaction_date) values(r,b,bk,'branch_cash','in',20,current_date),(r,sibling,sibling::text,'branch_cash','in',80,current_date);
set local role authenticated;
result:=public.erp_apply_sales_closing_wallet_settlement(c);
if (result->>'branch_wallet_applied')::numeric is distinct from 20 or (result->>'owner_payment_required')::numeric is distinct from 16 then raise exception 'wallet split mismatch';end if;
perform public.erp_apply_sales_closing_wallet_settlement(c);
perform public.erp_record_sales_closing_owner_payment(c);
begin
 perform public.erp_record_sales_closing_owner_payment(c);
 raise exception 'duplicate owner settlement accepted';
exception when raise_exception then
 if sqlerrm is distinct from 'SALES_CLOSING_OWNER_SETTLEMENT_NOT_REQUIRED' then raise;end if;
end;
reset role;
if (select count(*) from public.wallet_transactions where restaurant_id=r and direction='out')<>1 or (select sum(amount) from public.wallet_transactions where restaurant_id=r and direction='out') is distinct from 20 then raise exception 'duplicate wallet';end if;
if public.erp_sales_closing_branch_wallet_balance(r,sibling,sibling::text) is distinct from 80 then raise exception 'other branch';end if;
if (select sum(amount) from public.cash_movements where restaurant_id=r and movement_type='owner_injection') is distinct from 16 then raise exception 'owner payment';end if;
end $$;
select 'PASS' closing;
rollback;
