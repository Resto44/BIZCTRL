BEGIN;
CREATE TEMP TABLE qa_debt (total_amount numeric, paid_amount numeric, remaining_amount numeric);
INSERT INTO qa_debt VALUES (10, 12, -2);
CREATE TRIGGER qa_guard BEFORE INSERT OR UPDATE ON qa_debt
FOR EACH ROW EXECUTE FUNCTION public.bizctrl_check_debt_amounts();
DO $$
BEGIN
  UPDATE qa_debt SET paid_amount = paid_amount;
  INSERT INTO qa_debt VALUES (4.02, 0, 4.02), (4.02, 4, 0.02), (4.02, 4.02, 0);
  BEGIN
    INSERT INTO qa_debt VALUES (10, 12, 0);
    RAISE EXCEPTION 'Overpayment accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE qa_debt SET remaining_amount = 1 WHERE paid_amount = 4;
    RAISE EXCEPTION 'Invalid balance accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF (SELECT count(*) FROM qa_debt) <> 4 THEN RAISE EXCEPTION 'Unexpected record count'; END IF;
END;
$$;
SELECT 'PASS' AS debt_guard;
ROLLBACK;
