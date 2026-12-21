ALTER TABLE "budget_transactions" ADD COLUMN "recurring_series_id" uuid;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "recurring_scheduled_date" date;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD COLUMN "protected_reason" text;--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_recurring_link_check" CHECK (("budget_transactions"."recurring_series_id" is null and "budget_transactions"."recurring_scheduled_date" is null) or ("budget_transactions"."recurring_series_id" is not null and "budget_transactions"."recurring_scheduled_date" is not null));--> statement-breakpoint
ALTER TABLE "budget_transactions" ADD CONSTRAINT "budget_transactions_protected_reason_check" CHECK ("budget_transactions"."protected_reason" is null or "budget_transactions"."protected_reason" in ('opening_balance', 'reconciliation'));
--> statement-breakpoint
UPDATE public.budget_transactions
SET protected_reason = CASE
  WHEN description = 'Opening balance' THEN 'opening_balance'
  WHEN description = 'Balance reconciliation' THEN 'reconciliation'
  WHEN kind = 'adjustment' THEN 'reconciliation'
END
WHERE description IN ('Opening balance', 'Balance reconciliation') OR kind = 'adjustment';
--> statement-breakpoint
WITH candidates AS (
  SELECT t.id AS transaction_id, r.id AS series_id, r.start_date AS scheduled_date
  FROM public.budget_transactions t
  JOIN public.budget_recurring_series r
    ON r.user_id = t.user_id AND r.account_id = t.account_id AND r.start_date = t.date
    AND r.kind = t.kind AND r.category_id IS NOT DISTINCT FROM t.category_id
    AND r.description = t.description AND r.payee = t.payee AND r.amount = t.amount
  WHERE t.recurring_series_id IS NULL
  UNION ALL
  SELECT t.id, r.id, o.scheduled_date
  FROM public.budget_transactions t
  JOIN public.budget_recurring_occurrences o
    ON o.user_id = t.user_id AND o.scheduled_date = t.date AND o.status = 'confirmed'
  JOIN public.budget_recurring_series r
    ON r.user_id = o.user_id AND r.id = o.series_id AND r.account_id = t.account_id
    AND r.kind = t.kind AND r.category_id IS NOT DISTINCT FROM t.category_id
    AND COALESCE(o.description, r.description) = t.description
    AND r.payee = t.payee AND COALESCE(o.amount, r.amount) = t.amount
  WHERE t.recurring_series_id IS NULL
), unique_candidates AS (
  SELECT transaction_id, (array_agg(series_id))[1] AS series_id, min(scheduled_date) AS scheduled_date
  FROM candidates
  GROUP BY transaction_id
  HAVING count(DISTINCT series_id) = 1
)
UPDATE public.budget_transactions t
SET recurring_series_id = c.series_id, recurring_scheduled_date = c.scheduled_date
FROM unique_candidates c
WHERE t.id = c.transaction_id;
--> statement-breakpoint
INSERT INTO public.budget_recurring_occurrences (user_id, series_id, scheduled_date, status)
SELECT t.user_id, t.recurring_series_id, t.recurring_scheduled_date, 'confirmed'
FROM public.budget_transactions t
JOIN public.budget_recurring_series r
  ON r.user_id = t.user_id AND r.id = t.recurring_series_id AND r.start_date = t.recurring_scheduled_date
ON CONFLICT (user_id, series_id, scheduled_date) DO UPDATE SET status = 'confirmed';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.create_recurring_transaction(
  account_id uuid, category_id uuid, kind text, description text, payee text, amount bigint,
  start_date date, end_date date, frequency text
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE series_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  INSERT INTO public.budget_recurring_series (account_id, category_id, kind, description, payee, amount, start_date, end_date, frequency)
  VALUES (account_id, category_id, kind, description, payee, amount, start_date, end_date, frequency)
  RETURNING id INTO series_id;
  INSERT INTO public.budget_recurring_occurrences (series_id, scheduled_date, status)
  VALUES (series_id, start_date, 'confirmed');
  INSERT INTO public.budget_transactions (
    account_id, category_id, kind, description, payee, amount, date, recurring_series_id, recurring_scheduled_date
  ) VALUES (account_id, category_id, kind, description, payee, amount, start_date, series_id, start_date);
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.resolve_recurring_occurrence(
  rule_id uuid, occurrence_date date, action text, edited_amount bigint DEFAULT NULL, edited_description text DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  rule public.budget_recurring_series%ROWTYPE;
  occurrence public.budget_recurring_occurrences%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT * INTO rule FROM public.budget_recurring_series WHERE user_id = auth.uid() AND id = rule_id FOR UPDATE;
  IF NOT FOUND OR rule.active <> 1 OR occurrence_date <= rule.start_date OR (rule.end_date IS NOT NULL AND occurrence_date > rule.end_date) THEN
    RAISE EXCEPTION 'This occurrence is no longer available';
  END IF;
  SELECT * INTO occurrence FROM public.budget_recurring_occurrences
    WHERE user_id = auth.uid() AND series_id = rule_id AND scheduled_date = occurrence_date;
  IF FOUND AND occurrence.status <> 'pending' THEN RAISE EXCEPTION 'This occurrence has already been resolved'; END IF;
  IF action = 'edit' THEN
    INSERT INTO public.budget_recurring_occurrences (series_id, scheduled_date, status, amount, description)
      VALUES (rule_id, occurrence_date, 'pending', edited_amount, edited_description)
      ON CONFLICT (user_id, series_id, scheduled_date) DO UPDATE SET amount = EXCLUDED.amount, description = EXCLUDED.description;
  ELSIF action IN ('confirm', 'skip') THEN
    INSERT INTO public.budget_recurring_occurrences (series_id, scheduled_date, status)
      VALUES (rule_id, occurrence_date, CASE WHEN action = 'confirm' THEN 'confirmed' ELSE 'skipped' END)
      ON CONFLICT (user_id, series_id, scheduled_date) DO UPDATE SET status = EXCLUDED.status;
    IF action = 'confirm' THEN
      INSERT INTO public.budget_transactions (
        account_id, category_id, kind, description, payee, amount, date, recurring_series_id, recurring_scheduled_date
      ) VALUES (
        rule.account_id, rule.category_id, rule.kind, COALESCE(occurrence.description, rule.description), rule.payee,
        COALESCE(occurrence.amount, rule.amount), occurrence_date, rule_id, occurrence_date
      );
    END IF;
  ELSE
    RAISE EXCEPTION 'Invalid occurrence action';
  END IF;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.create_budget_account(
  account_name text, opening_balance bigint, opening_category uuid, opening_date date, account_type text
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE owner_id uuid := auth.uid(); new_account_id uuid; liability boolean;
BEGIN
  IF owner_id IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized to create a budget account'; END IF;
  IF account_name IS NULL OR length(trim(account_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter an account name of up to 100 characters'; END IF;
  IF account_type IS NULL OR account_type NOT IN ('cash', 'checking', 'savings', 'e_wallet', 'credit_card', 'loan', 'other') THEN RAISE EXCEPTION 'Choose a valid account type'; END IF;
  IF opening_balance IS NULL OR opening_balance NOT BETWEEN -9007199254740991 AND 9007199254740991 OR opening_date IS NULL THEN RAISE EXCEPTION 'Enter a valid opening balance and date'; END IF;
  liability := account_type IN ('credit_card', 'loan');
  IF NOT liability AND opening_balance < 0 AND NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id AND id = opening_category) THEN
    RAISE EXCEPTION 'Choose a category for the negative opening balance';
  END IF;
  INSERT INTO public.budget_accounts (user_id, name, type) VALUES (owner_id, trim(account_name), account_type) RETURNING id INTO new_account_id;
  IF opening_balance <> 0 THEN
    INSERT INTO public.budget_transactions (
      user_id, account_id, category_id, date, kind, description, amount, adjustment_direction, protected_reason
    ) VALUES (
      owner_id, new_account_id, CASE WHEN NOT liability AND opening_balance < 0 THEN opening_category ELSE NULL END,
      opening_date, CASE WHEN liability THEN 'adjustment' WHEN opening_balance < 0 THEN 'expense' ELSE 'income' END,
      'Opening balance', abs(opening_balance), CASE WHEN liability THEN CASE WHEN opening_balance < 0 THEN 'decrease' ELSE 'increase' END ELSE NULL END,
      'opening_balance'
    );
  END IF;
  RETURN new_account_id;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.create_budget_account(
 account_name text, opening_balance bigint, opening_category uuid, opening_date date, account_type text,
 account_currency text, account_exchange_rate numeric
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE owner_id uuid := auth.uid(); new_account_id uuid; liability boolean;
BEGIN
 IF owner_id IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized to create a budget account'; END IF;
 IF account_name IS NULL OR length(trim(account_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter an account name of up to 100 characters'; END IF;
 IF account_type IS NULL OR account_type NOT IN ('cash', 'checking', 'savings', 'e_wallet', 'credit_card', 'loan', 'other') THEN RAISE EXCEPTION 'Choose a valid account type'; END IF;
 IF account_currency IS NULL OR account_currency !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'Choose a valid account currency'; END IF;
 IF account_exchange_rate IS NULL OR account_exchange_rate <= 0 OR account_exchange_rate > 10000000000 THEN RAISE EXCEPTION 'Enter a positive exchange rate no greater than 10000000000'; END IF;
 IF opening_balance IS NULL OR opening_balance NOT BETWEEN -9007199254740991 AND 9007199254740991 OR opening_date IS NULL THEN RAISE EXCEPTION 'Enter a valid opening balance and date'; END IF;
 liability := account_type IN ('credit_card', 'loan');
 IF NOT liability AND opening_balance < 0 AND NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id AND id = opening_category) THEN
   RAISE EXCEPTION 'Choose a category for the negative opening balance';
 END IF;
 INSERT INTO public.budget_accounts (user_id, name, type, currency_code, exchange_rate)
 VALUES (owner_id, trim(account_name), account_type, account_currency, account_exchange_rate) RETURNING id INTO new_account_id;
 IF opening_balance <> 0 THEN
   INSERT INTO public.budget_transactions (
     user_id, account_id, category_id, date, kind, description, amount, adjustment_direction, protected_reason
   ) VALUES (
     owner_id, new_account_id, CASE WHEN NOT liability AND opening_balance < 0 THEN opening_category ELSE NULL END,
     opening_date, CASE WHEN liability THEN 'adjustment' WHEN opening_balance < 0 THEN 'expense' ELSE 'income' END,
     'Opening balance', abs(opening_balance), CASE WHEN liability THEN CASE WHEN opening_balance < 0 THEN 'decrease' ELSE 'increase' END ELSE NULL END,
     'opening_balance'
   );
 END IF;
 RETURN new_account_id;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.create_budget_account(
  account_name text, opening_balance bigint, opening_category uuid, opening_date date
) RETURNS uuid
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE owner_id uuid := auth.uid(); new_account_id uuid;
BEGIN
  IF owner_id IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized to create a budget account'; END IF;
  IF account_name IS NULL OR length(trim(account_name)) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Enter an account name of up to 100 characters'; END IF;
  IF opening_balance IS NULL OR opening_balance NOT BETWEEN -9007199254740991 AND 9007199254740991 OR opening_date IS NULL THEN RAISE EXCEPTION 'Enter a valid opening balance and date'; END IF;
  IF opening_balance < 0 AND NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id AND id = opening_category) THEN
    RAISE EXCEPTION 'Choose a category for the negative opening balance';
  END IF;
  INSERT INTO public.budget_accounts (user_id, name) VALUES (owner_id, trim(account_name)) RETURNING id INTO new_account_id;
  IF opening_balance <> 0 THEN
    INSERT INTO public.budget_transactions (
      user_id, account_id, category_id, destination_account_id, date, kind, description, amount, protected_reason
    ) VALUES (
      owner_id, new_account_id, CASE WHEN opening_balance < 0 THEN opening_category ELSE NULL END,
      NULL, opening_date, CASE WHEN opening_balance < 0 THEN 'expense' ELSE 'income' END,
      'Opening balance', abs(opening_balance), 'opening_balance'
    );
  END IF;
  RETURN new_account_id;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.create_budget_account(text, bigint, uuid, date) FROM public;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.create_budget_account(text, bigint, uuid, date) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.update_budget_transaction(
  p_transaction_id uuid, p_amount bigint, p_date date, p_description text, p_payee text, p_category_id uuid
) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE txn public.budget_transactions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT * INTO txn FROM public.budget_transactions WHERE user_id = auth.uid() AND id = p_transaction_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Transaction not found'; END IF;
  IF txn.protected_reason IS NOT NULL OR txn.kind = 'adjustment' THEN
    RAISE EXCEPTION 'This balance entry is protected. Add a new transaction or reconcile the account instead.';
  END IF;
  IF p_amount IS NULL OR p_amount NOT BETWEEN 1 AND 9007199254740991
    OR p_date IS NULL
    OR p_description IS NULL OR length(trim(p_description)) > 200 THEN
    RAISE EXCEPTION 'Enter a positive amount, a valid date, and a description of up to 200 characters';
  END IF;
  IF txn.kind IN ('income', 'expense') AND (p_payee IS NULL OR length(trim(p_payee)) NOT BETWEEN 1 AND 200) THEN
    RAISE EXCEPTION 'Enter a payee or income source of up to 200 characters';
  END IF;
  IF txn.kind = 'expense' OR (txn.kind = 'transfer' AND txn.budget_effect = 'loan_repayment') THEN
    IF p_category_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.budget_categories WHERE user_id = txn.user_id AND id = p_category_id
    ) THEN RAISE EXCEPTION 'Choose a valid category'; END IF;
  ELSIF p_category_id IS NOT NULL THEN
    RAISE EXCEPTION 'This transaction does not support a category';
  END IF;
  UPDATE public.budget_transactions
  SET amount = p_amount, date = p_date, description = trim(p_description),
      payee = CASE WHEN txn.kind = 'transfer' THEN NULL ELSE trim(p_payee) END,
      category_id = CASE WHEN txn.kind = 'expense' OR (txn.kind = 'transfer' AND txn.budget_effect = 'loan_repayment') THEN p_category_id ELSE NULL END
  WHERE id = txn.id;
  IF txn.recurring_series_id IS NOT NULL THEN
    UPDATE public.budget_recurring_occurrences
    SET amount = p_amount, description = trim(p_description)
    WHERE user_id = txn.user_id AND series_id = txn.recurring_series_id
      AND scheduled_date = txn.recurring_scheduled_date AND status = 'confirmed';
    IF NOT FOUND THEN RAISE EXCEPTION 'The recurring occurrence link is missing; the transaction was not changed'; END IF;
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.update_budget_transaction(uuid, bigint, date, text, text, uuid) FROM public;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.update_budget_transaction(uuid, bigint, date, text, text, uuid) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.prevent_budget_protected_transaction_update() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  IF OLD.protected_reason IS NOT NULL THEN
    RAISE EXCEPTION 'This balance entry is protected. Add a new transaction or reconcile the account instead.';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER budget_protect_balance_entries
BEFORE UPDATE ON public.budget_transactions
FOR EACH ROW EXECUTE FUNCTION public.prevent_budget_protected_transaction_update();
--> statement-breakpoint
CREATE FUNCTION public.detach_recurring_transactions_before_series_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
BEGIN
  UPDATE public.budget_transactions
  SET recurring_series_id = NULL, recurring_scheduled_date = NULL
  WHERE user_id = OLD.user_id AND recurring_series_id = OLD.id;
  RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER budget_detach_recurring_transactions
BEFORE DELETE ON public.budget_recurring_series
FOR EACH ROW EXECUTE FUNCTION public.detach_recurring_transactions_before_series_delete();