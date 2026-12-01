-- REVIEW CANDIDATE ONLY. Not a deployed migration.
-- Generate and validate the real migration in a staging database before release.
-- New direct-receipt mode is explicit and never backfills historical invoices.
BEGIN;
ALTER TABLE public.supplier_invoices ADD COLUMN IF NOT EXISTS retail_stock_mode text NOT NULL DEFAULT 'legacy' CHECK (retail_stock_mode IN ('legacy','direct'));
-- Atomic purchase header, inventory and supplier liability. Existing RLS applies.
-- A failed dependent write aborts the whole invoice transaction.
CREATE OR REPLACE FUNCTION public.erp_save_purchase_invoice_atomic(p_payload jsonb, p_invoice_id uuid, p_mode text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO ''
AS $$
DECLARE
  i public.supplier_invoices%ROWTYPE; v public.supplier_invoices%ROWTYPE;
  stock public.inventory%ROWTYPE; prod public.products%ROWTYPE;
  ln jsonb; ref text; k int:=0; n int; nstock int; debt_id uuid;
  qty numeric; cost numeric; allocated numeric:=0; extra numeric; share numeric;
  oldqty numeric; avgcost numeric; prev numeric; remaining numeric;
  net_line numeric; net_subtotal numeric; net_allocated numeric:=0; org_currency text;
  actor text:=coalesce(auth.jwt()->>'email',auth.uid()::text);
BEGIN
  IF auth.uid() IS NULL OR p_mode IS NULL OR p_mode NOT IN ('draft','post','approve') THEN RAISE EXCEPTION 'PURCHASE_PERMISSION_OR_MODE'; END IF;
  IF p_invoice_id IS NOT NULL THEN
    SELECT * INTO STRICT i FROM public.supplier_invoices WHERE id=p_invoice_id FOR UPDATE;
    IF p_mode='approve' THEN
      IF i.approval_status IS DISTINCT FROM 'pending' OR i.status IS DISTINCT FROM 'pending'
         OR NOT public.erp_can_write_scope_text(i.restaurant_id::text,i.branch_id::text)
      THEN RAISE EXCEPTION 'PURCHASE_APPROVAL_REQUIRES_PENDING_OWNER'; END IF;
      v:=i;
    ELSE
      IF i.status IS DISTINCT FROM 'draft' OR coalesce(i.approval_status,'') IN ('approved','auto_approved') THEN RAISE EXCEPTION 'PURCHASE_FINALIZED_IMMUTABLE'; END IF;
      v:=jsonb_populate_record(i,p_payload);
      IF v.restaurant_id IS DISTINCT FROM i.restaurant_id OR v.branch_id IS DISTINCT FROM i.branch_id THEN RAISE EXCEPTION 'PURCHASE_SCOPE_CHANGED'; END IF;
    END IF;
  ELSE
    IF p_mode='approve' THEN RAISE EXCEPTION 'PURCHASE_INVOICE_REQUIRED'; END IF;
    v:=jsonb_populate_record(NULL::public.supplier_invoices,p_payload);
  END IF;
  IF v.restaurant_id IS NULL OR v.branch_id IS NULL OR NOT public.erp_can_access_scope_text(v.restaurant_id::text,v.branch_id::text)
    OR NOT EXISTS(SELECT 1 FROM public.branches b WHERE b.id=v.branch_id AND b.restaurant_id=v.restaurant_id AND b.branch_key=v.branch AND b.is_active)
    THEN RAISE EXCEPTION 'PURCHASE_INVALID_BRANCH_SCOPE'; END IF;
  IF p_mode<>'approve' AND NOT public.erp_can_write_module_scope_text(v.restaurant_id::text,v.branch_id::text,'createPurchases')
    THEN RAISE EXCEPTION 'PURCHASE_CREATE_PERMISSION'; END IF;
  IF v.supplier_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.suppliers s WHERE s.id=v.supplier_id AND s.restaurant_id=v.restaurant_id AND (s.branch_id IS NULL OR s.branch_id=v.branch_id))
    THEN RAISE EXCEPTION 'PURCHASE_INVALID_SUPPLIER_SCOPE'; END IF;
  IF p_mode<>'draft' AND v.supplier_id IS NULL AND nullif(btrim(v.supplier_name),'') IS NULL THEN RAISE EXCEPTION 'PURCHASE_SUPPLIER_REQUIRED'; END IF;
  IF v.retail_stock_mode IS NULL THEN v.retail_stock_mode:='legacy'; END IF;
  IF v.retail_stock_mode NOT IN ('legacy','direct') THEN RAISE EXCEPTION 'PURCHASE_INVALID_STOCK_MODE'; END IF;
  IF v.retail_stock_mode='direct' AND (NOT public.erp_retail_pos_portal_allowed(v.restaurant_id) OR v.supplier_id IS NULL) THEN
    RAISE EXCEPTION 'PURCHASE_DIRECT_REQUIRES_RETAIL_AND_REGISTERED_SUPPLIER';
  END IF;
  IF v.retail_stock_mode='direct' THEN
    SELECT CASE WHEN btrim(currency) IN ('ر.س','ر.س.','﷼','SR','S.R') THEN 'SAR'
      WHEN upper(btrim(currency)) ~ '^[A-Z]{3}
  IF p_mode<>'approve' THEN
    IF p_invoice_id IS NULL THEN
      IF nullif(btrim(v.invoice_number),'') IS NULL THEN RAISE EXCEPTION 'PURCHASE_NUMBER_REQUIRED'; END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended(v.restaurant_id::text||':'||v.branch_id::text||':'||coalesce(v.supplier_id::text,'')||':'||v.invoice_number,0));
      IF EXISTS(SELECT 1 FROM public.supplier_invoices si WHERE si.restaurant_id=v.restaurant_id AND si.branch_id=v.branch_id AND si.supplier_id IS NOT DISTINCT FROM v.supplier_id AND si.invoice_number=v.invoice_number) THEN RAISE EXCEPTION 'PURCHASE_DUPLICATE_NUMBER'; END IF;
      INSERT INTO public.supplier_invoices(restaurant_id,branch_id,branch,supplier_id,supplier_name,supplier_email,invoice_number,date,due_date,currency,notes,items,additional_costs,attachment_urls,expense_id,expense_category_id,created_by,paid_amount,status,approval_status,retail_stock_mode)
      VALUES(v.restaurant_id,v.branch_id,v.branch,v.supplier_id,v.supplier_name,v.supplier_email,v.invoice_number,v.date,v.due_date,v.currency,v.notes,v.items,coalesce(v.additional_costs,'[]'),coalesce(v.attachment_urls,'[]'),v.expense_id,v.expense_category_id,actor,0,'draft','draft',v.retail_stock_mode) RETURNING * INTO i;
    ELSE
      UPDATE public.supplier_invoices SET supplier_id=v.supplier_id,supplier_name=v.supplier_name,supplier_email=v.supplier_email,invoice_number=v.invoice_number,date=v.date,due_date=v.due_date,currency=v.currency,notes=v.notes,items=v.items,additional_costs=coalesce(v.additional_costs,'[]'),attachment_urls=coalesce(v.attachment_urls,'[]'),expense_id=v.expense_id,expense_category_id=v.expense_category_id,retail_stock_mode=v.retail_stock_mode WHERE id=i.id RETURNING * INTO STRICT i;
    END IF;
    IF p_mode='draft' THEN RETURN to_jsonb(i); END IF;
    -- Only users already authorized to write supplier liabilities can auto-approve.
    IF i.total_amount>=5000 OR NOT public.erp_can_write_scope_text(i.restaurant_id::text,i.branch_id::text)
       OR NOT public.erp_can_write_module_scope_text(i.restaurant_id::text,i.branch_id::text,'updateInventory') THEN
      UPDATE public.supplier_invoices SET status='pending',approval_status='pending' WHERE id=i.id RETURNING * INTO STRICT i;
      RETURN to_jsonb(i);
    END IF;
  END IF;
  IF i.debt_record_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.debt_records d WHERE d.supplier_invoice_id=i.id) THEN RAISE EXCEPTION 'PURCHASE_ALREADY_HAS_LEDGER'; END IF;
  IF NOT public.erp_can_write_module_scope_text(i.restaurant_id::text,i.branch_id::text,'updateInventory') THEN RAISE EXCEPTION 'PURCHASE_INVENTORY_PERMISSION'; END IF;
  -- Serialize simultaneous purchases of the same product; deterministic order prevents deadlocks between invoices.
  PERFORM p.id FROM public.products p WHERE p.restaurant_id=i.restaurant_id AND p.id::text IN (SELECT x->>'product_id' FROM jsonb_array_elements(i.items) x) ORDER BY p.id FOR UPDATE;
  n:=jsonb_array_length(i.items); extra:=round(i.total_amount-i.subtotal,2);
  IF i.retail_stock_mode='direct' THEN
    -- Stock acquisition excludes separately recorded recoverable input VAT.
    -- Allocate explicitly entered landed charges on pre-VAT, post-discount line amounts.
    SELECT coalesce(sum(round(round((x->>'quantity')::numeric*(x->>'unit_cost')::numeric,2)-coalesce((x->>'discount')::numeric,0),2)),0)
      INTO net_subtotal FROM jsonb_array_elements(i.items) x;
    IF extra<>0 AND net_subtotal<=0 THEN RAISE EXCEPTION 'PURCHASE_DIRECT_LANDED_COST_ALLOCATION_INVALID'; END IF;
  END IF;
  FOR ln IN SELECT value FROM jsonb_array_elements(i.items) LOOP
    k:=k+1; qty:=(ln->>'quantity')::numeric; cost:=(ln->>'unit_cost')::numeric;
    IF i.retail_stock_mode='direct' THEN
      IF qty IS NULL OR qty<=0 OR qty::text IN ('NaN','Infinity','-Infinity') OR cost IS NULL OR cost<0 OR cost::text IN ('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'PURCHASE_DIRECT_INVALID_LINE'; END IF;
      net_line:=round(round(qty*cost,2)-coalesce((ln->>'discount')::numeric,0),2);
      share:=0;
      IF extra<>0 THEN
        net_allocated:=net_allocated+net_line;
        share:=CASE WHEN k=n THEN round(extra-allocated,2) ELSE round(extra*net_allocated/net_subtotal,2)-allocated END;
        allocated:=round(allocated+share,2);
      END IF;
      cost:=round((net_line+share)/qty,6);
    ELSIF extra<>0 AND i.subtotal<>0 THEN
      share:=CASE WHEN k=n THEN round(extra-allocated,2) ELSE round(extra*(ln->>'line_total')::numeric/i.subtotal,2) END;
      allocated:=round(allocated+share,2); cost:=round(((ln->>'line_total')::numeric+share)/qty,2);
    END IF;
    ref:=nullif(btrim(ln->>'product_id'),'');
    IF ref IS NULL THEN
      IF i.retail_stock_mode='direct' THEN RAISE EXCEPTION 'PURCHASE_DIRECT_MASTER_PRODUCT_REQUIRED'; END IF;
      CONTINUE;
    END IF;
    SELECT * INTO STRICT prod FROM public.products p WHERE p.restaurant_id=i.restaurant_id AND p.id::text=ref AND (p.branch_id IS NULL OR p.branch_id=i.branch_id) FOR UPDATE;
    IF i.retail_stock_mode='direct' THEN
      IF NOT coalesce(prod.is_active,true) OR coalesce(prod.status,'active') IN ('inactive','archived','discontinued') THEN RAISE EXCEPTION 'PURCHASE_DIRECT_INACTIVE_PRODUCT'; END IF;
      IF coalesce(prod.batch_tracked,false) OR coalesce(prod.expiry_tracked,false) OR coalesce(prod.serial_tracked,false) THEN RAISE EXCEPTION 'PURCHASE_DIRECT_TRACKED_PRODUCT_REQUIRES_GRN'; END IF;
      IF NOT EXISTS(SELECT 1 FROM public.branch_product_assortments a WHERE a.restaurant_id=i.restaurant_id AND a.branch_id=i.branch_id AND a.product_id=prod.id AND a.is_active AND a.purchasable) THEN RAISE EXCEPTION 'PURCHASE_DIRECT_ASSIGN_PRODUCT_FIRST'; END IF;
      IF prod.supplier_id IS DISTINCT FROM i.supplier_id AND NOT EXISTS(SELECT 1 FROM public.product_alternate_suppliers a WHERE a.restaurant_id=i.restaurant_id AND a.product_id=prod.id AND a.supplier_id=i.supplier_id) THEN RAISE EXCEPTION 'PURCHASE_DIRECT_SUPPLIER_PRODUCT_MISMATCH'; END IF;
      IF nullif(btrim(ln->>'unit'),'') IS DISTINCT FROM nullif(btrim(prod.unit),'') THEN RAISE EXCEPTION 'PURCHASE_DIRECT_BASE_UNIT_REQUIRED'; END IF;
      IF qty IS NULL OR qty<=0 OR qty='NaN'::numeric OR cost IS NULL OR cost<0 OR cost='NaN'::numeric THEN RAISE EXCEPTION 'PURCHASE_DIRECT_INVALID_LINE'; END IF;
      -- This existing trigger is the canonical retail warehouse ledger bridge.
      -- Do not also create a GRN for the same physical receipt.
      -- Invoice link excludes the purchase row from duplicate financial rollups.
      INSERT INTO public.purchases(restaurant_id,branch_id,branch,product_id,product_name,qty,used_price,current_price,date,created_by,supplier_invoice_id)
      VALUES(i.restaurant_id,i.branch_id,i.branch,prod.id::text,prod.name,qty,cost,cost,i.date,actor,i.id);
    END IF;
    SELECT count(*) INTO nstock FROM public.inventory s WHERE s.restaurant_id=i.restaurant_id AND s.product_id=ref AND (s.branch_id=i.branch_id OR (s.branch_id IS NULL AND s.branch=i.branch));
    IF nstock>1 THEN RAISE EXCEPTION 'PURCHASE_AMBIGUOUS_STOCK'; END IF;
    IF nstock=1 THEN
      SELECT * INTO STRICT stock FROM public.inventory s WHERE s.restaurant_id=i.restaurant_id AND s.product_id=ref AND (s.branch_id=i.branch_id OR (s.branch_id IS NULL AND s.branch=i.branch)) FOR UPDATE;
      oldqty:=greatest(coalesce(stock.quantity,0),0);
      avgcost:=round((oldqty*greatest(coalesce(stock.average_cost,stock.last_purchase_price,0),0)+qty*cost)/(oldqty+qty),2);
      UPDATE public.inventory SET quantity=oldqty+qty,average_cost=avgcost,last_purchase_price=cost,total_value=round((oldqty+qty)*avgcost,2),last_updated=now(),branch_id=i.branch_id WHERE id=stock.id RETURNING * INTO STRICT stock;
    ELSE
      INSERT INTO public.inventory(restaurant_id,branch_id,branch,product_id,product_name,quantity,opening_stock,average_cost,last_purchase_price,total_value,unit,date,created_by)
      VALUES(i.restaurant_id,i.branch_id,i.branch,ref,prod.name,qty,0,cost,cost,round(qty*cost,2),coalesce(ln->>'unit',''),i.date,actor);
    END IF;
    IF cost>0 OR i.retail_stock_mode='direct' THEN
      prev:=coalesce(prod.purchase_cost,prod.default_cost,0);
      UPDATE public.products SET default_cost=cost,purchase_cost=cost,updated_date=now() WHERE id=prod.id AND restaurant_id=i.restaurant_id RETURNING * INTO STRICT prod;
      IF prev<>cost THEN
        INSERT INTO public.product_price_history(restaurant_id,branch_id,branch,product_id,product_name,previous_price,new_price,supplier_id,supplier_name,invoice_id,created_by)
        VALUES(i.restaurant_id,i.branch_id,i.branch,ref,coalesce(prod.name,ref),prev,cost,i.supplier_id::text,i.supplier_name,i.id::text,actor);
      END IF;
    END IF;
  END LOOP;
  remaining:=round(i.total_amount-coalesce(i.paid_amount,0),2);
  IF remaining>0 THEN
    INSERT INTO public.debt_records(restaurant_id,branch_id,branch,type,party_type,party_name,invoice_number,date,due_date,total_amount,paid_amount,remaining_amount,status,supplier_invoice_id,description,created_by)
    VALUES(i.restaurant_id,i.branch_id,i.branch,'liability','supplier',coalesce(i.supplier_name,'Unknown Supplier'),i.invoice_number,i.date,i.due_date,i.total_amount,coalesce(i.paid_amount,0),remaining,CASE WHEN coalesce(i.paid_amount,0)>0 THEN 'partial' ELSE 'open' END,i.id,'Purchase Invoice '||coalesce(i.invoice_number,i.id::text),actor) RETURNING id INTO STRICT debt_id;
  END IF;
  UPDATE public.supplier_invoices SET status='approved',approval_status=CASE WHEN p_mode='approve' THEN 'approved' ELSE 'auto_approved' END,debt_record_id=debt_id WHERE id=i.id RETURNING * INTO STRICT i;
  RETURN to_jsonb(i);
END;
$$;
REVOKE ALL ON FUNCTION public.erp_save_purchase_invoice_atomic(jsonb,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_save_purchase_invoice_atomic(jsonb,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION retail_inventory_private.legacy_stock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare j jsonb; oldj jsonb; v_restaurant uuid; v_branch uuid; v_product uuid; v_warehouse uuid; v_delta numeric; v_cost numeric;
  v_event text; v_doc uuid; v_batch text:=''; v_expiry date; v_line public.retail_inventory_lines; v_id uuid; v_step text;
begin
  j:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_restaurant:=(j->>'restaurant_id')::uuid;
  if not public.erp_retail_pos_portal_allowed(v_restaurant) then return coalesce(new,old); end if;
  -- Updating a legacy reporting projection must not reverse/repost unchanged opening stock.
  if tg_table_name='inventory' and tg_op='UPDATE'
    and (to_jsonb(old)->>'restaurant_id') is not distinct from j->>'restaurant_id'
    and (to_jsonb(old)->>'branch_id') is not distinct from j->>'branch_id'
    and (to_jsonb(old)->>'branch') is not distinct from j->>'branch'
    and (to_jsonb(old)->>'product_id') is not distinct from j->>'product_id'
    and coalesce((to_jsonb(old)->>'opening_stock')::numeric,0)=coalesce((j->>'opening_stock')::numeric,0)
    and coalesce(to_jsonb(old)->>'batch_number','')=coalesce(j->>'batch_number','')
    and (to_jsonb(old)->>'expiry_date') is not distinct from j->>'expiry_date'
  then return new; end if;

  if tg_table_name='purchases' and tg_op<>'INSERT' and nullif(to_jsonb(old)->>'inventory_receipt_line_id','') is not null then
    raise exception 'Posted receipts are locked; create a return or reviewed adjustment' using errcode='55000';
  end if;
  if tg_op='UPDATE' and (to_jsonb(old)->>'restaurant_id') is distinct from j->>'restaurant_id' then raise exception 'Cannot move stock history to another business'; end if;
  v_id:=(j->>'id')::uuid;
  v_event:=tg_table_name||':'||v_id||':'||case when tg_op='INSERT' then 'insert' else gen_random_uuid()::text end;
  for v_step in select unnest(case when tg_op='UPDATE' then array['reverse','apply'] when tg_op='DELETE' then array['reverse'] else array['apply'] end) loop
    oldj:=case when v_step='reverse' then to_jsonb(old) else j end;
    v_branch:=nullif(oldj->>'branch_id','')::uuid;
    if v_branch is null then select id into v_branch from public.branches where restaurant_id=v_restaurant and branch_key=oldj->>'branch'; end if;
    v_product:=retail_inventory_private.resolve_product(v_restaurant,oldj->>'product_id');
    if v_branch is null or v_product is null then raise exception 'Select a valid branch and master product for inventory' using errcode='22023'; end if;
    v_warehouse:=retail_inventory_private.default_warehouse(v_restaurant,v_branch);
    v_doc:=null; v_batch:=''; v_expiry:=null;
    select coalesce(purchase_cost,default_cost,0) into v_cost from public.products where id=v_product;
    if tg_table_name='purchases' then
      v_delta:=coalesce((oldj->>'qty')::numeric,0); v_cost:=coalesce((oldj->>'used_price')::numeric,(oldj->>'current_price')::numeric,0);
      if nullif(oldj->>'inventory_receipt_line_id','') is not null then
        select * into v_line from public.retail_inventory_lines where id=(oldj->>'inventory_receipt_line_id')::uuid and restaurant_id=v_restaurant and branch_id=v_branch and product_id=v_product;
        if v_line.id is null or v_line.quantity<>v_delta then raise exception 'Invalid receipt line' using errcode='42501'; end if;
        select warehouse_id into v_warehouse from public.retail_inventory_documents where id=v_line.document_id and kind='receipt';
        v_doc:=v_line.document_id; v_batch:=v_line.batch_number; v_expiry:=v_line.expiry_date;
      end if;
    elsif tg_table_name='inventory' then
      v_delta:=coalesce((oldj->>'opening_stock')::numeric,0); v_batch:=coalesce(oldj->>'batch_number',''); v_expiry:=nullif(oldj->>'expiry_date','')::date;
    elsif tg_table_name='inventory_waste' then v_delta:=-abs(coalesce((oldj->>'quantity')::numeric,0));
    else v_delta:=retail_inventory_private.source_delta(oldj->>'transaction_type',coalesce((oldj->>'quantity')::numeric,0)); v_cost:=coalesce((oldj->>'unit_cost')::numeric,v_cost); end if;
    if v_step='reverse' then v_delta:=-v_delta; end if;
    if v_delta<>0 then perform retail_inventory_private.post(v_restaurant,v_warehouse,v_product,v_delta,v_cost,
      case when v_step='reverse' then 'reversal' else tg_table_name end,v_id,coalesce(oldj->>'product_name',tg_table_name),v_event||':'||v_step,v_doc,v_batch,v_expiry,true); end if;
  end loop;
  return coalesce(new,old);
end $function$;
-- A posted direct purchase is an inventory source, not an editable standalone line.
CREATE OR REPLACE FUNCTION retail_inventory_private.protect_direct_purchase()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $
BEGIN
  IF OLD.supplier_invoice_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.supplier_invoices i WHERE i.id=OLD.supplier_invoice_id
      AND i.restaurant_id=OLD.restaurant_id AND i.retail_stock_mode='direct'
  ) THEN RAISE EXCEPTION 'PURCHASE_DIRECT_LINKED_STOCK_IMMUTABLE' USING ERRCODE='55000'; END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $;
REVOKE ALL ON FUNCTION retail_inventory_private.protect_direct_purchase() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS retail_direct_purchase_immutable ON public.purchases;
CREATE TRIGGER retail_direct_purchase_immutable BEFORE UPDATE OR DELETE ON public.purchases
FOR EACH ROW EXECUTE FUNCTION retail_inventory_private.protect_direct_purchase();

CREATE OR REPLACE FUNCTION retail_inventory_private.protect_direct_invoice()
RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $
BEGIN
  IF OLD.retail_stock_mode='direct' AND coalesce(OLD.approval_status,'') IN ('approved','auto_approved') THEN
    IF TG_OP='DELETE' THEN RAISE EXCEPTION 'PURCHASE_DIRECT_FINALIZED_INVOICE_IMMUTABLE' USING ERRCODE='55000'; END IF;
    IF NEW.retail_stock_mode IS DISTINCT FROM OLD.retail_stock_mode
      OR NEW.restaurant_id IS DISTINCT FROM OLD.restaurant_id OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
      OR NEW.branch IS DISTINCT FROM OLD.branch OR NEW.supplier_id IS DISTINCT FROM OLD.supplier_id
      OR NEW.invoice_number IS DISTINCT FROM OLD.invoice_number OR NEW.currency IS DISTINCT FROM OLD.currency
      OR NEW.date IS DISTINCT FROM OLD.date OR NEW.items IS DISTINCT FROM OLD.items
      OR NEW.additional_costs IS DISTINCT FROM OLD.additional_costs
      OR NEW.debt_record_id IS DISTINCT FROM OLD.debt_record_id
      OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
      OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
      OR NEW.status NOT IN ('approved','partial','paid','unpaid')
    THEN RAISE EXCEPTION 'PURCHASE_DIRECT_FINALIZED_INVOICE_IMMUTABLE' USING ERRCODE='55000'; END IF;
  END IF;
  RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $;
REVOKE ALL ON FUNCTION retail_inventory_private.protect_direct_invoice() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS retail_direct_invoice_immutable ON public.supplier_invoices;
CREATE TRIGGER retail_direct_invoice_immutable BEFORE UPDATE OR DELETE ON public.supplier_invoices
FOR EACH ROW EXECUTE FUNCTION retail_inventory_private.protect_direct_invoice();

COMMIT;
 THEN upper(btrim(currency)) ELSE NULL END
      INTO org_currency FROM public.restaurants WHERE id=v.restaurant_id;
    IF org_currency IS NULL OR upper(btrim(v.currency)) IS DISTINCT FROM org_currency THEN
      RAISE EXCEPTION 'PURCHASE_DIRECT_CURRENCY_MUST_MATCH_EXPLICIT_BUSINESS_CURRENCY';
    END IF;
  END IF;
  IF p_mode<>'approve' THEN
    IF p_invoice_id IS NULL THEN
      IF nullif(btrim(v.invoice_number),'') IS NULL THEN RAISE EXCEPTION 'PURCHASE_NUMBER_REQUIRED'; END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended(v.restaurant_id::text||':'||v.branch_id::text||':'||coalesce(v.supplier_id::text,'')||':'||v.invoice_number,0));
      IF EXISTS(SELECT 1 FROM public.supplier_invoices si WHERE si.restaurant_id=v.restaurant_id AND si.branch_id=v.branch_id AND si.supplier_id IS NOT DISTINCT FROM v.supplier_id AND si.invoice_number=v.invoice_number) THEN RAISE EXCEPTION 'PURCHASE_DUPLICATE_NUMBER'; END IF;
      INSERT INTO public.supplier_invoices(restaurant_id,branch_id,branch,supplier_id,supplier_name,supplier_email,invoice_number,date,due_date,currency,notes,items,additional_costs,attachment_urls,expense_id,expense_category_id,created_by,paid_amount,status,approval_status,retail_stock_mode)
      VALUES(v.restaurant_id,v.branch_id,v.branch,v.supplier_id,v.supplier_name,v.supplier_email,v.invoice_number,v.date,v.due_date,v.currency,v.notes,v.items,coalesce(v.additional_costs,'[]'),coalesce(v.attachment_urls,'[]'),v.expense_id,v.expense_category_id,actor,0,'draft','draft',v.retail_stock_mode) RETURNING * INTO i;
    ELSE
      UPDATE public.supplier_invoices SET supplier_id=v.supplier_id,supplier_name=v.supplier_name,supplier_email=v.supplier_email,invoice_number=v.invoice_number,date=v.date,due_date=v.due_date,currency=v.currency,notes=v.notes,items=v.items,additional_costs=coalesce(v.additional_costs,'[]'),attachment_urls=coalesce(v.attachment_urls,'[]'),expense_id=v.expense_id,expense_category_id=v.expense_category_id,retail_stock_mode=v.retail_stock_mode WHERE id=i.id RETURNING * INTO STRICT i;
    END IF;
    IF p_mode='draft' THEN RETURN to_jsonb(i); END IF;
    -- Only users already authorized to write supplier liabilities can auto-approve.
    IF i.total_amount>=5000 OR NOT public.erp_can_write_scope_text(i.restaurant_id::text,i.branch_id::text)
       OR NOT public.erp_can_write_module_scope_text(i.restaurant_id::text,i.branch_id::text,'updateInventory') THEN
      UPDATE public.supplier_invoices SET status='pending',approval_status='pending' WHERE id=i.id RETURNING * INTO STRICT i;
      RETURN to_jsonb(i);
    END IF;
  END IF;
  IF i.debt_record_id IS NOT NULL OR EXISTS(SELECT 1 FROM public.debt_records d WHERE d.supplier_invoice_id=i.id) THEN RAISE EXCEPTION 'PURCHASE_ALREADY_HAS_LEDGER'; END IF;
  IF NOT public.erp_can_write_module_scope_text(i.restaurant_id::text,i.branch_id::text,'updateInventory') THEN RAISE EXCEPTION 'PURCHASE_INVENTORY_PERMISSION'; END IF;
  -- Serialize simultaneous purchases of the same product; deterministic order prevents deadlocks between invoices.
  PERFORM p.id FROM public.products p WHERE p.restaurant_id=i.restaurant_id AND p.id::text IN (SELECT x->>'product_id' FROM jsonb_array_elements(i.items) x) ORDER BY p.id FOR UPDATE;
  n:=jsonb_array_length(i.items); extra:=round(i.total_amount-i.subtotal,2);
  FOR ln IN SELECT value FROM jsonb_array_elements(i.items) LOOP
    k:=k+1; qty:=(ln->>'quantity')::numeric; cost:=(ln->>'unit_cost')::numeric;
    IF extra<>0 AND i.subtotal<>0 THEN
      share:=CASE WHEN k=n THEN round(extra-allocated,2) ELSE round(extra*(ln->>'line_total')::numeric/i.subtotal,2) END;
      allocated:=round(allocated+share,2); cost:=round(((ln->>'line_total')::numeric+share)/qty,2);
    END IF;
    ref:=nullif(btrim(ln->>'product_id'),'');
    IF ref IS NULL THEN
      IF i.retail_stock_mode='direct' THEN RAISE EXCEPTION 'PURCHASE_DIRECT_MASTER_PRODUCT_REQUIRED'; END IF;
      CONTINUE;
    END IF;
    SELECT * INTO STRICT prod FROM public.products p WHERE p.restaurant_id=i.restaurant_id AND p.id::text=ref AND (p.branch_id IS NULL OR p.branch_id=i.branch_id) FOR UPDATE;
    IF i.retail_stock_mode='direct' THEN
      IF NOT coalesce(prod.is_active,true) OR coalesce(prod.status,'active') IN ('inactive','archived','discontinued') THEN RAISE EXCEPTION 'PURCHASE_DIRECT_INACTIVE_PRODUCT'; END IF;
      IF coalesce(prod.batch_tracked,false) OR coalesce(prod.expiry_tracked,false) OR coalesce(prod.serial_tracked,false) THEN RAISE EXCEPTION 'PURCHASE_DIRECT_TRACKED_PRODUCT_REQUIRES_GRN'; END IF;
      IF NOT EXISTS(SELECT 1 FROM public.branch_product_assortments a WHERE a.restaurant_id=i.restaurant_id AND a.branch_id=i.branch_id AND a.product_id=prod.id AND a.is_active AND a.purchasable) THEN RAISE EXCEPTION 'PURCHASE_DIRECT_ASSIGN_PRODUCT_FIRST'; END IF;
      IF prod.supplier_id IS DISTINCT FROM i.supplier_id AND NOT EXISTS(SELECT 1 FROM public.product_alternate_suppliers a WHERE a.restaurant_id=i.restaurant_id AND a.product_id=prod.id AND a.supplier_id=i.supplier_id) THEN RAISE EXCEPTION 'PURCHASE_DIRECT_SUPPLIER_PRODUCT_MISMATCH'; END IF;
      IF nullif(btrim(ln->>'unit'),'') IS DISTINCT FROM nullif(btrim(prod.unit),'') THEN RAISE EXCEPTION 'PURCHASE_DIRECT_BASE_UNIT_REQUIRED'; END IF;
      IF qty IS NULL OR qty<=0 OR qty='NaN'::numeric OR cost IS NULL OR cost<0 OR cost='NaN'::numeric THEN RAISE EXCEPTION 'PURCHASE_DIRECT_INVALID_LINE'; END IF;
      -- This existing trigger is the canonical retail warehouse ledger bridge.
      -- Do not also create a GRN for the same physical receipt.
      -- Invoice link excludes the purchase row from duplicate financial rollups.
      INSERT INTO public.purchases(restaurant_id,branch_id,branch,product_id,product_name,qty,used_price,current_price,date,created_by,supplier_invoice_id)
      VALUES(i.restaurant_id,i.branch_id,i.branch,prod.id::text,prod.name,qty,cost,cost,i.date,actor,i.id);
    END IF;
    SELECT count(*) INTO nstock FROM public.inventory s WHERE s.restaurant_id=i.restaurant_id AND s.product_id=ref AND (s.branch_id=i.branch_id OR (s.branch_id IS NULL AND s.branch=i.branch));
    IF nstock>1 THEN RAISE EXCEPTION 'PURCHASE_AMBIGUOUS_STOCK'; END IF;
    IF nstock=1 THEN
      SELECT * INTO STRICT stock FROM public.inventory s WHERE s.restaurant_id=i.restaurant_id AND s.product_id=ref AND (s.branch_id=i.branch_id OR (s.branch_id IS NULL AND s.branch=i.branch)) FOR UPDATE;
      oldqty:=greatest(coalesce(stock.quantity,0),0);
      avgcost:=round((oldqty*greatest(coalesce(stock.average_cost,stock.last_purchase_price,0),0)+qty*cost)/(oldqty+qty),2);
      UPDATE public.inventory SET quantity=oldqty+qty,average_cost=avgcost,last_purchase_price=cost,total_value=round((oldqty+qty)*avgcost,2),last_updated=now(),branch_id=i.branch_id WHERE id=stock.id RETURNING * INTO STRICT stock;
    ELSE
      INSERT INTO public.inventory(restaurant_id,branch_id,branch,product_id,product_name,quantity,opening_stock,average_cost,last_purchase_price,total_value,unit,date,created_by)
      VALUES(i.restaurant_id,i.branch_id,i.branch,ref,prod.name,qty,0,cost,cost,round(qty*cost,2),coalesce(ln->>'unit',''),i.date,actor);
    END IF;
    IF cost>0 THEN
      prev:=coalesce(prod.purchase_cost,prod.default_cost,0);
      UPDATE public.products SET default_cost=cost,purchase_cost=cost,updated_date=now() WHERE id=prod.id AND restaurant_id=i.restaurant_id RETURNING * INTO STRICT prod;
      IF prev<>cost THEN
        INSERT INTO public.product_price_history(restaurant_id,branch_id,branch,product_id,product_name,previous_price,new_price,supplier_id,supplier_name,invoice_id,created_by)
        VALUES(i.restaurant_id,i.branch_id,i.branch,ref,coalesce(prod.name,ref),prev,cost,i.supplier_id::text,i.supplier_name,i.id::text,actor);
      END IF;
    END IF;
  END LOOP;
  remaining:=round(i.total_amount-coalesce(i.paid_amount,0),2);
  IF remaining>0 THEN
    INSERT INTO public.debt_records(restaurant_id,branch_id,branch,type,party_type,party_name,invoice_number,date,due_date,total_amount,paid_amount,remaining_amount,status,supplier_invoice_id,description,created_by)
    VALUES(i.restaurant_id,i.branch_id,i.branch,'liability','supplier',coalesce(i.supplier_name,'Unknown Supplier'),i.invoice_number,i.date,i.due_date,i.total_amount,coalesce(i.paid_amount,0),remaining,CASE WHEN coalesce(i.paid_amount,0)>0 THEN 'partial' ELSE 'open' END,i.id,'Purchase Invoice '||coalesce(i.invoice_number,i.id::text),actor) RETURNING id INTO STRICT debt_id;
  END IF;
  UPDATE public.supplier_invoices SET status='approved',approval_status=CASE WHEN p_mode='approve' THEN 'approved' ELSE 'auto_approved' END,debt_record_id=debt_id WHERE id=i.id RETURNING * INTO STRICT i;
  RETURN to_jsonb(i);
END;
$$;
REVOKE ALL ON FUNCTION public.erp_save_purchase_invoice_atomic(jsonb,uuid,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_save_purchase_invoice_atomic(jsonb,uuid,text) TO authenticated;

COMMIT;
