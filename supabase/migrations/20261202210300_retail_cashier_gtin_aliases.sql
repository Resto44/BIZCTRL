-- Resolve checksum-valid UPC-A / EAN / GTIN aliases in the existing Retail POS
-- scan command. Keep SKU and branch SKU exact, and never bypass the original
-- authorization, active/sellable branch match, ambiguity or inventory checks.
begin;

create or replace function retail_checkout_private.gtin_barcode_aliases(p_code text)
returns text[] language plpgsql immutable strict security invoker set search_path = '' as $fn$
declare
  width integer := length(p_code);
  digit_sum integer := 0;
  padded text;
  result text[];
begin
  if width not in (8,12,13,14) or p_code !~ '^[0-9]+$' then
    return array[p_code];
  end if;
  for i in 1..width-1 loop
    digit_sum := digit_sum + substr(p_code,width-i,1)::integer * case when mod(i,2)=1 then 3 else 1 end;
  end loop;
  if mod(10-mod(digit_sum,10),10) <> right(p_code,1)::integer then
    return array[p_code];
  end if;
  padded := lpad(p_code,14,'0');
  select array_agg(right(padded,n) order by n desc) into result
  from unnest(array[14,13,12,8]) as sizes(n)
  where left(padded,14-n)=repeat('0',14-n);
  return result;
end;
$fn$;

revoke all on function retail_checkout_private.gtin_barcode_aliases(text) from public, anon, authenticated;

-- Patch the checked predicate in the deployed private command instead of
-- copy-pasting its payment, refund and reservation implementation.
do $patch$
declare
  old_condition constant text := $old$p.barcode_normalized=btrim(p_payload->>'code') or p.sku_normalized=upper(btrim(p_payload->>'code')) or a.branch_sku=btrim(p_payload->>'code')$old$;
  new_condition constant text := $new$p.barcode_normalized=any(retail_checkout_private.gtin_barcode_aliases(btrim(p_payload->>'code'))) or p.sku_normalized=upper(btrim(p_payload->>'code')) or a.branch_sku=btrim(p_payload->>'code')$new$;
  command_ddl text;
  matching_position integer;
begin
  select pg_catalog.pg_get_functiondef('retail_checkout_private.command(uuid,text,jsonb,uuid)'::regprocedure) into strict command_ddl;
  matching_position := strpos(command_ddl,old_condition);
  if matching_position = 0 or strpos(substr(command_ddl,matching_position+length(old_condition)),old_condition) > 0
    or strpos(command_ddl,'where p.restaurant_id=d.restaurant_id and a.restaurant_id=d.restaurant_id and a.branch_id=d.branch_id and a.is_active and a.sellable') = 0
    or strpos(command_ddl,$guard$if v_count<>1 then raise exception 'Barcode not found or ambiguous in this branch. Search and select the product.' using errcode='22023'; end if;$guard$) = 0 then
    raise exception 'Retail cashier scan predicate does not match the audited definition; stop before publishing';
  end if;
  if not pg_catalog.has_function_privilege(
    (select proowner from pg_catalog.pg_proc where oid='retail_checkout_private.command(uuid,text,jsonb,uuid)'::regprocedure),
    'retail_checkout_private.gtin_barcode_aliases(text)'::regprocedure,
    'EXECUTE'
  ) then
    raise exception 'Retail cashier command owner cannot execute the private GTIN helper; stop before publishing';
  end if;
  execute replace(command_ddl,old_condition,new_condition);
end;
$patch$;

commit;
