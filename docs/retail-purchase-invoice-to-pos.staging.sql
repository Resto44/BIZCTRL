-- Staging only. Requires the reviewed direct-receipt migration.
-- All fixtures are synthetic; the transaction is rolled back.
begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
  r uuid; b uuid; other_r uuid; other_b uuid; branch_key text;
  p uuid:=gen_random_uuid(); tracked uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
  wrong_supplier uuid:=gen_random_uuid(); w uuid; inv uuid; pending_id uuid;
  device uuid; cart jsonb; sale jsonb; checkout jsonb; scan_id uuid; sale_id uuid; amount numeric;
  payload jsonb; result jsonb; n numeric; failed boolean; request_id uuid:=gen_random_uuid();
begin
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='supplier_invoices' and column_name='retail_stock_mode') then
    raise exception 'Apply reviewed stock bridge in staging before executing this suite';
  end if;
  insert into auth.users(id,email,raw_user_meta_data) values
    (owner_id,'retail-bridge-'||owner_id||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"Verification owner","company_name":"Retail bridge test","branch_name":"Test branch"}'),
    (other_id,'retail-bridge-'||other_id||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"Other owner","company_name":"Isolation fixture","branch_name":"Other branch"}');
  r:=gen_random_uuid(); b:=gen_random_uuid(); other_r:=gen_random_uuid(); other_b:=gen_random_uuid();
  insert into public.restaurants(id,org_id,name,business_type,business_mode,currency) values(r,r::text,'Staging retailer','retail','retail','SAR'),(other_r,other_r::text,'Other staging retailer','retail','retail','SAR');
  insert into public.branches(id,restaurant_id,branch_key,name,is_active) values(b,r,'TEST-'||b,'Staging branch',true),(other_b,other_r,'TEST-'||other_b,'Other staging branch',true);
  insert into public.profiles(id,restaurant_id,organization_id,branch_id,role,approval_status,email) values(owner_id,r,r,b,'owner','approved','verification@example.invalid'),(other_id,other_r,other_r,other_b,'owner','approved','other-verification@example.invalid');
  insert into public.erp_memberships(user_id,restaurant_id,branch_id,role,status) values(owner_id,r,b,'owner','approved'),(other_id,other_r,other_b,'owner','approved');
  insert into public.subscription_plans(id,display_name,monthly_price_cents,original_price_cents,max_restaurants,max_branches,max_employees,max_users,max_storage_mb,max_pdf_exports,max_ocr_scans) values('growth_40','Staging test plan',0,0,10,10,20,20,100,100,100);
  select br.branch_key into strict branch_key from public.branches br where br.id=b;
  insert into public.subscriptions(restaurant_id,subscription_status,plan,trial_end) values(r,'TRIAL','growth_40',current_date+7)
    on conflict(restaurant_id) where restaurant_id is not null do update set subscription_status='TRIAL',plan='growth_40',trial_end=current_date+7;
  insert into public.suppliers(id,restaurant_id,name) values(s,r,'Test supplier'),(wrong_supplier,r,'Wrong supplier');
  insert into public.products(id,restaurant_id,product_id,name,sku,barcode,unit,purchase_cost,selling_price,is_active,supplier_id,batch_tracked,expiry_tracked,serial_tracked) values
    (p,r,'TEST-'||p,'Test milk','TEST-'||p,'000742','pc',4,6,true,s,false,false,false),
    (tracked,r,'TEST-'||tracked,'Tracked milk','TEST-'||tracked,'000743','pc',4,6,true,s,true,false,false);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','email','verification@example.invalid')::text,true);
  set local role authenticated;
  insert into public.branch_product_assortments(restaurant_id,branch_id,product_id) values(r,b,p),(r,b,tracked);
  select id into strict w from public.retail_inventory_warehouses where branch_id=b and is_default;
  payload:=jsonb_build_object('restaurant_id',r,'branch_id',b,'branch',branch_key,'supplier_id',s,'supplier_name','Test supplier','invoice_number','TEST-'||p,'date',current_date,'currency','SAR','retail_stock_mode','direct','items',jsonb_build_array(jsonb_build_object('product_id',p,'product_name','Test milk','unit','pc','quantity',10,'unit_cost',4,'tax',15,'discount',0)),'additional_costs','[]'::jsonb);

  result:=public.erp_save_purchase_invoice_atomic(payload,null,'post');
  inv:=(result->>'id')::uuid;
  select id into strict device from public.erp_retail_pos_seed_branch_devices(b,1);
  result:=public.erp_retail_cashier_catalog(device,'000742',1);
  if jsonb_array_length(result->'rows')<>1 or (result->'rows'->0->>'available')::numeric is distinct from 10 then raise exception 'Cashier did not see posted purchase: %',result; end if;
  result:=public.erp_retail_cashier_command(device,'open_shift',jsonb_build_object('cashier_name','Test cashier','opening_cash',0),gen_random_uuid());
  cart:=result->'cart';
  scan_id:=gen_random_uuid();
  sale:=jsonb_build_object('cart_id',cart->'id','revision',cart->'revision','code','000742');
  result:=public.erp_retail_cashier_command(device,'scan',sale,scan_id);
  result:=public.erp_retail_cashier_command(device,'scan',sale,scan_id);
  cart:=result->'cart';
  if (cart->'lines'->0->>'quantity')::numeric is distinct from 1 then raise exception 'Same scan request duplicated quantity'; end if;
  for j in 1..2 loop
    result:=public.erp_retail_cashier_command(device,'scan',jsonb_build_object('cart_id',cart->'id','revision',cart->'revision','code','000742'),gen_random_uuid());
    cart:=result->'cart';
  end loop;
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 10 then raise exception 'Scan prematurely changed physical stock'; end if;
  select available into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 7 then raise exception 'Stock reservation mismatch'; end if;
  amount:=(cart->>'net_total')::numeric;
  checkout:=jsonb_build_object('cart_id',cart->'id','revision',cart->'revision','payment_confirmed',true,'payments',jsonb_build_array(jsonb_build_object('payment_method','cash','amount',amount)));
  sale_id:=gen_random_uuid();
  result:=public.erp_retail_cashier_command(device,'checkout',checkout,sale_id);
  sale:=result->'receipt';
  result:=public.erp_retail_cashier_command(device,'checkout',checkout,sale_id);
  if result->'receipt'->>'id' is distinct from sale->>'id' then raise exception 'Checkout replay produced another receipt'; end if;
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 7 then raise exception 'Sale did not debit exactly three units: %',n; end if;
  select reserved into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 0 then raise exception 'Reservation not released at checkout'; end if;
  select sum(remaining_amount) into n from public.debt_records where supplier_invoice_id=inv;
  if n is distinct from 46 then raise exception 'POS sale changed supplier payable'; end if;
  result:=public.erp_retail_cashier_command(device,'refund',jsonb_build_object('cart_id',cart->'id','reason','Staging test refund','payment_confirmed',true),gen_random_uuid());
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 10 then raise exception 'Refund failed to restore three units: %',n; end if;
  reset role;
  select count(*) into n from public.retail_pos_transactions where restaurant_id=r and transaction_type='sale';
  if n is distinct from 1 then raise exception 'POS duplicate transaction'; end if;
  perform set_config('bizctrl.test_result','PASS',true);
end $test$;
select current_setting('bizctrl.test_result',true) as result;
rollback;