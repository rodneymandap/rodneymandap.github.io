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
    WHERE jsonb_typeof(p_backup->'data'->collection) IS DISTINCT FROM 'array'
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
          WHERE user_id = owner_id AND name = 'General' AND system_key IS NULL AND sort_order = 0)
        AND (SELECT count(*) FROM public.budget_categories WHERE user_id = owner_id) = 9
        AND NOT EXISTS (SELECT 1 FROM public.budget_categories
          WHERE user_id = owner_id
            AND (name NOT IN ('Housing', 'Utilities', 'Groceries', 'Transportation', 'Health',
              'Debt payments', 'Savings', 'Entertainment', 'Other')
              OR icon <> 'tag' OR color <> 'blue' OR description <> '' OR notes <> ''
              OR target_amount IS NOT NULL OR target_period IS NOT NULL
              OR warning_threshold <> 75 OR credit_card_account_id IS NOT NULL
              OR group_id <> (SELECT id FROM public.budget_category_groups
                WHERE user_id = owner_id AND name = 'General')
              OR sort_order <> CASE name
                WHEN 'Housing' THEN 0 WHEN 'Utilities' THEN 1 WHEN 'Groceries' THEN 2
                WHEN 'Transportation' THEN 3 WHEN 'Health' THEN 4 WHEN 'Debt payments' THEN 5
                WHEN 'Savings' THEN 6 WHEN 'Entertainment' THEN 7 WHEN 'Other' THEN 8 END))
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
      jsonb_set(value, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'preferences') AS records(value)
    ON CONFLICT (user_id) DO UPDATE SET
      default_currency = EXCLUDED.default_currency,
      locale = EXCLUDED.locale,
      first_day_of_week = EXCLUDED.first_day_of_week;

  INSERT INTO public.budget_category_groups
    SELECT (jsonb_populate_record(NULL::public.budget_category_groups,
      jsonb_set(value, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'category_groups') AS records(value)
    WHERE value->>'system_key' IS NULL;

  INSERT INTO public.budget_accounts
    SELECT (jsonb_populate_record(NULL::public.budget_accounts,
      jsonb_set(value, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'accounts') AS records(value);

  INSERT INTO public.budget_categories
    SELECT (jsonb_populate_record(NULL::public.budget_categories,
      jsonb_set(value, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'categories') AS records(value)
    WHERE value->>'credit_card_account_id' IS NULL;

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
      jsonb_set(jsonb_set(value, '{user_id}', to_jsonb(owner_id), true),
        '{category_id}', CASE WHEN value->'category_id' = 'null'::jsonb THEN 'null'::jsonb
          ELSE to_jsonb(category_id_map->>(value->>'category_id')) END, true))).*
    FROM jsonb_array_elements(p_backup->'data'->'recurring_series') AS records(value);

  INSERT INTO public.budget_transactions
    SELECT (jsonb_populate_record(NULL::public.budget_transactions,
      jsonb_set(jsonb_set(value, '{user_id}', to_jsonb(owner_id), true),
        '{category_id}', CASE WHEN value->'category_id' = 'null'::jsonb THEN 'null'::jsonb
          ELSE to_jsonb(category_id_map->>(value->>'category_id')) END, true))).*
    FROM jsonb_array_elements(p_backup->'data'->'transactions') AS records(value);

  INSERT INTO public.budget_assignments
    SELECT (jsonb_populate_record(NULL::public.budget_assignments,
      jsonb_set(jsonb_set(value, '{user_id}', to_jsonb(owner_id), true),
        '{category_id}', to_jsonb(category_id_map->>(value->>'category_id')), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'assignments') AS records(value);

  INSERT INTO public.budget_recurring_occurrences
    SELECT (jsonb_populate_record(NULL::public.budget_recurring_occurrences,
      jsonb_set(value, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'recurring_occurrences') AS records(value);

  INSERT INTO public.budget_loan_schedules
    SELECT (jsonb_populate_record(NULL::public.budget_loan_schedules,
      jsonb_set(value, '{user_id}', to_jsonb(owner_id), true))).*
    FROM jsonb_array_elements(p_backup->'data'->'loan_schedules') AS records(value);

  INSERT INTO public.budget_savings_goals
    SELECT (jsonb_populate_record(NULL::public.budget_savings_goals,
      jsonb_set(jsonb_set(value, '{user_id}', to_jsonb(owner_id), true),
        '{category_id}', CASE WHEN value->'category_id' = 'null'::jsonb THEN 'null'::jsonb
          ELSE to_jsonb(category_id_map->>(value->>'category_id')) END, true))).*
    FROM jsonb_array_elements(p_backup->'data'->'savings_goals') AS records(value);

  RETURN jsonb_build_object(
    'accounts', jsonb_array_length(p_backup->'data'->'accounts'),
    'category_groups', (SELECT count(*) FROM public.budget_category_groups WHERE user_id = owner_id),
    'categories', (SELECT count(*) FROM public.budget_categories WHERE user_id = owner_id),
    'transactions', jsonb_array_length(p_backup->'data'->'transactions'),
    'assignments', jsonb_array_length(p_backup->'data'->'assignments'),
    'recurring_series', jsonb_array_length(p_backup->'data'->'recurring_series'),
    'recurring_occurrences', jsonb_array_length(p_backup->'data'->'recurring_occurrences'),
    'loan_schedules', jsonb_array_length(p_backup->'data'->'loan_schedules'),
    'savings_goals', jsonb_array_length(p_backup->'data'->'savings_goals')
  );
END;
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.restore_budget_backup(jsonb) FROM public, anon;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.restore_budget_backup(jsonb) TO authenticated;
