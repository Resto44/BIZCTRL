-- Same function identity, grants and security settings. No historical row updates.
DO $patch$
DECLARE
  fn regprocedure := 'public.erp_save_sales_closing_core_legacy_customer_balance(jsonb,uuid,uuid)'::regprocedure;
  body text;
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=fn) <> 'c4429cfed0e655322c60f68efa75dec6' THEN
    RAISE EXCEPTION 'Unexpected closing routine version';
  END IF;
  body := pg_get_functiondef(fn);
  body := replace(body, $old$  v_payments jsonb :=$old$, $new$  v_pos_entries jsonb := coalesce(p_payload -> 'pos_entries_json','[]'::jsonb);
  v_payments jsonb :=$new$);
  body := replace(body, $old$  IF v_requested_state = 'draft' AND v_has_existing$old$, $new$  -- Successful request replays above are still idempotent.
  IF v_has_existing AND v_existing.closing_state IN ('finalized','locked','corrected')
      AND v_requested_state <> 'draft' THEN
    RAISE EXCEPTION 'CLOSING_POSTED_READ_ONLY';
  END IF;
  IF jsonb_typeof(v_pos_entries) = 'string' THEN
    v_pos_entries := (v_pos_entries #>> '{}')::jsonb;
  END IF;
  IF jsonb_typeof(v_pos_entries) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'CLOSING_NETWORK_ENTRIES_INVALID';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_pos_entries) e
             WHERE jsonb_typeof(e) <> 'object' OR
               (nullif(e->>'network_account_id','') IS NOT NULL AND nullif(e->>'device_id','') IS NOT NULL
                AND e->>'network_account_id' <> e->>'device_id')) OR
     (SELECT coalesce(sum(coalesce(nullif(e->>'amount',''),'0')::numeric),0)
        FROM jsonb_array_elements(v_pos_entries) e) > v_network THEN
    RAISE EXCEPTION 'CLOSING_NETWORK_ENTRIES_INVALID';
  END IF;
  -- The existing validate_closing_network_accounts trigger enforces scope and amounts.
  IF v_requested_state = 'draft' AND v_has_existing$new$);
  body := replace(body, $old$        restaurant_network = v_network,$old$, $new$        pos_entries_json = CASE WHEN p_payload ? 'pos_entries_json' THEN v_pos_entries ELSE v_existing.pos_entries_json END,
        restaurant_network = v_network,$new$);
  body := replace(body, $old$      sales_notes, restaurant_cash, cash, restaurant_network, network,$old$, $new$      sales_notes, restaurant_cash, cash, pos_entries_json, restaurant_network, network,$new$);
  body := replace(body, $old$      v_network, v_network, v_credit, v_credit_entries_sanitized,$old$, $new$      v_pos_entries, v_network, v_network, v_credit, v_credit_entries_sanitized,$new$);
  EXECUTE body;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=fn) <> 'fd2bf36b2cd2aef175b281ecdbe92dec' THEN
    RAISE EXCEPTION 'Closing patch validation failed';
  END IF;
END $patch$;
