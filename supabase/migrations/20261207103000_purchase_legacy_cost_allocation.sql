-- Preserve the installed function, including its environment-specific guards.
-- Fail closed when the expected legacy calculation is absent or ambiguous.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.erp_save_purchase_invoice_atomic(jsonb,uuid,text)'::regprocedure);
  old_fragment constant text := $before$share:=CASE WHEN k=n THEN round(extra-allocated,2) ELSE round(extra*(ln->>'line_total')::numeric/i.subtotal,2) END;$before$;
  new_fragment constant text := $after$net_allocated:=net_allocated+(ln->>'line_total')::numeric;
      share:=CASE WHEN k=n THEN round(extra-allocated,2) ELSE round(extra*net_allocated/i.subtotal,2)-allocated END;$after$;
BEGIN
  IF position(new_fragment IN definition) > 0 AND position(old_fragment IN definition) = 0 THEN
    RETURN;
  END IF;
  IF position('net_allocated numeric:=0' IN definition) = 0
     OR array_length(string_to_array(definition, old_fragment), 1) <> 2 THEN
    RAISE EXCEPTION 'Unexpected purchase function version. Review the installed definition before applying.';
  END IF;
  EXECUTE replace(definition, old_fragment, new_fragment);
END
$migration$;
