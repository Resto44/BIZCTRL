-- Staging only. Requires the reviewed direct-receipt migration.
-- All fixtures are synthetic; the transaction is rolled back.
begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
  r uuid; b uuid; other_r uuid; other_b uuid; branch_key text;
  p uuid:=gen_random_uuid(); tracked uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
  wrong_supplier uuid:=gen_random_uuid(); w uuid; inv uuid; pending_id uuid;
  payload jsonb; result jsonb; n numeric; failed boolean; request_id uuid:=gen_random_uuid();
begin
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='supplier_invoices' and column_name='retail_stock_mode') then
    raise exception 'Apply reviewed stock bridge in staging before executing this suite';
  end if;
  insert into auth.users(id,email,raw_user_meta_data) values
    (owner_id,'retail-bridge-'||owner_id||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"Verification owner","company_name":"Retail bridge test","branch_name":"Test branch"}'),
    (other_id,'retail-bridge-'||other_id||'@example.invalid','{"role":"owner","business_type":"retail","full_name":"Other owner","company_name":"Isolation fixture","branch_name":"Other branch"}');
  select restaurant_id,branch_id into strict r,b from public.erp_memberships where user_id=owner_id;
  select restaurant_id,branch_id into strict other_r,other_b from public.erp_memberships where user_id=other_id;
  select br.branch_key into strict branch_key from public.branches br where br.id=b;
  insert into public.subscriptions(restaurant_id,subscription_status,plan,trial_end) values(r,'TRIAL','growth_40',current_date+7)
    on conflict(restaurant_id) where restaurant_id is not null do update set subscription_status='TRIAL',plan='growth_40',trial_end=current_date+7;
  insert into public.suppliers(id,restaurant_id,name) values(s,r,'Test supplier'),(wrong_supplier,r,'Wrong supplier');
  insert into public.products(id,restaurant_id,product_id,name,sku,barcode,unit,purchase_cost,selling_price,is_active,supplier_id,batch_tracked,expiry_tracked,serial_tracked) values
    (p,r,'TEST-'||p,'Test milk','TEST-'||p,'000742','pc',4,6,true,s,false,false,false),
    (tracked,r,'TEST-'||tracked,'Tracked milk','TEST-'||tracked,'000743','pc',4,6,true,s,true,false,false);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'role','authenticated','email','verification@example.invalid')::text,true);
  set local role authenticated;
  perform public.erp_retail_inventory_command(r,'assign',jsonb_build_object('branch_id',b,'product_ids',jsonb_build_array(p,tracked)));
  select id into strict w from public.retail_inventory_warehouses where branch_id=b and is_default;
  payload:=jsonb_build_object('restaurant_id',r,'branch_id',b,'branch',branch_key,'supplier_id',s,'supplier_name','Test supplier','invoice_number','TEST-'||p,'date',current_date,'currency','SAR','retail_stock_mode','direct','items',jsonb_build_array(jsonb_build_object('product_id',p,'product_name','Test milk','unit','pc','quantity',10,'unit_cost',4,'tax',15,'discount',0)),'additional_costs','[]'::jsonb);
  result:=public.erp_save_purchase_invoice_atomic(payload,null,'draft');
  inv:=(result->>'id')::uuid;
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 0 or exists(select 1 from public.purchases where supplier_invoice_id=inv) or exists(select 1 from public.debt_records where supplier_invoice_id=inv) then raise exception 'Draft posted stock or liability'; end if;
  result:=public.erp_save_purchase_invoice_atomic(payload,inv,'post');
  if result->>'approval_status' is distinct from 'auto_approved' or (result->>'total_amount')::numeric is distinct from 46 then raise exception 'Invoice totals or approval incorrect: %',result; end if;
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 10 then raise exception 'Expected exactly ten physical units: %',n; end if;
  select count(*) into n from public.purchases where supplier_invoice_id=inv and product_id=p::text;
  if n is distinct from 1 then raise exception 'Expected exactly one invoice-linked stock source'; end if;
  select sum(l.quantity) into n from public.retail_inventory_ledger l join public.purchases pu on pu.id=l.reference_id where pu.supplier_invoice_id=inv;
  if n is distinct from 10 then raise exception 'Ledger quantity inconsistent: %',n; end if;
  select sum(remaining_amount) into n from public.debt_records where supplier_invoice_id=inv;
  if n is distinct from 46 then raise exception 'Supplier payable mismatch: %',n; end if;
  -- Duplicate invoice and re-post both fail without incrementing stock.
  failed:=false;
  begin perform public.erp_save_purchase_invoice_atomic(payload,null,'post'); exception when others then if sqlerrm not like '%PURCHASE_DUPLICATE_NUMBER%' then raise; end if; failed:=true; end;
  if not failed then raise exception 'Duplicate invoice accepted'; end if;
  failed:=false;
  begin perform public.erp_save_purchase_invoice_atomic(payload,inv,'post'); exception when others then if sqlerrm not like '%PURCHASE_FINALIZED_IMMUTABLE%' then raise; end if; failed:=true; end;
  if not failed then raise exception 'Finalized invoice posted twice'; end if;
  -- Reject a second, invalid line atomically after a valid line.
  failed:=false;
  begin perform public.erp_save_purchase_invoice_atomic(payload||jsonb_build_object('invoice_number','FAIL-'||p,'items',(payload->'items')||jsonb_build_array(jsonb_build_object('product_id',tracked,'product_name','Tracked milk','unit','pc','quantity',1,'unit_cost',4,'tax',0,'discount',0))),null,'post'); exception when others then if sqlerrm not like '%PURCHASE_DIRECT_TRACKED_PRODUCT_REQUIRES_GRN%' then raise; end if; failed:=true; end;
  if not failed then raise exception 'Tracked goods accepted by untracked receipt'; end if;
  if exists(select 1 from public.supplier_invoices where restaurant_id=r and invoice_number='FAIL-'||p) then raise exception 'Failed transaction left invoice behind'; end if;
  failed:=false;
  begin perform public.erp_save_purchase_invoice_atomic(payload||jsonb_build_object('invoice_number','WRONG-'||p,'supplier_id',wrong_supplier,'supplier_name','Wrong supplier'),null,'post'); exception when others then if sqlerrm not like '%PURCHASE_DIRECT_SUPPLIER_PRODUCT_MISMATCH%' then raise; end if; failed:=true; end;
  if not failed then raise exception 'Wrong supplier accepted'; end if;
  failed:=false;
  begin perform public.erp_save_purchase_invoice_atomic(payload||jsonb_build_object('restaurant_id',other_r,'branch_id',other_b),null,'post'); exception when others then failed:=true; end;
  if not failed then raise exception 'Cross-tenant invoice accepted'; end if;
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 10 then raise exception 'Failed transactions altered stock: %',n; end if;
  -- A large purchase is pending until approval, then posts once.
  result:=public.erp_save_purchase_invoice_atomic(payload||jsonb_build_object('invoice_number','PENDING-'||p,'items',jsonb_build_array((payload->'items'->0)||jsonb_build_object('quantity',1500))),null,'post');
  pending_id:=(result->>'id')::uuid;
  if result->>'approval_status' is distinct from 'pending' then raise exception 'Expected owner approval'; end if;
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 10 then raise exception 'Pending approval prematurely posted stock'; end if;
  result:=public.erp_save_purchase_invoice_atomic('{}',pending_id,'approve');
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 1510 then raise exception 'Approval quantity mismatch: %',n; end if;
  failed:=false;
  begin perform public.erp_save_purchase_invoice_atomic('{}',pending_id,'approve'); exception when others then if sqlerrm not like '%PURCHASE_APPROVAL_REQUIRES_PENDING_OWNER%' then raise; end if; failed:=true; end;
  if not failed then raise exception 'Repeated approval accepted'; end if;
  -- Payment must reduce debt, never increase or decrease physical stock.
  perform public.post_supplier_invoice_payment(request_id,inv,20,current_date,'cash','verification');
  perform public.post_supplier_invoice_payment(request_id,inv,20,current_date,'cash','verification');
  select sum(remaining_amount) into n from public.debt_records where supplier_invoice_id=inv;
  if n is distinct from 26 then raise exception 'Supplier payment retry mismatch: %',n; end if;
  select on_hand into n from public.retail_inventory_stock where warehouse_id=w and product_id=p;
  if n is distinct from 1510 then raise exception 'Payment changed physical stock'; end if;
  failed:=false;
  begin perform public.delete_supplier_invoice_with_rollback(inv); exception when others then if sqlerrm not like '%Finalized purchase invoices%' then raise; end if; failed:=true; end;
  if not failed then raise exception 'Finalized invoice deletion accepted'; end if;
  raise notice 'Retail invoice direct receipt transaction checks passed';
end $test$;
rollback;
