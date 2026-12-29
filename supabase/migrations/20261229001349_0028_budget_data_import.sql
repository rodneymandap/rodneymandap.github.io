CREATE TABLE public.budget_import_batches (
  user_id uuid NOT NULL DEFAULT auth.uid(),
  idempotency_key text NOT NULL,
  source text NOT NULL,
  payload_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT budget_import_batches_pkey PRIMARY KEY (user_id, idempotency_key),
  CONSTRAINT budget_import_batches_user_fk FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT budget_import_batches_key_check CHECK (length(idempotency_key) BETWEEN 1 AND 128),
  CONSTRAINT budget_import_batches_source_check CHECK (source IN ('native', 'csv', 'ynab')),
  CONSTRAINT budget_import_batches_hash_check CHECK (payload_hash ~ '^[0-9a-f]{32}$')
);
ALTER TABLE public.budget_import_batches ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.snapshot_budget_transaction_conversion()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  source_currency text;
  source_rate numeric;
  source_rate_date timestamptz;
  target_currency text;
  target_rate numeric;
  default_currency text;
  base_value numeric;
  destination_value numeric;
  destination_base_value numeric;
BEGIN
  IF current_user = 'postgres'
    AND current_setting('budget.import_restore', true) = NEW.user_id::text THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
    AND NEW.amount IS NOT DISTINCT FROM OLD.amount
    AND NEW.account_id IS NOT DISTINCT FROM OLD.account_id
    AND NEW.destination_account_id IS NOT DISTINCT FROM OLD.destination_account_id
    AND NEW.kind IS NOT DISTINCT FROM OLD.kind THEN
    RETURN NEW;
  END IF;

  SELECT currency_code, exchange_rate, exchange_rate_updated_at
  INTO source_currency, source_rate, source_rate_date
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
  NEW.destination_base_amount := NULL;
  NEW.destination_exchange_rate_snapshot := NULL;
  NEW.destination_exchange_rate_date := NULL;

  IF NEW.kind = 'transfer' THEN
    SELECT currency_code, exchange_rate, exchange_rate_updated_at
    INTO target_currency, target_rate, target_rate_date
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
    IF target_currency = default_currency THEN
      destination_base_value := destination_value;
      NEW.destination_exchange_rate_snapshot := 1;
    ELSE
      destination_base_value := round(destination_value::numeric / power(10::numeric, public.budget_currency_digits(target_currency))
        * target_rate * power(10::numeric, public.budget_currency_digits(default_currency)));
      NEW.destination_exchange_rate_snapshot := target_rate;
    END IF;
    IF destination_base_value < 0 OR destination_base_value > 9007199254740991 THEN
      RAISE EXCEPTION 'Converted destination amount is outside the supported range';
    END IF;
    NEW.destination_base_amount := destination_base_value::bigint;
    NEW.destination_exchange_rate_date := target_rate_date;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.restore_budget_backup(p_backup jsonb, p_idempotency_key text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  owner_id uuid := auth.uid();
  payload jsonb;
  preferences jsonb;
  computed_payload_hash text;
  import_source text := COALESCE(p_backup->>'source', 'native');
  inserted_rows integer := 0;
  row_count integer;
BEGIN
  IF owner_id IS NULL OR NOT public.is_budget_owner() THEN
    RAISE EXCEPTION 'Not authorized to restore budget data';
  END IF;
  IF p_idempotency_key IS NULL OR length(p_idempotency_key) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION 'A valid import idempotency key is required';
  END IF;
  IF p_backup IS NULL OR pg_catalog.pg_column_size(p_backup) > 20971520 THEN
    RAISE EXCEPTION 'The backup exceeds the 20 MB restore limit';
  END IF;
  IF p_backup->>'format' IS DISTINCT FROM 'budget-tracker-backup'
    OR p_backup->>'version' IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'Unsupported Budget Tracker backup format or version';
  END IF;
  IF import_source NOT IN ('native', 'csv', 'ynab') THEN
    RAISE EXCEPTION 'Unsupported import source';
  END IF;
  payload := p_backup->'data';
  IF jsonb_typeof(payload) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Backup data is missing'; END IF;
  IF jsonb_typeof(payload->'accounts') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload->'category_groups') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload->'categories') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload->'assignments') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload->'transactions') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload->'savings_goals') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload->'recurring_series') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload->'recurring_occurrences') IS DISTINCT FROM 'array'
    OR jsonb_typeof(payload->'loan_schedules') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Backup is missing one or more required data sections';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner_id::text, 0));
  computed_payload_hash := pg_catalog.md5(p_backup::text);
  IF EXISTS (SELECT 1 FROM public.budget_import_batches batch
    WHERE batch.user_id = owner_id AND batch.idempotency_key = p_idempotency_key) THEN
    IF NOT EXISTS (SELECT 1 FROM public.budget_import_batches batch
      WHERE batch.user_id = owner_id AND batch.idempotency_key = p_idempotency_key AND batch.payload_hash = computed_payload_hash) THEN
      RAISE EXCEPTION 'This import key was already used for different data';
    END IF;
    RETURN jsonb_build_object('already_imported', true, 'records', 0);
  END IF;
  IF EXISTS (SELECT 1 FROM public.budget_accounts WHERE user_id = owner_id)
    OR EXISTS (SELECT 1 FROM public.budget_category_groups WHERE user_id = owner_id)
    OR EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id)
    OR EXISTS (SELECT 1 FROM public.budget_transactions WHERE user_id = owner_id)
    OR EXISTS (SELECT 1 FROM public.budget_assignments WHERE user_id = owner_id)
    OR EXISTS (SELECT 1 FROM public.budget_savings_goals WHERE user_id = owner_id)
    OR EXISTS (SELECT 1 FROM public.budget_recurring_series WHERE user_id = owner_id)
    OR EXISTS (SELECT 1 FROM public.budget_recurring_occurrences WHERE user_id = owner_id)
    OR EXISTS (SELECT 1 FROM public.budget_loan_schedules WHERE user_id = owner_id)
    OR (
      (EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id)
        OR EXISTS (SELECT 1 FROM public.budget_category_groups WHERE user_id = owner_id))
      AND NOT (
        (NOT EXISTS (SELECT 1 FROM public.budget_categories WHERE user_id = owner_id)
          AND NOT EXISTS (SELECT 1 FROM public.budget_category_groups WHERE user_id = owner_id))
        OR (
          (SELECT count(*) FROM public.budget_category_groups WHERE user_id = owner_id) = 1
          AND EXISTS (SELECT 1 FROM public.budget_category_groups
            WHERE user_id = owner_id AND name = 'General' AND system_key IS NULL)
          AND (
            (SELECT count(*) FROM public.budget_categories WHERE user_id = owner_id) = 0
            OR (
              (SELECT count(*) FROM public.budget_categories WHERE user_id = owner_id) = 9
              AND NOT EXISTS (SELECT 1 FROM public.budget_categories category
                JOIN public.budget_category_groups category_group
                  ON category_group.user_id = category.user_id AND category_group.id = category.group_id
                WHERE category.user_id = owner_id
                  AND (category.name NOT IN ('Housing', 'Utilities', 'Groceries', 'Transportation', 'Health',
                    'Debt payments', 'Savings', 'Entertainment', 'Other')
                    OR category_group.name <> 'General' OR category.icon <> 'tag' OR category.color <> 'blue'
                    OR category.description <> '' OR category.notes <> '' OR category.target_amount IS NOT NULL
                    OR category.target_period IS NOT NULL OR category.warning_threshold <> 75
                    OR category.credit_card_account_id IS NOT NULL))
            )
          )
        )
      )
    ) THEN
    RAISE EXCEPTION 'Restore is supported only into an empty budget';
  END IF;

  INSERT INTO public.budget_import_batches(user_id, idempotency_key, source, payload_hash)
  VALUES (owner_id, p_idempotency_key, import_source, computed_payload_hash);

  DELETE FROM public.budget_categories WHERE user_id = owner_id;
  DELETE FROM public.budget_category_groups WHERE user_id = owner_id;
  preferences := payload->'preferences';
  IF preferences IS NOT NULL AND jsonb_typeof(preferences) <> 'null' THEN
    INSERT INTO public.budget_preferences(user_id, default_currency, locale, first_day_of_week)
    VALUES (owner_id, preferences->>'default_currency', preferences->>'locale',
      (preferences->>'first_day_of_week')::integer)
    ON CONFLICT (user_id) DO UPDATE SET default_currency = EXCLUDED.default_currency,
      locale = EXCLUDED.locale, first_day_of_week = EXCLUDED.first_day_of_week;
    inserted_rows := inserted_rows + 1;
  END IF;

  CREATE TEMP TABLE budget_import_account_map(source_id text PRIMARY KEY, target_id uuid NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE budget_import_group_map(source_id text PRIMARY KEY, target_id uuid NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE budget_import_category_map(source_id text PRIMARY KEY, target_id uuid NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE budget_import_recurring_map(source_id text PRIMARY KEY, target_id uuid NOT NULL) ON COMMIT DROP;
  CREATE TEMP TABLE budget_import_transaction_map(source_id text PRIMARY KEY, target_id uuid NOT NULL) ON COMMIT DROP;
  INSERT INTO pg_temp.budget_import_account_map
    SELECT item->>'id', gen_random_uuid() FROM jsonb_array_elements(payload->'accounts') item;
  INSERT INTO pg_temp.budget_import_recurring_map
    SELECT item->>'id', gen_random_uuid() FROM jsonb_array_elements(payload->'recurring_series') item;
  INSERT INTO pg_temp.budget_import_transaction_map
    SELECT item->>'id', gen_random_uuid() FROM jsonb_array_elements(payload->'transactions') item;

  INSERT INTO public.budget_accounts
    (user_id, id, name, type, currency_code, exchange_rate, exchange_rate_updated_at,
     statement_balance, statement_minimum_due, statement_date, statement_due_date, credit_limit, icon, color)
  SELECT owner_id, map.target_id, item->>'name', COALESCE(item->>'type', 'other'),
    COALESCE(item->>'currency_code', 'PHP'), COALESCE(item->>'exchange_rate', '1')::numeric,
    COALESCE((item->>'exchange_rate_updated_at')::timestamptz, now()),
    (item->>'statement_balance')::bigint, (item->>'statement_minimum_due')::bigint,
    (item->>'statement_date')::date, (item->>'statement_due_date')::date,
    (item->>'credit_limit')::bigint, COALESCE(item->>'icon', 'wallet'), COALESCE(item->>'color', 'emerald')
  FROM jsonb_array_elements(payload->'accounts') item
  JOIN pg_temp.budget_import_account_map map ON map.source_id = item->>'id';
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;

  INSERT INTO pg_temp.budget_import_group_map(source_id, target_id)
  SELECT item->>'id',
    COALESCE((SELECT groups.id FROM public.budget_category_groups groups
      WHERE groups.user_id = owner_id AND groups.system_key = item->>'system_key'),
      gen_random_uuid())
  FROM jsonb_array_elements(payload->'category_groups') item;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'category_groups') item
    WHERE item->>'system_key' IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.budget_category_groups groups
        WHERE groups.user_id = owner_id AND groups.system_key = item->>'system_key')) THEN
    RAISE EXCEPTION 'A system category group could not be reconstructed';
  END IF;
  INSERT INTO public.budget_category_groups(user_id, id, name, sort_order, system_key)
  SELECT owner_id, map.target_id, item->>'name', COALESCE((item->>'sort_order')::integer, 0), NULL
  FROM jsonb_array_elements(payload->'category_groups') item
  JOIN pg_temp.budget_import_group_map map ON map.source_id = item->>'id'
  WHERE item->>'system_key' IS NULL;
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;

  INSERT INTO pg_temp.budget_import_category_map(source_id, target_id)
  SELECT item->>'id',
    COALESCE((SELECT category.id FROM public.budget_categories category
      JOIN pg_temp.budget_import_account_map account_map
        ON account_map.target_id = category.credit_card_account_id
      WHERE category.user_id = owner_id AND account_map.source_id = item->>'credit_card_account_id'),
      gen_random_uuid())
  FROM jsonb_array_elements(payload->'categories') item;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'categories') item
    WHERE item->>'credit_card_account_id' IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.budget_categories category
        JOIN pg_temp.budget_import_account_map account_map ON account_map.target_id = category.credit_card_account_id
        WHERE category.user_id = owner_id AND account_map.source_id = item->>'credit_card_account_id')) THEN
    RAISE EXCEPTION 'A credit card payment category could not be reconstructed';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'categories') item
    WHERE NOT EXISTS (SELECT 1 FROM pg_temp.budget_import_group_map map WHERE map.source_id = item->>'group_id')
      OR (item->>'credit_card_account_id' IS NOT NULL AND NOT EXISTS
        (SELECT 1 FROM pg_temp.budget_import_account_map map WHERE map.source_id = item->>'credit_card_account_id'))) THEN
    RAISE EXCEPTION 'A category refers to a missing group or account';
  END IF;
  INSERT INTO public.budget_categories
    (user_id, id, name, icon, color, group_id, description, notes, target_amount, target_period,
     warning_threshold, sort_order, credit_card_account_id)
  SELECT owner_id, category_map.target_id, item->>'name', COALESCE(item->>'icon', 'tag'),
    COALESCE(item->>'color', 'blue'), group_map.target_id, COALESCE(item->>'description', ''),
    COALESCE(item->>'notes', ''), (item->>'target_amount')::bigint, item->>'target_period',
    COALESCE((item->>'warning_threshold')::integer, 75), COALESCE((item->>'sort_order')::integer, 0),
    account_map.target_id
  FROM jsonb_array_elements(payload->'categories') item
  JOIN pg_temp.budget_import_category_map category_map ON category_map.source_id = item->>'id'
  JOIN pg_temp.budget_import_group_map group_map ON group_map.source_id = item->>'group_id'
  LEFT JOIN pg_temp.budget_import_account_map account_map ON account_map.source_id = item->>'credit_card_account_id'
  WHERE item->>'credit_card_account_id' IS NULL;
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'recurring_series') item
    WHERE NOT EXISTS (SELECT 1 FROM pg_temp.budget_import_account_map map WHERE map.source_id = item->>'account_id')
      OR (item->>'category_id' IS NOT NULL AND NOT EXISTS
        (SELECT 1 FROM pg_temp.budget_import_category_map map WHERE map.source_id = item->>'category_id'))) THEN
    RAISE EXCEPTION 'A recurring series refers to a missing account or category';
  END IF;
  INSERT INTO public.budget_recurring_series
    (user_id, id, account_id, category_id, kind, description, payee, amount, start_date, end_date, frequency, active)
  SELECT owner_id, recurring_map.target_id, account_map.target_id, category_map.target_id,
    item->>'kind', item->>'description', item->>'payee', (item->>'amount')::bigint,
    (item->>'start_date')::date, (item->>'end_date')::date, item->>'frequency',
    COALESCE((item->>'active')::integer, 1)
  FROM jsonb_array_elements(payload->'recurring_series') item
  JOIN pg_temp.budget_import_recurring_map recurring_map ON recurring_map.source_id = item->>'id'
  JOIN pg_temp.budget_import_account_map account_map ON account_map.source_id = item->>'account_id'
  LEFT JOIN pg_temp.budget_import_category_map category_map ON category_map.source_id = item->>'category_id';
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;

  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'transactions') item
    WHERE NOT EXISTS (SELECT 1 FROM pg_temp.budget_import_account_map map WHERE map.source_id = item->>'account_id')
      OR (item->>'destination_account_id' IS NOT NULL AND NOT EXISTS
        (SELECT 1 FROM pg_temp.budget_import_account_map map WHERE map.source_id = item->>'destination_account_id'))
      OR (item->>'category_id' IS NOT NULL AND NOT EXISTS
        (SELECT 1 FROM pg_temp.budget_import_category_map map WHERE map.source_id = item->>'category_id'))
      OR (item->>'recurring_series_id' IS NOT NULL AND NOT EXISTS
        (SELECT 1 FROM pg_temp.budget_import_recurring_map map WHERE map.source_id = item->>'recurring_series_id'))) THEN
    RAISE EXCEPTION 'A transaction refers to a missing account, category, or recurring series';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'assignments') item
    WHERE NOT EXISTS (SELECT 1 FROM pg_temp.budget_import_category_map map WHERE map.source_id = item->>'category_id')) THEN
    RAISE EXCEPTION 'An assignment refers to a missing category';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'savings_goals') item
    WHERE (item->>'account_id' IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM pg_temp.budget_import_account_map map WHERE map.source_id = item->>'account_id'))
      OR (item->>'category_id' IS NOT NULL AND NOT EXISTS
      (SELECT 1 FROM pg_temp.budget_import_category_map map WHERE map.source_id = item->>'category_id'))) THEN
    RAISE EXCEPTION 'A savings goal refers to a missing account or category';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'recurring_occurrences') item
    WHERE NOT EXISTS (SELECT 1 FROM pg_temp.budget_import_recurring_map map WHERE map.source_id = item->>'series_id')) THEN
    RAISE EXCEPTION 'A recurring occurrence refers to a missing series';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(payload->'loan_schedules') item
    WHERE NOT EXISTS (SELECT 1 FROM pg_temp.budget_import_account_map map WHERE map.source_id = item->>'account_id')) THEN
    RAISE EXCEPTION 'A loan schedule refers to a missing account';
  END IF;

  PERFORM pg_catalog.set_config('budget.import_restore', owner_id::text, true);
  INSERT INTO public.budget_transactions
    (user_id, id, account_id, destination_account_id, category_id, date, description, payee, amount, kind,
     adjustment_direction, budget_effect, base_amount, exchange_rate_snapshot, exchange_rate_date, conversion_source,
     destination_amount, destination_base_amount, destination_exchange_rate_snapshot, destination_exchange_rate_date,
     recurring_series_id, recurring_scheduled_date, protected_reason, credit_card_reserve_eligible)
  SELECT owner_id, transaction_map.target_id, account_map.target_id, destination_map.target_id, category_map.target_id,
    (item->>'date')::date, item->>'description', item->>'payee', (item->>'amount')::bigint, item->>'kind',
    item->>'adjustment_direction', COALESCE(item->>'budget_effect', 'none'), (item->>'base_amount')::bigint,
    (item->>'exchange_rate_snapshot')::numeric, (item->>'exchange_rate_date')::timestamptz,
    COALESCE(item->>'conversion_source', 'recorded'), (item->>'destination_amount')::bigint,
    (item->>'destination_base_amount')::bigint, (item->>'destination_exchange_rate_snapshot')::numeric,
    (item->>'destination_exchange_rate_date')::timestamptz, recurring_map.target_id,
    (item->>'recurring_scheduled_date')::date, item->>'protected_reason',
    COALESCE((item->>'credit_card_reserve_eligible')::boolean, false)
  FROM jsonb_array_elements(payload->'transactions') item
  JOIN pg_temp.budget_import_transaction_map transaction_map ON transaction_map.source_id = item->>'id'
  JOIN pg_temp.budget_import_account_map account_map ON account_map.source_id = item->>'account_id'
  LEFT JOIN pg_temp.budget_import_account_map destination_map ON destination_map.source_id = item->>'destination_account_id'
  LEFT JOIN pg_temp.budget_import_category_map category_map ON category_map.source_id = item->>'category_id'
  LEFT JOIN pg_temp.budget_import_recurring_map recurring_map ON recurring_map.source_id = item->>'recurring_series_id';
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;
  PERFORM pg_catalog.set_config('budget.import_restore', '', true);

  INSERT INTO public.budget_assignments(user_id, category_id, month, amount)
  SELECT owner_id, category_map.target_id, (item->>'month')::date, (item->>'amount')::bigint
  FROM jsonb_array_elements(payload->'assignments') item
  JOIN pg_temp.budget_import_category_map category_map ON category_map.source_id = item->>'category_id';
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;

  INSERT INTO public.budget_savings_goals
    (user_id, id, name, target_amount, deadline, category_id, account_id, archived_at, created_at)
  SELECT owner_id, gen_random_uuid(), item->>'name', (item->>'target_amount')::bigint, (item->>'deadline')::date,
    category_map.target_id, account_map.target_id, (item->>'archived_at')::timestamptz,
    COALESCE((item->>'created_at')::timestamptz, now())
  FROM jsonb_array_elements(payload->'savings_goals') item
  LEFT JOIN pg_temp.budget_import_category_map category_map ON category_map.source_id = item->>'category_id'
  LEFT JOIN pg_temp.budget_import_account_map account_map ON account_map.source_id = item->>'account_id';
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;

  INSERT INTO public.budget_recurring_occurrences(user_id, series_id, scheduled_date, status, amount, description)
  SELECT owner_id, recurring_map.target_id, (item->>'scheduled_date')::date, item->>'status',
    (item->>'amount')::bigint, item->>'description'
  FROM jsonb_array_elements(payload->'recurring_occurrences') item
  JOIN pg_temp.budget_import_recurring_map recurring_map ON recurring_map.source_id = item->>'series_id';
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;

  INSERT INTO public.budget_loan_schedules(user_id, account_id, principal, annual_rate_bps, term_months, first_due_date, installments)
  SELECT owner_id, account_map.target_id, (item->>'principal')::bigint, (item->>'annual_rate_bps')::integer,
    (item->>'term_months')::integer, (item->>'first_due_date')::date, item->'installments'
  FROM jsonb_array_elements(payload->'loan_schedules') item
  JOIN pg_temp.budget_import_account_map account_map ON account_map.source_id = item->>'account_id';
  GET DIAGNOSTICS row_count = ROW_COUNT; inserted_rows := inserted_rows + row_count;

  RETURN jsonb_build_object('already_imported', false, 'records', inserted_rows);
END;
$$;--> statement-breakpoint
ALTER FUNCTION public.restore_budget_backup(jsonb, text) OWNER TO postgres;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.restore_budget_backup(jsonb, text) FROM public, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.restore_budget_backup(jsonb, text) TO authenticated;
