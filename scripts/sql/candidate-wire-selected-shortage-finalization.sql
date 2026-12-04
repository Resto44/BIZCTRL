-- Candidate only: run after installing and testing the selected shortage helper.
-- Preserve every existing finalization check and the legacy flow when no explicit selection exists.
DO $migration$
DECLARE definition text; old_call text:='PERFORM public.erp_apply_sales_closing_wallet_settlement(v_saved.id, v_request_id);'; new_call text;
BEGIN
 SELECT pg_get_functiondef('public.erp_save_sales_closing_core_legacy_customer_balance(jsonb,uuid,uuid)'::regprocedure) INTO definition;
 IF definition IS NULL OR (length(definition)-length(replace(definition,old_call,'')))/length(old_call)<>1 THEN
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
 EXECUTE replace(definition,old_call,new_call);
END $migration$;
