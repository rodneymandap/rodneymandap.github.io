-- Custom SQL migration file, put your code below! --
CREATE FUNCTION public.create_budget_account(
  account_name text,
  opening_balance bigint,
  opening_category uuid,
  opening_date date
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  owner_id uuid := auth.uid();
  new_account_id uuid;
BEGIN
  IF owner_id IS NULL OR NOT public.is_budget_owner() THEN
    RAISE EXCEPTION 'Not authorized to create a budget account';
  END IF;
  IF account_name IS NULL OR length(trim(account_name)) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Enter an account name of up to 100 characters';
  END IF;
  IF opening_balance IS NULL OR opening_balance NOT BETWEEN -9007199254740991 AND 9007199254740991 OR opening_date IS NULL THEN
    RAISE EXCEPTION 'Enter a valid opening balance and date';
  END IF;
  IF opening_balance < 0 AND NOT EXISTS (
    SELECT 1 FROM public.budget_categories WHERE user_id = owner_id AND id = opening_category
  ) THEN
    RAISE EXCEPTION 'Choose a category for the negative opening balance';
  END IF;

  INSERT INTO public.budget_accounts (user_id, name)
  VALUES (owner_id, trim(account_name)) RETURNING id INTO new_account_id;

  IF opening_balance <> 0 THEN
    INSERT INTO public.budget_transactions
      (user_id, account_id, category_id, destination_account_id, date, kind, description, amount)
    VALUES
      (owner_id, new_account_id, CASE WHEN opening_balance < 0 THEN opening_category ELSE NULL END,
       NULL, opening_date, CASE WHEN opening_balance < 0 THEN 'expense' ELSE 'income' END,
       'Opening balance', abs(opening_balance));
  END IF;

  RETURN new_account_id;
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_budget_account(text, bigint, uuid, date) FROM public;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_budget_account(text, bigint, uuid, date) TO authenticated;