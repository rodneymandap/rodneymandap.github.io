CREATE FUNCTION public.validate_budget_loan_schedule() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE installment jsonb; due_text text; previous_date date; current_date_value date; amount numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.account_id AND type = 'loan') THEN
    RAISE EXCEPTION 'Choose a loan account for the repayment schedule';
  END IF;
  IF jsonb_typeof(NEW.installments) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.installments) <> NEW.term_months THEN
    RAISE EXCEPTION 'Installments must match the loan term';
  END IF;
  FOR installment IN SELECT value FROM jsonb_array_elements(NEW.installments) LOOP
    IF jsonb_typeof(installment) IS DISTINCT FROM 'object' OR jsonb_typeof(installment->'due_date') IS DISTINCT FROM 'string'
      OR jsonb_typeof(installment->'payment') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Each installment needs a date and amount';
    END IF;
    due_text := installment->>'due_date';
    IF due_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR left(due_text, 4) = '0000' THEN
      RAISE EXCEPTION 'Enter a valid installment date';
    END IF;
    current_date_value := due_text::date;
    IF to_char(current_date_value, 'YYYY-MM-DD') <> due_text OR (previous_date IS NOT NULL AND current_date_value <= previous_date) THEN
      RAISE EXCEPTION 'Installment dates must be valid and in ascending order';
    END IF;
    amount := (installment->>'payment')::numeric;
    IF amount < 0 OR amount > 9007199254740991 OR trunc(amount) <> amount THEN
      RAISE EXCEPTION 'Enter a valid installment amount';
    END IF;
    previous_date := current_date_value;
  END LOOP;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER budget_validate_loan_schedule BEFORE INSERT OR UPDATE ON public.budget_loan_schedules
FOR EACH ROW EXECUTE FUNCTION public.validate_budget_loan_schedule();