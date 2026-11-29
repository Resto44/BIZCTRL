-- Allow explicitly confirmed external owner capital using the existing atomic funding path.
-- No ledger records are created by this migration; existing owner/branch permissions and rollback checks remain.
CREATE OR REPLACE FUNCTION public.erp_finalize_sales_closing_with_funding(p_payload jsonb, p_closing_id uuid, p_request_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 r uuid:=(p_payload->>'restaurant_id')::uuid; b uuid:=(p_payload->>'branch_id')::uuid;
 d date:=(p_payload->>'date')::date; sh text:=p_payload->>'shift'; c uuid:=(p_payload->>'cashier_id')::uuid;
 f jsonb:=p_payload->'wallet_funding'; req closing_funding_private.requests; existing public.daily_sales;
 result jsonb; fund_result jsonb; correction uuid; request_payload jsonb;
BEGIN
 IF NOT closing_funding_private.can_fund(r,b)
 THEN RAISE EXCEPTION 'CLOSING_FUNDING_OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT public.treasury_account_is_owner(r) AND (c IS DISTINCT FROM auth.uid() OR f->>'source'='owner')
 THEN RAISE EXCEPTION 'CLOSING_FUNDING_PERMISSION_DENIED' USING ERRCODE='42501'; END IF;
 IF p_request_id IS NULL OR f IS NULL OR coalesce(f->>'source','') NOT IN ('treasury','restaurant','owner') OR (f->>'received')::boolean IS DISTINCT FROM true
 OR p_payload->>'closing_state' IS DISTINCT FROM 'finalized' THEN RAISE EXCEPTION 'CLOSING_FUNDING_INVALID_INPUT'; END IF;
 request_payload:=jsonb_build_object('closing_id',p_closing_id,'payload',p_payload);
 PERFORM pg_advisory_xact_lock(hashtextextended('atomic-closing:'||p_request_id::text,0));
 SELECT * INTO req FROM closing_funding_private.requests WHERE id=p_request_id;
 IF FOUND THEN
 IF req.actor<>auth.uid() OR req.payload IS DISTINCT FROM request_payload THEN RAISE EXCEPTION 'CLOSING_FUNDING_REQUEST_CONFLICT'; END IF;
 RETURN req.result||jsonb_build_object('idempotent',true,'finalized_transition',false);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|','closing-day',r::text,b::text,d::text),0));
 PERFORM pg_advisory_xact_lock(hashtextextended(concat_ws('|',r::text,b::text,d::text,lower(sh),c::text),0));
 -- Lock the same branch before the closing row, matching the funding lock order.
 PERFORM 1 FROM public.branches WHERE id=b AND restaurant_id=r FOR UPDATE;
 SELECT * INTO existing FROM public.daily_sales WHERE restaurant_id=r::text AND branch_id=b
 AND date=d AND lower(trim(shift))=lower(trim(sh)) AND cashier_id=c
 AND (id=p_closing_id OR (p_closing_id IS NULL AND closing_session_id=NULLIF(p_payload->>'closing_session_id','')::uuid)) FOR UPDATE;
 IF p_closing_id IS NOT NULL AND existing.id IS DISTINCT FROM p_closing_id THEN RAISE EXCEPTION 'SALES_CLOSING_BRANCH_CONTEXT_MISMATCH'; END IF;
 IF existing.closing_state='finalized' THEN
   IF p_closing_id IS NULL THEN RAISE EXCEPTION 'CLOSING_OPEN_EXISTING'; END IF;
   correction:=existing.id;
 END IF;
 IF p_closing_id IS NULL AND p_payload->>'closing_session_id' IS NOT NULL AND existing.id IS NULL THEN
   correction:=public.erp_closing_predecessor(r,b,p_payload->>'branch',d,sh,c,NULL);
 END IF;
 fund_result:=closing_funding_private.post(p_request_id,r,b,d,sh,c,(f->>'amount')::numeric,f->>'source',
 (f->>'source_account_id')::uuid,(f->>'destination_account_id')::uuid,
 CASE WHEN f->>'source'='owner' THEN 'Actual external owner cash contribution and closing confirmed together' ELSE 'Wallet funding and closing confirmed together' END,true,true,correction);
 result:=public.erp_finalize_sales_closing(p_payload-'wallet_funding',p_closing_id,p_request_id);
 -- A changed ledger/count cannot spend money and leave an unresolved closing.
 IF (result->'closing'->>'cash_difference')::numeric IS DISTINCT FROM 0 THEN
 RAISE EXCEPTION 'CLOSING_FUNDING_PREVIEW_CHANGED'; END IF;
 result:=result||jsonb_build_object('funding',fund_result);
 INSERT INTO closing_funding_private.requests(id,actor,payload,result) VALUES(p_request_id,auth.uid(),request_payload,result);
 RETURN result;
END;$function$;
REVOKE ALL ON FUNCTION public.erp_finalize_sales_closing_with_funding(jsonb,uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.erp_finalize_sales_closing_with_funding(jsonb,uuid,uuid) TO authenticated;
