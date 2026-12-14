-- Preserve historical amounts until a documented correction is posted.
CREATE OR REPLACE FUNCTION public.bizctrl_check_debt_amounts()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND
     (NEW.total_amount, NEW.paid_amount, NEW.remaining_amount) IS NOT DISTINCT FROM
     (OLD.total_amount, OLD.paid_amount, OLD.remaining_amount) THEN
    RETURN NEW;
  END IF;

  IF NEW.total_amount IS NULL OR NEW.paid_amount IS NULL OR NEW.remaining_amount IS NULL
     OR NEW.total_amount::text IN ('NaN', 'Infinity', '-Infinity')
     OR NEW.paid_amount::text IN ('NaN', 'Infinity', '-Infinity')
     OR NEW.remaining_amount::text IN ('NaN', 'Infinity', '-Infinity')
     OR NEW.total_amount < 0 OR NEW.paid_amount < 0 OR NEW.remaining_amount < 0
     OR NEW.paid_amount > NEW.total_amount
     OR round(NEW.total_amount - NEW.paid_amount - NEW.remaining_amount, 2) <> 0 THEN
    RAISE EXCEPTION 'DEBT_AMOUNT_MISMATCH' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER bizctrl_debt_amount_guard
BEFORE INSERT OR UPDATE OF total_amount, paid_amount, remaining_amount ON public.debt_records
FOR EACH ROW EXECUTE FUNCTION public.bizctrl_check_debt_amounts();
