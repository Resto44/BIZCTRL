-- Isolated staging only. Five batches cover 50 transfers and access checks.
begin;
do $$ begin for i in 1..10 loop
declare r uuid:=gen_random_uuid(); other_r uuid:=gen_random_uuid(); owner_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); b1 uuid:=gen_random_uuid(); b2 uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); w1 uuid; w2 uuid; doc jsonb; transfer_doc jsonb; v jsonb; n numeric; blocked boolean:=false;
begin
  insert into auth.users(id,email,raw_user_meta_data) values
    (owner_id,'inventory-owner-'||owner_id||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"Verification owner","company_name":"Inventory test","branch_name":"Verification A"}'),
    (staff_id,'inventory-staff-'||staff_id||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"Verification staff","company_name":"Isolation test","branch_name":"Other tenant"}');
insert into public.restaurants(id,org_id,name,business_type) values(r,r::text,'Synthetic QA','retail'),(other_r,other_r::text,'Other QA','retail');
insert into public.branches(id,restaurant_id,branch_key,name) values(b1,r,b1::text,'QA branch');
insert into public.erp_memberships(user_id,restaurant_id,branch_id,role,status) values(owner_id,r,b1,'owner','approved'),(staff_id,r,b1,'employee','approved');
insert into public.profiles(id,restaurant_id,organization_id,branch_id,role) values(owner_id,r,r,b1,'owner'),(staff_id,r,r,b1,'employee');
insert into public.subscriptions(restaurant_id,subscription_status,plan,trial_end) values(r,'TRIAL','growth_40',current_date+7);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated')::text,true);
  insert into public.branches(id,restaurant_id,name,branch_key) values(b2,r,'Verification B',b2::text);

  update public.erp_memberships set restaurant_id=r,branch_id=b2,role='manager',permissions='{"viewInventory":true,"updateInventory":true,"createPurchases":true,"viewProducts":true,"viewPurchases":true}' where user_id=staff_id;
  update public.profiles set restaurant_id=r,organization_id=r,branch_id=b2,role='manager' where id=staff_id;
  insert into public.products(id,restaurant_id,product_id,name,sku,unit,purchase_cost,is_active,batch_tracked,expiry_tracked) values(p,r,'TEST-'||p,'Verification milk','TEST-'||p,'pc',4,true,true,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','email','inventory-owner@example.invalid')::text,true);
  set local role authenticated;
  v:=public.erp_retail_inventory_command(r,'assign',jsonb_build_object('branch_id',b1,'product_ids',jsonb_build_array(p)));
  select id into w1 from public.retail_inventory_warehouses where branch_id=b1 and is_default;
  v:=public.erp_retail_inventory_command(r,'assign',jsonb_build_object('branch_id',b2,'product_ids',jsonb_build_array(p)));
  select id into w2 from public.retail_inventory_warehouses where branch_id=b2 and is_default;
  doc:=public.erp_retail_inventory_command(r,'create',jsonb_build_object('kind','receipt','warehouse_id',w1,'lines',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',100,'unit_cost',4,'batch_number','LOT-A','expiry_date',current_date+20))),'verify-receipt-001');
  perform public.erp_retail_inventory_command(r,'receive',jsonb_build_object('document_id',doc->>'id'));
  perform public.erp_retail_inventory_command(r,'receive',jsonb_build_object('document_id',doc->>'id'));
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w1 and product_id=p;
  if n is distinct from 100 then raise exception 'Duplicate receipt changed stock: %',n; end if;
  transfer_doc:=public.erp_retail_inventory_command(r,'create',jsonb_build_object('kind','transfer','warehouse_id',w1,'destination_warehouse_id',w2,'lines',jsonb_build_array(jsonb_build_object('product_id',p,'quantity',30,'unit_cost',4))),'verify-transfer-001');
  perform public.erp_retail_inventory_command(r,'approve',jsonb_build_object('document_id',transfer_doc->>'id'));
  select available into n from public.retail_inventory_stock where warehouse_id=w1 and product_id=p;
  if n is distinct from 70 then raise exception 'Reservation incorrect: %',n; end if;
  perform public.erp_retail_inventory_command(r,'dispatch',jsonb_build_object('document_id',transfer_doc->>'id'));
  perform public.erp_retail_inventory_command(r,'dispatch',jsonb_build_object('document_id',transfer_doc->>'id'));
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w2 and product_id=p;
  if n is distinct from 0 then raise exception 'Transit stock arrived early'; end if;
  -- A destination manager can read and receive only its incoming transfer.
  perform set_config('request.jwt.claims',jsonb_build_object('sub',staff_id,'role','authenticated')::text,true);
  v:=public.erp_retail_inventory_documents(r,b2);
  if (v->>'total')::int is distinct from 1 then raise exception 'Destination cannot read incoming transfer: %',v; end if;
  perform public.erp_retail_inventory_command(r,'receive',jsonb_build_object('document_id',transfer_doc->>'id'));
  perform public.erp_retail_inventory_command(r,'receive',jsonb_build_object('document_id',transfer_doc->>'id'));
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w2 and product_id=p;
  if n is distinct from 30 then raise exception 'Destination balance incorrect'; end if;
  if exists(select 1 from public.retail_inventory_balances where branch_id=b1) then raise exception 'Source balance leaked to destination manager'; end if;
  begin perform public.erp_retail_inventory_command(r,'assign',jsonb_build_object('branch_id',b1,'product_ids',jsonb_build_array(p))); exception when insufficient_privilege then blocked:=true; end;
  if not blocked then raise exception 'Manager wrote other branch'; end if;
  blocked:=false;
  begin perform public.erp_retail_inventory_snapshot(other_r); exception when insufficient_privilege then blocked:=true; end;
  if not blocked then raise exception 'Cross-tenant data access'; end if;
reset role;
if (select quantity from public.retail_inventory_balances where warehouse_id=w1 and product_id=p) is distinct from 70 then raise exception 'source';end if;
end;end loop;end $$;select 'PASS' transfer;rollback;
