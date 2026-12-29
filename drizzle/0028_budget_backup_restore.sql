CREATE OR REPLACE FUNCTION public.snapshot_budget_transaction_conversion() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  source_currency text;
  source_rate numeric;
  source_rate_date timestamp with time zone;
  target_currency text;
  target_rate numeric;
  default_currency text;
  base_value numeric;
  destination_value numeric;
BEGIN
  IF current_user = 'postgres' AND current_setting('budget.backup_restore', true) = 'on' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.amount IS NOT DISTINCT FROM OLD.amount
    AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id
    AND NEW.destination_account_id IS NOT DISTINCT FROM OLD.destination_account_id
    AND NEW.kind IS NOT DISTINCT FROM OLD.kind THEN
    RETURN NEW;
  END IF;

  SELECT currency_code, exchange_rate, exchange_rate_updated_at INTO source_currency, source_rate, source_rate_date
  FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.account_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Source account not found'; END IF;
  SELECT COALESCE((SELECT preferences.default_currency FROM public.budget_preferences AS preferences
    WHERE preferences.user_id = NEW.user_id), 'PHP') INTO default_currency;

  IF source_currency = default_currency THEN
    base_value := NEW.amount;
    NEW.exchange_rate_snapshot := 1;
  ELSE
    base_value := round(NEW.amount::numeric / power(10::numeric, public.budget_currency_digits(source_currency))
      * source_rate * power(10::numeric, public.budget_currency_digits(default_currency)));
    NEW.exchange_rate_snapshot := source_rate;
  END IF;
  IF base_value < 0 OR base_value > 9007199254740991 THEN RAISE EXCEPTION 'Converted amount is outside the supported range'; END IF;
  NEW.base_amount := base_value::bigint;
  NEW.exchange_rate_date := source_rate_date;
  NEW.conversion_source := 'recorded';
  NEW.destination_amount := NULL;

  IF NEW.kind = 'transfer' THEN
    SELECT currency_code, exchange_rate INTO target_currency, target_rate
    FROM public.budget_accounts WHERE user_id = NEW.user_id AND id = NEW.destination_account_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Destination account not found'; END IF;
    IF source_currency = target_currency THEN
      destination_value := NEW.amount;
    ELSE
      destination_value := round(NEW.amount::numeric / power(10::numeric, public.budget_currency_digits(source_currency))
        * source_rate / target_rate * power(10::numeric, public.budget_currency_digits(target_currency)));
    END IF;
    IF destination_value < 1 OR destination_value > 9007199254740991 THEN
      RAISE EXCEPTION 'Transfer converts to an unsupported destination amount; adjust the source amount or exchange rate';
    END IF;
    NEW.destination_amount := destination_value::bigint;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.restore_budget_backup(p_backup jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  owner_id uuid := auth.uid();
  item jsonb;
  imported_category_id uuid;
  restored_category_id uuid;
  category_id_map jsonb := '{}'::jsonb;
  starter_state boolean;
BEGIN
  IF owner_id IS NULL OR NOT public.is_budget_owner() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF jsonb_typeof(p_backup) <> 'object'
    OR p_backup->>'format' <> 'budget-tracker-backup'
    OR p_backup->>'schema_version' <> '1'
    OR jsonb_typeof(p_backup->'data') <> 'object' THEN
    RAISE EXCEPTION 'Unsupported or malformed Budget Tracker backup';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[
      'accounts', 'category_groups', 'categories', 'transactions', 'assignments',
      'preferences', 'recurring_series', 'recurring_occurrences', 'loan_schedules', 'savings_goals'
    ]) AS collection
    WHERE jsonb_typeof(p_backup->'data'->collection) <> 'array'
  ) THEN RAISE EXCEPTION 'Backup collections are missing or invalid'; END IF;

  LOCK TABLE public.budget_accounts, public.budget_category_groups, public.budget_categories,
    public.budget_transactions, public.budget_assignments, public.budget_preferences,
    public.budget_recurring_series, public.budget_recurring_occurrences,
    public.budget_loan_schedules, public.budget_savings_goals IN SHARE ROW EXCLUSIVE MODE;

  starter_state :=
    NOT EXISTS (SELECT 1 FROM public.budget_accounts WHERE user_id = owner_id)
    AND NOT EXISTS (SELECT 1 FROM public.budget_transactions WHERE user_id = owner_id)
    AND NOT EXISTS (SELECT 1 FROM public.budget_assignments WHERE user_id = owner_id)
    AND NOT EXISTS (SELECT 1 FROM public.budget_recurring_series WHERE user_id = owner_id)
    AND NOT EXISTS (SELECT 1 FROM public.budget_recurring_occurrences WHERE user_id = owner_id)
    AND NOT EXISTS (SELECT 1 FROM public.budget_loan_schedules WHERE user_id = owner_id)
    AND NOT EXISTS (SELECT 1 FROM public.budget_savings_goals WHERE user_id = owner_id)
    AND (
      (NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id)
        AND NOT EXISTS (SELECT 1 FROM public.budget_category_groups WHERE user_id = owner_id))
      OR (
        (SELECT count(*) FROM public.budget_category_groups WHERE user_id = owner_id) = 1
        AND EXISTS (SELECT 1 FROM public.budget_category_groups
          WHERE user_id = owner_id AND name = 'General' AND system_key IS NULL)
        AND (SELECT count(*) FROM public.budget_categories WHERE user_id = owner_id) = 9
        AND NOT EXISTS (SELECT 1 FROM public.budget_categories
          WHERE user_id = owner_id
            AND (name NOT IN ('Housing', 'Utilities', 'Groceries', 'Transportation', 'Health',
              'Debt payments', 'Savings', 'Entertainment', 'Other')
              OR icon <> 'tag' OR color <> 'blue' OR description <> '' OR notes <> ''
              OR target_amount IS NOT NULL OR target_period IS NOT NULL
              OR warning_threshold <> 75 OR credit_card_account_id IS NOT NULL))
      )
    );
  IF NOT starter_state THEN
    RAISE EXCEPTION 'Restore is only supported for an empty budget. Existing budget data was not changed.';
  END IF;

  DELETE FROM public.budget_categories WHERE user_id = owner_id;
  DELETE FROM public.budget_category_groups WHERE user_id = owner_id;
  PERFORM set_config('budget.backup_restore', 'on', true);

  IF jsonb_array_length(p_backup->'data'->'preferences') > 1 THEN
    RAISE EXCEPTION 'A backup can contain at most one preferences record';
  END IF;
  INSERT INTO public.budget_preferences
    SELECT (jsonb_populate_record(NULL::public.budget_preferences,
      jsonb_set(item, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'preferences') AS records(item)
    ON CONFLICT (user_id) DO UPDATE SET
      default_currency = EXCLUDED.default_currency,
      locale = EXCLUDED.locale,
      first_day_of_week = EXCLUDED.first_day_of_week;

  INSERT INTO public.budget_category_groups
    SELECT (jsonb_populate_record(NULL::public.budget_category_groups,
      jsonb_set(item, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'category_groups') AS records(item)
    WHERE item->>'system_key' IS NULL;

  INSERT INTO public.budget_accounts
    SELECT (jsonb_populate_record(NULL::public.budget_accounts,
      jsonb_set(item, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'accounts') AS records(item);

  INSERT INTO public.budget_categories
    SELECT (jsonb_populate_record(NULL::public.budget_categories,
      jsonb_set(item, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'categories') AS records(item)
    WHERE item->>'credit_card_account_id' IS NULL;

  FOR item IN SELECT value FROM jsonb_array_elements(p_backup->'data'->'categories') AS records(value) LOOP
    imported_category_id := (item->>'id')::uuid;
    IF item->>'credit_card_account_id' IS NULL THEN
      restored_category_id := imported_category_id;
    ELSE
      SELECT id INTO restored_category_id FROM public.budget_categories
      WHERE user_id = owner_id AND credit_card_account_id = (item->>'credit_card_account_id')::uuid;
      IF restored_category_id IS NULL THEN RAISE EXCEPTION 'A credit card payment category could not be restored'; END IF;
    END IF;
    category_id_map := category_id_map || jsonb_build_object(imported_category_id::text, restored_category_id::text);
  END LOOP;

  INSERT INTO public.budget_recurring_series
    SELECT (jsonb_populate_record(NULL::public.budget_recurring_series,
      jsonb_set(jsonb_set(item, '{user_id}', to_jsonb(owner_id), true),
        '{category_id}', CASE WHEN item->'category_id' = 'null'::jsonb THEN 'null'::jsonb
          ELSE to_jsonb(category_id_map->>(item->>'category_id')) END, true))).*
    FROM jsonb_array_elements(p_backup->'data'->'recurring_series') AS records(item);

  INSERT INTO public.budget_transactions
    SELECT (jsonb_populate_record(NULL::public.budget_transactions,
      jsonb_set(jsonb_set(item, '{user_id}', to_jsonb(owner_id), true),
        '{category_id}', CASE WHEN item->'category_id' = 'null'::jsonb THEN 'null'::jsonb
          ELSE to_jsonb(category_id_map->>(item->>'category_id')) END, true))).*
    FROM jsonb_array_elements(p_backup->'data'->'transactions') AS records(item);

  INSERT INTO public.budget_assignments
    SELECT (jsonb_populate_record(NULL::public.budget_assignments,
      jsonb_set(jsonb_set(item, '{user_id}', to_jsonb(owner_id), true),
        '{category_id}', to_jsonb(category_id_map->>(item->>'category_id')), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'assignments') AS records(item);

  INSERT INTO public.budget_recurring_occurrences
    SELECT (jsonb_populate_record(NULL::public.budget_recurring_occurrences,
      jsonb_set(item, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'recurring_occurrences') AS records(item);

  INSERT INTO public.budget_loan_schedules
    SELECT (jsonb_populate_record(NULL::public.budget_loan_schedules,
      jsonb_set(item, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'loan_schedules') AS records(item);

  INSERT INTO public.budget_savings_goals
    SELECT (jsonb_populate_record(NULL::public.budget_savings_goals,
      jsonb_set(jsonb_set(item, '{user_id}', to_jsonb(owner_id), true),
        '{category_id}', CASE WHEN item->'category_id' = 'null'::jsonb THEN 'null'::jsonb
          ELSE to_jsonb(category_id_map->>(item->>'category_id')) END, true))).*
    FROM jsonb_array_elements(p_backup->'data'->'savings_goals') AS records(item);

  RETURN jsonb_build_object(
    'accounts', jsonb_array_length(p_backup->'data'->'accounts'),
    'category_groups', (SELECT count(*) FROM public.budget_category_groups WHERE user_id = owner_id),
    'categories', (SELECT count(*) FROM public.budget_categories WHERE user_id = owner_id),
    'transactions', jsonb_array_length(p_backup->'data'->'transactions')
  );
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.restore_budget_backup(jsonb) FROM public, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.restore_budget_backup(jsonb) TO authenticated;
