-- Run only in the isolated ERP test project. All synthetic rows roll back.
begin;
do $$
declare u uuid:=gen_random_uuid(); r uuid; b uuid; bk text; s uuid:=gen_random_uuid(); p uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()]; payload jsonb; invoice jsonb; invoice_id uuid; expected numeric[]:=array[1250.01,1250.00,1250.01,1250.00]; stock public.inventory%rowtype; payable public.debt_records%rowtype; stock_value numeric; stock_qty numeric;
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
insert into public.products(id,restaurant_id,name,unit) select p[n],r,'Synthetic '||n,'pc' from generate_series(1,4) n;
perform set_config('request.jwt.claims',jsonb_build_object('sub',u,'role','authenticated','email','bizqa-'||u||'@example.invalid')::text,true);
set local role authenticated;
payload:=jsonb_build_object('restaurant_id',r,'branch_id',b,'branch',bk,'supplier_id',s,'supplier_name','Synthetic supplier','currency','SAR','date',current_date,'invoice_number','QA-round','additional_costs',jsonb_build_array(jsonb_build_object('amount',0.02)),'items',(select jsonb_agg(jsonb_build_object('product_id',p[n],'quantity',1,'unit_cost',1250,'line_total',1250) order by n) from generate_series(1,4)n));
invoice:=public.erp_save_purchase_invoice_atomic(payload,null,'post');
invoice_id:=(invoice->>'id')::uuid;
if invoice->>'approval_status' is distinct from 'pending' or (invoice->>'debt_record_id') is not null or exists(select 1 from public.inventory i where i.restaurant_id=r and i.branch_id=b and i.product_id=any(p::text[])) or exists(select 1 from public.debt_records d where d.supplier_invoice_id=invoice_id) then raise exception 'Pending invoice posted before approval'; end if;
invoice:=public.erp_save_purchase_invoice_atomic('{}'::jsonb,invoice_id,'approve');
if (invoice->>'subtotal')::numeric is distinct from 5000.00
   or (invoice->>'total_amount')::numeric is distinct from 5000.02
   or (invoice->>'paid_amount')::numeric is distinct from 0
   or invoice->>'approval_status' is distinct from 'approved'
then raise exception 'Invoice totals or approval do not reconcile: %', invoice; end if;
-- Distinct products prevent repeated-line weighted averages from masking a bad share.
for n in 1..4 loop
  select * into strict stock from public.inventory i
    where i.restaurant_id=r and i.branch_id=b and i.product_id=p[n]::text;
  if stock.quantity is distinct from 1
     or stock.last_purchase_price is distinct from expected[n]
     or stock.average_cost is distinct from expected[n]
     or stock.total_value is distinct from expected[n]
  then raise exception 'Line % expected quantity 1 and value %, got %', n, expected[n], to_jsonb(stock); end if;
end loop;
select sum(i.quantity),sum(i.total_value) into stock_qty,stock_value
  from public.inventory i where i.restaurant_id=r and i.branch_id=b and i.product_id=any(p::text[]);
if stock_qty is distinct from 4 or stock_value is distinct from 5000.02
then raise exception 'Inventory does not reconcile: quantity %, value %',stock_qty,stock_value; end if;
select * into strict payable from public.debt_records d where d.supplier_invoice_id=invoice_id;
if payable.restaurant_id is distinct from r or payable.branch_id is distinct from b
   or payable.id is distinct from (invoice->>'debt_record_id')::uuid
   or payable.total_amount is distinct from 5000.02 or payable.remaining_amount is distinct from 5000.02
   or payable.paid_amount is distinct from 0 or payable.type is distinct from 'liability'
then raise exception 'Supplier payable does not reconcile: %',to_jsonb(payable); end if;
begin
  perform public.erp_save_purchase_invoice_atomic(payload,null,'post');
  raise exception 'Duplicate posting unexpectedly succeeded';
exception when raise_exception then
  if sqlerrm is distinct from 'PURCHASE_DUPLICATE_NUMBER' then raise; end if;
end;
if (select count(*) from public.supplier_invoices si where si.restaurant_id=r and si.branch_id=b and si.invoice_number='QA-round') <> 1
   or (select count(*) from public.debt_records d where d.supplier_invoice_id=invoice_id) <> 1
   or (select sum(i.quantity) from public.inventory i where i.restaurant_id=r and i.branch_id=b and i.product_id=any(p::text[])) is distinct from 4
   or (select sum(i.total_value) from public.inventory i where i.restaurant_id=r and i.branch_id=b and i.product_id=any(p::text[])) is distinct from 5000.02
then raise exception 'Duplicate attempt changed invoice, stock or payable'; end if;
end $$;
select 'PASS' as allocation;
rollback;
