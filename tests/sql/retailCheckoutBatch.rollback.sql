-- Isolated staging only. Run ten batches for 1,000 sales, 100 refunds and 50 closed shifts.
begin;
do $$
declare u uuid:=gen_random_uuid(); r uuid; b uuid; bk text; payload jsonb; receipt jsonb; replay jsonb; req uuid; device uuid; p uuid:=gen_random_uuid();w uuid;doc jsonb; v jsonb; c jsonb; txn uuid; n numeric;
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
  insert into public.products(id,restaurant_id,product_id,name,name_ar,sku,barcode,unit,purchase_cost,selling_price,tax_rate,is_active,custom_attributes)    values(p,r,'TEST-'||p,'Verification milk','حليب الاختبار','TEST-'||p,'0036000291452','pc',4,11.5,15,true,'{"__erp_master":{"price_includes_tax":true}}');
set local role authenticated;
  perform public.erp_retail_inventory_command(r,'assign',jsonb_build_object('branch_id',b,'product_ids',jsonb_build_array(p)));
  select id into w from public.retail_inventory_warehouses where branch_id=b and is_default;
  doc:=public.erp_retail_inventory_command(r,'create',jsonb_build_object('kind','receipt','warehouse_id',w,'lines',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',100,'unit_cost',4))),'cashier-fixture-'||p);
  perform public.erp_retail_inventory_command(r,'receive',jsonb_build_object('document_id',doc->>'id'));
  perform public.erp_retail_pos_seed_branch_devices(b,2);
  reset role; select id into device from public.retail_pos_devices where branch_id=b order by code limit 1;
set local role authenticated; for j in 1..5 loop
  v:=public.erp_retail_cashier_command(device,'open_shift','{"cashier_name":"Test cashier","opening_cash":100}',gen_random_uuid()); 
for i in 1..20 loop
if i>1 then v:=public.erp_retail_cashier_command(device,'new_sale','{}',gen_random_uuid());end if; c:=v->'cart';
  v:=public.erp_retail_cashier_command(device,'scan',jsonb_build_object('cart_id',c->'id','revision',c->'revision','code','036000291452'),gen_random_uuid());
c:=v->'cart'; req:=gen_random_uuid();
payload:=jsonb_build_object('cart_id',c->'id','revision',c->'revision','payment_confirmed',true,'payments','[{"payment_method":"cash","amount":11.50}]'::jsonb);
v:=public.erp_retail_cashier_command(device,'checkout',payload,req);
receipt:=v->'receipt'; txn:=(receipt->>'id')::uuid;
if txn is null or (public.erp_retail_cashier_command(device,'checkout',payload,req)->'receipt'->>'id')::uuid is distinct from txn then raise exception 'duplicate';end if;
if i<=2 then
  v:=public.erp_retail_cashier_command(device,'refund',jsonb_build_object('cart_id',receipt->'cart_id','reason','Fixture returned unopened','payment_confirmed',true),gen_random_uuid());
end if;
end loop;
perform public.erp_retail_cashier_command(device,'close_shift','{"counted_cash":307}',gen_random_uuid());
end loop;
reset role;
if (select quantity from public.retail_inventory_balances where warehouse_id=w and product_id=p) is distinct from 10 then raise exception 'stock';end if;
if (select count(*) from public.retail_pos_shifts where device_id=device and status='closed' and expected_cash=307 and cash_difference=0)<>5 then raise exception 'close';end if;
if (select count(*) from public.retail_pos_transactions where device_id=device and transaction_type='sale') <> 100 or
   (select count(*) from public.retail_pos_transactions where device_id=device and transaction_type='refund') <> 10 then
  raise exception 'Unexpected sale or refund count';
end if;
end $$;
select 'PASS' as retail_batch;
rollback;
