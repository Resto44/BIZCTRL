-- Preserve the installed function, including its environment-specific guards.
-- Support both known legacy-only and legacy/direct definitions.
-- Fail closed when expected source anchors are absent or ambiguous.
DO $migration$
DECLARE
  definition text := pg_get_functiondef('public.erp_save_purchase_invoice_atomic(jsonb,uuid,text)'::regprocedure);
  old_fragment constant text := $before$share:=CASE WHEN k=n THEN round(extra-allocated,2) ELSE round(extra*(ln->>'line_total')::numeric/i.subtotal,2) END;$before$;
  declaration_anchor constant text := 'allocated numeric:=0; extra numeric; share numeric;';
  declaration_new constant text := 'allocated numeric:=0; extra numeric; share numeric; legacy_cost_cumulative numeric:=0;';
  prior_fragment constant text := $prior$net_allocated:=net_allocated+(ln->>'line_total')::numeric;
      share:=CASE WHEN k=n THEN round(extra-allocated,2) ELSE round(extra*net_allocated/i.subtotal,2)-allocated END;$prior$;
  new_fragment constant text := $after$legacy_cost_cumulative:=legacy_cost_cumulative+(ln->>'line_total')::numeric;
      share:=CASE WHEN k=n THEN round(extra-allocated,2) ELSE round(extra*legacy_cost_cumulative/i.subtotal,2)-allocated END;$after$;
BEGIN
  IF position(old_fragment IN definition) = 0 AND (
      (position(new_fragment IN definition) > 0 AND position(declaration_new IN definition) > 0)
      OR (position(prior_fragment IN definition) > 0 AND position('net_allocated numeric:=0' IN definition) > 0)
    ) THEN
    RETURN;
  END IF;
  IF array_length(string_to_array(definition, old_fragment), 1) <> 2
     OR array_length(string_to_array(definition, declaration_anchor), 1) <> 2
     OR position('legacy_cost_cumulative' IN definition) > 0
     OR position(prior_fragment IN definition) > 0 THEN
    RAISE EXCEPTION 'Unexpected purchase function version. Review the installed definition before applying.';
  END IF;
  EXECUTE replace(replace(definition, declaration_anchor, declaration_new), old_fragment, new_fragment);
END
$migration$;
