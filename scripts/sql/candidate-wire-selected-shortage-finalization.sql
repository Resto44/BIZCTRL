-- Candidate only: run after installing and testing the selected shortage helper.
-- Preserve every existing finalization check and the legacy flow when no explicit selection exists.
DO $migration$
DECLARE definition text; old_call text:='PERFORM public.erp_apply_sales_closing_wallet_settlement(v_saved.id, v_request_id);'; new_call text;
 old_shortage_guard text:=$guard$  IF v_requested_state = 'finalized' AND COALESCE(v_difference, 0) <> 0 THEN$guard$; new_shortage_guard text;
BEGIN
 SELECT pg_get_functiondef('public.erp_save_sales_closing_core_legacy_customer_balance(jsonb,uuid,uuid)'::regprocedure) INTO definition;
 IF definition IS NULL OR (length(definition)-length(replace(definition,old_call,'')))/length(old_call)<>1
 OR (length(definition)-length(replace(definition,old_shortage_guard,'')))/length(old_shortage_guard)<>1 THEN
  RAISE EXCEPTION 'SHORTAGE_FINALIZATION_PATCH_CONTEXT_CHANGED';
 END IF;
 new_call:=$body$IF jsonb_typeof(p_payload->'counted_shortage_funding')='object' THEN
      IF jsonb_typeof(p_payload->'wallet_funding')='object' THEN
        RAISE EXCEPTION 'SHORTAGE_FUNDING_CONFLICT';
      END IF;
      PERFORM public.erp_apply_selected_counted_shortage(v_saved.id,v_request_id,p_payload->'counted_shortage_funding');
    ELSE
      PERFORM public.erp_apply_sales_closing_wallet_settlement(v_saved.id,v_request_id);
    END IF;$body$;
 -- A later finalized edit must not recreate a payable for a shortage already
 -- settled with an explicit source. Keep the original cash/variance evidence;
 -- corrections that change those amounts need a dedicated reversal workflow.
 new_shortage_guard:=$body$  IF v_requested_state = 'finalized' AND EXISTS (
    SELECT 1 FROM public.sales_closing_audit_log l
    WHERE l.closing_id = v_saved.id AND l.restaurant_id = v_saved.restaurant_id
      AND l.action = 'selected_counted_shortage_settled'
  ) THEN
    IF v_expected_cash IS DISTINCT FROM v_existing.expected_cash
       OR v_actual IS DISTINCT FROM v_existing.actual_cash
       OR v_difference IS DISTINCT FROM v_existing.cash_difference THEN
      RAISE EXCEPTION 'SHORTAGE_SELECTED_SETTLEMENT_REVIEW_REQUIRED';
    END IF;
  ELSIF v_requested_state = 'finalized' AND COALESCE(v_difference, 0) <> 0 THEN$body$;
 EXECUTE replace(replace(definition,old_call,new_call),old_shortage_guard,new_shortage_guard);
END $migration$;

-- Dedicated entry point: never report a successful selected settlement if the
-- canonical finalizer ignored the selection. Any failure rolls back the closing.
CREATE OR REPLACE FUNCTION public.erp_finalize_sales_closing_with_selected_shortage(p_payload jsonb,p_closing_id uuid,p_request_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $fn$
DECLARE f jsonb:=p_payload->'counted_shortage_funding'; result jsonb; c uuid; evidence jsonb;
BEGIN
 IF auth.uid() IS NULL OR p_request_id IS NULL OR jsonb_typeof(f) IS DISTINCT FROM 'object'
 OR f->'confirmed' IS DISTINCT FROM 'true'::jsonb
 OR jsonb_typeof(p_payload->'wallet_funding')='object'
 OR p_payload->>'closing_state' IS DISTINCT FROM 'finalized'
 OR NOT public.treasury_account_is_owner((p_payload->>'restaurant_id')::uuid)
 OR NOT public.erp_can_write_scope((p_payload->>'restaurant_id')::uuid,(p_payload->>'branch_id')::uuid)
 THEN RAISE EXCEPTION 'SHORTAGE_SELECTION_INVALID'; END IF;
 result:=public.erp_finalize_sales_closing(p_payload,p_closing_id,p_request_id);
 c:=(result->'closing'->>'id')::uuid;
 SELECT new_value INTO evidence FROM public.sales_closing_audit_log
 WHERE closing_id=c AND restaurant_id=p_payload->>'restaurant_id' AND actor_id=auth.uid()
 AND action='selected_counted_shortage_settled' AND request_id=p_request_id LIMIT 1;
 IF evidence IS NULL OR evidence->>'source' IS DISTINCT FROM f->>'source'
 OR evidence->>'account_id' IS DISTINCT FROM f->>'account_id'
 OR (evidence->>'amount')::numeric IS DISTINCT FROM (f->>'amount')::numeric
 THEN RAISE EXCEPTION 'SHORTAGE_ATOMIC_SETTLEMENT_NOT_CONFIRMED'; END IF;
 RETURN result||jsonb_build_object('shortage_settlement',evidence);
END $fn$;
REVOKE ALL ON FUNCTION public.erp_finalize_sales_closing_with_selected_shortage(jsonb,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_finalize_sales_closing_with_selected_shortage(jsonb,uuid,uuid) TO authenticated;
