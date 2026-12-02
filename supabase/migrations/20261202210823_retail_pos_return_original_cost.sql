-- Preserve the weighted-average inventory cost recorded by the original sale
-- when a Retail POS refund or void reverses that sale. Existing ledger rows,
-- checkout permissions, idempotency and refund quarantine stay unchanged.
create or replace function retail_inventory_private.pos_stock()
returns trigger language plpgsql security definer set search_path='' as $$
declare t public.retail_pos_transactions; p uuid; w uuid; q numeric; original_cost numeric;
begin
  select * into t from public.retail_pos_transactions where id=new.transaction_id;
  if t.status not in ('posted','approved') or not public.erp_retail_pos_portal_allowed(t.restaurant_id) then return new; end if;
  p:=coalesce(new.product_id,retail_inventory_private.resolve_product(t.restaurant_id,new.sku));
  -- Unmapped receipt lines remain visible as exceptions; never invent a product match.
  if p is null then return new; end if;
  if not exists(select 1 from public.products where id=p and restaurant_id=t.restaurant_id) then raise exception 'POS product belongs to another business' using errcode='42501'; end if;
  w:=retail_inventory_private.default_warehouse(t.restaurant_id,t.branch_id);
  q:=case when t.transaction_type='sale' then -new.quantity else new.quantity end;

  if t.transaction_type in ('refund','void') and t.original_transaction_id is not null then
    select round(sum(-l.quantity*l.unit_cost)/nullif(sum(-l.quantity),0),6)
      into original_cost
    from public.retail_pos_transactions original
    join public.retail_pos_transaction_items i
      on i.transaction_id=original.id
     and i.restaurant_id=original.restaurant_id and i.branch_id=original.branch_id
    join public.retail_inventory_ledger l
      on l.event_key='pos-item:'||i.id and l.reference_id=i.id
     and l.restaurant_id=original.restaurant_id and l.branch_id=original.branch_id
     and l.kind='pos_sale' and l.product_id=p and l.quantity<0
    where original.id=t.original_transaction_id
      and original.restaurant_id=t.restaurant_id and original.branch_id=t.branch_id
      and original.transaction_type='sale' and original.status in ('posted','approved');
    -- Legacy original lines without a matching inventory movement have no
    -- historical cost to restore; retain the existing current-average fallback.
  end if;

  perform retail_inventory_private.post(t.restaurant_id,w,p,q,original_cost,'pos_'||t.transaction_type,new.id,
    coalesce(t.receipt_number,'POS')||' · '||new.product_name,'pos-item:'||new.id,null,'',null,true,t.transaction_type='refund');
  return new;
end $$;
