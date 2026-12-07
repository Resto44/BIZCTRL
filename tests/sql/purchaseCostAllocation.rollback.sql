-- Run only in the isolated ERP test project. All synthetic rows roll back.
begin;
do $$
declare u uuid:=gen_random_uuid(); r uuid; b uuid; bk text; s uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); z uuid:=gen_random_uuid(); payload jsonb; invoice jsonb; d numeric;
begin
insert into auth.users(id,email,raw_user_meta_data) values(u,'bizqa-'||u||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"QA","company_name":"Synthetic QA","branch_name":"QA"}');
r:=gen_random_uuid(); b:=gen_random_uuid();
insert into public.restaurants(id,org_id,name,business_type) values(r,r::text,'Synthetic QA','retail');
insert into public.branches(id,restaurant_id,branch_key,name) values(b,r,b::text,'QA branch');
insert into public.erp_memberships(user_id,restaurant_id,branch_id,role,status) values(u,r,b,'owner','approved');
insert into public.profiles(id,restaurant_id,organization_id,branch_id,role) values(u,r,r,b,'owner') on conflict(id) do update set restaurant_id=r,organization_id=r,branch_id=b,role='owner';
insert into public.subscriptions(restaurant_id,subscription_status,plan,trial_end) values(r,'TRIAL','growth_40',current_date+7);
select branch_key into strict bk from public.branches where id=b;
insert into public.suppliers(id,restaurant_id,branch_id,name) values(s,r,b,'Synthetic supplier');
insert into public.products(id,restaurant_id,name,unit) values(p,r,'Synthetic A','pc'),(z,r,'Synthetic B','pc');
perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','email','bizqa-'||u||'@example.invalid')::text,true);
set local role authenticated;
payload:=jsonb_build_object('restaurant_id',r,'branch_id',b,'branch',bk,'supplier_id',s,'supplier_name','Synthetic supplier','currency','SAR','date',current_date,'invoice_number','QA-round','additional_costs',jsonb_build_array(jsonb_build_object('amount',0.02)),'items',(select jsonb_agg(jsonb_build_object('product_id',case when n=4 then z else p end,'quantity',1,'unit_cost',1,'line_total',1) order by n) from generate_series(1,4)n));
invoice:=public.erp_save_purchase_invoice_atomic(payload,null,'post');
select last_purchase_price into strict d from public.inventory where restaurant_id=r and product_id=z::text;
if d is distinct from 1.00 then raise exception 'Expected last line cost 1.00; actual %', d; end if;
end $$;
select 'PASS' as allocation;
rollback;
