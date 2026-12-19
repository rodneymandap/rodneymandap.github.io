-- Custom SQL migration file, put your code below! --
CREATE OR REPLACE FUNCTION public.prevent_budget_account_currency_change_with_transactions() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF NEW.currency_code <> OLD.currency_code THEN
    IF EXISTS (SELECT 1 FROM public.budget_transactions
      WHERE user_id = OLD.user_id AND (account_id = OLD.id OR destination_account_id = OLD.id)) THEN
      RAISE EXCEPTION 'Account currency cannot be changed after transactions exist';
    END IF;
    IF EXISTS (SELECT 1 FROM public.budget_recurring_series WHERE user_id = OLD.user_id AND account_id = OLD.id) THEN
      RAISE EXCEPTION 'Account currency cannot be changed while recurring series exist';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;